"""
RESULTADOS DO MODO DESAFIO PARA O PESQUISADOR + AVALIACAO LOCAL (30/11/2026).

Pedido do Luciano: "preciso ter tudo ativado enquanto esta localhost, vamos
testar". O registro so liga por configuracao (padrao desligado - teste em
test_desafio_registro.py); aqui:
- GET /desafio/resultados e SO do administrador;
- estudantes aparecem por CODIGO (P-xxxxxxxx), sempre o mesmo para a mesma
  pessoa, sem nome, e-mail ou numero de cadastro;
- CSV para a analise; cada consulta vai para a auditoria;
- docker-compose: a caixa de e-mail falsa (Mailpit) so sobe com o perfil
  "avaliacao" e so escuta no proprio computador;
- env-producao.example continua com o registro DESLIGADO.
Dados inventados.
"""
from pathlib import Path

import pytest

from app.core.config import settings
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.desafio import codigo_participante
from app.modules.users import UserRole
from tests.test_desafio_registro import _cab

RAIZ = Path(__file__).resolve().parents[2]


@pytest.fixture
def com_tcle_de_teste(monkeypatch):
    monkeypatch.setattr(settings, "DESAFIO_REGISTRO_ATIVO", True)
    monkeypatch.setattr(settings, "TCLE_PESQUISA_VERSAO", "0-teste-local")


def test_resultados_pseudonimizados_so_para_o_administrador(client, db, criar_usuario, criar_ficha, com_tcle_de_teste):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    estudante = criar_usuario(perfil=UserRole.estudante)
    cab_e = _cab(client, estudante)
    assert client.post("/desafio/consentimento", headers=cab_e).status_code == 201
    r = client.post(f"/desafio/{ficha.id}/resultado", headers=cab_e, json={"total_lesoes": 4, "encontradas": 3, "palpites": 5})
    assert r.json() == {"registrado": True, "motivo": None}

    for perfil in (UserRole.estudante, UserRole.professor, UserRole.curador, UserRole.pesquisador):
        assert client.get("/desafio/resultados", headers=_cab(client, criar_usuario(perfil=perfil))).status_code == 403

    admin = criar_usuario(perfil=UserRole.administrador)
    cab_a = _cab(client, admin)
    dados = client.get("/desafio/resultados", headers=cab_a).json()
    assert dados["registro_ativo"] is True and dados["versao_tcle"] == "0-teste-local"
    meus = [i for i in dados["itens"] if i["ficha"] == ficha.id]
    assert len(meus) == 1
    item = meus[0]
    codigo = codigo_participante(estudante.id)
    assert item["participante"] == codigo and codigo.startswith("P-") and len(codigo) == 10
    assert item["encontradas"] == 3 and item["acerto"] == 0.75 and item["versao_tcle"] == "0-teste-local"
    texto = str(dados)
    assert estudante.email not in texto and estudante.nome not in texto and f"'usuario_id'" not in texto

    csv = client.get("/desafio/resultados", headers=cab_a, params={"formato": "csv"})
    assert csv.status_code == 200 and csv.headers["content-type"].startswith("text/csv")
    conteudo = csv.content.decode("utf-8-sig")
    assert conteudo.splitlines()[0].startswith("participante;ficha;tipo_exame")
    assert codigo in conteudo and estudante.email not in conteudo
    assert db.query(AuditLog).filter(AuditLog.acao == "consulta_resultados_desafio", AuditLog.usuario_id == admin.id).count() == 2


def test_codigo_e_estavel_e_diferente_entre_pessoas():
    primeira, segunda = codigo_participante(10), codigo_participante(10)  # estavel entre chamadas (S5863)
    assert primeira == segunda
    assert codigo_participante(10) != codigo_participante(11)


def test_codigo_nao_usa_a_chave_das_sessoes_diretamente():
    """ASVS 11.1.1 (30/11/2026): a chave dos codigos e derivada (HKDF, contexto
    proprio); um HMAC feito direto com a JWT_SECRET_KEY nao reproduz o codigo."""
    import hashlib
    import hmac

    from app.core.config import settings

    direto = "P-" + hmac.new(settings.JWT_SECRET_KEY.encode(), b"desafio:10", hashlib.sha256).hexdigest()[:8]
    assert codigo_participante(10) != direto


def test_caixa_de_email_falsa_so_no_perfil_avaliacao_e_so_local():
    compose = (RAIZ / "docker-compose.yml").read_text(encoding="utf-8")
    bloco = compose.split("radix-mailpit:")[1].split("\n\n")[0]
    assert "profiles: ['avaliacao']" in bloco
    assert "'127.0.0.1:8025:8025'" in bloco
    assert "1025:" not in bloco  # porta SMTP nao publicada (so a rede interna)


def test_producao_continua_com_registro_desligado():
    prod = (RAIZ / "env-producao.example").read_text(encoding="utf-8")
    assert "DESAFIO_REGISTRO_ATIVO=true" not in prod
    assert "teste" not in "".join(l for l in prod.splitlines() if l.startswith("TCLE_PESQUISA_VERSAO"))
