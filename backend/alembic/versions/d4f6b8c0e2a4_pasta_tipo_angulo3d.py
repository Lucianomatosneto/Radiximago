"""libera o tipo 'angulo3d' nos itens da pasta pessoal (angulos do 3D escolhidos)

Revision ID: d4f6b8c0e2a4
Revises: c3e5a7b9d1f3
Create Date: 2026-12-09 10:50:00.000000

Aditiva e reversivel: amplia a restricao CHECK de pasta_itens.tipo para aceitar
tambem 'angulo3d' (os angulos do 3D escolhidos pela pessoa, salvos na pasta
pessoal como imagens DICOM Secondary Capture). Itens antigos nao mudam.
"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'd4f6b8c0e2a4'
down_revision: Union[str, None] = 'c3e5a7b9d1f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ANTES = "tipo in ('reformatacao','rotacao3d','panoramica','recorte')"
_DEPOIS = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d')"


def upgrade() -> None:
    op.drop_constraint('ck_pasta_itens_tipo', 'pasta_itens', type_='check')
    op.create_check_constraint('ck_pasta_itens_tipo', 'pasta_itens', _DEPOIS)


def downgrade() -> None:
    op.drop_constraint('ck_pasta_itens_tipo', 'pasta_itens', type_='check')
    op.create_check_constraint('ck_pasta_itens_tipo', 'pasta_itens', _ANTES)
