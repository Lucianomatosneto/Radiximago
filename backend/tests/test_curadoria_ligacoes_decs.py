"""
DeCS 2026 - fase F5 (API): curadoria das ligacoes do vocabulario ao DeCS (07/12/2026).
Dados INVENTADOS (vocab_ficticio_*.xml) numa fonte com sigla aleatoria.

- lista com contagens e filtro "nome diferente do DeCS", so para curadoria;
- validar troca o tipo, grava quem e quando, confirma os nomes por idioma;
- rejeitar tira da busca (F4) - o DeCS nunca muda;
- corrigir um nome passa a origem para "equipe";
- estudante recebe 403; tudo vai para a auditoria.
"""

import json
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text

from app.modules import vocabulario_ligacao_router as rota
from app.modules.audit_logs import AuditLog
from app.modules.terminologia import busca
from app.modules.terminologia.importacao import MARCA_IMPORTADOR, MetadadosEdicao, aplicar, ativar, localizar_arquivos
from app.modules.terminologia.modelo import Edicao, Fonte, Termo
from app.modules.users import UserRole
from app.modules.vocabulario import TermoVocabulario, normalizar
from app.modules.vocabulario_ligacao import VocabularioMapeamento, VocabularioRotulo
from tests.conftest import cabecalho_auth, obter_token

PASTA = Path(__file__).parent / "dados" / "terminologia"


@pytest.fixture()
def cenario(db, monkeypatch):
    sigla = f"T{uuid.uuid4().hex[:12]}"
    marca = uuid.uuid4().hex[:6]
    ultimo_log = db.query(AuditLog.id).order_by(AuditLog.id.desc()).limit(1).scalar() or 0
    aplicar(db, localizar_arquivos(PASTA), MetadadosEdicao(sigla=sigla), normalizar, "teste")
    ativar(db, sigla, "2026", "teste")
    edicao_id = db.scalar(select(Edicao.id).join(Fonte).where(Fonte.sigla == sigla))
    dados = {}
    for chave, nome, ui, tipo in (("a", f"Lesão F5 {marca}", "D900001", "exactMatch"),
                                  ("b", f"Sinal tela F5 {marca}", "D900002", "closeMatch")):
        t = TermoVocabulario(termo=nome, termo_normalizado=normalizar(nome), categoria="achado")
        db.add(t)
        db.flush()
        m = VocabularioMapeamento(termo_id=t.id, edicao_id=edicao_id, descritor_ui=ui, tipo=tipo,
                                  situacao="a_conferir", origem="teste F5")
        db.add(m)
        db.add(VocabularioRotulo(termo_id=t.id, idioma="pt", rotulo=nome, origem="radix"))
        db.add(VocabularioRotulo(termo_id=t.id, idioma="en", rotulo=f"EN {nome}", origem="decs"))
        db.flush()
        dados[chave] = (t, m)
    db.commit()
    monkeypatch.setattr(rota, "SIGLA", sigla)
    monkeypatch.setattr(busca, "SIGLA_BUSCA", sigla)
    yield {k: (t.id, m.id, t.termo) for k, (t, m) in dados.items()}
    db.rollback()
    db.query(TermoVocabulario).filter(TermoVocabulario.id.in_([t.id for t, _ in dados.values()])).delete(
        synchronize_session=False)
    db.commit()
    db.execute(text(MARCA_IMPORTADOR))
    fonte_id = db.scalar(select(Fonte.id).where(Fonte.sigla == sigla))
    db.query(Edicao).filter(Edicao.fonte_id == fonte_id).delete(synchronize_session=False)
    db.query(Fonte).filter(Fonte.id == fonte_id).delete(synchronize_session=False)
    db.execute(text("SET LOCAL session_replication_role = replica"))
    db.query(AuditLog).filter(AuditLog.id > ultimo_log).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def curador(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))


