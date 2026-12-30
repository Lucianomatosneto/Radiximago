"""
Falha do servidor de e-mail (26/10/2026): antes virava "erro 500" e a tela
so dizia "tente mais tarde". Agora:
- cadastro: resposta 503 com aviso claro + registro na auditoria;
- esqueci a senha: mesma resposta generica de sempre (nao revela e-mails),
  com o registro na auditoria;
- Integracoes: teste do SMTP diz em que etapa falhou, sem enviar nada.
"""

import smtplib
import uuid

import pytest

from app.core import email as modulo_email
from app.modules import auth, instituicoes_router, integracoes_router, orthanc_client, prancha_router, search_router, users_router
from app.modules.access_requests import AccessRequest
from app.modules.audit_logs import AuditLog
from app.modules.instituicoes import Instituicao, PedidoInstituicao, SituacaoPedidoInstituicao
from app.modules.tentar_email import ENVIO_NAO_CONFIRMADO, tentar_email
from app.modules.users import User, UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_prancha import _png


def _falhar(*_a, **_k):
    raise smtplib.SMTPAuthenticationError(535, b"senha recusada")


def test_cadastro_avisa_quando_o_email_falha(client, db, monkeypatch):
    monkeypatch.setattr(auth, "enviar_email_confirmacao_cadastro", _falhar)
    email = f"falha-email-{uuid.uuid4().hex[:8]}@exemplo-radix.com.br"
    try:
        r = client.post("/auth/request-access", json={
            "nome": "Pessoa Teste", "email": email, "senha": "Frase-Bem-Forte-2026", "instituicao": "UFSC",
            "perfil_solicitado": "estudante", "motivo": "teste",
        })
        assert r.status_code == 503, r.text
        assert "e-mail de confirmação" in r.json()["detail"]
        pedido = db.query(AccessRequest).filter(AccessRequest.email == email).first()
        assert pedido is not None
        assert db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.entidade_id == pedido.id).count() == 1
    finally:
        db.rollback()
        from sqlalchemy import text
        db.execute(text("SET LOCAL session_replication_role = replica"))
        db.query(AuditLog).filter(AuditLog.entidade == "access_request").filter(
            AuditLog.entidade_id.in_(db.query(AccessRequest.id).filter(AccessRequest.email == email).scalar_subquery())
        ).delete(synchronize_session=False)
        db.query(AccessRequest).filter(AccessRequest.email == email).delete()
        db.commit()


def test_esqueci_a_senha_continua_generico_quando_o_email_falha(client, db, criar_usuario, monkeypatch):
    monkeypatch.setattr(auth, "enviar_email_redefinicao_senha", _falhar)
    usuario = criar_usuario()
    r = client.post("/auth/forgot-password", json={"email": usuario.email})
    assert r.status_code == 200
    assert "Se esse e-mail" in r.json()["mensagem"]
    assert db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.usuario_id == usuario.id).count() == 1


def test_teste_do_smtp_mostra_a_etapa(client, criar_usuario, monkeypatch):
    class SmtpFalso:
        def __init__(self, *a, **k):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def ehlo(self):
            pass

        def starttls(self):
            pass

        def login(self, *a):
            raise smtplib.SMTPAuthenticationError(535, b"x")

        def noop(self):
            pass

    monkeypatch.setattr(integracoes_router.settings, "SMTP_HOST", "smtp.exemplo")
    monkeypatch.setattr(integracoes_router.settings, "SMTP_USER", "conta")
    monkeypatch.setattr(integracoes_router.smtplib, "SMTP", SmtpFalso)
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    r = client.get("/integracoes/email", headers=h)
    assert r.status_code == 200
    assert r.json()["status"] == "erro" and r.json()["etapa"] == "login" and r.json()["erro"] == "senha_recusada"
    estudante = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    assert client.get("/integracoes/email", headers=estudante).status_code == 403


# --- RDX-244: a decisao ou o envio com o e-mail fora do ar ---------------------------

def _registro(db, usuario, o_que):
    linhas = db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.usuario_id == usuario.id).all()
    assert [linha.detalhes for linha in linhas] == [f"{o_que}: e-mail não enviado (SMTPAuthenticationError)."]


