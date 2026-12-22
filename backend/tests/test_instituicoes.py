"""
INSTITUICOES E ADMINISTRADOR DA INSTITUICAO (30/11/2026 - especificacao de
18/11/2026, decisoes de 19/11/2026; etapa 1: servidor).

Testes "deve funcionar" e, principalmente, "DEVE NEGAR" (especificacao,
secao 6): o administrador da instituicao A nunca ve nem mexe em pessoas da
instituicao B, nunca concede perfis de poder, nunca cria administradores,
nao ve a auditoria geral; com a instituicao suspensa nao age; ninguem vira
administrador sozinho. Dados inventados.
"""
import re
import uuid

import pytest

from app.core.security import gerar_hash_senha
from app.modules.access_requests import AccessRequest, IntencaoPerfil, StatusSolicitacaoAcesso
from app.modules.audit_logs import AuditLog
from app.modules.instituicoes import IndicacaoAdministrador, Instituicao, PedidoInstituicao, SituacaoInstituicao, TipoInstituicao
from app.modules.users import User, UserRole
from tests.conftest import SENHA_TESTE, cabecalho_auth, obter_token


def _cab(client, usuario):
    from app.main import app
    app.state.limiter.reset()
    return cabecalho_auth(obter_token(client, usuario.email))


@pytest.fixture
def instituicoes(db):
    criadas = []

    def _criar(situacao=SituacaoInstituicao.ativa):
        inst = Instituicao(nome=f"Instituição Teste {uuid.uuid4().hex[:8]}", sigla="IT", tipo=TipoInstituicao.universidade_publica,
                           situacao=situacao)
        db.add(inst)
        db.commit()
        db.refresh(inst)
        criadas.append(inst.id)
        return inst

    yield _criar
    db.rollback()
    for iid in criadas:
        db.query(IndicacaoAdministrador).filter(IndicacaoAdministrador.instituicao_id == iid).delete()
        db.query(AccessRequest).filter(AccessRequest.instituicao_id == iid).delete()
        db.query(PedidoInstituicao).filter(PedidoInstituicao.instituicao_id == iid).delete()
        db.query(User).filter(User.instituicao_id == iid).update({User.instituicao_id: None})
    db.commit()
    for iid in criadas:
        db.query(Instituicao).filter(Instituicao.id == iid).delete()
    db.commit()


@pytest.fixture
def pessoa(db, criar_usuario):
    def _criar(perfil, inst):
        u = criar_usuario(perfil=perfil)
        u.instituicao_id = inst.id if inst else None
        db.commit()
        return u
    return _criar


def _pedido_acesso(db, inst, perfil=IntencaoPerfil.PROFESSOR):
    p = AccessRequest(nome="Pessoa Pedido", email=f"pedido-{uuid.uuid4().hex[:8]}@teste.example",
                      senha_hash=gerar_hash_senha(SENHA_TESTE), perfil_solicitado=perfil,
                      instituicao=inst.nome if inst else None, instituicao_id=inst.id if inst else None)
    from datetime import datetime, timezone
    p.email_confirmado_em = datetime.now(timezone.utc)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


# ------------------------------------------------------------------ instituicao parceira (21/12/2026)
def test_admin_marca_e_desmarca_instituicao_parceira(client, db, criar_usuario, instituicoes):
    inst = instituicoes()
    admin = criar_usuario(perfil=UserRole.administrador)
    cab = _cab(client, admin)
    # marca
    r = client.patch(f"/instituicoes/{inst.id}/parceira", json={"parceira": True}, headers=cab)
    assert r.status_code == 200, r.text
    assert r.json()["parceira"] is True
    db.refresh(inst)
    assert inst.parceira is True
    # auditado
    assert db.query(AuditLog).filter(AuditLog.acao == "instituicao_parceira_alterada", AuditLog.entidade_id == inst.id).first() is not None
    # desmarca
    r2 = client.patch(f"/instituicoes/{inst.id}/parceira", json={"parceira": False}, headers=cab)
    assert r2.status_code == 200 and r2.json()["parceira"] is False
    # instituicao inexistente -> 404
    assert client.patch("/instituicoes/99999/parceira", json={"parceira": True}, headers=cab).status_code == 404


