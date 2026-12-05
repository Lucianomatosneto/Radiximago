"""
Login em duas etapas (app/modules/mfa.py, mfa_router.py) - OWASP ASVS 6.3.3
e apoio a 6.5.x (codigos de uso unico) e 6.4.x (recuperacao).
Decisao do responsavel (19/10/2026): obrigatorio para administrador, suporte
e curadoria; opcional para os demais (inclusive o professor).
"""

import re

from fastapi.testclient import TestClient

from app.main import app
from app.modules import mfa
from app.modules.audit_logs import AuditLog
from app.modules.users import User, UserRole
from tests.conftest import SENHA_TESTE, cabecalho_auth, codigo_atual_do_usuario, codigo_totp, obter_token


MEIOS_OK = {"meios": ["email_cadastrado", "videochamada"], "procedimento_seguido": True}


def _novo_cliente() -> TestClient:
    return TestClient(app)


def _senha(cliente: TestClient, email: str):
    return cliente.post("/auth/login", data={"username": email, "password": SENHA_TESTE})


def _cadastrar_no_login(cliente: TestClient, email: str) -> tuple[str, list[str]]:
    """1o login de perfil obrigatorio: cadastra o aplicativo; devolve (segredo, codigos de recuperacao)."""
    desafio = _senha(cliente, email).json()["desafio"]
    segredo = cliente.post("/auth/login/cadastro-mfa/iniciar", json={"desafio": desafio}).json()["segredo"]
    r = cliente.post("/auth/login/cadastro-mfa/confirmar", json={"desafio": desafio, "codigo": codigo_totp(segredo)})
    assert r.status_code == 200, r.text
    return segredo, r.json()["codigos_recuperacao"]


def test_estudante_entra_so_com_a_senha(criar_usuario):
    estudante = criar_usuario()
    r = _senha(_novo_cliente(), estudante.email)
    assert r.status_code == 200 and "access_token" in r.json()


def test_6_3_3_perfil_com_poder_nao_entra_so_com_a_senha(criar_usuario):
    for perfil in mfa.PERFIS_MFA_OBRIGATORIO:
        usuario = criar_usuario(perfil=perfil)
        cliente = _novo_cliente()
        r = _senha(cliente, usuario.email)
        assert r.status_code == 200
        dados = r.json()
        assert dados["segundo_fator"] == "cadastro" and "access_token" not in dados
        assert "radix_token" not in r.cookies and not cliente.cookies  # nenhuma sessao aberta
        # o "vale" do desafio NAO serve como sessao
        assert cliente.get("/auth/me", headers=cabecalho_auth(dados["desafio"])).status_code == 401


def test_cadastro_no_primeiro_login_com_qr_code(criar_usuario, db):
    curador = criar_usuario(perfil=UserRole.curador)
    cliente = _novo_cliente()
    desafio = _senha(cliente, curador.email).json()["desafio"]
    inicio = cliente.post("/auth/login/cadastro-mfa/iniciar", json={"desafio": desafio}).json()
    assert inicio["qr_code"].startswith("data:image/svg+xml")
    assert inicio["endereco"].startswith("otpauth://totp/Radix%20Imago:")
    # codigo errado nao ativa
    r = cliente.post("/auth/login/cadastro-mfa/confirmar", json={"desafio": desafio, "codigo": "000000"})
    assert r.status_code == 401
    r = cliente.post("/auth/login/cadastro-mfa/confirmar", json={"desafio": desafio, "codigo": codigo_totp(inicio["segredo"])})
    assert r.status_code == 200 and "access_token" in r.json()
    codigos = r.json()["codigos_recuperacao"]
    # 24 caracteres em 6 grupos de 4 (~119 bits, ASVS 6.5.2 - desde 12/11/2026)
    assert len(codigos) == 8 and all(re.fullmatch(r"[A-Z2-9]{4}(-[A-Z2-9]{4}){5}", c) for c in codigos)
    assert cliente.get("/auth/me").status_code == 200  # sessao aberta
    db.expire_all()
    salvo = db.get(User, curador.id)
    assert salvo.totp_ativo
    # segredo CIFRADO no banco; codigos de recuperacao so como resumo
    assert inicio["segredo"] not in (salvo.totp_segredo_cifrado or "")
    assert mfa.decifrar(salvo.totp_segredo_cifrado) == inicio["segredo"]
    assert all(h.startswith("$argon2id$") for h in salvo.codigos_recuperacao)  # Argon2id com sal (12/11/2026)
    assert db.query(AuditLog).filter(AuditLog.usuario_id == curador.id, AuditLog.acao == "segundo_fator_ativado").count() == 1


