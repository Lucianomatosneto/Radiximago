"""
Convite com prazo para quem ainda nao tem cadastro (05/12/2026, Documento
Mestre partes 8.2 e 8.3):
- o link leva so ao cadastro e o token nunca e guardado (so o resumo);
- aceitar NAO da acesso: quem convidou precisa autorizar;
- uso unico, validade, revogacao, isolamento e auditoria;
- limpeza diaria dos convites encerrados.
"""
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

from app.modules.audit_logs import AuditLog
from app.modules.compartilhamentos import CompartilhamentoImagem
from app.modules.convites import ConviteCadastro, apagar_convites_encerrados, resumo_token
from app.modules.curations import StatusCuradoria
from tests.conftest import cabecalho_auth, obter_token


def _token_do_link(link: str) -> str:
    url = urlparse(link)
    assert url.path == "/solicitar-acesso"  # o link leva SO ao cadastro
    return parse_qs(url.query)["convite"][0]


def _criar(client, token, ids, recado=None):
    r = client.post("/convites", json={"curation_ids": ids, "recado": recado}, headers=cabecalho_auth(token))
    assert r.status_code == 201, r.text
    return r.json()


def test_fluxo_completo_aceitar_e_autorizar(client, db, criar_usuario, criar_ficha):
    dono = criar_usuario()
    convidado = criar_usuario()
    t_dono = obter_token(client, dono.email)
    t_conv = obter_token(client, convidado.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)

    criado = _criar(client, t_dono, [ficha.id, ficha.id], "Para a aula")
    assert criado["situacao"] == "pendente" and criado["total_imagens"] == 1
    token = _token_do_link(criado["link"])
    registro = db.get(ConviteCadastro, criado["id"])
    assert registro.token_hash == resumo_token(token) and token not in registro.token_hash

    # aceitar so liga a conta: nenhuma imagem ainda
    r = client.post("/convites/aceitar", json={"token": token}, headers=cabecalho_auth(t_conv))
    assert r.status_code == 200
    assert client.get("/shares/recebidas", headers=cabecalho_auth(t_conv)).json()["quantidade"] == 0

    meus = client.get("/convites/meus", headers=cabecalho_auth(t_dono)).json()["itens"]
    assert meus[0]["situacao"] == "aceito" and meus[0]["convidado"] == convidado.nome
    assert "email" not in meus[0] and "link" not in meus[0]

    # uso unico
    outro = criar_usuario()
    r = client.post("/convites/aceitar", json={"token": token}, headers=cabecalho_auth(obter_token(client, outro.email)))
    assert r.status_code == 404

    # quem convidou autoriza: agora sim
    r = client.post(f"/convites/{criado['id']}/compartilhar", headers=cabecalho_auth(t_dono))
    assert r.status_code == 200 and r.json()["compartilhadas"] == 1 and r.json()["situacao"] == "compartilhado"
    lista = client.get("/shares/recebidas", headers=cabecalho_auth(t_conv)).json()
    assert lista["quantidade"] == 1 and lista["itens"][0]["mensagem"] == "Para a aula"

    acoes = {a.acao for a in db.query(AuditLog).filter(AuditLog.entidade == "convite_cadastro",
                                                       AuditLog.entidade_id == criado["id"])}
    assert acoes == {"convite_criado", "convite_aceito", "convite_compartilhado"}
    db.query(CompartilhamentoImagem).filter(CompartilhamentoImagem.destinatario_id == convidado.id).delete()
    db.query(ConviteCadastro).filter(ConviteCadastro.id == criado["id"]).delete()
    db.commit()


def test_nao_compartilha_antes_de_aceitar_e_so_o_dono_autoriza(client, db, criar_usuario, criar_ficha):
    dono = criar_usuario()
    intruso = criar_usuario()
    t_dono = obter_token(client, dono.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)
    criado = _criar(client, t_dono, [ficha.id])
    assert client.post(f"/convites/{criado['id']}/compartilhar", headers=cabecalho_auth(t_dono)).status_code == 409
    t_int = obter_token(client, intruso.email)
    assert client.post(f"/convites/{criado['id']}/compartilhar", headers=cabecalho_auth(t_int)).status_code == 404
    assert client.delete(f"/convites/{criado['id']}", headers=cabecalho_auth(t_int)).status_code == 404
    assert client.get("/convites/meus", headers=cabecalho_auth(t_int)).json()["itens"] == []
    # quem convidou nao aceita o proprio convite
    token = _token_do_link(criado["link"])
    assert client.post("/convites/aceitar", json={"token": token}, headers=cabecalho_auth(t_dono)).status_code == 404
    db.query(ConviteCadastro).filter(ConviteCadastro.id == criado["id"]).delete()
    db.commit()


def test_revogado_e_vencido_nao_aceitam(client, db, criar_usuario, criar_ficha):
    dono = criar_usuario()
    convidado = criar_usuario()
    t_dono = obter_token(client, dono.email)
    t_conv = obter_token(client, convidado.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)

    revogar = _criar(client, t_dono, [ficha.id])
    r = client.delete(f"/convites/{revogar['id']}", headers=cabecalho_auth(t_dono))
    assert r.status_code == 200 and r.json()["situacao"] == "revogado"
    r = client.post("/convites/aceitar", json={"token": _token_do_link(revogar["link"])}, headers=cabecalho_auth(t_conv))
    assert r.status_code == 404

    vencer = _criar(client, t_dono, [ficha.id])
    registro = db.get(ConviteCadastro, vencer["id"])
    registro.expira_em = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    r = client.post("/convites/aceitar", json={"token": _token_do_link(vencer["link"])}, headers=cabecalho_auth(t_conv))
    assert r.status_code == 404
    assert client.post("/convites/aceitar", json={"token": "x" * 43}, headers=cabecalho_auth(t_conv)).status_code == 404
    db.query(ConviteCadastro).filter(ConviteCadastro.id.in_([revogar["id"], vencer["id"]])).delete()
    db.commit()


def test_so_imagens_aprovadas_e_limpeza(client, db, criar_usuario, criar_ficha):
    dono = criar_usuario()
    t_dono = obter_token(client, dono.email)
    rascunho = criar_ficha(status=StatusCuradoria.PENDENTE.value)
    r = client.post("/convites", json={"curation_ids": [rascunho.id]}, headers=cabecalho_auth(t_dono))
    assert r.status_code == 404

    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)
    velho = _criar(client, t_dono, [ficha.id])
    novo = _criar(client, t_dono, [ficha.id])
    registro = db.get(ConviteCadastro, velho["id"])
    registro.expira_em = datetime.now(timezone.utc) - timedelta(days=91)
    db.commit()
    assert apagar_convites_encerrados(db, datetime.now(timezone.utc)) >= 1
    db.commit()
    assert db.get(ConviteCadastro, velho["id"]) is None
    assert db.get(ConviteCadastro, novo["id"]) is not None
    db.query(ConviteCadastro).filter(ConviteCadastro.id == novo["id"]).delete()
    db.commit()
