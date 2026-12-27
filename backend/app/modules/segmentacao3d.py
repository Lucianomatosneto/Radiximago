"""
RECONSTRUCAO 3D DA ESTRUTURA PINTADA NA TOMOGRAFIA (Documento Mestre,
Parte 5.3 - 05/12/2026).

O curador pinta a mesma estrutura (ex.: "Dente 36") em varios cortes da
tomografia (axial, sagital ou coronal). Cada corte pintado e uma linha de
segmentacoes_curadoria, com a mascara do tamanho da imagem do corte
(segmentacoes.py). Aqui as mascaras de uma estrutura sao juntadas num
VOLUME de verdadeiro/falso, no MESMO GRID de voxels da tomografia
(cortes x linhas x colunas, com o espacamento do DICOM). Assim a forma em
3D fica no mesmo lugar e no mesmo tamanho (mm) da tomografia original:
"preservar a correspondencia espacial com o volume original".

Funcoes puras (sem banco e sem Orthanc), testadas em
tests/test_segmentacao3d.py. Quem desenha a superficie em 3D e o navegador
(vtk.js, marching cubes) - o servidor so entrega o volume recortado em
volta da estrutura, compactado (1 bit por voxel).

Interpolacao entre cortes axiais: o curador nao precisa pintar todos os
cortes. Entre dois cortes axiais pintados a ate MAX_LACUNA cortes de
distancia, os cortes do meio sao preenchidos misturando as duas pinturas
(media ponderada das mascaras suavizadas, limiar 0,5). Os cortes
preenchidos assim sao so para o 3D - nada e gravado e a pintura do
curador nao muda.
"""

from __future__ import annotations

import base64
import io
from dataclasses import dataclass

import numpy as np
from PIL import Image

PLANOS = ("axial", "sagital", "coronal")
MAX_LACUNA = 12          # cortes axiais vazios preenchidos entre duas pinturas
MAX_VOXELS_SAIDA = 32_000_000  # caixa em volta da estrutura (32 M voxels = 4 MB compactado)
SOBRA_MAX = 3            # pontos que um plano pode passar do outro e ainda ser so diferenca de mao
SOBRA_CORTES = 2         # o mesmo, em cortes, nas duas pontas do que foi pintado no axial
SUAVIZACAO_PX = 2        # raio da media movel antes de misturar dois cortes


@dataclass(frozen=True)
class GradeVolume:
    """O grid de voxels da tomografia (o mesmo de reconstrucao/fonte.py)."""
    cortes: int     # eixo z (axial), do mais baixo para o mais alto
    linhas: int     # eixo y
    colunas: int    # eixo x
    espacamento: tuple[float, float, float]  # dz, dy, dx (mm)


@dataclass(frozen=True)
class FatiaPintada:
    plano: str
    corte: int
    mascara: np.ndarray  # bool, do tamanho da imagem do corte (linhas x colunas da imagem)


class EstruturaVazia(ValueError):
    pass


class EstruturaGrandeDemais(ValueError):
    pass


def ler_mascara_png(png_1bit: bytes) -> np.ndarray:
    with Image.open(io.BytesIO(png_1bit)) as img:
        return np.asarray(img.convert("L")) > 127


def _redimensionar(mascara: np.ndarray, largura: int, altura: int) -> np.ndarray:
    """Leva a mascara (tamanho da imagem mostrada) ao tamanho do grid
    (vizinho mais proximo: nada de cinza inventado na borda)."""
    if mascara.shape == (altura, largura):
        return mascara
    img = Image.fromarray(mascara.astype(np.uint8) * 255)
    return np.asarray(img.resize((largura, altura), Image.Resampling.NEAREST)) > 127


def fatia_no_grid(fatia: FatiaPintada, grade: GradeVolume) -> tuple[str, int, np.ndarray]:
    """
    Converte a mascara de um corte para o grid da tomografia. Devolve
    (plano, indice, mascara 2D no grid):
      - axial  (indice = z): mascara [linhas, colunas];
      - sagital(indice = x): mascara [cortes, linhas]  (z de baixo para cima);
      - coronal(indice = y): mascara [cortes, colunas] (z de baixo para cima).
    As imagens sagital/coronal sao mostradas com o z de cima para baixo
    (vol[::-1] em reconstrucao/fonte.py): aqui a ordem e desvirada.
    """
    if fatia.plano not in PLANOS:
        raise ValueError("Plano desconhecido.")
    if fatia.plano == "axial":
        if not 0 <= fatia.corte < grade.cortes:
            raise ValueError("Corte fora da tomografia.")
        return "axial", fatia.corte, _redimensionar(fatia.mascara, grade.colunas, grade.linhas)
    if fatia.plano == "sagital":
        if not 0 <= fatia.corte < grade.colunas:
            raise ValueError("Corte fora da tomografia.")
        m = _redimensionar(fatia.mascara, grade.linhas, grade.cortes)
        return "sagital", fatia.corte, m[::-1, :]
    if not 0 <= fatia.corte < grade.linhas:
        raise ValueError("Corte fora da tomografia.")
    m = _redimensionar(fatia.mascara, grade.colunas, grade.cortes)
    return "coronal", fatia.corte, m[::-1, :]


