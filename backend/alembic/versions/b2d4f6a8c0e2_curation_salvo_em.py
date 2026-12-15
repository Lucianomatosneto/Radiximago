"""adiciona salvo_em em curations (item 5: so reserva ao Salvar)

Revision ID: b2d4f6a8c0e2
Revises: a1c3e5b7d9f1
Create Date: 2026-12-08 19:30:00.000000

Coluna aditiva e segura: timestamp NULL. As fichas existentes ficam com
salvo_em = NULL; para elas (que ja estao em uso ha tempo) a tela nunca chama o
"soltar" porque nao foram abertas nesta sessao. Reversivel.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b2d4f6a8c0e2'
down_revision: Union[str, None] = 'a1c3e5b7d9f1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('curations', sa.Column('salvo_em', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('curations', 'salvo_em')
