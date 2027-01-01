"""
Marcacoes PESSOAIS por FORMA (16/12/2026) na tela de Imagens selecionadas:
seta / oval / retangulo com descritor oficial (DeCS) de APOIO, opcional.

Confere: criacao por forma (oval/seta) com geometria e descritor; validacao
de coerencia (forma sem geometria, oval sem tamanho, forma != tipo); a nota
de texto antiga continua valendo (e exige texto); escopo PESSOAL (outro
usuario nao ve); e, acima de tudo, que NADA disso toca a curadoria oficial
(Curation.marcacoes continua vazia).
"""

from app.modules.curations import Curation
from tests.conftest import cabecalho_auth, obter_token


def test_cria_marcacao_oval_com_descritor_de_apoio(client, criar_usuario, criar_ficha):
    usuario = criar_usuario()
    token = obter_token(client, usuario.email)
    ficha = criar_ficha()
    corpo = {
        "forma": "oval",
        "geometria": {"tipo": "oval", "x": 0.1, "y": 0.2, "largura": 0.3, "altura": 0.25, "angulo": 10},
        "descritor_codigo": "D003933",
        "descritor_rotulo": "Cárie Dentária",
    }
    r = client.post(f"/annotations/{ficha.id}", json=corpo, headers=cabecalho_auth(token))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["forma"] == "oval"
    assert d["geometria"]["tipo"] == "oval" and d["geometria"]["largura"] == 0.3 and d["geometria"]["angulo"] == 10
    assert d["descritor_rotulo"] == "Cárie Dentária"
    assert d["texto"] is None
    # aparece na listagem do proprio usuario
    itens = client.get(f"/annotations/{ficha.id}", headers=cabecalho_auth(token)).json()["itens"]
    assert any(a["forma"] == "oval" and a["descritor_codigo"] == "D003933" for a in itens)


def test_cria_marcacao_seta(client, criar_usuario, criar_ficha):
    usuario = criar_usuario()
    token = obter_token(client, usuario.email)
    ficha = criar_ficha()
    corpo = {"forma": "seta", "geometria": {"tipo": "seta", "x1": 0.1, "y1": 0.1, "x2": 0.5, "y2": 0.6}}
    r = client.post(f"/annotations/{ficha.id}", json=corpo, headers=cabecalho_auth(token))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["forma"] == "seta" and d["geometria"]["x2"] == 0.5
    assert d["descritor_codigo"] is None  # descritor e opcional


def test_validacoes_de_coerencia(client, criar_usuario, criar_ficha):
    usuario = criar_usuario()
    token = obter_token(client, usuario.email)
    ficha = criar_ficha()
    h = cabecalho_auth(token)
    # forma sem geometria
    assert client.post(f"/annotations/{ficha.id}", json={"forma": "oval"}, headers=h).status_code == 422
    # oval sem tamanho (largura/altura)
    assert client.post(f"/annotations/{ficha.id}", json={"forma": "oval", "geometria": {"tipo": "oval", "x": 0.1, "y": 0.1}}, headers=h).status_code == 422
    # seta sem a ponta
    assert client.post(f"/annotations/{ficha.id}", json={"forma": "seta", "geometria": {"tipo": "seta", "x1": 0.1, "y1": 0.1}}, headers=h).status_code == 422
    # forma diferente do tipo da geometria
    assert client.post(f"/annotations/{ficha.id}", json={"forma": "oval", "geometria": {"tipo": "seta", "x1": 0, "y1": 0, "x2": 1, "y2": 1}}, headers=h).status_code == 422
    # sem forma E sem texto
    assert client.post(f"/annotations/{ficha.id}", json={}, headers=h).status_code == 422


def test_nota_de_texto_antiga_continua_valendo(client, criar_usuario, criar_ficha):
    usuario = criar_usuario()
    token = obter_token(client, usuario.email)
    ficha = criar_ficha()
    r = client.post(f"/annotations/{ficha.id}", json={"texto": "nota de estudo"}, headers=cabecalho_auth(token))
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["texto"] == "nota de estudo" and d["forma"] is None and d["geometria"] is None


def test_marcacao_por_forma_e_pessoal(client, criar_usuario, criar_ficha):
    dono = criar_usuario()
    outro = criar_usuario()
    t_dono = obter_token(client, dono.email)
    t_outro = obter_token(client, outro.email)
    ficha = criar_ficha()
    client.post(
        f"/annotations/{ficha.id}",
        json={"forma": "retangulo", "geometria": {"tipo": "retangulo", "x": 0.2, "y": 0.2, "largura": 0.4, "altura": 0.3}},
        headers=cabecalho_auth(t_dono),
    )
    # o dono ve; o outro usuario NAO ve a marcacao pessoal do dono
    assert len(client.get(f"/annotations/{ficha.id}", headers=cabecalho_auth(t_dono)).json()["itens"]) == 1
    assert client.get(f"/annotations/{ficha.id}", headers=cabecalho_auth(t_outro)).json()["itens"] == []


def test_marcacao_por_forma_nao_toca_a_curadoria_oficial(client, criar_usuario, criar_ficha, db):
    usuario = criar_usuario()
    token = obter_token(client, usuario.email)
    ficha = criar_ficha()
    client.post(
        f"/annotations/{ficha.id}",
        json={"forma": "oval", "geometria": {"tipo": "oval", "x": 0.1, "y": 0.1, "largura": 0.2, "altura": 0.2}, "descritor_rotulo": "Lesão periapical"},
        headers=cabecalho_auth(token),
    )
    # a curadoria oficial (Curation.marcacoes) permanece intacta/vazia
    db.expire_all()
    recarregada = db.query(Curation).filter(Curation.id == ficha.id).first()
    assert recarregada.marcacoes == []


def test_forma_em_tomografia_guarda_o_corte(client, criar_usuario, criar_ficha):
    """RDX-330: a marcacao pessoal vale so no corte em que foi feita, tambem depois de trocar o descritor."""
    usuario = criar_usuario()
    h = cabecalho_auth(obter_token(client, usuario.email))
    ficha = criar_ficha()
    oval = {"tipo": "oval", "x": 0.1, "y": 0.2, "largura": 0.3, "altura": 0.25}
    r = client.post(f"/annotations/{ficha.id}", json={"forma": "oval", "geometria": {**oval, "plano": "axial", "corte": 40}}, headers=h)
    assert r.status_code == 200, r.text
    g = r.json()["geometria"]
    assert (g["plano"], g["corte"]) == ("axial", 40)
    r = client.put(f"/annotations/{r.json()['id']}", json={"geometria": g, "descritor_codigo": "D1", "descritor_rotulo": "X"}, headers=h)
    assert (r.json()["geometria"]["plano"], r.json()["geometria"]["corte"]) == ("axial", 40)
    lida = client.get(f"/annotations/{ficha.id}", headers=h).json()["itens"][0]["geometria"]
    assert (lida["plano"], lida["corte"]) == ("axial", 40)
    # os dois andam juntos; sem eles (radiografia), como antes
    for so_um in ({"plano": "axial"}, {"corte": 3}):
        assert client.post(f"/annotations/{ficha.id}", json={"forma": "oval", "geometria": {**oval, **so_um}}, headers=h).status_code == 422
    r = client.post(f"/annotations/{ficha.id}", json={"forma": "oval", "geometria": oval}, headers=h)
    assert r.json()["geometria"]["plano"] is None and r.json()["geometria"]["corte"] is None
