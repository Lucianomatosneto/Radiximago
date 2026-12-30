"""
PRANCHA DE CORTES (05/12/2026, Onda 3 do plano da Estacao, item 8).

Uma serie da pasta pessoal (cortes transversais da panoramica, reformatacao
pelo eixo, aquisicao em rotacao) vira uma folha A4 pronta para imprimir ou
guardar em PDF:
- os cortes em grade (6, 12 ou 20 por folha), NUMERADOS na ordem da serie;
- a legenda de cada corte (o comentario gravado na geracao, ex.:
  "Corte 3: 4.5 mm (plano axial)");
- uma REGUA de 10 mm em cada corte, calculada do tamanho do pixel (DICOM
  PixelSpacing) e da reducao para caber na grade;
- cabecalho com o titulo, rodape com a data, a pagina e o aviso
  "uso educacional, nao validado para planejamento clinico".

A imagem e desenhada a partir do proprio DICOM (pydicom), com a janela
gravada na geracao (WindowCenter/Width) - nao depende da miniatura do Orthanc.
Funcoes puras (testadas em backend/tests/test_prancha_cortes.py).
"""
from __future__ import annotations

import io
from dataclasses import dataclass
from datetime import datetime

import numpy as np
import pydicom
from PIL import Image, ImageDraw

from app.core.dia_no_brasil import agora_no_brasil
from app.modules.prancha import COR_BORDA, COR_MOLDURA, COR_SUAVE, COR_TEXTO, DPI, MARGEM, _fonte, em_pdf

LARGURA_A4, ALTURA_A4 = 1240, 1754  # px a 150 dpi
GRADES = {6: (2, 3), 12: (3, 4), 20: (4, 5)}  # por folha: (colunas, linhas)
MAX_CORTES_PRANCHA = 400
REGUA_MM = 10.0
AVISO_EDUCACIONAL = "Uso educacional, não validado para planejamento clínico."


@dataclass
class CortePrancha:
    imagem: Image.Image  # tons de cinza ou RGB, ja com a janela aplicada
    legenda: str
    pixel_mm: float | None  # tamanho do pixel na imagem ORIGINAL
    calibrado: bool | None = None  # False: a regua sai marcada "não calibrado" (N1-04)


def _numero(valor, padrao: float | None) -> float | None:
    try:
        if isinstance(valor, (list, tuple, pydicom.multival.MultiValue)):
            valor = valor[0]
        v = float(valor)
        return v if np.isfinite(v) and v > 0 else padrao
    except (TypeError, ValueError, IndexError):
        return padrao


def corte_do_dicom(conteudo: bytes) -> CortePrancha:
    """le o DICOM gerado pelo Radix e devolve a imagem pronta para a folha"""
    ds = pydicom.dcmread(io.BytesIO(conteudo))
    arr = ds.pixel_array
    legenda = str(getattr(ds, "ImageComments", "") or "")[:120]
    pixel = _numero(getattr(ds, "PixelSpacing", None), None)
    if arr.ndim == 3 and arr.shape[-1] == 3:  # colorida (ex.: panoramica com o canal desenhado)
        return CortePrancha(Image.fromarray(arr.astype(np.uint8), "RGB"), legenda, pixel)
    dados = arr.astype(np.float64)
    inclinacao = _numero(getattr(ds, "RescaleSlope", None), 1.0) or 1.0
    dados = dados * inclinacao + float(getattr(ds, "RescaleIntercept", 0) or 0)
    centro = _numero(getattr(ds, "WindowCenter", None), None)
    largura = _numero(getattr(ds, "WindowWidth", None), None)
    if centro is None or largura is None:
        baixo, alto = np.percentile(dados, [1, 99.5])
    else:
        baixo, alto = centro - largura / 2, centro + largura / 2
    if alto <= baixo:
        alto = baixo + 1
    cinza = np.clip((dados - baixo) / (alto - baixo) * 255, 0, 255).astype(np.uint8)
    if str(getattr(ds, "PhotometricInterpretation", "")) == "MONOCHROME1":
        cinza = 255 - cinza
    return CortePrancha(Image.fromarray(cinza, "L"), legenda, pixel)


def texto_da_regua(calibrado: bool | None) -> str:
    return "10 mm (não calibrado)" if calibrado is False else "10 mm"


def _regua(desenho: ImageDraw.ImageDraw, x: int, y: int, px_por_mm: float, calibrado: bool | None = None) -> None:
    """regua de 10 mm com marcas a cada milimetro, no canto da imagem"""
    comprimento = int(round(REGUA_MM * px_por_mm))
    if comprimento < 12:
        return
    desenho.rectangle([x - 4, y - 22, x + comprimento + 4, y + 6], fill=(0, 0, 0))
    desenho.line([x, y, x + comprimento, y], fill=(250, 204, 21), width=2)
    for mm in range(int(REGUA_MM) + 1):
        xm = x + int(round(mm * px_por_mm))
        altura = 8 if mm in (0, 5, 10) else 4
        desenho.line([xm, y, xm, y - altura], fill=(250, 204, 21), width=1)
    desenho.text((x + comprimento + 6, y - 16), texto_da_regua(calibrado), fill=(250, 204, 21), font=_fonte(14, True))


# LAYOUTS DO FILME (13/12/2026, Grupo E): grades colunas x linhas que o
# montador de impressão oferece (o usuário escolhe o formato e arrasta as
# imagens). Pequenos o bastante para caber legíveis numa folha A4.
LAYOUTS_FILME: set[tuple[int, int]] = {(1, 1), (1, 2), (2, 1), (2, 2), (2, 3), (3, 3), (3, 4), (4, 5)}


