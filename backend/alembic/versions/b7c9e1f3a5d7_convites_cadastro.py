"""convites_cadastro: convite com prazo para quem ainda nao tem cadastro

Revision ID: b7c9e1f3a5d7
Revises: a6b8d0f2c4e6
Create Date: 2026-12-05
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b7c9e1f3a5d7"
down_revision: Union[str, None] = "a6b8d0f2c4e6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "convites_cadastro",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("criado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("curation_ids", postgresql.ARRAY(sa.Integer()), nullable=False),
        sa.Column("recado", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expira_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("usado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("usado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("compartilhado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revogado_em", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_convites_cadastro_token_hash", "convites_cadastro", ["token_hash"], unique=True)
    op.create_index("ix_convites_cadastro_criado_por_id", "convites_cadastro", ["criado_por_id"])
    op.create_index("ix_convites_cadastro_usado_por_id", "convites_cadastro", ["usado_por_id"])


def downgrade() -> None:
    op.drop_table("convites_cadastro")
