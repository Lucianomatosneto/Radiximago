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


@pytest.fixture()
def professor(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.professor).email))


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


# --- Revisao independente e kappa (F6, 07/12/2026) ---

from app.modules.vocabulario_ligacao import kappa_de_cohen, leitura_kappa  # noqa: E402


def test_kappa_de_cohen_conta_conhecida():
    # exemplo classico 2x2: 20 itens, 14 iguais; cada revisor diz "sim" 12 e 10 vezes
    pares = [("s", "s")] * 8 + [("s", "n")] * 4 + [("n", "s")] * 2 + [("n", "n")] * 6
    r = kappa_de_cohen(pares)
    po, pe = 14 / 20, (12 / 20) * (10 / 20) + (8 / 20) * (10 / 20)
    assert r["itens"] == 20 and r["concordancia"] == 0.7
    assert r["kappa"] == round((po - pe) / (1 - pe), 4) == 0.4
    assert r["leitura"] == "razoavel"
    assert kappa_de_cohen([("a", "a"), ("a", "a")])["kappa"] is None  # pe = 1: indefinido
    assert kappa_de_cohen([])["itens"] == 0
    assert leitura_kappa(0.85) == "quase_perfeita" and leitura_kappa(-0.1) == "pobre"


def test_revisao_independente_cega_e_kappa(client, db, cenario, criar_usuario):
    ana = criar_usuario(perfil=UserRole.curador)
    bia = criar_usuario(perfil=UserRole.curador)
    ha = cabecalho_auth(obter_token(client, ana.email))
    hb = cabecalho_auth(obter_token(client, bia.email))
    hadm = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    hest = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    _, la, _ = cenario["a"]
    _, lb, _ = cenario["b"]

    r = client.get("/vocabulario/revisao-independente", headers=ha)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["total_geral"] == 2 and d["respondidas"] == 0 and d["total"] == 2
    item = d["itens"][0]
    # cega: nada de tipo, situacao ou decisao oficial
    assert set(item) == {"id", "termo", "descritor", "nome_oficial", "meu_parecer"}
    assert item["nome_oficial"].get("pt") and item["meu_parecer"] is None

    assert client.put(f"/vocabulario/revisao-independente/{la}", json={"categoria": "exactMatch"}, headers=ha).status_code == 200
    assert client.put(f"/vocabulario/revisao-independente/{lb}", json={"categoria": "rejeitar", "comentario": "outro assunto"},
                      headers=ha).status_code == 200
    # mudar de ideia atualiza o mesmo parecer
    assert client.put(f"/vocabulario/revisao-independente/{lb}", json={"categoria": "closeMatch"}, headers=ha).json() == {
        "id": lb, "categoria": "closeMatch"}
    assert client.put(f"/vocabulario/revisao-independente/{la}", json={"categoria": "exactMatch"}, headers=hb).status_code == 200
    assert client.put(f"/vocabulario/revisao-independente/{lb}", json={"categoria": "rejeitar"}, headers=hb).status_code == 200

    d = client.get("/vocabulario/revisao-independente", params={"filtro": "respondidas"}, headers=ha).json()
    assert d["respondidas"] == 2 and {i["meu_parecer"]["categoria"] for i in d["itens"]} == {"exactMatch", "closeMatch"}
    assert client.get("/vocabulario/revisao-independente", headers=ha).json()["total"] == 0  # nada pendente

    # a decisao oficial nao muda
    assert db.get(VocabularioMapeamento, la).situacao == "a_conferir"

    c = client.get("/vocabulario/revisao-independente/concordancia", headers=hadm)
    assert c.status_code == 200, c.text
    c = c.json()
    assert c["ligacoes"] == 2 and len(c["revisores"]) == 2 and len(c["pares"]) == 1
    par = c["pares"][0]
    assert par["seis_categorias"]["itens"] == 2 and par["seis_categorias"]["concordancia"] == 0.5
    assert par["aceitar_ou_rejeitar"]["concordancia"] == 0.5
    assert "outro assunto" not in json.dumps(c)  # nada de pareceres individuais

    # permissoes e validacao
    assert client.get("/vocabulario/revisao-independente/concordancia", headers=ha).status_code == 403
    assert client.get("/vocabulario/revisao-independente", headers=hest).status_code == 403
    assert client.put(f"/vocabulario/revisao-independente/{la}", json={"categoria": "talvez"}, headers=ha).status_code == 422
    assert client.put("/vocabulario/revisao-independente/999999", json={"categoria": "rejeitar"}, headers=ha).status_code == 404
    log = db.scalars(select(AuditLog).where(AuditLog.acao == "vocabulario_revisao_independente",
                                            AuditLog.usuario_id == ana.id)).all()
    assert len(log) == 3


