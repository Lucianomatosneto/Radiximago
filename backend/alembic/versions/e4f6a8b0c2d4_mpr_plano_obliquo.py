"""reconstrucoes_mpr: plano "obliquo" (serie por angulacao da Estacao de trabalho)

Revision ID: e4f6a8b0c2d4
Revises: c3e5a7b9d1f2
Create Date: 2026-11-30

Estacao de trabalho, etapa 1b (30/11/2026): as series geradas pela
angulacao escolhida ficam registradas na mesma tabela das MPR salvas, com
plano = "obliquo". So a regra (CHECK) do plano muda; nenhum dado muda.
"""

from typing import Sequence, Union

from alembic import op

revision: str = "e4f6a8b0c2d4"
down_revision: Union[str, None] = "c3e5a7b9d1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint("ck_reconstrucoes_mpr_plano", "reconstrucoes_mpr", type_="check")
    op.create_check_constraint(
        "ck_reconstrucoes_mpr_plano", "reconstrucoes_mpr", "plano in ('axial','sagital','coronal','obliquo')"
    )


def downgrade() -> None:
    # as series por angulacao ja gravadas impediriam a regra antiga
    op.execute("DELETE FROM reconstrucoes_mpr WHERE plano = 'obliquo'")
    op.drop_constraint("ck_reconstrucoes_mpr_plano", "reconstrucoes_mpr", type_="check")
    op.create_check_constraint(
        "ck_reconstrucoes_mpr_plano", "reconstrucoes_mpr", "plano in ('axial','sagital','coronal')"
    )
