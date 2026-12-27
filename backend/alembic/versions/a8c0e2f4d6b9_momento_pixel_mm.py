"""Melhor momento guarda a escala com que a posição foi medida (RDX-151)

Revision ID: a8c0e2f4d6b9
Revises: e6a8c0d2f4b7
Create Date: 2026-12-27

Só acrescenta uma coluna, vazia nos momentos já registrados. A volta apaga a
coluna; os momentos continuam.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "a8c0e2f4d6b9"
down_revision: Union[str, None] = "e6a8c0d2f4b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("melhores_momentos", sa.Column("pixel_mm", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("melhores_momentos", "pixel_mm")
