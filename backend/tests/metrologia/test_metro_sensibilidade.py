"""
SENSIBILIDADE DA TOLERÂNCIA — a tolerância distingue o certo do errado. Fase M1.

ATENÇÃO: isto NÃO é teste de mutação. As MUTAÇÕES REAIS (alterar o código do
sistema, rodar os testes, ver se pegam, restaurar com git) estão na tabela do
relatório auditoria/RESULTADO_metrologia_fase_M1_2026-12-06.md, seção
"Mutações reais". Aqui cada teste faz, sobre o MESMO objeto sintético, DUAS
contas — a CORRETA (dentro da tolerância) e uma ERRADA típica de geometria
(fora dela) — só para provar que a FAIXA de tolerância escolhida tem poder de
separar as duas (não é frouxa a ponto de aceitar o erro). Nenhuma delas toca
no código do sistema.

Casos (erros típicos de geometria):
  S1  giro 90° sem trocar o PixelSpacing (pixel anisotrópico)
  S2  assumir 1 mm por pixel (ignorar o PixelSpacing)
  S3  ler o PixelSpacing na ordem trocada [coluna, linha]
  S4  recorte reescalando o PixelSpacing pela razão do corte
  S5  ângulo calculado em pixels, sem converter pelo spacing (anisotrópico)
  S6  usar dy no lugar do dz (espaçamento entre fatias)
  S7  confiar no SpacingBetweenSlices da tag em vez de derivar do IPP
  S8  MPR sem reamostrar para pixel quadrado (medir z em pixels de x)
  S9  plano oblíquo com pixel = max(spacing) em vez de min(spacing)
  S10 anonimização removendo o PixelSpacing
"""

import io
import math

import numpy as np
import pydicom

from app.modules import geometria_imagem as geo
from app.modules.orthanc_client import regras_de_anonimizacao
from app.modules.reconstrucao import motor
from tests.metrologia import gerador as g

LIMIAR = (g.FUNDO + g.OBJETO) / 2


def _caixa(img):
    clara = img > LIMIAR
    return g.extensao_px(clara.any(axis=0)), g.extensao_px(clara.any(axis=1))


# ------------------------------------------------------------------ 2D
def test_s1_giro_sem_trocar_o_spacing_erra():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0))
    ds = pydicom.dcmread(io.BytesIO(geo.girar_dicom(arquivo, 90)))
    _larg, alt_px = _caixa(ds.pixel_array)  # a largura original virou altura
    sp_lin_ok = float(ds.PixelSpacing[0])   # trocado = 0.2
    correto = alt_px * sp_lin_ok
    mutante = alt_px * 0.1                   # spacing NÃO trocado (original da linha)
    tol = 1 * max(float(x) for x in ds.PixelSpacing)
    assert abs(correto - v["larg_mm"]) <= tol
    assert abs(mutante - v["larg_mm"]) > tol


def test_s2_um_mm_por_pixel_erra():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.1), ret_mm=(5.0, 8.0))
    ds = pydicom.dcmread(io.BytesIO(arquivo))
    larg_px, _alt = _caixa(ds.pixel_array)
    correto = larg_px * float(ds.PixelSpacing[1])
    mutante = larg_px * 1.0  # 1 mm por pixel
    assert abs(correto - v["larg_mm"]) <= 0.1
    assert abs(mutante - v["larg_mm"]) > 0.1


def test_s3_pixel_spacing_na_ordem_trocada_erra():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(8.0, 6.0))
    ds = pydicom.dcmread(io.BytesIO(arquivo))
    larg_px, _alt = _caixa(ds.pixel_array)
    sp_lin, sp_col = (float(x) for x in ds.PixelSpacing)
    correto = larg_px * sp_col     # largura usa o espaçamento das colunas
    mutante = larg_px * sp_lin     # ordem trocada
    assert abs(correto - v["larg_mm"]) <= 1 * sp_col
    assert abs(mutante - v["larg_mm"]) > 1 * sp_col


def test_s4_recorte_reescalando_o_spacing_erra():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0), margem_px=40)
    ds0 = pydicom.dcmread(io.BytesIO(arquivo))
    cols_antes = int(ds0.Columns)
    px = ds0.pixel_array.copy()
    px[:12, :] = px[-12:, :] = px[:, :12] = px[:, -12:] = 4095
    ds0.PixelData = np.ascontiguousarray(px).tobytes()
    buf = io.BytesIO(); ds0.save_as(buf, enforce_file_format=True)
    recortado, _ = geo.recortar_moldura(buf.getvalue())
    ds1 = pydicom.dcmread(io.BytesIO(recortado))
    larg_px, _alt = _caixa(ds1.pixel_array)
    sp_col_ok = float(ds1.PixelSpacing[1])
    sp_col_bug = sp_col_ok * (int(ds1.Columns) / cols_antes)  # reescalado pela razão do corte
    assert abs(larg_px * sp_col_ok - v["larg_mm"]) <= 1 * sp_col_ok
    assert abs(larg_px * sp_col_bug - v["larg_mm"]) > 1 * sp_col_ok


