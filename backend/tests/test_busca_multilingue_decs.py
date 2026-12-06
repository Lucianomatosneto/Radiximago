"""
DeCS 2026 - fase F4: busca em 5 idiomas pelo codigo do descritor (06/12/2026).

Quem busca em ingles, espanhol (geral ou da Espanha), frances ou pelo codigo
(D900001) chega ao MESMO termo do Radix e as mesmas imagens que quem busca em
portugues. Dados INVENTADOS (vocab_ficticio_*.xml) numa fonte com sigla
aleatoria - nunca o DeCS de verdade.

Cobre: nome preferido, sinonimo, conceito mais especifico, outro idioma,
codigo; ligacao "rejeitado" nunca entra; sem edicao ativa nada muda; a busca
/search traz a imagem e a explicacao; autocompletar com login, no maximo 10.
"""

import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text

from app.modules.audit_logs import AuditLog
from app.modules.busca_texto import termos_relacionados
from app.modules.terminologia import busca
from app.modules.terminologia.importacao import MARCA_IMPORTADOR, MetadadosEdicao, aplicar, ativar, localizar_arquivos
from app.modules.terminologia.modelo import Edicao, Fonte
from app.modules.users import UserRole
from app.modules.vocabulario import CurationTermo, TermoVocabulario, normalizar
from app.modules.vocabulario_ligacao import VocabularioMapeamento
from tests.conftest import cabecalho_auth, obter_token

PASTA = Path(__file__).parent / "dados" / "terminologia"


@pytest.fixture()
def cenario(db, monkeypatch):
    """Edicao inventada ativa + termo A ligado a D900001 (a conferir) + termo B
    ligado a D900002 (REJEITADO pela curadoria)."""
    sigla = f"T{uuid.uuid4().hex[:12]}"
    marca = uuid.uuid4().hex[:6]
    ultimo_log = db.query(AuditLog.id).order_by(AuditLog.id.desc()).limit(1).scalar() or 0
    aplicar(db, localizar_arquivos(PASTA), MetadadosEdicao(sigla=sigla), normalizar, "teste")
    ativar(db, sigla, "2026", "teste")
    edicao_id = db.scalar(select(Edicao.id).join(Fonte).where(Fonte.sigla == sigla))
    termos = {}
    for chave, nome, ui, situacao in (("a", f"Lesão Teste F4 {marca}", "D900001", "a_conferir"),
                                      ("b", f"Sinal Teste F4 {marca}", "D900002", "rejeitado")):
        t = TermoVocabulario(termo=nome, termo_normalizado=normalizar(nome), categoria="achado")
        db.add(t)
        db.flush()
        db.add(VocabularioMapeamento(termo_id=t.id, edicao_id=edicao_id, descritor_ui=ui, tipo="exactMatch",
                                     situacao=situacao, origem="teste F4"))
        termos[chave] = t
    db.commit()
    monkeypatch.setattr(busca, "SIGLA_BUSCA", sigla)
    yield termos
    db.rollback()
    db.query(TermoVocabulario).filter(TermoVocabulario.id.in_([t.id for t in termos.values()])).delete(
        synchronize_session=False)
    db.commit()
    db.execute(text(MARCA_IMPORTADOR))
    fonte_id = db.scalar(select(Fonte.id).where(Fonte.sigla == sigla))
    db.query(Edicao).filter(Edicao.fonte_id == fonte_id).delete(synchronize_session=False)
    db.query(Fonte).filter(Fonte.id == fonte_id).delete(synchronize_session=False)
    db.execute(text("SET LOCAL session_replication_role = replica"))
    db.query(AuditLog).filter(AuditLog.id > ultimo_log).delete(synchronize_session=False)
    db.commit()


