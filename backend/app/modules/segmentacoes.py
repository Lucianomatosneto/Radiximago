"""
SEGMENTACAO DE ESTRUTURAS (pedido de 22/10/2026): o curador "pinta" uma
estrutura da radiografia (ex.: o dente 36, um canal, uma lesao), pixel por
pixel, em vez de so circular. Fase 1: radiografia 2D (a CBCT fica para a
fase 2 - ver o documento "Segmentacao de estruturas").

Como fica guardado:
  - cada estrutura pintada e uma linha desta tabela, ligada a ficha de
    curadoria: nome, dente FDI (opcional), cor e a MASCARA;
  - a mascara e uma imagem PNG de 1 bit (pintado / nao pintado) cobrindo a
    imagem INTEIRA - como um papel vegetal sobre a radiografia. A
    radiografia original nunca e alterada;
  - a mascara recebida do navegador e SEMPRE redesenhada aqui (decodifica,
    confere o tamanho, reduz a 1 bit e grava de novo): nada do arquivo
    enviado e guardado como veio (OWASP: validar entrada no servidor);
  - quando a imagem e girada ou recortada, a mascara gira/recorta junto
    (substituir_instancia.py).
"""

import base64
import binascii
import io
import struct
import zlib

import numpy as np
from PIL import Image, ImageChops
from sqlalchemy import DateTime, Float, ForeignKey, Integer, LargeBinary, String, func as sa_func
from sqlalchemy.orm import Session
from sqlalchemy.sql import func
from sqlalchemy.orm import Mapped, mapped_column
from datetime import datetime

from app.core.database import Base

# limites (OWASP ASVS: limitar tamanho de entrada)
MAX_SEGMENTACOES_POR_FICHA = 30
# tomografia (24/11/2026): cada corte pintado e uma linha; limite proprio.
# 1800 = 16 dentes de uns 110 cortes, o que a semente em 3D pinta (RDX-100)
MAX_CORTES_PINTADOS_POR_FICHA = 1800
MAX_LADO_MASCARA = 2048
MIN_LADO_MASCARA = 8
MAX_BYTES_MASCARA = 2 * 1024 * 1024  # PNG recebido (ja decodificado do base64)
# base64 cresce ~4/3; + o prefixo "data:image/png;base64,"
MAX_CARACTERES_MASCARA = (MAX_BYTES_MASCARA * 4) // 3 + 64

PREFIXO_DATA_URL = "data:image/png;base64,"


class SegmentacaoCuradoria(Base):
    __tablename__ = "segmentacoes_curadoria"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # apagar a ficha apaga as pinturas dela (CASCADE no banco)
    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id", ondelete="CASCADE"), nullable=False, index=True)
    nome: Mapped[str] = mapped_column(String(60), nullable=False)
    dente: Mapped[int | None] = mapped_column(Integer, nullable=True)  # FDI 11-48 (opcional)
    cor: Mapped[str] = mapped_column(String(7), nullable=False)  # "#RRGGBB"
    mascara: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)  # PNG 1 bit, imagem inteira
    largura: Mapped[int] = mapped_column(Integer, nullable=False)
    altura: Mapped[int] = mapped_column(Integer, nullable=False)
    # TOMOGRAFIA (24/11/2026, pedido do Luciano, recurso 8): a pintura num
    # CORTE de um PLANO (mascara do tamanho da imagem do corte). Sem eles:
    # pintura de radiografia, sobre a imagem inteira.
    plano: Mapped[str | None] = mapped_column(String(10), nullable=True)
    corte: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # LIMIAR (21/12/2026, precisão semiautomática): faixa de cinza/HU que, DENTRO
    # da área pintada, define a estrutura. Nulo = sem limiar. Ver
    # PLANO_volumetria_semiautomatica.
    limiar_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    limiar_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    criado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


def contar_por_ficha(db: Session, curation_ids: list[int]) -> dict[int, int]:
    """Quantas estruturas pintadas cada ficha tem (uma consulta so - grades).
    So as que cabem sobre a imagem inteira (radiografia): as da tomografia
    ficam num corte (24/11/2026)."""
    if not curation_ids:
        return {}
    return dict(
        db.query(SegmentacaoCuradoria.curation_id, sa_func.count(SegmentacaoCuradoria.id))
        .filter(SegmentacaoCuradoria.curation_id.in_(curation_ids), SegmentacaoCuradoria.plano.is_(None))
        .group_by(SegmentacaoCuradoria.curation_id)
        .all()
    )


class MascaraInvalida(ValueError):
    """A mascara enviada nao e um PNG valido dentro dos limites."""


