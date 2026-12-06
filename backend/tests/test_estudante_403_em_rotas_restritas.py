"""
AUTORIZACAO NO SERVIDOR (relatorio de teste de 06/12/2026, Parte 5): pelo
navegador so da para ver que as TELAS restritas mandam o estudante para
"acesso negado". Aqui a API inteira e conferida: TODA rota protegida por
exigir_perfis(...) que nao inclui o perfil pedido tem de responder 403 a
quem chama direto, com o token desse perfil.

O teste descobre as rotas sozinho (percorre app.routes e as dependencias de
cada uma): rota nova restrita entra na conferencia sem ninguem lembrar.
"""
import re

import pytest
from fastapi.routing import APIRoute

from app.main import app
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _perfis_exigidos(dependant) -> tuple | None:
    """perfis do guardiao exigir_perfis() nas dependencias da rota (ou None)"""
    for dep in dependant.dependencies:
        chamada = dep.call
        if getattr(chamada, "__name__", "") == "guardiao" and getattr(chamada, "__closure__", None):
            for celula in chamada.__closure__:
                valor = celula.cell_contents
                if isinstance(valor, tuple) and valor and all(isinstance(p, UserRole) for p in valor):
                    return valor
        achado = _perfis_exigidos(dep)
        if achado:
            return achado
    return None


def _todas_as_rotas(rotas) -> list[APIRoute]:
    """as rotas da API, entrando nos roteadores incluidos (app.include_router)"""
    saida: list[APIRoute] = []
    for rota in rotas:
        if isinstance(rota, APIRoute):
            saida.append(rota)
            continue
        interno = getattr(rota, "original_router", None)
        if interno is not None:
            saida.extend(_todas_as_rotas(interno.routes))
    return saida


def _rotas_restritas(perfil: UserRole) -> list[tuple[str, str]]:
    saida = []
    for rota in _todas_as_rotas(app.routes):
        perfis = _perfis_exigidos(rota.dependant)
        if perfis is None or perfil in perfis:
            continue
        caminho = re.sub(r"\{[^}]+\}", "1", rota.path)
        for metodo in sorted(rota.methods - {"HEAD", "OPTIONS"}):
            saida.append((metodo, caminho))
    return sorted(set(saida))


RESTRITAS_ESTUDANTE = _rotas_restritas(UserRole.estudante)


def test_ha_rotas_restritas_para_conferir():
    caminhos = " ".join(c for _, c in RESTRITAS_ESTUDANTE)
    assert len(RESTRITAS_ESTUDANTE) > 60, len(RESTRITAS_ESTUDANTE)
    # as areas citadas no relatorio: usuarios, auditoria, curadoria, integracoes, aparelhos
    for trecho in ("/users", "/admin/audit-logs", "/curation/", "/integracoes", "/aparelhos"):
        assert trecho in caminhos, trecho


@pytest.fixture(scope="module")
def cab_estudante(client):
    """um estudante para o modulo todo (um login so); limpeza como a do conftest"""
    import uuid

    from sqlalchemy import text

    from app.core.database import SessionLocal
    from app.core.security import gerar_hash_senha
    from app.modules.audit_logs import AuditLog
    from app.modules.sessoes import SessaoUsuario
    from app.modules.termos_uso import AceiteTermosUso
    from app.modules.users import User
    from tests.conftest import SENHA_TESTE

    db = SessionLocal()
    email = f"suite-403-{uuid.uuid4().hex[:8]}@teste.example"
    usuario = User(nome="Usuario de Teste (403)", email=email, senha_hash=gerar_hash_senha(SENHA_TESTE), perfil=UserRole.estudante, ativo=True)
    db.add(usuario)
    db.commit()
    uid = usuario.id
    try:
        yield cabecalho_auth(obter_token(client, email))
    finally:
        db.rollback()
        # a auditoria e protegida contra apagamento (ASVS 16.4.2): so a LIMPEZA
        # DOS TESTES desliga os gatilhos, e so nesta transacao (igual ao conftest)
        db.execute(text("SET LOCAL session_replication_role = replica"))
        db.query(AuditLog).filter(AuditLog.usuario_id == uid).delete()
        db.query(AceiteTermosUso).filter(AceiteTermosUso.usuario_id == uid).delete()
        db.query(SessaoUsuario).filter(SessaoUsuario.usuario_id == uid).delete()
        db.query(User).filter(User.id == uid).delete()
        db.commit()
        db.close()


@pytest.mark.parametrize("metodo,caminho", RESTRITAS_ESTUDANTE, ids=[f"{m} {c}" for m, c in RESTRITAS_ESTUDANTE])
def test_estudante_recebe_403(client, cab_estudante, metodo, caminho):
    r = client.request(metodo, caminho, headers=cab_estudante)
    assert r.status_code == 403, f"{metodo} {caminho} -> {r.status_code} {r.text[:200]}"