def _media_movel(m: np.ndarray, raio: int) -> np.ndarray:
    """Media movel quadrada (so numpy, por somas acumuladas)."""
    if raio <= 0:
        return m.astype(np.float32)
    a = np.pad(m.astype(np.float32), raio, mode="edge")
    k = 2 * raio + 1
    s = a.cumsum(0).cumsum(1)
    s = np.pad(s, ((1, 0), (1, 0)))
    tot = s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]
    return tot / (k * k)


def interpolar_axiais(axiais: dict[int, np.ndarray], max_lacuna: int = MAX_LACUNA) -> dict[int, np.ndarray]:
    """Preenche os cortes axiais vazios entre dois cortes pintados proximos."""
    if len(axiais) < 2:
        return dict(axiais)
    saida = dict(axiais)
    ordem = sorted(axiais)
    for a, b in zip(ordem, ordem[1:], strict=False):
        lacuna = b - a - 1
        if lacuna <= 0 or lacuna > max_lacuna:
            continue
        ma, mb = _media_movel(axiais[a], SUAVIZACAO_PX), _media_movel(axiais[b], SUAVIZACAO_PX)
        for z in range(a + 1, b):
            t = (z - a) / (b - a)
            saida[z] = ((1 - t) * ma + t * mb) >= 0.5
    return saida


def lacunas_axiais_grandes(
    fatias: list[FatiaPintada], grade: GradeVolume, max_lacuna: int = MAX_LACUNA
) -> list[tuple[int, int]]:
    """Pares de cortes AXIAIS pintados vizinhos cuja distância é grande demais
    para interpolar com segurança (vão > max_lacuna cortes vazios entre eles).
    A interpolação PULA esses vãos (interpolar_axiais), então o volume fica
    "furado" entre eles e a medida de volume SUBESTIMA. P1-03 (22/12/2026): o
    router usa isto para AVISAR o usuário em vez de calcular em silêncio.
    Devolve os pares (a, b) de índices de corte axial, em ordem. Função pura."""
    zs = sorted(
        {i for f in fatias for (plano, i, _m) in [fatia_no_grid(f, grade)] if plano == "axial"}
    )
    return [(a, b) for a, b in zip(zs, zs[1:], strict=False) if (b - a - 1) > max_lacuna]


def montar_volume(fatias: list[FatiaPintada], grade: GradeVolume, interpolar: bool = True) -> np.ndarray:
    """Volume booleano [cortes, linhas, colunas] da estrutura."""
    vol = np.zeros((grade.cortes, grade.linhas, grade.colunas), dtype=bool)
    axiais: dict[int, np.ndarray] = {}
    for f in fatias:
        plano, i, m = fatia_no_grid(f, grade)
        if plano == "axial":
            axiais[i] = axiais[i] | m if i in axiais else m
        elif plano == "sagital":
            vol[:, :, i] |= m
        else:
            vol[:, i, :] |= m
    for z, m in (interpolar_axiais(axiais) if interpolar else axiais).items():
        vol[z] |= m
    return vol


def _alargar(m: np.ndarray, pontos: int, cortes: int) -> np.ndarray:
    """Engorda `pontos` para os lados e `cortes` para cima e para baixo, cantos inclusive."""
    for eixo, vezes in enumerate((cortes, pontos, pontos)):
        for _ in range(vezes):
            v = np.moveaxis(m, eixo, 0)
            n = v.copy()
            n[1:] |= v[:-1]
            n[:-1] |= v[1:]
            m = np.moveaxis(n, 0, eixo)
    return m


