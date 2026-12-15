"""
IP REAL DO VISITANTE ATRAS DA CLOUDFLARE / DO CADDY (13/12/2026).

Achado da conferencia com os "checklists do Instagram" (audio sobre forca
bruta): os dois arquivos de producao tinham FORWARDED_ALLOW_IPS=*. Com "*",
o uvicorn usa o PRIMEIRO endereco do cabecalho X-Forwarded-For, que o proprio
visitante escreve. A Cloudflare apenas ACRESCENTA o endereco real no fim.
Resultado: um robo trocava de "IP" a cada pedido e escapava dos limites por
endereco (login 5/min, "esqueci a senha" 3/min, cadastro), e a auditoria
guardava o endereco inventado.

Correcao: confiar so nas redes internas (onde estao o radix-cloudflared e o
Caddy). Assim vale o ULTIMO endereco externo da lista - o que a Cloudflare
(ou o Caddy) escreveu. Estes testes leem a linha dos arquivos de producao e
passam pedidos pelo mesmo componente do uvicorn que roda no servidor.

Tambem: enderecos IPv6 contam pelo bloco /64 (um unico cliente recebe
trilhoes de enderecos e trocaria a cada tentativa).
"""

import asyncio
import re
from pathlib import Path

import pytest
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.rate_limit import endereco_agrupado

RAIZ = Path(__file__).resolve().parents[2]
ARQUIVOS_DE_PRODUCAO = ["docker-compose.tunel.yml", "docker-compose.prod.yml"]


def _confiaveis(arquivo: str) -> str:
    texto = (RAIZ / arquivo).read_text(encoding="utf-8")
    achados = re.findall(r"^\s*-\s*FORWARDED_ALLOW_IPS=(.+)$", texto, flags=re.MULTILINE)
    assert len(achados) == 1, f"{arquivo}: esperava uma linha FORWARDED_ALLOW_IPS"
    return achados[0].strip()


def _cliente_visto_pela_api(confiaveis: str, quem_conecta: str, x_forwarded_for: str) -> str:
    """Passa um pedido pelo ProxyHeadersMiddleware do uvicorn (o mesmo do
    servidor) e devolve o endereco que a API enxerga."""
    visto = {}

    async def app(scope, receive, send):
        visto["cliente"] = scope["client"][0]

    meio = ProxyHeadersMiddleware(app, trusted_hosts=confiaveis)
    scope = {
        "type": "http", "client": (quem_conecta, 50000), "scheme": "http",
        "headers": [(b"x-forwarded-for", x_forwarded_for.encode())],
    }
    asyncio.run(meio(scope, None, None))
    return visto["cliente"]


@pytest.mark.parametrize("arquivo", ARQUIVOS_DE_PRODUCAO)
def test_producao_nunca_confia_em_qualquer_um(arquivo):
    assert _confiaveis(arquivo) != "*"


@pytest.mark.parametrize("arquivo", ARQUIVOS_DE_PRODUCAO)
def test_endereco_inventado_pelo_visitante_e_ignorado(arquivo):
    # o robo manda "X-Forwarded-For: 6.6.6.6"; a Cloudflare acrescenta o
    # endereco real (203.0.113.9) e o radix-cloudflared (172.18.0.7) entrega
    visto = _cliente_visto_pela_api(_confiaveis(arquivo), "172.18.0.7", "6.6.6.6, 203.0.113.9")
    assert visto == "203.0.113.9"


@pytest.mark.parametrize("arquivo", ARQUIVOS_DE_PRODUCAO)
def test_visitante_comum_continua_com_o_endereco_real(arquivo):
    visto = _cliente_visto_pela_api(_confiaveis(arquivo), "172.18.0.7", "198.51.100.20")
    assert visto == "198.51.100.20"


@pytest.mark.parametrize("arquivo", ARQUIVOS_DE_PRODUCAO)
def test_cabecalho_de_quem_nao_e_intermediario_e_ignorado(arquivo):
    # alguem de fora das redes internas mandando o cabecalho direto
    visto = _cliente_visto_pela_api(_confiaveis(arquivo), "198.51.100.77", "6.6.6.6")
    assert visto == "198.51.100.77"


def test_tunel_deixa_as_portas_so_neste_computador():
    texto = (RAIZ / "docker-compose.tunel.yml").read_text(encoding="utf-8")
    for porta in ("'127.0.0.1:8000:8000'", "'127.0.0.1:3000:3000'", "'127.0.0.1:3001:80'", "'127.0.0.1:8042:80'"):
        assert porta in texto


@pytest.mark.parametrize("endereco,esperado", [
    ("203.0.113.9", "203.0.113.9"),
    ("2001:db8:abcd:12:1::1", "2001:db8:abcd:12::/64"),
    ("2001:db8:abcd:12:ffff:ffff:ffff:ffff", "2001:db8:abcd:12::/64"),
    ("::ffff:203.0.113.9", "203.0.113.9"),
    ("testclient", "testclient"),
])
def test_ipv6_conta_pelo_bloco_64(endereco, esperado):
    assert endereco_agrupado(endereco) == esperado


def test_ipv6_de_blocos_diferentes_nao_se_misturam():
    assert endereco_agrupado("2001:db8:abcd:12::1") != endereco_agrupado("2001:db8:abcd:13::1")
