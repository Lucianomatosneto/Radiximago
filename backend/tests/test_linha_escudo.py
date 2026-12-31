"""RDX-166 (parte 1 da RDX-157): a linha escudo. Com ela ligada, nada novo e pintado fora."""

import hashlib
import json
import threading
import time
from pathlib import Path

import numpy as np
import pytest

from app.modules import segmentacoes_escudo, segmentacoes_escudo_router
from app.modules.audit_logs import AuditLog
from app.modules.curations import Curation, StatusCuradoria
from app.modules.segmentacao3d import FatiaPintada, GradeVolume, montar_volume
from app.modules.segmentacoes import SegmentacaoCuradoria, mascara_de_pontos
from app.modules.segmentacoes_apagadas import SegmentacaoApagada
from app.modules.segmentacoes_escudo import Area, EscudoDaEstrutura, _da_area, dentro_do_contorno, tubo_no_corte
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.test_pintura_ao_mesmo_tempo import _presas
from tests.test_segmentacoes import _matriz, _png
from tests.test_segmentacoes_pessoais import _user

GRADE = GradeVolume(cortes=30, linhas=20, colunas=40, espacamento=(1.0, 1.0, 1.0))
# colunas 10 a 19 e linhas 5 a 14 do axial de 40 x 20
QUADRADO = [[0.25, 0.25], [0.5, 0.25], [0.5, 0.75], [0.25, 0.75]]
DENTRO, FORA, METADE = (12, 6, 18, 12), (25, 2, 30, 10), (12, 6, 30, 12)


@pytest.fixture(params=["segmentacoes-pessoais", "segmentacoes"])
def exame(request, client, db, criar_usuario, criar_ficha, monkeypatch):
    monkeypatch.setattr(segmentacoes_escudo_router, "_grade_da_tomografia", lambda *_: (None, GRADE, None))
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    curador, h = _user(client, criar_usuario, UserRole.curador)

    class E:
        url, base, cabecalho, usuario, ficha_id = f"/{request.param}/ficha/{ficha.id}", f"/segmentacoes/ficha/{ficha.id}", h, curador, ficha.id
        area, pessoal = request.param, request.param == "segmentacoes-pessoais"

        def pintar(self, corte, caixa=DENTRO, nome="Dente 45", plano="axial", tamanho=(40, 20)):
            return client.post(self.url, headers=h, json={"nome": nome, "dente": 45, "cor": "#56b4e9", "mascara": _png(*tamanho, caixa=caixa), "plano": plano, "corte": corte})

        def mudar(self, ident, caixa=None, cabecalho=h, **mais):
            return client.patch(f"/{self.area}/{ident}", headers=cabecalho, json={**({"mascara": _png(caixa=caixa)} if caixa else {}), **mais})

        def escudo(self, nome="Dente 45", cabecalho=h, **mais):
            corpo = {"nome": nome, "pessoal": self.pessoal, "pontos": QUADRADO, "corte_inicial": 3, "corte_final": 20, **mais}
            return client.put(f"{self.base}/escudo", headers=cabecalho, json=corpo)

        def escudos(self, pessoal=None):
            r = client.get(f"{self.base}/escudos", params={"pessoal": self.pessoal if pessoal is None else pessoal}, headers=h)
            assert r.status_code == 200, r.text
            return r.json()["itens"]

        def itens(self, area=None):
            return client.get(f"/{area or self.area}/ficha/{ficha.id}", headers=h).json()["itens"]

    yield E()
    db.rollback()
    for modelo in (SegmentacaoPessoal, SegmentacaoCuradoria, SegmentacaoApagada):
        db.query(modelo).filter(modelo.curation_id == ficha.id).delete()
    db.query(EscudoDaEstrutura).filter((EscudoDaEstrutura.ficha_id == ficha.id) | (EscudoDaEstrutura.dono_id == curador.id)).delete()
    db.commit()


# ---------------------------------------------------------------- a conta
def _tubo(**mais):
    return EscudoDaEstrutura(**{"nome": "x", "pontos": QUADRADO, "corte_inicial": 3, "corte_final": 20, "ligada": True, "cortes": 30, "linhas": 20, "colunas": 40, **mais})


def test_o_mesmo_tubo_nos_tres_planos():
    """Um contorno torto, visto pelos tres planos: pintar tudo o que cada um deixa da o mesmo volume."""
    e = _tubo(pontos=[[0.2, 0.3], [0.55, 0.1], [0.9, 0.5], [0.5, 0.45], [0.35, 0.95]])
    esperado = montar_volume([FatiaPintada("axial", z, tubo_no_corte(e, "axial", z, 40, 20)) for z in range(30)], GRADE, interpolar=False)
    sagital = montar_volume([FatiaPintada("sagital", x, tubo_no_corte(e, "sagital", x, 20, 30)) for x in range(40)], GRADE)
    coronal = montar_volume([FatiaPintada("coronal", y, tubo_no_corte(e, "coronal", y, 40, 30)) for y in range(20)], GRADE)
    assert 1000 < esperado.sum() < esperado.size / 2
    assert np.array_equal(esperado, sagital) and np.array_equal(esperado, coronal)
    assert not esperado[:3].any() and esperado[3].any() and esperado[20].any() and not esperado[21:].any()


