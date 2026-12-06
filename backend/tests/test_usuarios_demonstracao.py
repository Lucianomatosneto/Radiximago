"""Script de usuarios de demonstracao (06/12/2026): mostrar nao muda nada;
--reativar desfaz a exclusao, troca a senha e grava auditoria."""
import runpy
import sys
import uuid
from pathlib import Path

from app.core.security import verificar_senha
from app.modules.audit_logs import AuditLog
from app.modules.users import User, UserRole

SCRIPT = str(Path(__file__).resolve().parents[1] / "scripts" / "usuarios_demonstracao.py")


def _rodar(monkeypatch, *args):
    monkeypatch.setattr(sys, "argv", ["x", *args])
    runpy.run_path(SCRIPT, run_name="__main__")


def test_mostrar_e_reativar(db, monkeypatch, capsys):
    email = f"demo-{uuid.uuid4().hex[:8]}@radiximago.example.com"
    u = User(nome="Demo", email=email, senha_hash="x", perfil=UserRole.curador, ativo=False, excluido=True, bloqueado=True)
    db.add(u)
    db.commit()
    try:
        _rodar(monkeypatch)
        saida = capsys.readouterr().out
        assert "SO MOSTRAR" in saida and email in saida and "EXCLUIDO" in saida
        db.expire_all()
        assert db.get(User, u.id).excluido is True

        _rodar(monkeypatch, "--reativar", "--refazer-duas-etapas")
        saida = capsys.readouterr().out
        linha = next(x for x in saida.splitlines() if "SENHA NOVA" in x and saida.index(email) < saida.index(x))
        senha = linha.rsplit("SENHA NOVA: ", 1)[1].strip()
        db.expire_all()
        r = db.get(User, u.id)
        assert (r.excluido, r.ativo, r.bloqueado, r.totp_ativo) == (False, True, False, False)
        assert verificar_senha(senha, r.senha_hash)
        log = db.query(AuditLog).filter(AuditLog.acao == "usuario_demo_reativado", AuditLog.entidade_id == u.id).one()
        assert senha not in log.detalhes
    finally:
        db.rollback()
        db.query(User).filter(User.id == u.id).delete()
        db.commit()
