"""
SEGUNDA OPINIAO: AS IMAGENS PENDENTES ABREM PARA O REVISOR (relatorio de
auditoria, ponto 24 - 29/11/2026).

Causa encontrada: a imagem que chegou por "enviar para analise" (estudante
-> curador A) so e visivel para quem enviou e para o curador A. Quando A
pede segunda opiniao, o curador B (revisor) via a imagem na fila, mas o
link do visualizador, a previa e as series respondiam 404 - a imagem nao
abria. Agora: imagem com segunda opiniao EM ANDAMENTO (solicitada ou
respondida) abre para os perfis da Segunda opiniao (curador e
administrador). Nada mais muda na visibilidade.
"""

import pytest

from app.modules.curations import StatusCuradoria
from app.modules.orthanc_references import DestinoImagem, OrthancReference
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.fixture()
def cenario(client, db, criar_usuario, criar_ficha):
    estudante = criar_usuario(perfil=UserRole.estudante)
    curador_a = criar_usuario(perfil=UserRole.curador)
    curador_b = criar_usuario(perfil=UserRole.curador)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    ref.destino = DestinoImagem.ANALISE.value
    ref.enviado_por_id = estudante.id
    ref.analise_destinatario_id = curador_a.id
    db.commit()
    return estudante, curador_a, curador_b, ficha, ref


def _pedir(client, curador, ficha):
    r = client.post(f"/curation/{ficha.id}/request-review", headers=cabecalho_auth(obter_token(client, curador.email)),
                    json={"motivo": "Dúvida no achado.", "primeiro_parecer": "Acho que é cárie."})
    assert r.status_code == 200, r.text


def test_revisor_abre_imagem_em_analise_com_segunda_opiniao(client, cenario):
    _, curador_a, curador_b, ficha, ref = cenario
    h_b = cabecalho_auth(obter_token(client, curador_b.email))
    # antes do pedido, B nao ve a imagem de analise de A (regra mantida)
    assert client.get(f"/curation/{ref.id}/viewer-url", headers=h_b).status_code == 404
    _pedir(client, curador_a, ficha)
    fila = client.get("/curation/reviews/pending", headers=h_b).json()["itens"]
    assert any(i["curation"]["id"] == ficha.id for i in fila)
    r = client.get(f"/curation/{ref.id}/viewer-url", headers=h_b)
    assert r.status_code == 200, r.text
    assert r.json()["abrivel"] is True and ref.study_instance_uid in r.json()["viewer_url"]
    assert client.get(f"/curation/{ficha.id}", headers=h_b).status_code == 200


def test_estudante_continua_sem_acesso_a_imagem_dos_outros(client, cenario, criar_usuario):
    _, curador_a, _, ficha, ref = cenario
    _pedir(client, curador_a, ficha)
    outro = criar_usuario(perfil=UserRole.estudante)
    h = cabecalho_auth(obter_token(client, outro.email))
    assert client.get(f"/curation/{ref.id}/viewer-url", headers=h).status_code in (403, 404)


def test_portaria_do_visualizador_libera_o_estudo_para_o_revisor(client, db, cenario):
    """O OHIF busca a imagem pela portaria (GET /visualizador/autorizar):
    sem isso o link abria, mas a imagem nao carregava."""
    from tests.test_acesso_imagens import _pedir as pedir_portaria, _uid_numerico

    _, curador_a, curador_b, ficha, ref = cenario
    ref.study_instance_uid = _uid_numerico()
    db.commit()
    t_b = obter_token(client, curador_b.email)
    uri = f"/dicom-web/studies/{ref.study_instance_uid}/series"
    assert pedir_portaria(client, t_b, uri).status_code == 403  # antes do pedido: nao ve
    _pedir(client, curador_a, ficha)
    assert pedir_portaria(client, t_b, uri).status_code == 204  # com segunda opiniao: abre


# 06/12/2026 (relatorio de teste, BUG-03): a Curadoria abre a tomografia na
# Estacao com a serie - o banco guarda o ID interno do Orthanc, entao o
# viewer-url devolve o SeriesInstanceUID DICOM (perguntado ao Orthanc)
def test_viewer_url_devolve_o_uid_dicom_da_serie(client, db, criar_usuario, criar_ficha, monkeypatch):
    from app.modules import orthanc_client

    curador = criar_usuario(perfil=UserRole.curador)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    ref.series_instance_uid = "id-interno-da-serie"
    db.commit()
    monkeypatch.setattr(orthanc_client, "series_instance_uid_dicom", lambda ident: "1.2.3.999" if ident == "id-interno-da-serie" else None)
    r = client.get(f"/curation/{ref.id}/viewer-url", headers=cabecalho_auth(obter_token(client, curador.email)))
    assert r.status_code == 200, r.text
    assert r.json()["series_instance_uid"] == "1.2.3.999"