# RDX-205: a raiz inclinada. No sagital, y = linhas do axial, e a altura comeca no corte de cima
SAGITAL = [[0.1, 0.05], [0.5, 0.05], [0.95, 0.95], [0.55, 0.95]]
CORONAL = [[0.2, 0.0], [0.7, 0.2], [0.6, 0.9], [0.3, 0.8]]


@pytest.mark.parametrize("mais", [{"sagital": SAGITAL}, {"coronal": CORONAL}, {"sagital": SAGITAL, "coronal": CORONAL}])
def test_linhas_em_mais_de_um_plano_dao_o_mesmo_volume_nos_tres(mais):
    e = _tubo(pontos=[[0.05, 0.1], [0.95, 0.05], [0.9, 0.9], [0.1, 0.95]], **mais)
    esperado = montar_volume([FatiaPintada("axial", z, tubo_no_corte(e, "axial", z, 40, 20)) for z in range(30)], GRADE, interpolar=False)
    sagital = montar_volume([FatiaPintada("sagital", x, tubo_no_corte(e, "sagital", x, 20, 30)) for x in range(40)], GRADE)
    coronal = montar_volume([FatiaPintada("coronal", y, tubo_no_corte(e, "coronal", y, 40, 30)) for y in range(20)], GRADE)
    assert np.array_equal(esperado, sagital) and np.array_equal(esperado, coronal)
    so_axial = montar_volume([FatiaPintada("axial", z, tubo_no_corte(_tubo(pontos=e.pontos), "axial", z, 40, 20)) for z in range(30)], GRADE, interpolar=False)
    assert 200 < esperado.sum() < so_axial.sum() and not (esperado & ~so_axial).any()
    # cada linha aparece inteira no plano dela: o limite e a soma das outras, e mais ela
    if "sagital" in mais:
        dentro = dentro_do_contorno(SAGITAL, (np.arange(20) + 0.5) / 20, (np.arange(30) + 0.5) / 30)[::-1]
        assert not (esperado.any(axis=2) & ~dentro).any()


def test_quadrado_conhecido_e_pontas_cruzadas():
    m = tubo_no_corte(_tubo(), "axial", 5, 40, 20)
    certo = np.zeros((20, 40), dtype=bool)
    certo[5:15, 10:20] = True
    assert np.array_equal(m, certo)
    # a volta passou do comeco: a sobra e dentro, e nao um furo
    duas_voltas = QUADRADO + [[0.25, 0.25], [0.4, 0.25], [0.4, 0.5], [0.25, 0.5]]
    assert np.array_equal(tubo_no_corte(_tubo(pontos=duas_voltas), "axial", 5, 40, 20), certo)
    # o sentido em que a pessoa desenhou nao importa
    assert np.array_equal(tubo_no_corte(_tubo(pontos=QUADRADO[::-1]), "axial", 5, 40, 20), certo)


def test_a_tela_faz_a_mesma_conta():
    """Os casos deste arquivo tambem sao conferidos nas telas (vitest/linha-escudo.test.ts)."""
    casos = json.loads((Path(__file__).parent / "dados" / "linha_escudo.json").read_text())["casos"]
    assert len(casos) >= 9
    for c in casos:
        m = tubo_no_corte(_tubo(**c["escudo"]), c["plano"], c["corte"], c["largura"], c["altura"])
        assert (int(m.sum()), hashlib.sha256(m.astype(np.uint8).tobytes()).hexdigest()) == (c["pontos_dentro"], c["sha256"]), c["plano"]


def test_ponto_na_borda_conta_uma_vez_so():
    xs = ys = np.array([0.0, 0.25, 0.5, 0.75, 1.0])
    esquerda = dentro_do_contorno([[0, 0], [0.5, 0], [0.5, 1], [0, 1]], xs, ys)
    direita = dentro_do_contorno([[0.5, 0], [1, 0], [1, 1], [0.5, 1]], xs, ys)
    assert not (esquerda & direita).any()


# ------------------------------------------------------- nenhuma ferramenta passa
def test_sem_linha_ou_desligada_pinta_em_qualquer_lugar(exame):
    assert exame.pintar(5, FORA).status_code == 201
    assert exame.escudo(ligada=False).status_code == 200
    assert exame.pintar(6, FORA).status_code == 201
    assert exame.pintar(25).status_code == 201


