#!/bin/sh
# ENSAIO DE RESTAURACAO do backup diario do banco (02/11/2026).
#
# Um backup que nunca foi restaurado nao e garantia. Este ensaio restaura o
# backup mais recente (nao vazio) e confere se os dados voltaram.
#
# NAO toca no banco do sistema (22/12/2026): liga um PostgreSQL TEMPORARIO dentro
# deste container, sem rede, restaura nele e apaga tudo no fim. Do banco do
# sistema so LE a versao e as contagens, para comparar.
#
# O radix-backup roda este ensaio sozinho uma vez por semana, depois da copia
# (scripts/backup.sh). Para rodar na hora:
#   docker compose exec radix-backup sh /testar-restauracao.sh
# O resultado fica em backups/ensaio e aparece na tela Integracoes. Se o ensaio for morto a
# forca, a rodada seguinte do radix-backup grava que ele foi interrompido.
#
# O que confere:
#   1. o arquivo existe, nao esta vazio e o pg_restore consegue le-lo;
#   2. a restauracao termina sem erro;
#   3. a versao do esquema (alembic) voltou (avisa se o sistema ja esta em outra);
#   4. as tabelas principais voltaram com dados (o sistema pode ter recebido
#      novos registros depois do backup, entao o banco real pode ter MAIS linhas);
#   5. a protecao da auditoria (registros nao podem ser apagados) voltou junto;
#   6. o arquivo mais recente do Orthanc abre e tem tamanho coerente (leitura completa: COMPLETO=1).
set -u

PASTA="${BACKUP_PASTA:-/backups}"
REAL_DB="${PGDATABASE:?PGDATABASE nao definido}"
TEMP_DB="radix_restauracao_teste"
ARQ=""

ok()    { echo "  [OK]    $1"; }
aviso() { echo "  [AVISO] $1"; }
erro()  { echo "  [ERRO]  $1"; FALHAS=$((FALHAS + 1)); }
FALHAS=0
SEM_COMPARAR=0 # tabelas que nao deu para comparar com o banco do sistema
# existe enquanto ESTE ensaio roda; se sobrou, ele foi morto a forca (o backup.sh confere pelo numero do processo)
EM_ANDAMENTO="$PASTA/ensaio/em-andamento.$$"

# Guarda o resultado para a tela Integracoes e uma linha no historico.
registrar_resultado() {
  mkdir -p "$PASTA/ensaio" || return 1
  quando=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  arquivo=$(basename "${ARQ:-nenhum}")
  printf '{"data": "%s", "aprovado": %s, "problemas": %s, "arquivo": "%s", "sem_comparar": %s}\n' "$quando" "$1" "$2" "$arquivo" "$SEM_COMPARAR" >"$PASTA/ensaio/ultimo.json.parcial.$$" \
    && mv "$PASTA/ensaio/ultimo.json.parcial.$$" "$PASTA/ensaio/ultimo.json"
  gravou=$?
  echo "$quando aprovado=$1 problemas=$2 arquivo=$arquivo${3:+ $3}" >>"$PASTA/ensaio/historico.txt"
  rm -f "$EM_ANDAMENTO"
  return $gravou
}

# Chamado pelo backup.sh no lugar do ensaio que nao teve como dizer que falhou.
if [ "${1:-}" = "--interrompido" ]; then
  EM_ANDAMENTO="${2:?falta dizer qual e a marca do ensaio interrompido}"
  registrar_resultado false 1 interrompido
  exit $?
fi

# --- servidor temporario ---
# sobra de um ensaio morto a forca: tem uma copia do banco, nao pode ficar
find /tmp -maxdepth 1 -name 'radix-ensaio.*' -mmin +1440 -exec rm -rf {} + 2>/dev/null
TEMP=$(mktemp -d /tmp/radix-ensaio.XXXXXX) || exit 1
# o PostgreSQL se recusa a rodar como root
como_postgres() { if [ "$(id -u)" = 0 ]; then su -s /bin/sh postgres -c "PATH='$PATH'; $1"; else sh -c "$1"; fi; }
# PGHOST aponta para a pasta temporaria: estes comandos nunca chegam ao sistema
no_temp() { PGHOSTADDR="" PGHOST="$TEMP" PGPORT=5432 PGUSER=ensaio PGPASSWORD="" "$@"; }

