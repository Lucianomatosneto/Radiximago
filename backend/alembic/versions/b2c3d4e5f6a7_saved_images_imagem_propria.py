"""saved_images aceita imagem propria (orthanc_reference) alem de curadoria

Fluxo de Acesso v6, Secao 5 (lacuna 3, Caminho B). "Minhas imagens" passa a
guardar TAMBEM a imagem PROPRIA que o usuario enviou, antes de ela virar
curadoria. Mudanca NAO destrutiva:
- curation_id passa a ser NULAVEL (as linhas existentes continuam validas);
- nova coluna orthanc_reference_id (nulavel, FK para orthanc_references, ON
  DELETE CASCADE);
- UNIQUE (user_id, orthanc_reference_id) para nao duplicar a imagem propria;
- CHECK: exatamente UMA das duas referencias por linha (curadoria XOR propria).

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-20 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, None] = 'a1b2c3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # curation_id deixa de ser obrigatorio (a imagem propria nao tem curadoria)
    op.alter_column('saved_images', 'curation_id', existing_type=sa.Integer(), nullable=True)
    # imagem propria enviada pelo usuario (sem curadoria)
    op.add_column(
        'saved_images',
        sa.Column('orthanc_reference_id', sa.Integer(), nullable=True),
    )
    op.create_index(
        'ix_saved_images_orthanc_reference_id', 'saved_images', ['orthanc_reference_id']
    )
    op.create_foreign_key(
        'fk_saved_images_orthanc_reference', 'saved_images', 'orthanc_references',
        ['orthanc_reference_id'], ['id'], ondelete='CASCADE',
    )
    op.create_unique_constraint(
        'uq_saved_images_usuario_referencia', 'saved_images', ['user_id', 'orthanc_reference_id']
    )
    # exatamente uma das duas referencias por linha
    op.create_check_constraint(
        'ck_saved_images_uma_referencia', 'saved_images',
        'num_nonnulls(curation_id, orthanc_reference_id) = 1',
    )


def downgrade() -> None:
    op.drop_constraint('ck_saved_images_uma_referencia', 'saved_images', type_='check')
    op.drop_constraint('uq_saved_images_usuario_referencia', 'saved_images', type_='unique')
    op.drop_constraint('fk_saved_images_orthanc_reference', 'saved_images', type_='foreignkey')
    op.drop_index('ix_saved_images_orthanc_reference_id', table_name='saved_images')
    op.drop_column('saved_images', 'orthanc_reference_id')
    # volta curation_id a NOT NULL (so possivel se nao houver linhas de imagem propria)
    op.alter_column('saved_images', 'curation_id', existing_type=sa.Integer(), nullable=False)
