"""Um endereco, uma conta (RDX-253): maiusculas e minusculas no e-mail sao a mesma pessoa."""

import uuid

import pytest
from sqlalchemy.exc import OperationalError

from app.core import email as modulo_email
from app.core.rate_limit import MENSAGEM_LIMITE_DESTINATARIO, limitar_por_destinatario
from app.modules import auth, instituicoes_router
from app.modules.access_requests import AccessRequest
from app.modules.audit_logs import AuditLog
from app.modules.conta_por_email import conta_com_email, email_para_gravar
from app.modules.instituicoes import PedidoInstituicao
from app.modules.users import User, UserRole
from tests.conftest import SENHA_TESTE, cabecalho_auth, obter_token

SENHA = "Frase-Bem-Forte-2026"
PESSOA = {"nome": "Pessoa Teste", "senha": SENHA, "perfil_solicitado": "estudante"}
INSTITUICAO = {"nome": "Faculdade Exemplo", "tipo": "universidade_publica", "admin_nome": "Pessoa Teste",
               "admin_senha": SENHA, "declara_representar": True, "aceita_termo_adesao": True}


@pytest.fixture(autouse=True)
def _limites_zerados(client):
    client.app.state.limiter.reset()
    yield
    client.app.state.limiter.reset()


@pytest.fixture()
def enviados(monkeypatch):
    lista = []
    for modulo in (modulo_email, instituicoes_router):
        monkeypatch.setattr(modulo, "enviar_email", lambda para, assunto, html, **_k: lista.append((para, html)))
    return lista