def test_criar_fora_da_linha_e_recusado_nos_tres_planos(exame):
    assert exame.escudo().status_code == 200
    r = exame.pintar(5, METADE)
    assert r.status_code == 422 and "linha escudo" in r.json()["detail"]
    assert exame.pintar(2).status_code == 422 and exame.pintar(21).status_code == 422  # cortes de fora
    assert exame.pintar(3).status_code == 201 and exame.pintar(20).status_code == 201  # as pontas valem
    assert exame.pintar(5, FORA, nome="Dente 46").status_code == 201  # a linha e so do 45
    assert exame.pintar(5, METADE, nome=" DENTE 45 ").status_code == 422
    # sagital 20 linhas x 30 cortes, de cima para baixo: cortes 3 a 20 sao as fileiras 9 a 26
    sagital = {"plano": "sagital", "tamanho": (20, 30)}
    assert exame.pintar(15, (5, 9, 15, 27), **sagital).status_code == 201
    assert exame.pintar(15, (5, 8, 15, 27), **sagital).status_code == 422
    assert exame.pintar(15, (5, 9, 15, 28), **sagital).status_code == 422
    assert exame.pintar(15, (4, 9, 15, 27), **sagital).status_code == 422
    assert exame.pintar(20, (5, 9, 15, 27), **sagital).status_code == 422  # coluna fora da linha
    coronal = {"plano": "coronal", "tamanho": (40, 30)}
    assert exame.pintar(10, (10, 9, 20, 27), **coronal).status_code == 201
    assert exame.pintar(10, (10, 9, 21, 27), **coronal).status_code == 422
    assert exame.pintar(15, (10, 9, 20, 27), **coronal).status_code == 422
    assert exame.pintar(7, (0, 0, 0, 0), nome="Dente 45").status_code == 201  # criada e ainda vazia


def test_alterar_so_recusa_o_ponto_novo(exame):
    velho = exame.pintar(5, FORA).json()  # ja estava fora quando a linha foi desenhada
    assert exame.escudo().status_code == 200
    assert _matriz(exame.itens()[0]["mascara"]).sum() == 40  # nao some sozinho
    r = exame.mudar(velho["id"], (25, 2, 31, 10))
    assert r.status_code == 422
    assert _matriz(exame.itens()[0]["mascara"]).sum() == 40
    assert exame.mudar(velho["id"], (25, 2, 28, 10)).status_code == 200  # a borracha funciona
    assert exame.mudar(velho["id"], FORA).status_code == 422  # e o que saiu ja nao volta
    assert exame.mudar(velho["id"], DENTRO).status_code == 200
    assert exame.mudar(velho["id"], cor="#ffffff").status_code == 200


def test_mudar_o_nome_de_um_corte_nao_fura_a_linha_da_outra(exame):
    solto = exame.pintar(5, FORA, nome="Dente 46").json()
    exame.escudo()
    assert exame.mudar(solto["id"], nome="Dente 45").status_code == 422
    assert [i["nome"] for i in exame.itens()] == ["Dente 46"]
    assert exame.mudar(solto["id"], DENTRO, nome="Dente 45").status_code == 200


def test_lote_da_semente_em_3d_entra_inteiro_ou_nao_entra(exame, client):
    if not exame.pessoal:
        pytest.skip("o lote e so da area pessoal")
    exame.escudo()

    def lote(*caixas):
        cortes = [{"plano": "axial", "corte": 5 + i, "mascara": _png(caixa=c)} for i, c in enumerate(caixas)]
        return client.post(f"{exame.url}/lote", headers=exame.cabecalho, json={"nome": "Dente 45", "dente": 45, "cor": "#56b4e9", "cortes": cortes})

    assert lote(DENTRO, DENTRO, METADE).status_code == 422 and exame.itens() == []
    feito = lote(DENTRO, DENTRO)
    assert feito.status_code == 201 and len(exame.itens()) == 2
    assert lote((10, 5, 20, 15), METADE).status_code == 422
    assert [i["pixels"] for i in exame.itens()] == [36, 36]
    # o "desfazer" nao serve de atalho para pintar fora
    itens = feito.json()["itens"]
    desfazer = lambda lista: client.post(f"{exame.url}/lote/desfazer", headers=exame.cabecalho, json={"itens": lista})  # noqa: E731
    assert desfazer([{**itens[0], "anterior": _png(caixa=FORA)}, itens[1]]).status_code == 422
    assert len(exame.itens()) == 2
    assert desfazer(itens).status_code == 200 and exame.itens() == []


