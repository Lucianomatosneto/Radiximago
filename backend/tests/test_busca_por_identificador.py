"""
BUSCA PELO NUMERO OU PELO ID DA IMAGEM (relatorio de auditoria, pontos 20 e
22 - 29/11/2026): nos modos de busca existentes (texto= e termo "texto:"),
numero da imagem ("123", "#123"), ID do Orthanc / UID DICOM e o "RADIX-..."
do OHIF localizam a imagem. Conhecer o identificador NAO da acesso: ficha
nao aprovada continua fora. Texto comum segue para a busca por palavras.
"""

import pytest

from app.modules import orthanc_client
from app.modules.busca_identificador import tipo_de_identificador
from app.modules.curations import StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.mark.parametrize("texto,tipo", [
    ("123", "numero"), ("#123", "numero"), ("nº 123", "numero"), ("No 7", "numero"),
    ("1a2b3c4d-5e6f7a8b-9c0d1e2f-3a4b5c6d-7e8f9a0b", "id"), ("1.2.826.0.1.3680043", "id"),
    ("RADIX-0A1B2C3D4E5F60718293", "paciente"), ("radix-0a1b2c3d4e5f", "paciente"),
    ("cárie", None), ("lesão periapical 36", None), ("", None),
])
def test_reconhece_o_tipo(texto, tipo):
    assert tipo_de_identificador(texto) == tipo


@pytest.fixture()
def h(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


def _ids(client, h, **params):
    r = client.get("/search", params={"limit": 200, **params}, headers=h)
    assert r.status_code == 200, r.text
    return {i["curation_id"] for i in r.json()["itens"]}


def test_por_numero_da_imagem_nos_dois_modos(client, db, h, criar_ficha):
    alvo, outra = criar_ficha(), criar_ficha()
    numero = alvo.orthanc_reference_id
    for modo in ({"texto": str(numero)}, {"texto": f"#{numero}"}, {"termos": f"texto:{numero}"}):
        ids = _ids(client, h, **modo)
        assert alvo.id in ids and outra.id not in ids, modo


def test_por_id_do_orthanc_e_uid(client, db, h, criar_ficha):
    alvo, outra = criar_ficha(), criar_ficha()
    ref = db.get(OrthancReference, alvo.orthanc_reference_id)
    ref.orthanc_id = "1a2b3c4d-5e6f7a8b-9c0d1e2f-3a4b5c6d-" + f"{ref.id:08x}"
    db.commit()
    assert _ids(client, h, texto=ref.orthanc_id.upper()) == {alvo.id}
    assert outra.id not in _ids(client, h, texto=ref.orthanc_id)


def test_por_identificador_radix_do_ohif(client, db, h, criar_ficha, monkeypatch):
    alvo, outra = criar_ficha(), criar_ficha()
    uid = db.get(OrthancReference, alvo.orthanc_reference_id).study_instance_uid
    pedidos = []
    monkeypatch.setattr(orthanc_client, "estudos_do_paciente", lambda pid: pedidos.append(pid) or [uid])
    ids = _ids(client, h, texto="radix-0a1b2c3d4e5f60718293")
    assert ids == {alvo.id} and outra.id not in ids
    assert pedidos == ["RADIX-0A1B2C3D4E5F60718293"]


def test_orthanc_fora_do_ar_nao_quebra(client, h, criar_ficha, monkeypatch):
    criar_ficha()

    def falha(pid):
        raise RuntimeError("sem Orthanc")

    monkeypatch.setattr(orthanc_client, "estudos_do_paciente", falha)
    assert _ids(client, h, texto="RADIX-0A1B2C3D4E5F60718293") == set()


def test_identificador_nao_da_acesso_a_ficha_nao_aprovada(client, h, criar_ficha):
    rascunho = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    assert _ids(client, h, texto=str(rascunho.orthanc_reference_id)) == set()


def test_texto_comum_continua_busca_por_palavras(client, h, criar_ficha):
    ficha = criar_ficha(descricao_didatica="Radiolucidez periapical extensa no dente 36")
    assert ficha.id in _ids(client, h, texto="radiolucidez")


def test_identificadores_para_o_painel(client, h, criar_ficha):
    ficha = criar_ficha()
    r = client.get(f"/search/{ficha.id}/identificadores", headers=h)
    assert r.status_code == 200
    assert r.json() == {"numero": ficha.orthanc_reference_id, "id": ficha.orthanc_reference.orthanc_id}
    rascunho = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    assert client.get(f"/search/{rascunho.id}/identificadores", headers=h).status_code == 404
