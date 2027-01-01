"""
Le a tomografia no Orthanc para a reconstrucao (pedido do Luciano,
23/11/2026). So LEITURA: a tomografia original nao e alterada.
"""

from __future__ import annotations

import io
import logging
import math
import threading
from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
from PIL import Image
from pydicom import dcmread
from pydicom.dataset import Dataset

from app.modules import orthanc_client
from app.modules.reconstrucao.motor import LIMITE_VOXELS, Volume

_log = logging.getLogger(__name__)

MIN_CORTES = 10  # menos que isso nao e tomografia para reconstruir


class NaoETomografia(ValueError):
    pass


@dataclass(frozen=True)
class Escala:
    """A calibracao do curador aplicada a uma serie."""

    # mm calibrados / mm do arquivo: vale para tudo o que o arquivo traz em mm
    fator: float = 1.0
    # RDX-057: o arquivo nao diz o tamanho do pixel. A calibracao informa so ele; a
    # posicao dos cortes ja esta em mm no arquivo e NAO e multiplicada
    pixel_mm: float | None = None
    # o curador calibrou, mesmo que com o valor que o arquivo ja trazia (fator 1)
    calibrada: bool = False


@dataclass
class Geometria:
    ids: list[str]           # instancias, em ordem espacial
    linhas: int
    colunas: int
    espacamento: tuple[float, float, float]  # dz, dy, dx (mm)
    z_inicial: float         # posicao (mm) do 1o corte
    primeiro: Dataset        # cabecalho do 1o corte (paciente/estudo/serie)
    # CALIBRACAO (06/12/2026, BUG-02): mm calibrados / mm do arquivo. As
    # posicoes do DICOM (ImagePositionPatient) multiplicadas por este fator
    # ficam na mesma escala de `espacamento` e `z_inicial` (que ja vem
    # calibrados) - igual a Estacao faz no navegador. Sem tamanho de pixel no arquivo
    # nem calibracao, `espacamento` usa 1 mm por pixel, e as telas dizem "px" (RDX-057).
    escala: Escala = field(default_factory=Escala)
    # N1-04 (RDX-064): o curador confirmou a escala desta serie? None = nao se
    # sabe (serie derivada de uma conferida): a tela so marca quando e False.
    # RDX-037: calibrada e ainda nao conferida no 2o objeto = False.
    calibrado: bool | None = None


# quem informa a calibracao do curador (app/modules/calibracao.py liga ao
# iniciar): UID DICOM da serie -> tamanho do pixel em mm, ou None
buscar_calibracao: Callable[[str], float | None] | None = None
# RDX-037: a calibracao desta serie foi conferida em um segundo objeto?
escala_conferida: Callable[[str], bool] = lambda _uid: False
# RDX-071: (serie gerada, serie de origem) -> a gerada foi feita na escala que vale agora?
gerada_na_escala_atual: Callable[[str, str], bool] = lambda _gerada, _origem: True


def ler_corte(orthanc_id: str, so_cabecalho: bool = False) -> Dataset:
    return dcmread(io.BytesIO(orthanc_client.obter_arquivo_instancia(orthanc_id)), stop_before_pixels=so_cabecalho)


def _origem_conferida(ds: Dataset) -> bool:
    """A serie derivada aponta a de origem (dicom_derivado.py): a escala dela foi
    conferida, e e a mesma com que a derivada foi gerada?"""
    propria = str(getattr(ds, "SeriesInstanceUID", ""))
    origens = [str(getattr(o, "SeriesInstanceUID", "")) for o in getattr(ds, "ReferencedSeriesSequence", None) or []]
    return any(escala_conferida(o) and gerada_na_escala_atual(propria, o) for o in origens)


def pixel_do_arquivo(ds: Dataset) -> tuple[float, float] | None:
    """(entre linhas, entre colunas) em mm, ou None se o arquivo nao informa."""
    valores = [float(v) for v in getattr(ds, "PixelSpacing", None) or []]
    return (valores[0], valores[1]) if len(valores) == 2 and min(valores) > 0 else None


