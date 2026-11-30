"""junta os dois ramos de migracao: modo desafio (PR 168) e MPR (30/11/2026)

O PR 168 (registro do modo desafio) foi escrito antes das migracoes de
dados do paciente, marcacoes locais e MPR. Esta migracao NAO muda nada no
banco: so junta as duas pontas, para o `alembic upgrade head` seguir uma
linha unica. Nao edita a migracao do PR 168 (quem ja a aplicou num teste
local continua compativel).

Revision ID: a1c3e5f7b9d2
Revises: d7f9b1c3e5a6, f9b1d3e5a7c9
"""
from typing import Sequence, Union

revision: str = "a1c3e5f7b9d2"
down_revision: Union[str, Sequence[str], None] = ("d7f9b1c3e5a6", "f9b1d3e5a7c9")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
