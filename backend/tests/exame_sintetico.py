"""
EXAME SINTÉTICO DE TOMOGRAFIA — teste de aceite nº 1 do pacote WORKSTATION-2
(22/12/2026).

Gera um "exame" de TC ARTIFICIAL, sem paciente, com objetos de TAMANHO e
DENSIDADE (HU) conhecidos. Serve para validar, com valores sabidos de antemão:

  - volume (a esfera e o cilindro têm volume teórico exato);
  - distância e ângulo (as medidas podem ser conferidas contra o esperado);
  - numeração dos cortes (mesmo número = mesma imagem em todas as telas);
  - a marca "não calibrado" (há uma variante SEM tamanho de pixel).

O volume é matemática pura (numpy). Também há exportação para arquivos DICOM
(cortes axiais com cabeçalho correto) para carregar no Orthanc local e validar
as telas no navegador. NENHUMA imagem de paciente é usada.

Unidades: tudo em milímetros; o voxel é cúbico (ESP mm nos três eixos).
Eixos do volume: [z (axial, de baixo para cima), y (linhas), x (colunas)].
HU (Hounsfield): ar ≈ -1000, água = 0, osso denso acima de ~1000.
"""

from __future__ import annotations

import math
from copy import deepcopy
from dataclasses import dataclass

import numpy as np
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, generate_uid

from app.modules.segmentacao3d import FatiaPintada, GradeVolume

# ---------------------------------------------------------------- grade do exame
ESP = 0.5                 # mm por voxel nos três eixos (voxel cúbico)
NZ, NY, NX = 80, 120, 120  # 40 x 60 x 60 mm
HU_AR = -1000.0           # fundo (ar)

# Conversão DICOM: valor_guardado = (HU - intercept) / slope. Com slope=1 e
# intercept=-1000, o ar (-1000 HU) vira 0 guardado (uint16), e 1500 HU vira 2500.
SLOPE = 1.0
INTERCEPT = -1000.0


@dataclass(frozen=True)
class Esfera:
    cz: float
    cy: float
    cx: float
    raio: float
    hu: float

    @property
    def volume_mm3(self) -> float:
        return 4.0 / 3.0 * math.pi * self.raio ** 3


@dataclass(frozen=True)
class Cilindro:
    """Cilindro VERTICAL (eixo z)."""
    cy: float
    cx: float
    raio: float
    z0: float
    z1: float
    hu: float

    @property
    def volume_mm3(self) -> float:
        return math.pi * self.raio ** 2 * (self.z1 - self.z0)


# objetos de volume conhecido (longe um do outro, com margem das bordas)
ESFERA = Esfera(cz=20.0, cy=20.0, cx=20.0, raio=8.0, hu=1500.0)
# raio 8 mm (16 voxels) para o erro de discretização do disco ficar ≤ 2%
CILINDRO = Cilindro(cy=42.0, cx=44.0, raio=8.0, z0=10.0, z1=30.0, hu=1000.0)


# MARCAS ASSIMÉTRICAS (N2-06): dois cubinhos em extremos OPOSTOS de z, em cantos
# DIFERENTES do corte, para a direção da numeração ficar inequívoca no navegador.
# Na "base" (z baixo) a marca fica no canto superior-esquerdo; no "topo" (z alto),
# no canto inferior-direito. Assim, olhando um corte, sabe-se qual extremo é.
@dataclass(frozen=True)
class Marca:
    z0: float
    z1: float
    cy: float
    cx: float
    lado: float
    hu: float

    def indices_z(self) -> tuple[int, int]:
        return int(round(self.z0 / ESP)), int(round(self.z1 / ESP))


MARCA_BASE = Marca(z0=1.0, z1=3.0, cy=12.0, cx=12.0, lado=6.0, hu=2500.0)   # z baixo
MARCA_TOPO = Marca(z0=37.0, z1=39.0, cy=48.0, cx=48.0, lado=6.0, hu=2500.0)  # z alto


