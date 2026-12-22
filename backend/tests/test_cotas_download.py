"""
Cotas de download do plano Free (20/12/2026, Fluxo de Acesso v6, Secoes 3.1/8).

Cobre:
- funcoes puras (classificacao TC/RM x 2D, janela mensal, allowance);
- servico de cota com Postgres real (pago nunca barrado; Free conta curadorias
  distintas; rebaixar a mesma imagem no mes nao consome cota de novo);
- endpoint de download devolvendo 403 ao estourar a cota, ANTES de chamar o
  Orthanc (por isso o teste funciona sem Orthanc real);
- endpoint administrativo que define o plano (so administrador).
"""
from datetime import datetime, timezone
from types import SimpleNamespace

from app.core.config import settings
from app.modules.planos import (
    DownloadRealizado,
    allowance,
    janela_do_mes,
    registrar_download,
    tipo_da_ficha,
    verificar_cota_download,
    TIPO_2D,
    TIPO_TCRM,
    _add_meses,
    _usados_distintos,
)
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


# ----------------------------- funcoes puras -----------------------------

def test_tipo_da_ficha_classifica_tcrm_e_2d():
    assert tipo_da_ficha(SimpleNamespace(tipo_radiografia="tomografia")) == TIPO_TCRM
    assert tipo_da_ficha(SimpleNamespace(tipo_radiografia="ressonancia")) == TIPO_TCRM
    assert tipo_da_ficha(SimpleNamespace(tipo_radiografia="RESSONANCIA")) == TIPO_TCRM
    assert tipo_da_ficha(SimpleNamespace(tipo_radiografia="periapical")) == TIPO_2D
    assert tipo_da_ficha(SimpleNamespace(tipo_radiografia="panoramica")) == TIPO_2D
    assert tipo_da_ficha(SimpleNamespace(tipo_radiografia=None)) == TIPO_2D


def test_add_meses_limita_ao_ultimo_dia_do_mes():
    # 31/jan + 1 mes -> 28/fev (2026 nao e bissexto)
    assert _add_meses(datetime(2026, 1, 31), 1) == datetime(2026, 2, 28)
    # dez + 1 mes -> jan do ano seguinte
    assert _add_meses(datetime(2026, 12, 15), 1) == datetime(2027, 1, 15)


def test_janela_do_mes_indices():
    desde = datetime(2026, 1, 10, tzinfo=timezone.utc)
    # mesmo mes -> indice 0
    i, ini, fim = janela_do_mes(desde, datetime(2026, 1, 20, tzinfo=timezone.utc))
    assert i == 0 and ini == desde and fim == datetime(2026, 2, 10, tzinfo=timezone.utc)
    # mes seguinte -> indice 1
    i, ini, fim = janela_do_mes(desde, datetime(2026, 2, 15, tzinfo=timezone.utc))
    assert i == 1 and ini == datetime(2026, 2, 10, tzinfo=timezone.utc)


def test_allowance_por_tipo_e_mes():
    assert allowance(TIPO_2D, 0) == settings.COTA_FREE_2D_MES
    assert allowance(TIPO_2D, 5) == settings.COTA_FREE_2D_MES
    assert allowance(TIPO_TCRM, 0) == settings.COTA_FREE_TCRM_MES1
    assert allowance(TIPO_TCRM, 1) == settings.COTA_FREE_TCRM_DEMAIS


# ----------------------------- servico (DB real) -----------------------------

def _tornar_free(db, usuario, plano_desde=None):
    usuario.plano = "free"
    usuario.plano_desde = plano_desde or datetime.now(timezone.utc)
    db.add(usuario)
    db.commit()
    db.refresh(usuario)
    return usuario


