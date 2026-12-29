"""RDX-207: os pontos do dente rapido ficam com a estrutura, e refazer nao deixa sobra."""

import pytest

from app.modules import segmentacoes_escudo_router
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes_apagadas import SegmentacaoApagada
from app.modules.segmentacoes_dentes import DenteDaEstrutura
from app.modules.segmentacoes_escudo import EscudoDaEstrutura
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.test_linha_escudo import GRADE, QUADRADO
from tests.test_segmentacoes import _png
from tests.test_segmentacoes_pessoais import _user

PONTOS = [{"papel": p, "coluna": 10 + i, "linha": 8, "corte": 3 + i} for i, p in enumerate(["coroa", "apice", "mesial", "distal", "vestibular", "lingual"])]
A_MAIS = {"papel": "extra", "coluna": 12, "linha": 9, "corte": 5, "dentro": True}
ANTIGO, NOVO, MANUAL = (12, 6, 18, 12), (13, 7, 17, 11), (12, 6, 14, 8)


@pytest.fixture
def exame(client, db, criar_usuario, criar_ficha, monkeypatch):
    monkeypatch.setattr(segmentacoes_escudo_router, "_grade_da_tomografia", lambda *_: (None, GRADE, None))
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    curador, h = _user(client, criar_usuario, UserRole.curador)

    class E:
        base, cabecalho, ficha_id, usuario = f"/segmentacoes-pessoais/ficha/{ficha.id}", h, ficha.id, curador

        def lote(self, caixa=ANTIGO, cortes=(5, 6, 7), nome="Dente 11", dente=True, **mais):
            corpo = {"nome": nome, "dente": 11, "cor": "#56b4e9", "cortes": [{"plano": "axial", "corte": c, "mascara": _png(40, 20, caixa=caixa)} for c in cortes], **mais}
            if dente:
                corpo.setdefault("dente_rapido", {"pontos": PONTOS, "raizes": 1})
            return client.post(f"{self.base}/lote", headers=h, json=corpo)

        def dentes(self, cabecalho=h):
            r = client.get(f"{self.base}/dentes-rapidos", headers=cabecalho)
            assert r.status_code == 200, r.text
            return r.json()["itens"]

        def itens(self):
            return client.get(self.base, headers=h).json()["itens"]

        def desfazer(self, itens):
            return client.post(f"{self.base}/lote/desfazer", headers=h, json={"itens": itens})

        def retocar(self, ident, caixa):
            return client.patch(f"/segmentacoes-pessoais/{ident}", headers=h, json={"mascara": _png(40, 20, caixa=caixa)})

    yield E()
    db.rollback()
    for modelo, dono in ((SegmentacaoPessoal, "usuario_id"), (SegmentacaoApagada, "dono_id"), (EscudoDaEstrutura, "dono_id"), (DenteDaEstrutura, "dono_id")):
        db.query(modelo).filter(getattr(modelo, dono) == curador.id).delete()
    db.commit()


def test_reabrir_traz_os_pontos_as_raizes_e_como_tirar(exame):
    feito = exame.lote(dente_rapido={"pontos": [*PONTOS, A_MAIS], "raizes": 3}).json()["itens"]
    [d] = exame.dentes()
    assert (d["nome"], d["raizes"], d["pontos"]) == ("Dente 11", 3, [*PONTOS, A_MAIS])
    assert d["itens"] == feito and len(feito) == 3
    # com o que veio, a pintura sai inteira, e os pontos nao apontam mais para ela
    assert exame.desfazer(d["itens"]).status_code == 200
    assert exame.itens() == [] and exame.dentes() == []


def test_o_que_havia_antes_volta(exame):
    exame.lote(MANUAL, cortes=(6,), dente=False)
    era = exame.itens()[0]["mascara"]
    exame.lote()
    [d] = exame.dentes()
    assert {i["anterior"] for i in d["itens"]} == {None, era}
    exame.desfazer(d["itens"])
    assert [s["mascara"] for s in exame.itens()] == [era]
    [d] = exame.dentes()
    assert d["itens"] == [] and d["pontos"] == PONTOS


def test_retoque_manual_e_corte_apagado_sao_percebidos(exame, client):
    itens = exame.lote().json()["itens"]
    assert exame.retocar(itens[1]["id"], (12, 6, 20, 14)).status_code == 200
    assert exame.dentes()[0]["itens"] is None
    exame.lote(nome="Dente 12")
    alvo = next(s for s in exame.itens() if s["nome"] == "Dente 12")
    client.delete(f"/segmentacoes-pessoais/{alvo['id']}", headers=exame.cabecalho)
    assert {d["nome"]: d["itens"] for d in exame.dentes()} == {"Dente 11": None, "Dente 12": None}


