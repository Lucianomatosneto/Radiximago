"""
Vocabulario controlado e evolutivo do Radix Imago.

Problema: a ficha de curadoria tem listas fechadas (tipo de radiografia,
achados, alteracoes...) e, para o que nao cabe nelas, a opcao "Outro" com
texto livre. Texto livre e dificil de pesquisar e cada curador escreve de
um jeito.

Solucao (vocabulario evolutivo, com uma pessoa sempre aprovando):
1. o texto livre ja e encontrado pela "busca por palavras" (search_router);
2. os textos livres que mais se repetem aparecem na tela Vocabulario;
3. o curador/administrador PROMOVE um termo a termo oficial
   (TermoVocabulario), opcionalmente com o codigo DeCS (Descritores em
   Ciencias da Saude - BIREME);
4. termos com o mesmo significado sao agrupados como SINONIMOS;
5. as fichas antigas que tinham o texto sao VINCULADAS ao termo (depois
   de conferidas) e o termo vira filtro na Pesquisa avancada e passa a ser
   reconhecido na curadoria por voz.

Os textos sao comparados sempre "normalizados" (minusculas, sem acento e
sem espacos repetidos) - ver normalizar().
"""

import re
import unicodedata

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from sqlalchemy.orm import Mapped, mapped_column
from datetime import datetime

from app.core.database import Base

CATEGORIAS_TERMO = ("achado", "alteracao", "outro")


def normalizar(texto: str | None) -> str:
    """minusculas, sem acentos, sem pontuacao nas pontas e com espacos simples"""
    if not texto:
        return ""
    sem_acento = "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )
    limpo = re.sub(r"\s+", " ", sem_acento.lower()).strip()
    return limpo.strip(" .,;:!?-\"'")


class TermoVocabulario(Base):
    __tablename__ = "termos_vocabulario"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    termo: Mapped[str] = mapped_column(String(150), nullable=False)
    termo_normalizado: Mapped[str] = mapped_column(String(150), nullable=False, unique=True, index=True)
    categoria: Mapped[str] = mapped_column(String(20), nullable=False, default="achado")
    # codigo do descritor no DeCS/MeSH (opcional), ex.: "D012086"
    codigo_decs: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # 22/11/2026 (pedido do video, B14): definicao do termo, mostrada no "?"
    # de cada marcacao do visualizador, SEMPRE com a fonte (DeCS/BIREME, com
    # a mencao do direito autoral, ou texto do proprio curador)
    definicao: Mapped[str | None] = mapped_column(Text, nullable=True)
    definicao_fonte: Mapped[str | None] = mapped_column(String(300), nullable=True)
    ativo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # 08/11/2026: o curador escolhe, ao acrescentar um termo em "Outros",
    # se ele aparece nas opcoes da Pesquisa avancada e se fica como opcao
    # nas proximas curadorias
    na_busca: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    nas_curadorias: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    criado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())

    sinonimos = relationship(
        "SinonimoTermo", back_populates="termo", cascade="all, delete-orphan", order_by="SinonimoTermo.id"
    )


class SinonimoTermo(Base):
    __tablename__ = "sinonimos_termo"
    __table_args__ = (
        CheckConstraint("idioma is null or idioma in ('pt','en','es','fr')", name="ck_sinonimos_termo_idioma"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    termo_id: Mapped[int] = mapped_column(Integer, ForeignKey("termos_vocabulario.id", ondelete="CASCADE"), nullable=False, index=True)
    sinonimo: Mapped[str] = mapped_column(String(150), nullable=False)
    sinonimo_normalizado: Mapped[str] = mapped_column(String(150), nullable=False, unique=True, index=True)
    # 07/12/2026: idioma do sinonimo (pt, en, es, fr). Vazio = portugues
    # (os sinonimos escritos pelos curadores antes desta data).
    idioma: Mapped[str | None] = mapped_column(String(2), nullable=True)

    @property
    def idioma_efetivo(self) -> str:
        return self.idioma or "pt"

    termo = relationship("TermoVocabulario", back_populates="sinonimos")


class DefinicaoTermo(Base):
    """Definicao do termo escrita pela EQUIPE num idioma (07/12/2026).

    A tela mostra a definicao no idioma do site: primeiro esta; senao a
    definicao antiga (termos_vocabulario.definicao) se for do mesmo idioma;
    senao a definicao oficial do DeCS (lida do DeCS, nunca copiada para ca)."""

    __tablename__ = "vocabulario_definicao"
    __table_args__ = (
        UniqueConstraint("termo_id", "idioma", name="uq_vocabulario_definicao"),
        CheckConstraint("idioma in ('pt','en','es','fr')", name="ck_vocabulario_definicao_idioma"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    termo_id: Mapped[int] = mapped_column(Integer, ForeignKey("termos_vocabulario.id", ondelete="CASCADE"),
                                          nullable=False, index=True)
    idioma: Mapped[str] = mapped_column(String(2), nullable=False)
    texto: Mapped[str] = mapped_column(Text, nullable=False)
    fonte: Mapped[str] = mapped_column(String(300), nullable=False)
    atualizado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"),
                                                          nullable=True)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(),
                                                           onupdate=func.now())


class CurationTermo(Base):
    """Ligacao ficha <-> termo do vocabulario (muitos para muitos)."""

    __tablename__ = "curation_termos"

    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id", ondelete="CASCADE"), primary_key=True)
    termo_id: Mapped[int] = mapped_column(Integer, ForeignKey("termos_vocabulario.id", ondelete="CASCADE"), primary_key=True, index=True)
    vinculado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    vinculado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (UniqueConstraint("curation_id", "termo_id", name="uq_curation_termo"),)
