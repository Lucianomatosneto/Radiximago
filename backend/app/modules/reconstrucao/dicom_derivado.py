"""
Grava a panoramica reconstruida e os cortes transversais como DICOM
(pedido do Luciano, 23/11/2026).

- Mesmo ESTUDO da tomografia (StudyInstanceUID e dados do paciente ja
  anonimizados sao copiados do corte de origem); SERIES NOVAS, com UIDs
  novos, para nao misturar com a tomografia original (que nao e alterada).
- SOP "Secondary Capture" (imagem derivada), modalidade "OT" (outra) -
  NAO "PX": nao e uma radiografia panoramica, e uma reconstrucao.
- ImageType DERIVED/SECONDARY; DerivationDescription com os parametros;
  ReferencedSeriesSequence aponta a serie de origem (rastreabilidade).
- PixelSpacing = tamanho do pixel em mm: a regua e o "tamanho real" do
  visualizador funcionam.
- Pixel em 16 bits com sinal, nos mesmos valores da tomografia; a janela
  inicial (WindowCenter/Width) vem dos percentis 1-99,5 da propria imagem.
- Imagem em COR (canal mandibular desenhado, 23/11/2026): RGB 8 bits, ja
  com a janela aplicada (sem WindowCenter/Width nem Rescale).
"""

from __future__ import annotations

import io

import numpy as np
from pydicom.dataset import Dataset, FileDataset, FileMetaDataset
from pydicom.sequence import Sequence
from pydicom.uid import ExplicitVRLittleEndian, SecondaryCaptureImageStorage, generate_uid

from app.core.dia_no_brasil import agora_no_brasil

# dados do paciente e do estudo copiados do corte de origem (ja anonimizado)
CAMPOS_DO_ESTUDO = (
    "PatientName", "PatientID", "PatientBirthDate", "PatientSex", "PatientAge",
    "PatientIdentityRemoved", "DeidentificationMethod",
    "StudyInstanceUID", "StudyDate", "StudyTime", "StudyID", "AccessionNumber",
    "ReferringPhysicianName", "StudyDescription", "InstitutionName",
)


def _janela(img: np.ndarray) -> tuple[float, float]:
    baixo, alto = np.percentile(img, [1, 99.5])
    largura = max(float(alto - baixo), 1.0)
    return float(baixo + largura / 2), largura


def gerar_instancia(
    origem: Dataset,
    imagem: np.ndarray,
    tamanho_pixel_mm: float,
    serie_uid: str,
    numero_serie: int,
    descricao_serie: str,
    numero_instancia: int,
    descricao_derivacao: str,
    comentario: str = "",
    estudo_uid: str | None = None,
    lados: tuple[str, str] | None = None,
) -> bytes:
    """Um arquivo DICOM (bytes) com a imagem 2D derivada. Com `estudo_uid`,
    vai para o estudo PRIVADO da pasta pessoal (01/12/2026)."""
    agora = agora_no_brasil()
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = SecondaryCaptureImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset("derivada.dcm", {}, file_meta=meta, preamble=b"\0" * 128)
    for campo in CAMPOS_DO_ESTUDO:
        if campo in origem:
            setattr(ds, campo, origem[campo].value)
    if estudo_uid:
        _estudo_da_pasta(ds, estudo_uid)
    ds.SOPClassUID = SecondaryCaptureImageStorage
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.SeriesInstanceUID = serie_uid
    ds.SeriesNumber = numero_serie
    ds.InstanceNumber = numero_instancia
    ds.SeriesDescription = descricao_serie
    ds.Modality = "OT"
    ds.ConversionType = "WSD"  # workstation (gerada por software)
    ds.ImageType = ["DERIVED", "SECONDARY", "RECONSTRUCAO"]
    ds.DerivationDescription = descricao_derivacao[:1024]
    if comentario:
        ds.ImageComments = comentario[:10240]
    ds.SeriesDate = ds.ContentDate = agora.strftime("%Y%m%d")
    ds.SeriesTime = ds.ContentTime = agora.strftime("%H%M%S")
    ds.BurnedInAnnotation = "NO"  # letra de lado nao identifica o paciente
    if lados:  # para onde crescem as colunas e as linhas (L = esquerda, R = direita, F = pes)
        ds.PatientOrientation = ["L" if lados[1] == "E" else "R", "F"]
    ref = Dataset()
    ref.SeriesInstanceUID = origem.SeriesInstanceUID
    ds.ReferencedSeriesSequence = Sequence([ref])
    ds.PixelSpacing = [round(float(tamanho_pixel_mm), 6)] * 2
    if imagem.ndim == 3:  # em cor (RGB 8 bits)
        rgb = np.ascontiguousarray(imagem, dtype=np.uint8)
        ds.Rows, ds.Columns = rgb.shape[:2]
        ds.SamplesPerPixel = 3
        ds.PhotometricInterpretation = "RGB"
        ds.PlanarConfiguration = 0
        ds.BitsAllocated, ds.BitsStored, ds.HighBit = 8, 8, 7
        ds.PixelRepresentation = 0
        ds.PixelData = rgb.tobytes()
    else:
        pixels = np.clip(np.rint(imagem), -32768, 32767).astype(np.int16)
        ds.Rows, ds.Columns = pixels.shape
        ds.SamplesPerPixel = 1
        ds.PhotometricInterpretation = "MONOCHROME2"
        ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, 16, 15
        ds.PixelRepresentation = 1
        ds.RescaleSlope, ds.RescaleIntercept, ds.RescaleType = 1, 0, "US"
        centro, largura = _janela(pixels)
        ds.WindowCenter, ds.WindowWidth = round(centro, 1), round(largura, 1)
        ds.PixelData = pixels.tobytes()
    saida = io.BytesIO()
    ds.save_as(saida, enforce_file_format=True)
    return saida.getvalue()


