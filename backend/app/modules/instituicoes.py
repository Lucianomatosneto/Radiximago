"""
INSTITUICOES E ADMINISTRADOR DA INSTITUICAO (30/11/2026 - especificacao de
18/11/2026, decisoes do Luciano de 19/11/2026; etapa 1: servidor).

- Uma instituicao se cadastra numa pagina publica (nome, sigla, cidade, UF,
  pais, tipo + dados e senha do 1o administrador + declaracao de que
  representa a instituicao + aceite do Termo de Adesao). Confirma o e-mail
  (link + a mesma senha, como o pedido de acesso de pessoas).
- O ADMINISTRADOR DO RADIX aprova (ajustando nome e sigla) ou recusa com
  motivo. Ao aprovar: a instituicao fica ATIVA e o 1o administrador ganha o
  perfil proprio ADMINISTRADOR_INSTITUICAO (nunca o administrador geral).
- O administrador da instituicao so enxerga e gerencia pessoas DA
  INSTITUICAO DELE, e so dos perfis estudante, professor, curador e
  pesquisador (menor privilegio). Nunca cria administradores. Indicar um
  2o administrador so vale com aprovacao do administrador do Radix (I5).
- Acervo de imagens: UM so, compartilhado (I7) - nada muda nas imagens.
Tudo e conferido no SERVIDOR (funcoes deste arquivo) e fica na auditoria.
"""
import enum
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Integer, SmallInteger, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.modules.users import User, UserRole


class SituacaoInstituicao(str, enum.Enum):
    ativa = "ativa"
    suspensa = "suspensa"


class TipoInstituicao(str, enum.Enum):
    universidade_publica = "universidade_publica"
    universidade_privada = "universidade_privada"
    faculdade = "faculdade"
    instituto_pesquisa = "instituto_pesquisa"
    hospital_ensino = "hospital_ensino"
    outro = "outro"


class SituacaoPedidoInstituicao(str, enum.Enum):
    aguardando_email = "aguardando_email"
    pendente = "pendente"
    aprovado = "aprovado"
    recusado = "recusado"


class Instituicao(Base):
    __tablename__ = "instituicoes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nome: Mapped[str] = mapped_column(String(200), nullable=False)
    sigla: Mapped[str | None] = mapped_column(String(30), nullable=True)
    cidade: Mapped[str | None] = mapped_column(String(100), nullable=True)
    uf: Mapped[str | None] = mapped_column(String(2), nullable=True)
    pais: Mapped[str] = mapped_column(String(60), nullable=False, default="Brasil", server_default="Brasil")
    tipo: Mapped[TipoInstituicao] = mapped_column(Enum(TipoInstituicao, native_enum=False, length=30), nullable=False)
    situacao: Mapped[SituacaoInstituicao] = mapped_column(
        Enum(SituacaoInstituicao, native_enum=False, length=20), nullable=False,
        default=SituacaoInstituicao.ativa, server_default="ativa", index=True,
    )
    criada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    aprovada_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    aprovada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # 21/12/2026 (DECISAO_planos_3_niveis_workstation): INSTITUICAO PARCEIRA ->
    # seus membros pagam metade no plano Workstation. Marcada pelo admin do Radix.
    parceira: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")


