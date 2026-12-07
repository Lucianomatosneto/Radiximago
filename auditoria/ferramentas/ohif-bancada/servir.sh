#!/usr/bin/env bash
# BANCADA DO VISUALIZADOR: prepara e liga o OHIF de verdade para ensaio.
#
# 1) descobre a versao do OHIF que a producao usa (docker-compose.yml);
# 2) baixa o pacote oficial dessa versao (@ohif/app), uma vez so, para .cache/;
# 3) gera o app-config.js do template do repositorio, do MESMO jeito que o
#    container faz (ohif/gerar-config.sh: tira o CRLF e troca a origem);
# 4) liga o servidor de ensaio (servidor.py) em http://127.0.0.1:PORTA.
#
# Uso (a partir da raiz do repositorio):
#   bash auditoria/ferramentas/ohif-bancada/servir.sh
# Variaveis: OHIF_BANCADA_PORTA (padrao 8765), PYTHON (padrao python3; precisa
# de pydicom e numpy, que ja sao bibliotecas do backend).
#
# Quem roda os testes e o Playwright (ele mesmo chama este arquivo):
#   cd auditoria/ferramentas/frontend-testes && npm run ohif
set -euo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$AQUI/../../.." && pwd)"
PORTA="${OHIF_BANCADA_PORTA:-8765}"
PYTHON="${PYTHON:-python3}"

VERSAO="$(grep -oE 'image: ohif/app:v[0-9]+\.[0-9]+\.[0-9]+' "$RAIZ/docker-compose.yml" | head -1 | sed 's/.*:v//')"
if [ -z "$VERSAO" ]; then
  echo "Nao achei a versao do OHIF no docker-compose.yml (linha 'image: ohif/app:vX.Y.Z')." >&2
  exit 1
fi

CACHE="$AQUI/.cache/ohif-$VERSAO"
if [ ! -f "$CACHE/package/dist/index.html" ]; then
  echo "Baixando o OHIF $VERSAO (pacote oficial @ohif/app, cerca de 60 MB; so na primeira vez)..." >&2
  rm -rf "$CACHE"
  mkdir -p "$CACHE"
  (cd "$CACHE" && npm pack "@ohif/app@$VERSAO" --silent >/dev/null && tar -xzf ohif-app-*.tgz && rm -f ohif-app-*.tgz)
fi

CONFIG="$AQUI/.cache/app-config.js"
tr -d '\r' < "$RAIZ/ohif/app-config.template.js" | sed "s|__RADIX_ORIGEM_CONFIAVEL__|http://127.0.0.1:$PORTA|g" > "$CONFIG"

# -I: o Python nao carrega nada da pasta atual nem de variaveis do ambiente
exec "$PYTHON" -I "$AQUI/servidor.py" --dist "$CACHE/package/dist" --config "$CONFIG" --porta "$PORTA"
