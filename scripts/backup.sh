#!/bin/sh
# Backup automatico local do Postgres (pg_dump) e dos dados do Orthanc
# (volume orthanc_data, arquivos DICOM anonimizados). Roda em loop dentro
# do container radix-backup (ver docker-compose.yml), uma vez por dia.
#
# Se o banco nao puder ser copiado (22/12/2026): espera o PostgreSQL ficar
# pronto e, se ainda assim falhar, tenta SO o banco de novo a cada 15 minutos.
# Antes havia uma unica tentativa: quando o Docker religava tudo junto, o banco
# ainda estava ligando, a copia falhava e a proxima era so no dia seguinte.
#
# Mantem apenas os N backups mais recentes de cada tipo (BACKUP_RETENCAO,
# default 14) - nao e um backup off-site: se o disco do servidor for
# perdido por completo, esses arquivos vao junto. Para retencao fora do
# servidor, seria necessario enviar essas copias pra um armazenamento
# externo (S3, Backblaze etc.), o que fica pra quando houver essa conta.
set -eu

PASTA="${BACKUP_PASTA:-/backups}"
RAIZ_ORTHANC="${BACKUP_RAIZ_ORTHANC:-/}"
RETENCAO="${BACKUP_RETENCAO:-14}"
INTERVALO="${BACKUP_INTERVALO_S:-86400}"            # entre uma rodada e outra
ESPERA_BANCO="${BACKUP_ESPERA_BANCO_S:-300}"        # quanto esperar o banco ligar
NOVA_TENTATIVA="${BACKUP_NOVA_TENTATIVA_S:-900}"    # entre tentativas depois de falhar
PASSO="${BACKUP_PASSO_S:-5}"
ENSAIO="${BACKUP_ENSAIO:-/testar-restauracao.sh}"
ENSAIO_MINUTOS="${BACKUP_ENSAIO_MINUTOS:-9360}"     # 6 dias e meio: na pratica, 1 vez por semana
ENSAIO_LIMITE="${BACKUP_ENSAIO_LIMITE_S:-1800}"

registrar() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"; }

# Dorme o tempo TODO pedido. O sleep do ash (imagem alpine) acorda quando termina um
# processo que o container adotou, e o PostgreSQL temporario de um ensaio rodado a mao
# e um deles: sem isto, comecava ali uma rodada extra de copias (RDX-021).
dormir() {
  ate=$(($(date +%s) + $1))
  while true; do
    resta=$((ate - $(date +%s)))
    [ "$resta" -gt 0 ] || return 0
    if [ "$resta" -gt "$1" ]; then # atrasaram o relogio: conta de novo a partir de agora
      resta="$1"
      ate=$(($(date +%s) + $1))
    fi
    sleep "$resta" || true
  done
}

manter_recentes() {
  diretorio="$1"
  padrao="$2"
  quantidade="$3"
  # shellcheck disable=SC2086
  arquivos_antigos=$(ls -1t "$diretorio"/$padrao 2>/dev/null | tail -n "+$((quantidade + 1))")
  if [ -n "$arquivos_antigos" ]; then
    echo "$arquivos_antigos" | xargs rm -f
  fi
}

# Espera o PostgreSQL aceitar conexoes. Passado o limite, segue assim mesmo: o
# pg_dump falha e mostra o motivo real no registro.
esperar_banco() {
  esperado=0
  until pg_isready -q 2>/dev/null; do
    [ "$esperado" -lt "$ESPERA_BANCO" ] || return 0
    [ "$esperado" -gt 0 ] || registrar "O banco ainda nao responde: esperando ate ${ESPERA_BANCO}s"
    sleep "$PASSO"
    esperado=$((esperado + PASSO))
  done
}

# Grava num arquivo PROVISORIO e so o promove a backup se ficou completo e
# legivel (02/11/2026). Antes, o arquivo era criado vazio no inicio: se o
# computador ou o Docker parasse no meio, sobrava um .dump de 0 bytes que
# ainda contava entre os N guardados e empurrava backups bons para fora.
copiar_banco() {
  esperar_banco
  destino="$PASTA/postgres/radix-imago-$(date +%Y%m%d-%H%M%S).dump"
  provisorio="$destino.parcial"
  if pg_dump --format=custom --file="$provisorio" && [ -s "$provisorio" ] \
     && pg_restore --list "$provisorio" >/dev/null 2>&1 \
     && mv "$provisorio" "$destino"; then
    registrar "Postgres OK: $(basename "$destino") ($(wc -c < "$destino") bytes)"
    # backups vazios (de interrupcoes antigas) nao servem para nada e nao podem
    # ocupar a cota de retencao
    find "$PASTA/postgres" -name '*.dump' -size 0 -delete 2>/dev/null || true
    manter_recentes "$PASTA/postgres" '*.dump' "$RETENCAO"
    return 0
  fi
  rm -f "$provisorio"
  registrar "ERRO no backup do Postgres (arquivo descartado)" >&2
  return 1
}