def test_trocar_nao_deixa_sobra_e_a_antiga_da_para_recuperar(exame, client):
    itens = exame.lote(cortes=(5, 6, 7)).json()["itens"]
    exame.retocar(itens[0]["id"], (12, 6, 20, 14))
    client.put(f"/segmentacoes/ficha/{exame.ficha_id}/escudo", headers=exame.cabecalho, json={"nome": "Dente 11", "pessoal": True, "pontos": QUADRADO, "corte_inicial": 0, "corte_final": 20})
    r = exame.lote(NOVO, cortes=(6, 7, 8), trocar=True)
    assert r.status_code == 201, r.text
    assert {s["corte"] for s in exame.itens()} == {6, 7, 8}
    assert all(s["pixels"] == 16 for s in exame.itens())
    assert [i["anterior"] for i in r.json()["itens"]] == [None] * 3
    assert exame.dentes()[0]["itens"] == r.json()["itens"]
    # a linha escudo continua com a estrutura
    escudos = client.get(f"/segmentacoes/ficha/{exame.ficha_id}/escudos", params={"pessoal": True}, headers=exame.cabecalho).json()["itens"]
    assert [e["nome"] for e in escudos] == ["Dente 11"]
    [apagada] = client.get(f"{exame.base}/apagadas", headers=exame.cabecalho).json()["itens"]
    assert apagada["cortes"] == 3


def test_trocar_repetido_nao_muda_nada(exame, client):
    exame.lote(ANTIGO)
    primeiro = exame.lote(NOVO, trocar=True).json()["itens"]
    assert exame.lote(NOVO, trocar=True).json()["itens"] == []
    assert exame.dentes()[0]["itens"] == primeiro
    assert len(client.get(f"{exame.base}/apagadas", headers=exame.cabecalho).json()["itens"]) == 1


def test_trocar_recusado_deixa_a_antiga(exame, client):
    exame.lote(ANTIGO)
    antes = exame.itens()
    client.put(f"/segmentacoes/ficha/{exame.ficha_id}/escudo", headers=exame.cabecalho, json={"nome": "Dente 11", "pessoal": True, "pontos": QUADRADO, "corte_inicial": 0, "corte_final": 20})
    assert exame.lote((25, 2, 30, 10), trocar=True).status_code == 422
    assert exame.itens() == antes and exame.dentes()[0]["itens"]


def test_pedido_repetido_mantem_como_desfazer(exame):
    primeiro = exame.lote().json()["itens"]
    assert exame.lote().json()["itens"] == []
    assert exame.dentes()[0]["itens"] == primeiro


def test_acompanha_o_nome_e_a_estrutura_apagada(exame, client):
    exame.lote()
    client.put(f"{exame.base}/estrutura-nome", headers=exame.cabecalho, json={"nome": "Dente 11", "novo_nome": "Incisivo"})
    [d] = exame.dentes()
    assert d["nome"] == "Incisivo" and len(d["itens"]) == 3
    client.delete(f"{exame.base}/estrutura", params={"nome": "Incisivo"}, headers=exame.cabecalho)
    assert exame.dentes() == []
    exame.lote(nome="Incisivo", dente=False, cortes=(9,))
    assert exame.dentes() == [], "a estrutura nova com o mesmo nome nao herda os pontos"
    client.delete(f"{exame.base}/estrutura", params={"nome": "Incisivo"}, headers=exame.cabecalho)
    lote = client.get(f"{exame.base}/apagadas", headers=exame.cabecalho).json()["itens"][1]["lote"]
    assert client.post(f"{exame.base}/apagadas/{lote}/recuperar", headers=exame.cabecalho).status_code == 200
    [d] = exame.dentes()
    assert d["pontos"] == PONTOS and len(d["itens"]) == 3
    assert exame.desfazer(d["itens"]).status_code == 200


@pytest.mark.parametrize("trocar", [False, True])
def test_refazer_mantem_o_filtro_de_densidade(exame, db, trocar):
    exame.lote()
    db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.usuario_id == exame.usuario.id).update({"limiar_min": 300, "limiar_max": 2000})
    db.commit()
    if not trocar:
        assert exame.desfazer(exame.dentes()[0]["itens"]).status_code == 200
    assert exame.lote(NOVO, cortes=(6, 7, 8), trocar=trocar).status_code == 201
    assert [(s["corte"], s["limiar_min"], s["limiar_max"]) for s in exame.itens()] == [(c, 300, 2000) for c in (6, 7, 8)]


def test_desfazer_outra_ferramenta_mantem_o_dente(exame):
    primeiro = exame.lote().json()["itens"]
    semente = exame.lote((12, 6, 22, 14), dente=False).json()["itens"]
    assert exame.dentes()[0]["itens"] is None
    assert exame.desfazer(semente).status_code == 200
    assert [i["id"] for i in exame.dentes()[0]["itens"]] == [i["id"] for i in primeiro]


