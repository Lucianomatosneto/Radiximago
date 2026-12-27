"""
VERSOES ANTERIORES DA PINTURA (RDX-035 / R-01, 23/12/2026).

Cada traco grava por cima do anterior. Aqui fica guardado como a pintura estava
antes, para dar para voltar. Vale para as duas areas (pessoal e da ficha).

Quando guarda: antes de gravar um desenho diferente, se a ultima versao tem mais
de INTERVALO, ou se o novo desenho perde uma parte grande do atual (borracha,
"voltar a uma versao"). Assim uma pincelada atras da outra nao enche o banco.

Quantas: ate MAX_VERSOES por estrutura em cada corte. Ao passar disso, sai a que
menos faz falta: a que esta entre duas muito proximas. A mais antiga fica.
"""

import io
from datetime import datetime, timedelta, timezone

from PIL import Image, ImageChops
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, LargeBinary, func
from sqlalchemy.orm import Mapped, Session, defer, mapped_column

from app.core.database import Base
from app.modules.segmentacoes import SegmentacaoCuradoria, mascara_para_exibir, pixels_pintados
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal

INTERVALO = timedelta(minutes=2)
PERDA_GRANDE = 0.2
MAX_VERSOES = 15


class SegmentacaoVersao(Base):
    __tablename__ = "segmentacoes_versoes"
    __table_args__ = (CheckConstraint("(pessoal_id IS NULL) <> (curadoria_id IS NULL)", name="ck_segmentacoes_versoes_uma_area"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # de qual pintura: uma das duas areas
    pessoal_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("segmentacoes_pessoais.id", ondelete="CASCADE"), nullable=True, index=True)
    curadoria_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("segmentacoes_curadoria.id", ondelete="CASCADE"), nullable=True, index=True)
    mascara: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)  # PNG 1 bit, como na pintura
    largura: Mapped[int] = mapped_column(Integer, nullable=False)
    altura: Mapped[int] = mapped_column(Integer, nullable=False)
    pixels: Mapped[int] = mapped_column(Integer, nullable=False)
    # quando a pintura estava assim (o ultimo salvamento dela)
    salva_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    guardada_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


Pintura = SegmentacaoPessoal | SegmentacaoCuradoria


def _coluna(pintura: Pintura):
    return SegmentacaoVersao.pessoal_id if isinstance(pintura, SegmentacaoPessoal) else SegmentacaoVersao.curadoria_id


def _pixels_que_somem(antes: bytes, depois: bytes) -> int:
    """Pintados antes e nao depois. So o total enganaria: outro desenho do mesmo tamanho apaga tudo."""
    with Image.open(io.BytesIO(antes)) as a, Image.open(io.BytesIO(depois)) as d:
        if a.size != d.size:
            return a.convert("L").histogram()[255]
        return ImageChops.subtract(a.convert("L"), d.convert("L")).histogram()[255]


def _versoes(db: Session, pintura: Pintura):
    """Da mais nova para a mais antiga."""
    return db.query(SegmentacaoVersao).filter(_coluna(pintura) == pintura.id).order_by(SegmentacaoVersao.salva_em.desc(), SegmentacaoVersao.id.desc())


def abrir_vaga(db: Session, guardadas: list, maximo: int) -> None:
    """Deixa lugar para mais uma versao. `guardadas` vem da mais nova para a mais antiga."""
    while len(guardadas) >= maximo:
        # a do meio de duas vizinhas mais proximas; a mais nova e a mais antiga ficam
        meio = range(1, len(guardadas) - 1)
        db.delete(guardadas.pop(min(meio, key=lambda i: guardadas[i - 1].salva_em - guardadas[i + 1].salva_em)))


def guardar_versao(db: Session, pintura: Pintura, nova_mascara: bytes, sempre: bool = False) -> None:
    """Chamar ANTES de trocar a mascara da pintura. Quem chama faz o commit. `sempre`: guarda
    mesmo que a ultima versao seja de agora (a pessoa apagou varios cortes com um clique)."""
    if pintura.mascara == nova_mascara:
        return
    tinha = pixels_pintados(pintura.mascara)
    if not tinha:
        return  # a estrutura nasce vazia: nao ha para o que voltar
    agora = datetime.now(timezone.utc)
    guardadas = _versoes(db, pintura).options(defer(SegmentacaoVersao.mascara)).all()
    perdeu_muito = _pixels_que_somem(pintura.mascara, nova_mascara) > tinha * PERDA_GRANDE
    if guardadas and not sempre and not perdeu_muito and agora - max(v.guardada_em for v in guardadas) < INTERVALO:
        return
    db.add(SegmentacaoVersao(
        **{_coluna(pintura).key: pintura.id}, mascara=pintura.mascara, largura=pintura.largura, altura=pintura.altura,
        pixels=tinha, salva_em=pintura.atualizado_em or agora, guardada_em=agora,
    ))
    abrir_vaga(db, guardadas, MAX_VERSOES)


def listar_versoes(db: Session, pintura: Pintura) -> list[dict]:
    return [
        {"id": v.id, "salva_em": v.salva_em.isoformat(), "pixels": v.pixels, "mascara": mascara_para_exibir(v.mascara)}
        for v in _versoes(db, pintura)
    ]
