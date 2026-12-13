"""
Item 5 (08/12/2026) - "so reserva ao Salvar".

Regra de negocio:
- Abrir uma imagem cria uma ficha EM_ANALISE, mas ela ainda NAO esta salva
  (salvo_em = NULL): e so uma reserva aberta.
- O primeiro Salvar (PATCH) fixa salvo_em: a ficha vira rascunho e fica
  reservada para o curador reabrir.
- Sair sem salvar chama POST /curation/{id}/soltar, que APAGA a ficha nao
  salva -> a imagem volta para a fila.
- Soltar NAO apaga uma ficha ja salva, nem a ficha de outro curador.
"""

from app.modules.curations import Curation, StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _abrir(client, token, referencia_id):
    """Abre a imagem (cria a ficha) e devolve o curation_id."""
    resposta = client.post(
        f"/curation/{referencia_id}",
        headers=cabecalho_auth(token),
        json={"tipo_radiografia": "periapical"},
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()["curation_id"]


def test_abrir_imagem_nao_marca_salvo_em(client, db, criar_usuario, criar_referencia):
    """Abrir cria a ficha, mas salvo_em continua NULL (reserva nao salva)."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    referencia = criar_referencia()

    curation_id = _abrir(client, token, referencia.id)

    db.expire_all()
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    assert ficha is not None
    assert ficha.salvo_em is None


def test_salvar_marca_salvo_em(client, db, criar_usuario, criar_referencia):
    """O primeiro PATCH (Salvar) fixa salvo_em: a ficha vira rascunho."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token, referencia.id)

    resposta = client.patch(
        f"/curation/{curation_id}",
        headers=cabecalho_auth(token),
        json={"tipo_radiografia": "panoramica"},
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["salvo_em"] is not None

    db.expire_all()
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    assert ficha.salvo_em is not None


def test_modo_curadoria_completa_por_padrao_e_vira_metadados(client, db, criar_usuario, criar_referencia):
    """P7 (13/12/2026): a ficha nasce 'completa'; o PATCH pode marcar 'metadados'
    (curadoria só por anonimização + metadados). Valor inválido é recusado."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token, referencia.id)

    # nasce como curadoria completa
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    assert ficha.modo_curadoria == "completa"

    # marca como 'metadados' e a resposta reflete
    resposta = client.patch(
        f"/curation/{curation_id}",
        headers=cabecalho_auth(token),
        json={"modo_curadoria": "metadados"},
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["modo_curadoria"] == "metadados"
    db.expire_all()
    assert db.query(Curation).filter(Curation.id == curation_id).first().modo_curadoria == "metadados"

    # a ficha completa (GET) também expõe o modo
    completa = client.get(f"/curation/{curation_id}", headers=cabecalho_auth(token))
    assert completa.status_code == 200, completa.text
    assert completa.json()["modo_curadoria"] == "metadados"

    # valor fora dos dois permitidos é recusado (422)
    ruim = client.patch(
        f"/curation/{curation_id}",
        headers=cabecalho_auth(token),
        json={"modo_curadoria": "qualquer"},
    )
    assert ruim.status_code == 422


def test_soltar_apaga_ficha_nao_salva(client, db, criar_usuario, criar_referencia):
    """Soltar uma ficha nunca salva apaga ela -> imagem volta a fila."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token, referencia.id)

    resposta = client.post(
        f"/curation/{curation_id}/soltar",
        headers=cabecalho_auth(token),
    )
    assert resposta.status_code == 204, resposta.text

    db.expire_all()
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    assert ficha is None

    # a imagem voltou a fila: da pra abrir de novo (criar outra ficha)
    novo_id = _abrir(client, token, referencia.id)
    assert novo_id != curation_id


def test_soltar_nao_apaga_ficha_salva(client, db, criar_usuario, criar_referencia):
    """Ficha ja salva (rascunho) NAO e apagada pelo soltar (requisito 5.2)."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token, referencia.id)

    client.patch(
        f"/curation/{curation_id}",
        headers=cabecalho_auth(token),
        json={"tipo_radiografia": "panoramica"},
    )

    resposta = client.post(
        f"/curation/{curation_id}/soltar",
        headers=cabecalho_auth(token),
    )
    assert resposta.status_code == 204, resposta.text

    db.expire_all()
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    assert ficha is not None
    assert ficha.salvo_em is not None


def test_soltar_de_outro_curador_nao_apaga(client, db, criar_usuario, criar_referencia):
    """Um curador nao solta a ficha aberta por outro curador."""
    dono = criar_usuario(perfil=UserRole.curador)
    outro = criar_usuario(perfil=UserRole.curador)
    token_dono = obter_token(client, dono.email)
    token_outro = obter_token(client, outro.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token_dono, referencia.id)

    resposta = client.post(
        f"/curation/{curation_id}/soltar",
        headers=cabecalho_auth(token_outro),
    )
    assert resposta.status_code == 204, resposta.text

    db.expire_all()
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    assert ficha is not None  # continua reservada ao dono
