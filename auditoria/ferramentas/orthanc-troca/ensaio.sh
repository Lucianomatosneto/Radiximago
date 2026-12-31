#!/usr/bin/env bash
# ENSAIO DA TROCA DO ORTHANC, ida e volta, com dados inventados (RDX-314).
#
#   bash auditoria/ferramentas/orthanc-troca/ensaio.sh ANTIGA NOVA
#
# ANTIGA e NOVA sao as imagens (orthancteam/orthanc@sha256:...). Quem roda e o GitHub
# (.github/workflows/orthanc-troca.yml), numa maquina descartada no fim. Usa a montagem da
# homologacao, sem as telas, e nunca a producao: para se ja houver um .env nesta pasta ou
# algo da homologacao ligado ou guardado. Roteiro para a producao: docs/TROCA_DO_ORTHANC.md
set -euo pipefail

ANTIGA="${1:?falta a imagem antiga}"
NOVA="${2:?falta a imagem nova}"
AQUI="$(cd "$(dirname "$0")" && pwd)"
cd "$AQUI/../../.."
SAIDA="${SAIDA:-$(mktemp -d)}"
VOLUME=radix-homologacao_orthanc_data
RELATORIO="$SAIDA/relatorio.md"

[ ! -e .env ] || { echo "PAREI: ha um .env nesta pasta. O ensaio so roda numa copia limpa do projeto."; exit 2; }
sobras="$(docker ps -aq --filter name=homologacao-; docker volume ls -q --filter label=com.docker.compose.project=radix-homologacao)"
[ -z "$sobras" ] || { echo "PAREI: ja existe uma homologacao neste computador."; exit 2; }

sortear() { openssl rand -hex "${1:-32}"; }
senha=$(sortear 24)
cat > .env <<ENV
ENVIRONMENT=test
POSTGRES_USER=radix_homologacao
POSTGRES_PASSWORD=$senha
POSTGRES_DB=radix_homologacao
DATABASE_URL=postgresql://radix_homologacao:$senha@radix-postgres:5432/radix_homologacao
JWT_SECRET_KEY=$(sortear)
MFA_TOTP_JANELA=1
ORTHANC_URL=http://radix-orthanc:8042
ORTHANC_USERNAME=admin
ORTHANC_PASSWORD=$(sortear 24)
DICOMWEB_URL=http://radix-orthanc:8042/dicom-web
ANONIMIZACAO_CHAVE_UID=$(sortear)
DADOS_PACIENTE_CHAVE=$(sortear)
WHISPER_CHAVE=$(sortear)
FRONTEND_URL=http://localhost:3100
ENV

montagem() { docker compose -f docker-compose.homologacao.yml -f "$SAIDA/imagem.yml" "$@"; }
dentro() { docker exec -i homologacao-api python - "$@" < "$AQUI/ensaio.py"; }
anotar() { echo "- $*" | tee -a "$RELATORIO"; }
titulo() { printf '\n### %s\n\n' "$*" | tee -a "$RELATORIO"; }
# so le o volume, num container a parte
no_volume() { docker run --rm -i --network none -v "$VOLUME:/dados:ro" postgres:16-alpine "$@"; }
igual() { python3 "$AQUI/ensaio.py" comparar "$SAIDA/$1.json" "$SAIDA/$2.json" "${3:-}"; }

# um comando do roteiro da producao, como esta escrito la, so com os nomes da homologacao
roteiro() {
  comando=$(awk -v marca="<!-- ensaio: $1 -->" '$0 == marca { achou = 1; next } achou && /^```/ { if (dentro) exit; dentro = 1; next } dentro' docs/TROCA_DO_ORTHANC.md |
    sed -E 's/radix-(orthanc|backup|api)\b/homologacao-\1/g')
  [ -n "$comando" ] || { echo "o roteiro nao tem o comando $1" >&2; return 1; }
  pwsh -NoProfile -Command "$comando"
}

