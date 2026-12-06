"""
ESCALA DAS RADIOGRAFIAS 2D (06/12/2026, BUG-16): os metadados da serie
passam pelo Radix - 2D calibrada leva o pixel do curador; 2D sem calibracao
perde o tamanho do pixel (a regua mostra px); tomografia passa igual.
"""
import pytest

from app.modules import orthanc_client
from app.modules.calibracao import CalibracaoSerie
from app.modules.dicomweb_metadados import ajustar_escala_2d
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token

ESTUDO, SERIE = "1.2.826.0.1.3680043.8.498.777.1", "1.2.826.0.1.3680043.8.498.777.2"


def _inst(modalidade="PX"):
    return {"00080060": {"vr": "CS", "Value": [modalidade]}, "00280030": {"vr": "DS", "Value": [0.1, 0.1]},
            "00181164": {"vr": "DS", "Value": [0.1, 0.1]}, "00080018": {"vr": "UI", "Value": ["1.2.3"]}}


def test_ajuste_da_escala():
    sem = ajustar_escala_2d([_inst()], None)[0]
    assert "00280030" not in sem and "00181164" not in sem and sem["00080018"] == _inst()["00080018"]
    com = ajustar_escala_2d([_inst()], 0.25)[0]
    assert com["00280030"]["Value"] == [0.25, 0.25] and "00181164" not in com
    assert ajustar_escala_2d([_inst("CT")], 0.25)[0] == _inst("CT")


class _Resposta:
    def __init__(self, dados, status=200):
        self.dados, self.status_code = dados, status

    def json(self):
        return self.dados

    def raise_for_status(self):
        return None


@pytest.fixture()
def serie_2d(criar_referencia, db, monkeypatch):
    ref = criar_referencia()
    ref.study_instance_uid, ref.series_instance_uid = ESTUDO, SERIE
    db.commit()
    pedidos = []

    def get(url, headers=None, timeout=None):
        pedidos.append((url, headers))
        return _Resposta([_inst()])

    monkeypatch.setattr(orthanc_client._client, "get", get)
    yield pedidos
    db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == SERIE).delete()
    db.commit()


def _url():
    return f"/visualizador/dicomweb-metadados/{ESTUDO}/{SERIE}"


def test_sem_calibracao_vira_px_e_com_calibracao_vira_mm(client, criar_usuario, serie_2d, db):
    cab = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))
    r = client.get(_url(), headers={**cab, "Host": "viewer.teste"})
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/dicom+json")
    assert "00280030" not in r.json()[0]
    url, cabecalhos = serie_2d[-1]
    assert url.endswith(f"/dicom-web/studies/{ESTUDO}/series/{SERIE}/metadata"), url
    assert cabecalhos["Host"] == "viewer.teste", cabecalhos

    db.add(CalibracaoSerie(serie_uid=SERIE, mm_por_pixel=0.12, metodo="valor"))
    db.commit()
    assert client.get(_url(), headers=cab).json()[0]["00280030"]["Value"] == [0.12, 0.12]


def test_quem_nao_pode_ver_o_estudo_recebe_403(client, criar_usuario, serie_2d):
    cab = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    assert client.get(_url(), headers=cab).status_code == 403
    assert serie_2d == []  # nem chegou a pedir ao Orthanc
