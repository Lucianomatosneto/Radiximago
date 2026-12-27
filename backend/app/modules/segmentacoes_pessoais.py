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

from sqlalchemy import ColumnElement, DateTime, Float, ForeignKey, Integer, LargeBinary, String, and_, or_
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base
from app.modules.curations import Curation
from app.modules.orthanc_references import OrthancReference

# limites por PESSOA e por imagem (OWASP ASVS: limitar entrada); espelham os da
# curadoria, mas contados por dono
MAX_SEGMENTACOES_PESSOAIS_POR_FICHA = 30
MAX_CORTES_PESSOAIS_POR_FICHA = 1800
# num pedido so (a semente em 3D grava uma estrutura por vez)
MAX_CORTES_POR_LOTE = 400


class SegmentacaoPessoal(Base):
    __tablename__ = "segmentacoes_pessoais"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    # dono da pintura: só ele vê/edita/apaga. Apagar a conta apaga as pinturas.
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # O EXAME pintado (RDX-030, 23/12/2026): a pintura pertence a pessoa e ao
    # exame. Na tomografia vale a serie; na radiografia, a imagem (uma serie pode
    # trazer varias radiografias diferentes).
    orthanc_reference_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="SET NULL", name="fk_segmentacoes_pessoais_imagem"), nullable=True, index=True)
    series_instance_uid: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    # a ficha aberta ao pintar. Apagar a ficha NAO apaga a pintura: ela fica sem
    # ficha ate o exame ganhar outra (religar_ao_exame)
    curation_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("curations.id", ondelete="SET NULL"), nullable=True, index=True)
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


def do_exame(imagem: OrthancReference) -> ColumnElement[bool]:
    if imagem.em_volume and imagem.series_instance_uid:
        return or_(SegmentacaoPessoal.orthanc_reference_id == imagem.id,
                   SegmentacaoPessoal.series_instance_uid == imagem.series_instance_uid)
    return SegmentacaoPessoal.orthanc_reference_id == imagem.id


def minhas_neste_exame(ficha: Curation, usuario_id: int) -> ColumnElement[bool]:
    """As pinturas desta pessoa no exame da ficha, mesmo as feitas com outra ficha dele."""
    return and_(
        SegmentacaoPessoal.usuario_id == usuario_id,
        or_(SegmentacaoPessoal.curation_id == ficha.id, do_exame(ficha.orthanc_reference)),
    )


def religar_ao_exame(db: Session, ficha: Curation, imagem: OrthancReference) -> int:
    """A ficha nova recebe as pinturas do exame que ficaram sem ficha. Sem isso,
    sair sem salvar apagaria a ficha e o numero dela mudaria a cada abertura."""
    return (
        db.query(SegmentacaoPessoal)
        .filter(SegmentacaoPessoal.curation_id.is_(None), do_exame(imagem))
        .update({"curation_id": ficha.id, "atualizado_em": SegmentacaoPessoal.atualizado_em}, synchronize_session=False)
    )
