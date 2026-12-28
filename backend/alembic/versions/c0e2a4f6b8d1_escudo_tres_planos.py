"""Linha escudo tambem no sagital e no coronal (RDX-205)

Revision ID: c0e2a4f6b8d1
Revises: b9d1f3a5c7e8
Create Date: 2026-12-28

Acrescenta duas colunas nulas. As linhas que ja existem continuam iguais. A volta apaga só
os desenhos do sagital e do coronal: o limite volta a ser o do axial.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "c0e2a4f6b8d1"
down_revision: Union[str, None] = "b9d1f3a5c7e8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("segmentacoes_escudos", sa.Column("sagital", sa.JSON(), nullable=True))
    op.add_column("segmentacoes_escudos", sa.Column("coronal", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("segmentacoes_escudos", "coronal")
    op.drop_column("segmentacoes_escudos", "sagital")