def escala_da_serie(ds: Dataset) -> Escala:
    """A mesma regra da Estacao (frontend/src/lib/estacao/calibracao.ts)."""
    mm = buscar_calibracao(str(getattr(ds, "SeriesInstanceUID", ""))) if buscar_calibracao is not None else None
    if not mm:
        return Escala()
    pixel = pixel_do_arquivo(ds)
    return Escala(fator=mm / pixel[1], calibrada=True) if pixel else Escala(pixel_mm=mm, calibrada=True)


def gravar_na_escala(ds: Dataset, escala: Escala) -> None:
    """Para COPIAS de um corte (RDX-069): a serie nova nao tem registro de
    calibracao, entao a escala calibrada vai no proprio arquivo dela. Os pixels
    e a serie original nao mudam."""
    if escala.pixel_mm:
        ds.PixelSpacing = [round(escala.pixel_mm, 6)] * 2
    elif math.isclose(escala.fator, 1.0, rel_tol=1e-9):
        return
    else:
        for campo in ("PixelSpacing", "ImagePositionPatient"):
            if getattr(ds, campo, None):
                setattr(ds, campo, [round(float(v) * escala.fator, 6) for v in getattr(ds, campo)])
        for campo in ("SliceThickness", "SpacingBetweenSlices", "SliceLocation"):
            if getattr(ds, campo, None):
                setattr(ds, campo, round(float(getattr(ds, campo)) * escala.fator, 6))
    nota = f"Escala calibrada pelo curador: pixel de {float(ds.PixelSpacing[1]):g} mm."
    ds.DerivationDescription = f"{str(getattr(ds, 'DerivationDescription', '') or '')[:1023 - len(nota)]} {nota}".strip()


def _conta_para_frente(passo: np.ndarray, orientacao) -> bool:
    if abs(passo[2]) > 0.05 * float(np.linalg.norm(passo)) or not orientacao:
        return bool(passo[2] >= 0)
    linha, coluna = np.array(orientacao, float).reshape(2, 3)
    return bool(np.dot(np.cross(linha, coluna), passo) >= 0)


def de_baixo_para_cima(ids: list[str]) -> tuple[list[str], Dataset, Dataset]:
    """Os cortes na ordem em que as telas os numeram e os cabecalhos do primeiro e
    do ultimo. Corte 1 = z mais baixo; na serie adquirida em coronal ou sagital, em
    que a altura quase nao muda, vale a direcao linha x coluna da imagem (RDX-075).
    A mesma regra da Estacao (contaParaFrente, em contagem.ts). O Orthanc pode devolver
    ao contrario."""
    primeiro, ultimo = ler_corte(ids[0], so_cabecalho=True), ler_corte(ids[-1], so_cabecalho=True)
    z0, z1 = (getattr(c, "ImagePositionPatient", None) for c in (primeiro, ultimo))
    if z0 and z1 and not _conta_para_frente(np.array(z1, float) - np.array(z0, float), getattr(primeiro, "ImageOrientationPatient", None)):
        return ids[::-1], ultimo, primeiro
    return ids, primeiro, ultimo


def geometria(orthanc_id_do_exame: str) -> Geometria:
    """Descobre a serie do exame, a ordem dos cortes e as medidas."""
    serie = orthanc_client.obter_detalhes_instancia(orthanc_id_do_exame)["ParentSeries"]
    ids = orthanc_client.listar_cortes_ordenados(serie)
    if len(ids) < MIN_CORTES:
        raise NaoETomografia("Esta imagem não é uma tomografia (a reconstrução precisa de uma série de cortes).")
    if str(getattr(ler_corte(ids[0], so_cabecalho=True), "Modality", "")).upper() != "CT":
        raise NaoETomografia("Esta imagem não é uma tomografia (modalidade diferente de CT).")
    ids, primeiro, ultimo = de_baixo_para_cima(ids)
    z0, z1 = float(primeiro.ImagePositionPatient[2]), float(ultimo.ImagePositionPatient[2])
    dz = (z1 - z0) / (len(ids) - 1)
    if dz <= 0:
        raise NaoETomografia("Os cortes desta tomografia não têm posições diferentes.")
    escala = escala_da_serie(primeiro)
    fator = escala.fator
    dy, dx = pixel_do_arquivo(primeiro) or (escala.pixel_mm or 1.0,) * 2
    calibrado: bool | None = None
    if buscar_calibracao is not None:
        uid = str(getattr(primeiro, "SeriesInstanceUID", ""))
        calibrado = escala_conferida(uid) if escala.calibrada else None if _origem_conferida(primeiro) else False
    return Geometria(ids=ids, linhas=int(primeiro.Rows), colunas=int(primeiro.Columns),
                     espacamento=(dz * fator, dy * fator, dx * fator), z_inicial=z0 * fator, primeiro=primeiro,
                     escala=escala, calibrado=calibrado)


