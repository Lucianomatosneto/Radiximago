"""libera o tipo 'filme' nos itens da pasta pessoal (filme de impressao salvo como imagem)

Revision ID: b7c9e1d3f5a7
Revises: e6b8d0f2a4c6
Create Date: 2026-12-13 11:15:00.000000

Aditiva e reversivel: amplia a restricao CHECK de pasta_itens.tipo para aceitar
tambem 'filme' (o filme de impressao do Grupo E montado na tela e salvo em
Minhas imagens como uma imagem DICOM Secondary Capture colorida). Itens antigos
nao mudam.
"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'b7c9e1d3f5a7'
down_revision: Union[str, None] = 'e6b8d0f2a4c6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ANTES = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d')"
_DEPOIS = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d','filme')"


def upgrade() -> None:
    op.drop_constraint('ck_pasta_itens_tipo', 'pasta_itens', type_='check')
    op.create_check_constraint('ck_pasta_itens_tipo', 'pasta_itens', _DEPOIS)


def downgrade() -> None:
    op.drop_constraint('ck_pasta_itens_tipo', 'pasta_itens', type_='check')
    op.create_check_constraint('ck_pasta_itens_tipo', 'pasta_itens', _ANTES)
