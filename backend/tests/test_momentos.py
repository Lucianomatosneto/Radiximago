"""
Melhores momentos (05/12/2026, Documento Mestre 6.1 e 7.2):
- registra so em exame que a pessoa pode abrir; PNG conferido e regravado;
- so o dono lista, ve, edita e apaga; limite e auditoria;
- entram na prancha (so os da propria pessoa);
- limpeza de 1 ano e exclusao com a conta.
"""
import io
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from PIL import Image

from app.modules.audit_logs import AuditLog
from app.modules.momentos import MelhorMomento, apagar_momentos_da_pessoa, apagar_momentos_vencidos
from app.modules.curations import StatusCuradoria
from tests.conftest import cabecalho_auth, obter_token


def _png(lado=40, cor=128):
    b = io.BytesIO()
    Image.new("RGB", (lado, lado), (cor, cor, cor)).save(b, "PNG")
    return b.getvalue()


def _registrar(client, token, ficha, **extra):
    dados = {"serie_uid": ficha.orthanc_reference.series_instance_uid, "plano": "axial", "corte": "63", "total_cortes": "128",
             "posicao_mm": "[1.234, 2, 3]", "descricao": "Canal mandibular bem visível", "estrutura": "Canal mandibular"}
    dados.update(extra)
    return client.post("/momentos", data=dados, files={"imagem": ("q.png", _png(), "image/png")}, headers=cabecalho_auth(token))


