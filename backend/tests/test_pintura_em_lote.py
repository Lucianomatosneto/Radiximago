"""
A MESMA ESTRUTURA EM VARIOS CORTES, DE UMA VEZ (RDX-042, 24/12/2026).
A semente em 3D pinta uma centena de cortes: ou entra tudo, ou nada.
"""

import threading

import pytest

from app.modules import segmentacoes_pessoais_router as rota
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.test_gating_plano import _user as _user_do_plano
from tests.test_segmentacoes import _matriz, _png
from tests.test_segmentacoes_pessoais import _user


@pytest.fixture
def exame(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    dono, h = _user(client, criar_usuario, UserRole.curador)
    yield ficha, dono, h
    db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.curation_id == ficha.id).delete()
    db.commit()


def _lote(cortes, nome="Dente 36", **caixa):
    return {"nome": nome, "dente": 36, "cor": "#56b4e9", "cortes": [{"plano": "axial", "corte": c, "mascara": _png(**caixa)} for c in cortes]}


def _itens(client, ficha, h):
    return client.get(f"/segmentacoes-pessoais/ficha/{ficha.id}", headers=h).json()["itens"]


def test_soma_ao_que_ja_havia_e_repetir_nao_muda_nada(client, db, exame):
    ficha, dono, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}"
    # um corte ja pintado a mao, com o nome escrito de outro jeito
    antiga = client.post(url, headers=h, json={
        "nome": "dente 36 ", "dente": 36, "cor": "#e69f00", "mascara": _png(caixa=(0, 0, 4, 4)), "plano": "axial", "corte": 7,
    }).json()
    r = client.post(f"{url}/lote", json=_lote([6, 7, 8]), headers=h)
    assert r.status_code == 201, r.text
    mudaram = r.json()["itens"]
    assert len(mudaram) == 3
    assert {i["id"]: _matriz(i["anterior"]).sum() for i in mudaram if i["anterior"]} == {antiga["id"]: 16}
    itens = {i["corte"]: i for i in _itens(client, ficha, h)}
    assert sorted(itens) == [6, 7, 8]
    assert _matriz(itens[7]["mascara"]).sum() == 16 + 80 and itens[7]["id"] == antiga["id"] and itens[7]["cor"] == "#e69f00"
    assert _matriz(itens[6]["mascara"]).sum() == 80
    # um registro so na auditoria, e nao um por corte
    assert db.query(AuditLog).filter(AuditLog.usuario_id == dono.id, AuditLog.acao == "segmentacao_pessoal_em_lote").count() == 1
    # o que havia antes tambem fica nas versoes anteriores
    assert len(client.get(f"/segmentacoes-pessoais/{antiga['id']}/versoes", headers=h).json()["itens"]) == 1
    # a resposta se perdeu e a tela repetiu o pedido
    assert client.post(f"{url}/lote", json=_lote([6, 7, 8]), headers=h).json() == {"itens": []}
    assert _itens(client, ficha, h) == list(itens.values())


def test_desfazer_volta_ao_que_era(client, exame):
    ficha, _, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}"
    client.post(f"{url}/lote", json=_lote([7], caixa=(0, 0, 4, 4)), headers=h)
    itens = client.post(f"{url}/lote", json=_lote([6, 7, 8]), headers=h).json()["itens"]
    r = client.post(f"{url}/lote/desfazer", json={"itens": itens}, headers=h)
    assert r.json() == {"desfeitos": 3}
    assert [(i["corte"], _matriz(i["mascara"]).sum()) for i in _itens(client, ficha, h)] == [(7, 16)]


def test_desfazer_nao_apaga_o_que_foi_pintado_depois(client, exame):
    ficha, _, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}"
    itens = client.post(f"{url}/lote", json=_lote([6, 7]), headers=h).json()["itens"]
    client.patch(f"/segmentacoes-pessoais/{itens[0]['id']}", json={"mascara": _png(caixa=(0, 0, 20, 10))}, headers=h)
    assert client.post(f"{url}/lote/desfazer", json={"itens": itens}, headers=h).status_code == 409
    assert [_matriz(i["mascara"]).sum() for i in _itens(client, ficha, h)] == [200, 80]


