"""
O E-MAIL FALHOU, MAS NAO E ERRO DO SISTEMA (RDX-244, 30/12/2026).

Antes, com o e-mail fora do ar, varias rotas respondiam erro 500. Ao aprovar ou recusar um
cadastro era pior: a decisao ja estava gravada, a tela dizia que nao, e a pessoa tentava de novo.

`tentar_email` devolve se saiu e guarda a falha na auditoria (`falha_envio_email`, so com o tipo
do erro), que o Painel administrativo mostra. Quem chama decide:
- o e-mail e so o AVISO de algo que ja valeu: responde certo e diz que o aviso nao foi;
- o e-mail E a acao (mandar imagem ou prancha): `exigir_email` responde 503 com o motivo.
"""

import logging
from collections.abc import Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.modules.audit_logs import AuditLog

logger = logging.getLogger(__name__)
NAO_ENVIADO = "Não foi possível enviar o e-mail agora. Nada foi enviado. Tente de novo em alguns minutos; se continuar, avise o administrador."


def tentar_email(db: Session, enviar: Callable[[], None], o_que: str, usuario_id: int | None, entidade: str, entidade_id: int | None) -> bool:
    """Chamar DEPOIS do commit da acao: a falha e gravada numa transacao propria."""
    try:
        enviar()
        return True
    except Exception as erro:  # noqa: BLE001 - qualquer falha do e-mail tem a mesma resposta
        logger.exception("E-mail nao enviado: %s.", o_que)
        db.add(AuditLog(usuario_id=usuario_id, acao="falha_envio_email", entidade=entidade, entidade_id=entidade_id,
                        resultado="erro", detalhes=f"{o_que}: e-mail não enviado ({type(erro).__name__})."))
        db.commit()
        return False


def exigir_email(db: Session, enviar: Callable[[], None], o_que: str, usuario_id: int, entidade_id: int | None = None) -> None:
    if not tentar_email(db, enviar, o_que, usuario_id, "curation", entidade_id):
        raise HTTPException(status_code=503, detail=NAO_ENVIADO)
