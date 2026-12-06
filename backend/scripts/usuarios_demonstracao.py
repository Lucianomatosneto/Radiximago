"""
USUARIOS DE DEMONSTRACAO: VER E REATIVAR (06/12/2026)

Os usuarios de demonstracao tem e-mail terminado em @radiximago.example.com.
Este script mostra em que estado eles estao e, se pedido, devolve o acesso.

Sem opcoes: so MOSTRA (nada muda). Nao mostra senhas: o banco guarda so um
resumo (hash) que nao pode ser revertido.

Com --reativar, para cada usuario de demonstracao:
- desfaz a exclusao (se tinha sido excluido pela limpeza de dados demo),
  ativa e desbloqueia;
- sorteia uma SENHA NOVA e mostra so na tela (anote; ela nao fica em lugar
  nenhum e nao deve ser enviada por chat);
- encerra sessoes antigas e grava tudo na auditoria (sem a senha).
Com --reativar --refazer-duas-etapas: tambem apaga o cadastro do aplicativo
autenticador; no proximo login de administrador/curador o Radix pede para
cadastrar de novo (le o QR code no celular).

Como rodar (PowerShell, na pasta do Radix):
  Get-Content backend\\scripts\\usuarios_demonstracao.py | docker compose exec -T radix-api python -
  Get-Content backend\\scripts\\usuarios_demonstracao.py | docker compose exec -T radix-api python - --reativar
"""

from __future__ import annotations

import logging
import secrets
import string
import sys

from sqlalchemy import func

import app.main  # noqa: F401 - carrega TODAS as tabelas do banco
from app.core.database import SessionLocal
from app.core.security import gerar_hash_senha
from app.modules import mfa
from app.modules.audit_logs import AuditLog
from app.modules.sessoes import encerrar_sessoes_do_usuario
from app.modules.users import User

logging.getLogger("httpx").setLevel(logging.WARNING)

DOMINIO_DEMO = "@radiximago.example.com"
ARGS = set(sys.argv[1:])
REATIVAR = "--reativar" in ARGS
REFAZER_2_ETAPAS = "--refazer-duas-etapas" in ARGS


def senha_nova() -> str:
    """16 caracteres com maiuscula, minuscula, numero e simbolo (gerador criptografico)"""
    letras = string.ascii_letters + string.digits
    while True:
        miolo = "".join(secrets.choice(letras) for _ in range(14))
        if any(c.isupper() for c in miolo) and any(c.islower() for c in miolo) and any(c.isdigit() for c in miolo):
            return miolo[:7] + "-" + miolo[7:] + "!"


def situacao(u: User) -> str:
    partes = []
    partes.append("EXCLUIDO" if u.excluido else ("ativo" if u.ativo else "INATIVO"))
    if u.bloqueado:
        partes.append("BLOQUEADO")
    partes.append("2 etapas cadastradas" if u.totp_ativo else "sem 2 etapas")
    return ", ".join(partes)


def main() -> None:
    db = SessionLocal()
    try:
        total = db.query(User).count()
        demo = db.query(User).filter(func.lower(User.email).like(f"%{DOMINIO_DEMO}")).order_by(User.id).all()
        print("MODO: " + ("REATIVAR" if REATIVAR else "SO MOSTRAR (nada sera alterado)"))
        print(f"Usuarios no banco: {total}. De demonstracao ({DOMINIO_DEMO}): {len(demo)}\n")
        if not demo:
            print("Nenhum usuario de demonstracao no banco.")
            return
        for u in demo:
            perfil = u.perfil.value if u.perfil else "-"
            print(f"  #{u.id} {u.nome} <{u.email}> - {perfil} - {situacao(u)}")
            if not REATIVAR:
                continue
            # outro usuario ativo com o mesmo e-mail impede desfazer a exclusao
            if u.excluido and db.query(User).filter(
                func.lower(User.email) == u.email.lower(), User.excluido.is_(False), User.id != u.id
            ).first():
                print("      -> PULADO: ja existe outro usuario ativo com este e-mail")
                continue
            senha = senha_nova()
            u.excluido = False
            u.excluido_em = None
            u.excluido_por_id = None
            u.ativo = True
            u.bloqueado = False
            u.senha_hash = gerar_hash_senha(senha)
            u.reset_token = None
            u.reset_token_expira_em = None
            if REFAZER_2_ETAPAS:
                mfa.desligar(u)
            encerrar_sessoes_do_usuario(db, u.id, motivo="reativacao_demonstracao")
            db.add(AuditLog(
                usuario_id=None, acao="usuario_demo_reativado", entidade="user", entidade_id=u.id, resultado="sucesso",
                detalhes=("Usuario de demonstracao reativado por script (06/12/2026): senha nova sorteada"
                          + (", cadastro das 2 etapas apagado" if REFAZER_2_ETAPAS else "") + "."),
            ))
            db.commit()
            print(f"      -> reativado. SENHA NOVA: {senha}")
        if REATIVAR:
            print("\nAnote as senhas acima agora (elas nao ficam salvas em lugar nenhum).")
            print("Nao envie estas senhas por chat nem para o Claude.")
        else:
            print("\nPara reativar e sortear senhas novas, rode de novo com --reativar")
    finally:
        db.close()


main()
