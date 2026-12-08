"""adiciona descricao em roteiros_aula (Minhas aulas, item 8.3)

Revision ID: a1c3e5b7d9f1
Revises: e0a2c4e6f8b0
Create Date: 2026-12-08 17:40:00.000000

Coluna aditiva e segura: NOT NULL com valor padrao "" (as aulas existentes
ficam com descricao vazia). Nao toca dados nem outras colunas. Reversivel.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a1c3e5b7d9f1'
down_revision: Union[str, None] = 'e0a2c4e6f8b0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'roteiros_aula',
        sa.Column('descricao', sa.Text(), nullable=False, server_default=''),
    )


def downgrade() -> None:
    op.drop_column('roteiros_aula', 'descricao')