# O mesmo cuidado com o nome provisorio. Se o tar reclamar, o arquivo pode estar
# cortado: fica guardado como .incompleto (so o ultimo), sem contar entre os N.
copiar_imagens() {
  imagens="$PASTA/orthanc/orthanc-dados-$(date +%Y%m%d-%H%M%S).tar.gz"
  if tar -czf "$imagens.parcial" -C "$RAIZ_ORTHANC" orthanc_data && mv "$imagens.parcial" "$imagens"; then
    registrar "Orthanc OK: $(basename "$imagens")"
    manter_recentes "$PASTA/orthanc" '*.tar.gz' "$RETENCAO"
    return 0
  fi
  mv "$imagens.parcial" "$imagens.incompleto" 2>/dev/null || true
  manter_recentes "$PASTA/orthanc" '*.incompleto' 1
  registrar "ERRO no backup do Orthanc (guardado como .incompleto, nao conta como copia)" >&2
  return 1
}

# Roda um programa com limite de tempo. O timeout do BusyBox (imagem alpine) avisa
# so o primeiro processo, e um pg_restore travado seguraria as copias diarias.
# Aqui o programa ganha um grupo proprio, e o aviso vai para o grupo inteiro.
com_limite() {
  limite="$1"
  shift
  setsid "$@" &
  grupo=$!
  corrido=0
  while kill -0 "$grupo" 2>/dev/null; do
    if [ "$corrido" -eq "$limite" ]; then
      registrar "Passou do limite de ${limite}s: encerrando" >&2
      kill -TERM "-$grupo" 2>/dev/null || true
    elif [ "$corrido" -ge $((limite + 30)) ]; then # nao se encerrou sozinho
      kill -KILL "-$grupo" 2>/dev/null || true
      break
    fi
    sleep 1
    corrido=$((corrido + 1))
  done
  wait "$grupo"
}

# Restaura a copia num PostgreSQL temporario, 1 vez por semana. Se o ultimo
# ensaio reprovou, repete a cada rodada ate passar.
ensaiar_restauracao() {
  if [ ! -f "$ENSAIO" ]; then
    registrar "Ensaio de restauracao indisponivel: falta $ENSAIO" >&2
    return 0
  fi
  ultimo="$PASTA/ensaio/ultimo.json"
  # um ensaio que passou do limite sem terminar foi morto a forca (computador desligado, por exemplo)
  if [ -n "$(find "$PASTA/ensaio/em-andamento" -mmin "+$((ENSAIO_LIMITE / 60 + 1))" 2>/dev/null)" ]; then
    registrar "ERRO: o ensaio de restauracao anterior foi interrompido" >&2
    BACKUP_PASTA="$PASTA" sh "$ENSAIO" --interrompido || true
  fi
  if grep -q '"aprovado": true' "$ultimo" 2>/dev/null && [ -n "$(find "$ultimo" -mmin "-$ENSAIO_MINUTOS")" ]; then
    return 0
  fi
  registrar "Ensaio de restauracao: inicio"
  if BACKUP_PASTA="$PASTA" com_limite "$ENSAIO_LIMITE" sh "$ENSAIO"; then
    registrar "Ensaio de restauracao APROVADO"
  else
    registrar "ERRO: ensaio de restauracao REPROVADO. Repete na proxima rodada" >&2
    # morto a forca, ele nao teve como gravar o proprio resultado
    if [ -f "$PASTA/ensaio/em-andamento" ]; then BACKUP_PASTA="$PASTA" sh "$ENSAIO" --interrompido || true; fi
  fi
}

mkdir -p "$PASTA/postgres" "$PASTA/orthanc"

while true; do
  inicio=$(date +%s)
  registrar "Iniciando backup"
  find "$PASTA/postgres" "$PASTA/orthanc" -name '*.parcial' -mmin +120 -delete 2>/dev/null || true

  banco_ok=0
  if copiar_banco; then banco_ok=1; fi
  imagens_ok=0
  if copiar_imagens; then imagens_ok=1; fi

  # So o banco e repetido: a copia das imagens tem varios GB. As tentativas
  # param quando chega a hora da proxima rodada, que copia as imagens tambem.
  while [ "$banco_ok" = 0 ]; do
    registrar "Backup INCOMPLETO: sem copia do banco. Nova tentativa em ${NOVA_TENTATIVA}s" >&2
    dormir "$NOVA_TENTATIVA"
    [ $(($(date +%s) - inicio)) -lt "$INTERVALO" ] || break
    if copiar_banco; then banco_ok=1; fi
  done
  if [ "$imagens_ok" = 0 ]; then
    registrar "Backup INCOMPLETO: sem copia das imagens. Nova tentativa na proxima rodada" >&2
  elif [ "$banco_ok" = 1 ]; then
    registrar "Backup concluido - mantendo os $RETENCAO mais recentes de cada tipo"
  fi

  if [ "$banco_ok" = 1 ]; then ensaiar_restauracao; fi

  # a proxima rodada continua contando do inicio desta
  falta=$((INTERVALO - ($(date +%s) - inicio)))
  [ "$falta" -le "$INTERVALO" ] || falta="$INTERVALO" # relogio atrasado no meio da rodada
  if [ "$falta" -gt 0 ]; then dormir "$falta"; fi
done