usar_imagem() {
  cat > "$SAIDA/imagem.yml" <<YML
services:
  radix-orthanc:
    image: $1
    environment:
      - ORTHANC__DICOM_WEB__SSL=true # como na producao (docker-compose.tunel.yml)
YML
}

# liga o Orthanc com a imagem dada; devolve erro se ele nao responder
ligar_orthanc() {
  usar_imagem "$1"
  montagem up -d --no-deps radix-orthanc
  for _ in $(seq 1 45); do
    if dentro banco > /dev/null 2>&1; then
      anotar "no ar: Orthanc $(versao)"
      return 0
    fi
    sleep 2
  done
  docker logs --tail 40 homologacao-orthanc
  return 1
}

versao() {
  docker exec homologacao-api python -c "
from app.modules import orthanc_client as o; from app.core.config import settings as s
d = o._client.get(s.ORTHANC_URL + '/system').json(); p = o._client.get(s.ORTHANC_URL + '/plugins/dicom-web').json()
print(d['Version'], '| esquema do indice', d['DatabaseVersion'], '| DICOMweb', p['Version'])"
}

# os arquivos como estao no disco, e o desenho do indice, com o Orthanc parado
disco() {
  no_volume sh -c "cd /dados && find . -type f ! -name 'index*' -exec sha256sum {} + | sort -k2" > "$SAIDA/$1.disco"
  mkdir -p "$SAIDA/$1.indice"
  no_volume sh -c 'cd /dados && tar -cf - index*' | tar -xf - -C "$SAIDA/$1.indice"
  python3 - "$SAIDA/$1.indice/index" > "$SAIDA/$1.esquema" <<'PY'
import sqlite3, sys
b = sqlite3.connect(sys.argv[1])
print("integridade:", b.execute("PRAGMA integrity_check").fetchone()[0])
for (texto,) in b.execute("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name"):
    print(" ".join(texto.split()))
for linha in b.execute("SELECT property, value FROM GlobalProperties ORDER BY property"):
    print("propriedade", linha[0], str(linha[1])[:60].replace("\n", " "))
PY
}

# tudo o que o sistema faz com o Orthanc, na versao que estiver no ar
usar_o_sistema() {
  for lote in "${@:2}"; do dentro conferir "$lote" | tail -1 > "$SAIDA/$1.conferir-$lote.json"; done
  dentro anonimizar | tail -1 > "$SAIDA/$1.anonimizar.json"
}
# conferir_banco IMAGENS SEM_ARQUIVO: quantas ha no Orthanc, e quantas fichas ficaram sem imagem
conferir_banco() {
  situacao=$(dentro banco | tail -1)
  esperado="{\"arquivo sem registro\": 0, \"imagens\": $1, \"no banco, sem arquivo\": $2}"
  [ "$situacao" = "$esperado" ] || { echo "banco e Orthanc: esperava $esperado, veio $situacao" >&2; return 1; }
}
fotografar() { dentro retrato | tail -1 > "$SAIDA/$1.json"; }

# ------------------------------------------------------------------ 1. como esta hoje
: > "$RELATORIO"
titulo "1. Imagem antiga, a da produção"
usar_imagem "$ANTIGA"
montagem up -d --build radix-postgres radix-orthanc radix-api radix-orthanc-cors
montagem exec -T radix-api alembic upgrade head
docker exec -u root homologacao-api pip install -q --root-user-action=ignore pynetdicom==3.0.4 # faz o papel do aparelho da rede
ligar_orthanc "$ANTIGA"
montagem exec -T radix-api python -m scripts.semear_homologacao preparar
dentro enviar A
fotografar antes
usar_o_sistema antiga A
conferir_banco 95 0 # 80 cortes da homologacao e 15 do lote A
anotar "guardadas 95 imagens, todas com ficha no banco"

