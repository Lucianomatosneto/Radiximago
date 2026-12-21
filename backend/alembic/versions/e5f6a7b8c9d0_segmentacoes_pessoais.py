"""Pintura pessoal de estruturas (camada pessoal, todos os perfis)

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-20

Cria a tabela segmentacoes_pessoais: estruturas pintadas PARA USO PRÓPRIO por
qualquer perfil que pode abrir a imagem (privadas por usuario_id). Não altera a
camada oficial (segmentacoes_curadoria). Revisão da D16: todos pintam para si;
só o curador publica no acervo (passo próprio).
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = 'e5f6a7b8c9d0'
down_revision: Union[str, None] = 'd4e5f6a7b8c9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "segmentacoes_pessoais",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("curation_id", sa.Integer(), sa.ForeignKey("curations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("nome", sa.String(length=60), nullable=False),
        sa.Column("dente", sa.Integer(), nullable=True),
        sa.Column("cor", sa.String(length=7), nullable=False),
        sa.Column("mascara", sa.LargeBinary(), nullable=False),
        sa.Column("largura", sa.Integer(), nullable=False),
        sa.Column("altura", sa.Integer(), nullable=False),
        sa.Column("plano", sa.String(length=10), nullable=True),
        sa.Column("corte", sa.Integer(), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.CheckConstraint("dente IS NULL OR (dente BETWEEN 11 AND 48)", name="ck_segmentacoes_pessoais_dente_fdi"),
        sa.CheckConstraint("largura BETWEEN 8 AND 2048 AND altura BETWEEN 8 AND 2048", name="ck_segmentacoes_pessoais_tamanho"),
    )
    op.create_index("ix_segmentacoes_pessoais_id", "segmentacoes_pessoais", ["id"])
    op.create_index("ix_segmentacoes_pessoais_usuario_id", "segmentacoes_pessoais", ["usuario_id"])
    op.create_index("ix_segmentacoes_pessoais_curation_id", "segmentacoes_pessoais", ["curation_id"])


def downgrade() -> None:
    op.drop_index("ix_segmentacoes_pessoais_curation_id", table_name="segmentacoes_pessoais")
    op.drop_index("ix_segmentacoes_pessoais_usuario_id", table_name="segmentacoes_pessoais")
    op.drop_index("ix_segmentacoes_pessoais_id", table_name="segmentacoes_pessoais")
    op.drop_table("segmentacoes_pessoais")
