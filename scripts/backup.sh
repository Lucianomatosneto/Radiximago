#!/bin/sh
# Backup automatico local do Postgres (pg_dump) e dos dados do Orthanc
# (volume orthanc_data, arquivos DICOM anonimizados). Roda em loop dentro
# do container radix-backup (ver docker-compose.yml), uma vez por dia, na
# hora de BACKUP_HORA. Com o computador desligado ou suspenso nessa hora, copia
# assim que ele voltar. Reiniciar o container nao repete a copia do dia (RDX-280).
# Para copiar na hora: docker compose exec radix-backup sh /backup.sh --agora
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
RETENCAO_PUBLICACAO="${BACKUP_RETENCAO_PUBLICACAO:-10}" # copias do atualizar.ps1, feitas antes de cada publicacao
PRAZO_DIAS=13 # com a rodada diaria, saem antes de completar 14 dias
INTERVALO_FIXO="${BACKUP_INTERVALO_S:-}"            # de tantos em tantos segundos, sem hora marcada (testes)
HORA="${BACKUP_HORA:-3}"                            # hora cheia, de 0 a 23
FUSO="${BACKUP_FUSO_H:--3}"                         # o relogio do container e UTC; Brasilia nao tem horario de verao
case "$HORA" in
  [0-9] | 1[0-9] | 2[0-3]) ;;
  0[0-9]) HORA="${HORA#0}" ;; # "08" seria lido como numero em base 8
  *)
    echo "AVISO: BACKUP_HORA=$HORA nao e uma hora de 0 a 23. Usando 3" >&2
    HORA=3
    ;;
esac
case "$FUSO" in
  -[0-9] | -1[0-2] | [0-9] | 1[0-4]) ;;
  0[0-9]) FUSO="${FUSO#0}" ;;
  -0[0-9]) FUSO="-${FUSO#-0}" ;;
  *)
    echo "AVISO: BACKUP_FUSO_H=$FUSO nao e um fuso em horas cheias. Usando -3" >&2
    FUSO=-3
    ;;
esac
ESPERA_BANCO="${BACKUP_ESPERA_BANCO_S:-300}"        # quanto esperar o banco ligar
NOVA_TENTATIVA="${BACKUP_NOVA_TENTATIVA_S:-900}"    # entre tentativas depois de falhar
PASSO="${BACKUP_PASSO_S:-5}"
SONO_MAXIMO="${BACKUP_SONO_MAXIMO_S:-900}"        # a espera e feita em pedacos deste tamanho
ENSAIO="${BACKUP_ENSAIO:-/testar-restauracao.sh}"
ENSAIO_MINUTOS="${BACKUP_ENSAIO_MINUTOS:-9360}"     # 6 dias e meio: na pratica, 1 vez por semana
ENSAIO_LIMITE="${BACKUP_ENSAIO_LIMITE_S:-1800}"

registrar() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"; }

# Segundos desde que o computador ligou: acertar o relogio nao mexe neste contador.
desde_que_ligou() {
  if read -r contador _ 2>/dev/null </proc/uptime; then echo "${contador%%.*}"; else date +%s; fi
}

# Dorme o tempo TODO pedido. O sleep do ash (imagem alpine) acorda quando termina um
# processo que o container adotou, e o PostgreSQL temporario de um ensaio rodado a mao
# e um deles: sem isto, comecava ali uma rodada extra de copias (RDX-021).
#
# Vale o que terminar primeiro, o relogio ou o contador. So pelo relogio, atrasa-lo no
# meio da espera empurrava a proxima copia em ate 24 horas (RDX-168); so pelo contador,
# o tempo com o computador suspenso poderia nao contar.
#
# Em pedacos (RDX-258): o sleep usa um contador que pode parar com o computador suspenso. Num
# sono unico de 24 horas, a copia atrasava tudo o que ele ficou suspenso; assim, no maximo um pedaco.
dormir() {
  ate=$(($(date +%s) + $1))
  ate_contador=$(($(desde_que_ligou) + $1))
  while true; do
    resta=$((ate - $(date +%s)))
    resta_contador=$((ate_contador - $(desde_que_ligou)))
    [ "$resta" -le "$resta_contador" ] || resta="$resta_contador"
    [ "$resta" -gt 0 ] || return 0
    [ "$resta" -le "$SONO_MAXIMO" ] || resta="$SONO_MAXIMO"
    sleep "$resta" || true
  done
}

