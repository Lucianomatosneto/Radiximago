"""vocabulario_ligacao_decs: ligacoes termo do Radix -> DeCS e rotulos por idioma (06/12/2026, fase F3)

Camada de CURADORIA (o que o Radix decide sobre o DeCS). So cria tabelas
novas; nao altera termos_vocabulario nem o esquema terminologia.
- vocabulario_mapeamento: termo -> descritor (edicao fixa), tipo SKOS e
  situacao a_conferir/validado/rejeitado (decisao do curador, com autor e data);
- vocabulario_rotulo: nome do termo em pt/en/es/fr, origem radix/decs/equipe.

Desfazer: alembic downgrade a2c4e6f8b0d1 (apaga so estas duas tabelas).

Revision ID: b4e6a8c0d2f4
Revises: a2c4e6f8b0d1
Create Date: 2026-12-06
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b4e6a8c0d2f4"
down_revision: Union[str, None] = "a2c4e6f8b0d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vocabulario_mapeamento",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("termo_id", sa.Integer(), sa.ForeignKey("termos_vocabulario.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("edicao_id", sa.Integer(), sa.ForeignKey("terminologia.edicao.id"), nullable=False),
        sa.Column("descritor_ui", sa.String(20), nullable=False, index=True),
        sa.Column("tipo", sa.String(12), nullable=False),
        sa.Column("situacao", sa.String(12), nullable=False, server_default="a_conferir"),
        sa.Column("origem", sa.String(60), nullable=False),
        sa.Column("justificativa", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("decidido_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("decidido_em", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("termo_id", "edicao_id", "descritor_ui", name="uq_vocabulario_mapeamento"),
        sa.CheckConstraint("tipo in ('exactMatch','closeMatch','broadMatch','narrowMatch','relatedMatch')",
                           name="ck_vocabulario_mapeamento_tipo"),
        sa.CheckConstraint("situacao in ('a_conferir','validado','rejeitado')",
                           name="ck_vocabulario_mapeamento_situacao"),
    )
    op.create_table(
        "vocabulario_rotulo",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("termo_id", sa.Integer(), sa.ForeignKey("termos_vocabulario.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("idioma", sa.String(5), nullable=False),
        sa.Column("rotulo", sa.String(200), nullable=False),
        sa.Column("origem", sa.String(8), nullable=False),
        sa.Column("situacao", sa.String(12), nullable=False, server_default="a_conferir"),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("validado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("validado_em", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("termo_id", "idioma", name="uq_vocabulario_rotulo"),
        sa.CheckConstraint("idioma in ('pt','en','es','fr')", name="ck_vocabulario_rotulo_idioma"),
        sa.CheckConstraint("origem in ('radix','decs','equipe')", name="ck_vocabulario_rotulo_origem"),
        sa.CheckConstraint("situacao in ('a_conferir','validado')", name="ck_vocabulario_rotulo_situacao"),
    )


def downgrade() -> None:
    op.drop_table("vocabulario_rotulo")
    op.drop_table("vocabulario_mapeamento")
