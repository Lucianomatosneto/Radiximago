"""
CARGA PROVISORIA DO VTRI 0.1.0 (29/11/2026 - pedido do Luciano).
scripts/carregar_vtri_provisorio.py:
- sem --aplicar e SIMULACAO: nada e gravado;
- idempotente: a 2a carga nao cria nem altera nada;
- termo que ja existe (ex.: escrito por curador) NAO e sobrescrito - so os
  campos vazios sao preenchidos e os sinonimos que faltam acrescentados;
- sinonimo ja usado por outro termo e pulado e listado no relatorio;
- a carga grava uma linha "vocabulario_carga_vtri" na auditoria;
- --desativar marca ativo=false so nos termos criados pela carga.
Dados inventados (nomes com codigo aleatorio, textos de teste).
"""

import json
import uuid

import pytest
from sqlalchemy import text

from app.modules.audit_logs import AuditLog
from app.modules.vocabulario import SinonimoTermo, TermoVocabulario, normalizar
from scripts.carregar_vtri_provisorio import ACAO_AUDITORIA, carregar, desativar


def _item(nome, sinonimos=(), **extra):
    return {
        "termo": nome,
        "categoria_radix": "achado",
        "codigo_decs": "VTRI-000001;D000001",
        "definicao": "Definição de teste.",
        "definicao_fonte": "VTRI 0.1.0 (teste)",
        "na_busca": True,
        "nas_curadorias": True,
        "ativo": True,
        "sinonimos": list(sinonimos),
        **extra,
    }


@pytest.fixture()
def sufixo(db):
    """Nomes unicos por teste e limpeza de tudo o que a carga criou."""
    cod = uuid.uuid4().hex[:8]
    ultimo_log = db.query(AuditLog.id).order_by(AuditLog.id.desc()).limit(1).scalar() or 0
    yield cod
    db.rollback()
    db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado.like(f"%{cod}%")).delete(synchronize_session=False)
    # a auditoria e protegida contra apagamento (gatilho, ASVS 16.4.2): como
    # no conftest, so a LIMPEZA DOS TESTES desliga o gatilho nesta transacao
    db.execute(text("SET LOCAL session_replication_role = replica"))
    db.query(AuditLog).filter(AuditLog.acao == ACAO_AUDITORIA, AuditLog.id > ultimo_log).delete(synchronize_session=False)
    db.commit()


def _termo(db, nome):
    db.expire_all()
    return db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado == normalizar(nome)).first()


def test_simulacao_nao_grava(db, sufixo):
    nome = f"Lesão Teste {sufixo}"
    rel = carregar(db, [_item(nome, [f"Sinônimo {sufixo}"])], aplicar=False)
    assert rel.criados == 1 and rel.sinonimos == 1  # o relatorio mostra o que FARIA
    assert _termo(db, nome) is None
    assert db.query(SinonimoTermo).filter(SinonimoTermo.sinonimo_normalizado == normalizar(f"Sinônimo {sufixo}")).count() == 0
    assert db.query(AuditLog).filter(AuditLog.acao == ACAO_AUDITORIA, AuditLog.detalhes.like(f"%{sufixo}%")).count() == 0


def test_aplicar_cria_termo_sinonimos_e_auditoria(db, sufixo):
    nome = f"Lesão Teste {sufixo}"
    rel = carregar(db, [_item(nome, [f"Sinônimo A {sufixo}", f"Sinonimo B {sufixo}"])], aplicar=True)
    assert (rel.criados, rel.sinonimos) == (1, 2)
    termo = _termo(db, nome)
    assert termo.codigo_decs == "VTRI-000001;D000001"
    assert termo.definicao == "Definição de teste." and termo.definicao_fonte == "VTRI 0.1.0 (teste)"
    assert termo.criado_por_id is None and termo.ativo
    log = db.query(AuditLog).filter(AuditLog.acao == ACAO_AUDITORIA).order_by(AuditLog.id.desc()).first()
    dados = json.loads(log.detalhes)
    assert dados["criados"] == 1 and dados["sinonimos"] == 2 and termo.id in dados["ids_criados"]


def test_idempotente(db, sufixo):
    itens = [_item(f"Lesão Teste {sufixo}", [f"Sinônimo {sufixo}"]), _item(f"Cárie Teste {sufixo}")]
    primeira = carregar(db, itens, aplicar=True)
    assert primeira.criados == 2
    segunda = carregar(db, itens, aplicar=True)
    assert (segunda.criados, segunda.atualizados, segunda.sinonimos, segunda.pulados) == (0, 0, 0, 0)
    assert db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado.like(f"%{sufixo}%")).count() == 2


