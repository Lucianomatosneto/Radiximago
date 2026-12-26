"""
A PORTARIA DAS IMAGENS NAO ALTERA METADADOS (06/12/2026, correcao do PR 310).

O PR 310 (BUG-16) desviava os metadados das series para o Radix, que tirava
o tamanho do pixel das radiografias 2D para a regua do OHIF mostrar "px".
Isso partiu de uma suposicao errada, nunca conferida num OHIF de verdade:

- o OHIF 3.9.2 (Cornerstone3D 2.2.20), sem o tamanho do pixel, conta
  1 pixel = 1 mm e escreve "mm" - foi exatamente o que o relatorio de teste
  de 06/12 mediu (1380 mm numa panoramica sem escala);
- as series que o proprio Radix gera a partir da tomografia (panoramica
  reconstruida, cortes transversais: modalidade OT, com PixelSpacing certo)
  eram tratadas como "radiografia 2D" e PERDIAM a escala.

Regra guardada por estes testes (Diretriz Mestra, 10.7 e 11): a escala que
chega ao visualizador e a do arquivo; qualquer mudanca nela so entra com
ensaio no visualizador de verdade. O ensaio do nginx real esta em
auditoria/ferramentas/nginx/testar_portaria.sh.
"""
import hashlib
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
PORTARIA = RAIZ / "orthanc" / "cors-proxy.conf.template"


def test_a_portaria_nao_desvia_metadados_para_o_radix():
    conf = PORTARIA.read_text(encoding="utf-8")
    assert "dicomweb-metadados" not in conf
    # nenhum "location" proprio para /metadata: os metadados seguem pelo
    # "location /", direto para o Orthanc, como qualquer outro pedido DICOMweb
    locais = re.findall(r"^\s*location\s+[^\n{]*\{", conf, flags=re.M)
    assert locais, "o arquivo da portaria mudou de formato; reveja este teste"
    assert not [linha for linha in locais if "metadata" in linha]


def test_a_api_nao_tem_rota_que_reescreve_metadados(client):
    # rota inexistente responde 404 mesmo sem login; rota existente pediria login (401)
    r = client.get("/visualizador/dicomweb-metadados/1.2.3/4.5")
    assert r.status_code == 404


def test_portaria_nova_religa_o_servico():
    # RDX-109: o Nginx so le o arquivo ao ligar, e o "docker compose up" do atualizar.ps1
    # so religa o servico se a definicao dele no docker-compose.yml mudar
    esperado = hashlib.sha256(PORTARIA.read_text(encoding="utf-8").encode()).hexdigest()[:12]
    compose = (RAIZ / "docker-compose.yml").read_text(encoding="utf-8")
    assert f"- RADIX_PORTARIA={esperado}\n" in compose, f"no docker-compose.yml, use RADIX_PORTARIA={esperado}"
