"""
TESTES METROLÓGICOS — 2D (leitura, recorte, giro, ângulo). Fase M1, 06/12/2026.

Objetos SINTÉTICOS de dimensões conhecidas (tests/metrologia/gerador.py).

O QUE CADA TESTE EXERCITA (importante para a leitura da MATRIZ):
  - RECORTE e GIRO acionam CÓDIGO REAL do Radix (geometria_imagem.recortar_moldura
    e girar_dicom) e conferem o que o sistema grava (ex.: o PixelSpacing é
    trocado no giro 90/270). São a evidência de OPER-05/06/07.
  - Os testes de LEITURA (medida da escala) e do ÂNGULO fazem a conta de mm/grau
    NO PRÓPRIO TESTE — validam o GERADOR e o PRINCÍPIO metrológico, mas NÃO
    acionam o código de medida do Radix (a medida 2D/angular é feita no
    frontend: OHIF/cornerstone). Por isso, na MATRIZ, LEITURA-01/02/03 e OPER-12
    estão como PENDENTE (ver o relatório): a medida pelo código real do sistema
    é coberta, de forma qualitativa, pelos testes Vitest existentes
    (estacao-cena, ohif-tamanho-real), e fica como PENDENTE um Vitest dedicado
    com objeto sintético anisotrópico (e ângulo de 30°).

TOLERÂNCIAS (definidas ANTES de rodar, com motivo):
  - Dimensão linear: ±1 pixel. Motivo: a borda de um objeto só pode ser
    localizada dentro de um pixel (discretização); um objeto de N pixels pode
    ser medido como N ou N±1 conforme o limiar/arredondamento, logo a medida
    em mm tem incerteza de ~1 × tamanho do pixel.
  - Ângulo: ±1,0°. Motivo: com um segmento de ~120 px por lado, a incerteza de
    1 px num extremo gira o vetor em atan(1/120) ≈ 0,5°; ±1° cobre os dois
    extremos com folga.

Convenção DICOM: PixelSpacing/ImagerPixelSpacing = [entre linhas (y), entre
colunas (x)].
"""

import io
import math

import numpy as np
import pydicom

from app.modules import geometria_imagem as geo
from tests.metrologia import gerador as g

TOL_PX = 1  # ±1 pixel


def _pixels(arquivo: bytes) -> np.ndarray:
    return pydicom.dcmread(io.BytesIO(arquivo)).pixel_array


# ------------------------------------------------------------------ item 1: leitura
def test_leitura_isotropico_recupera_as_dimensoes():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.1), ret_mm=(5.0, 8.0))
    ds = pydicom.dcmread(io.BytesIO(arquivo))
    larg_px, alt_px = g.medir_caixa_2d(ds.pixel_array)
    sp_lin, sp_col = (float(x) for x in ds.PixelSpacing)
    assert abs(larg_px - v["larg_px"]) <= TOL_PX
    assert abs(alt_px - v["alt_px"]) <= TOL_PX
    # medida em mm = nº de pixels × tamanho do pixel no eixo certo
    assert abs(larg_px * sp_col - v["larg_mm"]) <= TOL_PX * sp_col
    assert abs(alt_px * sp_lin - v["alt_mm"]) <= TOL_PX * sp_lin


def test_leitura_anisotropico_usa_o_eixo_certo():
    # pixel 0,1 (linha) x 0,2 (coluna): largura usa 0,2 e altura usa 0,1
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(8.0, 6.0))
    ds = pydicom.dcmread(io.BytesIO(arquivo))
    larg_px, alt_px = g.medir_caixa_2d(ds.pixel_array)
    sp_lin, sp_col = (float(x) for x in ds.PixelSpacing)
    assert abs(larg_px * sp_col - v["larg_mm"]) <= TOL_PX * sp_col
    assert abs(alt_px * sp_lin - v["alt_mm"]) <= TOL_PX * sp_lin
    # a conta ingênua (trocar os eixos) erraria: prova que o eixo importa
    assert abs(larg_px * sp_lin - v["larg_mm"]) > TOL_PX * sp_col


def test_leitura_so_com_imager_pixel_spacing():
    # muitos sensores trazem só ImagerPixelSpacing; a medida sai do detector
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0), usar_imager=True)
    ds = pydicom.dcmread(io.BytesIO(arquivo))
    assert "PixelSpacing" not in ds and "ImagerPixelSpacing" in ds
    larg_px, alt_px = g.medir_caixa_2d(ds.pixel_array)
    sp_lin, sp_col = (float(x) for x in ds.ImagerPixelSpacing)
    assert abs(larg_px * sp_col - v["larg_mm"]) <= TOL_PX * sp_col
    assert abs(alt_px * sp_lin - v["alt_mm"]) <= TOL_PX * sp_lin


