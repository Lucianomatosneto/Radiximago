"""Pasta: novo tipo 'subtracao' (série sem a estrutura pintada — ensino/pesquisa)

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-20

Acrescenta o tipo 'subtracao' ao CHECK de pasta_itens. É a série derivada da
volumetria C-3 (estrutura pintada removida do volume = "o resto"), salva na
pasta pessoal e gateada por RECURSO_VOLUMETRIA_ESTRUTURA. A tomografia original
não muda. (A extração "só da estrutura" entra em PR próprio.)
"""
from typing import Union

from alembic import op

revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, None] = 'b2c3d4e5f6a7'
branch_labels = None
depends_on = None

TIPOS_NOVOS = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d','filme','subtracao')"
TIPOS_ANTIGOS = "tipo in ('reformatacao','rotacao3d','panoramica','recorte','angulo3d','filme')"


def upgrade() -> None:
    op.drop_constraint("ck_pasta_itens_tipo", "pasta_itens", type_="check")
    op.create_check_constraint("ck_pasta_itens_tipo", "pasta_itens", TIPOS_NOVOS)


def downgrade() -> None:
    op.drop_constraint("ck_pasta_itens_tipo", "pasta_itens", type_="check")
    op.create_check_constraint("ck_pasta_itens_tipo", "pasta_itens", TIPOS_ANTIGOS)
