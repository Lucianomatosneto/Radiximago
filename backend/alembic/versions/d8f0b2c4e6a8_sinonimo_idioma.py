"""sinonimos_termo.idioma: idioma de cada sinonimo (07/12/2026)

Pedido do Luciano: no site em portugues aparecem so os sinonimos em
portugues; em ingles, so os em ingles; e assim por diante. A carga do VTRI
(29/11/2026) guardou sinonimos em pt, en e es na mesma lista, sem dizer o
idioma. Esta migracao so ACRESCENTA a coluna (vazia = portugues, como eram
os sinonimos escritos pelos curadores). Quem preenche o idioma dos
sinonimos antigos e o script scripts/classificar_idioma_sinonimos.py, que
primeiro so simula e so grava com --aplicar.

Desfazer: alembic downgrade c6e8a0b2d4f6 (apaga so a coluna).

Revision ID: d8f0b2c4e6a8
Revises: c6e8a0b2d4f6
Create Date: 2026-12-07
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d8f0b2c4e6a8"
down_revision: Union[str, None] = "c6e8a0b2d4f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("sinonimos_termo", sa.Column("idioma", sa.String(2), nullable=True))
    op.create_check_constraint("ck_sinonimos_termo_idioma", "sinonimos_termo",
                               "idioma is null or idioma in ('pt','en','es','fr')")


def downgrade() -> None:
    op.drop_constraint("ck_sinonimos_termo_idioma", "sinonimos_termo", type_="check")
    op.drop_column("sinonimos_termo", "idioma")
