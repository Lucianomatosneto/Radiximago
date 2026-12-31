"""Numero do dente guardado com a linha escudo (RDX-232)

Revision ID: d1f3b5a7c9e2
Revises: c0e2a4f6b8d1
Create Date: 2026-12-31

Acrescenta uma coluna nula. As linhas que ja existem continuam iguais, sem o numero. A volta
apaga só esse numero: a linha e a pintura não mudam.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "d1f3b5a7c9e2"
down_revision: Union[str, None] = "c0e2a4f6b8d1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("segmentacoes_escudos", sa.Column("dente", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("segmentacoes_escudos", "dente")