def test_nao_admin_nao_marca_parceira(client, criar_usuario, instituicoes, pessoa):
    inst = instituicoes()
    prof = pessoa(UserRole.professor, inst)
    r = client.patch(f"/instituicoes/{inst.id}/parceira", json={"parceira": True}, headers=_cab(client, prof))
    assert r.status_code == 403


def test_planos_info_reconhece_membro_de_parceira(client, db, criar_usuario, instituicoes, pessoa):
    from app.core.config import settings
    inst = instituicoes()
    inst.parceira = True
    db.commit()
    membro = pessoa(UserRole.professor, inst)
    corpo = client.get("/planos/info", headers=_cab(client, membro)).json()
    assert corpo["workstation"]["sou_parceiro"] is True
    assert corpo["workstation"]["meu_preco"] == settings.PLANO_PRECO_WORKSTATION_PARCEIRA
    # quem não é de parceira paga o preço cheio
    de_fora = criar_usuario(perfil=UserRole.professor)
    corpo2 = client.get("/planos/info", headers=_cab(client, de_fora)).json()
    assert corpo2["workstation"]["sou_parceiro"] is False
    assert corpo2["workstation"]["meu_preco"] == settings.PLANO_PRECO_WORKSTATION_MENSAL


# ------------------------------------------------------------------ cadastro publico -> aprovacao
CADASTRO = {
    "nome": "Faculdade de Odontologia Exemplo", "sigla": "FOE", "cidade": "Florianópolis", "uf": "SC",
    "pais": "Brasil", "tipo": "faculdade", "admin_nome": "Admin Exemplo", "admin_cargo": "Coordenação",
    "admin_senha": "Senha-Forte-Exemplo-2026!", "declara_representar": True, "aceita_termo_adesao": True,
}


def test_cadastro_confirmacao_e_aprovacao_criam_instituicao_e_1o_admin(client, db, criar_usuario, monkeypatch):
    from app.modules import instituicoes_router
    enviados = []
    monkeypatch.setattr(instituicoes_router, "enviar_email", lambda para, assunto, corpo: enviados.append((para, corpo)))
    email = f"inst-{uuid.uuid4().hex[:8]}@teste.example"
    nome = f"Faculdade Exemplo {uuid.uuid4().hex[:6]}"
    from app.main import app
    app.state.limiter.reset()
    r = client.post("/instituicoes/cadastro", json={**CADASTRO, "nome": nome, "admin_email": email})
    assert r.status_code == 201, r.text
    token = re.search(r"#token=([\w\-]+)", enviados[-1][1]).group(1)
    # sem confirmar, o pedido nao aparece para o Radix
    admin = criar_usuario(perfil=UserRole.administrador)
    cab = _cab(client, admin)
    assert all(p["admin_email"] != email for p in client.get("/instituicoes/pedidos", headers=cab).json())
    assert client.post("/instituicoes/confirmar-email", json={"token": token, "senha": "errada-123"}).status_code == 401
    assert client.post("/instituicoes/confirmar-email", json={"token": token, "senha": CADASTRO["admin_senha"]}).status_code == 200
    pedido = next(p for p in client.get("/instituicoes/pedidos", headers=cab).json() if p["admin_email"] == email)
    r = client.post(f"/instituicoes/pedidos/{pedido['id']}/aprovar", headers=cab, json={"nome": nome + " (ajustado)", "sigla": "FOEX"})
    assert r.status_code == 200, r.text
    inst = db.get(Instituicao, r.json()["instituicao_id"])
    novo = db.get(User, r.json()["administrador_id"])
    assert inst.nome.endswith("(ajustado)") and inst.sigla == "FOEX" and inst.situacao == SituacaoInstituicao.ativa
    assert novo.perfil == UserRole.administrador_instituicao and novo.instituicao_id == inst.id
    assert db.query(AuditLog).filter(AuditLog.acao == "aprovacao_instituicao", AuditLog.entidade_id == inst.id).count() == 1
    # aparece na lista publica (so nome e sigla)
    lista = client.get("/instituicoes/lista", params={"q": "ajustado"}).json()
    assert any(i["id"] == inst.id and set(i) == {"id", "nome", "sigla"} for i in lista)
    # limpeza
    db.query(PedidoInstituicao).filter(PedidoInstituicao.instituicao_id == inst.id).delete()
    novo.excluido = True
    novo.instituicao_id = None
    db.commit()
    db.delete(inst)
    db.commit()


