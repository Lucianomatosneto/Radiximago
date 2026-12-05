"""
CONVITE PARA QUEM AINDA NAO TEM CADASTRO (05/12/2026, Documento Mestre,
partes 8.2 e 8.3).

Antes, "compartilhar com quem nao tem conta" so devolvia o link fixo do
cadastro: sem prazo, sem registro de quem convidou e sem como liberar as
imagens depois. Agora:

1. quem compartilha GERA um convite (POST /convites) para as imagens
   escolhidas e repassa o link a pessoa;
2. o link leva SO ao cadastro (/solicitar-acesso?convite=...). Ele NAO da
   acesso a imagem, DICOM, curadoria ou qualquer dado - o servidor nao tem
   nenhuma rota que devolva conteudo a partir do token;
3. depois de se cadastrar e entrar, a pessoa ACEITA o convite (POST
   /convites/aceitar) - isso so liga a conta ao convite;
4. quem convidou ve o nome de quem aceitou e AUTORIZA o compartilhamento
   (POST /convites/{id}/compartilhar). So entao as imagens aparecem em
   "Compartilhadas comigo" - o acesso depende de quem compartilhou.

Seguranca e LGPD:
- o token (32 bytes aleatorios) so existe no link; no banco fica o SHA-256;
- validade de 7 dias; pode ser revogado a qualquer momento;
- uso unico (a primeira conta que aceitar);
- auditoria de cada passo (criado, aceito, compartilhado, revogado);
- convites encerrados ha mais de 90 dias sao apagados pela limpeza diaria.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import ARRAY, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base

DIAS_VALIDADE = 7
DIAS_GUARDAR_ENCERRADOS = 90
MAX_IMAGENS_CONVITE = 50


class ConviteCadastro(Base):
    __tablename__ = "convites_cadastro"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    criado_por_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    curation_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), nullable=False)
    recado: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    expira_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    usado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    usado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    compartilhado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revogado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def resumo_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def novo_token() -> str:
    return secrets.token_urlsafe(32)


def _aware(momento: datetime) -> datetime:
    return momento if momento.tzinfo else momento.replace(tzinfo=timezone.utc)


def situacao(convite: ConviteCadastro, agora: datetime | None = None) -> str:
    """pendente | aceito | compartilhado | vencido | revogado"""
    agora = agora or datetime.now(timezone.utc)
    if convite.revogado_em:
        return "revogado"
    if convite.compartilhado_em:
        return "compartilhado"
    if convite.usado_por_id:
        return "aceito"
    if _aware(convite.expira_em) <= agora:
        return "vencido"
    return "pendente"


def validade_padrao(agora: datetime | None = None) -> datetime:
    return (agora or datetime.now(timezone.utc)) + timedelta(days=DIAS_VALIDADE)


def apagar_convites_encerrados(db: Session, agora: datetime) -> int:
    """Limpeza diaria: convites vencidos, revogados ou ja compartilhados ha
    mais de 90 dias saem do banco (minimizacao - LGPD art. 6, III)."""
    limite = agora - timedelta(days=DIAS_GUARDAR_ENCERRADOS)
    encerrados = (
        db.query(ConviteCadastro)
        .filter(
            (ConviteCadastro.expira_em < limite)
            | (ConviteCadastro.revogado_em < limite)
            | (ConviteCadastro.compartilhado_em < limite)
        )
        .all()
    )
    for c in encerrados:
        db.delete(c)
    return len(encerrados)