def test_descritores_ligados_para_a_lista_de_achados(client, cenario, curador, estudante, professor):
    t_a, l_a, nome_a = cenario["a"]
    t_b, l_b, _ = cenario["b"]
    client.post(f"/vocabulario/ligacoes/{l_b}/decisao", headers=curador, json={"acao": "rejeitar"})
    r = client.get("/vocabulario/descritores-ligados", headers=curador)
    assert r.status_code == 200, r.text
    meus = {x["termo_id"]: x for x in r.json()["termos"] if x["termo_id"] in (t_a, t_b)}
    assert set(meus) == {t_a}  # rejeitada fica de fora
    assert meus[t_a]["descritor"] == "D900001" and meus[t_a]["situacao"] == "a_conferir"
    assert meus[t_a]["nomes"].get("pt") and meus[t_a]["termo_normalizado"]
    assert client.get("/vocabulario/descritores-ligados", headers=estudante).status_code == 403
    # 18/12/2026: o professor ve os descritores ao abrir a ficha de um achado
    # (PERFIS_FICHA_LEITURA). So leitura e so os descritores ja ligados.
    r_prof = client.get("/vocabulario/descritores-ligados", headers=professor)
    assert r_prof.status_code == 200, r_prof.text
    assert {x["termo_id"] for x in r_prof.json()["termos"]} == {x["termo_id"] for x in r.json()["termos"]}


# --- 07/12/2026 (pedido do Luciano): cada idioma do site so com os seus termos ---

def test_ligacoes_em_ordem_e_busca_no_idioma_do_site(client, db, cenario, curador):
    from app.modules.vocabulario import SinonimoTermo

    termo_a, _, nome_a = cenario["a"]
    db.add(SinonimoTermo(termo_id=termo_a, sinonimo=f"sin pt {nome_a}", sinonimo_normalizado=normalizar(f"sin pt {nome_a}")))
    db.add(SinonimoTermo(termo_id=termo_a, sinonimo=f"syn en {nome_a}", sinonimo_normalizado=normalizar(f"syn en {nome_a}"),
                         idioma="en"))
    db.commit()
    r = client.get("/vocabulario/ligacoes", params={"idioma": "en", "q": "EN ", "limit": 100}, headers=curador)
    assert r.status_code == 200, r.text
    itens = _meus(r.json()["itens"], cenario)
    nomes_en = [next(x["rotulo"] for x in i["rotulos"] if x["idioma"] == "en") for i in itens]
    assert nomes_en == sorted(nomes_en, key=str.lower) and len(nomes_en) == 2
    item_a = next(i for i in itens if i["termo_id"] == termo_a)
    assert {(s["sinonimo"][:6], s["idioma"]) for s in item_a["sinonimos"]} == {("sin pt", "pt"), ("syn en", "en")}
    # o codigo do descritor tambem acha
    r = client.get("/vocabulario/ligacoes", params={"q": "D900002"}, headers=curador)
    assert [i["termo_id"] for i in _meus(r.json()["itens"], cenario)] == [cenario["b"][0]]
    # idioma fora dos 4 do site: 422
    assert client.get("/vocabulario/ligacoes", params={"idioma": "de"}, headers=curador).status_code == 422