def test_cadastro_exige_declaracao_e_termo_e_nao_revela_email_existente(client, criar_usuario, monkeypatch):
    from app.modules import instituicoes_router
    monkeypatch.setattr(instituicoes_router, "enviar_email", lambda *a, **k: None)
    from app.main import app
    app.state.limiter.reset()
    sem = client.post("/instituicoes/cadastro", json={**CADASTRO, "admin_email": "x@teste.example", "aceita_termo_adesao": False})
    assert sem.status_code == 422
    existente = criar_usuario()
    a = client.post("/instituicoes/cadastro", json={**CADASTRO, "nome": "Outra Exemplo", "admin_email": existente.email})
    b = client.post("/instituicoes/cadastro", json={**CADASTRO, "nome": "Mais Uma Exemplo", "admin_email": f"novo-{uuid.uuid4().hex[:6]}@teste.example"})
    assert a.status_code == b.status_code == 201 and a.json() == b.json()


def test_lista_publica_so_mostra_ativas(client, instituicoes):
    ativa, suspensa = instituicoes(), instituicoes(SituacaoInstituicao.suspensa)
    ids = {i["id"] for i in client.get("/instituicoes/lista").json()}
    assert ativa.id in ids and suspensa.id not in ids


# ------------------------------------------------------------------ escopo do administrador da instituicao
def test_admin_da_instituicao_so_ve_e_gerencia_a_propria(client, db, instituicoes, pessoa):
    a, b = instituicoes(), instituicoes()
    gestor = pessoa(UserRole.administrador_instituicao, a)
    prof_a, est_a, cur_a = pessoa(UserRole.professor, a), pessoa(UserRole.estudante, a), pessoa(UserRole.curador, a)
    prof_b = pessoa(UserRole.professor, b)
    suporte_a = pessoa(UserRole.suporte, a)  # perfil de poder: fora do escopo mesmo sendo da instituicao
    cab = _cab(client, gestor)

    ids = {u["id"] for u in client.get("/users/", headers=cab).json()}
    assert {prof_a.id, est_a.id, cur_a.id} <= ids
    assert prof_b.id not in ids and suporte_a.id not in ids and gestor.id not in ids

    # DEVE NEGAR (404, sem revelar que existe): pessoa de B e perfil de poder de A
    for alvo in (prof_b, suporte_a):
        assert client.get(f"/users/{alvo.id}", headers=cab).status_code == 404
        assert client.patch(f"/users/{alvo.id}/block", headers=cab).status_code == 404
        assert client.post(f"/users/{alvo.id}/encerrar-sessoes", headers=cab).status_code == 404
        r = client.post(f"/users/{alvo.id}/redefinir-segundo-fator", headers=cab,
                        json={"meios": ["presencial", "videochamada"], "procedimento_seguido": True})
        assert r.status_code == 404
    db.refresh(prof_b)
    assert not prof_b.bloqueado

    # DEVE FUNCIONAR com a propria instituicao (e fica na auditoria)
    assert client.patch(f"/users/{prof_a.id}/block", headers=cab).status_code == 200
    db.refresh(prof_a)
    assert prof_a.bloqueado
    registro = db.query(AuditLog).filter(AuditLog.acao == "bloqueio_usuario", AuditLog.entidade_id == prof_a.id).first()
    assert f"administrador da instituição #{a.id}" in registro.detalhes


