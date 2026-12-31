"""
LINHA ESCUDO (RDX-157 / RDX-166, 27/12/2026; pedido do Luciano em 25/12).

A pessoa desenha no axial uma linha fechada em volta da estrutura e diz de que corte
a que corte ela vale. Isso forma um tubo no exame. Com a linha ligada, nenhuma
ferramenta pinta fora do tubo, em nenhum dos tres planos.

- RDX-205 (28/12, pedido do Luciano): tambem da para desenhar no sagital e no coronal. Cada
  linha vale em todos os cortes do seu plano, e so se pinta onde TODAS deixam. Quem comeca
  por outro plano tem, no axial, a imagem inteira.
- A linha pertence a ESTRUTURA (pelo nome, como os cortes) em cada area de pintura.
  Fica separada do exame e da pintura: nada do arquivo original muda.
- Os pontos sao fracoes (0 a 1) da imagem axial: nao dependem de zoom nem de tela.
- O servidor recusa so o ponto NOVO fora da linha. O que ja estava la nao some
  sozinho: ha um pedido proprio para apagar, que guarda a versao anterior.
- A tela faz a mesma conta (frontend/src/lib/linhaEscudo.ts), com as mesmas
  operacoes e na mesma ordem: um ponto da borda nao pode valer para uma e nao para a
  outra. Mudou aqui, muda la: tests/dados/linha_escudo.json confere as duas.
"""

from collections.abc import Sequence
from datetime import datetime
from typing import ClassVar, NamedTuple

import numpy as np
from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, and_, false, func, or_, text
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.database import Base
from app.modules.curations import Curation
from app.modules.segmentacao3d import ler_mascara_png
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal

MAX_PONTOS = 400
# por exame, em cada area (e por pessoa, na pessoal)
MAX_ESCUDOS = 60


