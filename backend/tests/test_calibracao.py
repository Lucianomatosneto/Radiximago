"""
CALIBRACAO DAS MEDIDAS PELO CURADOR (06/12/2026, BUG-02 e BUG-16).

- curador/administrador gravam e desfazem; estudante so le; tudo na auditoria;
- o servidor aplica a calibracao nas contas da tomografia (espacamento,
  posicao do 1o corte e a conferencia de espacamento regular dos cortes);
- validacoes: faixa do tamanho do pixel e referencia obrigatoria na linha.
"""
import pytest
from pydicom.dataset import Dataset
from pydicom.sequence import Sequence

from app.modules.audit_logs import AuditLog
from app.modules.calibracao import CalibracaoSerie
from app.modules.pasta import PastaItem
from app.modules.reconstrucao import fonte
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_reconstrucao_api import ESP_XY, ESP_Z, NZ, SERIE, _cab
from tests.test_reconstrucao_api import orthanc_falso, tomografia  # noqa: F401 - fixtures


@pytest.fixture()
def serie(tomografia, db):  # noqa: F811
    tomografia.series_instance_uid = SERIE
    db.commit()
    yield tomografia
    db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == SERIE).delete()
    db.commit()


def _url():
    return f"/calibracao/serie/{SERIE}"


def test_curador_calibra_e_o_servidor_usa_nas_contas(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    cab = _cab(client, criar_usuario)
    assert client.get(_url(), headers=cab).json() == {"calibracao": None, "confirmada": False}

    r = client.put(_url(), headers=cab, json={"mm_por_pixel": 0.8, "pixel_arquivo_mm": ESP_XY, "metodo": "linha",
                                               "referencia_mm": 8.5, "estrutura": "coroa do 11"})
    assert r.status_code == 200, r.text
    assert r.json()["confirmada"] is True
    c = r.json()["calibracao"]
    assert c["mm_por_pixel"] == 0.8 and c["metodo"] == "linha" and c["referencia_mm"] == 8.5 and c["calibrado_por"]

    # o fator (0,8 / 0,4 = 2) vale para os 3 eixos, como o tamanho real
    g = client.get(f"/reconstrucao/{serie.id}/geometria", headers=cab).json()
    assert g["espacamento_mm"] == pytest.approx([ESP_Z * 2, 0.8, 0.8])
    assert g["altura_mm"] == pytest.approx((NZ - 1) * ESP_Z * 2)
    # a conferencia de espacamento regular continua passando com o fator
    geo = fonte.geometria("corte-00")
    vol = fonte.carregar_volume(geo, (0, 10, 0, 10))
    assert vol.espacamento == pytest.approx((ESP_Z * 2, 0.8, 0.8))

    log = db.query(AuditLog).filter(AuditLog.acao == "calibracao_medidas").order_by(AuditLog.id.desc()).first()
    assert SERIE in log.detalhes and "0.8 mm" in log.detalhes and "coroa do 11" in log.detalhes

    # desfazer: volta ao valor do arquivo
    assert client.delete(_url(), headers=cab).json() == {"calibracao": None, "confirmada": False}
    g = client.get(f"/reconstrucao/{serie.id}/geometria", headers=cab).json()
    assert g["espacamento_mm"] == pytest.approx([ESP_Z, ESP_XY, ESP_XY])
    assert db.query(AuditLog).filter(AuditLog.acao == "calibracao_medidas_desfeita").count() >= 1


@pytest.mark.parametrize("perfil", [UserRole.estudante, UserRole.professor, UserRole.pesquisador])
def test_quem_nao_e_curador_nao_calibra(client, criar_usuario, serie, orthanc_falso, perfil):  # noqa: F811
    cab = _cab(client, criar_usuario, perfil)
    corpo = {"mm_por_pixel": 0.3, "metodo": "valor"}
    assert client.put(_url(), headers=cab, json=corpo).status_code == 403
    assert client.delete(_url(), headers=cab).status_code == 403


@pytest.mark.parametrize("corpo", [
    {"mm_por_pixel": 0.001, "metodo": "valor"},
    {"mm_por_pixel": 9, "metodo": "valor"},
    {"mm_por_pixel": 0.3, "metodo": "linha"},  # linha sem o tamanho real
    {"mm_por_pixel": 0.3, "metodo": "outro"},
])
def test_valores_invalidos(client, criar_usuario, serie, orthanc_falso, corpo):  # noqa: F811
    assert client.put(_url(), headers=_cab(client, criar_usuario), json=corpo).status_code == 422


def test_serie_que_nao_existe(client, criar_usuario, serie, orthanc_falso):  # noqa: F811
    r = client.get("/calibracao/serie/9.9.9.9", headers=_cab(client, criar_usuario))
    assert r.status_code == 404


def test_geometria_diz_se_a_escala_foi_confirmada(client, criar_usuario, serie, orthanc_falso):  # noqa: F811
    # N1-04: a tela so marca "nao calibrado" quando o servidor diz False
    cab = _cab(client, criar_usuario)
    geo = lambda: client.get(f"/reconstrucao/{serie.id}/geometria", headers=cab).json()["calibrado"]  # noqa: E731
    assert geo() is False
    client.put(_url(), headers=cab, json={"mm_por_pixel": 0.8, "metodo": "valor"})
    assert geo() is True
    client.delete(_url(), headers=cab)
    assert geo() is False


@pytest.mark.parametrize("calibradas, esperado", [({}, False), ({"1.origem": 0.3}, None), ({"1.derivada": 0.3}, True)])
def test_serie_derivada_de_calibrada_nao_e_dada_como_nao_calibrada(serie, orthanc_falso, monkeypatch, calibradas, esperado):  # noqa: F811
    # marcar errado uma medida calibrada e pior que nao marcar
    ler = fonte.ler_corte

    def derivado(oid, so_cabecalho=False):
        ds = ler(oid, so_cabecalho)
        origem = Dataset()
        origem.SeriesInstanceUID = "1.origem"
        ds.SeriesInstanceUID = "1.derivada"
        ds.ReferencedSeriesSequence = Sequence([origem])
        return ds

    monkeypatch.setattr(fonte, "ler_corte", derivado)
    monkeypatch.setattr(fonte, "buscar_calibracao", calibradas.get)
    assert fonte.geometria("corte-00").calibrado is esperado


def test_serie_gerada_herda_a_duvida_da_origem(client, criar_usuario, serie, orthanc_falso, db):  # noqa: F811
    # N1-04: a serie da pasta pessoal nao tem calibracao propria. Origem nunca
    # calibrada: a tela marca. Calibrada: nao se sabe se a serie e de antes.
    dono, outro = criar_usuario(perfil=UserRole.curador), criar_usuario(perfil=UserRole.curador)
    cab, cab_outro = (cabecalho_auth(obter_token(client, u.email)) for u in (dono, outro))
    db.add(PastaItem(usuario_id=dono.id, orthanc_reference_id=serie.id, estudo_origem_uid="1.2", estudo_uid="1.3", serie_uid="1.2.gerada",
                     numero_serie=9001, tipo="reformatacao", nome="", parametros={}, total_imagens=1, bytes=1, instancias_orthanc=[]))
    db.commit()
    url = "/calibracao/serie/1.2.gerada"
    assert client.get(url, headers=cab).json() == {"calibracao": None, "confirmada": False}
    assert client.get(url, headers=cab_outro).status_code == 404  # e so do dono
    client.put(_url(), headers=cab, json={"mm_por_pixel": 0.8, "metodo": "valor"})
    assert client.get(url, headers=cab).json() == {"calibracao": None, "confirmada": None}
    assert client.put(url, headers=cab, json={"mm_por_pixel": 0.8, "metodo": "valor"}).status_code == 404  # calibra-se a original
    db.query(PastaItem).filter(PastaItem.serie_uid == "1.2.gerada").delete()
    db.commit()