def sobras_dos_outros_planos(vol: np.ndarray, fatias: list[FatiaPintada], grade: GradeVolume, interpolar: bool = True) -> np.ndarray:
    """RDX-176: em `vol` (montar_volume das mesmas fatias), o que so o sagital ou o coronal pintou
    colado na pintura AXIAL do mesmo corte, ate SOBRA_MAX pontos para os lados, ou ate SOBRA_CORTES
    antes do primeiro e depois do ultimo corte. Dois contornos feitos a mao nunca batem, e no 3D a
    diferenca vira uma lamina. Nao e sobra o que preenche um corte sem pintura axial ali perto (perto
    do apice, o vao entre dois cortes nem sempre e preenchido), nem o que vai alem do limite. A
    pintura axial nunca entra aqui."""
    sobras = np.zeros((grade.cortes, grade.linhas, grade.colunas), dtype=bool)
    if len({f.plano == "axial" for f in fatias}) < 2:
        return sobras
    axial = montar_volume([f for f in fatias if f.plano == "axial"], grade, interpolar)
    if not axial.any():
        return sobras
    folga = 2 * SOBRA_MAX + 2  # longe disso nada muda: a conta fica na caixa do axial
    faixas = [np.flatnonzero(axial.any(axis=eixos)) for eixos in ((1, 2), (0, 2), (0, 1))]
    caixa = tuple(slice(max(0, int(v[0]) - folga), int(v[-1]) + folga + 1) for v in faixas)
    dentro = axial[caixa]
    outros = vol[caixa] & ~dentro
    # o que passa do limite puxa de volta o pedaco que o liga ao axial
    perto = _alargar(dentro, SOBRA_MAX, 0)
    com_axial = np.flatnonzero(dentro.any(axis=(1, 2)))
    for ponta, passo in ((com_axial[0], -1), (com_axial[-1], 1)):
        for k in range(1, SOBRA_CORTES + 1):
            if 0 <= ponta + passo * k < perto.shape[0]:
                perto[ponta + passo * k] = perto[ponta]
    fica = outros & ~perto
    for _ in range(2 * SOBRA_MAX):
        fica = _alargar(fica, 1, 1) & outros
    sobras[caixa] = outros & ~fica
    return sobras


def cortes_que_tocam(cortes: list[tuple[str, int]], plano: str, corte: int) -> list[bool]:
    """Quais cortes pintados (plano, indice) mudam a secao em (plano, corte); so esses precisam
    ser lidos. No axial: os sagitais e coronais, que cruzam a secao, e o proprio corte; sem ele,
    os dois axiais vizinhos, porque o vao entre eles e preenchido. Nos outros planos, todos."""
    if plano != "axial":
        return [True] * len(cortes)
    zs = {i for p, i in cortes if p == "axial"}
    perto = {corte} & zs or {max((z for z in zs if z < corte), default=None), min((z for z in zs if z > corte), default=None)}
    return [p != "axial" or i in perto for p, i in cortes]


def reslice(vol: np.ndarray, plano: str, corte: int) -> np.ndarray:
    """SECÇÃO 2D da máscara volumétrica no (plano, corte), já na ORIENTAÇÃO da
    imagem mostrada daquele plano (inverso de `fatia_no_grid`):
      - axial  (corte = z): vol[z, :, :]            -> [linhas, colunas]
      - sagital(corte = x): vol[:, :, x][::-1, :]   -> [cortes, linhas]  (z de cima p/ baixo)
      - coronal(corte = y): vol[:, y, :][::-1, :]   -> [cortes, colunas] (z de cima p/ baixo)
    É o que se sobrepõe àquela vista para ver a estrutura reprojetada nos outros
    planos. `vol` tem forma [cortes, linhas, colunas]."""
    cortes, linhas, colunas = vol.shape
    if plano == "axial":
        if not 0 <= corte < cortes:
            raise ValueError("Corte fora da tomografia.")
        return vol[corte, :, :]
    if plano == "sagital":
        if not 0 <= corte < colunas:
            raise ValueError("Corte fora da tomografia.")
        return vol[:, :, corte][::-1, :]
    if plano == "coronal":
        if not 0 <= corte < linhas:
            raise ValueError("Corte fora da tomografia.")
        return vol[:, corte, :][::-1, :]
    raise ValueError("Plano desconhecido.")