@pytest.mark.parametrize("consulta, idioma, relacao", [
    ("Fictional Tooth Lesion", "en", "nome_preferido"),   # ingles
    ("lesion, fictional tooth", "en", "sinonimo"),         # sinonimo, outra ordem, minusculas
    ("Lesão Dentária Fictícia", "pt", "nome_preferido"),   # portugues
    ("lesao dentaria ficticia", "pt", "nome_preferido"),   # sem acento
    ("lesión dental ficticia", "es-ES", "nome_preferido"),  # espanhol da Espanha (sem codigo de termo)
    ("Fictional Spot", "en", "conceito_mais_especifico"),   # conceito mais especifico do mesmo descritor
    # "mancha ficticia": no pt e conceito mais especifico, no es-ES e sinonimo do
    # conceito preferido (como "manchas blancas del esmalte" no DeCS real) - vale o mais forte
    ("Mancha Fictícia", "es-ES", "sinonimo"),
])
def test_qualquer_idioma_chega_ao_mesmo_termo_do_radix(db, cenario, consulta, idioma, relacao):
    achados = busca.correspondencias(db, consulta)
    assert [(c.termo_id, c.descritor, c.idioma, c.relacao) for c in achados] == [
        (cenario["a"].id, "D900001", idioma, relacao)]
    assert achados[0].situacao_ligacao == "a_conferir"


def test_codigo_do_descritor(db, cenario):
    achados = busca.correspondencias(db, "d900001")
    assert [(c.termo_id, c.via) for c in achados] == [(cenario["a"].id, "codigo")]


def test_ligacao_rejeitada_nunca_entra(db, cenario):
    assert busca.correspondencias(db, "Sinal Ósseo Fictício") == []
    assert busca.correspondencias(db, "D900002") == []


def test_sem_edicao_ativa_nada_muda(db, cenario, monkeypatch):
    monkeypatch.setattr(busca, "SIGLA_BUSCA", "NAO-EXISTE")
    assert busca.correspondencias(db, "Fictional Tooth Lesion") == []


def test_busca_por_sinonimos_que_ja_existia_recebe_o_termo(db, cenario):
    ids = {t.id for t in termos_relacionados(db, normalizar("Caries dentaires ficticias"))}
    assert cenario["a"].id not in ids  # texto que nao existe no DeCS: nada
    ids = {t.id for t in termos_relacionados(db, normalizar("lesión dental ficticia"))}
    assert cenario["a"].id in ids


@pytest.fixture()
def h(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


def test_busca_da_tela_traz_a_imagem_e_explica(client, db, cenario, criar_ficha, h):
    ficha = criar_ficha()
    outra = criar_ficha()
    db.add(CurationTermo(curation_id=ficha.id, termo_id=cenario["a"].id))
    db.commit()
    try:
        r = client.get("/search", params={"texto": "Fictional Tooth Lesion", "limit": 200}, headers=h)
        assert r.status_code == 200, r.text
        corpo = r.json()
        ids = {i["curation_id"] for i in corpo["itens"]}
        assert ficha.id in ids and outra.id not in ids
        explicacao = corpo["explicacao_busca"]
        assert explicacao[0]["consulta"] == "Fictional Tooth Lesion"
        assert explicacao[0]["pelo_decs"][0]["termo_id"] == cenario["a"].id
        assert explicacao[0]["pelo_decs"][0]["descritor"] == "D900001"
    finally:
        db.query(CurationTermo).filter(CurationTermo.curation_id == ficha.id).delete()
        db.commit()


def test_autocompletar_em_varios_idiomas_com_login_e_limite(client, db, cenario, h):
    r = client.get("/vocabulario/sugestoes-multilingue", params={"q": "fictional"}, headers=h)
    assert r.status_code == 200, r.text
    sugestoes = r.json()["sugestoes"]
    assert [s["termo_id"] for s in sugestoes] == [cenario["a"].id]
    assert sugestoes[0]["token"] == f"vocab:{cenario['a'].id}" and sugestoes[0]["idioma"] == "en"
    assert len(sugestoes) <= busca.MAX_SUGESTOES
    so_frances = client.get("/vocabulario/sugestoes-multilingue", params={"q": "fictional", "idioma": "fr"}, headers=h)
    assert so_frances.json()["sugestoes"] == []
    assert client.get("/vocabulario/sugestoes-multilingue", params={"q": "fi"}, headers=h).status_code == 422
    assert client.get("/vocabulario/sugestoes-multilingue", params={"q": "fictional"}).status_code == 401