def test_quem_ja_tem_aplicativo_nao_cadastra_outro_so_com_a_senha(criar_usuario):
    """Senha roubada nao basta para trocar o celular cadastrado."""
    admin = criar_usuario(perfil=UserRole.administrador)
    _cadastrar_no_login(_novo_cliente(), admin.email)
    r = _senha(_novo_cliente(), admin.email)
    assert r.json()["segundo_fator"] == "codigo"
    assert _novo_cliente().post("/auth/login/cadastro-mfa/iniciar", json={"desafio": r.json()["desafio"]}).status_code == 409


def _longe_da_troca_de_codigo(margem_s: float = 10.0) -> None:
    """O teste usa o MESMO codigo de 30 s duas vezes; se o intervalo virasse no
    meio, o 2o codigo seria outro (valido) e o teste falharia de vez em quando
    (visto no GitHub em 05/12/2026). Espera o intervalo seguinte se faltar pouco."""
    import time

    restante = 30 - (time.time() % 30)
    if restante < margem_s:
        time.sleep(restante + 0.2)


def test_6_5_1_codigo_vale_uma_vez_e_desafio_tambem(criar_usuario):
    _longe_da_troca_de_codigo()
    suporte = criar_usuario(perfil=UserRole.suporte)
    segredo, _ = _cadastrar_no_login(_novo_cliente(), suporte.email)
    cliente = _novo_cliente()
    desafio = _senha(cliente, suporte.email).json()["desafio"]
    # o codigo usado no cadastro (mesma janela de 30 s) nao entra de novo
    r = cliente.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": codigo_totp(segredo)})
    assert r.status_code == 401
    codigo = codigo_atual_do_usuario(suporte.email)  # "proxima janela" simulada
    assert cliente.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": codigo}).status_code == 200
    # o mesmo desafio nao abre uma segunda sessao
    outro = _novo_cliente()
    codigo = codigo_atual_do_usuario(suporte.email)
    assert outro.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": codigo}).status_code == 401


def test_desafio_aceita_no_maximo_5_tentativas(criar_usuario, db):
    curador = criar_usuario(perfil=UserRole.curador)
    _cadastrar_no_login(_novo_cliente(), curador.email)
    cliente = _novo_cliente()
    desafio = _senha(cliente, curador.email).json()["desafio"]
    for _ in range(mfa.TENTATIVAS_POR_DESAFIO):
        assert cliente.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": "123456"}).status_code == 401
    # esgotado: nem o codigo certo entra com este desafio
    codigo = codigo_atual_do_usuario(curador.email)
    assert cliente.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": codigo}).status_code == 401
    assert db.query(AuditLog).filter(AuditLog.usuario_id == curador.id, AuditLog.acao == "falha_segundo_fator").count() >= 5


def test_codigo_de_recuperacao_entra_uma_vez(criar_usuario):
    curador = criar_usuario(perfil=UserRole.curador)
    _, codigos = _cadastrar_no_login(_novo_cliente(), curador.email)
    cliente = _novo_cliente()
    desafio = _senha(cliente, curador.email).json()["desafio"]
    r = cliente.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": codigos[0].lower()})
    assert r.status_code == 200 and r.json()["codigos_recuperacao_restantes"] == 7
    cliente2 = _novo_cliente()
    desafio = _senha(cliente2, curador.email).json()["desafio"]
    assert cliente2.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": codigos[0]}).status_code == 401


