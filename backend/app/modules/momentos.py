"""
MELHORES MOMENTOS (05/12/2026, Documento Mestre partes 6.1 e 7.2).

Durante a analise de uma tomografia na Estacao de trabalho, a pessoa
registra os cortes que importam: a imagem do quadro (PNG, como esta na tela),
o plano e o corte, a posicao no estudo (mm), uma descricao, a estrutura
anatomica e informacoes complementares. Depois escolhe quais vao na prancha.

Regras (as mesmas da pasta pessoal, coberta pela Politica de Privacidade 1.3):
- so quem registrou ve, edita e apaga;
- so de exames que a pessoa pode abrir (a mesma regra do visualizador);
- guarda de 1 ano (limpeza diaria) e apagados junto com a conta;
- ate 200 registros por pessoa; PNG de ate 4 MB e 2048 px por lado.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import DateTime, Float, ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base

LIMITE_MOMENTOS = 200
DIAS_GUARDAR_MOMENTOS = 365
PLANOS_MOMENTO = ("axial", "sagital", "coronal", "tresD", "obliquo", "panoramica")


class MelhorMomento(Base):
    __tablename__ = "melhores_momentos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    orthanc_reference_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False, index=True)
    serie_uid: Mapped[str] = mapped_column(String(64), nullable=False)
    plano: Mapped[str] = mapped_column(String(12), nullable=False)
    corte: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_cortes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    posicao_mm: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    # RDX-151: tamanho do pixel que a tela usava (a escala de posicao_mm); nulo = nao se sabe
    pixel_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    descricao: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    estrutura: Mapped[str] = mapped_column(String(200), nullable=False, server_default="")
    complementares: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    imagem_png: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


def apagar_momentos_vencidos(db: Session, agora: datetime) -> int:
    return (db.query(MelhorMomento)
            .filter(MelhorMomento.criado_em < agora - timedelta(days=DIAS_GUARDAR_MOMENTOS))
            .delete(synchronize_session=False))


def apagar_momentos_da_pessoa(db: Session, usuario_id: int) -> int:
    return db.query(MelhorMomento).filter(MelhorMomento.usuario_id == usuario_id).delete(synchronize_session=False)
