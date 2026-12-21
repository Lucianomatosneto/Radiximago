"""
PINTURA PESSOAL DE ESTRUTURAS (20/12/2026, decisão do Luciano — revisão da D16).

Modelo de DUAS CAMADAS:
  - CAMADA DE ENSINO OFICIAL (segmentacoes_curadoria): só curador/admin cria;
    é o que todos veem. Não muda aqui.
  - CAMADA PESSOAL (esta tabela): QUALQUER perfil que pode abrir a imagem pinta
    estruturas PARA USO PRÓPRIO — privadas, só o dono vê/edita/apaga, como a
    "pasta pessoal". Depois (PR próprio) o curador poderá PUBLICAR uma pintura
    pessoal na camada oficial.

Governança/LGPD: as imagens já são anonimizadas; a pintura pessoal fica só com
o dono (usuario_id). Cada criação/alteração/remoção é auditada. A radiografia/
tomografia original nunca é alterada (a máscara é um "papel vegetal" por cima).
"""

from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base

# limites por PESSOA e por imagem (OWASP ASVS: limitar entrada); espelham os da
# curadoria, mas contados por dono
MAX_SEGMENTACOES_PESSOAIS_POR_FICHA = 30
MAX_CORTES_PESSOAIS_POR_FICHA = 400


class SegmentacaoPessoal(Base):
    __tablename__ = "segmentacoes_pessoais"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # dono da pintura: só ele vê/edita/apaga. Apagar a conta apaga as pinturas.
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # a imagem pintada; apagar a ficha apaga as pinturas pessoais dela (CASCADE)
    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id", ondelete="CASCADE"), nullable=False, index=True)
    nome: Mapped[str] = mapped_column(String(60), nullable=False)
    dente: Mapped[int | None] = mapped_column(Integer, nullable=True)  # FDI 11-48 (opcional)
    cor: Mapped[str] = mapped_column(String(7), nullable=False)  # "#RRGGBB"
    mascara: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)  # PNG 1 bit, imagem inteira
    largura: Mapped[int] = mapped_column(Integer, nullable=False)
    altura: Mapped[int] = mapped_column(Integer, nullable=False)
    # tomografia: pintura num CORTE de um PLANO (como na curadoria). Sem eles:
    # pintura de radiografia (imagem inteira).
    plano: Mapped[str | None] = mapped_column(String(10), nullable=True)
    corte: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # LIMIAR (21/12/2026, precisão semiautomática): faixa de cinza/HU que, DENTRO
    # da área pintada, define a estrutura (ex.: só o osso). Nulo = sem limiar
    # (comportamento atual: toda a área pintada conta). Aplicado no cálculo do
    # volume/3D (que carrega o HU real); ver PLANO_volumetria_semiautomatica.
    limiar_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    limiar_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
