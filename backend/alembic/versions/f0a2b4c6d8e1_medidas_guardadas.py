"""Medidas que ficam guardadas (RDX-036 / R-02)

Revision ID: f0a2b4c6d8e1
Revises: e9f1a3b5c7d0
Create Date: 2026-12-23

Cria medidas_guardadas e medidas_versoes. Nenhuma tabela existente muda. A volta
apaga as medidas guardadas; imagens, fichas e pinturas nao sao tocadas.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "f0a2b4c6d8e1"
down_revision: Union[str, None] = "e9f1a3b5c7d0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "medidas_guardadas",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("serie_uid", sa.String(64), nullable=False),
        sa.Column("itens", sa.JSON(), nullable=False),
        sa.Column("versao", sa.Integer(), nullable=False),
        sa.Column("salva_em", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("usuario_id", "serie_uid", name="uq_medidas_guardadas_pessoa_serie"),
    )
    op.create_index("ix_medidas_guardadas_serie_uid", "medidas_guardadas", ["serie_uid"])
    op.create_table(
        "medidas_versoes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("medidas_id", sa.Integer(), sa.ForeignKey("medidas_guardadas.id", ondelete="CASCADE"), nullable=False),
        sa.Column("itens", sa.JSON(), nullable=False),
        sa.Column("salva_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("guardada_em", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_medidas_versoes_medidas_id", "medidas_versoes", ["medidas_id"])


def downgrade() -> None:
    op.drop_table("medidas_versoes")
    op.drop_table("medidas_guardadas")
