"""
FILTRO "NIVEL DE CURADORIA" NA PESQUISA (pedido do Luciano, 15/12/2026).

A Pesquisa avancada passa a filtrar por modo_curadoria:
- 'completa'  = ficha com achados curados;
- 'metadados' = curadoria so por anonimizacao + metadados/regiao.
Sem o filtro, a busca devolve as duas (como antes).

criar_ficha() ja cria APROVADA (regra de ouro do /search) e, por padrao,
modo_curadoria='completa'. Dados inventados.
"""

from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _headers(client, criar_usuario):
    usuario = criar_usuario(perfil=UserRole.curador)
    return cabecalho_auth(obter_token(client, usuario.email))


def _ids(resposta_json):
    return {item["curation_id"] for item in resposta_json["itens"]}


def _buscar(client, headers, **params):
    r = client.get("/search", headers=headers, params=params)
    assert r.status_code == 200, r.text
    return _ids(r.json())


def test_filtro_curadoria_completa_e_metadados(client, criar_usuario, criar_ficha, db):
    headers = _headers(client, criar_usuario)
    completa = criar_ficha()  # modo_curadoria 'completa' por padrao
    metadados = criar_ficha()
    metadados.modo_curadoria = "metadados"
    db.commit()

    # sem filtro: as duas aparecem
    todas = _buscar(client, headers)
    assert completa.id in todas and metadados.id in todas

    # so completa
    so_completa = _buscar(client, headers, curadoria="completa")
    assert completa.id in so_completa
    assert metadados.id not in so_completa

    # so metadados
    so_metadados = _buscar(client, headers, curadoria="metadados")
    assert metadados.id in so_metadados
    assert completa.id not in so_metadados


def test_filtro_curadoria_invalido_recusado(client, criar_usuario, criar_ficha):
    headers = _headers(client, criar_usuario)
    r = client.get("/search", headers=headers, params={"curadoria": "qualquer"})
    assert r.status_code == 422, r.text


def test_item_da_busca_traz_modo_curadoria(client, criar_usuario, criar_ficha, db):
    """O item do /search expoe modo_curadoria (dado do selo "so metadados")."""
    headers = _headers(client, criar_usuario)
    ficha = criar_ficha()
    ficha.modo_curadoria = "metadados"
    db.commit()
    r = client.get("/search", headers=headers)
    assert r.status_code == 200, r.text
    item = next(i for i in r.json()["itens"] if i["curation_id"] == ficha.id)
    assert item["modo_curadoria"] == "metadados"
