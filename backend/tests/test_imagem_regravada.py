"""RDX-376 e RDX-377: a imagem regravada leva so os pontos, 16 bits entra com os tons certos, e PNG corrompido e recusado."""

import io
import struct
import tracemalloc
import zlib

import numpy as np
import pydicom
import pytest
from fastapi import HTTPException
from PIL import Image, ImageCms
from PIL.PngImagePlugin import PngInfo

from app.modules import foto_para_dicom
from app.modules.anexos_curadoria import _regravar

MARCA = b"NOME-DO-PACIENTE"


def _com_tudo(formato: str) -> bytes:
    """Imagem artificial com a marca em cada lugar do arquivo que aceita texto."""
    exif = Image.Exif()
    exif[0x010E] = MARCA.decode()
    opcoes: dict = {"exif": exif, "xmp": b"<x>" + MARCA + b"</x>", "icc_profile": ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes() + MARCA}
    if formato == "JPEG":
        opcoes["comment"] = MARCA
    if formato == "PNG":
        opcoes["pnginfo"] = PngInfo()
        opcoes["pnginfo"].add_text("Author", MARCA.decode())
        opcoes["pnginfo"].add_itxt("XML:com.adobe.xmp", MARCA.decode())
    saida = io.BytesIO()
    Image.linear_gradient("L").convert("RGB").save(saida, formato, **opcoes)
    return saida.getvalue()


@pytest.mark.parametrize("formato", ["JPEG", "PNG", "WEBP"])
def test_nada_alem_dos_pontos_fica_no_arquivo(formato):
    original = _com_tudo(formato)
    assert original.count(MARCA) >= (1 if formato == "PNG" else 3)  # no PNG, parte vai comprimida
    anexo, foto = _regravar(original)[0], foto_para_dicom.converter(original)
    assert MARCA not in anexo and MARCA not in foto
    with Image.open(io.BytesIO(anexo)) as im:
        im.load()
        assert set(im.info) <= {"jfif", "jfif_version", "jfif_unit", "jfif_density", "loop", "background", "timestamp", "duration"}, im.info


@pytest.mark.parametrize("modo,transparente", [("P", 0), ("L", 0), ("RGB", (0, 0, 0))])
def test_a_transparencia_do_png_continua(modo, transparente):
    saida = io.BytesIO()
    Image.linear_gradient("L").convert(modo).save(saida, "PNG", transparency=transparente)
    with Image.open(saida) as antes, Image.open(io.BytesIO(_regravar(saida.getvalue())[0])) as depois:
        assert antes.convert("RGBA").tobytes() == depois.convert("RGBA").tobytes()
        assert depois.convert("RGBA").getchannel("A").getextrema() == (0, 255)


def _foto(tons: np.ndarray) -> np.ndarray:
    saida = io.BytesIO()
    Image.fromarray(tons).save(saida, "PNG")
    return pydicom.dcmread(io.BytesIO(foto_para_dicom.converter(saida.getvalue()))).pixel_array


@pytest.mark.parametrize("maximo", [4095, 65535])
def test_png_de_16_bits_entra_com_os_tons_proporcionais(maximo):
    tons = np.tile(np.linspace(0, maximo, 256), (40, 1))
    foto = _foto(tons.round().astype(np.uint16))
    assert np.abs(foto.astype(int) - np.arange(256)).max() <= 1


def test_png_de_8_bits_sai_identico_e_16_bits_todo_preto_tambem():
    tons = np.tile(np.arange(256, dtype=np.uint8), (40, 1))
    assert np.array_equal(_foto(tons), tons)
    assert not _foto(np.zeros((8, 8), np.uint16)).any()


def test_png_com_o_meio_corrompido_e_recusado_e_nao_da_erro_interno():
    saida = io.BytesIO()
    Image.effect_noise((300, 300), 90).save(saida, "PNG")
    bruto = bytearray(saida.getvalue())
    segundo = bruto.index(b"IDAT", bruto.index(b"IDAT") + 4)
    bruto[segundo:segundo + 4] = b"\x00\x01\x02\x03"
    with pytest.raises(foto_para_dicom.FotoInvalida):
        foto_para_dicom.converter(bytes(bruto))
    with pytest.raises(HTTPException) as erro:
        _regravar(bytes(bruto))
    assert erro.value.status_code == 422


def test_png_com_um_bloco_cortado_e_recusado_e_nao_da_erro_interno():
    saida = io.BytesIO()
    Image.new("L", (40, 40)).save(saida, "PNG")
    bruto, bloco = saida.getvalue(), b"pHYs\x01"  # devia ter 9 bytes
    onde = bruto.index(b"IDAT") - 4
    cortado = bruto[:onde] + struct.pack(">I", 1) + bloco + struct.pack(">I", zlib.crc32(bloco)) + bruto[onde:]
    with pytest.raises(foto_para_dicom.FotoInvalida):
        foto_para_dicom.converter(cortado)


def test_16_bits_gasta_pouca_memoria():
    imagem = Image.fromarray(np.full((2000, 2000), 4095, np.uint16))
    tracemalloc.start()
    foto_para_dicom._em_8_bits(imagem)
    pico = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert pico < 8 * 2000 * 2000  # em float64, so uma copia ja seria isto
