"""
Imagens salvas ("Minhas imagens") - cada usuario pode guardar imagens
aprovadas encontradas na Pesquisa avancada pra achar depois sem precisar
refazer a busca. Autoatendimento: cada usuario so ve/mexe nas proprias.
"""

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from sqlalchemy.orm import Mapped, mapped_column
from datetime import datetime

from app.core.database import Base


class SavedImage(Base):
    __tablename__ = "saved_images"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    # 20/12/2026 (Fluxo de Acesso v6, Secao 5): "Minhas imagens" passa a aceitar
    # TAMBEM a imagem PROPRIA que o usuario enviou, antes de ela virar curadoria.
    # Por isso cada entrada aponta para UMA das duas coisas (nunca as duas):
    # - curation_id: uma curadoria aprovada do acervo (comportamento original);
    # - orthanc_reference_id: a imagem propria enviada pelo usuario (sem curadoria).
    # A regra "exatamente um dos dois" e garantida pela CheckConstraint abaixo.
    curation_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("curations.id"), nullable=True, index=True)
    orthanc_reference_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=True, index=True
    )
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())

    usuario = relationship("User")
    curation = relationship("Curation")
    orthanc_reference = relationship("OrthancReference")

    __table_args__ = (
        # Nao deixa salvar a mesma imagem duas vezes pro mesmo usuario.
        UniqueConstraint("user_id", "curation_id", name="uq_saved_images_usuario_curation"),
        # Nem a mesma imagem PROPRIA duas vezes pro mesmo usuario.
        UniqueConstraint("user_id", "orthanc_reference_id", name="uq_saved_images_usuario_referencia"),
        # Exatamente uma das duas referencias por linha (curadoria XOR imagem propria).
        CheckConstraint(
            "num_nonnulls(curation_id, orthanc_reference_id) = 1",
            name="ck_saved_images_uma_referencia",
        ),
    )


def garantir_imagem_propria_salva(db, user_id: int, orthanc_reference_id: int) -> bool:
    """Cria (se ainda nao existir) a entrada de "Minhas imagens" da imagem PROPRIA
    que o usuario enviou. Idempotente (a UniqueConstraint protege de corrida).
    Devolve True se criou agora, False se ja existia. Nao faz commit — quem chama
    commita junto com o envio. 20/12/2026, Fluxo de Acesso v6, Secao 5."""
    ja_existe = (
        db.query(SavedImage.id)
        .filter(SavedImage.user_id == user_id, SavedImage.orthanc_reference_id == orthanc_reference_id)
        .first()
    )
    if ja_existe:
        return False
    db.add(SavedImage(user_id=user_id, orthanc_reference_id=orthanc_reference_id))
    db.flush()
    return True