def test_pago_nunca_e_barrado(db, criar_usuario, criar_ficha):
    usuario = criar_usuario(perfil=UserRole.estudante)  # default: plano 'pago'
    ficha = criar_ficha(tipo_radiografia="tomografia")
    # mesmo "estourando" a conta, pago nao conta e nunca levanta 403
    for _ in range(50):
        verificar_cota_download(db, usuario, ficha)
    registrar_download(db, usuario, ficha)
    assert _usados_distintos(
        db, usuario.id, TIPO_TCRM,
        datetime(2000, 1, 1, tzinfo=timezone.utc), datetime(2100, 1, 1, tzinfo=timezone.utc),
    ) == 0  # pago nao gera registro


def test_free_registra_e_deduplica_mesma_ficha(db, criar_usuario, criar_ficha):
    usuario = _tornar_free(db, criar_usuario(perfil=UserRole.estudante))
    ficha = criar_ficha(tipo_radiografia="periapical")  # 2D
    registrar_download(db, usuario, ficha)
    registrar_download(db, usuario, ficha)  # rebaixar a mesma: nao conta de novo
    linhas = db.query(DownloadRealizado).filter(DownloadRealizado.user_id == usuario.id).count()
    assert linhas == 1
    # ainda dentro do limite 2D -> nao barra
    verificar_cota_download(db, usuario, ficha)


def test_free_barra_ao_estourar_tcrm(db, criar_usuario, criar_ficha):
    usuario = _tornar_free(db, criar_usuario(perfil=UserRole.estudante))
    # pre-preenche a cota de TC/RM do 1o mes (allowance = COTA_FREE_TCRM_MES1)
    for n in range(settings.COTA_FREE_TCRM_MES1):
        db.add(DownloadRealizado(user_id=usuario.id, curation_id=900000 + n, tipo=TIPO_TCRM))
    db.commit()
    nova = criar_ficha(tipo_radiografia="ressonancia")  # curadoria nova de TC/RM
    import pytest
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        verificar_cota_download(db, usuario, nova)
    assert exc.value.status_code == 403
    # 2D continua liberado (cota independente)
    ficha_2d = criar_ficha(tipo_radiografia="periapical")
    verificar_cota_download(db, usuario, ficha_2d)


# ----------------------------- endpoint de download -----------------------------

def test_endpoint_download_403_quando_free_excede(client, db, criar_usuario, criar_ficha):
    usuario = _tornar_free(db, criar_usuario(perfil=UserRole.estudante))
    for n in range(settings.COTA_FREE_TCRM_MES1):
        db.add(DownloadRealizado(user_id=usuario.id, curation_id=910000 + n, tipo=TIPO_TCRM))
    db.commit()
    ficha = criar_ficha(tipo_radiografia="tomografia")
    token = obter_token(client, usuario.email)
    # a verificacao de cota roda ANTES do Orthanc, entao 403 vem sem Orthanc real
    resp = client.get(
        f"/search/{ficha.id}/download/imagens.zip", headers=cabecalho_auth(token)
    )
    assert resp.status_code == 403
    assert "cota" in resp.json()["detail"].lower()


# ----------------------------- endpoint admin -----------------------------

def test_admin_define_plano_free(client, db, criar_usuario):
    admin = criar_usuario(perfil=UserRole.administrador)
    alvo = criar_usuario(perfil=UserRole.estudante)
    token = obter_token(client, admin.email)
    resp = client.patch(
        f"/users/{alvo.id}/plano", headers=cabecalho_auth(token), json={"plano": "free"}
    )
    assert resp.status_code == 200
    corpo = resp.json()
    assert corpo["plano"] == "free"
    assert corpo["plano_desde"] is not None


def test_estudante_nao_define_plano(client, db, criar_usuario):
    estudante = criar_usuario(perfil=UserRole.estudante)
    alvo = criar_usuario(perfil=UserRole.estudante)
    token = obter_token(client, estudante.email)
    resp = client.patch(
        f"/users/{alvo.id}/plano", headers=cabecalho_auth(token), json={"plano": "free"}
    )
    assert resp.status_code == 403
