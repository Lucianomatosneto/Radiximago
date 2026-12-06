"""
TESTES METROLÓGICOS — 3D / MPR / plano oblíquo. Fase M1, 06/12/2026.

Volumes SINTÉTICOS de dimensões conhecidas (tests/metrologia/gerador.py),
reconstruídos pela matemática pura do backend (reconstrucao/motor.py).

TOLERÂNCIAS (definidas ANTES de rodar, com motivo):
  - Dimensão ao longo de um eixo: ±1 voxel ORIGINAL daquele eixo (dx, dy ou
    dz). Motivo: a resolução física é limitada pelo espaçamento da AQUISIÇÃO,
    não pelo pixel quadrado da imagem reamostrada; a borda do objeto só é
    localizável dentro de um voxel. Para o eixo z isso é dz (ex.: 0,5 mm no
    anisotrópico), que é maior que o pixel de saída — a tolerância honra o
    limite real, não o aparente.
  - Diâmetro no plano oblíquo: ±1 pixel de saída (= o menor voxel), porque o
    corte passa pelo centro e a borda do disco é localizada dentro de um
    pixel.

O volume é montado a partir de BYTES DICOM relidos (ida e volta pela
serialização do pydicom), então estes testes também exercem o item 6.
"""

import io
import math

import numpy as np
import pydicom
import pytest

from app.modules.reconstrucao import motor
from tests.metrologia import gerador as g

LIMIAR = (g.FUNDO + g.OBJETO) / 2
VOXELS = {"isotropico": (0.3, 0.3, 0.3), "anisotropico": (0.3, 0.3, 0.5)}


def _medir_caixa(img: np.ndarray) -> tuple[int, int]:
    """(largura_px nas colunas, altura_px nas linhas) da região clara."""
    clara = img > LIMIAR
    return g.extensao_px(clara.any(axis=0)), g.extensao_px(clara.any(axis=1))


def _conferir(nome, voxel):
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=voxel)
    V = motor.montar_volume(vol.datasets())
    dx, dy, dz = voxel
    vd = vol.verdade
    x_c, y_c, z_c = vd["centro_mm"]

    # espaçamento lido/derivado bate com o gerado
    assert V.espacamento[0] == pytest.approx(dz, abs=1e-6)
    assert V.espacamento[1] == pytest.approx(dy, abs=1e-6)
    assert V.espacamento[2] == pytest.approx(dx, abs=1e-6)

    # axial [y, x]: largura->X, altura->Y
    img, pix = motor.corte_mpr(V, "axial", z_c, 0.0, "media")
    larg, alt = _medir_caixa(img)
    assert abs(larg * pix - vd["lx_mm"]) <= dx + 1e-6, f"{nome} axial X"
    assert abs(alt * pix - vd["ly_mm"]) <= dy + 1e-6, f"{nome} axial Y"

    # coronal [z, x] (invertido): largura->X, altura->Z
    img, pix = motor.corte_mpr(V, "coronal", y_c, 0.0, "media")
    larg, alt = _medir_caixa(img)
    assert abs(larg * pix - vd["lx_mm"]) <= dx + 1e-6, f"{nome} coronal X"
    assert abs(alt * pix - vd["lz_mm"]) <= dz + 1e-6, f"{nome} coronal Z"

    # sagital [z, y] (invertido): largura->Y, altura->Z
    img, pix = motor.corte_mpr(V, "sagital", x_c, 0.0, "media")
    larg, alt = _medir_caixa(img)
    assert abs(larg * pix - vd["ly_mm"]) <= dy + 1e-6, f"{nome} sagital Y"
    assert abs(alt * pix - vd["lz_mm"]) <= dz + 1e-6, f"{nome} sagital Z"


def test_mpr_axial_coronal_sagital_isotropico():
    _conferir("isotropico", VOXELS["isotropico"])


def test_mpr_axial_coronal_sagital_anisotropico():
    _conferir("anisotropico", VOXELS["anisotropico"])