def grade() -> GradeVolume:
    """A grade de voxels do exame (igual à que o backend monta do DICOM)."""
    return GradeVolume(cortes=NZ, linhas=NY, colunas=NX, espacamento=(ESP, ESP, ESP))


def volume_hu() -> np.ndarray:
    """Volume [z, y, x] em HU: fundo de ar, com a esfera e o cilindro dentro."""
    dados = np.full((NZ, NY, NX), HU_AR, dtype=np.float32)
    zz, yy, xx = (np.mgrid[0:NZ, 0:NY, 0:NX].astype(np.float32)) * ESP
    dentro_esfera = (
        (zz - ESFERA.cz) ** 2 + (yy - ESFERA.cy) ** 2 + (xx - ESFERA.cx) ** 2
        <= ESFERA.raio ** 2
    )
    dados[dentro_esfera] = ESFERA.hu
    dentro_cil = (
        ((yy - CILINDRO.cy) ** 2 + (xx - CILINDRO.cx) ** 2 <= CILINDRO.raio ** 2)
        & (zz >= CILINDRO.z0) & (zz <= CILINDRO.z1)
    )
    dados[dentro_cil] = CILINDRO.hu
    for marca in (MARCA_BASE, MARCA_TOPO):
        m = marca.lado / 2.0
        cubo = (
            (np.abs(yy - marca.cy) <= m) & (np.abs(xx - marca.cx) <= m)
            & (zz >= marca.z0) & (zz <= marca.z1)
        )
        dados[cubo] = marca.hu
    return dados


def fatias_esfera() -> list[FatiaPintada]:
    """A esfera "pintada" corte a corte (discos axiais), como o curador faria.
    Serve para medir o volume pelo MESMO caminho do app (montar_volume)."""
    fatias: list[FatiaPintada] = []
    yy, xx = (np.mgrid[0:NY, 0:NX].astype(np.float32)) * ESP
    for z in range(NZ):
        zc = z * ESP
        dz = abs(zc - ESFERA.cz)
        if dz > ESFERA.raio:
            continue
        r_corte = math.sqrt(ESFERA.raio ** 2 - dz ** 2)  # raio do disco neste z
        disco = (yy - ESFERA.cy) ** 2 + (xx - ESFERA.cx) ** 2 <= r_corte ** 2
        if disco.any():
            fatias.append(FatiaPintada(plano="axial", corte=z, mascara=disco))
    return fatias


# ---------------------------------------------------------------- exportação DICOM
def _corte_dicom(
    z_indice: int,
    pixels_hu: np.ndarray,
    serie_uid: str,
    estudo_uid: str,
    frame_uid: str,
    *,
    com_escala: bool,
) -> Dataset:
    """Um corte axial como Dataset DICOM (CT), pronto para gravar/enviar."""
    ds = Dataset()
    ds.file_meta = FileMetaDataset()
    ds.file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds.file_meta.MediaStorageSOPClassUID = CTImageStorage
    sop = generate_uid()
    ds.file_meta.MediaStorageSOPInstanceUID = sop

    ds.SOPClassUID = CTImageStorage
    ds.SOPInstanceUID = sop
    ds.StudyInstanceUID = estudo_uid
    ds.SeriesInstanceUID = serie_uid
    ds.FrameOfReferenceUID = frame_uid
    ds.Modality = "CT"
    ds.PatientName = "SINTETICO^RADIX"
    ds.PatientID = "RADIX-SINTETICO"
    ds.InstanceNumber = z_indice + 1

    ds.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]  # axial
    # z cresce com o índice (de baixo para cima)
    ds.ImagePositionPatient = [0.0, 0.0, float(z_indice) * ESP]
    ds.SliceThickness = ESP
    if com_escala:
        ds.PixelSpacing = [ESP, ESP]  # [linha(y), coluna(x)]
    # com_escala=False: SEM PixelSpacing -> o app deve avisar "não calibrado"

    ds.Rows, ds.Columns = NY, NX
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 0  # uint16
    ds.RescaleSlope = SLOPE
    ds.RescaleIntercept = INTERCEPT

    guardado = np.clip((pixels_hu - INTERCEPT) / SLOPE, 0, 65535).astype(np.uint16)
    ds.PixelData = guardado.tobytes()
    return ds


