"""
MPR NA CURADORIA (30/11/2026 - relatorio de auditoria, ponto 30).

Criterios de aceite conferidos aqui (Orthanc FALSO, tomografia ARTIFICIAL
de tests/test_reconstrucao_api.py - nenhum dado real):
- so curador e administrador salvam/listam (perfis da curadoria);
- a MPR vira SERIE NOVA no MESMO estudo (mesmo StudyInstanceUID), com UID
  novo, ImageType DERIVED, referencia a serie de origem, pixel em mm e os
  valores do exame (HU);
- a tomografia original nao e reenviada nem alterada;
- autoria e data ficam registradas; a lista devolve quem fez;
- a imagem salva pode ser recuperada depois (PNG de cada corte);
- parametros invalidos (trecho fora, cortes demais) sao recusados;
- a sincronizacao com o Orthanc nao importa os cortes da MPR como imagens;
- auditoria "reconstrucao_mpr".
"""
import io

import numpy as np
import pytest
from PIL import Image
from pydicom import dcmread

from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.reconstrucao.modelo import ReconstrucaoMPR
from app.modules.reconstrucao.motor import Volume, corte_mpr, posicoes_mpr
from app.modules.users import UserRole
from tests.test_reconstrucao_api import (  # noqa: F401 - fixtures reaproveitadas
    COLUNAS, ESP_XY, ESP_Z, ESTUDO, LINHAS, NZ, SERIE, _cab, orthanc_falso, tomografia,
)


@pytest.fixture()
def limpa_mpr(db, tomografia):  # noqa: F811
    yield
    db.query(ReconstrucaoMPR).filter(ReconstrucaoMPR.orthanc_reference_id == tomografia.id).delete()
    db.commit()


def _salvar(client, cab, ref, **extra):
    corpo = {"plano": "sagital", "inicio_mm": 10, "fim_mm": 18, "intervalo_mm": 2, "espessura_mm": 0, **extra}
    return client.post(f"/reconstrucao/{ref.id}/mpr", headers=cab, json=corpo)


# ------------------------------------------------------------------ motor
def test_motor_planos_e_faixa():
    dados = np.zeros((10, 8, 6), dtype=np.int16)
    dados[:, :, 3] = 100  # um "plano" sagital claro em x=3
    vol = Volume(dados=dados, espacamento=(2.0, 1.0, 1.0))
    img, px = corte_mpr(vol, "sagital", 3.0)
    assert px == 1.0 and img.shape == (20, 8)  # z reamostrado para pixel de 1 mm: 10 cortes de 2 mm -> 20 linhas
    assert np.allclose(img, 100)
    media, _ = corte_mpr(vol, "sagital", 3.0, espessura_mm=2.0)  # x = 2,3,4 -> media 33.3
    mip, _ = corte_mpr(vol, "sagital", 3.0, espessura_mm=2.0, modo="mip")
    assert np.allclose(media, 100 / 3, atol=0.01) and np.allclose(mip, 100)
    assert posicoes_mpr(dados.shape, vol.espacamento, "axial", 0, 18, 6) == [0, 6, 12, 18]
    with pytest.raises(ValueError):
        posicoes_mpr(dados.shape, vol.espacamento, "axial", 0, 30, 1)  # passa de 18 mm
    with pytest.raises(ValueError, match="Cortes demais"):
        posicoes_mpr((1000, 8, 6), (1.0, 1.0, 1.0), "axial", 0, 999, 1)  # 1000 cortes > 400


