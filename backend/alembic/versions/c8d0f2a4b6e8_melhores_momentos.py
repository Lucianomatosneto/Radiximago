"""melhores_momentos: cortes relevantes registrados na Estacao (Documento Mestre 6.1)

Revision ID: c8d0f2a4b6e8
Revises: b7c9e1f3a5d7
Create Date: 2026-12-05
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c8d0f2a4b6e8"
down_revision: Union[str, None] = "b7c9e1f3a5d7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "melhores_momentos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False),
        sa.Column("serie_uid", sa.String(64), nullable=False),
        sa.Column("plano", sa.String(12), nullable=False),
        sa.Column("corte", sa.Integer(), nullable=True),
        sa.Column("total_cortes", sa.Integer(), nullable=True),
        sa.Column("posicao_mm", postgresql.JSONB(), nullable=True),
        sa.Column("descricao", sa.Text(), nullable=False, server_default=""),
        sa.Column("estrutura", sa.String(200), nullable=False, server_default=""),
        sa.Column("complementares", sa.Text(), nullable=False, server_default=""),
        sa.Column("imagem_png", sa.LargeBinary(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_melhores_momentos_usuario_id", "melhores_momentos", ["usuario_id"])
    op.create_index("ix_melhores_momentos_orthanc_reference_id", "melhores_momentos", ["orthanc_reference_id"])


def downgrade() -> None:
    op.drop_table("melhores_momentos")
