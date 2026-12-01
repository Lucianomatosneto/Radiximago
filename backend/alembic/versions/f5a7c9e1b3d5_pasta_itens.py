"""pasta_itens: pasta do usuario (reformatacoes e aquisicoes em rotacao do 3D)

Revision ID: f5a7c9e1b3d5
Revises: e4f6a8b0c2d4
Create Date: 2026-12-01
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f5a7c9e1b3d5"
down_revision: Union[str, None] = "e4f6a8b0c2d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "pasta_itens",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False),
        sa.Column("estudo_origem_uid", sa.String(64), nullable=False),
        sa.Column("estudo_uid", sa.String(64), nullable=False),
        sa.Column("serie_uid", sa.String(64), nullable=False, unique=True),
        sa.Column("numero_serie", sa.Integer(), nullable=False),
        sa.Column("tipo", sa.String(20), nullable=False),
        sa.Column("nome", sa.String(40), nullable=False, server_default=""),
        sa.Column("parametros", postgresql.JSONB(), nullable=False),
        sa.Column("total_imagens", sa.Integer(), nullable=False),
        sa.Column("bytes", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("instancias_orthanc", postgresql.JSONB(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("tipo in ('reformatacao','rotacao3d')", name="ck_pasta_itens_tipo"),
    )
    op.create_index("ix_pasta_itens_usuario_id", "pasta_itens", ["usuario_id"])
    op.create_index("ix_pasta_itens_orthanc_reference_id", "pasta_itens", ["orthanc_reference_id"])
    op.create_index("ix_pasta_itens_estudo_origem_uid", "pasta_itens", ["estudo_origem_uid"])
    op.create_index("ix_pasta_itens_estudo_uid", "pasta_itens", ["estudo_uid"])


def downgrade() -> None:
    op.drop_table("pasta_itens")
