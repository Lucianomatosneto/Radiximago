"""vocabulario_definicao: definicao do termo por idioma, escrita pela equipe (07/12/2026)

Pedido do Luciano: a descricao do descritor aparece no idioma do site. So
CRIA uma tabela nova; a definicao antiga (termos_vocabulario.definicao) nao
muda nem e copiada - continua valendo como reserva. A definicao oficial do
DeCS e lida do esquema terminologia (nunca copiada para esta tabela).

Desfazer: alembic downgrade d8f0b2c4e6a8 (apaga so esta tabela).

Revision ID: e0a2c4e6f8b0
Revises: d8f0b2c4e6a8
Create Date: 2026-12-07
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e0a2c4e6f8b0"
down_revision: Union[str, None] = "d8f0b2c4e6a8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vocabulario_definicao",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("termo_id", sa.Integer(), sa.ForeignKey("termos_vocabulario.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("idioma", sa.String(2), nullable=False),
        sa.Column("texto", sa.Text(), nullable=False),
        sa.Column("fonte", sa.String(300), nullable=False),
        sa.Column("atualizado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("termo_id", "idioma", name="uq_vocabulario_definicao"),
        sa.CheckConstraint("idioma in ('pt','en','es','fr')", name="ck_vocabulario_definicao_idioma"),
    )


def downgrade() -> None:
    op.drop_table("vocabulario_definicao")