# ------------------------------------------------------------------ item 2: recorte
def test_recorte_preserva_pixel_spacing_e_medidas():
    # retângulo dentro de uma moldura branca; o recorte tira a moldura
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0), margem_px=40)
    ds0 = pydicom.dcmread(io.BytesIO(arquivo))
    # moldura branca em volta (clara e uniforme), sem tocar o retângulo
    px = ds0.pixel_array.copy()
    px[:12, :] = px[-12:, :] = px[:, :12] = px[:, -12:] = 4095
    ds0.PixelData = np.ascontiguousarray(px).tobytes()
    saida = io.BytesIO()
    ds0.save_as(saida, enforce_file_format=True)

    recortado, res = geo.recortar_moldura(saida.getvalue())
    assert res.situacao == geo.RECORTADA
    ds1 = pydicom.dcmread(io.BytesIO(recortado))
    # o tamanho físico do pixel NÃO muda ao recortar
    assert [float(x) for x in ds1.PixelSpacing] == [v["sp_lin"], v["sp_col"]]
    # e o retângulo continua com as mesmas dimensões em mm
    larg_px, alt_px = g.medir_caixa_2d(ds1.pixel_array)
    sp_lin, sp_col = (float(x) for x in ds1.PixelSpacing)
    assert abs(larg_px * sp_col - v["larg_mm"]) <= TOL_PX * sp_col
    assert abs(alt_px * sp_lin - v["alt_mm"]) <= TOL_PX * sp_lin


# ------------------------------------------------------------------ item 3: giro 90/270 com pixel anisotrópico
def test_giro_90_troca_o_spacing_e_mantem_as_medidas():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0))
    larg0 = v["larg_mm"]
    alt0 = v["alt_mm"]
    girado = geo.girar_dicom(arquivo, 90)
    ds = pydicom.dcmread(io.BytesIO(girado))
    # o PixelSpacing (linha, coluna) tem de ser TROCADO junto com a matriz
    assert [float(x) for x in ds.PixelSpacing] == [v["sp_col"], v["sp_lin"]]
    # a medida física do objeto é invariante ao giro: o que era largura vira
    # altura, mas em mm continua a mesma
    larg_px, alt_px = g.medir_caixa_2d(ds.pixel_array)
    sp_lin, sp_col = (float(x) for x in ds.PixelSpacing)
    # depois de girar 90° horário, a largura original aparece como altura
    assert abs(alt_px * sp_lin - larg0) <= TOL_PX * max(sp_lin, sp_col)
    assert abs(larg_px * sp_col - alt0) <= TOL_PX * max(sp_lin, sp_col)


def test_giro_270_tambem_troca_o_spacing():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0))
    ds = pydicom.dcmread(io.BytesIO(geo.girar_dicom(arquivo, 270)))
    assert [float(x) for x in ds.PixelSpacing] == [v["sp_col"], v["sp_lin"]]


def test_giro_180_nao_troca_o_spacing():
    arquivo, v = g.radiografia_retangulo(spacing=(0.1, 0.2), ret_mm=(5.0, 8.0))
    ds = pydicom.dcmread(io.BytesIO(geo.girar_dicom(arquivo, 180)))
    assert [float(x) for x in ds.PixelSpacing] == [v["sp_lin"], v["sp_col"]]
    # 180° preserva as dimensões em pixels
    larg_px, alt_px = g.medir_caixa_2d(ds.pixel_array)
    assert abs(larg_px - v["larg_px"]) <= TOL_PX and abs(alt_px - v["alt_px"]) <= TOL_PX


# ------------------------------------------------------------------ ângulo (30°)
def test_angulo_com_spacing_recupera_30_graus():
    arquivo, v = g.objeto_angulo(graus=30.0, spacing=(0.1, 0.2))
    (x0, y0), (x1, y1) = v["vertice_px"], v["ponta_px"]
    # ângulo medido em mm (convertendo os deslocamentos de pixel pelo spacing)
    dx_mm = (x1 - x0) * v["sp_col"]
    dy_mm = (y0 - y1) * v["sp_lin"]  # y cresce para baixo
    graus = math.degrees(math.atan2(dy_mm, dx_mm))
    assert abs(graus - 30.0) <= 1.0
