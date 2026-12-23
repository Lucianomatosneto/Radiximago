"""Pintura pessoal ligada ao exame, e não à ficha (RDX-030 / N1-01)

Revision ID: c7d9e1f3a5b8
Revises: b2c4d6e8f0a1
Create Date: 2026-12-23

Acrescenta a segmentacoes_pessoais a imagem e a série pintadas e preenche as
pinturas que já existem. Apagar a ficha deixa de apagar a pintura: ela fica
guardada, sem ficha, até o exame ganhar outra.

A volta não apaga pintura. Se alguma estiver sem ficha, religa à ficha atual do
exame; se o exame não tiver ficha, as colunas novas ficam (a versão anterior do
sistema as ignora) para não se perder de que exame a pintura é.
"""
from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "c7d9e1f3a5b8"
down_revision: Union[str, None] = "b2c4d6e8f0a1"
branch_labels = None
depends_on = None

TABELA = "segmentacoes_pessoais"
FK_FICHA = "segmentacoes_pessoais_curation_id_fkey"
FK_IMAGEM = "fk_segmentacoes_pessoais_imagem"
IX_IMAGEM = "ix_segmentacoes_pessoais_orthanc_reference_id"
IX_SERIE = "ix_segmentacoes_pessoais_series_instance_uid"


def _trocar_regra_da_ficha(ao_apagar: str) -> None:
    op.drop_constraint(FK_FICHA, TABELA, type_="foreignkey")
    op.create_foreign_key(FK_FICHA, TABELA, "curations", ["curation_id"], ["id"], ondelete=ao_apagar)


def upgrade() -> None:
    # as colunas podem ter ficado de uma volta com pintura sem ficha
    existentes = {c["name"] for c in sa.inspect(op.get_bind()).get_columns(TABELA)}
    if "orthanc_reference_id" not in existentes:
        op.add_column(TABELA, sa.Column("orthanc_reference_id", sa.Integer(), nullable=True))
        op.add_column(TABELA, sa.Column("series_instance_uid", sa.String(255), nullable=True))
        op.create_foreign_key(FK_IMAGEM, TABELA, "orthanc_references", ["orthanc_reference_id"], ["id"], ondelete="SET NULL")
        op.create_index(IX_IMAGEM, TABELA, ["orthanc_reference_id"])
        op.create_index(IX_SERIE, TABELA, ["series_instance_uid"])
    op.execute("""
        UPDATE segmentacoes_pessoais s
           SET orthanc_reference_id = r.id, series_instance_uid = r.series_instance_uid
          FROM curations c JOIN orthanc_references r ON r.id = c.orthanc_reference_id
         WHERE c.id = s.curation_id AND s.orthanc_reference_id IS NULL
    """)
    op.alter_column(TABELA, "curation_id", existing_type=sa.Integer(), nullable=True)
    _trocar_regra_da_ficha("SET NULL")


def downgrade() -> None:
    op.execute("""
        UPDATE segmentacoes_pessoais s
           SET curation_id = (
               SELECT c.id FROM curations c JOIN orthanc_references r ON r.id = c.orthanc_reference_id
                WHERE r.id = s.orthanc_reference_id OR (r.em_volume AND r.series_instance_uid = s.series_instance_uid)
                ORDER BY c.id LIMIT 1)
         WHERE s.curation_id IS NULL
    """)
    _trocar_regra_da_ficha("CASCADE")
    sem_ficha = op.get_bind().execute(sa.text("SELECT count(*) FROM segmentacoes_pessoais WHERE curation_id IS NULL")).scalar()
    if sem_ficha:
        print(f"{sem_ficha} pintura(s) sem ficha: mantidas, com as colunas do exame.")
        return
    op.alter_column(TABELA, "curation_id", existing_type=sa.Integer(), nullable=False)
    op.drop_index(IX_SERIE, table_name=TABELA)
    op.drop_index(IX_IMAGEM, table_name=TABELA)
    op.drop_constraint(FK_IMAGEM, TABELA, type_="foreignkey")
    op.drop_column(TABELA, "series_instance_uid")
    op.drop_column(TABELA, "orthanc_reference_id")
