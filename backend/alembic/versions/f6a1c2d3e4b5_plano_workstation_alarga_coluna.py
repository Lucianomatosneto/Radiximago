"""plano: alarga users.plano para caber 'workstation' (21/12/2026)

A coluna users.plano era VARCHAR(10); o novo valor 'workstation' tem 11
caracteres e nao caberia. Esta migration so ALARGA o tipo para VARCHAR(20)
(operacao nao destrutiva: nenhum dado muda, nenhum valor atual e invalidado).

Decisao: DECISAO_planos_3_niveis_workstation_2026-12-21.

Revises: e5f6a7b8c9d0
"""
from alembic import op
import sqlalchemy as sa

revision = "f6a1c2d3e4b5"
down_revision = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "users",
        "plano",
        existing_type=sa.String(length=10),
        type_=sa.String(length=20),
        existing_nullable=False,
        existing_server_default="pago",
    )


def downgrade() -> None:
    # Volta para VARCHAR(10). So e seguro se nao houver usuario com plano
    # 'workstation' (11 chars); por isso rebaixe esses planos antes, se preciso.
    op.alter_column(
        "users",
        "plano",
        existing_type=sa.String(length=20),
        type_=sa.String(length=10),
        existing_nullable=False,
        existing_server_default="pago",
    )
