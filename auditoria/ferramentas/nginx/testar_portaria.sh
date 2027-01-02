#!/usr/bin/env bash
# Teste do cache da portaria e da compressao do proxy do Orthanc (05/12/2026).
# Precisa do nginx instalado (apt-get install nginx). Roda o arquivo REAL
# orthanc/cors-proxy.conf.template com backend e Orthanc falsos.
# Uso: bash auditoria/ferramentas/nginx/testar_portaria.sh
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd); RAIZ=$(cd "$AQUI/../../.." && pwd); T=$(mktemp -d); chmod 755 "$T"  # os "trabalhadores" do nginx nao sao root
sed -e 's/__ORTHANC_AUTH_BASIC__/eA==/' -e 's/set \$radix_api radix-api;/set $radix_api 127.0.0.1;/' \
    -e 's/set \$radix_orthanc radix-orthanc:8042;/set $radix_orthanc 127.0.0.1:8778;/' -e 's/listen 80;/listen 8081;/' \
    -e "s#/var/cache/nginx/radix_portaria#$T/cache#" -e 's/:8000\/visualizador/:8777\/visualizador/' \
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
# RDX-109 (25/12/2026): recarregar a tomografia nao baixa os cortes de novo
A='multipart/related; type="image/x-jls"; transfer-syntax=1.2.840.10008.1.2.4.80, multipart/related; type="application/octet-stream"; transfer-syntax=*'
C=http://127.0.0.1:8081/dicom-web/studies/1.2.3/series/4/instances/5.7/frames/1
corte() { curl -s -D - -o /dev/null -H Cookie:access_token=A -H 'Accept-Encoding: gzip' "$@" | tr -d '\r'; }
r=$(corte -H "Accept: $A" "$C")
echo "$r" | grep -qi '^etag: W/"radix-5.7-1"$' || falha "corte sem etiqueta: $r"
[ "$(echo "$r" | grep -i '^cache-control:')" = "Cache-Control: private, no-cache" ] || falha "o corte guardado precisa ser perguntado sempre: $r"
antes=$(curl -s http://127.0.0.1:8778/conta)
for e in 'W/"radix-5.7-1"' '"radix-5.7-1"'; do
  r=$(corte -H "Accept: $A" -H "If-None-Match: $e" "$C")
  echo "$r" | head -1 | grep -q ' 304' || falha "o corte igual foi baixado de novo ($e): $r"
  if echo "$r" | grep -qi '^content-type:'; then falha "o 304 trocaria o tipo do corte guardado: $r"; fi
done
[ "$(curl -s http://127.0.0.1:8778/conta)" = "$antes" ] || falha "o corte igual nao precisa ir ao Orthanc"
corte -H "Accept: $A" -H 'If-None-Match: W/"radix-5.8-1"' "$C" | head -1 | grep -q ' 200' || falha "etiqueta de outro corte valeu"
corte -H "Accept: $A" -H 'If-None-Match: ""' "http://127.0.0.1:8081/dicom-web/studies/1.2.3/series" | head -1 | grep -q ' 200' || falha "lista respondeu 304"
# sem permissao, o corte guardado nao abre
corte -H "Accept: $A" -H 'If-None-Match: W/"radix-5.7-1"' "${C/1.2.3/9.9.9}" | head -1 | grep -q ' 403' || falha "o 304 passou na frente da portaria"
# outro formato do mesmo corte, e as listas, seguem sem etiqueta e com os cabecalhos do Orthanc
for r in "$(corte -H 'Accept: image/jpeg' "$C")" "$(corte http://127.0.0.1:8081/dicom-web/studies/1.2.3/series)"; do
  if echo "$r" | grep -qi '^etag: .*radix-'; then falha "etiqueta em outro formato: $r"; fi
  echo "$r" | grep -qi '^cache-control: do-orthanc$' || falha "o cabecalho do Orthanc sumiu: $r"
done
r=$(corte -H "Accept: $A" "${C/5.7/404}")
echo "$r" | head -1 | grep -q ' 404' || falha "corte que nao existe"
if echo "$r" | grep -qi '^etag:'; then falha "erro nao pode ser guardado: $r"; fi
echo "OK: cache da portaria e compressao funcionando; metadados direto do Orthanc; recarregar nao baixa os cortes de novo"