def corte_axial_mip(g: Geometria, altura_mm: float, espessura_mm: float) -> np.ndarray:
    """Corte axial na altura pedida (mm a partir do 1o corte). Com
    espessura, a projecao de maxima intensidade (MIP) da faixa: a arcada
    inteira aparece mesmo que os dentes nao estejam todos no mesmo plano."""
    dz = g.espacamento[0]
    centro = int(round(altura_mm / dz))
    meia = max(0, int(round(espessura_mm / 2 / dz)))
    k0, k1 = max(0, centro - meia), min(len(g.ids) - 1, centro + meia)
    if k0 > k1:
        raise ValueError("Altura fora da tomografia.")
    saida = None
    for k in range(k0, k1 + 1):
        ds = ler_corte(g.ids[k])
        slope = float(getattr(ds, "RescaleSlope", 1) or 1)
        intercept = float(getattr(ds, "RescaleIntercept", 0) or 0)
        fatia = ds.pixel_array.astype(np.float32) * slope + intercept
        saida = fatia if saida is None else np.maximum(saida, fatia)
    if saida is None:
        raise ValueError("Altura fora da tomografia.")
    return saida


def carregar_volume(g: Geometria, recorte: tuple[int, int, int, int]) -> Volume:
    """
    A janela `recorte` (linha0, linha1, col0, col1) de todos os cortes. Sai do
    ultimo exame lido, quando cabe na memoria; senao le os cortes UM A UM e
    guarda so a janela. Confere orientacao axial, tamanho e espacamento regular
    de cada corte.
    """
    l0, l1, c0, c1 = max(0, recorte[0]), min(g.linhas, recorte[1]), max(0, recorte[2]), min(g.colunas, recorte[3])
    if (l1 - l0) < 2 or (c1 - c0) < 2:
        raise ValueError("A curva ficou fora da tomografia.")
    if len(g.ids) * (l1 - l0) * (c1 - c0) > LIMITE_VOXELS:
        raise ValueError("A região da arcada é grande demais para reconstruir de uma vez (limite de memória do servidor).")
    inteiro = _ULTIMO_EXAME.ler(g)
    dados = inteiro[:, l0:l1, c0:c1] if inteiro is not None else _ler_cortes(g, l0, l1, c0, c1)
    return Volume(dados=dados, espacamento=g.espacamento)


class _NaoCabe(Exception):
    """A densidade tem casas decimais e, assim, o exame passa do limite da memoria."""


def _ler_cortes(g: Geometria, l0: int, l1: int, c0: int, c1: int, limite_bytes: int | None = None) -> np.ndarray:
    dz = g.espacamento[0]
    dados = np.empty((len(g.ids), l1 - l0, c1 - c0), dtype=np.int16)
    for k, oid in enumerate(g.ids):
        ds = ler_corte(oid)
        orient = np.array([float(v) for v in ds.ImageOrientationPatient])
        if np.max(np.abs(orient - np.array([1, 0, 0, 0, 1, 0]))) > 0.05:
            raise ValueError("Só tomografias com cortes axiais são aceitas (orientação diferente nesta série).")
        if int(ds.Rows) != g.linhas or int(ds.Columns) != g.colunas:
            raise ValueError("Os cortes têm tamanhos diferentes.")
        if abs(float(ds.ImagePositionPatient[2]) * g.escala.fator - (g.z_inicial + k * dz)) > 0.1 * dz + 1e-6:
            raise ValueError("Os cortes têm espaçamento irregular; a reconstrução precisa de cortes igualmente espaçados.")
        slope = float(getattr(ds, "RescaleSlope", 1) or 1)
        intercept = float(getattr(ds, "RescaleIntercept", 0) or 0)
        fatia = ds.pixel_array[l0:l1, c0:c1].astype(np.float32) * slope + intercept
        if dados.dtype == np.int16 and (not (slope.is_integer() and intercept.is_integer())
                                         or fatia.min() < -32768 or fatia.max() > 32767):
            if limite_bytes is not None and dados.nbytes * 2 > limite_bytes:
                raise _NaoCabe
            dados = dados.astype(np.float32)
        dados[k] = fatia
    return dados


