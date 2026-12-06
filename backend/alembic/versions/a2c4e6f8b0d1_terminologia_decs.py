"""terminologia: esquema somente leitura para o DeCS 2026 (06/12/2026, fase F1)

Cria o esquema "terminologia" (camada de REFERENCIA) com as tabelas da
edicao oficial do DeCS. NAO altera nenhuma tabela existente.

Protecao (requisito "a curadoria nunca altera o dado original do DeCS"):
um gatilho em cada tabela RECUSA INSERT, UPDATE, DELETE e TRUNCATE, a nao ser
dentro da transacao do importador, que liga a marca
radix.terminologia_importador = 'sim' com SET LOCAL (vale so ate o fim
daquela transacao). Ver app/modules/terminologia/importacao.py.

Desfazer (alembic downgrade): apaga o esquema inteiro (so dados de
referencia, que podem ser reimportados dos XML originais).

Revision ID: a2c4e6f8b0d1
Revises: e1a3c5e7b9d2
Create Date: 2026-12-06
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "a2c4e6f8b0d1"
down_revision: Union[str, None] = "e1a3c5e7b9d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

E = "terminologia"
TABELAS = ("fonte", "edicao", "importacao", "arquivo_importado", "descritor", "descritor_arvore",
           "descritor_texto", "conceito", "termo", "nota_escopo", "relacao_conceito")


def upgrade() -> None:
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {E}")
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")

    op.create_table(
        "fonte",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("sigla", sa.String(20), nullable=False, unique=True),
        sa.Column("nome", sa.String(200), nullable=False),
        sa.Column("detentor", sa.String(200), nullable=False),
        sa.Column("aviso_copyright", sa.Text(), nullable=False),
        sa.Column("url_oficial", sa.String(300), nullable=True),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        schema=E,
    )
    op.create_table(
        "edicao",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("fonte_id", sa.Integer(), sa.ForeignKey(f"{E}.fonte.id"), nullable=False),
        sa.Column("versao", sa.String(20), nullable=False),
        sa.Column("referencia_licenca", sa.String(60), nullable=True),
        sa.Column("data_licenca", sa.Date(), nullable=True),
        sa.Column("vencimento_licenca", sa.Date(), nullable=True),
        sa.Column("situacao", sa.String(12), nullable=False, server_default="importando"),
        sa.Column("criado_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("ativada_em", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("fonte_id", "versao", name="uq_terminologia_edicao_versao"),
        sa.CheckConstraint("situacao in ('importando','ativa','arquivada')", name="ck_terminologia_edicao_situacao"),
        schema=E,
    )
    # so UMA edicao ativa por fonte
    op.execute(f"CREATE UNIQUE INDEX uq_terminologia_edicao_uma_ativa ON {E}.edicao (fonte_id) "
               "WHERE situacao = 'ativa'")
    op.create_table(
        "importacao",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("edicao_id", sa.Integer(), sa.ForeignKey(f"{E}.edicao.id", ondelete="CASCADE"), nullable=False),
        sa.Column("iniciada_em", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("concluida_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("executada_por", sa.String(120), nullable=True),
        sa.Column("situacao", sa.String(14), nullable=False, server_default="em_andamento"),
        sa.Column("contagens", JSONB(), nullable=True),
        sa.CheckConstraint("situacao in ('em_andamento','concluida','falhou')",
                           name="ck_terminologia_importacao_situacao"),
        schema=E,
    )
    op.create_table(
        "arquivo_importado",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("importacao_id", sa.Integer(), sa.ForeignKey(f"{E}.importacao.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("idioma", sa.String(5), nullable=False),
        sa.Column("nome_arquivo", sa.String(200), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("bytes", sa.BigInteger(), nullable=False),
        sa.Column("registros", sa.Integer(), nullable=False),
        schema=E,
    )
    op.create_table(
        "descritor",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("edicao_id", sa.Integer(), sa.ForeignKey(f"{E}.edicao.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ui", sa.String(20), nullable=False),
        sa.Column("classe", sa.String(5), nullable=True),
        sa.Column("data_criacao", sa.Date(), nullable=True),
        sa.Column("data_revisao", sa.Date(), nullable=True),
        sa.UniqueConstraint("edicao_id", "ui", name="uq_terminologia_descritor_ui"),
        schema=E,
    )
    op.create_table(
        "descritor_arvore",
        sa.Column("descritor_id", sa.Integer(), sa.ForeignKey(f"{E}.descritor.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("numero", sa.String(80), primary_key=True),
        schema=E,
    )
    # navegar pela arvore (ex.: tudo abaixo de C07.793 - doencas dentarias)
    op.execute(f"CREATE INDEX ix_terminologia_arvore_numero ON {E}.descritor_arvore (numero text_pattern_ops)")
    op.create_table(
        "descritor_texto",
        sa.Column("descritor_id", sa.Integer(), sa.ForeignKey(f"{E}.descritor.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("idioma", sa.String(5), primary_key=True),
        sa.Column("nome", sa.Text(), nullable=True),
        sa.Column("anotacao", sa.Text(), nullable=True),
        schema=E,
    )
    op.create_table(
        "conceito",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("descritor_id", sa.Integer(), sa.ForeignKey(f"{E}.descritor.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("ui", sa.String(20), nullable=False),
        sa.Column("preferido", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.UniqueConstraint("descritor_id", "ui", name="uq_terminologia_conceito_ui"),
        schema=E,
    )
    op.create_table(
        "termo",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("edicao_id", sa.Integer(), sa.ForeignKey(f"{E}.edicao.id", ondelete="CASCADE"), nullable=False),
        sa.Column("conceito_id", sa.Integer(), sa.ForeignKey(f"{E}.conceito.id", ondelete="CASCADE"),
                  nullable=False, index=True),
        sa.Column("idioma", sa.String(5), nullable=False),
        sa.Column("texto", sa.Text(), nullable=False),
        sa.Column("texto_normalizado", sa.Text(), nullable=False),
        sa.Column("term_ui", sa.String(20), nullable=True),
        sa.Column("preferido_conceito", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("preferido_registro", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("permutado", sa.Boolean(), nullable=True),
        sa.Column("origem", sa.String(14), nullable=False),
        sa.UniqueConstraint("conceito_id", "idioma", "texto_normalizado", name="uq_terminologia_termo"),
        sa.CheckConstraint("idioma in ('en','pt','es','es-ES','fr')", name="ck_terminologia_termo_idioma"),
        sa.CheckConstraint("origem in ('mesh','bireme','bireme_local')", name="ck_terminologia_termo_origem"),
        schema=E,
    )
    # busca exata (texto igual) e por aproximacao (autocompletar, erro de digitacao)
    op.execute(f"CREATE INDEX ix_terminologia_termo_edicao_texto ON {E}.termo (edicao_id, texto_normalizado)")
    op.execute(f"CREATE INDEX ix_terminologia_termo_trgm ON {E}.termo USING gin (texto_normalizado gin_trgm_ops)")
    op.create_table(
        "nota_escopo",
        sa.Column("conceito_id", sa.Integer(), sa.ForeignKey(f"{E}.conceito.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("idioma", sa.String(5), primary_key=True),
        sa.Column("texto", sa.Text(), nullable=False),
        schema=E,
    )
    op.create_table(
        "relacao_conceito",
        sa.Column("descritor_id", sa.Integer(), sa.ForeignKey(f"{E}.descritor.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("tipo", sa.String(3), primary_key=True),
        sa.Column("conceito_de_ui", sa.String(20), primary_key=True),
        sa.Column("conceito_para_ui", sa.String(20), primary_key=True),
        schema=E,
    )

    # trava de somente leitura
    op.execute(f"""
        CREATE FUNCTION {E}.recusar_escrita_fora_do_importador() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF coalesce(current_setting('radix.terminologia_importador', true), '') <> 'sim' THEN
                RAISE EXCEPTION 'terminologia.%: dados de referencia (DeCS) sao somente leitura; '
                                'use scripts/importar_terminologia.py', TG_TABLE_NAME
                      USING ERRCODE = 'insufficient_privilege';
            END IF;
            RETURN NULL;
        END;
        $$
    """)
    for tabela in TABELAS:
        op.execute(f"CREATE TRIGGER trava_somente_leitura BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE "
                   f"ON {E}.{tabela} FOR EACH STATEMENT "
                   f"EXECUTE FUNCTION {E}.recusar_escrita_fora_do_importador()")


def downgrade() -> None:
    op.execute(f"DROP SCHEMA IF EXISTS {E} CASCADE")