# --------------------------------------------------------------- a propria linha
def test_desenhar_de_novo_troca_a_linha(exame, db):
    r = exame.escudo(" Dente 45 ")
    assert r.status_code == 200, r.text
    assert (r.json()["nome"], r.json()["pontos"], r.json()["cortes"], r.json()["ligada"]) == ("Dente 45", QUADRADO, 30, True)
    novo = [[0.123456789, 0.1], [0.9, 0.1], [0.5, 0.9]]
    assert exame.escudo("dente 45", pontos=novo, corte_final=9).status_code == 200
    (e,) = exame.escudos()
    assert (e["pontos"], e["corte_final"]) == (novo, 9)
    acao = f"segmentacao_{'pessoal_' if exame.pessoal else ''}escudo_gravada"
    assert db.query(AuditLog).filter(AuditLog.usuario_id == exame.usuario.id, AuditLog.acao == acao).count() == 2


@pytest.mark.parametrize("errado", [
    {"pontos": QUADRADO[:2]}, {"pontos": [[0, 0], [1.1, 0], [1, 1]]}, {"pontos": [[0.1, 0.1]] * 5}, {"pontos": [[0.1, 0.1]] * 401},
    {"corte_inicial": 9, "corte_final": 8}, {"corte_final": 30}, {"corte_inicial": -1}, {"nome": "  "},
])
def test_linha_invalida_nao_entra(exame, errado):
    assert exame.escudo(**{"nome": "Dente 45", **errado}).status_code == 422
    assert exame.escudos() == []


def test_sem_corte_final_vale_ate_o_ultimo(exame):
    assert exame.escudo(corte_inicial=0, corte_final=None).json()["corte_final"] == 29
    assert exame.escudo(corte_inicial=30, corte_final=None).status_code == 422


def test_linha_no_sagital_e_no_coronal_pela_api(exame):
    r = exame.escudo(sagital=SAGITAL)
    assert r.status_code == 200 and r.json()["sagital"] == SAGITAL and r.json()["coronal"] is None
    # quem tem a pagina antiga aberta nao manda os campos: nao apaga o que nao conhece
    assert exame.escudo(corte_final=22).json()["sagital"] == SAGITAL
    assert exame.escudo(coronal=CORONAL).json()["sagital"] == SAGITAL
    assert exame.escudo(sagital=None).json()["sagital"] is None
    [e] = exame.escudos()
    assert e["sagital"] is None and e["coronal"] == CORONAL


def test_pintar_fora_da_linha_do_sagital_e_recusado(exame):
    inteira = [[0, 0], [1, 0], [1, 1], [0, 1]]
    # so as linhas 5 a 9 do axial, em toda a altura
    assert exame.escudo(pontos=inteira, corte_inicial=0, corte_final=None, sagital=[[0.25, 0], [0.5, 0], [0.5, 1], [0.25, 1]]).status_code == 200
    assert exame.pintar(5, (12, 6, 18, 9)).status_code == 201
    assert exame.pintar(6, (12, 6, 18, 12)).status_code == 422
    assert exame.pintar(7, (6, 6, 9, 20), plano="sagital", tamanho=(20, 30)).status_code == 201
    assert exame.pintar(12, (2, 2, 30, 20), plano="coronal", tamanho=(40, 30)).status_code == 422


def test_linhas_que_nao_se_encontram_sao_recusadas(exame):
    longe = [[0.8, 0.1], [0.95, 0.1], [0.95, 0.9], [0.8, 0.9]]  # linhas 16 a 18; o axial vai de 5 a 14
    r = exame.escudo(sagital=longe)
    assert r.status_code == 422 and "não se encontram" in r.json()["detail"]
    assert exame.escudos() == []
    assert exame.escudo(sagital=[[0.1, 0.5], [0.5, 0.5], [0.9, 0.5]]).status_code == 422
    assert exame.escudo(sagital=[[0.1, 0.5], [0.9, 0.5]]).status_code == 422


def test_limite_de_linhas_por_exame(exame, monkeypatch):
    monkeypatch.setattr(segmentacoes_escudo_router, "MAX_ESCUDOS", 2)
    assert [exame.escudo(f"Dente {d}").status_code for d in (11, 12, 13)] == [200, 200, 422]
    assert exame.escudo("Dente 12", ligada=False).status_code == 200


def test_apagar_a_linha_nao_mexe_na_pintura(exame, client):
    exame.pintar(5)
    exame.escudo()
    params = {"nome": "dente 45", "pessoal": exame.pessoal}
    assert client.delete(f"{exame.base}/escudo", params=params, headers=exame.cabecalho).status_code == 200
    assert exame.escudos() == [] and len(exame.itens()) == 1
    assert client.delete(f"{exame.base}/escudo", params=params, headers=exame.cabecalho).status_code == 404
    assert exame.pintar(6, FORA).status_code == 201


