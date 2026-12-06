"""calibracoes_serie: calibracao das medidas feita pelo curador (06/12/2026)

Revision ID: e1a3c5e7b9d2
Revises: d9e1f3a5b7c9
Create Date: 2026-12-06
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e1a3c5e7b9d2"
down_revision: Union[str, None] = "d9e1f3a5b7c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "calibracoes_serie",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("serie_uid", sa.String(64), nullable=False),
        sa.Column("mm_por_pixel", sa.Float(), nullable=False),
        sa.Column("pixel_arquivo_mm", sa.Float(), nullable=True),
        sa.Column("metodo", sa.String(10), nullable=False),
        sa.Column("referencia_mm", sa.Float(), nullable=True),
        sa.Column("estrutura", sa.String(120), nullable=False, server_default=""),
        sa.Column("calibrado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("calibrado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("metodo in ('linha','valor')", name="ck_calibracoes_serie_metodo"),
        sa.CheckConstraint("mm_por_pixel > 0.01 and mm_por_pixel < 5", name="ck_calibracoes_serie_faixa"),
    )
    op.create_index("ix_calibracoes_serie_serie_uid", "calibracoes_serie", ["serie_uid"], unique=True)


def downgrade() -> None:
    op.drop_table("calibracoes_serie")