def test_admin_da_instituicao_pedidos_so_da_propria_e_so_4_perfis(client, db, instituicoes, pessoa):
    a, b = instituicoes(), instituicoes()
    gestor = pessoa(UserRole.administrador_instituicao, a)
    cab = _cab(client, gestor)
    pedido_a, pedido_b, sem_inst = _pedido_acesso(db, a), _pedido_acesso(db, b), _pedido_acesso(db, None)
    ids = {p["id"] for p in client.get("/users/access-requests", headers=cab).json()}
    assert pedido_a.id in ids and pedido_b.id not in ids and sem_inst.id not in ids
    assert client.post(f"/users/access-requests/{pedido_b.id}/approve", headers=cab, json={"perfil_concedido": "professor"}).status_code == 404
    assert client.post(f"/users/access-requests/{pedido_b.id}/reject", headers=cab, json={"motivo": "x"}).status_code == 404
    for perfil, codigo in (("administrador", 403), ("suporte", 403), ("administrador_instituicao", 422)):
        assert client.post(f"/users/access-requests/{pedido_a.id}/approve", headers=cab, json={"perfil_concedido": perfil}).status_code == codigo
    r = client.post(f"/users/access-requests/{pedido_a.id}/approve", headers=cab, json={"perfil_concedido": "professor"})
    assert r.status_code == 200, r.text
    novo = db.query(User).filter(User.email == pedido_a.email).first()
    assert novo.instituicao_id == a.id and novo.perfil == UserRole.professor
    novo.excluido = True  # a auditoria e protegida (nao se apaga); a conta de teste so sai de circulacao
    novo.instituicao_id = None
    db.commit()


def test_admin_da_instituicao_nao_tem_poderes_gerais(client, instituicoes, pessoa):
    a = instituicoes()
    cab = _cab(client, pessoa(UserRole.administrador_instituicao, a))
    assert client.post("/users/", headers=cab, json={"nome": "X", "email": "x@teste.example", "senha": "Senha-Forte-2026!", "perfil": "estudante"}).status_code == 403
    assert client.get("/users/deleted", headers=cab).status_code == 403
    assert client.get("/admin/audit-logs", headers=cab).status_code == 403
    assert client.get("/instituicoes", headers=cab).status_code == 403
    assert client.get("/instituicoes/pedidos", headers=cab).status_code == 403
    assert client.get(f"/instituicoes/{a.id}", headers=cab).status_code == 403
    assert client.patch(f"/instituicoes/{a.id}", headers=cab, json={"situacao": "ativa"}).status_code == 403


def test_instituicao_suspensa_tira_os_poderes_do_admin(client, db, instituicoes, pessoa):
    a = instituicoes()
    gestor = pessoa(UserRole.administrador_instituicao, a)
    alvo = pessoa(UserRole.estudante, a)
    cab = _cab(client, gestor)
    a.situacao = SituacaoInstituicao.suspensa
    db.commit()
    assert client.get("/users/", headers=cab).status_code == 403
    assert client.patch(f"/users/{alvo.id}/block", headers=cab).status_code == 403
    assert client.get("/instituicoes/minha", headers=cab).status_code == 403


def test_atividades_so_das_pessoas_da_instituicao(client, db, instituicoes, pessoa):
    a, b = instituicoes(), instituicoes()
    gestor = pessoa(UserRole.administrador_instituicao, a)
    de_a, de_b = pessoa(UserRole.estudante, a), pessoa(UserRole.estudante, b)
    db.add_all([AuditLog(usuario_id=de_a.id, acao="teste_atividade_a", resultado="sucesso", detalhes="segredo de A"),
                AuditLog(usuario_id=de_b.id, acao="teste_atividade_b", resultado="sucesso", detalhes="segredo de B")])
    db.commit()
    itens = client.get("/instituicoes/minha/atividades", headers=_cab(client, gestor)).json()
    acoes = {i["acao"] for i in itens}
    assert "teste_atividade_a" in acoes and "teste_atividade_b" not in acoes
    assert all("detalhes" not in i for i in itens)


# ------------------------------------------------------------------ 2o administrador (I5)
def test_indicacao_so_vale_com_aprovacao_do_radix(client, db, criar_usuario, instituicoes, pessoa):
    a, b = instituicoes(), instituicoes()
    gestor = pessoa(UserRole.administrador_instituicao, a)
    colega, de_b = pessoa(UserRole.professor, a), pessoa(UserRole.professor, b)
    cab = _cab(client, gestor)
    assert client.post("/instituicoes/minha/indicar-administrador", headers=cab, json={"usuario_id": de_b.id}).status_code == 404
    r = client.post("/instituicoes/minha/indicar-administrador", headers=cab, json={"usuario_id": colega.id})
    assert r.status_code == 201
    db.refresh(colega)
    assert colega.perfil == UserRole.professor  # ainda nao vale
    admin = criar_usuario(perfil=UserRole.administrador)
    cab_r = _cab(client, admin)
    assert client.post(f"/instituicoes/indicacoes/{r.json()['indicacao_id']}/aprovar", headers=cab_r).status_code == 200
    db.refresh(colega)
    assert colega.perfil == UserRole.administrador_instituicao


