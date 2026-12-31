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

import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.modules.anexos_curadoria import AnexoCuradoria
from app.modules.curations import Curation, StatusCuradoria
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _nova as _nova_pintura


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


def test_soltar_nao_apaga_ficha_com_pintura_pessoal(client, db, criar_usuario, criar_referencia):
    """N1-01 (22/12/2026): se o curador PINTOU (pintura pessoal) e sai sem salvar
    a ficha, o soltar NÃO pode apagá-la — a pintura se perderia pelo CASCADE e, ao
    reabrir, surgiria uma ficha nova (número diferente). A ficha e a pintura ficam,
    e reabrir devolve a MESMA ficha."""
    usuario = criar_usuario(perfil=UserRole.curador)
    token = obter_token(client, usuario.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token, referencia.id)

    # o curador pinta nessa ficha (camada pessoal), sem "Salvar" a ficha
    r = client.post(
        f"/segmentacoes-pessoais/ficha/{curation_id}",
        headers=cabecalho_auth(token),
        json=_nova_pintura(),
    )
    assert r.status_code in (200, 201), r.text

    # sai sem salvar -> soltar
    resposta = client.post(f"/curation/{curation_id}/soltar", headers=cabecalho_auth(token))
    assert resposta.status_code == 204, resposta.text

    db.expire_all()
    # a ficha CONTINUA (tem trabalho do usuário)
    assert db.query(Curation).filter(Curation.id == curation_id).first() is not None
    # a pintura CONTINUA
    assert db.query(SegmentacaoPessoal).filter_by(curation_id=curation_id).count() == 1
    # reabrir devolve a MESMA ficha (mesmo número)
    assert _abrir(client, token, referencia.id) == curation_id


def _pintura_oficial(curation_id):
    return SegmentacaoCuradoria(curation_id=curation_id, nome="Dente 36", cor="#56B4E9", mascara=b"x", largura=40, altura=20)


def _anexo(curation_id):
    return AnexoCuradoria(curation_id=curation_id, nome_original="foto.jpg", arquivo=f"n1-01-{curation_id}.jpg",
                          tipo_mime="image/jpeg", tamanho=1)


@pytest.mark.parametrize("trabalho", [_pintura_oficial, _anexo])
def test_soltar_nao_apaga_ficha_com_pintura_oficial_ou_anexo(client, db, criar_usuario, criar_referencia, trabalho):
    """A aba Pintura da Curadoria grava na camada oficial: sumia do mesmo jeito."""
    token = obter_token(client, criar_usuario(perfil=UserRole.curador).email)
    referencia = criar_referencia()
    curation_id = _abrir(client, token, referencia.id)
    item = trabalho(curation_id)
    db.add(item)
    db.commit()

    assert client.post(f"/curation/{curation_id}/soltar", headers=cabecalho_auth(token)).status_code == 204

    db.expire_all()
    assert db.query(type(item)).filter_by(curation_id=curation_id).count() == 1
    assert _abrir(client, token, referencia.id) == curation_id


def test_pintura_gravada_no_mesmo_instante_nao_se_perde(client, db, criar_usuario, criar_referencia):
    """A pintura esta sendo gravada quando a tela solta a ficha: o soltar espera e ve a pintura."""
    token = obter_token(client, criar_usuario(perfil=UserRole.curador).email)
    curation_id = _abrir(client, token, criar_referencia().id)
    cabecalho = cabecalho_auth(token)
    db.add(_pintura_oficial(curation_id))
    db.flush()  # gravando, ainda sem confirmar

    with ThreadPoolExecutor(1) as outra:
        soltar = outra.submit(client.post, f"/curation/{curation_id}/soltar", headers=cabecalho)
        time.sleep(1)
        esperou = not soltar.done()
        db.commit()
        assert soltar.result(timeout=20).status_code == 204
    assert esperou

    db.expire_all()
    assert db.query(SegmentacaoCuradoria).filter_by(curation_id=curation_id).count() == 1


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


# ---------------------------------------------------------------------------
# Governanca da reserva (15/12/2026, pedido do Luciano): "so o Salvar reserva;
# a reserva vale uma semana; quem salva primeiro fica com o exame".
# ---------------------------------------------------------------------------


