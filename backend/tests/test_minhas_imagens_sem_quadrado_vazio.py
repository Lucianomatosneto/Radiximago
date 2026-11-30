"""
MINHAS IMAGENS SEM MINIATURA VAZIA (relatorio de auditoria, ponto 16 -
29/11/2026). Causa: a lista das imagens salvas trazia toda imagem salva,
mas a miniatura (/search/{id}/preview) so existe para ficha APROVADA e
imagem ATIVA - salva cuja ficha depois foi arquivada, desativada ou voltou
para analise virava um quadrado vazio. Agora so vem o que pode ser exibido,
com a contagem das indisponiveis; nada e apagado.
"""

from app.modules.curations import StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.saved_images import SavedImage
from tests.conftest import cabecalho_auth, obter_token


def test_salvas_so_com_miniatura_possivel(client, db, criar_usuario, criar_ficha):
    usuario = criar_usuario()
    boa = criar_ficha(status=StatusCuradoria.APROVADA.value)
    voltou = criar_ficha(status=StatusCuradoria.APROVADA.value)
    desativada = criar_ficha(status=StatusCuradoria.APROVADA.value)
    for f in (boa, voltou, desativada):
        db.add(SavedImage(user_id=usuario.id, curation_id=f.id))
    db.commit()
    voltou.status = StatusCuradoria.EM_ANALISE.value
    db.get(OrthancReference, desativada.orthanc_reference_id).ativo = False
    db.commit()

    h = cabecalho_auth(obter_token(client, usuario.email))
    dados = client.get("/saved-images/", headers=h).json()
    assert [i["curation_id"] for i in dados["itens"]] == [boa.id]
    assert dados["indisponiveis"] == 2
    # cada item listado tem miniatura de verdade (mesma regra do preview)
    assert db.query(SavedImage).filter_by(user_id=usuario.id).count() == 3  # nada apagado

    voltou.status = StatusCuradoria.APROVADA.value  # aprovada de novo: reaparece
    db.commit()
    ids = {i["curation_id"] for i in client.get("/saved-images/", headers=h).json()["itens"]}
    assert ids == {boa.id, voltou.id}
