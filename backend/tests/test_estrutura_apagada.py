"""RDX-156: apagar a estrutura em todos os cortes de uma vez, e recuperar."""

from datetime import timedelta

import pytest

from app.modules import segmentacoes_apagadas as modulo
from app.modules import segmentacoes_pessoais_router, segmentacoes_router
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.retencao import limpar_registros_vencidos
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.segmentacoes_apagadas import SegmentacaoApagada
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.test_segmentacoes import _matriz, _png
from tests.test_segmentacoes_pessoais import _user


@pytest.fixture(params=["segmentacoes-pessoais", "segmentacoes"])
def exame(request, client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    dono, h = _user(client, criar_usuario, UserRole.curador)

    class E:
        url, cabecalho, usuario, ficha_id, area = f"/{request.param}/ficha/{ficha.id}", h, dono, ficha.id, request.param

        def pintar(self, corte, nome="Dente 45", plano="axial", caixa=(5, 2, 15, 10), **mais):
            r = client.post(self.url, headers=h, json={"nome": nome, "dente": 45, "cor": "#56b4e9", "mascara": _png(caixa=caixa), "plano": plano, "corte": corte, **mais})
            assert r.status_code == 201, r.text
            return r.json()

        def itens(self):
            return client.get(self.url, headers=h).json()["itens"]

        def apagar(self, nome="Dente 45"):
            return client.delete(f"{self.url}/estrutura", params={"nome": nome}, headers=h)

        def apagadas(self):
            return client.get(f"{self.url}/apagadas", headers=h).json()["itens"]

        def recuperar(self, lote):
            return client.post(f"{self.url}/apagadas/{lote}/recuperar", headers=h)

    yield E()
    for modelo in (SegmentacaoPessoal, SegmentacaoCuradoria, SegmentacaoApagada):
        db.query(modelo).filter(modelo.curation_id == ficha.id).delete()
    db.commit()


def _sem_numero(itens):
    return sorted(({k: v for k, v in i.items() if k not in ("id", "atualizado_em")} for i in itens), key=lambda i: (i["plano"], i["corte"]))


def test_apaga_todos_os_cortes_e_recupera_igual(exame, db):
    for corte in range(5):
        exame.pintar(corte, caixa=(0, 0, corte + 1, 4), limiar_min=300, limiar_max=1800)
    exame.pintar(9, nome="dente 45 ", plano="coronal")
    exame.pintar(20, caixa=(0, 0, 0, 0))  # criada e nunca pintada: sai, e nao conta
    outra = exame.pintar(3, nome="Dente 46")
    antes = [i for i in exame.itens() if i["id"] != outra["id"] and i["pixels"]]

    r = exame.apagar("DENTE 45")
    assert r.status_code == 200 and r.json()["cortes"] == 6
    assert [i["id"] for i in exame.itens()] == [outra["id"]]
    (g,) = exame.apagadas()
    assert g["cortes"] == 6 and g["nome"].strip().lower() == "dente 45" and g["guardada_ate"] > g["apagada_em"]
    acao = "segmentacao_pessoal" if exame.area == "segmentacoes-pessoais" else "segmentacao"
    # um registro so na auditoria, e nao um por corte
    assert db.query(AuditLog).filter(AuditLog.usuario_id == exame.usuario.id, AuditLog.acao == f"{acao}_estrutura_apagada").count() == 1

    r = exame.recuperar(g["lote"])
    assert r.status_code == 200 and r.json()["cortes"] == 6
    assert _sem_numero([i for i in exame.itens() if i["id"] != outra["id"]]) == _sem_numero(antes)
    assert exame.apagadas() == [] and exame.recuperar(g["lote"]).status_code == 404
    assert exame.apagar("Dente 99").status_code == 404


def test_recuperar_soma_ao_que_foi_refeito(exame):
    exame.pintar(3, caixa=(0, 0, 4, 4))
    exame.apagar()
    nova = exame.pintar(3, caixa=(10, 10, 12, 12))
    assert exame.recuperar(exame.apagadas()[0]["lote"]).status_code == 200
    (i,) = exame.itens()
    assert i["id"] == nova["id"] and _matriz(i["mascara"]).sum() == 16 + 4


def test_acima_do_limite_nao_recupera_nada(exame, monkeypatch):
    for corte in range(3):
        exame.pintar(corte)
    exame.apagar()
    exame.pintar(0, nome="Dente 46")
    monkeypatch.setattr(segmentacoes_router, "MAX_CORTES_PINTADOS_POR_FICHA", 3)
    monkeypatch.setattr(segmentacoes_pessoais_router, "MAX_CORTES_PESSOAIS_POR_FICHA", 3)
    (g,) = exame.apagadas()
    assert exame.recuperar(g["lote"]).status_code == 422
    assert len(exame.itens()) == 1 and exame.apagadas() == [g]


def test_guarda_as_ultimas_e_so_por_30_dias(exame, db, monkeypatch):
    monkeypatch.setattr(modulo, "MAX_GUARDADAS", 2)
    for nome in ("Dente 11", "Dente 12", "Dente 13"):
        exame.pintar(1, nome=nome)
        exame.apagar(nome)
    assert [g["nome"] for g in exame.apagadas()] == ["Dente 13", "Dente 12"]
    db.query(SegmentacaoApagada).filter(SegmentacaoApagada.curation_id == exame.ficha_id).update(
        {"apagada_em": SegmentacaoApagada.apagada_em - timedelta(days=30, minutes=1)})
    db.commit()
    assert exame.apagadas() == []
    exame.pintar(1)
    exame.apagar()  # a proxima leva embora as vencidas
    db.expire_all()
    assert [s.nome for s in db.query(SegmentacaoApagada).filter(SegmentacaoApagada.curation_id == exame.ficha_id)] == ["Dente 45"]


def test_apagar_muitas_nao_tira_nenhuma_antes_dos_30_dias(exame):
    """RDX-235: eram so as 10 ultimas, e a decima primeira tirava a mais antiga sem dizer nada."""
    nomes = [f"Dente {n}" for n in range(11, 25)]
    for nome in nomes:
        exame.pintar(1, nome=nome)
        exame.apagar(nome)
    guardadas = exame.apagadas()
    assert sorted(g["nome"] for g in guardadas) == sorted(nomes)
    assert exame.recuperar(guardadas[-1]["lote"]).status_code == 200  # a mais antiga


def test_a_limpeza_diaria_leva_as_vencidas(exame, db):
    exame.pintar(1)
    exame.apagar()
    db.query(SegmentacaoApagada).filter(SegmentacaoApagada.curation_id == exame.ficha_id).update(
        {"apagada_em": SegmentacaoApagada.apagada_em - timedelta(days=31)})
    db.commit()
    assert limpar_registros_vencidos()["estruturas_apagadas"] >= 1
    db.expire_all()
    assert db.query(SegmentacaoApagada).filter(SegmentacaoApagada.curation_id == exame.ficha_id).count() == 0


def test_cada_um_so_mexe_no_que_pode(exame, client, criar_usuario):
    exame.pintar(1)
    exame.apagar()
    lote = exame.apagadas()[0]["lote"]
    exame.pintar(2)
    _, outro = _user(client, criar_usuario, UserRole.curador if exame.area == "segmentacoes-pessoais" else UserRole.estudante)
    respostas = [
        client.delete(f"{exame.url}/estrutura", params={"nome": "Dente 45"}, headers=outro),
        client.post(f"{exame.url}/apagadas/{lote}/recuperar", headers=outro),
        client.get(f"{exame.url}/apagadas", headers=outro),
    ]
    if exame.area == "segmentacoes":
        assert [r.status_code for r in respostas] == [403, 403, 403]
    else:  # a pintura pessoal de outra pessoa nem aparece
        assert [r.status_code for r in respostas[:2]] == [404, 404] and respostas[2].json() == {"itens": []}
    assert len(exame.itens()) == 1 and len(exame.apagadas()) == 1
    for r in (client.delete(f"{exame.url}/estrutura", params={"nome": "Dente 45"}), client.get(f"{exame.url}/apagadas")):
        assert r.status_code == 401
