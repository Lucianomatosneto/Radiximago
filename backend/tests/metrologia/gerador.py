"""
GERADOR DE OBJETOS DICOM SINTÉTICOS para os testes metrológicos (Fase M1).

Tudo aqui é gerado por código, sem nenhum dado de paciente. Cada objeto tem
DIMENSÕES CONHECIDAS, guardadas no dicionário "verdade" devolvido junto com o
arquivo, para que os testes comparem o que o sistema MEDE com o que foi
realmente DESENHADO.

Convenções DICOM usadas (iguais às do backend):
  - PixelSpacing / ImagerPixelSpacing = [entre linhas (vertical, y),
    entre colunas (horizontal, x)] em mm.
  - Volume axial: eixos [z, y, x] = (cortes, linhas, colunas); o backend lê
    PixelSpacing -> (dy, dx) e DERIVA dz de ImagePositionPatient[2]
    (reconstrucao/motor.py, reconstrucao/fonte.py). Por isso cada corte traz
    ImagePositionPatient coerente (z = z0 + k*dz).

Como a medida tem incerteza de discretização, a "verdade" guarda as
dimensões já em número inteiro de pixels/voxels (larg_px*sp_col etc.): assim
o teste pode exigir igualdade dentro de ±1 pixel/voxel sem ambiguidade de
arredondamento.
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass, field

import numpy as np
import pydicom
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

# SOP Class UIDs usados
DIGITAL_INTRAORAL = "1.2.840.10008.5.1.4.1.1.1.3"  # Digital Intra-Oral X-Ray Image Storage
CT_IMAGE = "1.2.840.10008.5.1.4.1.1.2"             # CT Image Storage

FUNDO = 0        # cinza do fundo (ar)
OBJETO = 2000    # cinza do objeto (claro)
LIMIAR = OBJETO // 2  # acima disto "é objeto", nos testes


def _instancia(
    pixels: np.ndarray,
    *,
    modality: str,
    sop_class: str,
    mono: str = "MONOCHROME2",
    **tags,
) -> bytes:
    """Monta UMA instância DICOM (sem compressão) a partir da matriz de pixels.

    `tags` extras (PixelSpacing, ImagePositionPatient, ...) são gravadas como
    atributos do dataset na ordem dada.
    """
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = sop_class
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset("sintetico.dcm", {}, file_meta=meta, preamble=b"\0" * 128)
    ds.SOPClassUID = sop_class
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.Modality = modality
    ds.ImageType = ["ORIGINAL", "PRIMARY"]
    ds.PhotometricInterpretation = mono
    ds.SamplesPerPixel = 1
    ds.Rows, ds.Columns = int(pixels.shape[0]), int(pixels.shape[1])
    bits = 16 if pixels.dtype == np.uint16 else 8
    ds.BitsAllocated = bits
    ds.BitsStored = bits
    ds.HighBit = bits - 1
    ds.PixelRepresentation = 0
    for chave, valor in tags.items():
        setattr(ds, chave, valor)
    ds.PixelData = np.ascontiguousarray(pixels).tobytes()
    saida = io.BytesIO()
    ds.save_as(saida, enforce_file_format=True)
    return saida.getvalue()


# ----------------------------------------------------------------- 2D: retângulo
def radiografia_retangulo(
    *,
    spacing: tuple[float, float] = (0.1, 0.1),
    ret_mm: tuple[float, float] = (5.0, 8.0),
    margem_px: int = 20,
    usar_imager: bool = False,
    mono: str = "MONOCHROME2",
) -> tuple[bytes, dict]:
    """Radiografia 2D com um retângulo claro de dimensões conhecidas.

    spacing = (entre linhas = vertical, entre colunas = horizontal) mm.
    ret_mm  = (largura = horizontal/x, altura = vertical/y) mm.
    usar_imager=True grava ImagerPixelSpacing no lugar de PixelSpacing (como
    chegam muitos sensores/placas, que trazem só a medida do detector).
    """
    sp_lin, sp_col = spacing
    larg_mm, alt_mm = ret_mm
    larg_px = int(round(larg_mm / sp_col))
    alt_px = int(round(alt_mm / sp_lin))
    cols = larg_px + 2 * margem_px
    rows = alt_px + 2 * margem_px
    img = np.full((rows, cols), FUNDO, dtype=np.uint16)
    x0, y0 = margem_px, margem_px
    img[y0:y0 + alt_px, x0:x0 + larg_px] = OBJETO
    campo = "ImagerPixelSpacing" if usar_imager else "PixelSpacing"
    arquivo = _instancia(
        img, modality="IO", sop_class=DIGITAL_INTRAORAL, mono=mono,
        **{campo: [float(sp_lin), float(sp_col)]},
    )
    verdade = {
        "campo": campo,
        "sp_lin": sp_lin, "sp_col": sp_col,
        "larg_px": larg_px, "alt_px": alt_px,
        "larg_mm": larg_px * sp_col, "alt_mm": alt_px * sp_lin,
        "caixa_px": (x0, y0, x0 + larg_px, y0 + alt_px),  # x0,y0,x1,y1 (x1/y1 exclusivos)
        "rows": rows, "cols": cols,
    }
    return arquivo, verdade


# ----------------------------------------------------------------- 2D: ângulo
def objeto_angulo(
    *,
    graus: float = 30.0,
    comprimento_mm: float = 12.0,
    spacing: tuple[float, float] = (0.1, 0.1),
    margem_px: int = 15,
) -> tuple[bytes, dict]:
    """Segmento claro saindo de um vértice, com ângulo FÍSICO conhecido em
    relação à horizontal. Como o pixel pode ser anisotrópico, o ângulo em
    pixels é diferente do ângulo em mm: a verdade guarda os dois extremos em
    pixels e o ângulo real, para o teste conferir que a conta correta (com o
    spacing) recupera o ângulo, e a conta ingênua (sem spacing) não.
    """
    sp_lin, sp_col = spacing
    rad = math.radians(graus)
    dx_mm = comprimento_mm * math.cos(rad)
    dy_mm = comprimento_mm * math.sin(rad)
    dx_px = int(round(dx_mm / sp_col))
    dy_px = int(round(dy_mm / sp_lin))
    cols = abs(dx_px) + 2 * margem_px
    rows = abs(dy_px) + 2 * margem_px
    img = np.full((rows, cols), FUNDO, dtype=np.uint16)
    # vértice no canto inferior esquerdo da área útil; sobe para a direita
    x0, y0 = margem_px, margem_px + abs(dy_px)
    x1, y1 = x0 + dx_px, y0 - dy_px
    _desenhar_linha(img, x0, y0, x1, y1, OBJETO)
    arquivo = _instancia(
        img, modality="IO", sop_class=DIGITAL_INTRAORAL,
        PixelSpacing=[float(sp_lin), float(sp_col)],
    )
    verdade = {
        "graus": graus, "sp_lin": sp_lin, "sp_col": sp_col,
        "vertice_px": (x0, y0), "ponta_px": (x1, y1),
        "dx_px": dx_px, "dy_px": dy_px,
    }
    return arquivo, verdade


def _desenhar_linha(img: np.ndarray, x0: int, y0: int, x1: int, y1: int, valor: int) -> None:
    """Linha grossa (3 px) entre dois pontos, em coordenadas de pixel."""
    n = max(abs(x1 - x0), abs(y1 - y0)) + 1
    xs = np.round(np.linspace(x0, x1, n)).astype(int)
    ys = np.round(np.linspace(y0, y1, n)).astype(int)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            xi = np.clip(xs + dx, 0, img.shape[1] - 1)
            yi = np.clip(ys + dy, 0, img.shape[0] - 1)
            img[yi, xi] = valor


# ----------------------------------------------------------------- 3D: volume
@dataclass
class Volume3D:
    """Série axial sintética: lista de instâncias DICOM (bytes) + verdade."""
    cortes: list[bytes]
    verdade: dict = field(default_factory=dict)

    def datasets(self) -> list[pydicom.Dataset]:
        return [pydicom.dcmread(io.BytesIO(b)) for b in self.cortes]


def _serie_axial(
    volume: np.ndarray,
    voxel: tuple[float, float, float],
    *,
    origem: tuple[float, float, float] = (0.0, 0.0, 0.0),
    orientacao: tuple[float, ...] = (1, 0, 0, 0, 1, 0),
) -> list[bytes]:
    """Grava um volume numpy [z, y, x] como série de cortes axiais.

    voxel = (dx, dy, dz) em mm (coluna, linha, entre cortes).
    Cada corte traz PixelSpacing=[dy,dx], SliceThickness/SpacingBetweenSlices=dz
    (para a anonimização e para arquivos realistas; o backend DERIVA dz do
    ImagePositionPatient, não dessas tags) e ImagePositionPatient coerente.
    """
    dx, dy, dz = voxel
    ox, oy, oz = origem
    serie_uid = generate_uid()
    frame_uid = generate_uid()
    cortes: list[bytes] = []
    for k in range(volume.shape[0]):
        cortes.append(_instancia(
            volume[k].astype(np.uint16),
            modality="CT", sop_class=CT_IMAGE,
            PixelSpacing=[float(dy), float(dx)],
            SliceThickness=float(dz),
            SpacingBetweenSlices=float(dz),
            ImageOrientationPatient=[float(v) for v in orientacao],
            ImagePositionPatient=[float(ox), float(oy), float(oz + k * dz)],
            SeriesInstanceUID=serie_uid,
            FrameOfReferenceUID=frame_uid,
            InstanceNumber=k + 1,
            RescaleSlope=1.0,
            RescaleIntercept=0.0,
        ))
    return cortes


def volume_paralelepipedo(
    *,
    dims_mm: tuple[float, float, float] = (10.0, 20.0, 30.0),
    voxel: tuple[float, float, float] = (0.3, 0.3, 0.3),
    margem_mm: float = 3.0,
) -> Volume3D:
    """Volume axial com um paralelepípedo claro de dimensões conhecidas.

    dims_mm = (X = largura, Y = profundidade, Z = altura) em mm.
    voxel   = (dx, dy, dz) em mm. Isotrópico: (0.3,0.3,0.3);
              anisotrópico: ex. (0.3,0.3,0.5).
    """
    lx, ly, lz = dims_mm
    dx, dy, dz = voxel
    nx_box = int(round(lx / dx))
    ny_box = int(round(ly / dy))
    nz_box = int(round(lz / dz))
    mx = int(round(margem_mm / dx))
    my = int(round(margem_mm / dy))
    mz = int(round(margem_mm / dz))
    nx, ny, nz = nx_box + 2 * mx, ny_box + 2 * my, nz_box + 2 * mz
    vol = np.full((nz, ny, nx), FUNDO, dtype=np.uint16)
    vol[mz:mz + nz_box, my:my + ny_box, mx:mx + nx_box] = OBJETO
    verdade = {
        "dims_mm": dims_mm, "voxel": voxel,
        "nx_box": nx_box, "ny_box": ny_box, "nz_box": nz_box,
        "lx_mm": nx_box * dx, "ly_mm": ny_box * dy, "lz_mm": nz_box * dz,
        "caixa_voxel": (mz, my, mx, mz + nz_box, my + ny_box, mx + nx_box),
        "centro_mm": ((mx + nx_box / 2) * dx, (my + ny_box / 2) * dy, (mz + nz_box / 2) * dz),
        "forma": (nz, ny, nx),
    }
    return Volume3D(_serie_axial(vol, voxel), verdade)


def volume_esfera(
    *,
    diametro_mm: float = 12.0,
    voxel: tuple[float, float, float] = (0.3, 0.3, 0.3),
    margem_mm: float = 3.0,
) -> Volume3D:
    """Volume axial com uma esfera clara de diâmetro conhecido.

    Fantasma ideal para o plano OBLÍQUO: o corte que passa pelo centro é um
    disco do mesmo diâmetro em qualquer ângulo, então a medida não depende da
    orientação do plano — isola a precisão da reformatação oblíqua.
    """
    dx, dy, dz = voxel
    raio = diametro_mm / 2.0
    nx = int(round((diametro_mm + 2 * margem_mm) / dx))
    ny = int(round((diametro_mm + 2 * margem_mm) / dy))
    nz = int(round((diametro_mm + 2 * margem_mm) / dz))
    cz, cy, cx = (nz - 1) / 2.0, (ny - 1) / 2.0, (nx - 1) / 2.0
    zz, yy, xx = np.ogrid[0:nz, 0:ny, 0:nx]
    dist2 = (((zz - cz) * dz) ** 2 + ((yy - cy) * dy) ** 2 + ((xx - cx) * dx) ** 2)
    vol = np.where(dist2 <= raio ** 2, OBJETO, FUNDO).astype(np.uint16)
    verdade = {
        "diametro_mm": diametro_mm, "voxel": voxel,
        "centro_mm": (cx * dx, cy * dy, cz * dz),
        "centro_voxel": (cz, cy, cx),
        "forma": (nz, ny, nx),
    }
    return Volume3D(_serie_axial(vol, voxel), verdade)


# ----------------------------------------------------------------- medidas (helpers de teste)
def extensao_px(mascara_1d: np.ndarray) -> int:
    """Número de posições marcadas entre a primeira e a última (inclusivas).

    É a "largura medida" de uma faixa clara ao longo de um eixo: conta os
    pixels do objeto de ponta a ponta (robusto a um furo no meio).
    """
    indices = np.flatnonzero(mascara_1d)
    if indices.size == 0:
        return 0
    return int(indices[-1] - indices[0] + 1)


def medir_caixa_2d(imagem: np.ndarray, limiar: float = LIMIAR) -> tuple[int, int]:
    """(largura_px, altura_px) da região clara de uma imagem 2D."""
    clara = imagem > limiar
    if not clara.any():
        return 0, 0
    larg = extensao_px(clara.any(axis=0))  # ao longo das colunas (x)
    alt = extensao_px(clara.any(axis=1))   # ao longo das linhas (y)
    return larg, alt