def test_mpr_axial_in_plane_anisotropico():
    # dx != dy no plano: pega a leitura do PixelSpacing na ordem trocada
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=(0.2, 0.4, 0.5))
    V = motor.montar_volume(vol.datasets())
    vd = vol.verdade
    _x, _y, z_c = vd["centro_mm"]
    img, pix = motor.corte_mpr(V, "axial", z_c, 0.0, "media")
    larg, alt = _medir_caixa(img)
    assert abs(larg * pix - vd["lx_mm"]) <= 0.2 + 1e-6   # X usa dx = 0,2
    assert abs(alt * pix - vd["ly_mm"]) <= 0.4 + 1e-6    # Y usa dy = 0,4


def test_montar_volume_rejeita_espacamento_irregular():
    # um corte fora da grade regular tem de ser recusado (nao da para medir)
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=(0.3, 0.3, 0.5))
    datasets = vol.datasets()
    meio = len(datasets) // 2
    z = float(datasets[meio].ImagePositionPatient[2])
    datasets[meio].ImagePositionPatient = [0.0, 0.0, z + 0.3]  # desloca so este corte
    with pytest.raises(ValueError):
        motor.montar_volume(datasets)


def _diametro_obliquo(voxel, graus):
    esf = g.volume_esfera(diametro_mm=12.0, voxel=voxel)
    V = motor.montar_volume(esf.datasets())
    origem = [float(x) for x in esf.datasets()[0].ImagePositionPatient]
    cx, cy, cz = esf.verdade["centro_mm"]
    centro = [origem[0] + cx, origem[1] + cy, origem[2] + cz]
    a = math.radians(graus)
    normal = [0.0, math.sin(a), math.cos(a)]  # inclina o plano `graus` em torno de x
    plano = motor.plano_obliquo(V, origem, normal, [0.0, 1.0, 0.0], centro, 0.0, 0.0, 1.0, 0.0)
    img, _canto = motor.corte_obliquo(V, origem, plano, 0, 0.0, "media")
    larg, alt = _medir_caixa(img)
    return larg * plano.pixel_mm, alt * plano.pixel_mm, plano.pixel_mm


def test_mpr_obliquo_30_graus_preserva_o_diametro_isotropico():
    dx_mm, dy_mm, pix = _diametro_obliquo(VOXELS["isotropico"], 30.0)
    assert abs(dx_mm - 12.0) <= pix + 1e-6
    assert abs(dy_mm - 12.0) <= pix + 1e-6


def test_mpr_obliquo_30_graus_preserva_o_diametro_anisotropico():
    dx_mm, dy_mm, pix = _diametro_obliquo(VOXELS["anisotropico"], 30.0)
    assert abs(dx_mm - 12.0) <= pix + 1e-6
    assert abs(dy_mm - 12.0) <= pix + 1e-6


# ------------------------------------------------------------------ item 6: ida e volta
def test_ida_e_volta_preserva_as_tags_de_geometria():
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=(0.3, 0.3, 0.5))
    # grava -> relê: as tags de geometria têm de voltar idênticas
    relidos = [pydicom.dcmread(io.BytesIO(b)) for b in vol.cortes]
    primeiro = relidos[0]
    assert [float(x) for x in primeiro.PixelSpacing] == [0.3, 0.3]
    assert float(primeiro.SliceThickness) == 0.5
    assert float(primeiro.SpacingBetweenSlices) == 0.5
    assert [float(x) for x in primeiro.ImageOrientationPatient] == [1, 0, 0, 0, 1, 0]
    # a distância entre cortes (derivada do ImagePositionPatient) é regular = dz
    zs = sorted(float(ds.ImagePositionPatient[2]) for ds in relidos)
    passos = np.diff(zs)
    assert np.allclose(passos, 0.5, atol=1e-6)


def test_ida_e_volta_preserva_as_dimensoes_do_volume():
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=(0.3, 0.3, 0.5))
    v1 = motor.montar_volume(vol.datasets())
    # segunda ida e volta: reserializar cada corte e montar de novo
    segunda = []
    for ds in vol.datasets():
        buf = io.BytesIO()
        ds.save_as(buf, enforce_file_format=True)
        segunda.append(pydicom.dcmread(io.BytesIO(buf.getvalue())))
    v2 = motor.montar_volume(segunda)
    assert v1.dados.shape == v2.dados.shape
    assert np.allclose(v1.espacamento, v2.espacamento, atol=1e-6)
    assert np.allclose(v1.tamanho_mm, v2.tamanho_mm, atol=1e-6)
    assert np.array_equal(v1.dados, v2.dados)
