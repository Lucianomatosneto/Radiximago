"""
GET /planos/info — dados da tela de assinatura (20/12/2026, Fluxo de Acesso v6).
Exige login; devolve precos (exibicao), cota do Free e o plano do usuario.
"""
from app.core.config import settings
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def test_info_exige_login(client):
    resp = client.get("/planos/info")
    assert resp.status_code == 401


def test_info_traz_precos_cota_e_plano(client, db, criar_usuario):
    usuario = criar_usuario(perfil=UserRole.estudante)  # default: pago
    token = obter_token(client, usuario.email)
    corpo = client.get("/planos/info", headers=cabecalho_auth(token)).json()

    assert corpo["meu_plano"] == "pago"
    assert corpo["moeda"] == "BRL"
    assert corpo["promocional"] == settings.PLANO_PRECO_PROMOCIONAL
    assert corpo["individual"]["preco_mensal"] == settings.PLANO_PRECO_INDIVIDUAL_MENSAL
    # 21/12/2026: plano Workstation (R$ 120; R$ 60 parceira)
    assert corpo["workstation"]["preco_mensal"] == settings.PLANO_PRECO_WORKSTATION_MENSAL
    assert corpo["workstation"]["preco_parceira"] == settings.PLANO_PRECO_WORKSTATION_PARCEIRA
    assert corpo["estudante_institucional"]["preco_mensal"] == settings.PLANO_PRECO_ESTUDANTE_MENSAL_NO_ANUAL
    assert corpo["estudante_institucional"]["ciclo"] == "anual"
    assert corpo["institucional"]["contato"] == settings.PLANO_CONTATO_INSTITUCIONAL
    assert corpo["cota_free"]["img_2d_mes"] == settings.COTA_FREE_2D_MES
    assert corpo["cota_free"]["tcrm_mes1"] == settings.COTA_FREE_TCRM_MES1
    assert corpo["cota_free"]["tcrm_demais"] == settings.COTA_FREE_TCRM_DEMAIS


def test_info_reflete_plano_free(client, db, criar_usuario):
    from datetime import datetime, timezone
    usuario = criar_usuario(perfil=UserRole.estudante)
    usuario.plano = "free"
    usuario.plano_desde = datetime.now(timezone.utc)
    db.add(usuario)
    db.commit()
    token = obter_token(client, usuario.email)
    corpo = client.get("/planos/info", headers=cabecalho_auth(token)).json()
    assert corpo["meu_plano"] == "free"