def test_termo_existente_de_curador_nao_e_sobrescrito(db, sufixo, criar_usuario):
    curador = criar_usuario()
    nome = f"Lesão Teste {sufixo}"
    db.add(TermoVocabulario(termo=nome, termo_normalizado=normalizar(nome), categoria="alteracao",
                            definicao="Texto do curador.", definicao_fonte="Curador", criado_por_id=curador.id,
                            na_busca=False))
    db.commit()
    # mesmo termo escrito de outro jeito (acento/maiusculas): nao duplica
    rel = carregar(db, [_item(f"LESAO  teste {sufixo}", [f"Sinônimo {sufixo}"], na_busca=True, categoria_radix="achado")],
                   aplicar=True)
    assert rel.criados == 0 and rel.sinonimos == 1
    termo = _termo(db, nome)
    assert termo.termo == nome
    assert (termo.definicao, termo.definicao_fonte) == ("Texto do curador.", "Curador")  # intocados
    assert termo.categoria == "alteracao" and termo.na_busca is False
    assert termo.codigo_decs == "VTRI-000001;D000001"  # estava vazio: preenchido
    assert rel.atualizados == 1
    db.query(TermoVocabulario).filter(TermoVocabulario.id == termo.id).delete()
    db.commit()


def test_sinonimo_ja_usado_por_outro_termo_e_pulado(db, sufixo):
    compartilhado = f"Rarefação {sufixo}"
    rel = carregar(db, [
        _item(f"Lesão Teste {sufixo}", [compartilhado]),
        _item(f"Abscesso Teste {sufixo}", [compartilhado, f"Outro {sufixo}"]),
    ], aplicar=True)
    assert rel.criados == 2 and rel.sinonimos == 2
    assert len(rel.sinonimos_pulados) == 1 and compartilhado in rel.sinonimos_pulados[0]
    dono = db.query(SinonimoTermo).filter(SinonimoTermo.sinonimo_normalizado == normalizar(compartilhado)).one()
    assert dono.termo_id == _termo(db, f"Lesão Teste {sufixo}").id


def test_desativar_so_os_criados_pela_carga(db, sufixo, criar_usuario):
    curador = criar_usuario()
    do_curador = f"Do Curador {sufixo}"
    db.add(TermoVocabulario(termo=do_curador, termo_normalizado=normalizar(do_curador), categoria="achado",
                            criado_por_id=curador.id))
    db.commit()
    carregar(db, [_item(f"Lesão Teste {sufixo}"), _item(do_curador)], aplicar=True)
    assert desativar(db) >= 1
    assert _termo(db, f"Lesão Teste {sufixo}").ativo is False
    assert _termo(db, do_curador).ativo is True  # nao foi criado pela carga
    assert _termo(db, f"Lesão Teste {sufixo}") is not None  # desativado, nunca apagado
    db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado == normalizar(do_curador)).delete()
    db.commit()


def test_definicao_carregada_aparece_no_interrogacao(client, db, sufixo, criar_usuario):
    from app.modules.users import UserRole
    from tests.conftest import cabecalho_auth, obter_token

    nome = f"Lesão Periapical {sufixo}"
    carregar(db, [_item(nome, [f"Granuloma {sufixo}"])], aplicar=True)
    cab = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    r = client.get("/vocabulario/definicao", params={"texto": f"granuloma {sufixo}"}, headers=cab)
    assert r.status_code == 200, r.text
    assert r.json()["termo"] == nome and r.json()["fonte"] == "VTRI 0.1.0 (teste)"


def test_sinonimo_no_formato_do_arquivo_vtri(db, sufixo):
    """O arquivo real traz cada sinonimo como objeto (texto, idioma, tipo, status)."""
    rel = carregar(db, [_item(f"Lesão Teste {sufixo}", [
        {"texto": f"Periapical lesion {sufixo}", "idioma": "en", "tipo": "sinonimo", "status": "oficial_fonte"},
        {"texto": f"Lesión periapical {sufixo}", "idioma": "es", "tipo": "preferido", "status": "conferir_na_fonte"},
    ])], aplicar=True)
    assert rel.sinonimos == 2
    termo = _termo(db, f"Lesão Teste {sufixo}")
    assert {s.sinonimo for s in termo.sinonimos} == {f"Periapical lesion {sufixo}", f"Lesión periapical {sufixo}"}


def test_termo_so_com_nome_em_ingles_fica_de_fora(db, sufixo):
    """Curador so ve termos em portugues; ingles/espanhol so como sinonimos."""
    rel = carregar(db, [
        _item(f"Lesão Teste {sufixo}", [{"texto": f"Periapical lesion {sufixo}", "idioma": "en"}], idioma_rotulo="pt"),
        _item(f"Plasmablastic Test {sufixo}", idioma_rotulo="en"),
    ], aplicar=True)
    assert rel.criados == 1 and rel.sem_portugues == 1
    assert _termo(db, f"Plasmablastic Test {sufixo}") is None
    assert _termo(db, f"Lesão Teste {sufixo}") is not None