def test_sinonimo_guarda_idioma_e_nomes_so_para_a_equipe(client, cenario, curador, estudante):
    termo_a, _, nome_a = cenario["a"]
    r = client.post(f"/vocabulario/termos/{termo_a}/sinonimos", json={"sinonimo": f"fr syn {nome_a}", "idioma": "fr"},
                    headers=curador)
    assert r.status_code == 200, r.text
    assert {"sinonimo": f"fr syn {nome_a}", "idioma": "fr"}.items() <= next(
        s for s in r.json()["sinonimos"] if s["sinonimo"].startswith("fr syn")).items()
    assert r.json()["nomes"] == {"en": f"EN {nome_a}"}
    assert client.post(f"/vocabulario/termos/{termo_a}/sinonimos", json={"sinonimo": "xx yy", "idioma": "de"},
                       headers=curador).status_code == 422

    com = client.get("/vocabulario", params={"com_nomes": "true"}, headers=curador).json()["termos"]
    assert next(t for t in com if t["id"] == termo_a)["nomes"] == {"en": f"EN {nome_a}"}
    sem = client.get("/vocabulario", params={"com_nomes": "true"}, headers=estudante).json()["termos"]
    assert "nomes" not in next(t for t in sem if t["id"] == termo_a)


def test_script_classifica_idioma_dos_sinonimos(db, cenario, monkeypatch):
    from scripts import classificar_idioma_sinonimos as script

    from app.modules.vocabulario import SinonimoTermo

    monkeypatch.setattr(script, "SIGLA", rota.SIGLA)
    monkeypatch.setattr(script, "CAMINHOS_VTRI", ())
    termo_a, _, nome_a = cenario["a"]
    textos = {"en": f"EN {nome_a}", "es": "lesión dental ficticia", "?": f"texto sem idioma {nome_a}",
              "pt": f"ja tem idioma {nome_a}"}
    ids = {}
    for chave, texto in textos.items():
        s = SinonimoTermo(termo_id=termo_a, sinonimo=texto, sinonimo_normalizado=normalizar(texto),
                          idioma="pt" if chave == "pt" else None)
        db.add(s)
        db.flush()
        ids[chave] = s.id
    # texto de OUTRO descritor do DeCS (o termo b esta ligado ao D900002): achado pela busca geral
    outro = SinonimoTermo(termo_id=cenario["b"][0], sinonimo="concepto solo traducido",
                          sinonimo_normalizado=normalizar("concepto solo traducido"))
    db.add(outro)
    db.flush()
    ids["geral"] = outro.id
    db.commit()
    antes = db.query(AuditLog).filter(AuditLog.acao == script.ACAO_AUDITORIA).count()

    simulado = script.classificar(db, aplicar=False)
    assert simulado.por_idioma["en"] >= 1 and simulado.por_idioma["es"] >= 1
    db.expire_all()
    assert db.get(SinonimoTermo, ids["en"]).idioma is None  # simulacao nao grava

    script.classificar(db, aplicar=True)
    db.expire_all()
    assert db.get(SinonimoTermo, ids["en"]).idioma == "en"
    assert db.get(SinonimoTermo, ids["es"]).idioma == "es"
    assert db.get(SinonimoTermo, ids["geral"]).idioma == "es"
    assert db.get(SinonimoTermo, ids["?"]).idioma is None  # nao descoberto: continua portugues
    assert db.get(SinonimoTermo, ids["pt"]).idioma == "pt"  # ja preenchido: nunca troca
    assert db.query(AuditLog).filter(AuditLog.acao == script.ACAO_AUDITORIA).count() == antes + 1

    de_novo = script.classificar(db, aplicar=True)  # idempotente
    assert de_novo.classificados == 0


