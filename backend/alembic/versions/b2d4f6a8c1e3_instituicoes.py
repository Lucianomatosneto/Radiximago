"""instituicoes e administrador da instituicao (30/11/2026)

Especificacao de 18/11/2026 (decisoes de 19/11): tabelas instituicoes,
pedidos_instituicao e indicacoes_admin_instituicao; users.instituicao_id e
access_requests.instituicao_id; perfil novo administrador_instituicao no
tipo userrole. O texto livre users.instituicao continua (revisao I9).

Revision ID: b2d4f6a8c1e3
Revises: a1c3e5f7b9d2
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "b2d4f6a8c1e3"
down_revision: Union[str, None] = "a1c3e5f7b9d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'administrador_instituicao'")
    # "administrador_instituicao" tem 25 letras: as colunas que guardam o
    # perfil como texto (aceite dos termos, sugestoes) passam de 20 para 30
    op.alter_column("aceites_termos_uso", "perfil", type_=sa.String(30), existing_nullable=False)
    op.alter_column("sugestoes", "perfil", type_=sa.String(30), existing_nullable=False)
    op.create_table(
        "instituicoes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("nome", sa.String(200), nullable=False),
        sa.Column("sigla", sa.String(30), nullable=True),
        sa.Column("cidade", sa.String(100), nullable=True),
        sa.Column("uf", sa.String(2), nullable=True),
        sa.Column("pais", sa.String(60), nullable=False, server_default="Brasil"),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("situacao", sa.String(20), nullable=False, server_default="ativa"),
        sa.Column("criada_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("aprovada_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("aprovada_em", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_instituicoes_id", "instituicoes", ["id"])
    op.create_index("ix_instituicoes_situacao", "instituicoes", ["situacao"])
    op.create_index("uq_instituicoes_nome", "instituicoes", [sa.text("lower(nome)")], unique=True)
    op.create_table(
        "pedidos_instituicao",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("nome", sa.String(200), nullable=False),
        sa.Column("sigla", sa.String(30), nullable=True),
        sa.Column("cidade", sa.String(100), nullable=True),
        sa.Column("uf", sa.String(2), nullable=True),
        sa.Column("pais", sa.String(60), nullable=False),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("admin_nome", sa.String(150), nullable=False),
        sa.Column("admin_email", sa.String(150), nullable=False),
        sa.Column("admin_cargo", sa.String(150), nullable=True),
        sa.Column("admin_senha_hash", sa.String(255), nullable=False),
        sa.Column("declarou_representar", sa.Boolean(), nullable=False),
        sa.Column("termo_adesao_versao", sa.String(20), nullable=False),
        sa.Column("situacao", sa.String(20), nullable=False),
        sa.Column("motivo_recusa", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("email_confirmado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("token_confirmacao_hash", sa.String(64), nullable=True),
        sa.Column("token_confirmacao_expira_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("tentativas_confirmacao", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("revisado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("revisado_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("instituicao_id", sa.Integer(), sa.ForeignKey("instituicoes.id", ondelete="SET NULL"), nullable=True),
    )
    op.create_index("ix_pedidos_instituicao_id", "pedidos_instituicao", ["id"])
    op.create_index("ix_pedidos_instituicao_admin_email", "pedidos_instituicao", ["admin_email"])
    op.create_index("ix_pedidos_instituicao_situacao", "pedidos_instituicao", ["situacao"])
    op.create_index("ix_pedidos_instituicao_token_confirmacao_hash", "pedidos_instituicao", ["token_confirmacao_hash"], unique=True)
    op.create_table(
        "indicacoes_admin_instituicao",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("instituicao_id", sa.Integer(), sa.ForeignKey("instituicoes.id", ondelete="CASCADE"), nullable=False),
        sa.Column("indicado_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("indicado_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("situacao", sa.String(20), nullable=False, server_default="pendente"),
        sa.Column("criada_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("revisada_por_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("revisada_em", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_indicacoes_admin_instituicao_id", "indicacoes_admin_instituicao", ["id"])
    op.create_index("ix_indicacoes_admin_instituicao_instituicao_id", "indicacoes_admin_instituicao", ["instituicao_id"])
    op.add_column("users", sa.Column("instituicao_id", sa.Integer(), sa.ForeignKey("instituicoes.id", ondelete="SET NULL"), nullable=True))
    op.create_index("ix_users_instituicao_id", "users", ["instituicao_id"])
    op.add_column("access_requests", sa.Column("instituicao_id", sa.Integer(), sa.ForeignKey("instituicoes.id", ondelete="SET NULL"), nullable=True))
    op.create_index("ix_access_requests_instituicao_id", "access_requests", ["instituicao_id"])


def downgrade() -> None:
    op.alter_column("sugestoes", "perfil", type_=sa.String(20), existing_nullable=False)
    op.alter_column("aceites_termos_uso", "perfil", type_=sa.String(20), existing_nullable=False)
    # o valor novo do tipo userrole nao e removido (o PostgreSQL nao permite
    # tirar um valor de um ENUM); contas com esse perfil devem ser revistas antes
    op.drop_index("ix_access_requests_instituicao_id", table_name="access_requests")
    op.drop_column("access_requests", "instituicao_id")
    op.drop_index("ix_users_instituicao_id", table_name="users")
    op.drop_column("users", "instituicao_id")
    op.drop_table("indicacoes_admin_instituicao")
    op.drop_table("pedidos_instituicao")
    op.drop_index("uq_instituicoes_nome", table_name="instituicoes")
    op.drop_table("instituicoes")