def test_registra_lista_ve_edita_e_apaga(client, db, criar_usuario, criar_ficha):
    dono = criar_usuario()
    outro = criar_usuario()
    t_dono = obter_token(client, dono.email)
    t_outro = obter_token(client, outro.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    r = _registrar(client, t_dono, ficha)
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["plano"] == "axial" and m["corte"] == 63 and m["posicao_mm"] == [1.23, 2.0, 3.0]
    assert db.get(MelhorMomento, m["id"]).pixel_mm is None  # tela de antes: nao informa
    outro_momento = _registrar(client, t_dono, ficha, pixel_mm="0.25").json()["id"]
    assert db.get(MelhorMomento, outro_momento).pixel_mm == 0.25
    client.delete(f"/momentos/{outro_momento}", headers=cabecalho_auth(t_dono))
    assert {_registrar(client, t_dono, ficha, pixel_mm=v).status_code for v in ("0", "-1", "nan", "inf", "x")} == {422}
    serie = ficha.orthanc_reference.series_instance_uid
    assert len(client.get(f"/momentos?serie={serie}", headers=cabecalho_auth(t_dono)).json()["itens"]) == 1
    assert len(client.get(f"/momentos?curation_ids={ficha.id}", headers=cabecalho_auth(t_dono)).json()["itens"]) == 1
    # outra pessoa nao ve nem mexe
    assert client.get(f"/momentos?serie={serie}", headers=cabecalho_auth(t_outro)).json()["itens"] == []
    assert client.get(f"/momentos/{m['id']}/imagem", headers=cabecalho_auth(t_outro)).status_code == 404
    assert client.patch(f"/momentos/{m['id']}", json={"descricao": "x"}, headers=cabecalho_auth(t_outro)).status_code == 404
    assert client.delete(f"/momentos/{m['id']}", headers=cabecalho_auth(t_outro)).status_code == 404
    # imagem: PNG regravado
    img = client.get(f"/momentos/{m['id']}/imagem", headers=cabecalho_auth(t_dono))
    assert img.status_code == 200 and img.content.startswith(b"\x89PNG")
    r = client.patch(f"/momentos/{m['id']}", json={"descricao": "  Nova  ", "complementares": "Ver também o coronal"}, headers=cabecalho_auth(t_dono))
    assert r.json()["descricao"] == "Nova" and r.json()["estrutura"] == "Canal mandibular"
    assert client.delete(f"/momentos/{m['id']}", headers=cabecalho_auth(t_dono)).status_code == 200
    acoes = {a.acao for a in db.query(AuditLog).filter(AuditLog.entidade == "melhor_momento", AuditLog.entidade_id == m["id"])}
    assert acoes == {"momento_registrado", "momento_apagado"}


def test_recusa_entradas_invalidas_e_exame_sem_acesso(client, criar_usuario, criar_ficha):
    dono = criar_usuario()
    t = obter_token(client, dono.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    assert _registrar(client, t, ficha, plano="lateral").status_code == 422
    assert _registrar(client, t, ficha, posicao_mm="[1,2]").status_code == 422
    assert _registrar(client, t, ficha, posicao_mm="abc").status_code == 422
    r = client.post("/momentos", data={"serie_uid": ficha.orthanc_reference.series_instance_uid, "plano": "axial"},
                    files={"imagem": ("q.png", b"nao e png", "image/png")}, headers=cabecalho_auth(t))
    assert r.status_code == 422
    pendente = criar_ficha(status=StatusCuradoria.PENDENTE.value, tipo_radiografia="tomografia")
    assert _registrar(client, t, pendente).status_code == 404  # estudante nao abre ficha pendente
    assert client.get("/momentos", headers=cabecalho_auth(t)).status_code == 422
    assert client.get("/momentos?curation_ids=a,b", headers=cabecalho_auth(t)).status_code == 422


def test_limite_por_pessoa(client, criar_usuario, criar_ficha):
    dono = criar_usuario()
    t = obter_token(client, dono.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    with patch("app.modules.momentos_router.LIMITE_MOMENTOS", 1):
        assert _registrar(client, t, ficha).status_code == 201
        assert _registrar(client, t, ficha).status_code == 409


def test_entra_na_prancha_so_o_proprio(client, db, criar_usuario, criar_ficha):
    from app.modules.prancha_router import linhas_do_momento

    dono = criar_usuario()
    outro = criar_usuario()
    t_dono = obter_token(client, dono.email)
    t_outro = obter_token(client, outro.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    m = _registrar(client, t_dono, ficha).json()
    with patch("app.modules.prancha_router.orthanc_client.obter_preview_instancia", return_value=_png(200)), \
            patch("app.modules.prancha_router.linhas_do_momento", wraps=linhas_do_momento) as linhas:
        r = client.post("/prancha/arquivo", json={"curation_ids": [ficha.id], "por_folha": 1, "momento_ids": [m["id"]]},
                        headers=cabecalho_auth(t_dono))
        assert r.status_code == 200 and r.content.startswith(b"%PDF")
        com = r.content
        assert linhas.call_args.args[1] is False  # N1-04: exame nunca calibrado, a posicao leva a marca
        r2 = client.post("/prancha/arquivo", json={"curation_ids": [ficha.id], "por_folha": 1, "momento_ids": [m["id"]]},
                         headers=cabecalho_auth(t_outro))
        assert r2.status_code == 200
    # o momento vira uma folha a mais so para o dono
    assert com.count(b"/Type /Page") > r2.content.count(b"/Type /Page")
    detalhes = db.query(AuditLog).filter(AuditLog.acao == "prancha_gerada", AuditLog.usuario_id == dono.id).order_by(AuditLog.id.desc()).first().detalhes
    assert f"melhores momentos: {m['id']}" in detalhes


def test_limpeza_de_um_ano_e_conta(client, db, criar_usuario, criar_ficha):
    dono = criar_usuario()
    t = obter_token(client, dono.email)
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    velho = _registrar(client, t, ficha).json()
    novo = _registrar(client, t, ficha).json()
    db.query(MelhorMomento).filter(MelhorMomento.id == velho["id"]).update({"criado_em": datetime.now(timezone.utc) - timedelta(days=366)})
    db.commit()
    assert apagar_momentos_vencidos(db, datetime.now(timezone.utc)) >= 1
    db.commit()
    assert db.get(MelhorMomento, velho["id"]) is None and db.get(MelhorMomento, novo["id"]) is not None
    assert apagar_momentos_da_pessoa(db, dono.id) == 1
    db.commit()
