"""roteiros_aula: aula guiada e exercicio da tomografia (Onda 2 da Estacao)

Revision ID: d9e1f3a5b7c9
Revises: c8d0f2a4b6e8
Create Date: 2026-12-05
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d9e1f3a5b7c9"
down_revision: Union[str, None] = "c8d0f2a4b6e8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "roteiros_aula",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("dono_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("orthanc_reference_id", sa.Integer(), sa.ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False),
        sa.Column("serie_uid", sa.String(64), nullable=False),
        sa.Column("titulo", sa.String(80), nullable=False),
        sa.Column("passos", postgresql.JSONB(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_roteiros_aula_id", "roteiros_aula", ["id"])
    op.create_index("ix_roteiros_aula_dono_id", "roteiros_aula", ["dono_id"])
    op.create_index("ix_roteiros_aula_orthanc_reference_id", "roteiros_aula", ["orthanc_reference_id"])
    op.create_index("ix_roteiros_aula_serie_uid", "roteiros_aula", ["serie_uid"])
    op.create_table(
        "roteiros_aula_grupos",
        sa.Column("roteiro_id", sa.Integer(), sa.ForeignKey("roteiros_aula.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("grupo_id", sa.Integer(), sa.ForeignKey("grupos_envio.id", ondelete="CASCADE"), primary_key=True),
    )
    op.create_index("ix_roteiros_aula_grupos_grupo_id", "roteiros_aula_grupos", ["grupo_id"])


def downgrade() -> None:
    op.drop_table("roteiros_aula_grupos")
    op.drop_table("roteiros_aula")
