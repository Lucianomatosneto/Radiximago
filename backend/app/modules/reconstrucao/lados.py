"""
LETRAS DE LADO NA PANORAMICA RECONSTRUIDA (RDX-117, pedido do Luciano, 24/12/2026).

A panoramica e uma imagem 2D sem posicao no espaco: nenhum visualizador sabe
de que lado do paciente fica cada ponta. O lado vem do exame: as colunas do
axial crescem para a ESQUERDA do paciente (a leitura exige cortes axiais com
essa orientacao), entao a ponta da curva com a menor coluna e a direita (D).
Por isso vale tambem para a arcada tracada da esquerda para a direita.

As letras sao desenhadas na propria imagem derivada; a tomografia original
nao muda. Curva quase reta de frente para tras (as duas pontas na mesma
coluna) fica sem letra: nao ha lado a dizer.
"""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw, ImageFont

#: a diferenca entre as pontas precisa ser pelo menos esta parte do comprimento da curva
MINIMO_ENTRE_PONTAS = 0.1


def lados_da_curva(pontos) -> tuple[str, str] | None:
    """letras da ponta inicial (esquerda da imagem) e da final; None = nao da para dizer.
    `pontos`: (coluna, linha), em qualquer unidade"""
    p = np.asarray(pontos, dtype=np.float64).reshape(-1, 2)
    if len(p) < 2:
        return None
    comprimento = float(np.hypot(*np.diff(p, axis=0).T).sum())
    diferenca = float(p[-1, 0] - p[0, 0])
    if comprimento <= 0 or abs(diferenca) < MINIMO_ENTRE_PONTAS * comprimento:
        return None
    return ("D", "E") if diferenca > 0 else ("E", "D")


def com_letras(imagem: np.ndarray, lados: tuple[str, str] | None) -> np.ndarray:
    """copia da imagem com as letras nos cantos de cima, claras com borda escura"""
    if lados is None or min(imagem.shape) < 24:
        return imagem
    altura, largura = imagem.shape
    fonte = ImageFont.load_default(size=max(12, round(altura / 12)))
    borda = max(1, round(altura / 200))
    margem = max(3, round(altura / 40))
    letra, contorno = Image.new("1", (largura, altura)), Image.new("1", (largura, altura))
    for texto, x, ancora in ((lados[0], margem, "lt"), (lados[1], largura - 1 - margem, "rt")):
        ImageDraw.Draw(letra).text((x, margem), texto, fill=1, font=fonte, anchor=ancora)
        ImageDraw.Draw(contorno).text((x, margem), texto, fill=1, font=fonte, anchor=ancora, stroke_width=borda)
    saida = imagem.copy()
    # valores da propria imagem: a janela (brilho e contraste) continua a mesma
    baixo, alto = np.percentile(imagem, [1, 99.7])
    saida[np.asarray(contorno)] = baixo
    saida[np.asarray(letra)] = alto
    return saida