def test_apagar_o_que_esta_fora_guarda_a_versao_de_antes(exame, client):
    corpo = {"nome": "Dente 45", "pessoal": exame.pessoal}
    fora = lambda: client.get(f"{exame.base}/escudo/fora", params=corpo, headers=exame.cabecalho)  # noqa: E731
    limpar = lambda: client.post(f"{exame.base}/escudo/apagar-fora", json=corpo, headers=exame.cabecalho)  # noqa: E731
    assert fora().status_code == 404 and limpar().status_code == 404
    a = exame.pintar(5, METADE).json()
    exame.mudar(a["id"], (12, 6, 31, 12))  # ja ha uma versao guardada ha segundos
    exame.pintar(25)
    exame.pintar(6)
    exame.pintar(5, FORA, nome="Dente 46")
    exame.escudo()
    assert fora().json() == {"cortes": 2, "pixels": 11 * 6 + 36}
    assert limpar().json() == {"cortes": 2, "pixels": 11 * 6 + 36}
    pixels = {(i["nome"], i["corte"]): i["pixels"] for i in exame.itens()}
    assert pixels == {("Dente 45", 5): 8 * 6, ("Dente 45", 25): 0, ("Dente 45", 6): 36, ("Dente 46", 5): 40}
    versoes = client.get(f"/{exame.area}/{a['id']}/versoes", headers=exame.cabecalho).json()["itens"]
    assert _matriz(versoes[0]["mascara"]).sum() == 19 * 6  # como estava antes de apagar
    assert fora().json() == limpar().json() == {"cortes": 0, "pixels": 0}


def test_apagar_pouco_logo_depois_de_outra_versao_tambem_guarda(exame, client):
    a = exame.pintar(5, (10, 5, 21, 15)).json()
    exame.mudar(a["id"], (10, 5, 22, 15))
    exame.escudo()
    assert client.post(f"{exame.base}/escudo/apagar-fora", json={"nome": "Dente 45", "pessoal": exame.pessoal}, headers=exame.cabecalho).json() == {"cortes": 1, "pixels": 20}
    versoes = client.get(f"/{exame.area}/{a['id']}/versoes", headers=exame.cabecalho).json()["itens"]
    assert [v["pixels"] for v in versoes] == [120, 110]


def test_apagar_fora_prende_a_pintura(exame, client):
    exame.pintar(5, METADE)
    exame.escudo()
    tabela = "segmentacoes_pessoais" if exame.pessoal else "segmentacoes_curadoria"
    pedir = lambda: client.post(f"{exame.base}/escudo/apagar-fora", json={"nome": "Dente 45", "pessoal": exame.pessoal}, headers=exame.cabecalho)  # noqa: E731
    assert _presas(pedir) == [(tabela, True)]


def test_gravar_a_linha_varias_vezes_ao_mesmo_tempo_deixa_uma_so(exame):
    largada, respostas = threading.Barrier(6), []

    def gravar():
        largada.wait(20)
        respostas.append(exame.escudo().status_code)

    pedidos = [threading.Thread(target=gravar) for _ in range(6)]
    for p in pedidos:
        p.start()
    for p in pedidos:
        p.join()
    assert respostas == [200] * 6 and len(exame.escudos()) == 1


def test_linha_de_muitos_pontos_nao_pesa():
    """400 pontos em vaivem, de cima a baixo: antes, 1,7 s por corte de 1024 x 1024."""
    e = _tubo(pontos=[[i / 399, i % 2] for i in range(400)], corte_final=29)
    inicio = time.perf_counter()
    for corte in range(3, 30):
        assert tubo_no_corte(e, "axial", corte, 1024, 1024).any()
    assert time.perf_counter() - inicio < 5


def test_o_contorno_e_calculado_uma_vez_por_pedido(exame, client, monkeypatch):
    contas = []
    monkeypatch.setattr(segmentacoes_escudo, "dentro_do_contorno", lambda *a: contas.append(1) or dentro_do_contorno(*a))
    exame.escudo()
    for corte in range(4, 9):
        exame.pintar(corte)
    corpo = {"nome": "Dente 45", "pessoal": exame.pessoal}
    contas.clear()
    assert client.get(f"{exame.base}/escudo/fora", params=corpo, headers=exame.cabecalho).status_code == 200
    assert len(contas) == 1
    if exame.pessoal:
        contas.clear()
        cortes = [{"plano": "axial", "corte": c, "mascara": _png(caixa=DENTRO)} for c in range(3, 12)]
        assert client.post(f"{exame.url}/lote", headers=exame.cabecalho, json={"nome": "Dente 45", "dente": 45, "cor": "#56b4e9", "cortes": cortes}).status_code == 201
        assert len(contas) == 1


