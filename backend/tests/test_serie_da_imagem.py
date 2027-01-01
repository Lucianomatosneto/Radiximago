"""
RDX-327 (01/01/2027): em exame com mais de uma serie (imagem de localizacao, serie
gerada pela Estacao), o visor abria a primeira, que podia nao ser a da imagem. O
servidor passa a dizer qual e. Dados inventados; Orthanc simulado.
"""

import uuid

import httpx
import pytest

from app.modules import orthanc_client
from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.fixture()
def cenario(client, db, criar_usuario, criar_ficha, monkeypatch):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, ativo=True)
    ref = ficha.orthanc_reference
    ref.series_instance_uid = f"interno-{uuid.uuid4().hex}"
    db.commit()
    interno = ref.series_instance_uid
    monkeypatch.setattr(orthanc_client, "obter_detalhes_serie",
                        lambda i: {"ParentStudy": "estudo-interno", "MainDicomTags": {"SeriesInstanceUID": "1.2.3.80" if i == interno else "1.2.3.1"}})

    def cab(perfil=UserRole.estudante):
        return cabecalho_auth(obter_token(client, criar_usuario(perfil=perfil).email))

    return ficha, ref, cab


def test_diz_a_serie_da_imagem_a_quem_pode_ver(client, cenario):
    _, ref, cab = cenario
    for perfil in (UserRole.estudante, UserRole.administrador, UserRole.suporte):
        r = client.get(f"/visualizador/serie/{ref.id}", headers=cab(perfil))
        assert (r.status_code, r.json()) == (200, {"series_instance_uid": "1.2.3.80"})


def test_mesma_permissao_da_portaria(client, db, cenario, criar_ficha):
    ficha, ref, cab = cenario
    pendente = criar_ficha(status=StatusCuradoria.PENDENTE.value)
    assert client.get(f"/visualizador/serie/{ref.id}").status_code == 401
    assert client.get(f"/visualizador/serie/{pendente.orthanc_reference_id}", headers=cab()).status_code == 404
    assert client.get("/visualizador/serie/999999999", headers=cab()).status_code == 404
    ref.ativo = False  # retirada do acervo: so administrador e suporte
    db.commit()
    assert client.get(f"/visualizador/serie/{ref.id}", headers=cab(UserRole.curador)).status_code == 404
    assert client.get(f"/visualizador/serie/{ref.id}", headers=cab(UserRole.suporte)).status_code == 200


def test_cadastro_com_uid_dicom_ou_sem_serie_nao_consulta_o_orthanc(client, db, cenario, monkeypatch):
    _, ref, cab = cenario
    monkeypatch.setattr(orthanc_client, "obter_detalhes_serie", lambda i: pytest.fail("nao devia consultar"))
    h = cab()
    for guardada in ("1.2.826.5", None):
        ref.series_instance_uid = guardada
        db.commit()
        assert client.get(f"/visualizador/serie/{ref.id}", headers=h).json() == {"series_instance_uid": guardada}


def test_orthanc_fora_do_ar_e_erro_e_nao_serie_desconhecida(client, cenario, monkeypatch):
    _, ref, cab = cenario

    def cair(_):
        raise httpx.ConnectError("fora do ar")

    monkeypatch.setattr(orthanc_client, "obter_detalhes_serie", cair)
    assert client.get(f"/visualizador/serie/{ref.id}", headers=cab()).status_code == 502


def test_lista_de_series_marca_a_da_imagem(client, cenario, monkeypatch):
    ficha, ref, cab = cenario

    class Resposta:
        def raise_for_status(self):
            return None

        def json(self):
            return [{"ID": "outra", "MainDicomTags": {"SeriesInstanceUID": "1.2.3.1", "SeriesNumber": "0"}, "Instances": ["a"]},
                    {"ID": ref_interno, "MainDicomTags": {"SeriesInstanceUID": "1.2.3.80", "SeriesNumber": "1"}, "Instances": ["b", "c"]}]

    ref_interno = ref.series_instance_uid
    monkeypatch.setattr(orthanc_client, "obter_detalhes_instancia", lambda _: {"ParentSeries": ref_interno})
    monkeypatch.setattr(orthanc_client._client, "get", lambda *a, **k: Resposta())
    r = client.get(f"/search/{ficha.id}/series", headers=cab())
    assert r.status_code == 200, r.text
    assert [(s["series_instance_uid"], s["da_imagem"]) for s in r.json()["series"]] == [("1.2.3.1", False), ("1.2.3.80", True)]
