"""modo de curadoria (completa / metadados) — P7 duas situacoes de curadoria

Revision ID: c8e0a2f4b6d8
Revises: b7c9e1d3f5a7
Create Date: 2026-12-13 16:45:00.000000

Aditiva e reversivel: acrescenta `modo_curadoria` em `curations`, com padrao
'completa' (todas as fichas existentes continuam como curadoria cheia). O valor
'metadados' marca a imagem curada so por anonimizacao + metadados (idade, genero,
tipo, dentes/regiao), sem patologia curada. Restricao CHECK garante os dois
unicos valores.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'c8e0a2f4b6d8'
down_revision: Union[str, None] = 'b7c9e1d3f5a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "curations",
        sa.Column("modo_curadoria", sa.String(length=12), nullable=False, server_default="completa"),
    )
    op.create_index("ix_curations_modo_curadoria", "curations", ["modo_curadoria"])
    op.create_check_constraint(
        "ck_curation_modo", "curations", "modo_curadoria in ('completa','metadados')"
    )


def downgrade() -> None:
    op.drop_constraint("ck_curation_modo", "curations", type_="check")
    op.drop_index("ix_curations_modo_curadoria", table_name="curations")
    op.drop_column("curations", "modo_curadoria")
