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