ligar_temporario() {
  [ "$(id -u)" != 0 ] || chown postgres "$TEMP" || return 1
  como_postgres "initdb -D '$TEMP/dados' -U ensaio -A trust -E UTF8 --locale=C" >"$TEMP/preparo.log" 2>&1 || return 1
  como_postgres "pg_ctl -D '$TEMP/dados' -l '$TEMP/servidor.log' -w -o \"-c listen_addresses='' -c unix_socket_directories='$TEMP' -c port=5432 -c fsync=off\" start" >>"$TEMP/preparo.log" 2>&1 || return 1
  no_temp psql -d postgres -qAt -c "CREATE DATABASE $TEMP_DB" >>"$TEMP/preparo.log" 2>&1
}

# Sempre roda no fim: sair antes da hora tambem conta como reprovado.
APROVADO=false
encerrar() {
  trap - EXIT
  [ ! -d "$TEMP/dados" ] || como_postgres "pg_ctl -D '$TEMP/dados' -m immediate stop" >/dev/null 2>&1
  rm -rf "$TEMP"
  [ "$APROVADO" = true ] || [ "$FALHAS" -gt 0 ] || FALHAS=1
  observacao=""
  [ "$SEM_COMPARAR" -eq 0 ] || observacao="tabelas-sem-comparar=$SEM_COMPARAR"
  if ! registrar_resultado "$APROVADO" "$FALHAS" "$observacao"; then
    echo "  [ERRO]  nao consegui gravar o resultado em $PASTA/ensaio"
    APROVADO=false
  fi
  [ "$APROVADO" = true ]
  exit $?
}
trap encerrar EXIT
trap 'exit 1' INT TERM

mkdir -p "$PASTA/ensaio" && : >"$EM_ANDAMENTO"

echo "== Ensaio de restauracao do backup do banco =="

# 1. o backup mais recente que nao esta vazio
ARQ=$(ls -1t "$PASTA"/postgres/radix-imago-*.dump 2>/dev/null | while read -r f; do [ -s "$f" ] && echo "$f" && break; done)
[ -n "$ARQ" ] || { erro "nenhum backup do banco com conteudo em $PASTA/postgres"; exit 1; }
TAM=$(wc -c < "$ARQ")
echo "Arquivo: $(basename "$ARQ") ($TAM bytes)"
if pg_restore --list "$ARQ" >/dev/null 2>&1; then ok "o arquivo e legivel pelo pg_restore"; else erro "o pg_restore nao consegue ler o arquivo"; exit 1; fi

# 2. restaura no servidor temporario
if ! ligar_temporario; then
  erro "nao consegui ligar o PostgreSQL temporario (ultimas linhas abaixo)"
  tail -5 "$TEMP/preparo.log"
  exit 1
fi
if no_temp pg_restore -d "$TEMP_DB" --no-owner --no-privileges --exit-on-error "$ARQ" >"$TEMP/restauracao.log" 2>&1; then
  ok "restauracao concluida sem erro"
else
  erro "a restauracao falhou (ultimas linhas abaixo)"; tail -5 "$TEMP/restauracao.log"; exit 1
fi

q_real() { psql -d "$REAL_DB" -qAt -c "$1" 2>/dev/null; }
q_temp() { no_temp psql -d "$TEMP_DB" -qAt -c "$1" 2>/dev/null; }

# 3. versao do esquema
V_REAL=$(q_real "SELECT version_num FROM alembic_version")
V_REST=$(q_temp "SELECT version_num FROM alembic_version")
if [ -z "$V_REST" ]; then
  erro "a versao do esquema nao voltou"
elif [ "$V_REAL" = "$V_REST" ]; then
  ok "versao do esquema igual ao sistema ($V_REST)"
elif [ -z "$V_REAL" ]; then
  aviso "nao consegui ler a versao do sistema para comparar (backup: $V_REST)"
else
  # normal logo depois de publicar: o sistema foi atualizado depois desta copia
  aviso "o sistema esta em outra versao do esquema (sistema: $V_REAL; backup: $V_REST)"
fi