def test_script_de_idioma_grava_fora_da_api():
    """Regressao (07/12/2026, producao): rodado sozinho (fora da API), o script
    precisa carregar o modelo de usuarios - senao a gravacao da auditoria falha
    com NoReferencedTableError e nada e gravado."""
    import subprocess
    import sys

    codigo = ("import scripts.classificar_idioma_sinonimos\n"
              "from app.modules.audit_logs import AuditLog\n"
              "AuditLog.__table__.foreign_keys.pop().column\n")
    r = subprocess.run([sys.executable, "-c", codigo], cwd=Path(__file__).resolve().parents[1],
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stderr[-800:]


# --- 07/12/2026: definicao no idioma do site ---------------------------------

def test_definicao_por_idioma_equipe_antiga_e_decs(client, db, cenario, curador, estudante):
    termo_a, _, nome_a = cenario["a"]
    t = db.get(TermoVocabulario, termo_a)
    t.definicao, t.definicao_fonte = "Old MeSH text.", "MeSH 2026. Definicao oficial em ingles; traducao pendente."
    db.commit()
    r = client.get(f"/vocabulario/termos/{termo_a}/definicoes", headers=curador)
    assert r.status_code == 200, r.text
    d = r.json()["definicoes"]
    # portugues: a oficial do DeCS; ingles: a antiga (MeSH); sem nada em fr
    assert d["pt"] == {"texto": "Definição inventada para testes.", "fonte": d["pt"]["fonte"], "origem": "decs"}
    assert d["pt"]["fonte"].startswith(rota.SIGLA)
    assert d["en"] == {"texto": "Old MeSH text.", "fonte": t.definicao_fonte, "origem": "antiga"}
    assert d["fr"] is None
    assert d["es"]["origem"] == "decs"  # o arquivo de teste so tem es-ES: vale para o site em espanhol
    # estudante nao ve a tela da equipe
    assert client.get(f"/vocabulario/termos/{termo_a}/definicoes", headers=estudante).status_code == 403

    # a equipe escreve em portugues: passa na frente do DeCS; exige fonte; vai para a auditoria
    assert client.put(f"/vocabulario/termos/{termo_a}/definicoes/pt", json={"texto": "Texto da equipe."},
                      headers=curador).status_code == 422
    r = client.put(f"/vocabulario/termos/{termo_a}/definicoes/pt", json={"texto": "Texto da equipe.", "fonte": "Curadoria"},
                   headers=curador)
    assert r.status_code == 200, r.text
    assert r.json()["definicoes"]["pt"] == {"texto": "Texto da equipe.", "fonte": "Curadoria", "origem": "equipe"}
    assert db.query(AuditLog).filter(AuditLog.acao == "vocabulario_definicao_idioma",
                                     AuditLog.entidade_id == termo_a).count() == 1
    assert client.put(f"/vocabulario/termos/{termo_a}/definicoes/de", json={"texto": "x", "fonte": "y"},
                      headers=curador).status_code == 422

    # o "?" da imagem: no idioma pedido, a da equipe; sem ela, a antiga (com o idioma dela)
    q = client.get("/vocabulario/definicao", params={"texto": nome_a, "idioma": "pt"}, headers=estudante).json()
    assert (q["definicao"], q["idioma_definicao"], q["origem"]) == ("Texto da equipe.", "pt", "equipe")
    q = client.get("/vocabulario/definicao", params={"texto": nome_a, "idioma": "es"}, headers=estudante).json()
    assert (q["definicao"], q["idioma_definicao"], q["origem"]) == ("Old MeSH text.", "en", "antiga")

    # apagar (texto vazio): volta a oficial do DeCS; a definicao antiga nunca muda
    r = client.put(f"/vocabulario/termos/{termo_a}/definicoes/pt", json={"texto": ""}, headers=curador)
    assert r.json()["definicoes"]["pt"]["origem"] == "decs"
    db.expire_all()
    assert db.get(TermoVocabulario, termo_a).definicao == "Old MeSH text."


def test_definicao_antiga_do_curador_vale_para_o_portugues(db, cenario):
    t = db.get(TermoVocabulario, cenario["b"][0])
    t.definicao, t.definicao_fonte = "Texto do curador.", "Texto do curador"
    db.commit()
    d = rota.definicoes_por_idioma(db, t)
    assert d["pt"] == {"texto": "Texto do curador.", "fonte": "Texto do curador", "origem": "antiga"}
