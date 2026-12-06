#!/usr/bin/env bash
# Teste do cache da portaria e da compressao do proxy do Orthanc (05/12/2026).
# Precisa do nginx instalado (apt-get install nginx). Roda o arquivo REAL
# orthanc/cors-proxy.conf.template com backend e Orthanc falsos.
# Uso: bash auditoria/ferramentas/nginx/testar_portaria.sh
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd); RAIZ=$(cd "$AQUI/../../.." && pwd); T=$(mktemp -d); chmod 755 "$T"  # os "trabalhadores" do nginx nao sao root
sed -e 's/__ORTHANC_AUTH_BASIC__/eA==/' -e 's/set \$radix_api radix-api;/set $radix_api 127.0.0.1;/' \
    -e 's/set \$radix_orthanc radix-orthanc;/set $radix_orthanc 127.0.0.1;/' -e 's/listen 80;/listen 8081;/' \
    -e "s#/var/cache/nginx/radix_portaria#$T/cache#" -e 's/:8000\/visualizador/:8777\/visualizador/' -e 's/:8000;/:8777;/' -e 's/:8042;/:8778;/' \
    "$RAIZ/orthanc/cors-proxy.conf.template" > "$T/site.conf"
cat > "$T/nginx.conf" <<CONF
pid $T/nginx.pid; error_log $T/error.log; events {}
http { access_log off; client_body_temp_path $T/b; proxy_temp_path $T/p; fastcgi_temp_path $T/f; uwsgi_temp_path $T/u; scgi_temp_path $T/s;
  include $T/site.conf; }
CONF
python3 "$AQUI/servidores_falsos.py" & PID=$!
trap 'nginx -c "$T/nginx.conf" -s stop 2>/dev/null || true; kill $PID; rm -rf "$T"' EXIT
sleep 1; nginx -t -c "$T/nginx.conf"; nginx -c "$T/nginx.conf"; sleep 0.5
pede() { curl -s -o /dev/null -w '%{http_code}' -H "Cookie:access_token=$1" "http://127.0.0.1:8081$2"; }
conta() { curl -s http://127.0.0.1:8777/conta; }
falha() { echo "FALHOU: $1"; exit 1; }
for i in 1 2 3; do [ "$(pede A /dicom-web/studies/1.2.3/series/4/instances/$i/frames/1)" = 200 ] || falha "corte $i"; done
[ "$(conta)" = 1 ] || falha "3 cortes do mesmo estudo deveriam consultar o backend 1 vez"
[ "$(pede A '/dicom-web/studies/1.2.3/../../9.9.9/series')" = 403 ] || falha "'..' aproveitou o cache"
[ "$(pede A '/dicom-web/studies/1.2.3/%2e%2e/9.9.9/x')" = 403 ] || falha "'%2e%2e' aproveitou o cache"
[ "$(pede A /dicom-web/studies/9.9.9/series)" = 403 ] && [ "$(pede A /dicom-web/studies/9.9.9/series)" = 403 ] || falha "403"
[ "$(conta)" = 5 ] || falha "o 403 nao pode ser guardado"
pede B /dicom-web/studies/1.2.3/series >/dev/null; [ "$(conta)" = 6 ] || falha "outra pessoa usou a resposta guardada"
curl -s -H Cookie:access_token=A -H 'Accept-Encoding: gzip' -D - -o /dev/null http://127.0.0.1:8081/dicom-web/studies/1.2.3/series \
  | grep -qi 'content-encoding: gzip' || falha "listas DICOMweb sem compressao"
# 06/12/2026 (tarde): a portaria NAO altera metadados. O desvio dos metadados das
# series para o Radix (PR 310, BUG-16) foi retirado: o OHIF 3.9.2 conta 1 pixel =
# 1 mm e escreve "mm" quando falta o tamanho do pixel (nao mostra "px"), e as
# series que o proprio Radix gera (modalidade OT) perdiam a escala que tinham.
m=$(curl -s -H Cookie:access_token=A http://127.0.0.1:8081/dicom-web/studies/1.2.3/series/4.5/metadata)
echo "$m" | grep -q 00080018 || falha "os metadados da serie deveriam vir direto do Orthanc: ${m:0:120}"
if echo "$m" | grep -q dicomweb-metadados; then falha "os metadados nao podem ser desviados para o Radix"; fi
[ "$(pede A /dicom-web/studies/9.9.9/series/4/metadata)" = 403 ] || falha "metadados sem permissao"
curl -s -H Cookie:access_token=A http://127.0.0.1:8081/dicom-web/studies/1.2.3/series/4/instances | grep -q 00080018 || falha "listas comuns deveriam ir ao Orthanc"
echo "OK: cache da portaria e compressao funcionando; metadados direto do Orthanc"
