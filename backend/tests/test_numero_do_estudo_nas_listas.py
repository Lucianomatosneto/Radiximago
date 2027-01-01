"""
RDX-312 (31/12/2026): o visor do Radix abre a imagem pelo numero do estudo
(StudyInstanceUID). Antes a tela o tirava de dentro do link do OHIF, que vai
sair; agora cada lista o informa. Dados inventados.
"""

from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def test_cada_lista_informa_o_numero_do_estudo(client, db, criar_usuario, criar_ficha):
    dono, colega = criar_usuario(perfil=UserRole.professor), criar_usuario(perfil=UserRole.estudante)
    h_dono, h_colega = (cabecalho_auth(obter_token(client, u.email)) for u in (dono, colega))
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, ativo=True)
    ref = ficha.orthanc_reference
    ref.enviado_por_id = dono.id
    db.commit()
    estudo = ref.study_instance_uid
    assert estudo
    assert client.post(f"/saved-images/{ficha.id}", headers=h_dono).status_code == 200
    assert client.post(f"/shares/{ficha.id}", json={"email": colega.email}, headers=h_dono).status_code == 200

    def da_imagem(caminho, cab):
        r = client.get(caminho, headers=cab)
        assert r.status_code == 200, r.text
        return next(i for i in r.json()["itens"] if ref.id in (i.get("orthanc_reference_id"), i.get("id")))

    total = client.get("/search?limit=1", headers=h_dono).json()["total"]
    assert da_imagem(f"/search?limit=1&skip={total - 1}", h_dono)["study_instance_uid"] == estudo
    assert da_imagem("/saved-images/", h_dono)["study_instance_uid"] == estudo
    assert da_imagem("/envios/meus", h_dono)["study_instance_uid"] == estudo
    assert da_imagem("/shares/recebidas", h_colega)["study_instance_uid"] == estudo


def test_imagem_sem_numero_do_estudo_diz_o_motivo_sem_citar_outro_programa(client, db, criar_usuario, criar_ficha):
    curador = criar_usuario(perfil=UserRole.curador)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)
    ficha.orthanc_reference.study_instance_uid = None
    db.commit()
    r = client.get(f"/curation/{ficha.orthanc_reference_id}/viewer-url", headers=cabecalho_auth(obter_token(client, curador.email)))
    assert r.status_code == 200, r.text
    assert r.json()["abrivel"] is False
    assert r.json()["motivo"] == "Esta imagem não tem o número do estudo e não pode ser aberta."