# ------------------------------------------------------------------ servidor
def test_salva_mpr_no_mesmo_estudo_sem_mexer_na_original(client, criar_usuario, tomografia, orthanc_falso, db, monkeypatch, limpa_mpr):  # noqa: F811
    curador = criar_usuario(perfil=UserRole.curador)
    from tests.conftest import cabecalho_auth, obter_token
    cab = cabecalho_auth(obter_token(client, curador.email))
    r = _salvar(client, cab, tomografia)
    assert r.status_code == 201, r.text
    dados = r.json()
    assert dados["plano"] == "sagital" and dados["total_cortes"] == 5 and dados["criado_por"] == curador.nome
    assert dados["numero_serie"] == 9801 and dados["tamanho_pixel_mm"] == pytest.approx(ESP_XY)
    assert len(orthanc_falso) == 5  # so os cortes NOVOS foram enviados (a original nao)
    ds = dcmread(io.BytesIO(orthanc_falso[0]))
    assert ds.StudyInstanceUID == ESTUDO and ds.SeriesInstanceUID != SERIE
    assert ds.SeriesInstanceUID == dados["serie_uid"]
    assert "DERIVED" in list(ds.ImageType) and ds.ReferencedSeriesSequence[0].SeriesInstanceUID == SERIE
    assert float(ds.PixelSpacing[0]) == pytest.approx(ESP_XY)
    assert ds.Rows == round(NZ * ESP_Z / ESP_XY) or abs(int(ds.Rows) - NZ * ESP_Z / ESP_XY) <= 2
    assert int(ds.Columns) == LINHAS  # sagital: largura = linhas (y)
    assert ds.pixel_array.min() <= -900  # valores do exame (HU), nao 8 bits
    assert "plano sagital" in ds.DerivationDescription
    rec = db.get(ReconstrucaoMPR, dados["id"])
    assert rec.criado_por_id == curador.id and rec.criado_em is not None
    assert db.query(AuditLog).filter(AuditLog.acao == "reconstrucao_mpr", AuditLog.entidade_id == tomografia.id).count() == 1

    # recuperar depois: lista e imagem de um corte (o Orthanc falso passa a
    # devolver os arquivos que recebeu)
    original = orthanc_client.obter_arquivo_instancia
    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia",
                        lambda oid: orthanc_falso[int(oid.split("-")[1]) - 1] if oid.startswith("derivada-") else original(oid))
    lista = client.get(f"/reconstrucao/{tomografia.id}/mpr", headers=cab).json()
    assert [m["id"] for m in lista] == [dados["id"]] and lista[0]["parametros"]["intervalo_mm"] == 2
    png = client.get(f"/reconstrucao/{tomografia.id}/mpr/{dados['id']}/imagem.png", headers=cab, params={"n": 3})
    assert png.status_code == 200 and png.headers["content-type"] == "image/png"
    assert np.array(Image.open(io.BytesIO(png.content))).shape == (int(ds.Rows), int(ds.Columns))
    assert client.get(f"/reconstrucao/{tomografia.id}/mpr/{dados['id']}/imagem.png", headers=cab, params={"n": 6}).status_code == 422

    # a segunda MPR ganha o proximo numero de serie
    assert _salvar(client, cab, tomografia, plano="axial", inicio_mm=5, fim_mm=5).json()["numero_serie"] == 9802


@pytest.mark.parametrize("perfil", [UserRole.estudante, UserRole.professor, UserRole.pesquisador])
def test_so_curadoria_salva_e_lista(client, criar_usuario, tomografia, orthanc_falso, perfil, limpa_mpr):  # noqa: F811
    cab = _cab(client, criar_usuario, perfil)
    assert _salvar(client, cab, tomografia).status_code == 403
    assert client.get(f"/reconstrucao/{tomografia.id}/mpr", headers=cab).status_code == 403


@pytest.mark.parametrize("extra", [
    {"inicio_mm": 0, "fim_mm": 999},                  # passa do fim da tomografia
    {"intervalo_mm": 0.2, "inicio_mm": 0, "fim_mm": 27.6, "plano": "sagital"},  # mais de 400 cortes? (139) - valido
])
def test_trecho_invalido(client, criar_usuario, tomografia, orthanc_falso, extra, limpa_mpr):  # noqa: F811
    r = _salvar(client, _cab(client, criar_usuario), tomografia, **extra)
    if extra.get("fim_mm") == 999:
        assert r.status_code == 422 and "fora da tomografia" in r.json()["detail"]
    else:
        assert r.status_code == 201, r.text


def test_parametros_fora_do_esquema(client, criar_usuario, tomografia, orthanc_falso, limpa_mpr):  # noqa: F811
    cab = _cab(client, criar_usuario)
    assert _salvar(client, cab, tomografia, plano="obliquo").status_code == 422
    assert _salvar(client, cab, tomografia, espessura_mm=50).status_code == 422
    assert _salvar(client, cab, tomografia, modo="soma").status_code == 422


def test_sincronizacao_nao_importa_cortes_da_mpr(client, criar_usuario, tomografia, orthanc_falso, db, monkeypatch, limpa_mpr):  # noqa: F811
    assert _salvar(client, _cab(client, criar_usuario), tomografia).status_code == 201
    from app.modules.reconstrucao.router import instancias_derivadas
    assert {f"derivada-{i + 1}" for i in range(len(orthanc_falso))} <= instancias_derivadas(db)