# O ULTIMO EXAME, JA LIDO (N2-09 / RDX-026, 23/12/2026): o volume com filtro de
# densidade lia a serie inteira a cada chamada (9 a 16 s). Fica um exame so, ate
# LIMITE_EXAME_BYTES, e sai sozinho depois de EXAME_VALE_S sem uso. Nenhum caminho do
# Radix regrava um corte de tomografia com os mesmos identificadores, entao a copia
# nao envelhece. Exame maior que o limite continua sendo lido a cada chamada.
LIMITE_EXAME_BYTES = 400 * 1024 * 1024
EXAME_VALE_S = 600


class _UltimoExame:
    def __init__(self) -> None:
        self.trava = threading.Lock()
        self.chave: tuple[str, ...] = ()
        self.dados: np.ndarray | None = None  # None com chave: este exame nao cabe
        self.relogio: threading.Timer | None = None

    def esquecer(self) -> None:
        with self.trava:
            self._soltar()

    def _soltar(self) -> None:
        if self.relogio is not None:
            self.relogio.cancel()
        self.chave, self.dados, self.relogio = (), None, None

    def _marcar_validade(self) -> None:
        def vencer() -> None:
            with self.trava:
                if self.relogio is relogio:  # nao foi usado de novo nesse meio tempo
                    self._soltar()

        if self.relogio is not None:
            self.relogio.cancel()
        relogio = threading.Timer(EXAME_VALE_S, vencer)
        relogio.daemon = True
        self.relogio = relogio
        relogio.start()

    def ler(self, g: Geometria, *, so_se_ja_lido: bool = False) -> np.ndarray | None:
        """O exame inteiro, so para leitura; None quando nao cabe na memoria."""
        if len(g.ids) * g.linhas * g.colunas * np.dtype(np.int16).itemsize > LIMITE_EXAME_BYTES:
            return None
        chave = tuple(g.ids)
        with self.trava:  # dois pedidos do mesmo exame: o segundo espera, em vez de ler de novo
            if self.chave != chave:
                if so_se_ja_lido:
                    return None
                self._soltar()
                try:
                    dados = _ler_cortes(g, 0, g.linhas, 0, g.colunas, LIMITE_EXAME_BYTES)
                    dados.setflags(write=False)
                    self.dados = dados
                except _NaoCabe:
                    pass
                self.chave = chave
            if self.dados is not None:
                self._marcar_validade()
            return self.dados


_ULTIMO_EXAME = _UltimoExame()


# --------------------------------------------------------------------- planos
# MARCAR LESAO NO CORTE (pedido do Luciano, 23/11/2026, "opcao 1"): a imagem
# de UM corte de cada plano, para o curador desenhar por cima, como nas
# radiografias. Em tons de cinza (8 bits), na proporcao REAL (pixels
# quadrados em mm) e, no sagital e no coronal, com o alto da cabeca em cima.
PLANOS = ("axial", "sagital", "coronal")

_VOLUME_LOCK = threading.Lock()
_VOLUME_CACHE: dict[str, np.ndarray] = {}  # so o ULTIMO exame (memoria)


def _janela_8bits(valores: np.ndarray, baixo: float, alto: float) -> np.ndarray:
    return np.clip((valores - baixo) / max(alto - baixo, 1.0) * 255, 0, 255).astype(np.uint8)


def _hu(ds: Dataset) -> np.ndarray:
    slope = float(getattr(ds, "RescaleSlope", 1) or 1)
    intercept = float(getattr(ds, "RescaleIntercept", 0) or 0)
    return ds.pixel_array.astype(np.float32) * slope + intercept


