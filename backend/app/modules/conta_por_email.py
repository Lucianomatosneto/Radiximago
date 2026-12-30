"""
UM ENDERECO, UMA CONTA (RDX-253, 30/12/2026): "Ana@Exemplo.br" e "ana@exemplo.br" sao a mesma pessoa.

- Conta NOVA e gravada em minusculas (`email_para_gravar`): assim o indice unico do banco
  tambem impede duas grafias do mesmo endereco.
- Conta ANTIGA fica como esta e e achada com qualquer grafia (`conta_com_email`). Se ja houver
  duas contas que so diferem nisso, a grafia exata vence: cada uma continua entrando como antes.

Quem manda e-mail usa o endereco GRAVADO na conta, nunca o digitado.
"""

from fastapi import HTTPException
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.limites import EMAIL_MAX
from app.modules.users import User


def email_para_gravar(email: str) -> str:
    """Uma letra especial pode virar duas ao passar para minusculas: o tamanho e conferido depois."""
    minusculas = email.strip().lower()
    if len(minusculas) > EMAIL_MAX:
        raise HTTPException(status_code=422, detail="E-mail com tamanho inválido.")
    return minusculas


def conta_com_email(db: Session, email: str) -> User | None:
    """Conta nao excluida com este endereco. Sem grafia exata, vale a mais antiga.

    As minusculas do endereco digitado sao as do Python, as mesmas da gravacao e do limite por
    destinatario: o banco converte algumas letras de outro jeito (ex.: o "I" turco com ponto)."""
    return (
        db.query(User)
        .filter(or_(User.email == email, func.lower(User.email) == email.strip().lower()), User.excluido.is_(False))
        .order_by((User.email == email).desc(), User.id)
        .first()
    )