def test_salvar_reserva_o_exame_e_bloqueia_outro_curador(client, db, criar_usuario, criar_referencia):
    """O primeiro Salvar reserva o exame por uma semana: enquanto a reserva
    esta ativa, outro curador nao consegue abrir (409) nem salvar por cima."""
    dono = criar_usuario(perfil=UserRole.curador)
    outro = criar_usuario(perfil=UserRole.curador)
    tok_dono = obter_token(client, dono.email)
    tok_outro = obter_token(client, outro.email)
    referencia = criar_referencia()
    curation_id = _abrir(client, tok_dono, referencia.id)
    # dono salva -> reserva ativa
    salvar = client.patch(f"/curation/{curation_id}", headers=cabecalho_auth(tok_dono),
                          json={"tipo_radiografia": "panoramica"})
    assert salvar.status_code == 200, salvar.text
    # outro nao abre o exame reservado
    r_abrir = client.post(f"/curation/{referencia.id}", headers=cabecalho_auth(tok_outro), json={})
    assert r_abrir.status_code == 409, r_abrir.text
    # outro nao salva por cima
    r_salvar = client.patch(f"/curation/{curation_id}", headers=cabecalho_auth(tok_outro),
                            json={"tipo_radiografia": "oclusal"})
    assert r_salvar.status_code == 409, r_salvar.text


def test_primeiro_a_salvar_fica_com_a_ficha(client, db, criar_usuario, criar_referencia):
    """Dois curadores abrem o mesmo exame (abrir nao reserva). Quem salvar
    primeiro fica com ele; o outro e bloqueado ao tentar salvar (409)."""
    a = criar_usuario(perfil=UserRole.curador)
    b = criar_usuario(perfil=UserRole.curador)
    tok_a = obter_token(client, a.email)
    tok_b = obter_token(client, b.email)
    referencia = criar_referencia()
    cid = _abrir(client, tok_a, referencia.id)
    # B abre o mesmo exame: sem reserva ativa, assume a ficha (retomada, 200)
    rb = client.post(f"/curation/{referencia.id}", headers=cabecalho_auth(tok_b), json={})
    assert rb.status_code == 200, rb.text
    assert rb.json()["curation_id"] == cid
    # A salva primeiro -> a ficha fica com A
    ra = client.patch(f"/curation/{cid}", headers=cabecalho_auth(tok_a),
                      json={"tipo_radiografia": "panoramica"})
    assert ra.status_code == 200, ra.text
    db.expire_all()
    assert db.query(Curation).filter(Curation.id == cid).first().curador_id == a.id
    # B tenta salvar depois -> 409 (A ja reservou)
    rb2 = client.patch(f"/curation/{cid}", headers=cabecalho_auth(tok_b),
                       json={"tipo_radiografia": "oclusal"})
    assert rb2.status_code == 409, rb2.text


def test_administrador_edita_ficha_reservada_sem_tirar_do_dono(client, db, criar_usuario, criar_referencia):
    """O administrador pode editar uma ficha reservada por outro curador, e
    isso NAO transfere a autoria (so 'assumir' na abertura transfere)."""
    dono = criar_usuario(perfil=UserRole.curador)
    admin = criar_usuario(perfil=UserRole.administrador)
    tok_dono = obter_token(client, dono.email)
    tok_admin = obter_token(client, admin.email)
    referencia = criar_referencia()
    cid = _abrir(client, tok_dono, referencia.id)
    client.patch(f"/curation/{cid}", headers=cabecalho_auth(tok_dono),
                 json={"tipo_radiografia": "panoramica"})
    r = client.patch(f"/curation/{cid}", headers=cabecalho_auth(tok_admin),
                     json={"tipo_radiografia": "oclusal"})
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.query(Curation).filter(Curation.id == cid).first().curador_id == dono.id


def test_campo_esvaziado_e_apagado_e_campo_ausente_nao_muda(client, db, criar_usuario, criar_referencia):
    """RDX-269: null enviado esvazia idade, sexo, qualidade e denticao; antes, o valor errado do ditado ficava."""
    token = obter_token(client, criar_usuario(perfil=UserRole.curador).email)
    curation_id = _abrir(client, token, criar_referencia().id)
    campos = ("idade_min", "idade_max", "genero", "qualidade_tecnica", "denticao")

    def gravar(corpo):
        resposta = client.patch(f"/curation/{curation_id}", headers=cabecalho_auth(token), json=corpo)
        assert resposta.status_code == 200, resposta.text
        db.expire_all()
        ficha = db.get(Curation, curation_id)
        return [getattr(ficha, c) for c in campos]

    cheios = [35, 35, "feminino", "boa", "permanente"]
    assert gravar(dict(zip(campos, cheios))) == cheios
    assert gravar({"descricao_didatica": "Outro campo."}) == cheios
    assert gravar({"idade_min": None, "genero": None}) == [None, 35, None, "boa", "permanente"]
    assert gravar(dict.fromkeys(campos)) == [None] * 5
