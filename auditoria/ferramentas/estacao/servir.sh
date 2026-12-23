#!/usr/bin/env bash
# BANCADA DA ESTACAO: compila as telas e liga a Estacao com o exame sintetico.
#
# Uso (a partir da raiz do repositorio):
#   bash auditoria/ferramentas/estacao/servir.sh
# Depois abra: http://127.0.0.1:3790/estacao?estudo=1.2.826.0.1.3680043.10.1338.1
#
# Variaveis:
#   PYTHON                  Python com pydicom, numpy e Pillow (padrao python3)
#   BANCADA_SEM_COMPILAR=1  usa a compilacao anterior (se as telas nao mudaram)
# Atencao: a compilacao fica em frontend/.next. Nao rode junto com "npm run dev".
set -euo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TELAS="$(cd "$AQUI/../../../frontend" && pwd)"
PORTA_TELAS=3790
PORTA_SERVIDOR=8790
SERVIDOR="http://127.0.0.1:$PORTA_SERVIDOR"

export NEXT_PUBLIC_API_URL="$SERVIDOR" RADIX_DICOMWEB_INTERNO="$SERVIDOR" NEXT_TELEMETRY_DISABLED=1

cd "$TELAS"
if [ "${BANCADA_SEM_COMPILAR:-}" != "1" ]; then
  npx next build >&2
fi

# os dois programas saem junto com este (Ctrl+C ou fim dos testes)
trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM
# -I: o Python nao carrega nada da pasta atual nem de variaveis do ambiente
"${PYTHON:-python3}" -I "$AQUI/servidor_bancada.py" --porta "$PORTA_SERVIDOR" --telas "http://127.0.0.1:$PORTA_TELAS" &
# em UTC, como na publicacao: a hora das telas tem de vir do navegador (RDX-082)
TZ=UTC node node_modules/next/dist/bin/next start -p "$PORTA_TELAS" -H 127.0.0.1 &
wait -n # se um dos dois cair, a bancada para
