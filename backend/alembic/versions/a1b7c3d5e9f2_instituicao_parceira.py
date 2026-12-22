"""instituicoes.parceira: instituição parceira paga metade no Workstation (21/12/2026)

Acrescenta a coluna booleana `parceira` em `instituicoes` (default false).
Operação não destrutiva. Decisão: DECISAO_planos_3_niveis_workstation_2026-12-21.

Revises: f6a1c2d3e4b5
"""
from alembic import op
import sqlalchemy as sa

revision = "a1b7c3d5e9f2"
down_revision = "f6a1c2d3e4b5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "instituicoes",
        sa.Column("parceira", sa.Boolean(), nullable=False, server_default="false"),
    )


def downgrade() -> None:
    op.drop_column("instituicoes", "parceira")
