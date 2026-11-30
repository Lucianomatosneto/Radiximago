"""envio do estudante: dados do paciente e termo de autorizacao (29/11/2026)

Relatorio de auditoria, ponto 14 (decisoes do Luciano): nova tabela
dados_paciente_envio, SEPARADA da imagem. Identificacao (nome, nascimento,
prontuario, queixa) e termo ficam CIFRADOS (app/modules/dados_paciente.py).
A identificacao vira NULL ao ir para a fila da curadoria, ao ser retirada
ou apos 30 dias sem movimento; ficam faixa etaria, sexo e o termo cifrado
(registro para auditoria).

Revision ID: b3d5f7a9c1e2
Revises: e7a9c1d3f5b8
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b3d5f7a9c1e2"
down_revision: Union[str, None] = "e7a9c1d3f5b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "dados_paciente_envio",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("orthanc_reference_id", sa.Integer(),
                  sa.ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True),
        sa.Column("enviado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("atualizado_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("identificacao_cifrada", sa.Text(), nullable=True),
        sa.Column("termo_cifrado", sa.LargeBinary(), nullable=True),
        sa.Column("termo_tipo", sa.String(length=30), nullable=True),
        sa.Column("termo_sha256", sa.String(length=64), nullable=True),
        sa.Column("idade_min", sa.Integer(), nullable=True),
        sa.Column("idade_max", sa.Integer(), nullable=True),
        sa.Column("genero", sa.String(length=15), nullable=True),
        sa.Column("anonimizado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("motivo_anonimizacao", sa.String(length=20), nullable=True),
        sa.UniqueConstraint("orthanc_reference_id", name="uq_dados_paciente_envio_imagem"),
    )
    op.create_index("ix_dados_paciente_envio_orthanc_reference_id", "dados_paciente_envio", ["orthanc_reference_id"])
    op.create_index("ix_dados_paciente_envio_atualizado_em", "dados_paciente_envio", ["atualizado_em"])


def downgrade() -> None:
    op.drop_index("ix_dados_paciente_envio_atualizado_em", table_name="dados_paciente_envio")
    op.drop_index("ix_dados_paciente_envio_orthanc_reference_id", table_name="dados_paciente_envio")
    op.drop_table("dados_paciente_envio")