def escala_de_amostra(amostra: np.ndarray) -> tuple[float, float, bool]:
    """Descobre a escala do exame a partir de uma AMOSTRA dos seus valores.

    MESMA REGRA do frontend (lib/estacao/escala.ts) e do OHIF. Muitas
    tomografias odontológicas (TCFC) NÃO vêm em Hounsfield (HU): vêm em 0..4095
    ou outra escala do aparelho. Os limiares de densidade são pensados em HU.
    Esta função acha, no próprio exame, o AR (valor mais baixo ~ -1000 HU) e o
    PICO DAS PARTES MOLES (~40 HU) e devolve o mapa linear:

        valor_do_exame = b + a * HU          (logo  HU = (valor - b) / a)

    Devolve (a, b, em_hu). `em_hu=True` quando o exame já está em HU (a=1, b=0).
    Função PURA (sem Orthanc), para ser testável. P1-02 (22/12/2026): antes o
    filtro comparava o valor cru do aparelho direto contra o limiar em HU, o que
    deixava passar partes moles (ex.: 1131 do aparelho ≈ 144 HU era comparado
    como 1131 contra a faixa 300..3071)."""
    ordenada = np.sort(amostra.ravel())
    n = ordenada.size
    if n < 10:
        return 1.0, 0.0, True

    def pct(p: float) -> float:
        return float(ordenada[min(n - 1, int(p * n))])

    ar = pct(0.02)
    topo = pct(0.995)
    if not (topo > ar):
        return 1.0, 0.0, True
    if ar <= -500:  # já parece HU (o ar do exame perto de -1000)
        return 1.0, 0.0, True
    # pico das partes moles: o ponto mais alto do histograma suavizado acima do ar
    num_faixas = 200
    largura = (topo - ar) / num_faixas
    ks = np.floor((ordenada - ar) / largura).astype(int)
    dentro = (ks >= 0) & (ks < num_faixas)
    hist = np.bincount(ks[dentro], minlength=num_faixas)[:num_faixas]
    melhor = -1.0
    pico = 0.0
    for k in range(int(np.ceil(num_faixas * 0.1)), num_faixas):
        soma = float(hist[max(0, k - 2):min(num_faixas, k + 3)].sum())
        if soma > melhor:
            melhor = soma
            pico = ar + (k + 0.5) * largura
    a = (pico - ar) / 1040.0
    if a > 0:
        return a, ar + 1000.0 * a, False
    return 1.0, 0.0, True