def test_opcional_para_estudante_liga_e_desliga(criar_usuario):
    estudante = criar_usuario()
    cliente = _novo_cliente()
    cab = cabecalho_auth(obter_token(cliente, estudante.email))
    assert cliente.get("/auth/mfa", headers=cab).json() == {"ativo": False, "obrigatorio": False, "codigos_recuperacao_restantes": 0}
    segredo = cliente.post("/auth/mfa/iniciar", headers=cab).json()["segredo"]
    r = cliente.post("/auth/mfa/confirmar", json={"codigo": codigo_totp(segredo)}, headers=cab)
    assert r.status_code == 200 and len(r.json()["codigos_recuperacao"]) == 8
    # a partir de agora o login dele pede o codigo
    assert _senha(_novo_cliente(), estudante.email).json()["segundo_fator"] == "codigo"
    # desligar exige senha E codigo
    codigo = codigo_atual_do_usuario(estudante.email)
    assert cliente.post("/auth/mfa/desativar", json={"senha": "errada-123", "codigo": codigo}, headers=cab).status_code == 401
    codigo = codigo_atual_do_usuario(estudante.email)
    assert cliente.post("/auth/mfa/desativar", json={"senha": SENHA_TESTE, "codigo": codigo}, headers=cab).status_code == 200
    assert "access_token" in _senha(_novo_cliente(), estudante.email).json()


def test_perfil_obrigatorio_nao_desliga(criar_usuario):
    curador = criar_usuario(perfil=UserRole.curador)
    cliente = _novo_cliente()
    cab = cabecalho_auth(obter_token(cliente, curador.email))
    assert cliente.get("/auth/mfa", headers=cab).json()["obrigatorio"] is True
    codigo = codigo_atual_do_usuario(curador.email)
    assert cliente.post("/auth/mfa/desativar", json={"senha": SENHA_TESTE, "codigo": codigo}, headers=cab).status_code == 403


def test_novos_codigos_de_recuperacao_invalidam_os_antigos(criar_usuario):
    curador = criar_usuario(perfil=UserRole.curador)
    _, antigos = _cadastrar_no_login(_novo_cliente(), curador.email)
    cliente = _novo_cliente()
    cab = cabecalho_auth(obter_token(cliente, curador.email))
    novos = cliente.post("/auth/mfa/novos-codigos", json={"codigo": codigo_atual_do_usuario(curador.email)}, headers=cab).json()["codigos_recuperacao"]
    assert set(novos).isdisjoint(antigos)
    outro = _novo_cliente()
    desafio = _senha(outro, curador.email).json()["desafio"]
    assert outro.post("/auth/login/segundo-fator", json={"desafio": desafio, "codigo": antigos[1]}).status_code == 401


def test_administrador_redefine_o_segundo_fator_de_outra_pessoa(criar_usuario, db):
    admin, curador, estudante = (criar_usuario(perfil=UserRole.administrador), criar_usuario(perfil=UserRole.curador), criar_usuario())
    cab_curador = cabecalho_auth(obter_token(_novo_cliente(), curador.email))
    assert _novo_cliente().get("/auth/me", headers=cab_curador).status_code == 200
    cab_est = cabecalho_auth(obter_token(_novo_cliente(), estudante.email))
    assert _novo_cliente().post(f"/users/{curador.id}/redefinir-segundo-fator", json=MEIOS_OK, headers=cab_est).status_code == 403
    cab_adm = cabecalho_auth(obter_token(_novo_cliente(), admin.email))
    assert _novo_cliente().post(f"/users/{curador.id}/redefinir-segundo-fator", json=MEIOS_OK, headers=cab_adm).status_code == 200
    assert _novo_cliente().get("/auth/me", headers=cab_curador).status_code == 401  # acessos encerrados
    assert _senha(_novo_cliente(), curador.email).json()["segundo_fator"] == "cadastro"
    # o proprio admin usa o roteiro do servidor (nao ha quem confira a identidade)
    assert _novo_cliente().post(f"/users/{admin.id}/redefinir-segundo-fator", json=MEIOS_OK, headers=cab_adm).status_code == 409


def test_professor_tem_segundo_fator_opcional(criar_usuario):
    """O professor entra so com a senha e pode ligar as 2 etapas em Meus
    acessos (decisao do Luciano)."""
    professor = criar_usuario(perfil=UserRole.professor)
    assert UserRole.professor not in mfa.PERFIS_MFA_OBRIGATORIO
    dados = _senha(_novo_cliente(), professor.email).json()
    assert "access_token" in dados or dados.get("segundo_fator") is None
    cliente = TestClient(app)
    cab = cabecalho_auth(obter_token(cliente, professor.email))
    assert cliente.get("/auth/mfa", headers=cab).json()["obrigatorio"] is False
    # administracao continua obrigatoria; pesquisador e estudante opcionais
    assert {UserRole.administrador, UserRole.suporte, UserRole.curador} <= set(mfa.PERFIS_MFA_OBRIGATORIO)
    assert UserRole.pesquisador not in mfa.PERFIS_MFA_OBRIGATORIO and UserRole.estudante not in mfa.PERFIS_MFA_OBRIGATORIO