# --------------------------------------------------------------------- serie obliqua
# SERIE POR ANGULACAO (30/11/2026, Estacao de trabalho etapa 1b). Diferente
# da panoramica (imagem 2D sem posicao no espaco), cada corte obliquo e uma
# imagem de TOMOGRAFIA REFORMATADA: guarda a posicao (ImagePositionPatient)
# e a orientacao (ImageOrientationPatient) no espaco do paciente, no mesmo
# referencial da tomografia (FrameOfReferenceUID). Assim o OHIF e a propria
# Estacao montam a serie nova como VOLUME (MPR e 3D tambem nela).
# Padrao DICOM para isso: "CT Image Storage" com ImageType
# DERIVED\SECONDARY\REFORMATTED (imagem derivada, nao adquirida).
CAMPOS_DA_TOMOGRAFIA = ("FrameOfReferenceUID", "PositionReferenceIndicator", "PatientPosition", "KVP", "BodyPartExamined")


def gerar_instancia_reformatada(
    origem: Dataset,
    imagem: np.ndarray,
    posicao_mm,
    orientacao,
    tamanho_pixel_mm: float,
    espessura_mm: float,
    intervalo_mm: float,
    janela: tuple[float, float],
    serie_uid: str,
    numero_serie: int,
    descricao_serie: str,
    numero_instancia: int,
    descricao_derivacao: str,
    comentario: str = "",
    estudo_uid: str | None = None,
) -> bytes:
    """Um corte obliquo (bytes DICOM) com posicao e orientacao no espaco.
    `estudo_uid`: grava num estudo PRIVADO (pasta do usuario, 01/12/2026) em
    vez do estudo da tomografia."""
    from pydicom.uid import CTImageStorage

    agora = agora_no_brasil()
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = CTImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset("obliquo.dcm", {}, file_meta=meta, preamble=b"\0" * 128)
    for campo in CAMPOS_DO_ESTUDO + CAMPOS_DA_TOMOGRAFIA:
        if campo in origem:
            setattr(ds, campo, origem[campo].value)
    if "KVP" not in ds:
        ds.KVP = ""  # obrigatorio na tomografia (tipo 2), pode ficar vazio
    if estudo_uid:
        _estudo_da_pasta(ds, estudo_uid)
    ds.SOPClassUID = CTImageStorage
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.SeriesInstanceUID = serie_uid
    ds.SeriesNumber = numero_serie
    ds.InstanceNumber = numero_instancia
    ds.AcquisitionNumber = 1
    ds.SeriesDescription = descricao_serie[:64]
    ds.Modality = "CT"
    ds.ImageType = ["DERIVED", "SECONDARY", "REFORMATTED"]
    ds.DerivationDescription = descricao_derivacao[:1024]
    if comentario:
        ds.ImageComments = comentario[:10240]
    ds.SeriesDate = ds.ContentDate = agora.strftime("%Y%m%d")
    ds.SeriesTime = ds.ContentTime = agora.strftime("%H%M%S")
    ds.BurnedInAnnotation = "NO"
    ref = Dataset()
    ref.SeriesInstanceUID = origem.SeriesInstanceUID
    ds.ReferencedSeriesSequence = Sequence([ref])
    ds.ImagePositionPatient = [round(float(v), 4) for v in posicao_mm]
    ds.ImageOrientationPatient = [round(float(v), 6) for v in orientacao]
    ds.PixelSpacing = [round(float(tamanho_pixel_mm), 6)] * 2
    ds.SliceThickness = round(float(espessura_mm), 4)
    ds.SpacingBetweenSlices = round(float(intervalo_mm), 4)
    pixels = np.clip(np.rint(imagem), -32768, 32767).astype(np.int16)
    ds.Rows, ds.Columns = pixels.shape
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated, ds.BitsStored, ds.HighBit = 16, 16, 15
    ds.PixelRepresentation = 1
    ds.RescaleSlope, ds.RescaleIntercept, ds.RescaleType = 1, 0, "US"
    ds.WindowCenter, ds.WindowWidth = round(janela[0], 1), round(janela[1], 1)
    ds.PixelData = pixels.tobytes()
    saida = io.BytesIO()
    ds.save_as(saida, enforce_file_format=True)
    return saida.getvalue()


