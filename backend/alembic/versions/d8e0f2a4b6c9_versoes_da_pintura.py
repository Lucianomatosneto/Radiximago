"""Versões anteriores da pintura (RDX-035 / R-01)

Revision ID: d8e0f2a4b6c9
Revises: c7d9e1f3a5b8
Create Date: 2026-12-23

Cria segmentacoes_versoes. Nenhuma tabela existente muda. A volta apaga só as
versões anteriores: a pintura atual não é tocada.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "d8e0f2a4b6c9"
down_revision: Union[str, None] = "c7d9e1f3a5b8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "segmentacoes_versoes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("pessoal_id", sa.Integer(), sa.ForeignKey("segmentacoes_pessoais.id", ondelete="CASCADE"), nullable=True),
        sa.Column("curadoria_id", sa.Integer(), sa.ForeignKey("segmentacoes_curadoria.id", ondelete="CASCADE"), nullable=True),
        sa.Column("mascara", sa.LargeBinary(), nullable=False),
        sa.Column("largura", sa.Integer(), nullable=False),
        sa.Column("altura", sa.Integer(), nullable=False),
        sa.Column("pixels", sa.Integer(), nullable=False),
        sa.Column("salva_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("guardada_em", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("(pessoal_id IS NULL) <> (curadoria_id IS NULL)", name="ck_segmentacoes_versoes_uma_area"),
    )
    for coluna in ("pessoal_id", "curadoria_id"):
        op.create_index(f"ix_segmentacoes_versoes_{coluna}", "segmentacoes_versoes", [coluna])


def downgrade() -> None:
    op.drop_table("segmentacoes_versoes")