def test_mudou_a_linha_refaz_o_contorno():
    e = _tubo()
    antes = tubo_no_corte(e, "axial", 5, 40, 20)
    e.pontos = [[0, 0], [1, 0], [1, 1], [0, 1]]
    assert tubo_no_corte(e, "axial", 5, 40, 20).sum() == 800 > antes.sum()


def test_mascaras_de_tamanhos_diferentes_na_mesma_linha():
    e = _tubo()
    assert [int(tubo_no_corte(e, "axial", 5, l, a).sum()) for l, a in ((40, 20), (80, 40), (40, 20))] == [100, 400, 100]


def test_quem_voltou_ao_plano_gratis_ainda_apaga_a_propria_linha(exame, client, db, criar_usuario):
    if not exame.pessoal:
        pytest.skip("so na area pessoal")
    db.query(Curation).filter(Curation.id == exame.ficha_id).update({"status": StatusCuradoria.APROVADA.value})
    aluno, h = _user(client, criar_usuario, UserRole.estudante)
    db.add(EscudoDaEstrutura(dono_id=aluno.id, orthanc_reference_id=db.get(Curation, exame.ficha_id).orthanc_reference_id, **{k: getattr(_tubo(), k) for k in ("pontos", "corte_inicial", "corte_final", "ligada", "cortes", "linhas", "colunas")}, nome="Dente 45"))
    aluno.plano = "free"
    db.commit()
    corpo = {"nome": "Dente 45", "pessoal": True}
    assert client.post(f"{exame.base}/escudo/apagar-fora", json=corpo, headers=h).status_code == 403
    assert client.delete(f"{exame.base}/escudo", params=corpo, headers=h).status_code == 200


def test_sem_imagem_no_sistema_nao_vale_a_linha_de_outro_exame(db):
    assert "false" in str(_da_area(Area(None, 1))).lower()


# --------------------------------------------------- acompanha a estrutura inteira
def test_a_linha_muda_de_nome_junto(exame, client):
    trocar = lambda de, para: client.put(f"{exame.url}/estrutura-nome", headers=exame.cabecalho, json={"nome": de, "novo_nome": para})  # noqa: E731
    exame.pintar(5)
    exame.escudo()
    exame.escudo("Raiz")  # desenhada antes do 1o traco
    assert trocar("Dente 45", "raiz").status_code == 409
    assert trocar("Dente 45", "Canal").status_code == 200
    assert sorted(e["nome"] for e in exame.escudos()) == ["Canal", "Raiz"]
    assert exame.pintar(6, FORA, nome="Canal").status_code == 422
    assert exame.pintar(6, FORA).status_code == 201


def test_apagar_a_estrutura_guarda_a_linha_e_recuperar_devolve(exame, client, db):
    apagar = lambda: client.delete(f"{exame.url}/estrutura", params={"nome": "Dente 45"}, headers=exame.cabecalho)  # noqa: E731
    recuperar = lambda lote: client.post(f"{exame.url}/apagadas/{lote}/recuperar", headers=exame.cabecalho)  # noqa: E731
    guardadas = lambda: client.get(f"{exame.url}/apagadas", headers=exame.cabecalho).json()["itens"]  # noqa: E731
    exame.pintar(5)
    exame.pintar(6, FORA)
    exame.escudo()
    apagar()
    assert exame.escudos() == []
    assert recuperar(guardadas()[0]["lote"]).status_code == 200  # volta tambem o que ja estava fora
    assert [e["corte_final"] for e in exame.escudos()] == [20] and len(exame.itens()) == 2
    # com outra linha desenhada enquanto isso, vale a nova
    apagar()
    exame.escudo(corte_final=9)
    assert recuperar(guardadas()[0]["lote"]).status_code == 200
    assert [e["corte_final"] for e in exame.escudos()] == [9]
    assert db.query(EscudoDaEstrutura).filter(EscudoDaEstrutura.apagada_lote.isnot(None), EscudoDaEstrutura.dono_id == exame.usuario.id).count() == 0


def test_a_linha_guardada_sai_com_a_estrutura_vencida(exame, client, db, monkeypatch):
    from app.modules import segmentacoes_apagadas
    monkeypatch.setattr(segmentacoes_apagadas, "MAX_GUARDADAS", 1)
    minhas = lambda: db.query(EscudoDaEstrutura).filter((EscudoDaEstrutura.ficha_id == exame.ficha_id) | (EscudoDaEstrutura.dono_id == exame.usuario.id)).count()  # noqa: E731
    for nome in ("Dente 11", "Dente 12"):
        exame.pintar(5, nome=nome)
        exame.escudo(nome)
        client.delete(f"{exame.url}/estrutura", params={"nome": nome}, headers=exame.cabecalho)
    assert minhas() == 1  # a do 11 saiu com ele
    exame.pintar(5, (0, 0, 0, 0))
    exame.escudo()
    client.delete(f"{exame.url}/estrutura", params={"nome": "Dente 45"}, headers=exame.cabecalho)
    db.expire_all()
    assert minhas() == 1  # a estrutura vazia nao fica guardada, nem a linha dela


