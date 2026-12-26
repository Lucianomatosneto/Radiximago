"""Estruturas apagadas que dá para recuperar (RDX-156)

Revision ID: c4e6a8f0b2d5
Revises: a2c4e6f8b0d3
Create Date: 2026-12-25

Cria segmentacoes_apagadas. Nenhuma tabela existente muda. A volta apaga só as
estruturas que já tinham sido apagadas na tela: a pintura atual não é tocada.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "c4e6a8f0b2d5"
down_revision: Union[str, None] = "a2c4e6f8b0d3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "segmentacoes_apagadas",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("lote", sa.String(32), nullable=False),
        sa.Column("apagada_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("dono_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("criado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("curation_id", sa.Integer(), sa.ForeignKey("curations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True),
        sa.Column("series_instance_uid", sa.String(255), nullable=True),
        sa.Column("nome", sa.String(60), nullable=False),
        sa.Column("dente", sa.Integer(), nullable=True),
        sa.Column("cor", sa.String(7), nullable=False),
        sa.Column("mascara", sa.LargeBinary(), nullable=False),
        sa.Column("largura", sa.Integer(), nullable=False),
        sa.Column("altura", sa.Integer(), nullable=False),
        sa.Column("plano", sa.String(10), nullable=False),
        sa.Column("corte", sa.Integer(), nullable=False),
        sa.Column("limiar_min", sa.Float(), nullable=True),
        sa.Column("limiar_max", sa.Float(), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=True),
    )
    for coluna in ("lote", "apagada_em", "dono_id", "curation_id", "orthanc_reference_id", "series_instance_uid"):
        op.create_index(f"ix_segmentacoes_apagadas_{coluna}", "segmentacoes_apagadas", [coluna])


def downgrade() -> None:
    op.drop_table("segmentacoes_apagadas")
