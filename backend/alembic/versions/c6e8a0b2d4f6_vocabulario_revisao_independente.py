"""vocabulario_revisao_independente: parecer de cada revisor por ligacao (07/12/2026, fase F6)

Para medir a concordancia (kappa de Cohen) entre a professora e um segundo
revisor sobre as ligacoes termo do Radix -> DeCS. So cria uma tabela nova;
nao altera vocabulario_mapeamento nem o esquema terminologia.

Desfazer: alembic downgrade b4e6a8c0d2f4 (apaga so esta tabela e os pareceres).

Revision ID: c6e8a0b2d4f6
Revises: b4e6a8c0d2f4
Create Date: 2026-12-07
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c6e8a0b2d4f6"
down_revision: Union[str, None] = "b4e6a8c0d2f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vocabulario_revisao_independente",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("mapeamento_id", sa.Integer(), sa.ForeignKey("vocabulario_mapeamento.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("revisor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False,
                  index=True),
        sa.Column("categoria", sa.String(12), nullable=False),
        sa.Column("comentario", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("mapeamento_id", "revisor_id", name="uq_vocabulario_revisao_independente"),
        sa.CheckConstraint("categoria in ('exactMatch','closeMatch','broadMatch','narrowMatch','relatedMatch',"
                           "'rejeitar')", name="ck_vocabulario_revisao_categoria"),
    )


def downgrade() -> None:
    op.drop_table("vocabulario_revisao_independente")
