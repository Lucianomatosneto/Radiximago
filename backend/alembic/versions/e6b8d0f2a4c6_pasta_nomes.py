"""nome editavel da "Pasta do exame" por (pessoa, estudo) (11/12/2026)

Tabela nova e aditiva: pasta_nomes guarda o rotulo que a pessoa deu a sua
"Pasta do exame" de um estudo. Um por (usuario, estudo). Nenhuma tabela
existente e tocada. So um rotulo pessoal: nao guarda dado do paciente (o
estudo ja e anonimo). Apagada junto com a conta (ondelete CASCADE).

Revision ID: e6b8d0f2a4c6
Revises: d4f6b8c0e2a4
Create Date: 2026-12-11 10:10:00.000000
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e6b8d0f2a4c6"
down_revision: Union[str, None] = "d4f6b8c0e2a4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "pasta_nomes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("estudo_uid", sa.String(length=64), nullable=False),
        sa.Column("nome", sa.String(length=60), nullable=False, server_default=""),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("usuario_id", "estudo_uid", name="uq_pasta_nomes_usuario_estudo"),
    )
    op.create_index("ix_pasta_nomes_usuario_id", "pasta_nomes", ["usuario_id"])


def downgrade() -> None:
    op.drop_index("ix_pasta_nomes_usuario_id", table_name="pasta_nomes")
    op.drop_table("pasta_nomes")
