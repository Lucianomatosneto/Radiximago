"""
Recorte de cortes (08/12/2026) - item do plano da Estação.

Qualquer perfil que abre a tomografia marca o primeiro e o último corte e
salva o intervalo na pasta pessoal (POST /pasta/recorte-cortes). O recorte é
uma série nova no estudo privado do dono, copiada fiel (sem recalcular pixels).
Depois, a prancha em PDF sai pelo fluxo que já existe (GET /pasta/{id}/prancha).
"""

import io

import pytest
from pydicom import dcmread

from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.pasta import PastaItem
from app.modules.reconstrucao import fonte
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_pasta import tc_aprovada  # noqa: F401 - fixture reaproveitada
from tests.test_reconstrucao_api import ESP_XY, SERIE, orthanc_falso  # noqa: F401


def _cab(client, criar_usuario, perfil=UserRole.estudante):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=perfil).email))


def _pedido(primeiro, ultimo, nome="", serie_uid=SERIE):
    return {"serie_uid": serie_uid, "primeiro": primeiro, "ultimo": ultimo, "nome": nome}


def test_estudante_salva_recorte_na_pasta(client, criar_usuario, tc_aprovada, orthanc_falso, db):
    cab = _cab(client, criar_usuario)

    r = client.post("/pasta/recorte-cortes", headers=cab, json=_pedido(5, 12, nome="região do 36"))

    assert r.status_code == 201, r.text
    item = r.json()
    assert item["tipo"] == "recorte"
    assert item["total_imagens"] == 8          # 12 - 5 + 1
    guardado = db.get(PastaItem, item["id"])
    assert guardado.parametros == {"primeiro": 5, "ultimo": 12, "total_origem": 40, "pixel_origem_mm": ESP_XY}
    assert len(guardado.instancias_orthanc) == 8
    # auditoria só com contagens (sem nome do item nem dado de paciente)
    log = db.query(AuditLog).filter(AuditLog.acao == "pasta_recorte_cortes").order_by(AuditLog.id.desc()).first()
    assert log is not None and "5 a 12 de 40" in log.detalhes


def test_o_numero_do_corte_e_o_da_tela_mesmo_se_o_orthanc_devolver_ao_contrario(client, criar_usuario, tc_aprovada, orthanc_falso, monkeypatch):
    """N2-06: corte 1 = o mais baixo, como na Pintura e na Estacao."""
    normal, enviar, gravados = orthanc_client.listar_cortes_ordenados, orthanc_client.enviar_instancia, []
    monkeypatch.setattr(orthanc_client, "listar_cortes_ordenados", lambda s: normal(s)[::-1])
    monkeypatch.setattr(orthanc_client, "enviar_instancia", lambda c: gravados.append(dcmread(io.BytesIO(c))) or enviar(c))
    r = client.post("/pasta/recorte-cortes", headers=_cab(client, criar_usuario), json=_pedido(5, 6))
    assert r.status_code == 201, r.text
    originais = [dcmread(io.BytesIO(orthanc_client.obter_arquivo_instancia(f"corte-{k:02d}"))) for k in (4, 5)]
    assert [list(c.ImagePositionPatient) for c in gravados] == [list(c.ImagePositionPatient) for c in originais]


def test_recorte_de_um_corte_so(client, criar_usuario, tc_aprovada, orthanc_falso, db):
    cab = _cab(client, criar_usuario)
    r = client.post("/pasta/recorte-cortes", headers=cab, json=_pedido(7, 7))
    assert r.status_code == 201, r.text
    assert r.json()["total_imagens"] == 1


def test_primeiro_depois_do_ultimo_recusado(client, criar_usuario, tc_aprovada, orthanc_falso):
    cab = _cab(client, criar_usuario)
    r = client.post("/pasta/recorte-cortes", headers=cab, json=_pedido(12, 5))
    assert r.status_code == 422


def test_intervalo_alem_do_total_recusado(client, criar_usuario, tc_aprovada, orthanc_falso):
    cab = _cab(client, criar_usuario)
    r = client.post("/pasta/recorte-cortes", headers=cab, json=_pedido(1, 999))
    assert r.status_code == 422  # a série só tem 40 cortes


def test_serie_inexistente_404(client, criar_usuario, tc_aprovada, orthanc_falso):
    cab = _cab(client, criar_usuario)
    r = client.post("/pasta/recorte-cortes", headers=cab, json=_pedido(1, 5, serie_uid="1.2.3.4.5"))
    assert r.status_code == 404


def test_falha_no_meio_nao_deixa_nada(client, criar_usuario, tc_aprovada, orthanc_falso, monkeypatch, db):
    """Se o envio ao Orthanc falha no meio, o que já subiu é removido e nenhum
    item fica na pasta (nada pela metade)."""
    apagadas: list[str] = []
    enviados = {"n": 0}

    def enviar_quebrando(conteudo):
        enviados["n"] += 1
        if enviados["n"] >= 3:
            raise RuntimeError("Orthanc fora do ar no meio do envio")
        return {"ID": f"parcial-{enviados['n']}", "Status": "Success"}

    monkeypatch.setattr(orthanc_client, "enviar_instancia", enviar_quebrando)
    monkeypatch.setattr(orthanc_client, "excluir_instancia", lambda ident: apagadas.append(ident))

    cab = _cab(client, criar_usuario)
    r = client.post("/pasta/recorte-cortes", headers=cab, json=_pedido(1, 10))

    assert r.status_code >= 500 or r.status_code == 502
    assert apagadas == ["parcial-1", "parcial-2"]        # limpou o que subiu
    assert db.query(PastaItem).filter(PastaItem.tipo == "recorte").count() == 0


@pytest.mark.parametrize("calibrado, fator", [(None, 1), (0.8, 2)])  # arquivo: 0,4 mm
def test_recorte_leva_a_calibracao_da_serie(client, criar_usuario, tc_aprovada, orthanc_falso, monkeypatch, calibrado, fator):
    # RDX-069: a copia nascia na escala do arquivo, e as medidas voltavam a errar
    gravados = []
    enviar = orthanc_client.enviar_instancia
    monkeypatch.setattr(orthanc_client, "enviar_instancia", lambda c: gravados.append(dcmread(io.BytesIO(c))) or enviar(c))
    monkeypatch.setattr(fonte, "buscar_calibracao", {SERIE: calibrado}.get)
    r = client.post("/pasta/recorte-cortes", headers=_cab(client, criar_usuario), json=_pedido(5, 7))
    assert r.status_code == 201, r.text
    originais = [dcmread(io.BytesIO(orthanc_client.obter_arquivo_instancia(f"corte-{k:02d}"))) for k in (4, 5, 6)]
    for novo, velho in zip(gravados, originais, strict=True):
        assert list(novo.PixelSpacing) == pytest.approx([ESP_XY * fator] * 2)
        assert list(novo.ImagePositionPatient) == pytest.approx([v * fator for v in velho.ImagePositionPatient])
        assert novo.PixelData == velho.PixelData  # so a escala muda
        assert ("calibrada" in novo.DerivationDescription) is (fator != 1)
