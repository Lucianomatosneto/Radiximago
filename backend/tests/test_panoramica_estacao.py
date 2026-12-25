"""
PANORAMICA A PARTIR DO VOLUME NA ESTACAO DE TRABALHO (04/12/2026).

Criterios de aceite (Orthanc FALSO e volume ARTIFICIAL - nenhum dado real):
- qualquer perfil que pode abrir a tomografia gera a panoramica + cortes
  transversais na PROPRIA pasta (estudo privado; so a pessoa ve);
- a panoramica usa dois numeros de serie: o item seguinte nao repete numero;
- curador e administrador tambem publicam no estudo pela SERIE (a Estacao nao
  conhece a ficha): mesma rotina da Curadoria;
- limites, auditoria e limpeza do que ja foi gravado se o Orthanc falhar.
"""
import io

import pytest
from pydicom import dcmread

from app.modules import orthanc_client, pasta_router
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.pasta import PastaItem
from app.modules.reconstrucao.modelo import ReconstrucaoTomografia
from app.modules.reconstrucao.router import instancias_derivadas
from app.modules.users import User, UserRole
from app.modules.visualizador_router import _uids_permitidos
from tests.test_pasta import _reformatacao
from tests.test_reconstrucao_api import (  # noqa: F401 - fixtures reaproveitadas
    ESP_XY, ESTUDO, PONTOS, SERIE, _cab, orthanc_falso,
)


@pytest.fixture()
def tc_aprovada(db, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value)
    ref = ficha.orthanc_reference
    ref.orthanc_id = "corte-00"
    ref.study_instance_uid = ESTUDO
    ref.series_instance_uid = SERIE
    ref.em_volume = False
    db.commit()
    yield ref
    db.query(PastaItem).filter(PastaItem.orthanc_reference_id == ref.id).delete()
    db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == ref.id).delete()
    db.commit()


def _pedido(**extra):
    return {"serie_uid": SERIE, "pontos_px": PONTOS, "espessura_mm": 6, "intervalo_mm": 2, "largura_mm": 12,
            "nome": "Arcada", **extra}


def test_estudante_gera_panoramica_na_propria_pasta(client, criar_usuario, tc_aprovada, orthanc_falso, db, monkeypatch):
    monkeypatch.setattr(orthanc_client, "obter_preview_instancia", lambda ident: b"\x89PNG-" + ident.encode())
    cab = _cab(client, criar_usuario, UserRole.estudante)
    r = client.post("/pasta/panoramica", headers=cab, json=_pedido())
    assert r.status_code == 201, r.text
    item = r.json()
    p = item["parametros"]
    assert p["pixel_origem_mm"] == pytest.approx(ESP_XY)  # RDX-071: a escala da hora
    assert item["tipo"] == "panoramica" and item["nome"] == "Arcada"
    assert item["total_imagens"] == 1 + p["total_cortes"] and p["total_cortes"] >= 10
    assert p["rotulos"][:2] == ["Panorâmica", "Corte 1"] and len(p["rotulos"]) == item["total_imagens"]
    assert item["estudo_uid"] != ESTUDO and item["numero_serie"] == 9901
    enviados = [dcmread(io.BytesIO(b)) for b in orthanc_falso]
    pano, cortes = enviados[0], enviados[1:]
    for ds in enviados:
        assert ds.StudyInstanceUID == item["estudo_uid"]
        assert ds.StudyDescription == "RADIX - Pasta pessoal (derivadas)"
        assert ds.ReferencedSeriesSequence[0].SeriesInstanceUID == SERIE
        assert ds.PatientID == "ANON-SINTETICO"
    assert pano.SeriesDescription == "RADIX - Minha - Panorâmica reconstruída (TC)" and int(pano.SeriesNumber) == 9901
    assert {c.SeriesInstanceUID for c in cortes} == {p["serie_cortes_uid"]} and int(cortes[0].SeriesNumber) == 9902
    assert pano.SeriesInstanceUID == item["serie_uid"]
    # o proximo item da pasta pula os dois numeros da panoramica
    r2 = client.post("/pasta/reformatacao", headers=cab, json=_reformatacao(nome=""))
    assert r2.status_code == 201, r2.text
    assert r2.json()["numero_serie"] == 9903 and r2.json()["estudo_uid"] == item["estudo_uid"]
    # portaria, sincronizacao, lista, imagem, auditoria; nada no estudo original
    estudante = db.get(User, db.get(PastaItem, item["id"]).usuario_id)
    assert _uids_permitidos(db, estudante, frozenset({item["estudo_uid"]})) == {item["estudo_uid"]}
    assert set(db.get(PastaItem, item["id"]).instancias_orthanc) <= instancias_derivadas(db)
    assert [i["tipo"] for i in client.get(f"/pasta?estudo={ESTUDO}", headers=cab).json()["itens"]] == ["reformatacao", "panoramica"]
    assert client.get(f"/pasta/{item['id']}/imagem/1", headers=cab).content == b"\x89PNG-derivada-1"
    log = db.query(AuditLog).filter(AuditLog.acao == "pasta_panoramica").one()
    assert "5 pontos" in log.detalhes and log.entidade_id == tc_aprovada.id
    assert db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == tc_aprovada.id).count() == 0
    # so o dono ve
    outro = _cab(client, criar_usuario, UserRole.estudante)
    assert client.get(f"/pasta/{item['id']}/imagem/1", headers=outro).status_code == 404