@pytest.mark.parametrize("falha", [True, False])
def test_aprovar_vale_mesmo_sem_o_aviso(client, db, criar_usuario, criar_solicitacao_acesso, monkeypatch, falha):
    admin, pedido = criar_usuario(perfil=UserRole.administrador), criar_solicitacao_acesso()
    monkeypatch.setattr(users_router, "enviar_email_acesso_aprovado", _falhar if falha else lambda *_: None)
    cab = cabecalho_auth(obter_token(client, admin.email))
    r = client.post(f"/users/access-requests/{pedido.id}/approve", headers=cab, json={"perfil_concedido": "estudante"})
    assert r.status_code == 200, r.text
    assert r.json()["email"] == pedido.email and r.json()["aviso_enviado"] is not falha
    assert db.query(User).filter(User.email == pedido.email, User.ativo.is_(True)).count() == 1
    if falha:
        _registro(db, admin, "Aviso de acesso aprovado")
    db.query(User).filter(User.email == pedido.email).delete()
    db.commit()


@pytest.mark.parametrize("falha", [True, False])
def test_rejeitar_vale_mesmo_sem_o_aviso(client, db, criar_usuario, criar_solicitacao_acesso, monkeypatch, falha):
    admin, pedido = criar_usuario(perfil=UserRole.administrador), criar_solicitacao_acesso()
    monkeypatch.setattr(users_router, "enviar_email_acesso_rejeitado", _falhar if falha else lambda *_: None)
    cab = cabecalho_auth(obter_token(client, admin.email))
    r = client.post(f"/users/access-requests/{pedido.id}/reject", headers=cab, json={"motivo": "Fora do escopo."})
    assert r.status_code == 200, r.text
    assert r.json()["aviso_enviado"] is not falha
    db.expire_all()
    assert db.get(AccessRequest, pedido.id).status == "rejeitada"
    if falha:
        _registro(db, admin, "Aviso de solicitação rejeitada")


@pytest.mark.parametrize("modulo, funcao, url, corpo, o_que", [
    (search_router, "enviar_email_imagem_pesquisa", "/search/{id}/send-email", None, "Imagem para o próprio e-mail"),
    (search_router, "enviar_email_imagens_pesquisa_lote", "/search/send-email-lote", "ids", "1 imagens para o próprio e-mail"),
    (prancha_router, "enviar_email_prancha", "/prancha/email", "ids", "Prancha com 1 imagem(ns) para o próprio e-mail"),
])
def test_mandar_imagem_ou_prancha_sem_email_pede_para_conferir(client, db, criar_usuario, criar_ficha, monkeypatch, modulo, funcao, url, corpo, o_que):
    usuario, ficha = criar_usuario(), criar_ficha()
    monkeypatch.setattr(modulo, funcao, _falhar)
    monkeypatch.setattr(orthanc_client, "obter_preview_instancia", lambda _i: _png())
    monkeypatch.setattr(search_router, "_instancias_do_estudo_da_ficha", lambda _f: (None, ["1"]))
    r = client.post(url.format(id=ficha.id), headers=cabecalho_auth(obter_token(client, usuario.email)),
                    json={"curation_ids": [ficha.id]} if corpo else None)
    assert (r.status_code, r.json()["detail"]) == (503, ENVIO_NAO_CONFIRMADO)
    _registro(db, usuario, o_que)
    assert db.query(AuditLog).filter(AuditLog.acao == "prancha_enviada_email", AuditLog.usuario_id == usuario.id).count() == 0


def test_o_registro_tecnico_nao_guarda_o_endereco(db, criar_usuario, caplog):
    def recusar():
        raise smtplib.SMTPRecipientsRefused({"pessoa@exemplo.test": (550, b"nao existe")})

    usuario = criar_usuario()
    assert tentar_email(db, recusar, "Aviso de teste", usuario.id, "user", usuario.id) is False
    assert "SMTPRecipientsRefused" in caplog.text and "pessoa@exemplo.test" not in caplog.text
    assert "pessoa@" not in db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.usuario_id == usuario.id).one().detalhes


