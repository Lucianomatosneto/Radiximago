"""Linha escudo de cada estrutura pintada na tomografia (RDX-166)

Revision ID: e6a8c0d2f4b7
Revises: c4e6a8f0b2d5
Create Date: 2026-12-27

Cria segmentacoes_escudos. Nenhuma tabela existente muda. A volta apaga só as
linhas escudo desenhadas: a pintura não é tocada.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "e6a8c0d2f4b7"
down_revision: Union[str, None] = "c4e6a8f0b2d5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "segmentacoes_escudos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ficha_id", sa.Integer(), sa.ForeignKey("curations.id", ondelete="CASCADE"), nullable=True),
        sa.Column("dono_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True),
        sa.Column("series_instance_uid", sa.String(255), nullable=True),
        sa.Column("nome", sa.String(60), nullable=False),
        sa.Column("pontos", sa.JSON(), nullable=False),
        sa.Column("corte_inicial", sa.Integer(), nullable=False),
        sa.Column("corte_final", sa.Integer(), nullable=False),
        sa.Column("ligada", sa.Boolean(), nullable=False),
        sa.Column("cortes", sa.Integer(), nullable=False),
        sa.Column("linhas", sa.Integer(), nullable=False),
        sa.Column("colunas", sa.Integer(), nullable=False),
        sa.Column("apagada_lote", sa.String(32), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.CheckConstraint("(dono_id IS NULL) <> (ficha_id IS NULL)", name="ck_segmentacoes_escudos_uma_area"),
    )
    for coluna in ("ficha_id", "dono_id", "orthanc_reference_id", "series_instance_uid", "apagada_lote"):
        op.create_index(f"ix_segmentacoes_escudos_{coluna}", "segmentacoes_escudos", [coluna])


def downgrade() -> None:
    op.drop_table("segmentacoes_escudos")
