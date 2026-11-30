"""
MARCACOES LOCAIS NA RESPOSTA (29/11/2026 - relatorio, ponto 17).

Quem recebe a imagem desenha marcacoes LOCAIS e manda junto com a resposta:
- quem enviou ve as marcacoes na resposta, separadas das do curador;
- a ficha da curadoria e as marcacoes do curador NAO mudam;
- terceiros nao veem; apagar o compartilhamento leva as marcacoes junto;
- formato validado (coordenadas 0-1, no maximo 20).
"""
from app.modules.compartilhamentos import CompartilhamentoImagem
from app.modules.curations import Curation, StatusCuradoria
from tests.conftest import cabecalho_auth, obter_token

LOCAL = {"id": "loc-1", "tipo": "oval", "x": 0.2, "y": 0.3, "largura": 0.1, "altura": 0.1,
         "achado": "carie", "achado_descricao": "acho que e carie aqui"}


def _cenario(client, criar_usuario, criar_ficha):
    remetente, destinatario, terceiro = criar_usuario(), criar_usuario(), criar_usuario()
    tk = {u.id: cabecalho_auth(obter_token(client, u.email)) for u in (remetente, destinatario, terceiro)}
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)
    client.post(f"/shares/{ficha.id}", json={"email": destinatario.email, "permite_resposta": True}, headers=tk[remetente.id])
    comp_id = client.get("/shares/recebidas", headers=tk[destinatario.id]).json()["itens"][0]["id"]
    return remetente, destinatario, terceiro, tk, ficha, comp_id


def test_resposta_leva_marcacoes_locais_sem_mexer_na_ficha(client, criar_usuario, criar_ficha, db):
    remetente, destinatario, terceiro, tk, ficha, comp_id = _cenario(client, criar_usuario, criar_ficha)
    originais = db.get(Curation, ficha.id).marcacoes
    r = client.post(f"/shares/recebidas/{comp_id}/responder",
                    json={"mensagem": "Veja o que marquei", "marcacoes_locais": [LOCAL]}, headers=tk[destinatario.id])
    assert r.status_code == 200, r.text
    resposta = client.get("/shares/recebidas", headers=tk[remetente.id]).json()["itens"][0]
    assert resposta["marcacoes_locais"][0]["id"] == "loc-1" and resposta["marcacoes_locais"][0]["tipo"] == "oval"
    db.expire_all()
    assert db.get(Curation, ficha.id).marcacoes == originais          # ficha intacta
    assert client.get("/shares/recebidas", headers=tk[terceiro.id]).json()["itens"] == []
    # quem recebeu a imagem original nao ve "marcacoes_locais" de ninguem
    assert client.get("/shares/recebidas", headers=tk[destinatario.id]).json()["itens"][0]["marcacoes_locais"] == []

    # apagar a resposta leva as marcacoes junto (nao ficam no sistema)
    resp_id = resposta["id"]
    assert client.delete(f"/shares/recebidas/{resp_id}", headers=tk[remetente.id]).status_code in (200, 204)
    assert db.get(CompartilhamentoImagem, resp_id) is None or db.get(CompartilhamentoImagem, resp_id).marcacoes_locais in (None, [])


def test_marcacoes_locais_invalidas_ou_demais_sao_recusadas(client, criar_usuario, criar_ficha):
    _r, destinatario, _t, tk, _f, comp_id = _cenario(client, criar_usuario, criar_ficha)
    url = f"/shares/recebidas/{comp_id}/responder"
    fora = {**LOCAL, "x": 1.5}
    assert client.post(url, json={"mensagem": "x", "marcacoes_locais": [fora]}, headers=tk[destinatario.id]).status_code == 422
    forma = {**LOCAL, "tipo": "estrela"}
    assert client.post(url, json={"mensagem": "x", "marcacoes_locais": [forma]}, headers=tk[destinatario.id]).status_code == 422
    demais = [{**LOCAL, "id": f"l{i}"} for i in range(21)]
    assert client.post(url, json={"mensagem": "x", "marcacoes_locais": demais}, headers=tk[destinatario.id]).status_code == 422
