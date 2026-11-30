"""reconstrucoes_mpr: reconstrucao multiplanar salva no estudo (30/11/2026)

Relatorio de auditoria, ponto 30: a tela MPR da Curadoria grava a
reconstrucao como serie nova DENTRO do estudo da tomografia. Esta tabela
guarda autoria, data, parametros e as instancias gravadas (rastreabilidade;
a sincronizacao com o Orthanc nao as importa como imagens novas).

Revision ID: d7f9b1c3e5a6
Revises: c5e7a9b1d3f4
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d7f9b1c3e5a6"
down_revision: Union[str, None] = "c5e7a9b1d3f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "reconstrucoes_mpr",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False),
        sa.Column("criado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("plano", sa.String(10), nullable=False),
        sa.Column("parametros", postgresql.JSONB(), nullable=False),
        sa.Column("serie_uid", sa.String(64), nullable=False),
        sa.Column("numero_serie", sa.Integer(), nullable=False),
        sa.Column("total_cortes", sa.Integer(), nullable=False),
        sa.Column("tamanho_pixel_mm", sa.Float(), nullable=False),
        sa.Column("instancias_orthanc", postgresql.JSONB(), nullable=False),
        sa.CheckConstraint("plano in ('axial','sagital','coronal')", name="ck_reconstrucoes_mpr_plano"),
    )
    op.create_index("ix_reconstrucoes_mpr_orthanc_reference_id", "reconstrucoes_mpr", ["orthanc_reference_id"])


def downgrade() -> None:
    op.drop_index("ix_reconstrucoes_mpr_orthanc_reference_id", table_name="reconstrucoes_mpr")
    op.drop_table("reconstrucoes_mpr")