# 4. tabelas principais
echo "  Tabela                    backup   sistema agora"
for T in users audit_logs curations compartilhamentos_imagem sessoes_usuario; do
  N_REST=$(q_temp "SELECT count(*) FROM $T")
  N_REAL=$(q_real "SELECT count(*) FROM $T")
  printf "  %-24s %7s   %7s\n" "$T" "${N_REST:-?}" "${N_REAL:-?}"
  if [ -z "$N_REST" ]; then
    erro "tabela $T nao voltou"
  elif [ -z "$N_REAL" ]; then
    aviso "nao consegui ler a tabela $T no banco do sistema: so sei que ela voltou com $N_REST linha(s)"
    SEM_COMPARAR=$((SEM_COMPARAR + 1))
  elif [ "$T" != sessoes_usuario ] && [ "$N_REST" -eq 0 ] && [ "${N_REAL:-0}" -gt 0 ]; then
    # se for o primeiro registro, feito depois da copia, o ensaio da proxima copia passa
    erro "tabela $T voltou VAZIA, e o sistema tem dados nela"
  elif [ "$T" != sessoes_usuario ] && [ "${N_REAL:-0}" -ge 20 ] && [ "$N_REST" -lt $((N_REAL / 2)) ]; then
    # a copia tem minutos ou dias: menos da metade das linhas nao e crescimento normal
    # (sessoes ficam de fora, porque variam muito)
    erro "tabela $T voltou com menos da metade das linhas do sistema"
  fi
done
USERS=$(q_temp "SELECT count(*) FROM users")
LOGS=$(q_temp "SELECT count(*) FROM audit_logs")
[ "${USERS:-0}" -gt 0 ] && ok "usuarios restaurados ($USERS)" || erro "nenhum usuario restaurado"
[ "${LOGS:-0}" -gt 0 ] && ok "registros de auditoria restaurados ($LOGS)" || erro "auditoria vazia"

# 5. protecao da auditoria
GATILHO=$(q_temp "SELECT count(*) FROM pg_proc WHERE proname = 'radix_auditoria_protegida'")
[ "${GATILHO:-0}" -ge 1 ] && ok "protecao da auditoria (nao apagar/alterar) voltou" || erro "protecao da auditoria NAO voltou"

# 6. ultimo backup do Orthanc. Por padrao a checagem e RAPIDA (o arquivo tem alguns GB e
#    ler tudo no Docker do Windows leva minutos): confere que o arquivo e um .gz valido (assinatura do inicio) e que o
#    tamanho e parecido com o do backup anterior (um arquivo cortado ao meio fica bem menor).
#    Para ler o arquivo inteiro (gzip -t), rode com COMPLETO=1.
ORTS=$(ls -1t "$PASTA"/orthanc/orthanc-dados-*.tar.gz 2>/dev/null)
ORT=$(echo "$ORTS" | sed -n 1p)
ANT=$(echo "$ORTS" | sed -n 2p)
if [ -z "$ORT" ]; then
  erro "nenhum backup do Orthanc encontrado"
else
  T1=$(stat -c %s "$ORT")
  ASSINATURA=$(head -c 2 "$ORT" | od -An -tx1 | tr -d ' \n')
  if [ "$T1" -gt 0 ] && [ "$ASSINATURA" = "1f8b" ]; then
    ok "backup do Orthanc tem formato .gz valido ($(basename "$ORT"), $T1 bytes)"
  else
    erro "backup do Orthanc vazio ou ilegivel: $(basename "$ORT")"
  fi
  if [ -n "$ANT" ]; then
    T0=$(stat -c %s "$ANT")
    if [ "$T1" -ge $((T0 * 8 / 10)) ]; then ok "tamanho coerente com o backup anterior ($T1 x $T0 bytes)"; else erro "backup do Orthanc bem menor que o anterior ($T1 x $T0): pode estar cortado"; fi
  fi
  if [ "${COMPLETO:-0}" = "1" ]; then
    echo "  ... lendo o arquivo inteiro do Orthanc (pode demorar varios minutos)"
    if gzip -t "$ORT" 2>/dev/null; then ok "arquivo do Orthanc integro de ponta a ponta"; else erro "arquivo do Orthanc corrompido (gzip -t)"; fi
  fi
fi

echo
if [ "$FALHAS" -eq 0 ]; then
  APROVADO=true
  echo "RESULTADO: ENSAIO APROVADO. O backup restaura e os dados voltam."
  [ "$SEM_COMPARAR" -eq 0 ] || echo "ATENCAO: $SEM_COMPARAR tabela(s) nao foram comparadas com o banco do sistema, que nao respondeu."
else
  echo "RESULTADO: $FALHAS PROBLEMA(S). Veja os [ERRO] acima."
fi
