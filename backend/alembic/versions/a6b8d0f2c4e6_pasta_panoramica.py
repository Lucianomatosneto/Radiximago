"""pasta_itens: novo tipo "panoramica" (panoramica + cortes transversais da Estacao)

Revision ID: a6b8d0f2c4e6
Revises: f5a7c9e1b3d5
Create Date: 2026-12-04
"""

from typing import Sequence, Union

from alembic import op

revision: str = "a6b8d0f2c4e6"
down_revision: Union[str, None] = "f5a7c9e1b3d5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint("ck_pasta_itens_tipo", "pasta_itens", type_="check")
    op.create_check_constraint("ck_pasta_itens_tipo", "pasta_itens", "tipo in ('reformatacao','rotacao3d','panoramica')")


def downgrade() -> None:
    # as panoramicas da pasta saem antes (o tipo deixa de existir); as imagens
    # no Orthanc ficam sem registro e podem ser apagadas pelo administrador
    op.execute("DELETE FROM pasta_itens WHERE tipo = 'panoramica'")
    op.drop_constraint("ck_pasta_itens_tipo", "pasta_itens", type_="check")
    op.create_check_constraint("ck_pasta_itens_tipo", "pasta_itens", "tipo in ('reformatacao','rotacao3d')")
