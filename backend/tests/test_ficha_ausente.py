"""RDX-019: algo e gravado numa ficha que acabou de ser solta (apagada). Antes, erro 500."""

import io
import threading
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import event, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app.core.config import settings
from app.core.database import engine
from app.core.ficha_ausente import FICHA_AUSENTE, falta_a_ficha, sumiu_a_ficha
from app.modules import segmentacoes_pessoais_router, segmentacoes_router
from app.modules.achados import Achado
from app.modules.audit_logs import AuditLog
from app.modules.curations import Curation, CurationHistory, StatusCuradoria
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


@pytest.fixture
def soltar_antes_de_gravar():
    """apaga a ficha por outra conexao, no instante em que a rota vai gravar (ela ja conferiu que a ficha existe)"""
    alvo: list[int] = []

    def apagar(_sessao, _contexto, _objetos):
        if alvo:
            ficha_id = alvo.pop()
            with engine.begin() as outra:
                outra.execute(text("delete from curation_history where curation_id = :f"), {"f": ficha_id})
                outra.execute(text("delete from curations where id = :f"), {"f": ficha_id})

    event.listen(Session, "before_flush", apagar)
    yield alvo
    event.remove(Session, "before_flush", apagar)


def _png_de_anexo() -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (30, 20), (200, 50, 50)).save(b, format="PNG")
    return b.getvalue()


def _opiniao(c, f, h):
    return c.post(f"/curation/{f}/request-review", json={"motivo": "duvida"}, headers=h)


@pytest.mark.parametrize("aprovada, pedir", [
    pytest.param(False, lambda c, f, h: c.patch(f"/curation/{f}", json={"descricao_didatica": "texto"}, headers=h), id="salvar"),
    pytest.param(False, _opiniao, id="segunda opiniao"),
    pytest.param(True, _opiniao, id="segunda opiniao de ficha aprovada"),  # aqui a ficha nao muda: quem falha e a ligacao
    pytest.param(False, lambda c, f, h: c.post(f"/curation/{f}/anexos", files={"arquivo": ("a.png", _png_de_anexo(), "image/png")}, headers=h), id="anexo"),
])
def test_salvar_pedir_opiniao_e_anexar_numa_ficha_que_sumiu(client, criar_usuario, criar_ficha, soltar_antes_de_gravar, tmp_path, monkeypatch, aprovada, pedir):
    monkeypatch.setattr(settings, "ANEXOS_DIR", str(tmp_path))
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    ficha_id = criar_ficha(status=(StatusCuradoria.APROVADA if aprovada else StatusCuradoria.EM_ANALISE).value).id
    soltar_antes_de_gravar.append(ficha_id)
    r = pedir(client, ficha_id, h)
    assert not soltar_antes_de_gravar  # a ficha foi mesmo apagada no meio
    assert (r.status_code, r.json()["detail"]) == (404, FICHA_AUSENTE)
    assert list(tmp_path.iterdir()) == []  # nenhum arquivo orfao


def test_disco_cheio_no_meio_do_anexo_nao_deixa_pedaco(client, criar_usuario, criar_ficha, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "ANEXOS_DIR", str(tmp_path))
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))
    ficha_id = criar_ficha(status=StatusCuradoria.EM_ANALISE.value).id

    def escrever(caminho, dados):
        with open(caminho, "wb") as f:
            f.write(dados[:10])
        raise OSError("disco cheio")

    monkeypatch.setattr(Path, "write_bytes", escrever)
    try:
        assert client.post(f"/curation/{ficha_id}/anexos", files={"arquivo": ("a.png", _png_de_anexo(), "image/png")}, headers=h).status_code == 500
    except OSError:
        pass  # o cliente de teste repassa o erro 500 como excecao
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("texto, vale", [
    ("UPDATE statement on table 'curations' expected to update 1 row(s); 0 were matched.", True),
    ("UPDATE statement on table 'curations' expected to update 3 row(s); 2 were matched.", False),
    ("UPDATE statement on table 'curation_reviews' expected to update 1 row(s); 0 were matched.", False),
    ("DELETE statement on table 'curations' expected to delete 1 row(s); 0 were matched.", False),
])
def test_so_vale_quando_a_ficha_alterada_sumiu(texto, vale):
    assert sumiu_a_ficha(StaleDataError(texto)) is vale


def test_outro_erro_do_banco_continua_500_e_vai_para_a_auditoria(client, db, criar_usuario, criar_ficha, monkeypatch):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))
    contar = lambda: db.query(AuditLog).filter(AuditLog.acao == "erro_inesperado", AuditLog.rota.like(f"%/ficha/{ficha.id}")).count()  # noqa: E731
    antes = contar()

    def quebrar(*_a, **_k):
        raise IntegrityError("INSERT INTO outra", {}, Exception("outra regra do banco"))

    monkeypatch.setattr(segmentacoes_router, "_sanitizar", quebrar)
    try:
        assert client.post(f"/segmentacoes/ficha/{ficha.id}", headers=h, json={"nome": "Dente 11", "dente": 11, "cor": "#56b4e9", "mascara": _png()}).status_code == 500
    except IntegrityError:
        pass  # o cliente de teste repassa o erro 500 como excecao
    db.expire_all()
    assert contar() == antes + 1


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
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    existe = client.get(f"/segmentacoes/ficha/{criar_ficha(status=StatusCuradoria.EM_ANALISE.value).id}", headers=h)
    nunca = client.get("/segmentacoes/ficha/2000000000", headers=h)
    assert (existe.status_code, existe.json()) == (nunca.status_code, nunca.json())
