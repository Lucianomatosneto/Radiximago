"""
UM ENDERECO, UMA CONTA (RDX-253, 30/12/2026): "Ana@Exemplo.br" e "ana@exemplo.br" sao a mesma pessoa.

- Conta NOVA e gravada em minusculas (`email_para_gravar`): assim o indice unico do banco
  tambem impede duas grafias do mesmo endereco.
- Conta ANTIGA fica como esta e e achada com qualquer grafia (`conta_com_email`). Se ja houver
  duas contas que so diferem nisso, a grafia exata vence: cada uma continua entrando como antes.

Quem manda e-mail usa o endereco GRAVADO na conta, nunca o digitado.
"""

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.modules.users import User


def email_para_gravar(email: str) -> str:
    return email.strip().lower()


def conta_com_email(db: Session, email: str) -> User | None:
    """Conta nao excluida com este endereco. Sem grafia exata, vale a mais antiga."""
    return (
        db.query(User)
        .filter(func.lower(User.email) == func.lower(email), User.excluido.is_(False))
        .order_by((User.email == email).desc(), User.id)
        .first()
    )