@pytest.mark.parametrize("acao, corpo", [("aprovar", {}), ("recusar", {"motivo": "Dados incompletos."})])
def test_instituicao_a_decisao_vale_e_a_resposta_diz_que_o_aviso_nao_saiu(client, db, criar_usuario, monkeypatch, acao, corpo):
    """RDX-248: a falha so ficava no registro tecnico."""
    monkeypatch.setattr(instituicoes_router, "enviar_email", _falhar)
    marca = uuid.uuid4().hex[:8]
    pedido = PedidoInstituicao(nome=f"Faculdade {marca}", pais="Brasil", tipo="universidade_publica", admin_nome="Pessoa Teste",
                               admin_email=f"inst-{marca}@teste.example", admin_senha_hash="x", declarou_representar=True, termo_adesao_versao="1",
                               situacao=SituacaoPedidoInstituicao.pendente)
    db.add(pedido)
    db.commit()
    admin = criar_usuario(perfil=UserRole.administrador)
    r = client.post(f"/instituicoes/pedidos/{pedido.id}/{acao}", headers=cabecalho_auth(obter_token(client, admin.email)), json=corpo)
    try:
        assert r.status_code == 200 and r.json()["aviso_enviado"] is False
        db.refresh(pedido)
        assert pedido.situacao != SituacaoPedidoInstituicao.pendente
        assert db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.usuario_id == admin.id).count() == 1
    finally:
        inst_id, novo_id = r.json().get("instituicao_id"), r.json().get("administrador_id")
        db.delete(pedido)
        db.flush()
        if inst_id:
            novo = db.get(User, novo_id)
            novo.excluido, novo.instituicao_id = True, None
            db.flush()
            db.delete(db.get(Instituicao, inst_id))
        db.commit()


def test_prancha_a_pessoas_diz_a_quantas_o_aviso_nao_saiu(client, db, criar_usuario, criar_ficha, monkeypatch):
    aluno, colega, prof = criar_usuario(), criar_usuario(), criar_usuario(perfil=UserRole.professor)
    ficha = criar_ficha(descricao_didatica="aviso-248")
    monkeypatch.setattr(prancha_router, "enviar_email_link_prancha", lambda para, *a: _falhar() if para == colega.email else None)
    r = client.post("/prancha/enviar", headers=cabecalho_auth(obter_token(client, aluno.email)),
                    json={"curation_ids": [ficha.id], "pessoas": [colega.id, prof.id]})
    assert r.status_code == 200, r.text
    assert r.json()["avisos_que_falharam"] == 1 and "não saíram: 1." in r.json()["mensagem"]
    assert "Cada uma recebe" not in r.json()["mensagem"]
    assert db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.usuario_id == aluno.id).count() == 1


def test_producao_sem_servidor_de_email_nao_diz_que_enviou(client, criar_usuario, criar_ficha, monkeypatch):
    monkeypatch.setattr(modulo_email.settings, "SMTP_HOST", "")
    monkeypatch.setattr(modulo_email.settings, "ENVIRONMENT", "production")
    usuario = criar_usuario()
    ficha = criar_ficha(descricao_didatica="sem-smtp")
    monkeypatch.setattr(orthanc_client, "obter_preview_instancia", lambda _i: _png())
    r = client.post("/prancha/email", headers=cabecalho_auth(obter_token(client, usuario.email)), json={"curation_ids": [ficha.id]})
    assert r.status_code == 503 and r.json()["detail"] == ENVIO_NAO_CONFIRMADO


PESSOA = {"nome": "Nome Do Formulario", "senha": "Frase-Bem-Forte-2026", "perfil_solicitado": "estudante"}
INSTITUICAO = {"nome": "Faculdade Exemplo", "tipo": "universidade_publica", "admin_nome": "Nome Do Formulario",
               "admin_senha": "Frase-Bem-Forte-2026", "declara_representar": True, "aceita_termo_adesao": True}
FORMULARIOS = [("/auth/request-access", "email", PESSOA), ("/instituicoes/cadastro", "admin_email", INSTITUICAO)]


@pytest.mark.parametrize("rota, campo, corpo", [
    *FORMULARIOS, ("/auth/forgot-password", "email", {}),
])
def test_formulario_publico_sem_servidor_de_email_responde_igual_para_todos(client, criar_usuario, monkeypatch, rota, campo, corpo):
    from app.main import app
    app.state.limiter.reset()
    monkeypatch.setattr(modulo_email.settings, "SMTP_HOST", "")
    monkeypatch.setattr(modulo_email.settings, "ENVIRONMENT", "production")
    respostas = [client.post(rota, json={**corpo, campo: e}) for e in (criar_usuario().email, f"novo-{uuid.uuid4().hex[:8]}@teste.example")]
    assert [r.status_code for r in respostas] == [503, 503]
    assert respostas[0].json() == respostas[1].json()


