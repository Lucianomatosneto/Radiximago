"""segmentações: colunas limiar_min/limiar_max (precisão semiautomática, 21/12/2026)

Acrescenta, nas duas tabelas de segmentação (oficial e pessoal), a faixa de
cinza/HU que define a estrutura dentro da área pintada. Colunas FLOAT anuláveis
(nulo = sem limiar = comportamento atual). Operação não destrutiva.
Ver PLANO_volumetria_semiautomatica_2026-12-21.

Revises: a1b7c3d5e9f2
"""
from alembic import op
import sqlalchemy as sa

revision = "b2c4d6e8f0a1"
down_revision = "a1b7c3d5e9f2"
branch_labels = None
depends_on = None

_TABELAS = ("segmentacoes_curadoria", "segmentacoes_pessoais")


def upgrade() -> None:
    for tabela in _TABELAS:
        op.add_column(tabela, sa.Column("limiar_min", sa.Float(), nullable=True))
        op.add_column(tabela, sa.Column("limiar_max", sa.Float(), nullable=True))


def downgrade() -> None:
    for tabela in _TABELAS:
        op.drop_column(tabela, "limiar_max")
        op.drop_column(tabela, "limiar_min")
