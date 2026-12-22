"""plano de assinatura (free/pago) em users + tabela downloads_realizados

Fluxo de Acesso v6 (Secoes 3.1 e 8), 20/12/2026.

Adiciona o PLANO de assinatura, uma dimensao SEPARADA do perfil:
- users.plano: 'pago' (default, server_default) = acesso total/sem cota; 'free'
  = usuario publico com cota mensal de download. O server_default='pago'
  garante que TODAS as contas existentes continuem com acesso total, sem
  quebrar o acesso atual.
- users.plano_desde: ancora o calculo mensal da cota do Free (nulavel).

Cria downloads_realizados: um registro por (usuario Free, curadoria) baixada,
para a contagem da cota mensal (so conta curadorias DISTINTAS no mes).

Revision ID: a1b2c3d4e5f6
Revises: e3f5a7c9b1d4
Create Date: 2026-12-20 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a1b2c3d4e5f6'
down_revision: Union[str, None] = 'e3f5a7c9b1d4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Plano de assinatura. server_default='pago' preenche as linhas existentes
    # (nao quebra o acesso atual de ninguem).
    op.add_column(
        'users',
        sa.Column('plano', sa.String(length=10), nullable=False, server_default='pago'),
    )
    op.add_column(
        'users',
        sa.Column('plano_desde', sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        'downloads_realizados',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column(
            'user_id', sa.Integer(),
            sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False,
        ),
        sa.Column('curation_id', sa.Integer(), nullable=False),
        sa.Column('tipo', sa.String(length=8), nullable=False),
        sa.Column(
            'data', sa.DateTime(timezone=True),
            server_default=sa.text('now()'), nullable=False,
        ),
    )
    op.create_index(
        'ix_downloads_realizados_user_id', 'downloads_realizados', ['user_id']
    )
    op.create_index(
        'ix_downloads_realizados_curation_id', 'downloads_realizados', ['curation_id']
    )


def downgrade() -> None:
    op.drop_index('ix_downloads_realizados_curation_id', table_name='downloads_realizados')
    op.drop_index('ix_downloads_realizados_user_id', table_name='downloads_realizados')
    op.drop_table('downloads_realizados')
    op.drop_column('users', 'plano_desde')
    op.drop_column('users', 'plano')
