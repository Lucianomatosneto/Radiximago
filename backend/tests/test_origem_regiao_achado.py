"""
ORIGEM DA REGIAO DO ACHADO (30/11/2026, VTRI - decisao do Luciano).

A ficha guarda se a regiao anatomica de cada achado foi ESCOLHIDA pelo
curador ("curador") ou DEDUZIDA pelo sistema a partir do achado
("sugerida"). A busca por regiao continua achando as duas; com
regiao_confirmada=true, so o que o curador afirmou. Dados inventados.
"""
from app.modules.achados import ORIGEM_CURADOR, ORIGEM_SUGERIDA, Achado, regiao_e_origem
from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _curador(client, criar_usuario):
    from app.main import app
    app.state.limiter.reset()
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))


def _limpar(db, *ids):
    db.query(Achado).filter(Achado.curation_id.in_(ids)).delete(synchronize_session=False)
    db.commit()


def test_regra_da_origem():
    assert regiao_e_origem("lesao_periapical", None) == ("regiao_periapical", ORIGEM_SUGERIDA)
    assert regiao_e_origem("lesao_periapical", "raiz") == ("raiz", ORIGEM_CURADOR)
    assert regiao_e_origem("lesao_periapical", "regiao_periapical") == ("regiao_periapical", ORIGEM_CURADOR)
    assert regiao_e_origem("cisto", None) == (None, None)  # achado sem regiao padrao


def test_rota_de_achados_grava_a_origem_e_o_curador_confirma(client, criar_usuario, criar_ficha, db):
    h = _curador(client, criar_usuario)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    sugerido = client.post(f"/curation/{ficha.id}/achados", headers=h, json={"tipo": "lesao_periapical", "dentes": [46]}).json()
    assert (sugerido["regiao_anatomica"], sugerido["regiao_origem"]) == ("regiao_periapical", "sugerida")
    escolhido = client.post(f"/curation/{ficha.id}/achados", headers=h,
                            json={"tipo": "carie_dentina", "regiao_anatomica": "raiz"}).json()
    assert (escolhido["regiao_anatomica"], escolhido["regiao_origem"]) == ("raiz", "curador")

    # confirmar = mandar a mesma regiao: passa a ser do curador
    r = client.patch(f"/curation/{ficha.id}/achados/{sugerido['id']}", headers=h, json={"regiao_anatomica": "regiao_periapical"})
    assert r.status_code == 200, r.text
    assert r.json()["regiao_origem"] == "curador"

    # trocar o tipo: a regiao escolhida pelo curador nao muda
    r = client.patch(f"/curation/{ficha.id}/achados/{escolhido['id']}", headers=h, json={"tipo": "fratura_radicular"})
    assert (r.json()["regiao_anatomica"], r.json()["regiao_origem"]) == ("raiz", "curador")
    _limpar(db, ficha.id)


def test_trocar_o_tipo_de_um_achado_com_regiao_sugerida_atualiza_a_sugestao(client, criar_usuario, criar_ficha, db):
    h = _curador(client, criar_usuario)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    a = client.post(f"/curation/{ficha.id}/achados", headers=h, json={"tipo": "carie_dentina"}).json()
    assert (a["regiao_anatomica"], a["regiao_origem"]) == ("coroa", "sugerida")
    r = client.patch(f"/curation/{ficha.id}/achados/{a['id']}", headers=h, json={"tipo": "fratura_radicular"}).json()
    assert (r["regiao_anatomica"], r["regiao_origem"]) == ("raiz", "sugerida")
    r = client.patch(f"/curation/{ficha.id}/achados/{a['id']}", headers=h, json={"tipo": "cisto"}).json()
    assert (r["regiao_anatomica"], r["regiao_origem"]) == (None, None)
    _limpar(db, ficha.id)


def test_ficha_salva_achados_com_origem_e_devolve_na_leitura(client, criar_usuario, criar_ficha, db):
    h = _curador(client, criar_usuario)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    r = client.patch(f"/curation/{ficha.id}", headers=h, json={"achados": [
        {"tipo": "lesao_periapical", "dentes": [36]},
        {"tipo": "lesao_periapical", "dentes": [46], "regiao_anatomica": "regiao_periapical"},
        {"tipo": "cisto"},
    ]})
    assert r.status_code == 200, r.text
    achados = client.get(f"/curation/{ficha.id}", headers=h).json()["achados"]
    assert [(a["regiao_anatomica"], a["regiao_origem"]) for a in achados] == [
        ("regiao_periapical", "sugerida"), ("regiao_periapical", "curador"), (None, None)]
    # salvar de novo do jeito que a tela salva (sugerida vai sem regiao):
    # a sugerida continua sugerida - nao vira "do curador" por acidente
    client.patch(f"/curation/{ficha.id}", headers=h, json={"achados": [
        {"tipo": "lesao_periapical", "dentes": [36]},
        {"tipo": "lesao_periapical", "dentes": [46], "regiao_anatomica": "regiao_periapical"},
    ]})
    achados = client.get(f"/curation/{ficha.id}", headers=h).json()["achados"]
    assert [a["regiao_origem"] for a in achados] == ["sugerida", "curador"]
    _limpar(db, ficha.id)


def test_busca_com_regiao_confirmada_deixa_de_fora_a_sugerida(client, criar_usuario, criar_ficha, db):
    h = _curador(client, criar_usuario)
    confirmada = criar_ficha(status="em_analise")
    sugerida = criar_ficha(status="em_analise")
    db.add(Achado(curation_id=confirmada.id, tipo="lesao_periapical", regiao_anatomica="regiao_periapical", regiao_origem=ORIGEM_CURADOR))
    db.add(Achado(curation_id=sugerida.id, tipo="lesao_periapical", regiao_anatomica="regiao_periapical", regiao_origem=ORIGEM_SUGERIDA))
    for f in (confirmada, sugerida):
        f.status = "aprovada"
        f.regioes_imagem = []  # a imagem nao tem regioes marcadas a parte
    db.commit()

    def ids(params):
        r = client.get("/search", headers=h, params=params)
        assert r.status_code == 200, r.text
        return {i["curation_id"] for i in r.json()["itens"]}

    # sem o filtro: as duas (nada some para o estudante)
    assert {confirmada.id, sugerida.id} <= ids({"regiao_anatomica": "regiao_periapical"})
    assert {confirmada.id, sugerida.id} <= ids({"achado": "lesao_periapical", "regiao_anatomica": "regiao_periapical"})
    # com o filtro: so a afirmada pelo curador
    so = ids({"regiao_anatomica": "regiao_periapical", "regiao_confirmada": "true"})
    assert confirmada.id in so and sugerida.id not in so
    so = ids({"achado": "lesao_periapical", "regiao_anatomica": "regiao_periapical", "regiao_confirmada": "true"})
    assert confirmada.id in so and sugerida.id not in so
    _limpar(db, confirmada.id, sugerida.id)