def test_publicar_leva_a_linha_e_respeita_a_da_ficha(exame, client):
    if not exame.pessoal:
        pytest.skip("publica-se a partir da area pessoal")
    publicar = lambda: client.post(f"{exame.url}/publicar", json={"nome": "Dente 45"}, headers=exame.cabecalho)  # noqa: E731
    exame.pintar(5)
    exame.pintar(6, FORA)
    exame.escudo()
    assert publicar().status_code == 201
    assert [e["pontos"] for e in exame.escudos(pessoal=False)] == [QUADRADO]
    assert publicar().status_code == 422  # agora a da ficha vale, e ha pintura fora dela
    assert len(exame.itens("segmentacoes")) == 2
    client.delete(f"{exame.base}/escudo", params={"nome": "Dente 45"}, headers=exame.cabecalho)
    assert publicar().status_code == 201 and exame.escudos(pessoal=False) == []  # a ficha ja tinha a estrutura, sem linha


def test_publicar_leva_a_linha_dos_tres_planos(exame, client):
    """RDX-211"""
    if not exame.pessoal:
        pytest.skip("publica-se a partir da area pessoal")
    outros = {"sagital": [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]], "coronal": [[0.2, 0.1], [0.8, 0.1], [0.8, 0.9], [0.2, 0.9]]}
    exame.pintar(15)
    assert exame.escudo(**outros).status_code == 200
    assert client.post(f"{exame.url}/publicar", json={"nome": "Dente 45"}, headers=exame.cabecalho).status_code == 201
    [e] = exame.escudos(pessoal=False)
    assert {p: e[p] for p in ("pontos", "sagital", "coronal")} == {"pontos": QUADRADO, **outros}


def test_cada_janela_muda_so_o_que_mandou(exame, client):
    """RDX-211: antes, a segunda janela tirava a linha que a primeira tinha desenhado noutro plano."""
    def mandar(**mudou):
        return client.put(f"{exame.base}/escudo", headers=exame.cabecalho, json={"nome": "Dente 45", "pessoal": exame.pessoal, **mudou})
    lado = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]]
    assert mandar(corte_inicial=5).status_code == 404  # sem linha, mudar os cortes nao cria uma
    assert exame.escudos() == []
    nova = mandar(sagital=lado).json()  # comeca pelo sagital: sem limite no axial, do primeiro ao ultimo corte
    assert (nova["pontos"], nova["corte_inicial"], nova["corte_final"], nova["ligada"]) == ([[0, 0], [1, 0], [1, 1], [0, 1]], 0, 29, True)
    mandar(pontos=QUADRADO, corte_final=20)
    mandar(ligada=False)
    e = mandar(coronal=lado, corte_inicial=3).json()
    assert {k: e[k] for k in ("pontos", "sagital", "coronal", "corte_inicial", "corte_final", "ligada")} == {
        "pontos": QUADRADO, "sagital": lado, "coronal": lado, "corte_inicial": 3, "corte_final": 20, "ligada": False}
    e = mandar(sagital=None, corte_final=None).json()  # nulo tira, e o corte final nulo e o ultimo
    assert (e["sagital"], e["coronal"], e["corte_final"]) == (None, lado, 29)
    assert mandar(corte_final=2).status_code == 422  # antes do inicial que ja valia
    assert mandar(corte_inicial=30).status_code == 422
    assert exame.escudos()[0]["corte_inicial"] == 3
    # tirar a do ultimo plano nao deixa uma linha sem limite; "Apagar a linha" e outro pedido
    inteiro = [[0, 0], [1, 0], [1, 1], [0, 1]]
    assert mandar(coronal=None).status_code == 200
    assert mandar(pontos=inteiro).status_code == 409
    assert exame.escudos()[0]["pontos"] == QUADRADO


# ------------------------------------------------------------------- quem pode
def test_quem_pode(exame, client, criar_usuario):
    exame.pintar(5)
    exame.escudo()
    _, aluno = _user(client, criar_usuario, UserRole.estudante)
    _, outro = _user(client, criar_usuario, UserRole.curador)
    base, corpo = exame.base, {"nome": "Dente 45", "pessoal": exame.pessoal}

    def tudo(h):
        return [
            client.get(f"{base}/escudos", params=corpo, headers=h).status_code,
            client.get(f"{base}/escudo/fora", params=corpo, headers=h).status_code,
            client.delete(f"{base}/escudo", params=corpo, headers=h).status_code,
            client.post(f"{base}/escudo/apagar-fora", json=corpo, headers=h).status_code,
        ]

    assert tudo({}) == [401] * 4 and client.put(f"{base}/escudo", json=corpo).status_code == 401
    assert tudo(aluno) == [404] * 4 and exame.escudo(cabecalho=aluno).status_code == 404  # a ficha nao foi aprovada
    if exame.pessoal:  # a linha pessoal de outra pessoa nem aparece
        assert client.get(f"{base}/escudos", params=corpo, headers=outro).json() == {"itens": []}
        assert tudo(outro)[1:] == [404] * 3
    assert len(exame.escudos()) == 1


