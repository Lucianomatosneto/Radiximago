"""
MOTOR DA RECONSTRUCAO PANORAMICA (pedido do Luciano, 23/11/2026).

Matematica pura (numpy), sem banco e sem Orthanc - por isso testavel com
um volume artificial (tests/test_reconstrucao_motor.py).

Ideia, em linguagem simples:
1. A tomografia e um "bloco" de cortes axiais empilhados (volume 3D).
2. O curador clica pontos ao longo da arcada num corte axial. Uma CURVA
   SUAVE passa por esses pontos (spline de Catmull-Rom centripeta).
3. PANORAMICA: a curva e "desenrolada". Para cada ponto da curva e cada
   altura, o motor faz a MEDIA de uma faixa perpendicular a arcada (a
   "espessura", ex.: 10 mm). E o que a radiografia panoramica faz
   fisicamente (soma dos tecidos dentro da camada focal), so que sem a
   ampliacao e as distorcoes do aparelho.
4. CORTES TRANSVERSAIS: de tanto em tanto (ex.: 1 mm) ao longo da curva,
   um corte fino perpendicular a arcada - da lingual (esquerda da imagem)
   para a vestibular (direita).
O valor entre os voxels e calculado por interpolacao TRILINEAR (media
ponderada dos 8 vizinhos), padrao em reformatacao multiplanar.

Coordenadas: milimetros a partir do canto do volume. x = colunas (lado
esquerdo do paciente cresce), y = linhas (posterior cresce), z = altura
(superior cresce, padrao DICOM). Na imagem de saida, a linha 0 e o ALTO.

Limites (para nao pesar o servidor): ver LIMITE_VOXELS e as faixas
validas de espessura/intervalo/largura.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

# volume maximo aceito (cortes x linhas x colunas, depois do recorte):
# 250 milhoes de voxels em int16 = ~500 MB
LIMITE_VOXELS = 250_000_000
ESPESSURA_MIN, ESPESSURA_MAX = 0.5, 40.0  # mm (faixa da panoramica)
INTERVALO_MIN, INTERVALO_MAX = 0.2, 10.0  # mm (entre cortes transversais)
LARGURA_MIN, LARGURA_MAX = 5.0, 80.0  # mm (largura do corte transversal)
COLUNAS_POR_VEZ = 48  # a panoramica e calculada em blocos de colunas (memoria)


@dataclass
class Volume:
    """dados[z, y, x] ja em unidades do exame (slope/intercept aplicados);
    espacamento = (dz, dy, dx) em mm."""
    dados: np.ndarray
    espacamento: tuple[float, float, float]

    @property
    def fundo(self) -> float:
        return float(self.dados.min())

    @property
    def tamanho_mm(self) -> tuple[float, float, float]:
        nz, ny, nx = self.dados.shape
        dz, dy, dx = self.espacamento
        return ((nz - 1) * dz, (ny - 1) * dy, (nx - 1) * dx)


# --------------------------------------------------------------------- volume
def montar_volume(cortes, recorte: tuple[int, int, int, int] | None = None) -> Volume:
    """
    Monta o volume a partir dos cortes DICOM (datasets do pydicom).
    Exige cortes AXIAIS (ImageOrientationPatient ~ 1,0,0,0,1,0), do mesmo
    tamanho e com espacamento regular. `recorte` = (linha0, linha1, col0,
    col1) guarda so uma janela de cada corte (menos memoria).
    """
    if len(cortes) < 2:
        raise ValueError("A tomografia precisa de pelo menos 2 cortes.")
    for ds in cortes:
        orient = np.array([float(v) for v in ds.ImageOrientationPatient])
        if np.max(np.abs(orient - np.array([1, 0, 0, 0, 1, 0]))) > 0.05:
            raise ValueError("Só tomografias com cortes axiais são aceitas (orientação diferente nesta série).")
    ordenados = sorted(cortes, key=lambda ds: float(ds.ImagePositionPatient[2]))
    posicoes = np.array([float(ds.ImagePositionPatient[2]) for ds in ordenados])
    passos = np.diff(posicoes)
    dz = float(np.median(passos))
    if dz <= 0 or np.any(np.abs(passos - dz) > 0.1 * dz):
        raise ValueError("Os cortes têm espaçamento irregular (ou repetido); a reconstrução precisa de cortes igualmente espaçados.")
    linhas, colunas = int(ordenados[0].Rows), int(ordenados[0].Columns)
    if any(int(ds.Rows) != linhas or int(ds.Columns) != colunas for ds in ordenados):
        raise ValueError("Os cortes têm tamanhos diferentes.")
    l0, l1, c0, c1 = recorte or (0, linhas, 0, colunas)
    l0, c0 = max(0, l0), max(0, c0)
    l1, c1 = min(linhas, l1), min(colunas, c1)
    if (l1 - l0) < 2 or (c1 - c0) < 2:
        raise ValueError("O recorte do volume ficou vazio.")
    if len(ordenados) * (l1 - l0) * (c1 - c0) > LIMITE_VOXELS:
        raise ValueError("A tomografia é grande demais para reconstruir de uma vez (limite de memória do servidor).")
    # sem tamanho de pixel no arquivo, 1 mm: a escala fica desconhecida, e nao errada (RDX-057)
    dy, dx = (float(v) for v in getattr(ordenados[0], "PixelSpacing", None) or (1.0, 1.0))
    def escala(ds) -> tuple[float, float]:
        return float(getattr(ds, "RescaleSlope", 1) or 1), float(getattr(ds, "RescaleIntercept", 0) or 0)

    inteiro = all(a.is_integer() and b.is_integer() for a, b in map(escala, ordenados))
    dados: np.ndarray = np.empty((len(ordenados), l1 - l0, c1 - c0), dtype=np.int32 if inteiro else np.float32)
    for i, ds in enumerate(ordenados):
        slope, intercept = escala(ds)
        dados[i] = ds.pixel_array[l0:l1, c0:c1].astype(np.float32) * slope + intercept
    if dados.dtype == np.int32 and dados.min() >= -32768 and dados.max() <= 32767:
        dados = dados.astype(np.int16)  # metade da memoria
    return Volume(dados=dados, espacamento=(dz, dy, dx))


# --------------------------------------------------------------------- curva
def _catmull_rom(pontos: np.ndarray, por_trecho: int = 60) -> np.ndarray:
    """spline de Catmull-Rom CENTRIPETA (alfa 0,5: sem lacos nem pontas)"""
    p = np.vstack([2 * pontos[0] - pontos[1], pontos, 2 * pontos[-1] - pontos[-2]])
    saida = []
    for i in range(1, len(p) - 2):
        p0, p1, p2, p3 = p[i - 1], p[i], p[i + 1], p[i + 2]
        t0 = 0.0
        t1 = t0 + max(float(np.linalg.norm(p1 - p0)) ** 0.5, 1e-6)
        t2 = t1 + max(float(np.linalg.norm(p2 - p1)) ** 0.5, 1e-6)
        t3 = t2 + max(float(np.linalg.norm(p3 - p2)) ** 0.5, 1e-6)
        t = np.linspace(t1, t2, por_trecho, endpoint=False)[:, None]
        a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
        a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
        a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
        b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
        b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
        saida.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    saida.append(p[-2][None, :])
    return np.vstack(saida)


def curva_suave(pontos_mm, passo_mm: float) -> tuple[np.ndarray, np.ndarray]:
    """
    Curva suave pelos pontos (x, y em mm), reamostrada com passo igual ao
    longo do comprimento. Devolve (posicoes[N, 2], normais[N, 2]); a normal
    aponta para FORA da arcada (lado vestibular).
    """
    p = np.asarray(pontos_mm, dtype=np.float64).reshape(-1, 2) if len(pontos_mm) else np.zeros((0, 2))
    if len(p):
        manter = np.concatenate([[True], np.any(np.abs(np.diff(p, axis=0)) > 1e-9, axis=1)])
        p = p[manter]
    if len(p) < 3:
        raise ValueError("Marque pelo menos 3 pontos diferentes ao longo da arcada.")
    densa = _catmull_rom(p)
    seg = np.hypot(*np.diff(densa, axis=0).T)
    acumulado = np.concatenate([[0.0], np.cumsum(seg)])
    comprimento = acumulado[-1]
    # passo exato (vira o tamanho do pixel); o ultimo passo pode passar um
    # pouco do ultimo ponto, seguindo a direcao final da curva
    n = int(np.ceil(comprimento / passo_mm - 1e-9))
    s = np.arange(n + 1) * passo_mm
    pos = np.column_stack([np.interp(s, acumulado, densa[:, 0]), np.interp(s, acumulado, densa[:, 1])])
    alem = s > comprimento
    if np.any(alem):
        direcao = densa[-1] - densa[-2]
        direcao = direcao / max(np.hypot(*direcao), 1e-12)
        pos[alem] = densa[-1] + (s[alem] - comprimento)[:, None] * direcao
    tang = np.gradient(pos, axis=0)
    tang /= np.maximum(np.hypot(tang[:, 0], tang[:, 1]), 1e-12)[:, None]
    normais = np.column_stack([tang[:, 1], -tang[:, 0]])
    # para fora: longe do "centro" da arcada (media dos pontos marcados)
    centro = p.mean(axis=0)
    if np.sum(np.sum(normais * (pos - centro), axis=1)) < 0:
        normais = -normais
    return pos, normais


# --------------------------------------------------------------------- amostragem
def amostrar(vol: Volume, z_mm, y_mm, x_mm, fundo: float | None = None) -> np.ndarray:
    """valor do volume em pontos quaisquer (mm), por interpolacao trilinear;
    fora do volume = fundo (menor valor; pode vir pronto, para nao recalcular
    o minimo do volume inteiro a cada chamada)"""
    d = vol.dados
    nz, ny, nx = d.shape
    dz, dy, dx = vol.espacamento
    fz, fy, fx = np.asarray(z_mm) / dz, np.asarray(y_mm) / dy, np.asarray(x_mm) / dx
    fora = (fz < 0) | (fz > nz - 1) | (fy < 0) | (fy > ny - 1) | (fx < 0) | (fx > nx - 1)
    z0 = np.clip(np.floor(fz).astype(np.int64), 0, nz - 2)
    y0 = np.clip(np.floor(fy).astype(np.int64), 0, ny - 2)
    x0 = np.clip(np.floor(fx).astype(np.int64), 0, nx - 2)
    wz = np.clip(fz - z0, 0, 1).astype(np.float32)
    wy = np.clip(fy - y0, 0, 1).astype(np.float32)
    wx = np.clip(fx - x0, 0, 1).astype(np.float32)

    def v(a, b, c):
        return d[z0 + a, y0 + b, x0 + c].astype(np.float32)

    c00 = v(0, 0, 0) * (1 - wx) + v(0, 0, 1) * wx
    c01 = v(0, 1, 0) * (1 - wx) + v(0, 1, 1) * wx
    c10 = v(1, 0, 0) * (1 - wx) + v(1, 0, 1) * wx
    c11 = v(1, 1, 0) * (1 - wx) + v(1, 1, 1) * wx
    c0 = c00 * (1 - wy) + c01 * wy
    c1 = c10 * (1 - wy) + c11 * wy
    saida = c0 * (1 - wz) + c1 * wz
    return np.where(fora, np.float32(vol.fundo if fundo is None else fundo), saida)


def _passo_padrao(vol: Volume, passo_mm: float | None) -> float:
    if passo_mm:
        return float(passo_mm)
    return float(min(max(min(vol.espacamento[1], vol.espacamento[2]), 0.1), 0.5))


def _curva_no_volume(vol: Volume, pontos_mm, passo: float):
    pos, normais = curva_suave(pontos_mm, passo)
    _, alto_y, alto_x = vol.tamanho_mm
    if np.any(pos[:, 0] < 0) or np.any(pos[:, 0] > alto_x) or np.any(pos[:, 1] < 0) or np.any(pos[:, 1] > alto_y):
        raise ValueError("A curva passa fora da tomografia; marque os pontos dentro da imagem.")
    return pos, normais


def _alturas(vol: Volume, passo: float) -> np.ndarray:
    """alturas (mm) das linhas da imagem de saida, do alto para baixo"""
    alto = vol.tamanho_mm[0]
    return alto - np.arange(int(np.floor(alto / passo + 1e-9)) + 1) * passo


# --------------------------------------------------------------------- panoramica
def panoramica(vol: Volume, pontos_mm, espessura_mm: float = 10.0, passo_mm: float | None = None,
               modo: str = "media") -> tuple[np.ndarray, float]:
    """Imagem panoramica [linhas = altura, colunas = ao longo da arcada] e o
    tamanho do pixel (mm). Cada pixel projeta a faixa de `espessura_mm`
    perpendicular a arcada, em unidades Hounsfield: `media` (padrao, media da
    faixa), `mip` (maior valor - realca esmalte, osso e implantes) ou `minip`
    (menor valor - realca ar e espacos)."""
    if not (ESPESSURA_MIN <= espessura_mm <= ESPESSURA_MAX):
        raise ValueError(f"Espessura deve ficar entre {ESPESSURA_MIN} e {ESPESSURA_MAX} mm.")
    if modo not in MODOS_FAIXA:
        raise ValueError("Modo da faixa desconhecido (use media, mip ou minip).")
    passo = _passo_padrao(vol, passo_mm)
    pos, normais = _curva_no_volume(vol, pontos_mm, passo)
    zs = _alturas(vol, passo)
    t = np.arange(-espessura_mm / 2, espessura_mm / 2 + 1e-9, passo)
    if len(t) == 0:
        t = np.array([0.0])
    img = np.empty((len(zs), len(pos)), dtype=np.float32)
    for c0 in range(0, len(pos), COLUNAS_POR_VEZ):
        c1 = min(len(pos), c0 + COLUNAS_POR_VEZ)
        xs = pos[c0:c1, 0, None] + normais[c0:c1, 0, None] * t[None, :]  # (C, T)
        ys = pos[c0:c1, 1, None] + normais[c0:c1, 1, None] * t[None, :]
        z = np.broadcast_to(zs[:, None, None], (len(zs),) + xs.shape)
        valores = amostrar(vol, z, np.broadcast_to(ys, z.shape), np.broadcast_to(xs, z.shape))
        if modo == "mip":
            img[:, c0:c1] = valores.max(axis=2)
        elif modo == "minip":
            img[:, c0:c1] = valores.min(axis=2)
        else:
            img[:, c0:c1] = valores.mean(axis=2)
    return img, passo


# --------------------------------------------------------------------- cortes transversais
def cortes_transversais(
    vol: Volume, pontos_mm, intervalo_mm: float = 1.0, largura_mm: float = 40.0, passo_mm: float | None = None
) -> tuple[list[np.ndarray], float]:
    """Cortes finos perpendiculares a arcada, a cada `intervalo_mm`. Cada
    imagem: linhas = altura, colunas = da lingual (esquerda) para a
    vestibular (direita), com `largura_mm`."""
    if not (INTERVALO_MIN <= intervalo_mm <= INTERVALO_MAX):
        raise ValueError(f"Intervalo entre cortes deve ficar entre {INTERVALO_MIN} e {INTERVALO_MAX} mm.")
    if not (LARGURA_MIN <= largura_mm <= LARGURA_MAX):
        raise ValueError(f"Largura do corte deve ficar entre {LARGURA_MIN} e {LARGURA_MAX} mm.")
    passo = _passo_padrao(vol, passo_mm)
    pos, normais = _curva_no_volume(vol, pontos_mm, passo)
    zs = _alturas(vol, passo)
    u = np.arange(-largura_mm / 2, largura_mm / 2 + 1e-9, passo)
    # o ultimo passo da curva pode passar um pouco do ultimo ponto marcado
    comprimento = max(0.0, (len(pos) - 2) * passo)
    indices = np.round(np.arange(0.0, comprimento + 1e-9, intervalo_mm) / passo).astype(int)
    cortes = []
    for i in np.clip(indices, 0, len(pos) - 1):
        xs = pos[i, 0] + normais[i, 0] * u
        ys = pos[i, 1] + normais[i, 1] * u
        z = np.broadcast_to(zs[:, None], (len(zs), len(u)))
        cortes.append(amostrar(vol, z, np.broadcast_to(ys, z.shape), np.broadcast_to(xs, z.shape)))
    return cortes, passo


# --------------------------------------------------------------------- MPR
# RECONSTRUCAO MULTIPLANAR (MPR) SALVA NO ESTUDO (30/11/2026 - relatorio,
# ponto 30): o curador escolhe um plano (axial, sagital ou coronal), o
# trecho (de/ate, em mm ao longo da direcao perpendicular ao plano), o
# intervalo entre os cortes e a espessura de cada um (faixa: MEDIA ou
# MIP - projecao do maior valor). Cada corte sai em pixels QUADRADOS (o
# menor espacamento da tomografia), com o alto da cabeca em cima no
# sagital e no coronal - a mesma convencao da tela de marcar.
PLANOS_MPR = ("axial", "sagital", "coronal")
MPR_ESPESSURA_MAX = 20.0  # mm
MPR_MAX_CORTES = 400


def _eixo_normal(plano: str) -> int:
    """indice do eixo do volume [z, y, x] perpendicular ao plano"""
    return {"axial": 0, "coronal": 1, "sagital": 2}[plano]


def posicoes_mpr(vol_shape: tuple[int, int, int], espacamento: tuple[float, float, float], plano: str,
                 inicio_mm: float, fim_mm: float, intervalo_mm: float) -> list[float]:
    """Posicoes (mm, a partir do 1o voxel) de cada corte do trecho pedido."""
    if plano not in PLANOS_MPR:
        raise ValueError("Plano desconhecido (use axial, sagital ou coronal).")
    if intervalo_mm < INTERVALO_MIN or intervalo_mm > INTERVALO_MAX:
        raise ValueError(f"Intervalo entre cortes fora do permitido ({INTERVALO_MIN:g} a {INTERVALO_MAX:g} mm).")
    eixo = _eixo_normal(plano)
    total_mm = (vol_shape[eixo] - 1) * espacamento[eixo]
    a, b = sorted((float(inicio_mm), float(fim_mm)))
    if a < -1e-6 or b > total_mm + 1e-6:
        raise ValueError(f"Trecho fora da tomografia (0 a {total_mm:.1f} mm nesse plano).")
    n = int(np.floor((b - a) / intervalo_mm + 1e-9)) + 1
    if n > MPR_MAX_CORTES:
        raise ValueError(f"Cortes demais ({n}); o máximo é {MPR_MAX_CORTES}. Aumente o intervalo ou diminua o trecho.")
    return [a + i * intervalo_mm for i in range(n)]


def corte_mpr(vol: Volume, plano: str, posicao_mm: float, espessura_mm: float = 0.0,
              modo: str = "media") -> tuple[np.ndarray, float]:
    """
    Um corte do plano na posicao pedida, em unidades do exame (HU).
    espessura 0 = o voxel mais proximo (corte fino); > 0 = MEDIA ou MIP dos
    voxels dentro da faixa. Retorna (imagem, tamanho do pixel em mm).
    """
    if modo not in ("media", "mip"):
        raise ValueError("Modo da faixa desconhecido (use media ou mip).")
    if espessura_mm < 0 or espessura_mm > MPR_ESPESSURA_MAX:
        raise ValueError(f"Espessura fora do permitido (0 a {MPR_ESPESSURA_MAX:g} mm).")
    eixo = _eixo_normal(plano)
    passo = vol.espacamento[eixo]
    n = vol.dados.shape[eixo]
    centro = posicao_mm / passo
    meia = espessura_mm / 2 / passo
    k0 = max(0, int(np.ceil(centro - meia - 1e-9)))
    k1 = min(n - 1, int(np.floor(centro + meia + 1e-9)))
    if k1 < k0:  # faixa mais fina que um voxel: o mais proximo
        k0 = k1 = int(np.clip(round(centro), 0, n - 1))
    fatias = np.take(vol.dados, range(k0, k1 + 1), axis=eixo).astype(np.float32)
    img = fatias.max(axis=eixo) if modo == "mip" else fatias.mean(axis=eixo)
    dz, dy, dx = vol.espacamento
    if plano == "axial":  # [y, x]
        alt_mm, larg_mm = dy, dx
    elif plano == "coronal":  # [z, x] -> alto da cabeca em cima
        img, alt_mm, larg_mm = img[::-1, :], dz, dx
    else:  # sagital [z, y]
        img, alt_mm, larg_mm = img[::-1, :], dz, dy
    pixel = min(alt_mm, larg_mm)
    linhas = max(1, int(round(img.shape[0] * alt_mm / pixel)))
    colunas = max(1, int(round(img.shape[1] * larg_mm / pixel)))
    if (linhas, colunas) != img.shape:
        img = _reamostrar(img, linhas, colunas)
    return np.ascontiguousarray(img), float(pixel)


def _reamostrar(img: np.ndarray, linhas: int, colunas: int) -> np.ndarray:
    """interpolacao bilinear (numpy puro) para pixels quadrados"""
    ys = np.linspace(0, img.shape[0] - 1, linhas)
    xs = np.linspace(0, img.shape[1] - 1, colunas)
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    y1 = np.minimum(y0 + 1, img.shape[0] - 1)
    x1 = np.minimum(x0 + 1, img.shape[1] - 1)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    topo = img[y0][:, x0] * (1 - fx) + img[y0][:, x1] * fx
    base = img[y1][:, x0] * (1 - fx) + img[y1][:, x1] * fx
    return topo * (1 - fy) + base * fy


# --------------------------------------------------------------------- serie obliqua
# SERIE POR ANGULACAO (30/11/2026, Estacao de trabalho etapa 1b; pedido do
# Luciano: "gerar series originadas do volume pela angulacao desejada,
# diferente da aquisicao original").
#
# O curador gira as linhas na Estacao ate o plano ficar alinhado com a
# estrutura (ex.: longo eixo de um dente). A tela manda o plano em
# coordenadas do PACIENTE (mm, sistema DICOM "LPS"):
#  - normal: direcao perpendicular ao plano (de um corte para o proximo);
#  - cima: o que fica para cima na imagem;
#  - centro: um ponto do corte atual.
# O motor gera cortes paralelos a esse plano, de `inicio_mm` a `fim_mm`
# (medidos ao longo da normal a partir do centro), a cada `intervalo_mm`.
# Cada pixel e o valor do volume naquele ponto (interpolacao TRILINEAR);
# com espessura, a MEDIA, o MAXIMO (MIP) ou o MINIMO (MinIP) de varios
# planos dentro da faixa. O pixel tem o tamanho do MENOR voxel do exame
# (qualidade total: nada e reduzido) e a imagem cobre toda a tomografia
# vista naquele plano.
OBLIQUO_MAX_LADO = 2048  # pixels por lado
OBLIQUO_MAX_AMOSTRAS = 400_000_000  # pixels x cortes x planos da faixa (tempo de calculo)
MODOS_FAIXA = ("media", "mip", "minip")


def _unitario(v, nome: str) -> np.ndarray:
    a = np.asarray(v, dtype=np.float64)
    if a.shape != (3,) or not np.all(np.isfinite(a)):
        raise ValueError(f"Vetor '{nome}' inválido (precisa de 3 números).")
    n = float(np.linalg.norm(a))
    if n < 1e-6:
        raise ValueError(f"Vetor '{nome}' sem direção (comprimento zero).")
    return a / n


@dataclass
class PlanoObliquo:
    """Grade de um corte obliquo em coordenadas do paciente (mm)."""
    normal: np.ndarray       # de um corte para o proximo
    direita: np.ndarray      # colunas crescem para ca (DICOM: 1a metade do ImageOrientationPatient)
    baixo: np.ndarray        # linhas crescem para ca (2a metade)
    origem_centro: np.ndarray  # canto de cima/esquerda da imagem no corte do centro
    linhas: int
    colunas: int
    pixel_mm: float
    posicoes_mm: list[float]  # deslocamento de cada corte ao longo da normal


def plano_obliquo(vol: Volume, origem_volume, normal, cima, centro, inicio_mm: float, fim_mm: float,
                  intervalo_mm: float, espessura_mm: float = 0.0) -> PlanoObliquo:
    """
    Monta a grade dos cortes. `origem_volume` = posicao (mm, paciente) do
    1o voxel do volume (ImagePositionPatient do corte mais baixo); o volume
    e axial (linhas = +y, colunas = +x, cortes = +z).
    """
    n = _unitario(normal, "normal")
    up = np.asarray(cima, dtype=np.float64) - np.dot(cima, n) * n  # "cima" perpendicular a normal
    up = _unitario(up, "cima")
    c = np.asarray(centro, dtype=np.float64)
    o = np.asarray(origem_volume, dtype=np.float64)
    if c.shape != (3,) or not np.all(np.isfinite(c)):
        raise ValueError("Centro do plano inválido.")
    if intervalo_mm < INTERVALO_MIN or intervalo_mm > INTERVALO_MAX:
        raise ValueError(f"Intervalo entre cortes fora do permitido ({INTERVALO_MIN:g} a {INTERVALO_MAX:g} mm).")
    if espessura_mm < 0 or espessura_mm > MPR_ESPESSURA_MAX:
        raise ValueError(f"Espessura fora do permitido (0 a {MPR_ESPESSURA_MAX:g} mm).")
    direita = np.cross(up, n)  # o mesmo sentido da tela da Estacao
    baixo = -up
    # o centro precisa estar dentro da tomografia
    nz, ny, nx = vol.dados.shape
    dz, dy, dx = vol.espacamento
    tamanho = np.array([(nx - 1) * dx, (ny - 1) * dy, (nz - 1) * dz])  # x, y, z
    rel = c - o
    if np.any(rel < -1e-3) or np.any(rel > tamanho + 1e-3):
        raise ValueError("O centro do plano está fora da tomografia.")
    a, b = sorted((float(inicio_mm), float(fim_mm)))
    total = int(np.floor((b - a) / intervalo_mm + 1e-9)) + 1
    if total > MPR_MAX_CORTES:
        raise ValueError(f"Cortes demais ({total}); o máximo é {MPR_MAX_CORTES}. Aumente o intervalo ou diminua o trecho.")
    posicoes = [a + i * intervalo_mm for i in range(total)]
    # area da imagem: a tomografia inteira projetada no plano
    cantos = np.array([[i, j, k] for i in (0, 1) for j in (0, 1) for k in (0, 1)], dtype=np.float64) * tamanho + o
    pr = (cantos - c) @ direita
    pb = (cantos - c) @ baixo
    pixel = float(min(vol.espacamento))
    colunas = int(np.floor((pr.max() - pr.min()) / pixel)) + 1
    linhas = int(np.floor((pb.max() - pb.min()) / pixel)) + 1
    if max(linhas, colunas) > OBLIQUO_MAX_LADO:
        raise ValueError(f"A imagem ficaria grande demais ({colunas} × {linhas} pixels; máximo {OBLIQUO_MAX_LADO}).")
    planos = len(_offsets_faixa(espessura_mm, pixel))
    if linhas * colunas * total * planos > OBLIQUO_MAX_AMOSTRAS:
        raise ValueError("Cálculo grande demais para uma vez só: diminua o trecho, aumente o intervalo ou a espessura menor.")
    origem_centro = c + pr.min() * direita + pb.min() * baixo
    return PlanoObliquo(n, direita, baixo, origem_centro, linhas, colunas, pixel, posicoes)


def _offsets_faixa(espessura_mm: float, passo_mm: float) -> np.ndarray:
    """planos dentro da faixa (centrados no corte), no maximo a cada `passo_mm`"""
    if espessura_mm <= passo_mm:
        return np.array([0.0])
    m = int(np.ceil(espessura_mm / passo_mm)) + 1
    return np.linspace(-espessura_mm / 2, espessura_mm / 2, m)


def corte_obliquo(vol: Volume, origem_volume, plano: PlanoObliquo, indice: int, espessura_mm: float = 0.0,
                  modo: str = "media", fundo: float | None = None) -> tuple[np.ndarray, np.ndarray]:
    """
    O corte `indice` da serie, em unidades do exame. Retorna (imagem
    [linhas, colunas], posicao do canto de cima/esquerda em mm do paciente -
    o ImagePositionPatient do DICOM).
    """
    if modo not in MODOS_FAIXA:
        raise ValueError("Modo da faixa desconhecido (use media, mip ou minip).")
    fundo = vol.fundo if fundo is None else fundo
    canto = plano.origem_centro + plano.posicoes_mm[indice] * plano.normal
    o = np.asarray(origem_volume, dtype=np.float64)
    jj = np.arange(plano.colunas, dtype=np.float64) * plano.pixel_mm
    ii = np.arange(plano.linhas, dtype=np.float64) * plano.pixel_mm
    # pontos do corte: canto + coluna*direita + linha*baixo (mm, relativos ao 1o voxel)
    base = (canto - o)[None, None, :] + ii[:, None, None] * plano.baixo + jj[None, :, None] * plano.direita
    saida: np.ndarray | None = None
    for desloc in _offsets_faixa(espessura_mm, plano.pixel_mm):
        p = base + desloc * plano.normal
        valores = amostrar(vol, p[..., 2], p[..., 1], p[..., 0], fundo=fundo)
        if saida is None:
            saida = valores.astype(np.float32)
        elif modo == "mip":
            np.maximum(saida, valores, out=saida)
        elif modo == "minip":
            np.minimum(saida, valores, out=saida)
        else:
            saida += valores
    if saida is None:  # nunca: a faixa tem pelo menos um plano
        raise ValueError("Faixa vazia.")
    if modo == "media":
        saida /= len(_offsets_faixa(espessura_mm, plano.pixel_mm))
    return saida, canto