class EscudoDaEstrutura(Base):
    __tablename__ = "segmentacoes_escudos"
    __table_args__ = (CheckConstraint("(dono_id IS NULL) <> (ficha_id IS NULL)", name="ck_segmentacoes_escudos_uma_area"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # area da ficha: vai embora com ela, como a pintura
    ficha_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("curations.id", ondelete="CASCADE"), nullable=True, index=True)
    # area pessoal: de quem e, e o exame, como em SegmentacaoPessoal
    dono_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    orthanc_reference_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True, index=True)
    series_instance_uid: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    nome: Mapped[str] = mapped_column(String(60), nullable=False)
    # RDX-232: enquanto nao ha tinta, so a linha sabe de que dente e a estrutura
    dente: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pontos: Mapped[list] = mapped_column(JSON, nullable=False)  # [[x, y], ...], fracoes da imagem axial
    # o mesmo, na imagem mostrada nesses planos: o corte axial de cima vem primeiro. Nulo = sem linha ali
    sagital: Mapped[list | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    coronal: Mapped[list | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    corte_inicial: Mapped[int] = mapped_column(Integer, nullable=False)  # axial, a partir de 0; os dois valem
    corte_final: Mapped[int] = mapped_column(Integer, nullable=False)
    ligada: Mapped[bool] = mapped_column(Boolean, nullable=False)
    # tamanho do exame ao desenhar: sem isto, cada traco no sagital perguntaria ao servidor de imagens
    cortes: Mapped[int] = mapped_column(Integer, nullable=False)
    linhas: Mapped[int] = mapped_column(Integer, nullable=False)
    colunas: Mapped[int] = mapped_column(Integer, nullable=False)
    # a estrutura foi apagada inteira (segmentacoes_apagadas): a linha espera com ela
    apagada_lote: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    # nao vai para o banco (ver _no_axial)
    contorno_pronto: ClassVar[tuple | None] = None
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Area(NamedTuple):
    """Onde a pintura esta: a area da ficha (dono nulo), ou a desta pessoa no exame."""
    ficha_id: int | None
    dono_id: int | None = None
    orthanc_reference_id: int | None = None
    series_instance_uid: str | None = None


def area_da_ficha(ficha: Curation, dono_id: int | None) -> Area:
    if dono_id is None:
        return Area(ficha.id)
    return Area(None, dono_id, ficha.orthanc_reference_id, ficha.orthanc_reference.series_instance_uid)


def area_da_pintura(s: SegmentacaoPessoal | SegmentacaoCuradoria) -> Area:
    if isinstance(s, SegmentacaoCuradoria):
        return Area(s.curation_id)
    return Area(None, s.usuario_id, s.orthanc_reference_id, s.series_instance_uid)


def _da_area(area: Area):
    E = EscudoDaEstrutura
    if area.dono_id is None:
        return E.ficha_id == area.ficha_id
    # a linha so existe em tomografia, e la vale a serie
    mesmo_exame = [false() if area.orthanc_reference_id is None else E.orthanc_reference_id == area.orthanc_reference_id]
    if area.series_instance_uid:
        mesmo_exame.append(E.series_instance_uid == area.series_instance_uid)
    return and_(E.dono_id == area.dono_id, or_(*mesmo_exame))


# separam estas filas das outras do PostgreSQL (login 8301; pintura pessoal 8302)
_FILA_DA_PESSOA = 8302
_FILA_DA_FICHA = 8303


def esperar_a_vez(db: Session, area: Area) -> None:
    """Quem muda a linha, ou a estrutura inteira, espera a vez ate o commit: dois pedidos
    juntos criariam duas linhas, ou deixariam uma com o nome antigo. Chamar antes de
    prender a pintura."""
    fila, numero = (_FILA_DA_FICHA, area.ficha_id) if area.dono_id is None else (_FILA_DA_PESSOA, area.dono_id)
    db.execute(text("SELECT pg_advisory_xact_lock(:fila, :numero)"), {"fila": fila, "numero": numero})


def _chave(nome: str) -> str:
    return nome.strip().lower()


def escudos(db: Session, area: Area) -> list[EscudoDaEstrutura]:
    return (
        db.query(EscudoDaEstrutura).filter(_da_area(area), EscudoDaEstrutura.apagada_lote.is_(None))
        .order_by(EscudoDaEstrutura.id).populate_existing().all()
    )


def escudo_da_estrutura(db: Session, area: Area, nome: str) -> EscudoDaEstrutura | None:
    return next((e for e in escudos(db, area) if _chave(e.nome) == _chave(nome)), None)


# ---------------------------------------------------------------- a conta
def dentro_do_contorno(pontos: Sequence, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
    """[ys, xs]: cada ponto esta dentro da linha? Conta as voltas da linha em torno dele: se
    as pontas do desenho se cruzam, a sobra tambem e dentro, e nao vira um furo.

    Em cada fileira, um trecho da linha conta para os pontos a esquerda dele. Onde essa
    parte acaba e achado por busca, e nao ponto a ponto: linha comprida nao pesa. `xs` em ordem."""
    voltas = np.zeros((ys.size, xs.size + 1), dtype=np.int32)
    for i, (x1, y1) in enumerate(pontos):
        x2, y2 = pontos[(i + 1) % len(pontos)]
        for quais, sinal in (((y1 <= ys) & (y2 > ys), 1), ((y1 > ys) & (y2 <= ys), -1)):
            fileiras = np.flatnonzero(quais)
            if not fileiras.size:
                continue
            de, ate = np.zeros(fileiras.size, dtype=int), np.full(fileiras.size, xs.size)
            altura = (x2 - x1) * (ys[fileiras] - y1)
            for _ in range(xs.size.bit_length()):
                meio = np.minimum((de + ate) // 2, xs.size - 1)
                a_esquerda = (altura - (xs[meio] - x1) * (y2 - y1)) * sinal > 0
                aberta = de < ate
                de = np.where(aberta & a_esquerda, meio + 1, de)
                ate = np.where(aberta & ~a_esquerda, meio, ate)
            voltas[fileiras, 0] += sinal
            voltas[fileiras, de] -= sinal
    return voltas.cumsum(axis=1)[:, :-1] != 0


def meios(total: int) -> np.ndarray:
    """o meio de cada ponto da imagem, em fracao"""
    return (np.arange(total) + 0.5) / total


def _no_axial(e: EscudoDaEstrutura, largura: int, altura: int) -> np.ndarray:
    """O contorno e o mesmo em todo corte axial, e a semente em 3D grava uma centena de uma vez.
    Fica na linha carregada, que so vive durante o pedido: nada passa de um pedido a outro."""
    qual = (e.pontos, largura, altura)
    if e.contorno_pronto is None or e.contorno_pronto[0] != qual:
        e.contorno_pronto = (qual, dentro_do_contorno(e.pontos, meios(largura), meios(altura)))
    return e.contorno_pronto[1]


def tubo_no_corte(e: EscudoDaEstrutura, plano: str, corte: int, largura: int, altura: int) -> np.ndarray:
    """Onde da para pintar neste corte, do tamanho da mascara [altura, largura]. O sagital e
    o coronal sao mostrados com o corte de cima primeiro (ver segmentacao3d.fatia_no_grid)."""
    m = _pelo_axial(e, plano, corte, largura, altura)
    if not e.sagital and not e.coronal:
        return m
    # a altura de cada fileira e a do corte axial dela: senao, a borda seria uma em cada plano
    if plano == "axial":
        alturas = np.array([(e.cortes - 1 - corte + 0.5) / e.cortes])
    else:
        alturas = (np.floor((np.arange(altura) + 0.5) * e.cortes / altura) + 0.5) / e.cortes
    if e.sagital:
        if plano == "axial":
            m = m & dentro_do_contorno(e.sagital, meios(altura), alturas)[0][:, None]
        elif plano == "sagital":
            m = m & dentro_do_contorno(e.sagital, meios(largura), alturas)
        else:
            m = m & dentro_do_contorno(e.sagital, np.array([(corte + 0.5) / e.linhas]), alturas)
    if e.coronal:
        if plano == "axial":
            m = m & dentro_do_contorno(e.coronal, meios(largura), alturas)
        elif plano == "coronal":
            m = m & dentro_do_contorno(e.coronal, meios(largura), alturas)
        else:
            m = m & dentro_do_contorno(e.coronal, np.array([(corte + 0.5) / e.colunas]), alturas)
    return m


def deixa_pintar(e: EscudoDaEstrutura) -> bool:
    """Ha algum lugar dentro de todas as linhas?"""
    colunas, linhas = meios(e.colunas), meios(e.linhas)
    alturas = (e.cortes - 1 - np.arange(e.corte_inicial, e.corte_final + 1) + 0.5) / e.cortes
    # [corte, linha] x [linha, coluna] = [corte, coluna]: ha linha que serve?
    pelo_sagital = dentro_do_contorno(e.sagital, linhas, alturas) if e.sagital else np.ones((alturas.size, linhas.size), dtype=bool)
    sobra = pelo_sagital.astype(np.float32) @ dentro_do_contorno(e.pontos, colunas, linhas).astype(np.float32) > 0
    return bool((sobra & dentro_do_contorno(e.coronal, colunas, alturas)).any() if e.coronal else sobra.any())


def _pelo_axial(e: EscudoDaEstrutura, plano: str, corte: int, largura: int, altura: int) -> np.ndarray:
    if plano == "axial":
        if not e.corte_inicial <= corte <= e.corte_final:
            return np.zeros((altura, largura), dtype=bool)
        return _no_axial(e, largura, altura)
    z = e.cortes - 1 - np.floor((np.arange(altura) + 0.5) * e.cortes / altura).astype(int)
    if plano == "sagital":
        fila = dentro_do_contorno(e.pontos, np.array([(corte + 0.5) / e.colunas]), meios(largura))[:, 0]
    else:
        fila = dentro_do_contorno(e.pontos, meios(largura), np.array([(corte + 0.5) / e.linhas]))[0]
    return ((z >= e.corte_inicial) & (z <= e.corte_final))[:, None] & fila[None, :]


def pontos_fora(e: EscudoDaEstrutura, plano: str, corte: int, mascara: np.ndarray) -> np.ndarray:
    altura, largura = mascara.shape
    return mascara & ~tubo_no_corte(e, plano, corte, largura, altura)


def pinta_fora(e: EscudoDaEstrutura | None, plano: str | None, corte: int | None, antes: bytes | None, depois: bytes) -> bool:
    """`depois` tem ponto que nao havia em `antes` e esta fora da linha?"""
    if e is None or not e.ligada or plano is None or corte is None:
        return False
    fora = pontos_fora(e, plano, corte, ler_mascara_png(depois))
    if antes is not None and fora.any():
        havia = ler_mascara_png(antes)
        if havia.shape == fora.shape:
            fora &= ~havia
    return bool(fora.any())


# ------------------------------------------- a linha acompanha a estrutura inteira
def renomear_escudo(db: Session, area: Area, nome: str, novo: str) -> None:
    e = escudo_da_estrutura(db, area, nome)
    if e is not None:
        e.nome = novo


def guardar_com_a_apagada(db: Session, area: Area, nome: str, lote: str | None) -> None:
    """`lote` nulo: nada foi guardado (a estrutura estava vazia), e a linha tambem sai."""
    e = escudo_da_estrutura(db, area, nome)
    if e is None:
        return
    if lote is None:
        db.delete(e)
    else:
        e.apagada_lote = lote


def devolver_com_a_recuperada(db: Session, area: Area, nome: str, lote: str) -> None:
    """Se a estrutura ja ganhou outra linha enquanto isso, vale a nova."""
    guardada = db.query(EscudoDaEstrutura).filter(_da_area(area), EscudoDaEstrutura.apagada_lote == lote).first()
    if guardada is None:
        return
    if escudo_da_estrutura(db, area, nome) is not None:
        db.delete(guardada)
    else:
        guardada.apagada_lote = None


def copiar_escudo(db: Session, e: EscudoDaEstrutura, para: Area) -> None:
    db.add(EscudoDaEstrutura(
        **para._asdict(), **{c: getattr(e, c) for c in ("nome", "dente", "pontos", "sagital", "coronal", "corte_inicial", "corte_final", "ligada", "cortes", "linhas", "colunas")},
    ))
