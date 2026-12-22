"""
Validação do EXAME SINTÉTICO (teste de aceite nº 1 do WORKSTATION-2).

Confere, com valores conhecidos de antemão:
  - a esfera e o cilindro têm o volume teórico (erro ≤ 2%);
  - o volume medido pelo MESMO caminho do app (montar_volume a partir dos cortes
    pintados) bate com o teórico (erro ≤ 2%);
  - o diâmetro da esfera no volume bate com o esperado (erro ≤ 1 voxel);
  - a exportação DICOM guarda o HU e o tamanho do pixel certos;
  - a variante "escala errada" NÃO traz PixelSpacing (o app deve marcar as
    medidas como "não calibrado").
Nenhuma imagem de paciente.
"""

import io

import numpy as np
from pydicom import dcmread

from app.modules.segmentacao3d import montar_volume
from tests.exame_sintetico import (
    CILINDRO,
    ESFERA,
    ESP,
    INTERCEPT,
    cortes_dicom,
    fatias_esfera,
    grade,
    volume_hu,
)

VOXEL_MM3 = ESP ** 3


def _dentro_de_2pc(medido: float, teorico: float) -> bool:
    return abs(medido - teorico) / teorico <= 0.02


def test_esfera_e_cilindro_tem_volume_teorico_no_volume_hu():
    vol = volume_hu()
    vol_esfera = float((vol == ESFERA.hu).sum()) * VOXEL_MM3
    vol_cilindro = float((vol == CILINDRO.hu).sum()) * VOXEL_MM3
    assert _dentro_de_2pc(vol_esfera, ESFERA.volume_mm3), (vol_esfera, ESFERA.volume_mm3)
    assert _dentro_de_2pc(vol_cilindro, CILINDRO.volume_mm3), (vol_cilindro, CILINDRO.volume_mm3)


def test_volume_medido_pelo_caminho_do_app_bate_com_o_teorico():
    # a esfera "pintada" corte a corte, medida como o app mede (montar_volume)
    vol = montar_volume(fatias_esfera(), grade(), interpolar=False)
    medido = float(vol.sum()) * VOXEL_MM3
    assert _dentro_de_2pc(medido, ESFERA.volume_mm3), (medido, ESFERA.volume_mm3)


def test_diametro_da_esfera_bate_em_ate_1_voxel():
    vol = volume_hu()
    cheia = vol == ESFERA.hu
    # extensão em cada eixo (em voxels) -> mm; deve ser ~ 2*raio
    for eixo in range(3):
        projecao = cheia.any(axis=tuple(i for i in range(3) if i != eixo))
        indices = np.nonzero(projecao)[0]
        extensao_mm = (indices.max() - indices.min() + 1) * ESP
        assert abs(extensao_mm - 2 * ESFERA.raio) <= ESP + 1e-9, (eixo, extensao_mm)


def test_export_dicom_guarda_hu_e_tamanho_de_pixel():
    cortes = cortes_dicom(com_escala=True)
    assert len(cortes) > 0
    # o corte no centro da esfera (cz em mm -> índice)
    z_centro = int(round(ESFERA.cz / ESP))
    ds = cortes[z_centro]
    assert [float(v) for v in ds.PixelSpacing] == [ESP, ESP]
    # recupera o HU: valor_guardado * slope + intercept
    guardado = ds.pixel_array.astype(np.float32)
    hu = guardado * float(ds.RescaleSlope) + float(ds.RescaleIntercept)
    y, x = int(round(ESFERA.cy / ESP)), int(round(ESFERA.cx / ESP))
    assert abs(hu[y, x] - ESFERA.hu) < 1  # centro da esfera
    assert abs(hu[0, 0] - INTERCEPT) < 1  # canto = ar (-1000)


def test_dicom_round_trip_mantem_os_valores():
    ds = cortes_dicom(com_escala=True)[int(round(ESFERA.cz / ESP))]
    buffer = io.BytesIO()
    ds.save_as(buffer, write_like_original=False)
    buffer.seek(0)
    lido = dcmread(buffer)
    assert (int(lido.Rows), int(lido.Columns)) == (int(ds.Rows), int(ds.Columns))
    hu = lido.pixel_array.astype(np.float32) * float(lido.RescaleSlope) + float(lido.RescaleIntercept)
    y, x = int(round(ESFERA.cy / ESP)), int(round(ESFERA.cx / ESP))
    assert abs(hu[y, x] - ESFERA.hu) < 1


def test_variante_escala_errada_nao_tem_pixel_spacing():
    com = cortes_dicom(com_escala=True)[0]
    sem = cortes_dicom(com_escala=False)[0]
    assert "PixelSpacing" in com
    assert "PixelSpacing" not in sem  # o app deve marcar como "não calibrado"
