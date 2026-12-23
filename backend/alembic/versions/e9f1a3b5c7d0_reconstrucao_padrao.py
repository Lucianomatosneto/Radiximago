"""Reconstrução que abre primeiro (RDX-033 / N2-13)

Revision ID: e9f1a3b5c7d0
Revises: d8e0f2a4b6c9
Create Date: 2026-12-23

Acrescenta uma coluna em reconstrucoes_tomografia, desligada em todas. A volta
apaga só a escolha: as reconstruções não são tocadas.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "e9f1a3b5c7d0"
down_revision: Union[str, None] = "d8e0f2a4b6c9"
branch_labels = None
depends_on = None

INDICE = "uq_reconstrucoes_tomografia_padrao"


def upgrade() -> None:
    op.add_column("reconstrucoes_tomografia", sa.Column("padrao", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_index(INDICE, "reconstrucoes_tomografia", ["orthanc_reference_id"], unique=True, postgresql_where=sa.text("padrao"))


def downgrade() -> None:
    op.drop_index(INDICE, table_name="reconstrucoes_tomografia")
    op.drop_column("reconstrucoes_tomografia", "padrao")
