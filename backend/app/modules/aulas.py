"""
AULA GUIADA DA TOMOGRAFIA (05/12/2026, Onda 2 do plano da Estacao).

O professor (ou pesquisador, curador, administrador: os mesmos perfis que
criam grupos) monta um ROTEIRO sobre uma tomografia: uma sequencia de PASSOS.
- passo "cena": posicao no exame (o cruzamento das linhas, em mm), quadros,
  janela, espessura e um texto explicativo; na apresentacao, a Estacao vai
  sozinha para aquela cena;
- passo "pergunta" (MODO EXERCICIO): "clique na estrutura X". A resposta
  certa (um ponto e um raio em mm) fica SO no servidor; quem responde manda o
  ponto clicado e recebe acerto/erro e a resposta certa.

Decisao do Luciano (05/12/2026, LGPD): NADA da resposta do aluno e guardado
(nem acerto, nem ponto, nem auditoria da resposta). Guardar desempenho e
dado pessoal e, para pesquisa, depende do CEP e do TCLE.

Regras:
- so de exames que o dono pode abrir (a mesma regra do visualizador);
- o dono escolhe com quais grupos SEUS compartilha; quem participa do grupo
  ve o roteiro se tambem puder abrir o exame;
- e material de ensino do dono: sem prazo de validade, mas sai junto com a
  conta do dono (e com o exame, se ele for apagado);
- ate 100 roteiros por pessoa e 30 passos por roteiro.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base

LIMITE_ROTEIROS = 100
PASSOS_MAX = 30
TITULO_MAX = 80
DESCRICAO_MAX = 500
TEXTO_MAX = 1000
RESPOSTA_MAX = 120


class RoteiroAula(Base):
    __tablename__ = "roteiros_aula"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    dono_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    orthanc_reference_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("orthanc_references.id", ondelete="CASCADE"), nullable=False, index=True)
    serie_uid: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    titulo: Mapped[str] = mapped_column(String(TITULO_MAX), nullable=False)
    # descricao da aula (08/12/2026, item 8.3): aparece em "Minhas aulas" junto
    # da data (criado_em) e das turmas (grupos). Texto livre, pode ficar vazio.
    descricao: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    passos: Mapped[list] = mapped_column(JSONB, nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    atualizado_em: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class RoteiroAulaGrupo(Base):
    """com quais grupos (do dono) o roteiro esta compartilhado"""
    __tablename__ = "roteiros_aula_grupos"

    roteiro_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("roteiros_aula.id", ondelete="CASCADE"), primary_key=True)
    grupo_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("grupos_envio.id", ondelete="CASCADE"), primary_key=True, index=True)


def apagar_roteiros_da_pessoa(db: Session, usuario_id: int) -> int:
    ids = [r for (r,) in db.query(RoteiroAula.id).filter(RoteiroAula.dono_id == usuario_id).all()]
    if not ids:
        return 0
    db.query(RoteiroAulaGrupo).filter(RoteiroAulaGrupo.roteiro_id.in_(ids)).delete(synchronize_session=False)
    return db.query(RoteiroAula).filter(RoteiroAula.id.in_(ids)).delete(synchronize_session=False)