@pytest.fixture()
def estudante(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


def _meus(itens, cenario):
    ids = {m for _, m, _ in cenario.values()}
    return [i for i in itens if i["id"] in ids]


def test_lista_com_contagens_nome_oficial_e_filtro(client, cenario, curador):
    r = client.get("/vocabulario/ligacoes", params={"limit": 100}, headers=curador)
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["contagens"]["a_conferir"] >= 2 and corpo["contagens"]["nome_diferente"] >= 1
    item = next(i for i in corpo["itens"] if i["id"] == cenario["a"][1])
    assert item["nome_oficial"]["pt"] == "Lesão Dentária Fictícia" and item["nome_oficial"]["en"] == "Fictional Tooth Lesion"
    assert [x["idioma"] for x in item["rotulos"]] == ["pt", "en"]
    diferentes = client.get("/vocabulario/ligacoes", params={"filtro": "nome_diferente", "limit": 100},
                            headers=curador).json()["itens"]
    assert [i["id"] for i in _meus(diferentes, cenario)] == [cenario["b"][1]]
    assert client.get("/vocabulario/ligacoes", params={"limit": 101}, headers=curador).status_code == 422


def test_validar_troca_tipo_grava_quem_e_confirma_nomes(client, db, cenario, curador):
    _, ligacao_id, _ = cenario["b"]
    r = client.post(f"/vocabulario/ligacoes/{ligacao_id}/decisao", headers=curador,
                    json={"acao": "validar", "tipo": "narrowMatch", "justificativa": "Mais específico que o DeCS."})
    assert r.status_code == 200, r.text
    assert r.json() == {"id": ligacao_id, "situacao": "validado", "tipo": "narrowMatch", "rotulos_validados": 2}
    db.expire_all()
    m = db.get(VocabularioMapeamento, ligacao_id)
    assert m.decidido_por_id is not None and m.decidido_em is not None
    log = db.scalars(select(AuditLog).where(AuditLog.acao == "vocabulario_ligacao_decidida")
                     .order_by(AuditLog.id.desc())).first()
    assert json.loads(log.detalhes)["antes"] == {"situacao": "a_conferir", "tipo": "closeMatch"}


def test_rejeitar_tira_da_busca_e_nao_muda_o_decs(client, db, cenario, curador):
    termo_id, ligacao_id, _ = cenario["a"]
    antes = db.scalar(select(Termo.texto).where(Termo.texto == "Fictional Tooth Lesion"))
    assert [c.termo_id for c in busca.correspondencias(db, "Fictional Tooth Lesion")] == [termo_id]
    r = client.post(f"/vocabulario/ligacoes/{ligacao_id}/decisao", headers=curador, json={"acao": "rejeitar"})
    assert r.status_code == 200 and r.json()["situacao"] == "rejeitado"
    db.expire_all()
    assert busca.correspondencias(db, "Fictional Tooth Lesion") == []
    assert db.scalar(select(Termo.texto).where(Termo.texto == "Fictional Tooth Lesion")) == antes


def test_corrigir_nome_passa_para_a_equipe(client, db, cenario, curador):
    termo_id = cenario["a"][0]
    rotulo = db.scalar(select(VocabularioRotulo).where(VocabularioRotulo.termo_id == termo_id,
                                                       VocabularioRotulo.idioma == "en"))
    r = client.put(f"/vocabulario/rotulos/{rotulo.id}", headers=curador, json={"rotulo": "Tooth lesion (team)"})
    assert r.status_code == 200, r.text
    assert r.json() | {} == {"id": rotulo.id, "idioma": "en", "rotulo": "Tooth lesion (team)", "origem": "equipe",
                             "situacao": "validado"}


def test_fonte_oficial_mostra_edicao_e_ligacoes(client, cenario, curador):
    r = client.get("/vocabulario/fonte-oficial", headers=curador)
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["edicao"]["referencia_licenca"] == "BIR-DIR-317/26" and corpo["edicao"]["situacao"] == "ativa"
    assert corpo["importacoes"][0]["situacao"] == "concluida" and len(corpo["importacoes"][0]["arquivos"]) == 3
    assert corpo["ligacoes"]["a_conferir"] >= 2


@pytest.mark.parametrize("metodo, caminho", [
    ("get", "/vocabulario/ligacoes"), ("get", "/vocabulario/fonte-oficial"),
    ("post", "/vocabulario/ligacoes/1/decisao"), ("put", "/vocabulario/rotulos/1"),
])
def test_estudante_nao_acessa(client, estudante, metodo, caminho):
    corpo = {"acao": "validar"} if "decisao" in caminho else {"validar": True}
    r = getattr(client, metodo)(caminho, headers=estudante, **({} if metodo == "get" else {"json": corpo}))
    assert r.status_code == 403


# --- Imagem aberta: termo do DeCS no "?" do achado (F5, 07/12/2026) ---

def test_termo_decs_traz_codigo_nomes_e_definicao(client, cenario, estudante):
    _, _, nome = cenario["a"]
    r = client.get("/vocabulario/descritor-do-achado", params={"texto": nome.upper()}, headers=estudante)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["termo"] == nome and d["descritor"] == "D900001" and d["situacao"] == "a_conferir"
    assert d["nomes"] == [{"idioma": "en", "nome": f"EN {nome}", "situacao": "a_conferir"}]
    assert d["definicao"] == "Definição inventada para testes." and d["definicao_idioma"] == "pt"
    assert d["url_mesh"] == "https://meshb.nlm.nih.gov/record/ui?ui=D900001"
    # nenhuma lista do DeCS: so o que foi pedido
    assert set(d) == {"termo", "descritor", "tipo", "situacao", "nomes", "definicao", "definicao_idioma",
                      "fonte", "detentor", "licenca", "url_fonte", "url_mesh"}


def test_termo_decs_rejeitado_ou_inexistente_da_404_e_exige_login(client, cenario, curador, estudante):
    _, ligacao_id, nome = cenario["a"]
    assert client.get("/vocabulario/descritor-do-achado", params={"texto": nome}).status_code == 401
    assert client.get("/vocabulario/descritor-do-achado", params={"texto": "nada assim"}, headers=estudante).status_code == 404
    assert client.get("/vocabulario/descritor-do-achado", params={"texto": nome, "idioma": "de"},
                      headers=estudante).status_code == 422
    client.post(f"/vocabulario/ligacoes/{ligacao_id}/decisao", headers=curador, json={"acao": "rejeitar"})
    r = client.get("/vocabulario/descritor-do-achado", params={"texto": nome}, headers=estudante)
    assert r.status_code == 404 and r.json()["detail"] == rota.SEM_TERMO_DECS
