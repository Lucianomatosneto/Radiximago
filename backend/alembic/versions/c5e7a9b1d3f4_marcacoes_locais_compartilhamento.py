"""compartilhamento: marcacoes locais de quem responde (29/11/2026)

Relatorio de auditoria, ponto 17: quem recebe uma imagem compartilhada pode
desenhar marcacoes LOCAIS e manda-las junto com a resposta. Ficam so no
registro da resposta (compartilhamentos_imagem.marcacoes_locais), nunca na
ficha da curadoria nem na imagem; somem com o compartilhamento.

Revision ID: c5e7a9b1d3f4
Revises: b3d5f7a9c1e2
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "c5e7a9b1d3f4"
down_revision: Union[str, None] = "b3d5f7a9c1e2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("compartilhamentos_imagem", sa.Column("marcacoes_locais", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("compartilhamentos_imagem", "marcacoes_locais")
