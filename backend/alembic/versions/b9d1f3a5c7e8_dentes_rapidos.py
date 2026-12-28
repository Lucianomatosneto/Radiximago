"""Pontos do Dente rapido guardados com a estrutura (RDX-207)

Revision ID: b9d1f3a5c7e8
Revises: a8c0e2f4d6b9
Create Date: 2026-12-28

Cria segmentacoes_dentes_rapidos. Nenhuma tabela existente muda. A volta apaga só os
pontos guardados: a pintura não é tocada.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "b9d1f3a5c7e8"
down_revision: Union[str, None] = "a8c0e2f4d6b9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "segmentacoes_dentes_rapidos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dono_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True),
        sa.Column("series_instance_uid", sa.String(255), nullable=True),
        sa.Column("nome", sa.String(60), nullable=False),
        sa.Column("pontos", sa.JSON(), nullable=False),
        sa.Column("raizes", sa.Integer(), nullable=False),
        sa.Column("cortes", sa.JSON(), nullable=False),
        sa.Column("limiar_min", sa.Float(), nullable=True),
        sa.Column("limiar_max", sa.Float(), nullable=True),
        sa.Column("apagada_lote", sa.String(32), nullable=True),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
    )
    for coluna in ("dono_id", "orthanc_reference_id", "series_instance_uid", "apagada_lote"):
        op.create_index(f"ix_segmentacoes_dentes_rapidos_{coluna}", "segmentacoes_dentes_rapidos", [coluna])


def downgrade() -> None:
    op.drop_table("segmentacoes_dentes_rapidos")
