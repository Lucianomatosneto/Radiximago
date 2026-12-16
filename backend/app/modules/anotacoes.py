"""
Anotacoes pessoais de estudo - qualquer usuario pode ativar o "modo de
anotar" numa imagem (tela de visualizacao) e clicar num ponto pra escrever
uma nota, escolhendo cor, tamanho de letra e negrito/italico.

Autoatendimento, como em saved_images.py: cada anotacao pertence a UM
usuario, e so ele ve e edita a propria - nunca aparece pra outro usuario,
mesmo que seja sobre a mesma imagem.
"""

from typing import Any

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from sqlalchemy.orm import Mapped, mapped_column
from datetime import datetime

from app.core.database import Base


class AnotacaoImagem(Base):
    __tablename__ = "anotacoes_imagem"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id"), nullable=False, index=True)
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    # Pode ser nulo: uma marcacao por FORMA (ver abaixo) nao precisa de texto;
    # as notas de texto antigas continuam com texto preenchido.
    texto: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Estilo escolhido pelo proprio usuario ao escrever a nota.
    cor: Mapped[str] = mapped_column(String(20), nullable=False, default="#facc15")  # amarelo (padrao tipo post-it)
    tamanho_fonte: Mapped[int] = mapped_column(Integer, nullable=False, default=14)  # em pixels
    negrito: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    italico: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Posicao onde a caixa/marcador da nota fica, relativa (0.0 a 1.0) a
    # largura/altura da area da imagem - mesmo padrao ja usado nas marcacoes
    # do curador (ver Marcacao em curation/schemas.py), pra funcionar em
    # qualquer resolucao/zoom de tela.
    pos_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    pos_y: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Ponto "alvo" (opcional): quando o usuario clica E ARRASTA ao criar a
    # nota, guardamos pra onde ele arrastou - e desenhamos uma seta ligando
    # a nota ate esse ponto. Se a nota foi so um clique simples (sem
    # arrastar), fica None e nenhuma seta e desenhada.
    alvo_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    alvo_y: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Se marcado, a nota fica sempre visivel na imagem (uma caixinha com o
    # texto, no estilo escolhido) em vez de aparecer so como um marcador
    # pequeno (📝) que precisa ser clicado pra abrir.
    fixada: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # 16/12/2026 - MARCACAO PESSOAL POR FORMA (substitui o texto na tela de
    # Imagens selecionadas, "so como apoio"). Tudo PESSOAL (so o autor ve, ja
    # garantido por usuario_id) e SEPARADO da curadoria oficial - nunca grava
    # em curations nem passa pela auditoria de curadoria.
    #   forma: 'oval' | 'retangulo' | 'seta'. NULL = nota de texto antiga.
    #   geometria: MESMO formato de Marcacao (curation/schemas.py), coords
    #     relativas (0-1): oval/retangulo com x,y,largura,altura; seta com
    #     x1,y1,x2,y2; angulo opcional.
    #   descritor_*: descritor oficial (DeCS) de APOIO, OPCIONAL - rotulo de
    #     estudo, nunca curadoria publicada.
    forma: Mapped[str | None] = mapped_column(String(20), nullable=True)
    geometria: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    descritor_codigo: Mapped[str | None] = mapped_column(String(50), nullable=True)
    descritor_rotulo: Mapped[str | None] = mapped_column(String(300), nullable=True)

    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), onupdate=func.now())

    usuario = relationship("User")
    curation = relationship("Curation")
