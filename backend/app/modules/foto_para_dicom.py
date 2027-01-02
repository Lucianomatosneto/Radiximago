"""
FOTO -> DICOM (etapa B, 08/11/2026).

O estudante (e o professor) podem enviar a foto de uma radiografia tirada
pela camera do celular, ou uma imagem JPG/PNG do computador. O Radix so
guarda imagens DICOM (o Orthanc e o visualizador OHIF trabalham com DICOM),
entao a foto vira um DICOM de "captura secundaria" (Secondary Capture,
PS3.3 A.8) antes de entrar no MESMO caminho de qualquer imagem: anonimizacao,
leitura de texto gravado na imagem, recorte da moldura e registro.

Cuidados com dados pessoais:
- os METADADOS da foto (EXIF: data, aparelho, localizacao/GPS) sao
  descartados - so os pixels sao copiados para o DICOM novo;
- o DICOM novo nasce sem nenhum dado de paciente ("ANONIMO") e com
  identificadores (UIDs) sorteados;
- texto VISIVEL na propria foto (por exemplo, o nome escrito no filme) e
  tratado pela leitura de texto da entrada e conferido pelo curador.
"""

from __future__ import annotations

import io
import logging
from datetime import datetime

import numpy as np
from PIL import ExifTags, Image, UnidentifiedImageError
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.uid import UID, ExplicitVRLittleEndian, generate_uid

from app.core.dia_no_brasil import agora_no_brasil

logger = logging.getLogger(__name__)

SECONDARY_CAPTURE = "1.2.840.10008.5.1.4.1.1.7"
FORMATOS_ACEITOS = {"JPEG", "PNG", "WEBP"}
# radiografia fotografada: mais que 40 megapixels e desnecessario e pesa
MAX_PIXELS = 40_000_000
MAX_LADO_GUARDADO = 4096
# orientacao gravada na foto (EXIF) -> o que fazer para ela ficar em pe; 1 e a foto ja em pe
GIROS = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}


class FotoInvalida(ValueError):
    """A imagem nao pode ser convertida (formato, tamanho ou arquivo corrompido)."""


def e_foto(conteudo: bytes) -> bool:
    """JPG, PNG ou WebP pela assinatura do arquivo (nao pelo nome)."""
    return (
        conteudo[:3] == b"\xff\xd8\xff"
        or conteudo[:8] == b"\x89PNG\r\n\x1a\n"
        or (conteudo[:4] == b"RIFF" and conteudo[8:12] == b"WEBP")
    )


def endireitar(imagem: Image.Image) -> Image.Image:
    """Gira conforme o celular gravou (EXIF). Sem orientacao que se consiga ler, a imagem fica como esta.

    RDX-371: le so a orientacao. O ImageOps.exif_transpose tambem regrava o EXIF, que aqui vai fora, e na Pillow 13.1
    isso da erro quando outra etiqueta esta danificada. Os pixels sao lidos ANTES: imagem corrompida continua dando erro."""
    imagem.load()
    try:
        orientacao = imagem.getexif().get(ExifTags.Base.Orientation)
    except Exception:  # noqa: BLE001 - os erros possiveis do EXIF danificado variam com a versao da Pillow
        logger.info("Foto com EXIF danificado: segue sem girar")
        return imagem
    giro = GIROS.get(orientacao) if isinstance(orientacao, int) else None
    return imagem if giro is None else imagem.transpose(giro)


def _em_8_bits(imagem: Image.Image) -> Image.Image:
    """RDX-377: PNG de 16 bits. O convert("L") da Pillow corta em 255, e a foto saia quase toda branca.
    Os tons sao divididos pela faixa em que o mais claro cabe (ate 4095 = 12 bits): a proporcao entre eles fica, mas imagem
    de 16 bits toda escura sai mais clara que no padrao do PNG. Por tabela: a conta direta gastava 1 GB com 40 megapixels."""
    if not imagem.mode.startswith("I"):
        return imagem
    tons = np.asarray(imagem)
    if tons.dtype != np.uint16:
        tons = np.clip(tons, 0, 65535).astype(np.uint16)
    bits = max(8, int(tons.max()).bit_length())
    tabela = np.minimum(np.arange(65536) * 255 / (2**bits - 1), 255).round().astype(np.uint8)
    return Image.fromarray(tabela[tons])


def converter(conteudo: bytes, agora: datetime | None = None, negatoscopio: bool = False) -> bytes:
    """Devolve os bytes de um arquivo DICOM com os pixels da foto, em tons de cinza."""
    try:
        with Image.open(io.BytesIO(conteudo)) as original:
            if original.format not in FORMATOS_ACEITOS:
                raise FotoInvalida("Formato de imagem nao aceito. Envie JPG, PNG ou DICOM.")
            if original.width * original.height > MAX_PIXELS:
                raise FotoInvalida("Imagem grande demais (mais de 40 megapixels).")
            # gira conforme o celular gravou (EXIF) e so DEPOIS descarta o EXIF
            imagem = _em_8_bits(endireitar(original)).convert("L")
    except FotoInvalida:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError) as erro:
        raise FotoInvalida("Arquivo de imagem corrompido ou nao reconhecido.") from erro
    imagem.thumbnail((MAX_LADO_GUARDADO, MAX_LADO_GUARDADO))

    agora = agora or agora_no_brasil()
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = UID(SECONDARY_CAPTURE)
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian

    ds = Dataset()
    ds.file_meta = meta
    ds.SOPClassUID = SECONDARY_CAPTURE
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.StudyInstanceUID = generate_uid()
    ds.SeriesInstanceUID = generate_uid()
    ds.PatientName = "ANONIMO"
    ds.PatientID = "ANONIMO"
    ds.Modality = "OT"
    ds.ConversionType = "WSD"  # estacao de trabalho / captura digital
    ds.SeriesDescription = "Foto de negatoscopio" if negatoscopio else "Foto enviada pelo Radix Imago"
    # sem PixelSpacing de proposito: a foto nao tem escala real (nenhuma
    # medida em milimetros pode ser feita nela)
    ds.ImageComments = "Foto convertida pelo Radix Imago. Sem escala real: nao medir em mm."
    ds.ContentDate = agora.strftime("%Y%m%d")
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.Rows, ds.Columns = imagem.height, imagem.width
    ds.BitsAllocated = 8
    ds.BitsStored = 8
    ds.HighBit = 7
    ds.PixelRepresentation = 0
    ds.PixelData = imagem.tobytes()

    saida = io.BytesIO()
    ds.save_as(saida, enforce_file_format=True)
    return saida.getvalue()