def sanitizar_mascara(texto: str) -> tuple[bytes, int, int]:
    """
    Recebe a mascara do navegador (PNG em base64, com ou sem o prefixo
    data:) e devolve (png_1bit, largura, altura). Pintado = pixel com
    opacidade (alfa) acima da metade; sem canal alfa, vale o brilho.
    """
    if not isinstance(texto, str) or not texto:
        raise MascaraInvalida("Máscara vazia.")
    if texto.startswith("data:"):
        if not texto.startswith(PREFIXO_DATA_URL):
            raise MascaraInvalida("A máscara precisa ser uma imagem PNG.")
        texto = texto[len(PREFIXO_DATA_URL):]
    if len(texto) > MAX_CARACTERES_MASCARA:
        raise MascaraInvalida("Máscara grande demais.")
    try:
        bruto = base64.b64decode(texto, validate=True)
    except (binascii.Error, ValueError) as causa:
        raise MascaraInvalida("Máscara com codificação inválida.") from causa
    if len(bruto) > MAX_BYTES_MASCARA or not bruto.startswith(b"\x89PNG\r\n\x1a\n"):
        raise MascaraInvalida("A máscara precisa ser uma imagem PNG dentro do limite de tamanho.")
    try:
        with Image.open(io.BytesIO(bruto)) as img:
            if img.format != "PNG":
                raise MascaraInvalida("A máscara precisa ser uma imagem PNG.")
            largura, altura = img.size
            # confere ANTES de decodificar os pixels (evita "bomba" de descompressao)
            if not (MIN_LADO_MASCARA <= largura <= MAX_LADO_MASCARA and MIN_LADO_MASCARA <= altura <= MAX_LADO_MASCARA):
                raise MascaraInvalida(
                    f"Tamanho da máscara fora do limite ({MIN_LADO_MASCARA} a {MAX_LADO_MASCARA} pixels por lado)."
                )
            img.load()
            if "A" in img.getbands():
                canal = img.getchannel("A")
            elif img.mode == "P" and "transparency" in img.info:
                canal = img.convert("RGBA").getchannel("A")
            else:
                canal = img.convert("L")
    except MascaraInvalida:
        raise
    except Exception as causa:
        raise MascaraInvalida("Não foi possível ler a máscara (PNG inválido).") from causa
    return _png_1bit(canal.point(lambda v: 255 if v > 127 else 0).convert("1")), largura, altura


def _png_1bit(img: Image.Image) -> bytes:
    saida = io.BytesIO()
    limpa = img.convert("1")
    limpa.info.clear()  # sem a transparencia que mascara_para_exibir acrescenta
    limpa.save(saida, format="PNG", optimize=True)
    return saida.getvalue()


def mascara_de_pontos(pintado: np.ndarray) -> bytes:
    """[linhas, colunas] de verdadeiro/falso -> o PNG de 1 bit que fica guardado."""
    return _png_1bit(Image.fromarray(pintado.astype(np.uint8) * 255))


# no PNG de 1 bit em tons de cinza, este bloco diz "o preto e transparente"
_PRETO_TRANSPARENTE = struct.pack(">I", 2) + b"tRNS\0\0" + struct.pack(">I", zlib.crc32(b"tRNS\0\0"))
_FIM_DO_CABECALHO = 33  # assinatura (8) + bloco IHDR (25), sempre o primeiro


def mascara_para_exibir(png_1bit: bytes) -> str:
    """
    PNG para o navegador desenhar, como data URL: pintado = branco opaco, resto =
    transparente (a tela aplica a cor por cima, via CSS mask-image). Os pontos sao os
    guardados: so entra o aviso de transparencia, sem abrir a imagem. A lista tem ate
    1800 mascaras, e redesenhar cada uma levava 8 ms em 1024 x 1024 (RDX-100).
    """
    if png_1bit[24:26] != b"\x01\x00":  # nao e 1 bit em cinza: nunca foi gravado por aqui
        with Image.open(io.BytesIO(png_1bit)) as img:
            png_1bit = _png_1bit(img)
    png = png_1bit[:_FIM_DO_CABECALHO] + _PRETO_TRANSPARENTE + png_1bit[_FIM_DO_CABECALHO:]
    return PREFIXO_DATA_URL + base64.b64encode(png).decode("ascii")


def pixels_pintados(png_1bit: bytes) -> int:
    with Image.open(io.BytesIO(png_1bit)) as img:
        return int.from_bytes(img.convert("1").tobytes(), "big").bit_count()


def somar_mascaras(a: bytes, b: bytes) -> bytes:
    """O que esta pintado em uma ou na outra (PNG de 1 bit, do mesmo tamanho)."""
    with Image.open(io.BytesIO(a)) as x, Image.open(io.BytesIO(b)) as y:
        if x.size != y.size:
            raise MascaraInvalida("A pintura deste corte tem outro tamanho.")
        return _png_1bit(ImageChops.lighter(x.convert("L"), y.convert("L")))


def girar_mascara(png_1bit: bytes, graus: int) -> tuple[bytes, int, int]:
    """Gira a mascara junto com a imagem (sentido horario, 90/180/270)."""
    transposicao = {90: Image.Transpose.ROTATE_270, 180: Image.Transpose.ROTATE_180, 270: Image.Transpose.ROTATE_90}
    with Image.open(io.BytesIO(png_1bit)) as img:
        img.load()
        girada = img.transpose(transposicao[graus]) if graus in transposicao else img.copy()
    return _png_1bit(girada), girada.width, girada.height


def recortar_mascara(
    png_1bit: bytes, caixa: tuple[int, int, int, int], largura_original: int, altura_original: int
) -> tuple[bytes, int, int]:
    """Recorta a mascara na MESMA regiao (proporcional) em que a imagem foi recortada."""
    x0, y0, x1, y1 = caixa
    with Image.open(io.BytesIO(png_1bit)) as img:
        img.load()
        w, h = img.size
        bx0 = max(0, min(w - 1, round(x0 / largura_original * w)))
        by0 = max(0, min(h - 1, round(y0 / altura_original * h)))
        bx1 = max(bx0 + 1, min(w, round(x1 / largura_original * w)))
        by1 = max(by0 + 1, min(h, round(y1 / altura_original * h)))
        recortada = img.crop((bx0, by0, bx1, by1))
    return _png_1bit(recortada), recortada.width, recortada.height
