"""BUG-34 (06/12/2026): a tela pergunta quando a sessao vence, sem renova-la."""
from app.core.config import settings
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def test_sessao_informa_vencimento_sem_renovar(client, criar_usuario):
    cab = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    r = client.get("/auth/sessao", headers=cab)
    assert r.status_code == 200, r.text
    d = r.json()
    assert 0 < d["expira_em"] - d["agora"] <= settings.JWT_EXPIRE_MINUTES * 60
    assert d["limite_em"] is None or d["limite_em"] > d["agora"]
    # perguntar nao renova: nenhum cookie novo
    assert "access_token" not in r.headers.get("set-cookie", "")


def test_sem_sessao_401(client):
    client.cookies.clear()
    assert client.get("/auth/sessao").status_code == 401
