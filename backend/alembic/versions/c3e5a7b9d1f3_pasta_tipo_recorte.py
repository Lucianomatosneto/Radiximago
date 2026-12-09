"""libera o tipo 'recorte' nos itens da pasta pessoal (recorte de cortes)

Revision ID: c3e5a7b9d1f3
Revises: b2d4f6a8c0e2
Create Date: 2026-12-08 23:40:00.000000

Aditiva e reversível: só amplia a restrição CHECK de pasta_itens.tipo para
aceitar também 'recorte' (o recorte de um intervalo de cortes salvo na pasta
pessoal). Itens antigos não mudam.
"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'c3e5a7b9d1f3'
down_revision: Union[str, None] = 'b2d4f6a8c0e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ANTES = "tipo in ('reformatacao','rotacao3d','panoramica')"
_DEPOIS = "tipo in ('reformatacao','rotacao3d','panoramica','recorte')"


def upgrade() -> None:
    op.drop_constraint('ck_pasta_itens_tipo', 'pasta_itens', type_='check')
    op.create_check_constraint('ck_pasta_itens_tipo', 'pasta_itens', _DEPOIS)


def downgrade() -> None:
    op.drop_constraint('ck_pasta_itens_tipo', 'pasta_itens', type_='check')
    op.create_check_constraint('ck_pasta_itens_tipo', 'pasta_itens', _ANTES)
