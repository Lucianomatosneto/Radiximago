"""
TESTES METROLÓGICOS — anonimização não altera a geometria. Fase M1, 06/12/2026.

A anonimização de verdade roda no Orthanc (serviço de rede) + duas etapas em
pydicom (recorte da moldura e tarja do OCR). O round-trip completo pelo Orthanc
fica PENDENTE (precisa do serviço; ver RESULTADO). Aqui cobrimos, em teste puro:

  1. As REGRAS que o Radix manda ao Orthanc (função pura
     `regras_de_anonimizacao`) não mexem em nenhuma tag de geometria — nem em
     Keep, nem em Replace, nem em Remove.
  2. A etapa pydicom que PODE regravar o arquivo (recorte da moldura) preserva
     TODAS as tags de geometria; só Rows/Columns mudam.

TOLERÂNCIA: igualdade exata das tags de geometria antes e depois (não há
cálculo, é preservação).
"""

import io

import numpy as np
import pydicom

from app.modules import geometria_imagem as geo
from app.modules.orthanc_client import regras_de_anonimizacao
from tests.metrologia import gerador as g

TAGS_GEOMETRIA = [
    "PixelSpacing", "ImagerPixelSpacing", "SliceThickness", "SpacingBetweenSlices",
    "ImageOrientationPatient", "ImagePositionPatient", "PixelAspectRatio",
    "NominalScannedPixelSpacing",
]


def test_regras_de_anonimizacao_nao_tocam_geometria():
    tags = {
        "PatientName": "ZZZ", "PatientID": "123", "StudyInstanceUID": "1.2.3",
        "PixelSpacing": "0.1\\0.2", "ImagerPixelSpacing": "0.1\\0.2",
        "SliceThickness": "0.5", "SpacingBetweenSlices": "0.5",
        "ImageOrientationPatient": "1\\0\\0\\0\\1\\0", "ImagePositionPatient": "0\\0\\0",
        "PixelAspectRatio": "1\\1", "NominalScannedPixelSpacing": "0.1\\0.2",
        "StudyDate": "20261206", "PatientAge": "045Y",
    }
    regras = regras_de_anonimizacao(tags, chave_uid="chave-de-teste")
    keep = set(regras.get("Keep", []))
    replace = set(regras.get("Replace", {}))
    remove = set(regras.get("Remove", []))
    for tag in TAGS_GEOMETRIA:
        assert tag not in keep, f"{tag} não deveria estar em Keep"
        assert tag not in replace, f"{tag} não deveria estar em Replace"
        assert tag not in remove, f"{tag} não deveria estar em Remove"


def test_recorte_da_moldura_preserva_todas_as_tags_de_geometria():
    # radiografia com moldura branca + tags de geometria preenchidas
    arquivo, _ = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0), margem_px=40)
    ds0 = pydicom.dcmread(io.BytesIO(arquivo))
    ds0.ImagerPixelSpacing = [0.1, 0.2]
    ds0.PixelAspectRatio = [1, 1]
    px = ds0.pixel_array.copy()
    px[:12, :] = px[-12:, :] = px[:, :12] = px[:, -12:] = 4095  # moldura clara
    ds0.PixelData = np.ascontiguousarray(px).tobytes()
    buf = io.BytesIO()
    ds0.save_as(buf, enforce_file_format=True)
    antes = pydicom.dcmread(io.BytesIO(buf.getvalue()))

    recortado, res = geo.recortar_moldura(buf.getvalue())
    assert res.situacao == geo.RECORTADA
    depois = pydicom.dcmread(io.BytesIO(recortado))

    for tag in TAGS_GEOMETRIA:
        if tag in antes:
            assert tag in depois, f"{tag} sumiu no recorte"
            assert list(depois[tag].value) == list(antes[tag].value) or \
                depois[tag].value == antes[tag].value, f"{tag} mudou no recorte"
    # só o tamanho da matriz muda
    assert (int(depois.Rows), int(depois.Columns)) != (int(antes.Rows), int(antes.Columns))