def test_pontos_de_uma_que_saiu_nao_passam_para_a_renomeada(exame, client, db):
    exame.desfazer(exame.lote().json()["itens"])
    exame.lote(nome="Outra", dente=False)
    client.put(f"{exame.base}/estrutura-nome", headers=exame.cabecalho, json={"nome": "Outra", "novo_nome": "Dente 11"})
    assert exame.dentes() == []
    assert db.query(DenteDaEstrutura).filter(DenteDaEstrutura.dono_id == exame.usuario.id).count() == 0


def test_recuperar_traz_os_pontos_dela_e_nao_os_de_um_dente_desfeito(exame, client):
    exame.lote(dente_rapido={"pontos": [*PONTOS, A_MAIS], "raizes": 2})
    client.delete(f"{exame.base}/estrutura", params={"nome": "Dente 11"}, headers=exame.cabecalho)
    exame.desfazer(exame.lote().json()["itens"])
    lote = client.get(f"{exame.base}/apagadas", headers=exame.cabecalho).json()["itens"][0]["lote"]
    client.post(f"{exame.base}/apagadas/{lote}/recuperar", headers=exame.cabecalho)
    [d] = exame.dentes()
    assert d["raizes"] == 2 and len(d["pontos"]) == 7 and len(d["itens"]) == 3


def test_trocar_desfazer_e_recuperar_traz_os_pontos_do_dente_antigo(exame, client):
    """RDX-211: a troca punha os pontos novos por cima, e a pintura antiga voltava com eles."""
    exame.lote(dente_rapido={"pontos": [*PONTOS, A_MAIS], "raizes": 2})
    novo = exame.lote(NOVO, trocar=True)
    assert exame.dentes()[0]["raizes"] == 1
    exame.desfazer(novo.json()["itens"])
    [apagada] = client.get(f"{exame.base}/apagadas", headers=exame.cabecalho).json()["itens"]
    client.post(f"{exame.base}/apagadas/{apagada['lote']}/recuperar", headers=exame.cabecalho)
    [d] = exame.dentes()
    assert (d["raizes"], d["pontos"], len(d["itens"])) == (2, [*PONTOS, A_MAIS], 3)


def test_trocar_e_recuperar_por_cima_mantem_os_pontos_do_novo(exame, client, db):
    exame.lote(dente_rapido={"pontos": [*PONTOS, A_MAIS], "raizes": 2})
    exame.lote(NOVO, trocar=True)
    [apagada] = client.get(f"{exame.base}/apagadas", headers=exame.cabecalho).json()["itens"]
    client.post(f"{exame.base}/apagadas/{apagada['lote']}/recuperar", headers=exame.cabecalho)
    assert [d["raizes"] for d in exame.dentes()] == [1]
    assert db.query(DenteDaEstrutura).filter(DenteDaEstrutura.dono_id == exame.usuario.id).count() == 1


def test_so_o_dono_ve(exame, client, criar_usuario):
    exame.lote()
    _, outro = _user(client, criar_usuario, UserRole.curador)
    assert exame.dentes(outro) == []
    # com uma estrutura de mesmo nome, no mesmo exame
    corpo = {"nome": "Dente 11", "dente": 11, "cor": "#56b4e9", "mascara": _png(40, 20, caixa=MANUAL), "plano": "axial", "corte": 5}
    assert client.post(exame.base, headers=outro, json=corpo).status_code == 201
    assert exame.dentes(outro) == []
    client.delete(f"{exame.base}/estrutura", params={"nome": "Dente 11"}, headers=outro)
    assert client.get(f"{exame.base}/dentes-rapidos").status_code == 401


@pytest.mark.parametrize("errado", [
    {"pontos": PONTOS[:5], "raizes": 1}, {"pontos": PONTOS, "raizes": 4}, {"pontos": [*PONTOS, {**A_MAIS, "dentro": None}], "raizes": 1},
    {"pontos": [{**PONTOS[0], "papel": "nome"}, *PONTOS[1:]], "raizes": 1}, {"pontos": PONTOS * 20, "raizes": 1},
])
def test_pontos_invalidos_nao_gravam_nada(exame, errado):
    assert exame.lote(dente_rapido=errado).status_code == 422
    assert exame.itens() == []


def test_estrutura_que_saiu_corte_por_corte_nao_deixa_pontos_no_banco(exame, db, client):
    exame.lote(cortes=(5,))
    client.delete(f"/segmentacoes-pessoais/{exame.itens()[0]['id']}", headers=exame.cabecalho)
    exame.lote(nome="Dente 12", cortes=(5,))
    assert [d.nome for d in db.query(DenteDaEstrutura).filter(DenteDaEstrutura.dono_id == exame.usuario.id)] == ["Dente 12"]