@pytest.fixture()
def endereco(db):
    """Um endereco com maiusculas; no fim apaga tudo o que nasceu com ele, em qualquer grafia."""
    from sqlalchemy import func, text

    valor = f"Ana.{uuid.uuid4().hex[:10]}@Exemplo-Radix.com.br"
    yield valor
    db.rollback()
    db.execute(text("SET LOCAL session_replication_role = replica"))
    ids = [u.id for u in db.query(User).filter(func.lower(User.email) == valor.lower())]
    db.query(AuditLog).filter(AuditLog.usuario_id.in_(ids)).delete(synchronize_session=False)
    from app.modules.sessoes import SessaoUsuario
    db.query(SessaoUsuario).filter(SessaoUsuario.usuario_id.in_(ids)).delete(synchronize_session=False)
    db.query(AccessRequest).filter(func.lower(AccessRequest.email) == valor.lower()).delete(synchronize_session=False)
    db.query(PedidoInstituicao).filter(func.lower(PedidoInstituicao.admin_email) == valor.lower()).delete(synchronize_session=False)
    db.query(User).filter(User.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


def _conta(db, email, senha=SENHA_TESTE):
    from app.core.security import gerar_hash_senha

    usuario = User(nome="Conta Antiga", email=email, senha_hash=gerar_hash_senha(senha), perfil=UserRole.estudante, ativo=True, bloqueado=False)
    db.add(usuario)
    db.commit()
    return usuario


def _entrar(client, email, senha=SENHA_TESTE):
    return client.post("/auth/login", data={"username": email, "password": senha})


@pytest.mark.parametrize("gravada, digitada", [(str, str.lower), (str.lower, str), (str, str.upper)])
def test_entra_com_qualquer_grafia(client, db, endereco, gravada, digitada):
    _conta(db, gravada(endereco))
    assert _entrar(client, digitada(endereco)).status_code == 200


def test_duas_contas_antigas_que_so_diferem_na_grafia_continuam_entrando_cada_uma(client, db, endereco):
    antiga, nova = _conta(db, endereco, "Senha-Da-Primeira-1"), _conta(db, endereco.lower(), "Senha-Da-Segunda-2")
    assert _entrar(client, endereco, "Senha-Da-Primeira-1").status_code == 200
    assert _entrar(client, endereco.lower(), "Senha-Da-Segunda-2").status_code == 200
    assert conta_com_email(db, endereco).id == antiga.id
    assert conta_com_email(db, endereco.lower()).id == nova.id
    assert conta_com_email(db, endereco.upper()).id == antiga.id  # sem grafia exata: a mais antiga, sempre a mesma


def test_conta_excluida_nao_e_achada(db, endereco):
    conta = _conta(db, endereco)
    conta.excluido = True
    db.commit()
    assert conta_com_email(db, endereco.lower()) is None


def test_redefinicao_vai_para_o_endereco_gravado(client, db, endereco, enviados):
    _conta(db, endereco)
    assert client.post("/auth/forgot-password", json={"email": endereco.lower()}).status_code == 200
    assert [p for p, _ in enviados] == [endereco] and "/redefinir-senha#token=" in enviados[0][1]


def test_cadastro_com_outra_grafia_nao_abre_segundo_pedido(client, db, endereco, enviados):
    _conta(db, endereco.lower())
    r = client.post("/auth/request-access", json={**PESSOA, "email": endereco})
    assert r.status_code == 201
    assert db.query(AccessRequest).filter(AccessRequest.email.in_([endereco, endereco.lower()])).count() == 0
    assert [p for p, _ in enviados] == [endereco.lower()] and "#token=" not in enviados[0][1]


def test_dois_formularios_com_grafias_diferentes_viram_uma_conta_so(client, db, endereco, enviados):
    import re

    for grafia in (endereco, endereco.lower()):
        assert client.post("/auth/request-access", json={**PESSOA, "email": grafia}).status_code == 201
    pedidos = db.query(AccessRequest).filter(AccessRequest.email.in_([endereco, endereco.lower()])).all()
    assert [p.email for p in pedidos] == [endereco.lower()]
    codigo = re.search(r"#token=([\w-]+)", enviados[-1][1]).group(1)
    r = client.post("/auth/confirm-email", json={"token": codigo, "senha": SENHA})
    assert r.status_code == 200 and r.json()["aprovado"] is True
    assert _entrar(client, endereco, SENHA).status_code == 200


def test_pedido_antigo_passa_a_ter_o_endereco_que_recebeu_o_link(client, db, endereco, enviados):
    db.add(AccessRequest(nome="Antes", email=endereco, senha_hash="x", perfil_solicitado="estudante"))
    db.commit()
    assert client.post("/auth/request-access", json={**PESSOA, "email": endereco.upper()}).status_code == 201
    db.expire_all()
    pedido = db.query(AccessRequest).filter(AccessRequest.nome == PESSOA["nome"], AccessRequest.email == endereco.lower()).one()
    assert [p for p, _ in enviados] == [pedido.email]


def test_administrador_nao_cria_nem_aprova_conta_repetida(client, db, criar_usuario, endereco):
    from datetime import datetime, timezone

    _conta(db, endereco)
    admin = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    r = client.post("/users/", headers=admin, json={"nome": "Outra", "email": endereco.lower(), "senha": SENHA, "perfil": "estudante"})
    assert r.status_code == 400
    pedido = AccessRequest(nome="Outra", email=endereco.lower(), senha_hash="x", perfil_solicitado="professor",
                           email_confirmado_em=datetime.now(timezone.utc))
    db.add(pedido)
    db.commit()
    r = client.post(f"/users/access-requests/{pedido.id}/approve", headers=admin, json={"perfil_concedido": "professor"})
    assert r.status_code == 409


def test_conta_criada_pelo_administrador_e_gravada_em_minusculas(client, criar_usuario, endereco):
    admin = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    r = client.post("/users/", headers=admin, json={"nome": "Nova", "email": endereco, "senha": SENHA, "perfil": "estudante"})
    assert r.status_code == 200 and r.json()["email"] == endereco.lower()


def test_confirmar_pedido_antigo_nao_cria_segunda_conta(client, db, endereco):
    from datetime import datetime, timedelta, timezone

    from app.core.security import gerar_hash_senha

    _conta(db, endereco)
    db.add(AccessRequest(nome="Repetida", email=endereco.lower(), senha_hash=gerar_hash_senha(SENHA), perfil_solicitado="estudante",
                         token_confirmacao_hash=auth._resumo_token("codigo-" + endereco),
                         token_confirmacao_expira_em=datetime.now(timezone.utc) + timedelta(hours=1)))
    db.commit()
    r = client.post("/auth/confirm-email", json={"token": "codigo-" + endereco, "senha": SENHA})
    assert r.status_code == 200 and r.json()["aprovado"] is False
    assert db.query(User).filter(User.email.in_([endereco, endereco.lower()])).count() == 1


def _na_rede(n):
    """Cada pedido de uma rede diferente, para o limite por rede nao esconder o limite por destinatario."""
    return {"base_url": "http://testserver", "client": (f"10.0.0.{n}", 1)}


@pytest.mark.parametrize("tem_conta", [True, False])
def test_limite_dos_cadastros_nao_revela_a_conta_nem_impede_recuperar_a_senha(client, db, endereco, enviados, tem_conta):
    from fastapi.testclient import TestClient

    if tem_conta:
        _conta(db, endereco.lower())
    pessoa, instituicao = ("/auth/request-access", "email", PESSOA), ("/instituicoes/cadastro", "admin_email", INSTITUICAO)
    respostas = []
    for n, (rota, campo, corpo) in enumerate([pessoa, instituicao, pessoa, instituicao, pessoa, pessoa, instituicao]):
        rede = TestClient(client.app, **_na_rede(n))
        respostas.append(rede.post(rota, json={**corpo, campo: (endereco, endereco.lower(), endereco.upper())[n % 3]}))
    assert [r.status_code for r in respostas] == [201] * 5 + [429] * 2
    assert all(r.json() == {"detail": MENSAGEM_LIMITE_DESTINATARIO} for r in respostas[5:])
    assert len(enviados) == 5
    limitar_por_destinatario("outra-pessoa@exemplo-radix.com.br", "cadastro")  # outro endereco nao e afetado
    enviados.clear()
    assert client.post("/auth/forgot-password", json={"email": endereco}).status_code == 200
    assert [p for p, _ in enviados] == ([endereco.lower()] if tem_conta else [])


def test_limite_da_redefinicao_vale_para_qualquer_grafia_inclusive_letra_especial(client, db, endereco, enviados):
    from fastapi.testclient import TestClient

    comum = "vitima." + endereco.lower()
    conta = _conta(db, comum)
    try:
        respostas = [TestClient(client.app, **_na_rede(n)).post(
            "/auth/forgot-password", json={"email": (comum, comum.upper(), comum.replace("i", "\u0130", 1))[n % 3]}) for n in range(12)]
        assert {r.status_code for r in respostas} == {200, 429}
        # a grafia com a letra especial e outro endereco: nao chega a dona
        assert len(enviados) == 5 and {p for p, _ in enviados} == {comum}
    finally:
        from sqlalchemy import text
        db.execute(text("SET LOCAL session_replication_role = replica"))
        db.query(AuditLog).filter(AuditLog.usuario_id == conta.id).delete()
        db.delete(conta)
        db.commit()


def test_letra_especial_entra_com_a_grafia_do_cadastro(client, db, criar_usuario):
    digitado = f"\u0130nci.{uuid.uuid4().hex[:8]}@exemplo-radix.com.br"
    usuario = criar_usuario()
    usuario.email = email_para_gravar(digitado)
    db.commit()
    assert _entrar(client, digitado).status_code == 200
    usuario.email = digitado  # conta antiga, gravada como foi digitada
    db.commit()
    assert _entrar(client, digitado).status_code == 200


def test_endereco_que_cresce_em_minusculas_e_422(client):
    longo = "\u0130" * 32 + "a" * 10 + "@" + ".".join(["b" * 50, "c" * 48, "com.br"])
    assert len(longo) <= 150 < len(longo.lower())
    r = client.post("/auth/request-access", json={**PESSOA, "email": longo})
    assert (r.status_code, r.json()["detail"]) == (422, "E-mail com tamanho inválido.")


def test_aviso_de_instituicao_vai_para_o_endereco_gravado(client, db, endereco, enviados):
    _conta(db, endereco)
    assert client.post("/instituicoes/cadastro", json={**INSTITUICAO, "admin_email": endereco.lower()}).status_code == 201
    assert [p for p, _ in enviados] == [endereco]


def test_falha_do_banco_na_redefinicao_fica_na_auditoria(client, db, monkeypatch, caplog):
    def cair(*_a, **_k):
        raise OperationalError("SELECT pessoa@exemplo-radix.com.br", {}, Exception("banco parado"))

    consulta = db.query(AuditLog).filter(AuditLog.acao == "falha_envio_email", AuditLog.detalhes.like("Redefinição de senha:%falha do banco%"))
    antes = consulta.count()
    monkeypatch.setattr(auth, "conta_com_email", cair)
    assert client.post("/auth/forgot-password", json={"email": "pessoa@exemplo-radix.com.br"}).status_code == 200
    db.rollback()
    assert consulta.count() == antes + 1
    assert "pessoa@" not in consulta.order_by(AuditLog.id.desc()).first().detalhes and "pessoa@" not in caplog.text


def test_banco_fora_do_ar_por_inteiro_na_redefinicao_nao_derruba_a_tarefa(monkeypatch, caplog):
    def cair():
        raise OperationalError("conectar", {}, Exception("banco parado"))

    monkeypatch.setattr(auth, "SessionLocal", cair)
    auth._redefinir_se_houver_conta("pessoa@exemplo-radix.com.br", "pt")
    assert "tambem nao pode ser gravada" in caplog.text


# ---------------------------------------------------------------- sobras da revisao do PR 828 (RDX-255)
def _com_i_turco(endereco: str) -> str:
    """o banco e o Python poem esta letra em minusculas de jeitos diferentes. O dominio o formulario ja grava em minusculas"""
    nome, dominio = endereco.split("@")
    return f"\u0130{nome}@{dominio.lower()}"


def test_cadastro_de_instituicao_reconhece_conta_antiga_com_i_turco(client, db, endereco, enviados):
    from sqlalchemy import text

    grafia = _com_i_turco(endereco)
    conta = _conta(db, grafia)
    try:
        r = client.post("/instituicoes/cadastro", json={**INSTITUICAO, "admin_email": grafia})
        assert r.status_code in (200, 201), r.text
        assert db.query(PedidoInstituicao).filter(PedidoInstituicao.admin_email == email_para_gravar(grafia)).count() == 0
        assert [p for p, _ in enviados] == [grafia] and "#token=" not in enviados[0][1]
    finally:
        db.rollback()
        db.execute(text("SET LOCAL session_replication_role = replica"))
        db.query(PedidoInstituicao).filter(PedidoInstituicao.admin_email == email_para_gravar(grafia)).delete()
        db.query(User).filter(User.id == conta.id).delete()
        db.commit()


@pytest.mark.parametrize("pedidos", [1, 2])
def test_confirmacoes_no_mesmo_instante_nao_dao_erro_500(client, db, endereco, enviados, monkeypatch, pedidos):
    """dois cliques no mesmo link, ou dois links do mesmo endereco: uma conta so, e uma resposta que se entende"""
    import re
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor

    assert client.post("/auth/request-access", json={**PESSOA, "email": endereco}).status_code == 201
    codigos = [re.search(r"#token=([\w-]+)", enviados[-1][1]).group(1)] * 2
    if pedidos == 2:  # um pedido de antes, com outra grafia, ainda com o link valido
        novo = db.query(AccessRequest).filter(AccessRequest.email == endereco.lower()).one()
        codigos[1] = "link-de-antes-" + uuid.uuid4().hex
        db.add(AccessRequest(nome=novo.nome, email=endereco.swapcase(), senha_hash=novo.senha_hash, perfil_solicitado=novo.perfil_solicitado, status=novo.status,
                             token_confirmacao_hash=auth._resumo_token(codigos[1]), token_confirmacao_expira_em=novo.token_confirmacao_expira_em))
        db.commit()

    juntos, de_verdade, vez = threading.Barrier(2), auth.verificar_senha, []

    def verificar(*args):
        vez.append(1)
        if pedidos == 1:
            time.sleep(0.5)  # o segundo clique chega enquanto o primeiro ainda confere a senha
        elif len(vez) <= 2:
            juntos.wait(10)  # as duas ja leram o pedido, e nenhuma criou a conta
        return de_verdade(*args)

    monkeypatch.setattr(auth, "verificar_senha", verificar)
    with ThreadPoolExecutor(2) as fios:
        respostas = list(fios.map(lambda c: client.post("/auth/confirm-email", json={"token": c, "senha": SENHA}), codigos))
    assert sorted(r.json().get("aprovado") is True for r in respostas) == [False, True], [r.text for r in respostas]
    outra = next(r for r in respostas if r.json().get("aprovado") is not True)
    assert (outra.status_code, "já" in outra.text) == ((400, True) if pedidos == 1 else (200, True)), outra.text
    db.expire_all()
    from sqlalchemy import func

    assert db.query(User).filter(func.lower(User.email) == endereco.lower()).count() == 1


@pytest.mark.parametrize("instituicao", [False, True])
def test_confirmacoes_com_senha_errada_no_mesmo_instante_contam_todas(client, db, endereco, enviados, monkeypatch, instituicao):
    import re
    import time
    from concurrent.futures import ThreadPoolExecutor

    modulo, modelo, coluna, rota = ((instituicoes_router, PedidoInstituicao, PedidoInstituicao.admin_email, "/instituicoes/confirmar-email") if instituicao
                                    else (auth, AccessRequest, AccessRequest.email, "/auth/confirm-email"))
    r = (client.post("/instituicoes/cadastro", json={**INSTITUICAO, "admin_email": endereco}) if instituicao
         else client.post("/auth/request-access", json={**PESSOA, "email": endereco}))
    assert r.status_code == 201, r.text
    codigo = re.search(r"#token=([\w-]+)", enviados[-1][1]).group(1)

    def errada(*_args):
        time.sleep(0.3)  # tempo de sobra para a outra confirmacao chegar
        return False

    monkeypatch.setattr(modulo, "verificar_senha", errada)
    with ThreadPoolExecutor(2) as fios:
        respostas = list(fios.map(lambda _: client.post(rota, json={"token": codigo, "senha": "Outra-Frase-2026"}).status_code, range(2)))
    assert respostas == [401, 401]
    db.expire_all()
    assert db.query(modelo).filter(coluna == email_para_gravar(endereco)).one().tentativas_confirmacao == 2


@pytest.mark.parametrize("quem", ["estudante", "professor", "instituicao"])
def test_formulario_reenviado_durante_a_confirmacao_nao_muda_o_pedido_confirmado(client, db, endereco, enviados, monkeypatch, quem):
    import re
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from app.core.security import verificar_senha

    instituicao = quem == "instituicao"
    modulo, confirmar = (instituicoes_router, "/instituicoes/confirmar-email") if instituicao else (auth, "/auth/confirm-email")

    def cadastrar(senha):
        if instituicao:
            return client.post("/instituicoes/cadastro", json={**INSTITUICAO, "admin_email": endereco, "admin_senha": senha})
        return client.post("/auth/request-access", json={**PESSOA, "perfil_solicitado": quem, "email": endereco, "senha": senha})

    primeiro = cadastrar(SENHA)
    assert primeiro.status_code == 201, primeiro.text
    codigo = re.search(r"#token=([\w-]+)", enviados[-1][1]).group(1)
    conferindo, reenviado = threading.Event(), threading.Event()

    def verificar(*args):
        conferindo.set()
        reenviado.wait(1.5)  # sem a espera, o segundo formulario termina aqui no meio
        return verificar_senha(*args)

    monkeypatch.setattr(modulo, "verificar_senha", verificar)

    def reenviar():
        assert conferindo.wait(10)
        r = cadastrar("Outra-Frase-Forte-2026")
        reenviado.set()
        return r

    with ThreadPoolExecutor(2) as fios:
        confirmacao = fios.submit(client.post, confirmar, json={"token": codigo, "senha": SENHA})
        segundo = fios.submit(reenviar).result()
    assert confirmacao.result().status_code == 200, confirmacao.result().text
    assert (segundo.status_code, segundo.json()) == (primeiro.status_code, primeiro.json())
    db.expire_all()
    if quem == "estudante":  # a conta nasce na hora
        assert verificar_senha(SENHA, conta_com_email(db, endereco).senha_hash)
    pedidos = (db.query(PedidoInstituicao).filter(PedidoInstituicao.admin_email == email_para_gravar(endereco)).all() if instituicao
               else db.query(AccessRequest).filter(AccessRequest.email == email_para_gravar(endereco)).all())
    assert len(pedidos) == 1 and pedidos[0].email_confirmado_em
    assert verificar_senha(SENHA, pedidos[0].admin_senha_hash if instituicao else pedidos[0].senha_hash)
    assert "#token=" not in enviados[-1][1]  # quem ja confirmou recebe o aviso, e nao um link novo
