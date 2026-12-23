"""
Registro das reconstrucoes panoramicas feitas a partir das tomografias
(pedido do Luciano, 23/11/2026).

Cada linha = uma reconstrucao: de qual tomografia (a referencia que
representa o exame na fila), quem gerou, quando, com quais parametros
(pontos da curva, espessura...) e quais series/instancias novas foram
gravadas no Orthanc. As instancias ficam listadas para que a sincronizacao
com o Orthanc (images_router.importar_do_orthanc) NAO as trate como
imagens novas - a reconstrucao e para visualizar e ensinar, nao entra na
fila nem na pesquisa como radiografia.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, false, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class ReconstrucaoTomografia(Base):
    __tablename__ = "reconstrucoes_tomografia"
    # no maximo uma padrao por exame (RDX-033)
    __table_args__ = (Index("uq_reconstrucoes_tomografia_padrao", "orthanc_reference_id", unique=True, postgresql_where=text("padrao")),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    orthanc_reference_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False, index=True
    )
    criado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    parametros: Mapped[Any] = mapped_column(JSONB, nullable=False)
    serie_panoramica_uid: Mapped[str] = mapped_column(String(64), nullable=False)
    serie_cortes_uid: Mapped[str] = mapped_column(String(64), nullable=False)
    total_cortes: Mapped[int] = mapped_column(Integer, nullable=False)
    tamanho_pixel_mm: Mapped[float] = mapped_column(nullable=False)
    # IDs (Orthanc) de todas as instancias gravadas (panoramica + cortes)
    instancias_orthanc: Mapped[Any] = mapped_column(JSONB, nullable=False)
    # canal mandibular (23/11/2026): o ultimo trajeto marcado na panoramica
    # ({"tracados": [[[coluna, linha], ...], ...], series desenhadas, quem,
    # quando}); None = ainda nao marcado
    canal: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    # RDX-033: o curador escolheu esta para abrir primeiro (ver padrao.py)
    padrao: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())


class ReconstrucaoMPR(Base):
    """
    RECONSTRUCAO MULTIPLANAR SALVA (30/11/2026 - relatorio, ponto 30): uma
    serie nova DENTRO do estudo da tomografia, gerada na tela MPR da
    Curadoria. Guarda quem fez, quando, os parametros (plano, trecho,
    intervalo, espessura, modo) e as instancias gravadas no Orthanc. A
    tomografia original nao muda; as instancias nao entram na fila.
    """
    __tablename__ = "reconstrucoes_mpr"
    # "obliquo" (30/11/2026, Estacao etapa 1b): serie por angulacao
    __table_args__ = (CheckConstraint("plano in ('axial','sagital','coronal','obliquo')", name="ck_reconstrucoes_mpr_plano"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    orthanc_reference_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False, index=True
    )
    criado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    plano: Mapped[str] = mapped_column(String(10), nullable=False)
    parametros: Mapped[Any] = mapped_column(JSONB, nullable=False)
    serie_uid: Mapped[str] = mapped_column(String(64), nullable=False)
    numero_serie: Mapped[int] = mapped_column(Integer, nullable=False)
    total_cortes: Mapped[int] = mapped_column(Integer, nullable=False)
    tamanho_pixel_mm: Mapped[float] = mapped_column(nullable=False)
    instancias_orthanc: Mapped[Any] = mapped_column(JSONB, nullable=False)
