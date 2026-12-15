"""
HSTS E SAUDE DETALHADA NO MODO TUNEL (13/12/2026).

Avaliacao OWASP ASVS no endereco publico (app/api.radiximago.com.br):
- faltava o cabecalho Strict-Transport-Security (ASVS 3.4.1): so o Caddy o
  mandava, e no modo tunel (Cloudflare) nao ha Caddy;
- /health/database respondia a qualquer visitante com o estado do banco e
  das migracoes (ASVS 13.4.5): so o Caddy escondia essa rota.
Agora a propria API faz as duas coisas em producao. A saude detalhada fica
para pedidos de dentro do servidor e para administrador/suporte logado (os
paineis Administrativo e Integracoes mostram o estado dos servicos).
Dados inventados.
"""

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.modules.users import UserRole
from tests.conftest import obter_token


@pytest.fixture()
def producao(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")


def _cliente(endereco: str) -> TestClient:
    from app.main import app
    return TestClient(app, client=(endereco, 50000), base_url="https://api.radiximago.com.br")


def test_hsts_em_producao(producao):
    r = _cliente("200.100.50.25").get("/health")
    assert r.headers["strict-transport-security"] == "max-age=31536000"


def test_sem_hsts_fora_de_producao(client):
    # no computador de desenvolvimento (http://localhost) HSTS atrapalharia
    assert "strict-transport-security" not in client.get("/health").headers


@pytest.mark.parametrize("rota", ["/health/database", "/health/orthanc"])
def test_visitante_da_internet_nao_ve_a_saude_detalhada(producao, rota):
    assert _cliente("200.100.50.25").get(rota).status_code == 404


def test_saude_simples_continua_aberta(producao):
    assert _cliente("200.100.50.25").get("/health").json() == {"status": "ok", "service": "radix-api"}


@pytest.mark.parametrize("endereco", ["127.0.0.1", "172.18.0.1", "10.0.0.5", "::1"])
def test_pedido_de_dentro_do_servidor_ve_a_saude(producao, endereco):
    r = _cliente(endereco).get("/health/database")
    assert r.status_code == 200 and r.json()["database"] == "conectado"


@pytest.mark.parametrize("perfil,esperado", [
    (UserRole.administrador, 200), (UserRole.suporte, 200), (UserRole.estudante, 404),
])
def test_paineis_de_administracao_continuam_vendo(client, criar_usuario, monkeypatch, perfil, esperado):
    usuario = criar_usuario(perfil=perfil)
    token = obter_token(client, usuario.email)  # login fora de producao (cookie sem Secure)
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    cliente = _cliente("200.100.50.25")
    cliente.cookies.set("access_token", token)
    assert cliente.get("/health/database").status_code == esperado


# --- cookie de sessao com prefixo __Secure- (ASVS 3.3.1) --------------------

def test_cookie_de_sessao_tem_prefixo_secure_em_producao():
    # em producao o navegador so aceita "__Secure-" vindo por HTTPS e com
    # Secure; fora dela (http://localhost) fica o nome simples
    from app.core.sessao import nome_do_cookie
    assert nome_do_cookie("production") == "__Secure-access_token"
    assert nome_do_cookie("development") == "access_token"
    assert nome_do_cookie("test") == "access_token"


def test_login_em_producao_grava_o_cookie_novo_e_apaga_o_antigo(monkeypatch):
    from starlette.responses import Response
    import app.core.sessao as sessao
    monkeypatch.setattr(sessao, "NOME_COOKIE_TOKEN", sessao.nome_do_cookie("production"))
    monkeypatch.setattr(sessao, "COOKIE_SECURE", True)
    resposta = Response()
    sessao.definir_cookie_token(resposta, "token-inventado")
    cookies = resposta.headers.getlist("set-cookie")
    novo = next(c for c in cookies if c.startswith("__Secure-access_token="))
    assert "secure" in novo.lower() and "httponly" in novo.lower()
    assert any(c.startswith('access_token="";') or c.startswith("access_token=;") for c in cookies)


def test_portaria_das_imagens_le_os_dois_nomes_e_prefere_o_novo():
    from pathlib import Path
    raiz = Path(__file__).resolve().parents[2]
    arquivo = raiz / "orthanc" / "cors-proxy.conf.template"
    if not arquivo.exists():
        pytest.skip("pasta orthanc nao montada neste ambiente de teste")
    texto = arquivo.read_text(encoding="utf-8")
    assert "$cookie_access_token" not in texto  # o Nginx nao enxergaria o nome com hifen
    novo = texto.index("__Secure-access_token=(?<radix_seguro>")
    antigo = texto.index("access_token=(?<radix_simples>")
    assert novo < antigo  # a primeira regra que combina vence: o nome novo
    assert 'proxy_cache_key "$radix_cookie_sessao|' in texto