def montar_grade(cortes: list[CortePrancha], titulo: str, colunas: int, linhas: int,
                 data: datetime | None = None) -> list[Image.Image]:
    """Motor comum: monta os cortes numa grade colunas x linhas (A4), paginando.
    A prancha de cortes e o filme (Grupo E) usam este mesmo motor."""
    if colunas < 1 or linhas < 1:
        raise ValueError("Layout inválido: colunas e linhas devem ser ≥ 1.")
    if not cortes:
        raise ValueError("Nenhum corte para a prancha.")
    if len(cortes) > MAX_CORTES_PRANCHA:
        raise ValueError(f"Cortes demais para a prancha (máximo {MAX_CORTES_PRANCHA}).")
    por_folha = colunas * linhas
    data_texto = (data or agora_no_brasil()).strftime("%d/%m/%Y")
    topo, rodape, vao = 130, 90, 14
    largura_celula = (LARGURA_A4 - 2 * MARGEM - (colunas - 1) * vao) // colunas
    altura_celula = (ALTURA_A4 - topo - rodape - (linhas - 1) * vao) // linhas
    altura_legenda = 26
    total_paginas = (len(cortes) + por_folha - 1) // por_folha
    paginas: list[Image.Image] = []
    for pagina in range(total_paginas):
        folha = Image.new("RGB", (LARGURA_A4, ALTURA_A4), "white")
        d = ImageDraw.Draw(folha)
        d.text((MARGEM, 48), titulo[:90], fill=COR_TEXTO, font=_fonte(30, True))
        d.line([MARGEM, 100, LARGURA_A4 - MARGEM, 100], fill=COR_MOLDURA, width=3)
        for k, corte in enumerate(cortes[pagina * por_folha:(pagina + 1) * por_folha]):
            numero = pagina * por_folha + k + 1
            col, lin = k % colunas, k // colunas
            x0 = MARGEM + col * (largura_celula + vao)
            y0 = topo + lin * (altura_celula + vao)
            caixa_alt = altura_celula - altura_legenda
            d.rectangle([x0, y0, x0 + largura_celula, y0 + caixa_alt], fill=(0, 0, 0), outline=COR_BORDA)
            img = corte.imagem.convert("RGB")
            escala = min(largura_celula / img.width, caixa_alt / img.height)
            nova = img.resize((max(1, int(img.width * escala)), max(1, int(img.height * escala))), Image.Resampling.LANCZOS)
            xi = x0 + (largura_celula - nova.width) // 2
            yi = y0 + (caixa_alt - nova.height) // 2
            folha.paste(nova, (xi, yi))
            d.rectangle([x0 + 4, y0 + 4, x0 + 44, y0 + 28], fill=COR_MOLDURA)
            d.text((x0 + 10, y0 + 6), str(numero), fill="white", font=_fonte(17, True))
            if corte.pixel_mm:
                _regua(d, xi + 10, yi + nova.height - 10, escala / corte.pixel_mm, corte.calibrado)
            d.text((x0, y0 + caixa_alt + 4), corte.legenda[:60], fill=COR_SUAVE, font=_fonte(14))
        d.line([MARGEM, ALTURA_A4 - 70, LARGURA_A4 - MARGEM, ALTURA_A4 - 70], fill=COR_BORDA, width=1)
        d.text((MARGEM, ALTURA_A4 - 58), f"Rádix Imago · {data_texto} · {AVISO_EDUCACIONAL}", fill=COR_SUAVE, font=_fonte(15))
        d.text((LARGURA_A4 - MARGEM - 130, ALTURA_A4 - 58), f"Folha {pagina + 1} de {total_paginas}", fill=COR_SUAVE, font=_fonte(15))
        paginas.append(folha)
    return paginas


def montar_prancha_cortes(cortes: list[CortePrancha], titulo: str, por_folha: int = 12,
                          data: datetime | None = None) -> list[Image.Image]:
    """Prancha de cortes "atlas" (6/12/20 por folha) — delega ao motor comum."""
    if por_folha not in GRADES:
        raise ValueError("Escolha 6, 12 ou 20 cortes por folha.")
    colunas, linhas = GRADES[por_folha]
    return montar_grade(cortes, titulo, colunas, linhas, data)


def montar_filme(cortes: list[CortePrancha], titulo: str, colunas: int, linhas: int,
                 data: datetime | None = None) -> list[Image.Image]:
    """FILME (Grupo E): as imagens escolhidas num layout colunas x linhas."""
    if (colunas, linhas) not in LAYOUTS_FILME:
        raise ValueError("Layout de filme não suportado.")
    return montar_grade(cortes, titulo, colunas, linhas, data)


def prancha_em_pdf(cortes: list[CortePrancha], titulo: str, por_folha: int = 12) -> bytes:
    return em_pdf(montar_prancha_cortes(cortes, titulo, por_folha))


def filme_em_pdf(cortes: list[CortePrancha], titulo: str, colunas: int, linhas: int) -> bytes:
    return em_pdf(montar_filme(cortes, titulo, colunas, linhas))


__all__ = [
    "CortePrancha", "DPI", "corte_do_dicom", "montar_grade", "montar_prancha_cortes",
    "montar_filme", "prancha_em_pdf", "filme_em_pdf", "MAX_CORTES_PRANCHA", "LAYOUTS_FILME",
]