def test_uma_falha_no_meio_nao_deixa_a_estrutura_pela_metade(client, exame):
    ficha, _, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}/lote"
    pedido = _lote([6, 7])
    pedido["cortes"][1]["mascara"] = "data:image/png;base64,AAAA"
    assert client.post(url, json=pedido, headers=h).status_code == 422
    assert _itens(client, ficha, h) == []


def test_limite_de_cortes_do_exame(client, exame, monkeypatch):
    ficha, _, h = exame
    monkeypatch.setattr(rota, "MAX_CORTES_PESSOAIS_POR_FICHA", 3)
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}/lote"
    assert client.post(url, json=_lote([1, 2]), headers=h).status_code == 201
    r = client.post(url, json=_lote([2, 3, 4]), headers=h)
    assert r.status_code == 422 and "2 cortes novos" in r.json()["detail"] and "lugar para 1" in r.json()["detail"]
    assert client.post(url, json=_lote([1, 2, 3], caixa=(0, 0, 4, 4)), headers=h).status_code == 201


def test_pedidos_invalidos(client, exame):
    ficha, _, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}/lote"
    assert client.post(url, json=_lote([]), headers=h).status_code == 422
    assert client.post(url, json=_lote([5, 5]), headers=h).status_code == 422
    assert client.post(url, json={**_lote([5]), "dente": 19}, headers=h).status_code == 422
    assert client.post(url, json={**_lote([5]), "cor": "azul567"}, headers=h).status_code == 422
    # outro tamanho de mascara no mesmo corte
    assert client.post(url, json=_lote([5]), headers=h).status_code == 201
    assert client.post(url, json=_lote([5], largura=80), headers=h).status_code == 422


def test_so_o_dono_e_quem_pode_ver_o_exame(client, criar_usuario, criar_ficha, exame):
    ficha, _, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}/lote"
    itens = client.post(url, json=_lote([6]), headers=h).json()["itens"]
    _, outro = _user(client, criar_usuario, UserRole.estudante)
    # o mesmo corte, com o mesmo nome, de outra pessoa: nao encosta na do dono
    assert client.post(url, json=_lote([6], caixa=(0, 0, 2, 2)), headers=outro).json()["itens"][0]["id"] != itens[0]["id"]
    assert client.post(f"{url}/desfazer", json={"itens": itens}, headers=outro).status_code == 409
    assert _matriz(_itens(client, ficha, h)[0]["mascara"]).sum() == 80
    fechada = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    assert client.post(f"/segmentacoes-pessoais/ficha/{fechada.id}/lote", json=_lote([6]), headers=outro).status_code == 404
    assert client.post(f"/segmentacoes-pessoais/ficha/{fechada.id}/lote/desfazer", json={"itens": itens}, headers=outro).status_code == 404
    assert client.post(url, json=_lote([6])).status_code in (401, 403)


def test_pedido_repetido_enquanto_o_primeiro_grava_nao_duplica(client, exame):
    ficha, _, h = exame
    juntos, status = threading.Barrier(2), []

    def pedir():
        juntos.wait()
        status.append(client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}/lote", json=_lote(range(10, 60)), headers=h).status_code)

    pedidos = [threading.Thread(target=pedir) for _ in range(2)]
    for p in pedidos:
        p.start()
    for p in pedidos:
        p.join()
    assert status == [201, 201]
    assert sorted(i["corte"] for i in _itens(client, ficha, h)) == list(range(10, 60))


def test_plano_free_nao_pinta_em_lote(client, db, criar_usuario, exame):
    ficha, _, _ = exame
    _free, h = _user_do_plano(client, db, criar_usuario, UserRole.estudante, "free")
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}/lote"
    assert client.post(url, json=_lote([6]), headers=h).status_code == 403
    pedido = {"itens": [{"id": 1, "versao": "2026-12-24T00:00:00Z", "anterior": None}]}
    assert client.post(f"{url}/desfazer", json=pedido, headers=h).status_code == 403
