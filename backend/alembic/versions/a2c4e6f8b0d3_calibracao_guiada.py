"""Calibracao guiada: conferencia em um segundo objeto (RDX-037 / R-03)

Revision ID: a2c4e6f8b0d3
Revises: f0a2b4c6d8e1
Create Date: 2026-12-23

So acrescenta colunas a calibracoes_serie. As calibracoes que ja existem
continuam valendo, mas contam como "ainda nao conferidas". A volta apaga so o
registro das conferencias.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "a2c4e6f8b0d3"
down_revision: Union[str, None] = "f0a2b4c6d8e1"
branch_labels = None
depends_on = None

FK = "fk_calibracoes_serie_conferido_por"
COLUNAS = ("referencia_uid", "conferencia_medido_mm", "conferencia_real_mm", "conferencia_estrutura", "conferido_por_id", "conferido_em")


def upgrade() -> None:
    op.add_column("calibracoes_serie", sa.Column("referencia_uid", sa.String(64), nullable=True))
    op.add_column("calibracoes_serie", sa.Column("conferencia_medido_mm", sa.Float(), nullable=True))
    op.add_column("calibracoes_serie", sa.Column("conferencia_real_mm", sa.Float(), nullable=True))
    op.add_column("calibracoes_serie", sa.Column("conferencia_estrutura", sa.String(120), nullable=True))
    op.add_column("calibracoes_serie", sa.Column("conferido_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL", name=FK), nullable=True))
    op.add_column("calibracoes_serie", sa.Column("conferido_em", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for coluna in reversed(COLUNAS):
        op.drop_column("calibracoes_serie", coluna)