def cortes_dicom(*, com_escala: bool = True) -> list[Dataset]:
    """O exame inteiro como lista de cortes axiais DICOM (do mais baixo ao mais
    alto). com_escala=False gera a variante SEM tamanho de pixel (escala errada),
    em que o app deve marcar as medidas como 'não calibrado'."""
    vol = volume_hu()
    serie_uid, estudo_uid, frame_uid = generate_uid(), generate_uid(), generate_uid()
    return [
        _corte_dicom(z, vol[z], serie_uid, estudo_uid, frame_uid, com_escala=com_escala)
        for z in range(NZ)
    ]


def cortes_coronais() -> list[Dataset]:
    """O mesmo exame, adquirido em CORONAL (RDX-075): um corte por linha do volume, com
    o alto do paciente em cima. A altura e a mesma em todos: z nao diz a ordem deles."""
    vol = volume_hu()
    cortes = cortes_dicom()[:1] * NY
    saida = []
    for y, base in enumerate(cortes):
        ds = deepcopy(base)
        ds.SOPInstanceUID = ds.file_meta.MediaStorageSOPInstanceUID = generate_uid()
        ds.InstanceNumber = y + 1
        ds.ImageOrientationPatient = [1, 0, 0, 0, 0, -1]
        ds.ImagePositionPatient = [0.0, y * ESP, (NZ - 1) * ESP]
        ds.Rows, ds.Columns = NZ, NX
        ds.PixelData = np.round((vol[::-1, y, :] - INTERCEPT) / SLOPE).astype(np.uint16).tobytes()
        saida.append(ds)
    return saida


def cortes_sagitais() -> list[Dataset]:
    """O mesmo exame, adquirido em SAGITAL (RDX-197): um corte por coluna do volume, com
    o alto do paciente em cima e a frente a esquerda."""
    vol = volume_hu()
    saida = []
    for x, base in enumerate(cortes_dicom()[:1] * NX):
        ds = deepcopy(base)
        ds.SOPInstanceUID = ds.file_meta.MediaStorageSOPInstanceUID = generate_uid()
        ds.InstanceNumber = x + 1
        ds.ImageOrientationPatient = [0, 1, 0, 0, 0, -1]
        ds.ImagePositionPatient = [x * ESP, 0.0, (NZ - 1) * ESP]
        ds.Rows, ds.Columns = NZ, NY
        ds.PixelData = np.round((vol[::-1, :, x] - INTERCEPT) / SLOPE).astype(np.uint16).tobytes()
        saida.append(ds)
    return saida


def cortes_inclinados(graus: float = 2.0) -> list[Dataset]:
    """O mesmo exame com a cabeca inclinada: os cortes seguem empilhados, fora do eixo z."""
    c, s = math.cos(math.radians(graus)), math.sin(math.radians(graus))
    cortes = cortes_dicom()
    for k, ds in enumerate(cortes):
        ds.ImageOrientationPatient = [1, 0, 0, 0, round(c, 9), round(s, 9)]
        ds.ImagePositionPatient = [0.0, round(-s * k * ESP, 9), round(c * k * ESP, 9)]
    return cortes


def salvar_dicom(pasta: str, *, com_escala: bool = True) -> list[str]:
    """Grava os cortes como arquivos .dcm numa pasta (para enviar ao Orthanc) e
    devolve os caminhos. Útil para validar as telas no navegador."""
    import os

    os.makedirs(pasta, exist_ok=True)
    caminhos = []
    for i, ds in enumerate(cortes_dicom(com_escala=com_escala)):
        caminho = os.path.join(pasta, f"corte_{i:03d}.dcm")
        ds.save_as(caminho, write_like_original=False)
        caminhos.append(caminho)
    return caminhos