# --- ASVS 6.4.4: a redefinicao exige DOIS meios de conferir a identidade ---

def _admin_e_curador(criar_usuario):
    admin, curador = criar_usuario(perfil=UserRole.administrador), criar_usuario(perfil=UserRole.curador)
    return curador, cabecalho_auth(obter_token(_novo_cliente(), admin.email)), admin


def _redefinir(cliente, curador, cab, corpo):
    return cliente.post(f"/users/{curador.id}/redefinir-segundo-fator", json=corpo, headers=cab)


def test_6_4_4_sem_corpo_ou_sem_meios_e_recusado(criar_usuario, db):
    curador, cab_adm, _ = _admin_e_curador(criar_usuario)
    cliente = _novo_cliente()
    assert cliente.post(f"/users/{curador.id}/redefinir-segundo-fator", headers=cab_adm).status_code == 422
    assert _redefinir(cliente, curador, cab_adm, {"meios": [], "procedimento_seguido": True}).status_code == 422
    assert db.query(AuditLog).filter(AuditLog.acao == "segundo_fator_redefinido_pelo_admin").count() == 0


def test_6_4_4_um_meio_so_ou_meio_repetido_e_recusado(criar_usuario):
    curador, cab_adm, _ = _admin_e_curador(criar_usuario)
    cliente = _novo_cliente()
    assert _redefinir(cliente, curador, cab_adm, {"meios": ["presencial"], "procedimento_seguido": True}).status_code == 422
    assert _redefinir(cliente, curador, cab_adm, {"meios": ["presencial", "presencial"], "procedimento_seguido": True}).status_code == 422


def test_6_4_4_meio_fora_da_lista_e_recusado(criar_usuario):
    curador, cab_adm, _ = _admin_e_curador(criar_usuario)
    cliente = _novo_cliente()
    r = _redefinir(cliente, curador, cab_adm, {"meios": ["presencial", "telefone"], "procedimento_seguido": True})
    assert r.status_code == 422


def test_6_4_4_exige_confirmar_que_seguiu_o_procedimento(criar_usuario):
    curador, cab_adm, _ = _admin_e_curador(criar_usuario)
    cliente = _novo_cliente()
    assert _redefinir(cliente, curador, cab_adm, {"meios": ["presencial", "videochamada"]}).status_code == 422
    assert _redefinir(cliente, curador, cab_adm, {"meios": ["presencial", "videochamada"], "procedimento_seguido": False}).status_code == 422


def test_6_4_4_dois_meios_validos_redefinem_e_registram_na_auditoria(criar_usuario, db):
    curador, cab_adm, admin = _admin_e_curador(criar_usuario)
    r = _redefinir(_novo_cliente(), curador, cab_adm, {"meios": ["videochamada", "email_cadastrado"], "procedimento_seguido": True})
    assert r.status_code == 200
    registro = db.query(AuditLog).filter(AuditLog.acao == "segundo_fator_redefinido_pelo_admin", AuditLog.entidade_id == curador.id).one()
    assert registro.usuario_id == admin.id
    # meios na ordem fixa da lista, sem texto livre
    assert "email_cadastrado, videochamada" in registro.detalhes
    assert "3.4.1" in registro.detalhes


def test_6_4_4_so_administrador_redefine(criar_usuario):
    estudante, curador = criar_usuario(), criar_usuario(perfil=UserRole.curador)
    cab_est = cabecalho_auth(obter_token(_novo_cliente(), estudante.email))
    cab_cur = cabecalho_auth(obter_token(_novo_cliente(), curador.email))
    alvo = criar_usuario(perfil=UserRole.curador)
    for cab in (cab_est, cab_cur):
        assert _redefinir(_novo_cliente(), alvo, cab, MEIOS_OK).status_code == 403