def janela_da_serie(imagem_central: np.ndarray) -> tuple[float, float]:
    """a MESMA janela inicial para todos os cortes (a do corte do meio)"""
    return _janela(imagem_central)


# --------------------------------------------------------------------- pasta do usuario
# PASTA DO USUARIO (01/12/2026): o que cada pessoa gera na Estacao (series por
# angulacao, aquisicoes em rotacao do 3D) vai para um estudo PRIVADO dela -
# mesmo paciente (ja anonimizado), outro StudyInstanceUID. A portaria das
# imagens so deixa o dono abrir (visualizador_router._uids_permitidos).
def _estudo_da_pasta(ds: Dataset, estudo_uid: str) -> None:
    ds.StudyInstanceUID = estudo_uid
    ds.StudyDescription = "RADIX - Pasta pessoal (derivadas)"
    ds.StudyID = "PASTA"


def gerar_instancia_colorida(
    origem: Dataset,
    imagem_rgb: np.ndarray,
    serie_uid: str,
    numero_serie: int,
    descricao_serie: str,
    numero_instancia: int,
    descricao_derivacao: str,
    comentario: str,
    estudo_uid: str,
) -> bytes:
    """Uma imagem COLORIDA (foto do 3D) como DICOM Secondary Capture RGB, na pasta."""
    agora = agora_no_brasil()
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = SecondaryCaptureImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset("rotacao.dcm", {}, file_meta=meta, preamble=b"\0" * 128)
    for campo in CAMPOS_DO_ESTUDO:
        if campo in origem:
            setattr(ds, campo, origem[campo].value)
    _estudo_da_pasta(ds, estudo_uid)
    ds.SOPClassUID = SecondaryCaptureImageStorage
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.SeriesInstanceUID = serie_uid
    ds.SeriesNumber = numero_serie
    ds.InstanceNumber = numero_instancia
    ds.SeriesDescription = descricao_serie[:64]
    ds.Modality = "OT"
    ds.ConversionType = "WSD"
    ds.ImageType = ["DERIVED", "SECONDARY", "RENDERIZACAO_3D"]
    ds.DerivationDescription = descricao_derivacao[:1024]
    ds.ImageComments = comentario[:10240]
    ds.SeriesDate = ds.ContentDate = agora.strftime("%Y%m%d")
    ds.SeriesTime = ds.ContentTime = agora.strftime("%H%M%S")
    ds.BurnedInAnnotation = "NO"
    ref = Dataset()
    ref.SeriesInstanceUID = origem.SeriesInstanceUID
    ds.ReferencedSeriesSequence = Sequence([ref])
    pixels = np.ascontiguousarray(imagem_rgb[..., :3], dtype=np.uint8)
    ds.Rows, ds.Columns = pixels.shape[:2]
    ds.SamplesPerPixel = 3
    ds.PhotometricInterpretation = "RGB"
    ds.PlanarConfiguration = 0
    ds.BitsAllocated, ds.BitsStored, ds.HighBit = 8, 8, 7
    ds.PixelRepresentation = 0
    ds.PixelData = pixels.tobytes()
    saida = io.BytesIO()
    ds.save_as(saida, enforce_file_format=True)
    return saida.getvalue()