# RDX-318 (31/12/2026, teste da v225): o pedido de uma imagem retirada do acervo continuava na
# fila, a portaria recusava a imagem (certo) e a tela so dizia "tentar de novo".
def test_imagem_retirada_do_acervo_sai_da_fila_de_quem_revisa_e_volta_se_reativada(client, db, cenario):
    from tests.test_acesso_imagens import _pedir as pedir_portaria, _uid_numerico

    _, curador_a, curador_b, ficha, ref = cenario
    ref.study_instance_uid = _uid_numerico()
    db.commit()
    _pedir(client, curador_a, ficha)
    t_a, t_b = (obter_token(client, c.email) for c in (curador_a, curador_b))
    h_a, h_b = cabecalho_auth(t_a), cabecalho_auth(t_b)

    def na_fila(h):
        return [i for i in client.get("/curation/reviews/pending", headers=h).json()["itens"] if i["curation"]["id"] == ficha.id]

    review = na_fila(h_b)[0]["id"]
    assert na_fila(h_a)[0]["orthanc_reference"]["ativo"] is True

    ref.ativo = False
    db.commit()
    assert na_fila(h_b) == []  # quem revisa nao tem o que avaliar
    assert na_fila(h_a)[0]["orthanc_reference"]["ativo"] is False  # quem pediu continua vendo o pedido
    for h, token in ((h_a, t_a), (h_b, t_b)):
        assert pedir_portaria(client, token, f"/dicom-web/studies/{ref.study_instance_uid}/series").status_code == 403
        link = client.get(f"/curation/{ref.id}/viewer-url", headers=h).json()
        assert (link["abrivel"], link["viewer_url"], link["codigo"]) == (False, None, "imagem_retirada")
    # quem ja estava com o pedido aberto na tela nao da parecer sem ver a imagem
    assert client.get(f"/curation/reviews/{review}/detalhe", headers=h_b).json()["pode_responder"] is False
    r = client.post(f"/curation/reviews/{review}/respond", headers=h_b, json={"classificacao": "concordo"})
    assert r.status_code == 409 and "retirada do acervo" in r.json()["detail"]

    ref.ativo = True
    db.commit()
    assert na_fila(h_b)[0]["id"] == review
    assert client.get(f"/curation/{ref.id}/viewer-url", headers=h_b).json()["abrivel"] is True
    assert client.post(f"/curation/reviews/{review}/respond", headers=h_b, json={"classificacao": "concordo"}).status_code == 200


def test_parecer_devolvido_diz_se_a_imagem_foi_retirada(client, db, cenario):
    _, curador_a, curador_b, ficha, ref = cenario
    _pedir(client, curador_a, ficha)
    h_a, h_b = (cabecalho_auth(obter_token(client, c.email)) for c in (curador_a, curador_b))
    review = next(i["id"] for i in client.get("/curation/reviews/pending", headers=h_b).json()["itens"] if i["curation"]["id"] == ficha.id)
    assert client.post(f"/curation/reviews/{review}/respond", headers=h_b, json={"classificacao": "concordo"}).status_code == 200
    ref.ativo = False
    db.commit()
    item = next(i for i in client.get("/curation/reviews/answered", headers=h_a).json()["itens"] if i["id"] == review)
    assert item["orthanc_reference"]["ativo"] is False


def test_administrador_continua_abrindo_a_imagem_retirada(client, db, cenario, criar_usuario):
    """A portaria libera tudo ao administrador: o que ele ve e faz nao muda."""
    _, curador_a, _, ficha, ref = cenario
    _pedir(client, curador_a, ficha)
    ref.ativo = False
    db.commit()
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    assert client.get(f"/curation/{ref.id}/viewer-url", headers=h).json()["abrivel"] is True
    item = next(i for i in client.get("/curation/reviews/pending", headers=h).json()["itens"] if i["curation"]["id"] == ficha.id)
    assert item["orthanc_reference"]["ativo"] is False  # a fila avisa, para ele poder reativar
    assert client.get(f"/curation/reviews/{item['id']}/detalhe", headers=h).json()["pode_responder"] is True
    assert client.post(f"/curation/reviews/{item['id']}/respond", headers=h, json={"classificacao": "concordo"}).status_code == 200


def test_retirada_nao_abre_outra_imagem_do_mesmo_estudo(client, db, cenario, criar_ficha):
    """A portaria decide pelo estudo; o link, pela imagem: nunca a vizinha no lugar da retirada."""
    _, curador_a, _, ficha, ref = cenario
    vizinha = db.get(OrthancReference, criar_ficha(status=StatusCuradoria.EM_ANALISE.value).orthanc_reference_id)
    vizinha.study_instance_uid = ref.study_instance_uid
    ref.ativo = False
    db.commit()
    h = cabecalho_auth(obter_token(client, curador_a.email))
    assert client.get(f"/curation/{ref.id}/viewer-url", headers=h).json()["codigo"] == "imagem_retirada"
    assert client.get(f"/curation/{vizinha.id}/viewer-url", headers=h).json()["abrivel"] is True