def filtrar_por_hu(
    mascara: np.ndarray,
    hu: np.ndarray,
    limiar_min: float | None = None,
    limiar_max: float | None = None,
) -> np.ndarray:
    """PRECISÃO SEMIAUTOMÁTICA — filtro por densidade (21/12/2026, "opção A").

    Mantém na máscara volumétrica apenas os voxels cujo valor real de cinza
    (HU na TC) está na faixa [limiar_min, limiar_max]. É aplicado NO CÁLCULO
    (volume/3D/subtração/extração), não na pintura: a máscara pintada pelo
    curador continua intacta; aqui só se decide o que entra na conta.

      resultado = (máscara pintada) E (HU dentro da faixa)

    Limite nulo = aberto daquele lado (só min: "≥ min"; só max: "≤ max"; ambos
    nulos: nada muda, devolve a máscara como está). `mascara` (bool) e `hu`
    (valores HU) têm a MESMA forma [cortes, linhas, colunas]. Função pura."""
    if limiar_min is None and limiar_max is None:
        return mascara
    if mascara.shape != hu.shape:
        raise ValueError("A máscara e o volume de HU têm formas diferentes.")
    dentro = np.ones(mascara.shape, dtype=bool)
    if limiar_min is not None:
        dentro &= hu >= limiar_min
    if limiar_max is not None:
        dentro &= hu <= limiar_max
    return mascara.astype(bool) & dentro


def _hex_para_rgb(cor: str | None) -> tuple[int, int, int]:
    """'#56b4e9' -> (86,180,233); cor inválida/ausente -> azul padrão."""
    s = (cor or "").strip().lstrip("#")
    if len(s) == 6:
        try:
            return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)
        except ValueError:
            pass
    return 86, 180, 233


def mascara_para_png_colorida(mascara: np.ndarray, cor: str | None, alfa: int = 255) -> bytes:
    """Máscara booleana -> PNG RGBA: cor da estrutura (opaca) onde é
    True, totalmente transparente no resto. Serve de sobreposição no corte."""
    r, g, b = _hex_para_rgb(cor)
    h, w = mascara.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    m = mascara.astype(bool)
    rgba[m] = (r, g, b, alfa)
    buf = io.BytesIO()
    Image.fromarray(rgba, mode="RGBA").save(buf, format="PNG")
    return buf.getvalue()


def caixa_da_estrutura(vol: np.ndarray, margem: int = 1) -> tuple[slice, slice, slice]:
    """Menor caixa que contem a estrutura (+ 1 voxel de folga para a
    superficie fechar)."""
    zs, ys, xs = np.nonzero(vol)
    if zs.size == 0:
        raise EstruturaVazia("A estrutura ainda não tem nada pintado.")
    def faixa(v: np.ndarray, n: int) -> slice:
        return slice(max(0, int(v.min()) - margem), min(n, int(v.max()) + margem + 1))
    return faixa(zs, vol.shape[0]), faixa(ys, vol.shape[1]), faixa(xs, vol.shape[2])


def _bits(sub: np.ndarray) -> str:
    return base64.b64encode(np.packbits(sub.reshape(-1), bitorder="little").tobytes()).decode("ascii")


def empacotar(vol: np.ndarray, grade: GradeVolume, sobras: np.ndarray | None = None) -> dict:
    """
    Recorta a caixa da estrutura e compacta (1 bit por voxel, base64).
    Ordem dos voxels: x varia mais rapido, depois y, depois z - a ordem do
    vtkImageData no navegador. `origem_mm` e a posicao do 1o voxel da caixa
    no grid da tomografia (0,0,0 = 1o voxel do 1o corte), em mm.
    """
    cz, cy, cx = caixa_da_estrutura(vol)
    sub = vol[cz, cy, cx]
    if sub.size > MAX_VOXELS_SAIDA:
        raise EstruturaGrandeDemais("A estrutura pintada é grande demais para o 3D.")
    dz, dy, dx = grade.espacamento
    return {
        "dimensoes": [int(sub.shape[2]), int(sub.shape[1]), int(sub.shape[0])],  # x, y, z
        "espacamento_mm": [dx, dy, dz],
        "origem_mm": [cx.start * dx, cy.start * dy, cz.start * dz],
        "voxels_pintados": int(sub.sum()),
        "volume_mm3": round(float(sub.sum()) * dx * dy * dz, 1),
        "dados": _bits(sub),
        # na mesma caixa: o que a superficie suavizada nao desenha (sobras_dos_outros_planos)
        "sobras": _bits(sobras[cz, cy, cx] & sub) if sobras is not None and sobras.any() else None,
    }


def desempacotar(dados: str, dimensoes: list[int]) -> np.ndarray:
    """Inverso de empacotar (usado nos testes)."""
    nx, ny, nz = dimensoes
    bits = np.unpackbits(np.frombuffer(base64.b64decode(dados), dtype=np.uint8), bitorder="little")
    return bits[: nx * ny * nz].astype(bool).reshape(nz, ny, nx)