def escala_do_exame(g: Geometria) -> tuple[float, float, bool]:
    """A escala (a, b, em_hu) do exame, amostrando cortes ao longo do volume —
    como `volume_cinza`. Converte limiares em HU para a escala do exame com
    b + a*HU. Ergue ValueError se o exame não puder ser lido."""
    passo = max(1, len(g.ids) // 12)
    lido = _ULTIMO_EXAME.ler(g, so_se_ja_lido=True)
    # float32 como na leitura direta: com inteiros o arredondamento muda a escala
    amostra = lido[::passo].astype(np.float32).ravel() if lido is not None else np.concatenate([_hu(ler_corte(oid)).ravel() for oid in g.ids[::passo]])
    return escala_de_amostra(amostra)


def volume_cinza(g: Geometria) -> np.ndarray:
    """O exame inteiro em 8 bits [corte, linha, coluna], guardado na memoria
    para o ultimo exame aberto (o sagital e o coronal precisam de todos os
    cortes). A janela vem dos percentis 1 e 99,7 de cortes de amostra."""
    if len(g.ids) * g.linhas * g.colunas > LIMITE_VOXELS:
        raise ValueError("Tomografia grande demais para montar os planos sagital e coronal neste servidor.")
    chave = g.ids[0]
    with _VOLUME_LOCK:
        if chave in _VOLUME_CACHE:
            return _VOLUME_CACHE[chave]
        amostra = np.concatenate([_hu(ler_corte(oid)).ravel() for oid in g.ids[:: max(1, len(g.ids) // 12)]])
        baixo, alto = (float(v) for v in np.percentile(amostra, [1, 99.7]))
        vol = np.empty((len(g.ids), g.linhas, g.colunas), dtype=np.uint8)
        for k, oid in enumerate(g.ids):
            vol[k] = _janela_8bits(_hu(ler_corte(oid)), baixo, alto)
        _VOLUME_CACHE.clear()
        _VOLUME_CACHE[chave] = vol
        return vol


_PREPARO: threading.Thread | None = None


def volume_na_memoria(g: Geometria) -> np.ndarray | None:
    """O volume em 8 bits, se ja estiver pronto na memoria (sem montar)."""
    with _VOLUME_LOCK:
        return _VOLUME_CACHE.get(g.ids[0])


def preparar_volume(g: Geometria) -> None:
    """Monta o volume em 8 bits em SEGUNDO PLANO (23/11/2026): enquanto isso
    as telas seguem pelo caminho lento; pronto, o corte sai da memoria."""
    global _PREPARO
    if len(g.ids) * g.linhas * g.colunas > LIMITE_VOXELS or volume_na_memoria(g) is not None:
        return
    if _PREPARO is not None and _PREPARO.is_alive():
        return

    def montar() -> None:
        try:
            volume_cinza(g)
        except Exception:  # noqa: BLE001 - so desempenho; o caminho lento continua valendo
            _log.warning("Nao foi possivel preparar o volume da tomografia na memoria", exc_info=True)

    _PREPARO = threading.Thread(target=montar, name="radix-volume-tomografia", daemon=True)
    _PREPARO.start()


def aguardar_preparo(tempo: float = 30.0) -> None:
    """(testes) espera o volume em segundo plano ficar pronto"""
    if _PREPARO is not None:
        _PREPARO.join(tempo)


def limpar_volume() -> None:
    aguardar_preparo()
    with _VOLUME_LOCK:
        _VOLUME_CACHE.clear()
    _ULTIMO_EXAME.esquecer()


def axial_da_memoria(g: Geometria, altura_mm: float, espessura_mm: float) -> np.ndarray | None:
    """Corte axial (MIP da faixa) direto do volume em 8 bits, se pronto."""
    vol = volume_na_memoria(g)
    if vol is None:
        return None
    dz = g.espacamento[0]
    centro = int(round(altura_mm / dz))
    meia = max(0, int(round(espessura_mm / 2 / dz)))
    k0, k1 = max(0, centro - meia), min(len(g.ids) - 1, centro + meia)
    if k0 > k1:
        raise ValueError("Altura fora da tomografia.")
    return np.ascontiguousarray(vol[k0:k1 + 1].max(axis=0))


def total_no_plano(g: Geometria, plano: str) -> int:
    return {"axial": len(g.ids), "sagital": g.colunas, "coronal": g.linhas}[plano]


def imagem_do_plano(g: Geometria, plano: str, indice: int) -> np.ndarray:
    """Um corte do plano pedido, em 8 bits e pixels quadrados (mm)."""
    if plano not in PLANOS:
        raise ValueError("Plano desconhecido (use axial, sagital ou coronal).")
    if not 0 <= indice < total_no_plano(g, plano):
        raise ValueError("Corte fora da tomografia.")
    dz, dy, dx = g.espacamento
    if plano == "axial":
        fatia = _hu(ler_corte(g.ids[indice]))
        baixo, alto = (float(v) for v in np.percentile(fatia, [1, 99.7]))
        img, larg_mm, alt_mm = _janela_8bits(fatia, baixo, alto), g.colunas * dx, g.linhas * dy
    else:
        vol = volume_cinza(g)
        if plano == "sagital":
            img, larg_mm = vol[::-1, :, indice], g.linhas * dy
        else:
            img, larg_mm = vol[::-1, indice, :], g.colunas * dx
        alt_mm = len(g.ids) * dz
    pixel = min(dx, dy, dz) if plano != "axial" else min(dx, dy)
    tamanho = (max(1, round(larg_mm / pixel)), max(1, round(alt_mm / pixel)))
    if (img.shape[1], img.shape[0]) == tamanho:
        return np.ascontiguousarray(img)
    return np.array(Image.fromarray(np.ascontiguousarray(img)).resize(tamanho, Image.Resampling.BILINEAR))