def test_panoramica_da_pasta_recusada(client, criar_usuario, tc_aprovada, orthanc_falso, monkeypatch):
    cab = _cab(client, criar_usuario, UserRole.estudante)
    assert client.post("/pasta/panoramica", headers=cab, json=_pedido(pontos_px=[[10, 10], [20, 20]])).status_code == 422
    fora = client.post("/pasta/panoramica", headers=cab, json=_pedido(pontos_px=[[10, 10], [500, 20], [600, 30]]))
    assert fora.status_code == 422 and "fora do corte axial" in fora.json()["detail"]
    assert client.post("/pasta/panoramica", headers=cab, json=_pedido(nome="<b>")).status_code == 422
    assert client.post("/pasta/panoramica", headers=cab, json=_pedido(serie_uid="1.2.3")).status_code == 404
    monkeypatch.setattr(pasta_router, "LIMITE_ITENS", 0)
    assert client.post("/pasta/panoramica", headers=cab, json=_pedido()).status_code == 409
    monkeypatch.setattr(pasta_router, "LIMITE_ITENS", 300)
    pasta_router.TRAVA.acquire()
    try:
        assert client.post("/pasta/panoramica", headers=cab, json=_pedido()).status_code == 409
    finally:
        pasta_router.TRAVA.release()
    assert orthanc_falso == []


def test_falha_no_meio_apaga_o_que_ja_foi(client, criar_usuario, tc_aprovada, orthanc_falso, monkeypatch, db):
    apagadas: list[str] = []
    chamadas = {"n": 0}

    def enviar(conteudo):
        chamadas["n"] += 1
        if chamadas["n"] == 3:
            raise RuntimeError("Orthanc caiu")
        return {"ID": f"parcial-{chamadas['n']}"}

    def excluir(ident):
        if ident == "parcial-2":
            raise RuntimeError("ja apagada")
        apagadas.append(ident)

    monkeypatch.setattr(orthanc_client, "enviar_instancia", enviar)
    monkeypatch.setattr(orthanc_client, "excluir_instancia", excluir)
    cab = _cab(client, criar_usuario, UserRole.professor)
    try:
        assert client.post("/pasta/panoramica", headers=cab, json=_pedido()).status_code == 500
    except RuntimeError:
        pass  # cliente de teste que repassa o erro do servidor
    assert apagadas == ["parcial-1"]
    assert db.query(PastaItem).filter(PastaItem.orthanc_reference_id == tc_aprovada.id).count() == 0


def test_curador_publica_no_estudo_pela_serie(client, criar_usuario, tc_aprovada, orthanc_falso, db):
    corpo = {k: v for k, v in _pedido().items() if k not in ("serie_uid", "nome")}
    r = client.post(f"/reconstrucao/serie/{SERIE}/panoramica", headers=_cab(client, criar_usuario), json=corpo)
    assert r.status_code == 201, r.text
    assert dcmread(io.BytesIO(orthanc_falso[0])).StudyInstanceUID == ESTUDO
    rec = db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == tc_aprovada.id).one()
    assert rec.serie_panoramica_uid == r.json()["serie_panoramica_uid"]
    # estudante nao publica; serie que nao e de uma ficha: 404
    est = _cab(client, criar_usuario, UserRole.estudante)
    assert client.post(f"/reconstrucao/serie/{SERIE}/panoramica", headers=est, json=corpo).status_code == 403
    assert client.post("/reconstrucao/serie/1.2.3/panoramica", headers=_cab(client, criar_usuario), json=corpo).status_code == 404
    assert client.post("/reconstrucao/serie/abc;x/panoramica", headers=_cab(client, criar_usuario), json=corpo).status_code == 422
