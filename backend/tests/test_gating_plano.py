"""
GATING POR PLANO (21/12/2026 — DECISAO_planos_3_niveis_workstation).

Confere a camada de segurança no backend (o navegador não a contorna):
- paint (pintura pessoal) faz parte do plano PAGO: Free -> 403; Pago -> 201;
- volumetria (estrutura3d) faz parte do plano WORKSTATION: Pago -> 403;
  Workstation passa o cadeado;
- EQUIPE INTERNA (curador) é isenta: pinta e faz volumetria mesmo no Free;
- o admin consegue definir o plano 'workstation' (e recusa plano inválido).
"""
from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _nova


def _user(client, db, criar_usuario, perfil, plano):
    u = criar_usuario(perfil=perfil)
    u.plano = plano
    db.commit()
    return u, cabecalho_auth(obter_token(client, u.email))


def test_paint_pessoal_exige_pago(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    # Free: barrado (403)
    _free, hf = _user(client, db, criar_usuario, UserRole.estudante, "free")
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=hf)
    assert r.status_code == 403, r.text
    # Pago: liberado (201)
    _pago, hp = _user(client, db, criar_usuario, UserRole.estudante, "pago")
    r2 = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=hp)
    assert r2.status_code == 201, r2.text


def test_paint_pessoal_equipe_isenta_mesmo_free(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    # curador no Free continua podendo pintar (equipe interna é isenta)
    _cur, hc = _user(client, db, criar_usuario, UserRole.curador, "free")
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=hc)
    assert r.status_code == 201, r.text


def test_volumetria_exige_workstation(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    # Pago (não-equipe): barrado na volumetria (403)
    _pago, hp = _user(client, db, criar_usuario, UserRole.professor, "pago")
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "dente"}, headers=hp)
    assert r.status_code == 403, r.text
    # Workstation: passa o cadeado (não é 403; aqui vira 404 por não haver estrutura pintada)
    _ws, hw = _user(client, db, criar_usuario, UserRole.professor, "workstation")
    r2 = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "dente"}, headers=hw)
    assert r2.status_code != 403, r2.text


def test_volumetria_equipe_isenta_mesmo_free(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    _cur, hc = _user(client, db, criar_usuario, UserRole.curador, "free")
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "dente"}, headers=hc)
    assert r.status_code != 403, r.text  # curador (equipe) passa mesmo no Free


def test_admin_define_plano_workstation(client, db, criar_usuario):
    admin = criar_usuario(perfil=UserRole.administrador)
    ha = cabecalho_auth(obter_token(client, admin.email))
    alvo = criar_usuario(perfil=UserRole.professor)
    r = client.patch(f"/users/{alvo.id}/plano", json={"plano": "workstation"}, headers=ha)
    assert r.status_code == 200, r.text
    assert r.json()["plano"] == "workstation"
    # plano inválido -> 422
    r2 = client.patch(f"/users/{alvo.id}/plano", json={"plano": "ouro"}, headers=ha)
    assert r2.status_code == 422, r2.text
