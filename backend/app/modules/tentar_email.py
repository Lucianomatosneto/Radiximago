"""
O E-MAIL FALHOU, MAS NAO E ERRO DO SISTEMA (RDX-244, 30/12/2026).

Antes, com o e-mail fora do ar, varias rotas respondiam erro 500. Ao aprovar ou recusar um
cadastro era pior: a decisao ja estava gravada, a tela dizia que nao, e a pessoa tentava de novo.

`tentar_email` devolve se saiu e guarda a falha na auditoria (`falha_envio_email`, so com o tipo
do erro), que o Painel administrativo mostra. Quem chama decide:
- o e-mail e so o AVISO de algo que ja valeu: responde certo e diz que o aviso nao foi;
- o e-mail E a acao (mandar imagem ou prancha): `exigir_email` responde 503. O texto nao
  promete que nada saiu: a falha pode vir depois de o servidor de e-mail ja ter aceitado a mensagem.
"""

import logging
from collections.abc import Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.modules.audit_logs import AuditLog

logger = logging.getLogger(__name__)
ENVIO_NAO_CONFIRMADO = (
    "Não foi possível confirmar o envio do e-mail. Confira sua caixa de entrada antes de tentar de novo; "
    "se não chegou, tente em alguns minutos ou avise o administrador."
)


def tentar_email(db: Session, enviar: Callable[[], None], o_que: str, usuario_id: int | None, entidade: str, entidade_id: int | None) -> bool:
    """Chamar DEPOIS do commit da acao: a falha e gravada numa transacao propria."""
    try:
        enviar()
        return True
    except Exception as erro:  # noqa: BLE001 - qualquer falha do e-mail tem a mesma resposta
        # so o tipo: o texto do erro do servidor de e-mail pode trazer o endereco da pessoa
        logger.error("E-mail nao enviado: %s (%s).", o_que, type(erro).__name__)
        db.add(AuditLog(usuario_id=usuario_id, acao="falha_envio_email", entidade=entidade, entidade_id=entidade_id,
                        resultado="erro", detalhes=f"{o_que}: e-mail não enviado ({type(erro).__name__})."))
        db.commit()
        return False


def exigir_servidor_de_email() -> None:
    """Formularios publicos: chamar ANTES de procurar a conta, para a resposta ser a mesma para todos."""
    if settings.ENVIRONMENT == "production" and not settings.SMTP_HOST:
        logger.error("SMTP_HOST nao configurado em producao: formulario publico recusado.")
        raise HTTPException(status_code=503, detail="O envio de e-mails está desligado neste momento, e esta ação depende dele. Avise o administrador.")


def exigir_email_do_formulario(db: Session, enviar: Callable[[], None], o_que: str, entidade: str, entidade_id: int | None, aviso: str) -> None:
    """Formularios publicos: usar nos DOIS caminhos, com conta e sem conta. Os dois mandam um e-mail e
    respondem igual quando ele falha; senao, a resposta diz quem ja tem conta (OWASP ASVS 6.3.8)."""
    if not tentar_email(db, enviar, o_que, None, entidade, entidade_id):
        raise HTTPException(status_code=503, detail=aviso)


def exigir_email(db: Session, enviar: Callable[[], None], o_que: str, usuario_id: int, entidade_id: int | None = None) -> None:
    if not tentar_email(db, enviar, o_que, usuario_id, "curation", entidade_id):
        raise HTTPException(status_code=503, detail=ENVIO_NAO_CONFIRMADO)