# ------------------------------------------------------------------ pedido de acesso com instituicao (I8)
def test_pedido_de_acesso_escolhe_instituicao_ativa(client, db, instituicoes, monkeypatch):
    from app.modules import auth
    monkeypatch.setattr(auth, "enviar_email_confirmacao_cadastro", lambda *a, **k: None)
    from app.main import app
    app.state.limiter.reset()
    ativa, suspensa = instituicoes(), instituicoes(SituacaoInstituicao.suspensa)
    base = {"nome": "Pessoa Exemplo", "senha": "Senha-Forte-Exemplo-2026!", "perfil_solicitado": "professor"}
    r = client.post("/auth/request-access", json={**base, "email": f"p-{uuid.uuid4().hex[:6]}@teste.example", "instituicao_id": suspensa.id})
    assert r.status_code == 422
    email = f"p-{uuid.uuid4().hex[:6]}@teste.example"
    assert client.post("/auth/request-access", json={**base, "email": email, "instituicao_id": ativa.id}).status_code == 201
    pedido = db.query(AccessRequest).filter(AccessRequest.email == email).first()
    assert pedido.instituicao_id == ativa.id and pedido.instituicao == ativa.nome


# ------------------------------------------------------------------ administrador do Radix
def test_radix_nao_cria_admin_de_instituicao_direto_e_vincula_nomes_antigos(client, db, criar_usuario, instituicoes):
    admin = criar_usuario(perfil=UserRole.administrador)
    cab = _cab(client, admin)
    r = client.post("/users/", headers=cab, json={"nome": "X", "email": f"x-{uuid.uuid4().hex[:6]}@teste.example",
                                                  "senha": "Senha-Forte-Exemplo-2026!", "perfil": "administrador_instituicao"})
    assert r.status_code == 422
    inst = instituicoes()
    texto = f"Universidade Antiga {uuid.uuid4().hex[:6]}"
    antigos = [criar_usuario(), criar_usuario(), criar_usuario(perfil=UserRole.administrador)]
    for u in antigos:
        u.instituicao = texto
    db.commit()
    assert any(n["texto"] == texto and n["pessoas"] == 3 for n in client.get("/instituicoes/nomes-antigos", headers=cab).json())
    r = client.post(f"/instituicoes/{inst.id}/vincular-nomes", headers=cab, json={"textos": [texto]})
    assert r.json()["vinculadas"] == 2  # o administrador geral nunca muda de escopo por aqui
    filtrados = {u["id"] for u in client.get("/users/", headers=cab, params={"instituicao_id": inst.id}).json()}
    assert filtrados == {antigos[0].id, antigos[1].id}
    assert client.patch(f"/instituicoes/{inst.id}", headers=cab, json={"situacao": "suspensa"}).json()["situacao"] == "suspensa"
    assert db.query(AuditLog).filter(AuditLog.acao == "suspensao_instituicao", AuditLog.entidade_id == inst.id).count() == 1


def test_admin_da_instituicao_exige_2_etapas():
    from app.modules.mfa import PERFIS_MFA_OBRIGATORIO
    assert UserRole.administrador_instituicao in PERFIS_MFA_OBRIGATORIO


def test_cadastro_publico_tem_limite_de_tentativas(client, monkeypatch):
    """ASVS 2.4.1 / anti-abuso da especificacao (secao 6): o cadastro publico
    de instituicao aceita no maximo 3 por minuto por endereco."""
    from app.main import app
    from app.modules import instituicoes_router
    monkeypatch.setattr(instituicoes_router, "enviar_email", lambda *a, **k: None)
    app.state.limiter.reset()
    codigos = [client.post("/instituicoes/cadastro", json={**CADASTRO, "nome": f"Limite Exemplo {n}",
                                                            "admin_email": f"lim-{uuid.uuid4().hex[:6]}@teste.example"}).status_code
               for n in range(4)]
    app.state.limiter.reset()
    assert codigos[:3] == [201, 201, 201] and codigos[3] == 429
