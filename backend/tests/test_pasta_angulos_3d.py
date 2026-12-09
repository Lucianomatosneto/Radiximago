"""
Angulos do 3D escolhidos (Fase 3, 09/12/2026).

A pessoa captura angulos do 3D como "momentos" e pode salva-los como um item na
pasta pessoal (POST /pasta/angulos-3d) - cada angulo vira uma imagem DICOM
Secondary Capture colorida no estudo privado do dono. Depois, a prancha em PDF
sai pelo fluxo que ja existe.
"""

import io

from PIL import Image

from app.modules.audit_logs import AuditLog
from app.modules.momentos import MelhorMomento
from app.modules.pasta import PastaItem
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_pasta import tc_aprovada  # noqa: F401
from tests.test_reconstrucao_api import SERIE, orthanc_falso  # noqa: F401


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "white").save(buf, "PNG")
    return buf.getvalue()


def _momento(db, usuario_id, ref_id, descricao="Vista frontal"):
    m = MelhorMomento(usuario_id=usuario_id, orthanc_reference_id=ref_id, serie_uid=SERIE,
                      plano="tresD", imagem_png=_png(), descricao=descricao)
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


def _cab(client, usuario):
    return cabecalho_auth(obter_token(client, usuario.email))


def test_salva_angulos_escolhidos_na_pasta(client, criar_usuario, tc_aprovada, orthanc_falso, db):
    usuario = criar_usuario(perfil=UserRole.estudante)
    m1 = _momento(db, usuario.id, tc_aprovada.id, "Frente")
    m2 = _momento(db, usuario.id, tc_aprovada.id, "Perfil")

    r = client.post("/pasta/angulos-3d", headers=_cab(client, usuario),
                    json={"serie_uid": SERIE, "momento_ids": [m1.id, m2.id], "nome": "caso 1"})

    assert r.status_code == 201, r.text
    item = r.json()
    assert item["tipo"] == "angulo3d"
    assert item["total_imagens"] == 2
    guardado = db.get(PastaItem, item["id"])
    assert guardado.parametros == {"momentos": 2}
    assert len(guardado.instancias_orthanc) == 2
    log = db.query(AuditLog).filter(AuditLog.acao == "pasta_angulos_3d").order_by(AuditLog.id.desc()).first()
    assert log is not None and "2 imagens" in log.detalhes


def test_lista_vazia_recusada(client, criar_usuario, tc_aprovada, orthanc_falso):
    usuario = criar_usuario(perfil=UserRole.estudante)
    r = client.post("/pasta/angulos-3d", headers=_cab(client, usuario),
                    json={"serie_uid": SERIE, "momento_ids": [], "nome": ""})
    assert r.status_code == 422


def test_momento_de_outra_pessoa_nao_entra(client, criar_usuario, tc_aprovada, orthanc_falso, db):
    dono = criar_usuario(perfil=UserRole.estudante)
    outro = criar_usuario(perfil=UserRole.estudante)
    m = _momento(db, dono.id, tc_aprovada.id)
    # 'outro' tenta salvar o momento do 'dono': momentos_para_prancha filtra por dono -> vazio -> 404
    r = client.post("/pasta/angulos-3d", headers=_cab(client, outro),
                    json={"serie_uid": SERIE, "momento_ids": [m.id], "nome": ""})
    assert r.status_code == 404

# Observacao: a prancha em PDF do item de angulos reaproveita a prancha de cortes,
# que ja trata imagens RGB (corte_do_dicom). Nao da para testar aqui porque a
# geracao busca as instancias no Orthanc (mockado); fica para a homologacao visual.
