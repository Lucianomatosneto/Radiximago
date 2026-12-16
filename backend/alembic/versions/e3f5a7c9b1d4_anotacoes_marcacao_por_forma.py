"""anotacoes pessoais por forma (seta/oval/retangulo) com descritor de apoio

Adiciona a marcacao PESSOAL por forma na tabela anotacoes_imagem, usada na
tela de Imagens selecionadas no lugar da nota de texto. Tudo opcional e
nulavel: as notas de texto antigas continuam validas (forma/geometria NULL).
A geometria reusa o formato de Marcacao (curation/schemas.py). O descritor
oficial (DeCS) e so APOIO, opcional, e nunca vira curadoria publicada.

Revision ID: e3f5a7c9b1d4
Revises: c8e0a2f4b6d8
Create Date: 2026-12-16 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


# revision identifiers, used by Alembic.
revision: str = 'e3f5a7c9b1d4'
down_revision: Union[str, None] = 'c8e0a2f4b6d8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # colunas novas, todas nulaveis (nao quebram as notas de texto ja salvas)
    op.add_column('anotacoes_imagem', sa.Column('forma', sa.String(length=20), nullable=True))
    op.add_column('anotacoes_imagem', sa.Column('geometria', JSONB(), nullable=True))
    op.add_column('anotacoes_imagem', sa.Column('descritor_codigo', sa.String(length=50), nullable=True))
    op.add_column('anotacoes_imagem', sa.Column('descritor_rotulo', sa.String(length=300), nullable=True))
    # uma marcacao por forma nao precisa de texto: texto passa a aceitar NULL
    op.alter_column('anotacoes_imagem', 'texto', existing_type=sa.Text(), nullable=True)


def downgrade() -> None:
    # notas sem texto (marcacoes por forma) ganham texto vazio antes de voltar
    # o NOT NULL, para o alter nao falhar
    op.execute("UPDATE anotacoes_imagem SET texto = '' WHERE texto IS NULL")
    op.alter_column('anotacoes_imagem', 'texto', existing_type=sa.Text(), nullable=False)
    op.drop_column('anotacoes_imagem', 'descritor_rotulo')
    op.drop_column('anotacoes_imagem', 'descritor_codigo')
    op.drop_column('anotacoes_imagem', 'geometria')
    op.drop_column('anotacoes_imagem', 'forma')