titulo "2. Cópia do volume, com o Orthanc parado"
docker run -d --name homologacao-backup --network none -v "$VOLUME:/orthanc_data:ro" -v "$SAIDA:/backups" postgres:16-alpine sleep infinity
roteiro parar
disco antes
roteiro copiar | tee "$SAIDA/copiar.txt"
grep -qx "COPIA CONFERIDA" "$SAIDA/copiar.txt"
anotar "cópia aberta e conferida: $(wc -l < "$SAIDA/antes.disco") arquivos, mais o índice"
if roteiro copiar > "$SAIDA/copiar2.txt"; then exit 1; fi # a segunda vez nao grava por cima
grep -q "JA EXISTE" "$SAIDA/copiar2.txt"
indice=$(roteiro indice)
[ "$indice" = "ok 0 0" ]
anotar "conferência do índice: $indice"

# ------------------------------------------------------------------ 3. a ida
titulo "3. Ida: imagem nova, no mesmo volume"
ligar_orthanc "$NOVA"
fotografar ida
igual antes ida exato
anotar "arquivos DICOM, índice, anotações e aparelhos: iguais aos de antes"
usar_o_sistema nova A
igual antiga.conferir-A nova.conferir-A exato
anotar "busca e visualização do exame de antes: iguais"
igual antiga.anonimizar nova.anonimizar exato
anotar "anonimização: conteúdo idêntico, byte a byte. Só muda a assinatura do programa que gravou o arquivo"
dentro reenviar A
fotografar reenvio
igual ida reenvio exato
anotar "arquivo repetido é reconhecido, e o guardado não muda"
dentro enviar B
dentro conferir B | tail -1 > "$SAIDA/nova.conferir-B.json"
fotografar depois_da_ida
igual antes depois_da_ida
conferir_banco 110 0
anotar "exame novo entra pela tela e pelo aparelho, é achado e aberto: 110 imagens, todas com ficha"
montagem stop radix-orthanc
disco ida
diff <(grep -Ff <(cut -d' ' -f3 "$SAIDA/antes.disco") "$SAIDA/ida.disco") "$SAIDA/antes.disco"
anotar "no disco, os arquivos de antes não mudaram"
if diff "$SAIDA/antes.esquema" "$SAIDA/ida.esquema"; then anotar "desenho do índice: igual"; else anotar "desenho do índice: MUDOU (diferenças no registro)"; fi

# ------------------------------------------------------------------ 4. a volta, no mesmo volume
titulo "4. Volta: imagem antiga, no mesmo volume já usado pela nova"
ligar_orthanc "$ANTIGA" || { anotar "A VOLTA NO MESMO VOLUME NÃO FUNCIONA: corrigir docs/TROCA_DO_ORTHANC.md"; exit 1; }
fotografar volta
igual depois_da_ida volta exato
usar_o_sistema volta A B
igual antiga.conferir-A volta.conferir-A exato
igual nova.conferir-B volta.conferir-B exato
igual antiga.anonimizar volta.anonimizar exato
dentro reenviar B
fotografar volta_reenvio
igual volta volta_reenvio exato
dentro enviar C
dentro conferir C > /dev/null
conferir_banco 125 0
anotar "a volta no mesmo volume funciona. Nada se perdeu, nem o que chegou com a imagem nova: 125 imagens, todas com ficha"
fotografar antes_da_segunda_ida
ligar_orthanc "$NOVA"
fotografar segunda_ida
igual antes_da_segunda_ida segunda_ida exato
anotar "ida outra vez, depois da volta: tudo igual"

# ------------------------------------------------------------------ 5. a volta, pela copia
titulo "5. Volta pela cópia: volume apagado e refeito"
usar_imagem "$ANTIGA"
montagem up -d --no-deps radix-orthanc # o roteiro parte da versao antiga ja publicada, ligada
roteiro refazer | tee "$SAIDA/refazer.txt"
grep -qx "REFEITO" "$SAIDA/refazer.txt"
roteiro ligar
ligar_orthanc "$ANTIGA"
fotografar pela_copia
igual antes pela_copia exato
usar_o_sistema copia A
igual antiga.conferir-A copia.conferir-A exato
anotar "tudo o que havia antes da troca voltou igual"
conferir_banco 95 30
anotar "o que chegou depois da cópia se perde: 30 fichas ficaram sem imagem"

titulo "Resultado"
anotar "ensaio completo"
