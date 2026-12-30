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


# --- saude geral, para o vigia de fora (RDX-076) -----------------------------

def _parado(*_a, **_k):
    raise RuntimeError("radix-postgres:5432 recusou a conexao")


@pytest.mark.parametrize("parado", [None, "banco", "imagens"])
def test_saude_geral_diz_so_se_esta_inteiro(producao, monkeypatch, parado):
    import app.main as main
    monkeypatch.setattr(main.orthanc_client, "conferir_no_ar", _parado if parado == "imagens" else lambda: None)
    if parado == "banco":
        from app.core import saude_banco
        monkeypatch.setattr(saude_banco.settings, "DATABASE_URL", "postgresql+psycopg2://u:x@127.0.0.1:1/radix_test")
    r = _cliente("200.100.50.25").get("/health/geral")
    # o visitante nao fica sabendo qual parte parou, nem onde ela roda
    assert (r.status_code, r.json()) == ((503, {"status": "erro"}) if parado else (200, {"status": "ok"}))


def test_banco_travado_responde_503_no_prazo_e_volta_sozinho(producao, monkeypatch):
    """RDX-169: o banco aceita a conexao e nunca responde. Nada fica preso: quando ele volta, a rota volta."""
    import socket
    import time

    import app.main as main
    from app.core import saude_banco

    monkeypatch.setattr(main.orthanc_client, "conferir_no_ar", lambda: None)
    monkeypatch.setattr(main, "conferir_banco", lambda: saude_banco.conferir_banco(0.3))
    certo = saude_banco.settings.DATABASE_URL
    cliente = _cliente("200.100.50.25")
    with socket.create_server(("127.0.0.1", 0)) as mudo:
        monkeypatch.setattr(saude_banco.settings, "DATABASE_URL", f"postgresql+psycopg2://u:x@127.0.0.1:{mudo.getsockname()[1]}/radix_test")
        for _ in range(4):
            inicio = time.monotonic()
            r = cliente.get("/health/geral")
            assert (r.status_code, r.json()) == (503, {"status": "erro"})
            assert time.monotonic() - inicio < 3
        monkeypatch.setattr(saude_banco.settings, "DATABASE_URL", certo)
        assert cliente.get("/health/geral").status_code == 200


def test_consulta_sem_resposta_tambem_tem_prazo(monkeypatch):
    """O banco trava depois de aceitar a entrada."""
    from app.core import saude_banco

    class Conexao:
        fechada, respostas = False, [saude_banco.extensions.POLL_OK]
        lado = __import__("socket").socketpair()

        def poll(self):
            return self.respostas.pop() if self.respostas else saude_banco.extensions.POLL_READ

        def fileno(self):
            return self.lado[0].fileno()

        def cursor(self):
            import contextlib
            return contextlib.nullcontext(type("Cursor", (), {"execute": lambda *_a: None})())

        def close(self):
            self.fechada = True

    conexao = Conexao()
    monkeypatch.setattr(saude_banco.psycopg2, "connect", lambda *_a, **_k: conexao)
    with pytest.raises(TimeoutError):
        saude_banco.conferir_banco(0.1)
    assert conexao.fechada
    for lado in conexao.lado:
        lado.close()


def test_todas_as_conexoes_ocupadas_conta_como_parado(producao, monkeypatch):
    import app.main as main
    monkeypatch.setattr(main.orthanc_client, "conferir_no_ar", lambda: None)
    abertas = [main.engine.connect() for _ in range(main.CONEXOES_MAXIMAS - main.engine.pool.checkedout())]
    try:
        assert _cliente("200.100.50.25").get("/health/geral").status_code == 503
    finally:
        for conexao in abertas:
            conexao.close()
    assert _cliente("200.100.50.25").get("/health/geral").status_code == 200


def test_saude_geral_tem_limite_de_pedidos(producao, monkeypatch):
    import app.main as main
    monkeypatch.setattr(main.orthanc_client, "conferir_no_ar", lambda: None)
    monkeypatch.setattr(main.limiter, "enabled", True)
    main.limiter.reset()
    try:
        cliente = _cliente("200.100.50.25")
        assert [cliente.get("/health/geral").status_code for _ in range(21)] == [200] * 20 + [429]
    finally:
        main.limiter.reset()


def test_servidor_de_imagens_com_erro_conta_como_parado(monkeypatch):
    import httpx
    from app.modules import orthanc_client
    for codigo, certo in ((200, True), (500, False)):
        monkeypatch.setattr(orthanc_client._client, "get", lambda url, timeout, c=codigo: httpx.Response(c, request=httpx.Request("GET", url)))
        if certo:
            orthanc_client.conferir_no_ar()
        else:
            with pytest.raises(httpx.HTTPStatusError):
                orthanc_client.conferir_no_ar()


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