manter_recentes() {
  diretorio="$1"
  padrao="$2"
  quantidade="$3"
  fora="${4:-}" # texto no nome que tira o arquivo desta conta
  # a copia recem-feita ocupa uma vaga e nunca sai: com o relogio atrasado, ela parecia a mais velha
  nova="${5:-}"
  [ -z "$nova" ] || quantidade=$((quantidade - 1))
  # com data futura (relogio que ja foi acertado), a copia vai para o fim da lista: na frente, ela segurava a
  # vaga das de verdade, e nunca vencia. Menos a mais nova de todas: se quem esta errado e o relogio de
  # agora, atrasado, ela e a copia boa (RDX-276)
  # shellcheck disable=SC2086
  arquivos_antigos=$(stat -c '%Y %n' "$diretorio"/$padrao 2>/dev/null | sort -rn \
    | awk -v limite=$(($(date +%s) + 86400)) -v fora="$fora" -v nova="$nova" '
        { data = $1; sub(/^[0-9]+ /, "") }
        $0 == nova || (fora != "" && index($0, fora)) { next }
        { print (ficam++ && data > limite ? 0 : data) " " $0 }' \
    | sort -rn | sed 's/^[0-9]* //' | tail -n "+$((quantidade + 1))")
  if [ -n "$arquivos_antigos" ]; then
    echo "$arquivos_antigos" | xargs rm -f
  fi
}

# A Politica de Privacidade promete que dado apagado some das copias em ate 14 dias. Contar so os
# arquivos nao basta: com o computador desligado por dias, as 14 mais recentes ficam mais velhas que
# isso (RDX-258). So roda depois de uma copia nova dar certo. Se alguma guardada tiver mais que o
# dobro do tamanho da nova, algo pode ter sumido do sistema: as antigas ficam ate sair pela conta
# (manter_recentes), e o registro avisa.
apagar_vencidas() {
  nova="$1"
  padrao="$2"
  diretorio=$(dirname "$nova")
  # shellcheck disable=SC2086
  maior=$(stat -c %s "$diretorio"/$padrao 2>/dev/null | sort -n | tail -n 1)
  tamanho=$(stat -c %s "$nova" 2>/dev/null) || return 0
  if [ $((tamanho * 2)) -lt "${maior:-0}" ]; then
    registrar "AVISO: $(basename "$nova") tem menos da metade do tamanho de uma copia guardada. As copias com mais de $PRAZO_DIAS dias foram mantidas: confira" >&2
    return 0
  fi
  # conta so as que sairam de fato: se o rm falhar, o registro nao pode dizer que apagou
  vencidas=$(find "$diretorio" -maxdepth 1 -type f -name "$padrao" -mmin "+$((PRAZO_DIAS * 1440))" ! -path "$nova" -exec rm -f {} \; -print 2>/dev/null | wc -l) || true
  [ "$vencidas" -eq 0 ] || registrar "Apagadas $((vencidas)) copia(s) com mais de $PRAZO_DIAS dias ($padrao)"
  presas=$(find "$diretorio" -maxdepth 1 -type f -name "$padrao" -mmin "+$((PRAZO_DIAS * 1440))" ! -path "$nova" -print 2>/dev/null | wc -l) || true
  [ "$presas" -eq 0 ] || registrar "AVISO: $((presas)) copia(s) com mais de $PRAZO_DIAS dias nao puderam ser apagadas ($padrao): apague a mao" >&2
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
  provisorio="$destino.$$.parcial" # com o numero do processo: --agora pode rodar no mesmo segundo que a diaria
  if pg_dump --format=custom --file="$provisorio" && [ -s "$provisorio" ] \
     && pg_restore --list "$provisorio" >/dev/null 2>&1 \
     && mv "$provisorio" "$destino"; then
    registrar "Postgres OK: $(basename "$destino") ($(wc -c < "$destino") bytes)"
    # backups vazios (de interrupcoes antigas) nao servem para nada e nao podem
    # ocupar a cota de retencao
    find "$PASTA/postgres" -name '*.dump' -size 0 -exec rm -f {} \; 2>/dev/null || true
    # contas separadas (RDX-165): varias publicacoes num dia empurravam para fora as copias
    # diarias, e os dias seguintes, a copia de antes da publicacao
    manter_recentes "$PASTA/postgres" '*.dump' "$RETENCAO" '-antes-da-' "$destino"
    manter_recentes "$PASTA/postgres" '*-antes-da-*.dump' "$RETENCAO_PUBLICACAO"
    apagar_vencidas "$destino" '*.dump'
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
  provisorio="$imagens.$$.parcial"
  if tar -czf "$provisorio" -C "$RAIZ_ORTHANC" orthanc_data && mv "$provisorio" "$imagens"; then
    registrar "Orthanc OK: $(basename "$imagens")"
    manter_recentes "$PASTA/orthanc" '*.tar.gz' "$RETENCAO" '' "$imagens"
    apagar_vencidas "$imagens" '*.tar.gz'
    find "$PASTA/orthanc" -maxdepth 1 -name '*.incompleto' -mmin "+$((PRAZO_DIAS * 1440))" -exec rm -f {} \; 2>/dev/null || true
    return 0
  fi
  mv "$provisorio" "$imagens.incompleto" 2>/dev/null || true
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

# Marcas de ensaios que morreram sem poder dizer (kill -9, computador desligado). Cada ensaio
# tem a sua, com o numero do processo no nome: um ensaio rodado a mao, que pode passar de meia
# hora com COMPLETO=1, continua vivo e nao e dado como morto (RDX-168).
ensaios_mortos() {
  for marca in "$PASTA"/ensaio/em-andamento*; do
    [ -e "$marca" ] || continue
    processo=$(basename "$marca" | sed -n 's/^em-andamento\.\([0-9][0-9]*\)$/\1/p')
    if [ -n "$processo" ]; then
      # o numero pode ter sido reaproveitado por outro programa: confere se e mesmo o ensaio
      if { tr '\0' ' ' <"/proc/$processo/cmdline" | grep -qF "$(basename "$ENSAIO")"; } 2>/dev/null; then continue; fi
    elif [ -z "$(find "$marca" -mmin "+$((ENSAIO_LIMITE / 60 + 1))")" ]; then
      continue # marca do formato antigo, sem o processo: so a idade diz
    fi
    echo "$marca"
  done
}

registrar_mortos() {
  ensaios_mortos | while read -r marca; do
    registrar "ERRO: um ensaio de restauracao foi interrompido antes de terminar" >&2
    BACKUP_PASTA="$PASTA" sh "$ENSAIO" --interrompido "$marca" || true
  done
}

# Restaura a copia num PostgreSQL temporario, 1 vez por semana. Se o ultimo
# ensaio reprovou, repete a cada rodada ate passar.
ensaiar_restauracao() {
  if [ ! -f "$ENSAIO" ]; then
    registrar "Ensaio de restauracao indisponivel: falta $ENSAIO" >&2
    return 0
  fi
  ultimo="$PASTA/ensaio/ultimo.json"
  registrar_mortos
  if grep -q '"aprovado": true' "$ultimo" 2>/dev/null && [ -n "$(find "$ultimo" -mmin "-$ENSAIO_MINUTOS")" ]; then
    return 0
  fi
  registrar "Ensaio de restauracao: inicio"
  if BACKUP_PASTA="$PASTA" com_limite "$ENSAIO_LIMITE" sh "$ENSAIO"; then
    registrar "Ensaio de restauracao APROVADO"
  else
    registrar "ERRO: ensaio de restauracao REPROVADO. Repete na proxima rodada" >&2
    # morto a forca, ele nao teve como gravar o proprio resultado
    registrar_mortos
  fi
}

# segundos desde o inicio da rodada, pelo relogio ou pelo contador: o que tiver andado mais
corrido_da_rodada() {
  a=$(($(date +%s) - inicio))
  b=$(($(desde_que_ligou) - inicio_contador))
  if [ "$a" -gt "$b" ]; then echo "$a"; else echo "$b"; fi
}

# segundos passados, no instante $1, desde a ultima vez que o relogio marcou a hora da copia
desde_a_hora() {
  echo $((($1 + (FUSO - HORA) * 3600 + 172800) % 86400))
}

# ja ha copia (em $2, com o nome $3) feita desde o instante $1? Com data futura, de um relogio que foi
# acertado, nao vale: um computador que desliga toda noite ficaria sem copia nenhuma
copiado_desde() {
  for arquivo in "$2"/$3; do
    case "$arquivo" in *-antes-da-*) continue ;; esac
    [ -s "$arquivo" ] || continue
    feita=$(stat -c %Y "$arquivo" 2>/dev/null) || continue
    if [ "$feita" -ge "$1" ] && [ "$feita" -le $(($(date +%s) + 60)) ]; then return 0; fi
  done
  return 1
}

mkdir -p "$PASTA/postgres" "$PASTA/orthanc"

if [ "${1:-}" = --agora ]; then
  registrar "Copia pedida agora"
  falhou=0
  copiar_banco || falhou=1
  copiar_imagens || falhou=1
  exit "$falhou"
fi

if [ -z "$INTERVALO_FIXO" ]; then
  registrar "Copia diaria as ${HORA}h"
  agora=$(date +%s)
  passou=$(desde_a_hora "$agora")
  if copiado_desde $((agora - passou)) "$PASTA/postgres" 'radix-imago-*.dump' \
     && copiado_desde $((agora - passou)) "$PASTA/orthanc" 'orthanc-dados-*.tar.gz'; then
    registrar "A copia do dia ja foi feita. Proxima em $(((86400 - passou) / 60)) min"
    dormir $((86400 - passou))
  fi
fi

while true; do
  inicio=$(date +%s)
  inicio_contador=$(desde_que_ligou)
  # ate a proxima hora marcada. Se faltar menos de 1 hora, e a mesma vez: a espera pode acabar uns
  # segundos antes da hora, e a copia sairia duas vezes
  INTERVALO="$INTERVALO_FIXO"
  if [ -z "$INTERVALO" ]; then
    INTERVALO=$((86400 - $(desde_a_hora "$inicio")))
    [ "$INTERVALO" -ge 3600 ] || INTERVALO=$((INTERVALO + 86400))
  fi
  registrar "Iniciando backup"
  find "$PASTA/postgres" "$PASTA/orthanc" -name '*.parcial' -mmin +120 -exec rm -f {} \; 2>/dev/null || true

  banco_ok=0
  if copiar_banco; then banco_ok=1; fi
  imagens_ok=0
  if copiar_imagens; then imagens_ok=1; fi

  # So o banco e repetido: a copia das imagens tem varios GB. As tentativas
  # param quando chega a hora da proxima rodada, que copia as imagens tambem.
  while [ "$banco_ok" = 0 ]; do
    registrar "Backup INCOMPLETO: sem copia do banco. Nova tentativa em ${NOVA_TENTATIVA}s" >&2
    dormir "$NOVA_TENTATIVA"
    [ "$(corrido_da_rodada)" -lt "$INTERVALO" ] || break
    if copiar_banco; then banco_ok=1; fi
  done
  if [ "$imagens_ok" = 0 ]; then
    registrar "Backup INCOMPLETO: sem copia das imagens. Nova tentativa na proxima rodada" >&2
  elif [ "$banco_ok" = 1 ]; then
    registrar "Backup concluido - mantendo os $RETENCAO mais recentes de cada tipo"
  fi

  if [ "$banco_ok" = 1 ]; then ensaiar_restauracao; fi

  # a espera continua contando do inicio desta rodada
  falta=$((INTERVALO - $(corrido_da_rodada)))
  if [ "$falta" -gt 0 ]; then dormir "$falta"; fi
done
