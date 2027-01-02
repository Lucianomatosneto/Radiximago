"""
RDX-141: gravacoes de pintura ao mesmo tempo nao podem travar uma na outra.
O registro da auditoria e uma fila so (gatilho com trava ate o commit): quem grava
prende a pintura primeiro e a auditoria depois, sempre nessa ordem.
"""

import threading

import pytest
from sqlalchemy import event, func, update
from sqlalchemy.orm import Session

from app.core.database import engine
from app.modules import segmentacoes_router
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes import SegmentacaoCuradoria, sanitizar_mascara
from app.modules.segmentacoes_apagadas import SegmentacaoApagada
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.test_segmentacoes import _png
from tests.test_segmentacoes_pessoais import _user


@pytest.fixture(params=["segmentacoes-pessoais", "segmentacoes"])
def exame(request, client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    _, h = _user(client, criar_usuario, UserRole.curador)
    yield request.param, ficha.id, h
    for modelo in (SegmentacaoPessoal, SegmentacaoCuradoria, SegmentacaoApagada):
        db.query(modelo).filter(modelo.curation_id == ficha.id).delete()
    db.commit()


def _pintar(client, area, ficha_id, h, corte, nome="Dente 45"):
    r = client.post(f"/{area}/ficha/{ficha_id}", headers=h, json={"nome": nome, "dente": 45, "cor": "#56b4e9", "mascara": _png(), "plano": "axial", "corte": corte})
    assert r.status_code == 201, r.text
    return r.json()


def _faixa(client, area, ficha_id, h, minimo):
    return client.put(f"/segmentacoes/ficha/{ficha_id}/estrutura-limiar", headers=h,
                      json={"nome": "Dente 45", "pessoal": area != "segmentacoes", "limiar_min": minimo, "limiar_max": 2000})


def test_prende_a_pintura_antes_da_auditoria(exame, client):
    area, ficha_id, h = exame
    s = _pintar(client, area, ficha_id, h, 1)
    ordem: list[str] = []

    def anotar(_conexao, _cursor, sql, *_):
        texto = " ".join(sql.lower().split())
        if texto.startswith("insert into audit_logs"):
            ordem.append("auditoria")
        elif "for update" in texto or texto.startswith(("update segmentacoes_", "delete from segmentacoes_", "insert into segmentacoes_")):
            ordem.append("pintura")

    pedidos = {
        "traco": lambda: client.patch(f"/{area}/{s['id']}", json={"mascara": _png(caixa=(0, 0, 20, 10))}, headers=h),
        "faixa": lambda: _faixa(client, area, ficha_id, h, 300),
        "apagar o corte": lambda: client.delete(f"/{area}/{s['id']}", headers=h),
    }
    if area == "segmentacoes-pessoais":
        _pintar(client, area, ficha_id, h, 2)
        pedidos["publicar"] = lambda: client.post(f"/{area}/ficha/{ficha_id}/publicar", json={"nome": "Dente 45"}, headers=h)
    event.listen(engine, "before_cursor_execute", anotar)
    try:
        for nome, pedir in pedidos.items():
            ordem.clear()
            assert pedir().status_code in (200, 201), nome
            assert ordem[0] == "pintura" and "auditoria" in ordem, f"{nome}: {ordem}"
    finally:
        event.remove(engine, "before_cursor_execute", anotar)


def test_faixa_repetida_solta_a_pintura_antes_da_conta_do_volume(exame, client, monkeypatch):
    area, ficha_id, h = exame
    s = _pintar(client, area, ficha_id, h, 1)
    assert _faixa(client, area, ficha_id, h, 300).status_code == 200
    calculando, terminar, resposta = threading.Event(), threading.Event(), []

    def conta_demorada(*_):
        calculando.set()
        terminar.wait(20)

    monkeypatch.setattr(segmentacoes_router, "volume_da_estrutura", conta_demorada)
    faixa = threading.Thread(target=lambda: _faixa(client, area, ficha_id, h, 300))
    faixa.start()
    assert calculando.wait(20)
    traco = threading.Thread(target=lambda: resposta.append(
        client.patch(f"/{area}/{s['id']}", json={"mascara": _png(caixa=(0, 0, 20, 10))}, headers=h).status_code))
    traco.start()
    traco.join(8)
    gravou_durante_a_conta = list(resposta)
    terminar.set()
    faixa.join()
    traco.join()
    assert gravou_durante_a_conta == [200]


def _presas(pedir) -> list[tuple[str, bool]]:
    """o que o pedido prendeu, em ordem: (tabela, com os ids em ordem?)"""
    achadas = []

    def anotar(_conexao, _cursor, sql, *_):
        texto = " ".join(sql.lower().split())
        if texto.endswith("for update"):
            achadas.append((texto.split(" from ")[1].split()[0], " order by " in texto))

    event.listen(engine, "before_cursor_execute", anotar)
    try:
        assert pedir().status_code in (200, 201)
    finally:
        event.remove(engine, "before_cursor_execute", anotar)
    return achadas


def test_varios_cortes_sempre_na_mesma_ordem(exame, client):
    area, ficha_id, h = exame
    url = f"/{area}/ficha/{ficha_id}"
    tabela = "segmentacoes_curadoria" if area == "segmentacoes" else "segmentacoes_pessoais"
    for corte in range(3):
        _pintar(client, area, ficha_id, h, corte)
    assert _presas(lambda: _faixa(client, area, ficha_id, h, 300)) == [(tabela, True)]
    if area == "segmentacoes-pessoais":
        cortes = [{"plano": "axial", "corte": c, "mascara": _png(caixa=(0, 0, 30, 5))} for c in range(3)]
        itens = client.post(f"{url}/lote", json={"nome": "Dente 45", "dente": 45, "cor": "#56b4e9", "cortes": cortes}, headers=h).json()["itens"]
        assert _presas(lambda: client.post(f"{url}/lote/desfazer", json={"itens": itens}, headers=h)) == [(tabela, True)]
    assert _presas(lambda: client.delete(f"{url}/estrutura", params={"nome": "Dente 45"}, headers=h)) == [(tabela, True)]
    guardada = client.get(f"{url}/apagadas", headers=h).json()["itens"][0]["lote"]
    # a pintura e so depois a guardada: apagar outra estrutura prende nessa ordem
    assert _presas(lambda: client.post(f"{url}/apagadas/{guardada}/recuperar", headers=h)) == [(tabela, True), ("segmentacoes_apagadas", True)]


def test_tudo_ao_mesmo_tempo_sem_erro(exame, client):
    area, ficha_id, h = exame
    linhas = [_pintar(client, area, ficha_id, h, c) for c in range(6)]
    falhas: list[str] = []

    def repetir(pedir, aceitos):
        for n in range(12):
            try:
                r = pedir(n)
                if r.status_code not in aceitos:
                    falhas.append(f"{r.status_code} {r.text[:200]}")
            except Exception as erro:  # o cliente de teste repassa o erro 500 como excecao
                falhas.append(f"{type(erro).__name__}: {str(erro)[:200]}")

    def traco(n):
        return client.patch(f"/{area}/{linhas[n % 6]['id']}", json={"mascara": _png(caixa=(0, 0, 1 + n, 5))}, headers=h)

    def reenvio(n):  # com a versao: pode ser recusado, porque a pintura mudou
        return client.patch(f"/{area}/{linhas[n % 6]['id']}", headers=h,
                            json={"mascara": _png(caixa=(0, 0, 5, 1 + n)), "versao_esperada": linhas[n % 6]["atualizado_em"]})

    def lote(n):
        return client.post(f"/segmentacoes-pessoais/ficha/{ficha_id}/lote", headers=h, json={
            "nome": "Dente 45", "dente": 45, "cor": "#56b4e9",
            "cortes": [{"plano": "axial", "corte": c, "mascara": _png(caixa=(n, 0, n + 5, 9))} for c in range(6)]})

    def apagar_e_pintar(n):  # outra estrutura: a fila da auditoria e a mesma
        outra = _pintar(client, area, ficha_id, h, n, nome="Dente 46")
        return client.delete(f"/{area}/{outra['id']}", headers=h)

    fios = [threading.Thread(target=repetir, args=a) for a in (
        (traco, {200}), (traco, {200}), (reenvio, {200, 409}), (lote, {201}), (apagar_e_pintar, {200}),
        (lambda n: _faixa(client, area, ficha_id, h, 100 + n), {200}),
    )]
    for f in fios:
        f.start()
    for f in fios:
        f.join()
    assert falhas == []
    assert len([s for s in client.get(f"/{area}/ficha/{ficha_id}", headers=h).json()["itens"] if s["nome"] == "Dente 45"]) == 6


@pytest.fixture
def traco_de_outra_aba():
    """Chame com o que grava: assim que ele solta a pintura, e antes de a resposta sair, outra aba grava um
    traco no ultimo corte que mudou. Devolve a resposta do que gravou e o traco."""
    ligados = []

    def gravar(modelo, ficha_id, pedir):
        traco = sanitizar_mascara(_png(caixa=(0, 0, 3, 3)))[0]
        feito, prontos = [], []

        # so o commit do proprio pedido, e nao os do login
        def vai_gravar(sessao, *_):
            if any(isinstance(o, modelo) for o in {*sessao.new, *sessao.dirty}):
                prontos.append(True)

        def outra_aba(_sessao):
            if not prontos or feito:
                return
            with engine.begin() as c:
                ultimo = c.execute(modelo.__table__.select().where(modelo.curation_id == ficha_id).order_by(modelo.atualizado_em.desc(), modelo.id.desc()).limit(1)).one()
                feito.append(c.execute(update(modelo).where(modelo.id == ultimo.id).values(mascara=traco, atualizado_em=func.clock_timestamp())).rowcount)

        for nome, f in (("after_flush", vai_gravar), ("after_commit", outra_aba)):
            event.listen(Session, nome, f)
            ligados.append((nome, f))
        r = pedir()
        desligar()
        assert feito == [1], "a outra aba nao gravou"
        return r, traco

    def desligar():
        while ligados:
            nome, f = ligados.pop()
            event.remove(Session, nome, f)

    yield gravar
    desligar()


@pytest.mark.parametrize("o_que", ["criar", "alterar", "faixa"])
def test_a_versao_devolvida_e_a_de_quem_gravou(exame, client, db, traco_de_outra_aba, monkeypatch, o_que):
    """RDX-373: com a versao do traco da outra aba, o envio seguinte desta passaria por cima dele, sem aviso."""
    area, ficha_id, h = exame
    monkeypatch.setattr(segmentacoes_router, "volume_da_estrutura", lambda *_: None)
    modelo = SegmentacaoCuradoria if area == "segmentacoes" else SegmentacaoPessoal
    if o_que == "criar":
        r, traco = traco_de_outra_aba(modelo, ficha_id, lambda: client.post(
            f"/{area}/ficha/{ficha_id}", headers=h, json={"nome": "Dente 45", "dente": 45, "cor": "#56b4e9", "mascara": _png(), "plano": "axial", "corte": 1}))
        s = r.json()
    elif o_que == "alterar":
        antiga = _pintar(client, area, ficha_id, h, 1)
        r, traco = traco_de_outra_aba(modelo, ficha_id, lambda: client.patch(f"/{area}/{antiga['id']}", json={"mascara": _png(caixa=(0, 0, 20, 10))}, headers=h))
        s = r.json()
    else:
        _pintar(client, area, ficha_id, h, 1)
        r, traco = traco_de_outra_aba(modelo, ficha_id, lambda: _faixa(client, area, ficha_id, h, 300))
        s = r.json()["itens"][0]
    assert r.status_code in (200, 201), r.text
    seguinte = client.patch(f"/{area}/{s['id']}", json={"mascara": _png(caixa=(0, 0, 9, 9)), "versao_esperada": s["atualizado_em"]}, headers=h)
    assert seguinte.status_code == 409
    db.expire_all()
    assert db.query(modelo.mascara).filter(modelo.id == s["id"]).scalar() == traco


def test_desfazer_o_lote_nao_apaga_o_traco_de_outra_aba(client, db, criar_usuario, criar_ficha, traco_de_outra_aba):
    ficha_id = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia").id
    _, h = _user(client, criar_usuario, UserRole.curador)
    url = f"/segmentacoes-pessoais/ficha/{ficha_id}/lote"
    corpo = {"nome": "Dente 45", "dente": 45, "cor": "#56b4e9", "cortes": [{"plano": "axial", "corte": c, "mascara": _png()} for c in (1, 2)]}
    r, traco = traco_de_outra_aba(SegmentacaoPessoal, ficha_id, lambda: client.post(url, json=corpo, headers=h))
    assert client.post(f"{url}/desfazer", json={"itens": r.json()["itens"]}, headers=h).status_code == 409
    db.expire_all()
    guardadas = [m for (m,) in db.query(SegmentacaoPessoal.mascara).filter(SegmentacaoPessoal.curation_id == ficha_id)]
    assert len(guardadas) == 2 and traco in guardadas
