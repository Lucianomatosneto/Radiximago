"""Pasta: novo tipo 'extracao' (série só da estrutura pintada — ensino/pesquisa)

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-20

Acrescenta o tipo 'extracao' ao CHECK de pasta_itens. É a série derivada da
volumetria C-3 que mantém as HU reais DENTRO da estrutura pintada e vira para
ar tudo fora ("só a estrutura"), salva na pasta pessoal e gateada por
RECURSO_VOLUMETRIA_ESTRUTURA. A tomografia original não muda.
"""
from typing import Union

from alembic import op

revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, None] = 'c3d4e5f6a7b8'
branch_labels = None
depends_on = None

COM_EXTRACAO = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d','filme','subtracao','extracao')"
SEM_EXTRACAO = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d','filme','subtracao')"


def upgrade() -> None:
    op.drop_constraint("ck_pasta_itens_tipo", "pasta_itens", type_="check")
    op.create_check_constraint("ck_pasta_itens_tipo", "pasta_itens", COM_EXTRACAO)


def downgrade() -> None:
    op.drop_constraint("ck_pasta_itens_tipo", "pasta_itens", type_="check")
    op.create_check_constraint("ck_pasta_itens_tipo", "pasta_itens", SEM_EXTRACAO)