def test_s5_angulo_em_pixels_sem_spacing_erra():
    _arq, v = g.objeto_angulo(graus=30.0, spacing=(0.1, 0.2))
    (x0, y0), (x1, y1) = v["vertice_px"], v["ponta_px"]
    correto = math.degrees(math.atan2((y0 - y1) * v["sp_lin"], (x1 - x0) * v["sp_col"]))
    mutante = math.degrees(math.atan2((y0 - y1), (x1 - x0)))  # pixels puros
    assert abs(correto - 30.0) <= 1.0
    assert abs(mutante - 30.0) > 1.0


# ------------------------------------------------------------------ 3D
def _volume_aniso():
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=(0.3, 0.3, 0.5))
    return motor.montar_volume(vol.datasets()), vol.verdade


def test_s6_usar_dy_no_lugar_de_dz_erra():
    V, vd = _volume_aniso()
    dz, dy, _dx = V.espacamento
    nz_box = vd["nz_box"]
    correto = nz_box * dz
    mutante = nz_box * dy
    assert abs(correto - vd["lz_mm"]) <= dz + 1e-6
    assert abs(mutante - vd["lz_mm"]) > dz + 1e-6


def test_s7_confiar_no_spacing_between_slices_errado_erra():
    # a série diz SpacingBetweenSlices=0.3, mas os cortes estão de fato a 0.5 mm
    # (ImagePositionPatient). Quem deriva do IPP acerta; quem confia na tag erra.
    vol = g.volume_paralelepipedo(dims_mm=(10.0, 20.0, 30.0), voxel=(0.3, 0.3, 0.5))
    datasets = vol.datasets()
    for ds in datasets:
        ds.SpacingBetweenSlices = 0.3  # tag mentirosa
    V = motor.montar_volume(datasets)
    dz_derivado = V.espacamento[0]           # do IPP: 0.5 (correto)
    dz_tag = 0.3                              # da tag (mutante)
    nz_box = vol.verdade["nz_box"]
    assert abs(nz_box * dz_derivado - vol.verdade["lz_mm"]) <= dz_derivado + 1e-6
    assert abs(nz_box * dz_tag - vol.verdade["lz_mm"]) > dz_derivado + 1e-6


def test_s8_mpr_sem_reamostrar_para_pixel_quadrado_erra():
    V, vd = _volume_aniso()
    x_c, y_c, _z = vd["centro_mm"]
    img, pix = motor.corte_mpr(V, "coronal", y_c, 0.0, "media")  # já reamostrado p/ quadrado
    _larg, alt_px = _caixa(img)
    dz, _dy, dx = V.espacamento
    correto = alt_px * pix          # pixel quadrado = min(spacing); z já corrigido
    # mutante: medir o corte CRU [z, x] em linhas e multiplicar por dx (como se
    # o pixel fosse quadrado sem reamostrar) -> o eixo z encolhe
    cru = np.take(V.dados, int(round(y_c / V.espacamento[1])), axis=1)
    _lc, alt_cru = _caixa(cru)
    mutante = alt_cru * dx
    assert abs(correto - vd["lz_mm"]) <= dz + 1e-6
    assert abs(mutante - vd["lz_mm"]) > dz + 1e-6


def test_s9_obliquo_com_pixel_errado_erra():
    esf = g.volume_esfera(diametro_mm=12.0, voxel=(0.3, 0.3, 0.5))
    V = motor.montar_volume(esf.datasets())
    origem = [float(x) for x in esf.datasets()[0].ImagePositionPatient]
    cx, cy, cz = esf.verdade["centro_mm"]
    centro = [origem[0] + cx, origem[1] + cy, origem[2] + cz]
    a = math.radians(30)
    plano = motor.plano_obliquo(V, origem, [0.0, math.sin(a), math.cos(a)],
                                [0.0, 1.0, 0.0], centro, 0.0, 0.0, 1.0, 0.0)
    img, _ = motor.corte_obliquo(V, origem, plano, 0, 0.0, "media")
    larg_px, _alt = _caixa(img)
    correto = larg_px * plano.pixel_mm            # min(spacing) = 0.3
    mutante = larg_px * max(V.espacamento)         # 0.5
    assert abs(correto - 12.0) <= plano.pixel_mm + 1e-6
    assert abs(mutante - 12.0) > plano.pixel_mm + 1e-6


# ------------------------------------------------------------------ anonimização
def test_s10_anonimizacao_removendo_pixel_spacing_erra():
    def geometria_preservada(regras) -> bool:
        alvo = set(regras.get("Remove", [])) | set(regras.get("Replace", {})) | set(regras.get("Keep", []))
        return "PixelSpacing" not in alvo

    regras = regras_de_anonimizacao({"PixelSpacing": "0.1\\0.2", "StudyInstanceUID": "1.2.3"}, "k")
    mutante = {**regras, "Remove": list(regras.get("Remove", [])) + ["PixelSpacing"]}
    assert geometria_preservada(regras) is True
    assert geometria_preservada(mutante) is False