@pytest.mark.parametrize("falha", [False, True])
@pytest.mark.parametrize("rota, campo, corpo", FORMULARIOS)
def test_formulario_publico_manda_um_email_e_responde_igual_com_e_sem_conta(client, db, criar_usuario, monkeypatch, rota, campo, corpo, falha):
    """RDX-252: antes, so quem nao tinha conta recebia e-mail, e so para ele a falha aparecia na resposta."""
    from app.main import app
    app.state.limiter.reset()
    enviados = []

    def enviar(para, assunto, html, **_k):
        enviados.append((para, html))
        if falha:
            _falhar()

    for modulo in (modulo_email, instituicoes_router):
        monkeypatch.setattr(modulo, "enviar_email", enviar)
    antes = db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email").count()
    com_conta, novo = criar_usuario().email, f"novo-{uuid.uuid4().hex[:8]}@teste.example"
    respostas = [client.post(rota, json={**corpo, campo: e}) for e in (com_conta, novo)]
    assert [r.status_code for r in respostas] == ([503, 503] if falha else [201, 201])
    assert respostas[0].json() == respostas[1].json()
    assert [p for p, _ in enviados] == [com_conta, novo]
    # a dona da conta le o proprio nome, e nunca o texto de quem preencheu; e nao recebe link de confirmacao
    assert "Nome Do Formulario" not in enviados[0][1] and "#token=" not in enviados[0][1]
    assert db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email").count() - antes == (2 if falha else 0)


def test_pedido_ja_em_analise_tambem_recebe_email(client, db, monkeypatch):
    from datetime import datetime, timezone

    from app.main import app
    app.state.limiter.reset()
    email = f"analise-{uuid.uuid4().hex[:8]}@teste.example"
    pedido = AccessRequest(nome="Pessoa Real", email=email, senha_hash="x", perfil_solicitado="professor",
                           email_confirmado_em=datetime.now(timezone.utc))
    db.add(pedido)
    db.commit()
    enviados = []
    monkeypatch.setattr(modulo_email, "enviar_email", lambda para, assunto, html, **k: enviados.append(html))
    try:
        assert client.post("/auth/request-access", json={**PESSOA, "email": email}).status_code == 201
        assert len(enviados) == 1 and "está em análise" in enviados[0] and "Pessoa Real" in enviados[0]
    finally:
        db.delete(pedido)
        db.commit()


def test_esqueci_a_senha_responde_antes_de_procurar_a_conta(client, monkeypatch):
    """O tempo do banco e o do servidor de e-mail nao podem dizer se a conta existe."""
    from fastapi import BackgroundTasks

    def nao_pode(*_a, **_k):
        raise AssertionError("abriu o banco antes de responder")

    monkeypatch.setattr(auth, "SessionLocal", nao_pode)
    tarefas = BackgroundTasks()
    auth.solicitar_redefinicao_senha.__wrapped__(None, auth.SolicitarRedefinicao(email="qualquer@teste.example"), tarefas)
    assert len(tarefas.tasks) == 1


@pytest.mark.parametrize("texto", ["a\x00b", "a\ud800b"])
@pytest.mark.parametrize("rota, campo, corpo, livres", [
    (*FORMULARIOS[0], ["nome", "senha", "instituicao", "motivo"]),
    (*FORMULARIOS[1], ["nome", "sigla", "cidade", "uf", "pais", "admin_nome", "admin_cargo", "admin_senha"]),
])
def test_caractere_que_o_banco_recusa_e_422_para_todos(client, criar_usuario, rota, campo, corpo, livres, texto):
    import json

    from app.main import app
    com_conta = criar_usuario().email
    for livre in livres:
        valor = texto if livre != "uf" else texto[1:]
        for email in (com_conta, f"novo-{uuid.uuid4().hex[:8]}@teste.example"):
            app.state.limiter.reset()
            r = client.post(rota, content=json.dumps({**corpo, campo: email, livre: valor}), headers={"Content-Type": "application/json"})
            assert r.status_code == 422, (livre, r.status_code, r.text)