def test_aluno_ve_a_da_ficha_aprovada_e_nao_mexe(client, db, criar_usuario, criar_ficha, monkeypatch):
    monkeypatch.setattr(segmentacoes_escudo_router, "_grade_da_tomografia", lambda *_: (None, GRADE, None))
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    _, curador = _user(client, criar_usuario, UserRole.curador)
    aluno_gratis, aluno = _user(client, criar_usuario, UserRole.estudante)
    aluno_gratis.plano = "free"
    db.commit()
    url = f"/segmentacoes/ficha/{ficha.id}"
    corpo = {"nome": "Dente 45", "pontos": QUADRADO, "corte_inicial": 3, "corte_final": 20}
    assert client.put(f"{url}/escudo", json=corpo, headers=curador).status_code == 200
    assert len(client.get(f"{url}/escudos", headers=aluno).json()["itens"]) == 1
    assert client.put(f"{url}/escudo", json=corpo, headers=aluno).status_code == 403
    assert client.delete(f"{url}/escudo", params={"nome": "Dente 45"}, headers=aluno).status_code == 403
    assert client.post(f"{url}/escudo/apagar-fora", json={"nome": "Dente 45"}, headers=aluno).status_code == 403
    # na area pessoal, o plano gratis nao pinta, e tambem nao desenha a linha
    assert client.put(f"{url}/escudo", json={**corpo, "pessoal": True}, headers=aluno).status_code == 403


def test_a_linha_pessoal_vale_por_outra_ficha_da_mesma_serie(client, db, criar_usuario, criar_ficha, monkeypatch):
    monkeypatch.setattr(segmentacoes_escudo_router, "_grade_da_tomografia", lambda *_: (None, GRADE, None))
    uma, outra = (criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia") for _ in range(2))
    outra.orthanc_reference.series_instance_uid = uma.orthanc_reference.series_instance_uid
    db.commit()
    pessoa, h = _user(client, criar_usuario, UserRole.curador)
    corpo = {"nome": "Dente 45", "pessoal": True, "pontos": QUADRADO, "corte_inicial": 3, "corte_final": 20}
    assert client.put(f"/segmentacoes/ficha/{uma.id}/escudo", json=corpo, headers=h).status_code == 200
    r = client.post(f"/segmentacoes-pessoais/ficha/{outra.id}", headers=h, json={"nome": "Dente 45", "cor": "#56b4e9", "mascara": _png(caixa=FORA), "plano": "axial", "corte": 5})
    assert r.status_code == 422
    db.query(EscudoDaEstrutura).filter(EscudoDaEstrutura.dono_id == pessoa.id).delete()
    db.commit()


def test_mascara_de_pontos_ida_e_volta():
    m = np.zeros((20, 40), dtype=bool)
    m[3:7, 11:29] = True
    assert np.array_equal(_matriz(mascara_de_pontos(m)), m)


def test_a_linha_guarda_o_numero_do_dente(exame, client):
    """RDX-232: com nome livre e ainda sem tinta, o numero so existe na linha; ao recarregar, ele sumia."""
    assert exame.escudo("Raiz do teste", dente=46).json()["dente"] == 46
    assert exame.escudo("Raiz do teste", corte_final=18).json()["dente"] == 46  # nao veio: fica como estava
    assert exame.escudo("Raiz do teste", dente=None).json()["dente"] == 46
    assert exame.escudo("Raiz do teste", dente=99).status_code == 422
    assert exame.escudo("Outra").json()["dente"] is None
    trocar = {"nome": "Raiz do teste", "novo_nome": "Raiz final"}
    exame.pintar(5, nome="Raiz do teste")
    assert client.put(f"{exame.url}/estrutura-nome", headers=exame.cabecalho, json=trocar).status_code == 200
    assert {e["nome"]: e["dente"] for e in exame.escudos()} == {"Raiz final": 46, "Outra": None}
    if exame.pessoal:
        assert client.post(f"{exame.url}/publicar", json={"nome": "Raiz final"}, headers=exame.cabecalho).status_code == 201
        assert [e["dente"] for e in exame.escudos(pessoal=False)] == [46]
