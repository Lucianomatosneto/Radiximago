"""RDX-019: algo e gravado numa ficha que acabou de ser solta (apagada). Antes, erro 500."""

import threading

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.ficha_ausente import FICHA_AUSENTE, falta_a_ficha
from app.modules import segmentacoes_pessoais_router, segmentacoes_router
from app.modules.achados import Achado
from app.modules.curations import Curation, CurationHistory
from app.modules.orthanc_references import OrthancReference
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _png


@pytest.mark.parametrize("area, modulo", [("segmentacoes", segmentacoes_router), ("segmentacoes-pessoais", segmentacoes_pessoais_router)])
def test_traco_que_chega_enquanto_a_ficha_e_solta(client, db, criar_usuario, criar_referencia, monkeypatch, area, modulo):
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))
    ficha_id = client.post(f"/curation/{criar_referencia().id}", headers=h, json={"tipo_radiografia": "periapical"}).json()["curation_id"]
    conferiu, continuar = threading.Event(), threading.Event()
    sanitizar = modulo._sanitizar

    def devagar(mascara):  # aqui a rota ja conferiu que a ficha existe, e ainda nao gravou
        conferiu.set()
        assert continuar.wait(20)
        return sanitizar(mascara)

    monkeypatch.setattr(modulo, "_sanitizar", devagar)
    resposta: list = []

    def pintar():
        try:
            resposta.append(client.post(f"/{area}/ficha/{ficha_id}", headers=h, json={"nome": "Dente 11", "dente": 11, "cor": "#56b4e9", "mascara": _png()}))
        except Exception as erro:  # o cliente de teste repassa o erro 500 como excecao
            resposta.append(erro)

    traco = threading.Thread(target=pintar)
    traco.start()
    assert conferiu.wait(20)
    assert client.post(f"/curation/{ficha_id}/soltar", headers=h).status_code == 204
    db.expire_all()
    assert db.get(Curation, ficha_id) is None
    continuar.set()
    traco.join(20)
    assert not isinstance(resposta[0], Exception), resposta[0]
    assert (resposta[0].status_code, resposta[0].json()["detail"]) == (404, FICHA_AUSENTE)


def _recusa(db, acao) -> IntegrityError:
    with pytest.raises(IntegrityError) as achado:
        acao()
        db.flush()
    db.rollback()
    return achado.value


def test_so_vale_para_linha_nova_sem_a_ficha(db, criar_ficha, criar_referencia):
    ficha, ref = criar_ficha(), criar_referencia()
    ficha_id, orthanc_id = ficha.id, ref.orthanc_id
    db.add(CurationHistory(curation_id=ficha_id, acao="teste", status_novo="em_analise"))
    db.commit()
    assert falta_a_ficha(_recusa(db, lambda: db.add(Achado(curation_id=2_000_000_000, tipo="carie_dentina"))))
    # outra ligacao, outro erro do banco e apagar uma ficha em uso continuam sendo erro de verdade
    assert not falta_a_ficha(_recusa(db, lambda: db.add(Curation(orthanc_reference_id=2_000_000_000, marcacoes=[]))))
    assert not falta_a_ficha(_recusa(db, lambda: db.add(OrthancReference(orthanc_id=orthanc_id, resource_type="instance"))))
    assert not falta_a_ficha(_recusa(db, lambda: db.query(Curation).filter(Curation.id == ficha_id).delete()))


def test_quem_nao_pode_ver_nao_descobre_se_a_ficha_existe(client, criar_usuario, criar_ficha):
    from app.modules.curations import StatusCuradoria

    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    existe = client.get(f"/segmentacoes/ficha/{criar_ficha(status=StatusCuradoria.EM_ANALISE.value).id}", headers=h)
    nunca = client.get("/segmentacoes/ficha/2000000000", headers=h)
    assert (existe.status_code, existe.json()) == (nunca.status_code, nunca.json())
