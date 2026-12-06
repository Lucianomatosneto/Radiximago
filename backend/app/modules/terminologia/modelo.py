"""
Tabelas do esquema "terminologia" (camada de REFERENCIA, somente leitura).

Por que um esquema proprio no mesmo PostgreSQL (e nao outro banco/container):
separa os dados licenciados da curadoria sem infraestrutura nova; o esquema
inteiro e protegido por gatilhos (migracao a2c4e6f8b0d1) que RECUSAM
qualquer escrita fora do importador (scripts/importar_terminologia.py).
Uma alteracao de curadoria nunca muda o dado original do DeCS.

Hierarquia (igual a do MeSH/DeCS):
  fonte (DeCS) -> edicao (2026) -> descritor (D003731) -> conceito (M0005854)
  -> termo (um por idioma e texto) / nota de escopo (definicao, por idioma)

O identificador oficial (descritor.ui) e a chave da ligacao com o Radix;
o texto do termo nunca e usado como identificador.
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text,
                        UniqueConstraint)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base

ESQUEMA = "terminologia"
SITUACOES_EDICAO = ("importando", "ativa", "arquivada")
SITUACOES_IMPORTACAO = ("em_andamento", "concluida", "falhou")


class Fonte(Base):
    __tablename__ = "fonte"
    __table_args__ = {"schema": ESQUEMA}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    sigla: Mapped[str] = mapped_column(String(20), nullable=False, unique=True)
    nome: Mapped[str] = mapped_column(String(200), nullable=False)
    detentor: Mapped[str] = mapped_column(String(200), nullable=False)
    aviso_copyright: Mapped[str] = mapped_column(Text, nullable=False)
    url_oficial: Mapped[str | None] = mapped_column(String(300), nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Edicao(Base):
    __tablename__ = "edicao"
    __table_args__ = (
        UniqueConstraint("fonte_id", "versao", name="uq_terminologia_edicao_versao"),
        CheckConstraint("situacao in ('importando','ativa','arquivada')", name="ck_terminologia_edicao_situacao"),
        {"schema": ESQUEMA},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fonte_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.fonte.id"), nullable=False)
    versao: Mapped[str] = mapped_column(String(20), nullable=False)
    referencia_licenca: Mapped[str | None] = mapped_column(String(60), nullable=True)
    data_licenca: Mapped[date | None] = mapped_column(Date, nullable=True)
    vencimento_licenca: Mapped[date | None] = mapped_column(Date, nullable=True)
    situacao: Mapped[str] = mapped_column(String(12), nullable=False, default="importando")
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ativada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Importacao(Base):
    __tablename__ = "importacao"
    __table_args__ = (
        CheckConstraint("situacao in ('em_andamento','concluida','falhou')", name="ck_terminologia_importacao_situacao"),
        {"schema": ESQUEMA},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    edicao_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.edicao.id", ondelete="CASCADE"), nullable=False)
    iniciada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    concluida_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    executada_por: Mapped[str | None] = mapped_column(String(120), nullable=True)
    situacao: Mapped[str] = mapped_column(String(14), nullable=False, default="em_andamento")
    contagens: Mapped[dict | None] = mapped_column(JSONB, nullable=True)


class ArquivoImportado(Base):
    __tablename__ = "arquivo_importado"
    __table_args__ = {"schema": ESQUEMA}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    importacao_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.importacao.id", ondelete="CASCADE"),
                                               nullable=False, index=True)
    idioma: Mapped[str] = mapped_column(String(5), nullable=False)
    nome_arquivo: Mapped[str] = mapped_column(String(200), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    registros: Mapped[int] = mapped_column(Integer, nullable=False)


class Descritor(Base):
    __tablename__ = "descritor"
    __table_args__ = (UniqueConstraint("edicao_id", "ui", name="uq_terminologia_descritor_ui"), {"schema": ESQUEMA})

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    edicao_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.edicao.id", ondelete="CASCADE"), nullable=False)
    ui: Mapped[str] = mapped_column(String(20), nullable=False)
    classe: Mapped[str | None] = mapped_column(String(5), nullable=True)
    data_criacao: Mapped[date | None] = mapped_column(Date, nullable=True)
    data_revisao: Mapped[date | None] = mapped_column(Date, nullable=True)


class DescritorArvore(Base):
    __tablename__ = "descritor_arvore"
    __table_args__ = {"schema": ESQUEMA}

    descritor_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.descritor.id", ondelete="CASCADE"),
                                              primary_key=True)
    numero: Mapped[str] = mapped_column(String(80), primary_key=True)


class DescritorTexto(Base):
    """Nome e anotacao do descritor em cada idioma (Annotation do XML)."""

    __tablename__ = "descritor_texto"
    __table_args__ = {"schema": ESQUEMA}

    descritor_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.descritor.id", ondelete="CASCADE"),
                                              primary_key=True)
    idioma: Mapped[str] = mapped_column(String(5), primary_key=True)
    nome: Mapped[str | None] = mapped_column(Text, nullable=True)
    anotacao: Mapped[str | None] = mapped_column(Text, nullable=True)


class Conceito(Base):
    __tablename__ = "conceito"
    __table_args__ = (UniqueConstraint("descritor_id", "ui", name="uq_terminologia_conceito_ui"), {"schema": ESQUEMA})

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    descritor_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.descritor.id", ondelete="CASCADE"),
                                              nullable=False, index=True)
    ui: Mapped[str] = mapped_column(String(20), nullable=False)
    preferido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Termo(Base):
    __tablename__ = "termo"
    __table_args__ = (
        UniqueConstraint("conceito_id", "idioma", "texto_normalizado", name="uq_terminologia_termo"),
        CheckConstraint("idioma in ('en','pt','es','es-ES','fr')", name="ck_terminologia_termo_idioma"),
        CheckConstraint("origem in ('mesh','bireme','bireme_local')", name="ck_terminologia_termo_origem"),
        {"schema": ESQUEMA},
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    # repetido aqui (o descritor ja tem) para a busca filtrar a edicao sem juncao
    edicao_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.edicao.id", ondelete="CASCADE"), nullable=False)
    conceito_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.conceito.id", ondelete="CASCADE"),
                                             nullable=False, index=True)
    idioma: Mapped[str] = mapped_column(String(5), nullable=False)
    texto: Mapped[str] = mapped_column(Text, nullable=False)
    texto_normalizado: Mapped[str] = mapped_column(Text, nullable=False)
    term_ui: Mapped[str | None] = mapped_column(String(20), nullable=True)
    preferido_conceito: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    preferido_registro: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    permutado: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    origem: Mapped[str] = mapped_column(String(14), nullable=False)


class NotaEscopo(Base):
    """Definicao do conceito no idioma (ScopeNote). Nunca traduzida automaticamente."""

    __tablename__ = "nota_escopo"
    __table_args__ = {"schema": ESQUEMA}

    conceito_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.conceito.id", ondelete="CASCADE"),
                                             primary_key=True)
    idioma: Mapped[str] = mapped_column(String(5), primary_key=True)
    texto: Mapped[str] = mapped_column(Text, nullable=False)


class RelacaoConceito(Base):
    """Relacao entre conceitos do mesmo descritor: NRW (mais especifico),
    BRD (mais amplo) ou REL (relacionado). Guardada pelos codigos, porque
    alguns conceitos nao existem em todos os idiomas."""

    __tablename__ = "relacao_conceito"
    __table_args__ = {"schema": ESQUEMA}

    descritor_id: Mapped[int] = mapped_column(Integer, ForeignKey(f"{ESQUEMA}.descritor.id", ondelete="CASCADE"),
                                              primary_key=True)
    tipo: Mapped[str] = mapped_column(String(3), primary_key=True)
    conceito_de_ui: Mapped[str] = mapped_column(String(20), primary_key=True)
    conceito_para_ui: Mapped[str] = mapped_column(String(20), primary_key=True)
