"""origem da regiao anatomica do achado (30/11/2026, VTRI)

A ficha passa a guardar se a regiao do achado foi escolhida pelo curador
("curador") ou deduzida pelo sistema a partir do achado ("sugerida").

Achados que ja existem: nao ha como saber o que o curador quis. Regra
conservadora:
- regiao IGUAL a padrao do achado -> "sugerida" (pode ter vindo da deducao);
- regiao DIFERENTE da padrao (ou achado sem padrao) -> "curador" (so o
  curador poderia ter escolhido);
- sem regiao -> nada.

Revision ID: c3e5a7b9d1f2
Revises: b2d4f6a8c1e3
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c3e5a7b9d1f2"
down_revision: Union[str, None] = "b2d4f6a8c1e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# copia FIXA de app/modules/achados.py: REGIAO_PADRAO_POR_ACHADO em 30/11/2026
# (a migracao nao pode mudar se a tabela do codigo mudar depois)
PADRAO = {
    "perda_ossea_horizontal": "periodonto",
    "perda_ossea_vertical": "periodonto",
    "calculo_dentario": "periodonto",
    "alargamento_ligamento_periodontal": "periodonto",
    "lesao_periapical": "regiao_periapical",
    "carie_esmalte": "coroa",
    "carie_dentina": "coroa",
    "carie_proxima_polpa": "coroa",
    "carie_secundaria": "coroa",
    "restauracao_presente": "coroa",
    "restauracao_com_infiltracao": "coroa",
    "coroa_protetica": "coroa",
    "reabsorcao_radicular_externa": "raiz",
    "reabsorcao_radicular_interna": "raiz",
    "fratura_radicular": "raiz",
    "alteracao_seio_maxilar": "seio_maxilar",
}


def upgrade() -> None:
    op.add_column("achados", sa.Column("regiao_origem", sa.String(10), nullable=True))
    conn = op.get_bind()
    conn.execute(sa.text("UPDATE achados SET regiao_origem = 'curador' WHERE regiao_anatomica IS NOT NULL"))
    for tipo, regiao in PADRAO.items():
        conn.execute(
            sa.text("UPDATE achados SET regiao_origem = 'sugerida' WHERE tipo = :tipo AND regiao_anatomica = :regiao"),
            {"tipo": tipo, "regiao": regiao},
        )


def downgrade() -> None:
    op.drop_column("achados", "regiao_origem")