class PedidoInstituicao(Base):
    """Formulario publico "Cadastre sua instituicao" (etapa 1 de 2 + fila do
    administrador do Radix). A senha do 1o administrador fica so como
    resumo (hash) e passa para a conta quando o pedido e aprovado."""

    __tablename__ = "pedidos_instituicao"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nome: Mapped[str] = mapped_column(String(200), nullable=False)
    sigla: Mapped[str | None] = mapped_column(String(30), nullable=True)
    cidade: Mapped[str | None] = mapped_column(String(100), nullable=True)
    uf: Mapped[str | None] = mapped_column(String(2), nullable=True)
    pais: Mapped[str] = mapped_column(String(60), nullable=False, default="Brasil")
    tipo: Mapped[TipoInstituicao] = mapped_column(Enum(TipoInstituicao, native_enum=False, length=30), nullable=False)
    admin_nome: Mapped[str] = mapped_column(String(150), nullable=False)
    admin_email: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    admin_cargo: Mapped[str | None] = mapped_column(String(150), nullable=True)
    admin_senha_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    declarou_representar: Mapped[bool] = mapped_column(Boolean, nullable=False)
    termo_adesao_versao: Mapped[str] = mapped_column(String(20), nullable=False)
    situacao: Mapped[SituacaoPedidoInstituicao] = mapped_column(
        Enum(SituacaoPedidoInstituicao, native_enum=False, length=20), nullable=False,
        default=SituacaoPedidoInstituicao.aguardando_email, index=True,
    )
    motivo_recusa: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    email_confirmado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    token_confirmacao_hash: Mapped[str | None] = mapped_column(String(64), unique=True, index=True, nullable=True)
    token_confirmacao_expira_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    tentativas_confirmacao: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0, server_default="0")
    revisado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    revisado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    instituicao_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("instituicoes.id", ondelete="SET NULL"), nullable=True)


class IndicacaoAdministrador(Base):
    """I5: o administrador da instituicao INDICA um 2o administrador (uma
    pessoa ja cadastrada na mesma instituicao); so vale depois que o
    administrador do Radix aprova."""

    __tablename__ = "indicacoes_admin_instituicao"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    instituicao_id: Mapped[int] = mapped_column(Integer, ForeignKey("instituicoes.id", ondelete="CASCADE"), nullable=False, index=True)
    indicado_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    indicado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    situacao: Mapped[str] = mapped_column(String(20), nullable=False, default="pendente", server_default="pendente")
    criada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    revisada_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    revisada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ------------------------------------------------------------------ regras
# Perfis que o administrador da instituicao pode conceder e gerenciar (I3).
# Nunca: administrador, administrador_instituicao, suporte (I4).
PERFIS_GERIDOS_PELA_INSTITUICAO = (UserRole.estudante, UserRole.professor, UserRole.curador, UserRole.pesquisador)
# Quem entra nas telas de gestao de pessoas (com escopo diferente)
PERFIS_GESTAO_PESSOAS = (UserRole.administrador, UserRole.administrador_instituicao)


def eh_admin_instituicao(usuario: User) -> bool:
    return usuario.perfil == UserRole.administrador_instituicao


def instituicao_ativa_do_gestor(db, gestor: User) -> Instituicao:
    """O administrador da instituicao so age com a instituicao ATIVA."""
    inst = db.get(Instituicao, gestor.instituicao_id) if gestor.instituicao_id else None
    if not inst or inst.situacao != SituacaoInstituicao.ativa:
        raise HTTPException(status_code=403, detail="Sua instituição não está ativa no Rádix Imago. Fale com o administrador do Rádix.")
    return inst


def filtrar_usuarios_do_escopo(db, consulta, gestor: User):
    """Administrador do Radix: tudo. Administrador da instituicao: so as
    pessoas da instituicao dele, e so dos 4 perfis geridos."""
    if not eh_admin_instituicao(gestor):
        return consulta
    inst = instituicao_ativa_do_gestor(db, gestor)
    return consulta.filter(User.instituicao_id == inst.id, User.perfil.in_(PERFIS_GERIDOS_PELA_INSTITUICAO))


def conferir_alvo_no_escopo(db, gestor: User, alvo: User | None) -> User:
    """404 (e nao 403) para quem esta fora do escopo: o administrador da
    instituicao nao descobre nem que a pessoa existe (ASVS 8.2.2)."""
    if alvo is None:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    if eh_admin_instituicao(gestor):
        inst = instituicao_ativa_do_gestor(db, gestor)
        if alvo.instituicao_id != inst.id or alvo.perfil not in PERFIS_GERIDOS_PELA_INSTITUICAO:
            raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return alvo
