"""RDX-036 (R-02): as medidas da Estacao ficam guardadas, por pessoa e serie."""

from datetime import timedelta

import pytest
from sqlalchemy import event, update
from sqlalchemy.orm import Session

from app.core.database import engine
from app.modules import medidas_guardadas as modulo
from app.modules.audit_logs import AuditLog
from app.modules.medidas_guardadas import MedidasGuardadas, MedidasVersao
from app.modules.pasta import PastaItem
from app.modules.users import User, UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_reconstrucao_api import SERIE, orthanc_falso, tomografia  # noqa: F401 - fixtures

URL = f"/medidas/serie/{SERIE}"
PONTOS = {"distancia": 2, "angulo": 3, "densidade": 1, "area": 4, "retangulo": 4, "seta": 2}


def medida(uid="m-1", tipo="distancia", **outros):
    pontos = [[10.25 + i, 20.5, 7] for i in range(PONTOS[tipo])]
    return {"uid": uid, "tipo": tipo, "nome": "", "plano": "axial", "corte": 8, "pontos": pontos,
            "normal": [0, 0, -1], "cima": [0, -1, 0], "texto": "", "rotulo": None, "media": None, **outros}


@pytest.fixture()
def serie(tomografia, db):  # noqa: F811
    tomografia.series_instance_uid = SERIE
    db.commit()
    yield tomografia
    db.query(MedidasGuardadas).filter(MedidasGuardadas.serie_uid == SERIE).delete()
    db.commit()


class Pessoa:
    def __init__(self, client, usuario):
        self.client, self.id, self.nome = client, usuario.id, usuario.nome
        self.h = cabecalho_auth(obter_token(client, usuario.email))

    def ler(self, url=URL):
        return self.client.get(url, headers=self.h)

    def gravar(self, itens, versao, url=URL, **outros):
        return self.client.put(url, json={"itens": itens, "versao": versao, "autor_id": self.id, **outros}, headers=self.h)

    def versoes(self):
        return self.ler(f"{URL}/versoes").json()["itens"]


@pytest.fixture()
def curador(client, criar_usuario, serie):
    return Pessoa(client, criar_usuario(perfil=UserRole.curador))


def test_reabrir_mostra_as_mesmas_medidas(curador, db):
    vazio = curador.ler().json()
    assert vazio == {"autor": curador.nome, "autor_id": curador.id, "itens": [], "versao": 0, "salva_em": None}
    itens = [medida(f"m-{t}", t, nome=f"nome {t}") for t in PONTOS]
    itens[3]["media"], itens[5]["texto"], itens[0]["rotulo"] = 812.4, "ápice", [1.5, 2, 3]
    r = curador.gravar(itens, 0)
    assert r.status_code == 200, r.text
    lido = curador.ler().json()
    assert lido["itens"] == itens and lido["versao"] == 1 and lido["salva_em"]
    log = db.query(AuditLog).filter(AuditLog.acao == "medidas_guardadas", AuditLog.usuario_id == curador.id).one()
    assert "de 0 para 6" in log.detalhes


def test_gravar_o_mesmo_nao_muda_nada(curador, db):
    curador.gravar([medida()], 0)
    assert curador.gravar([medida()], 1).json()["versao"] == 1
    assert db.query(AuditLog).filter(AuditLog.acao == "medidas_guardadas", AuditLog.usuario_id == curador.id).count() == 1


@pytest.mark.parametrize("ja_havia", [False, True])
def test_outra_janela_grava_antes_de_a_resposta_sair(curador, db, ja_havia):
    """RDX-374: com a versao da outra janela, o envio seguinte desta apagaria as medidas dela, sem aviso."""
    if ja_havia:
        curador.gravar([medida("antiga")], 0)
    da_outra = [medida("da-outra")]
    esperada = 2 if ja_havia else 1
    gravou = []

    def outra_janela(_sessao):
        if gravou:
            return
        with engine.begin() as c:
            qual = (MedidasGuardadas.serie_uid == SERIE) & (MedidasGuardadas.usuario_id == curador.id) & (MedidasGuardadas.versao == esperada)
            if c.execute(update(MedidasGuardadas).where(qual).values(itens=da_outra, versao=esperada + 1)).rowcount:
                gravou.append(True)

    event.listen(Session, "after_commit", outra_janela)
    try:
        r = curador.gravar([medida("minha")], esperada - 1).json()
    finally:
        event.remove(Session, "after_commit", outra_janela)
    assert gravou
    assert [i["uid"] for i in r["itens"]] == ["minha"] and r["versao"] == esperada
    assert curador.gravar([medida("minha"), medida("outra-minha")], r["versao"]).status_code == 409
    assert curador.ler().json()["itens"] == da_outra


def test_outra_janela_gravou_antes(curador):
    curador.gravar([medida("a")], 0)
    assert curador.gravar([medida("b")], 0).status_code == 409
    assert [i["uid"] for i in curador.ler().json()["itens"]] == ["a"]
    assert curador.gravar([medida("a"), medida("b")], 1).json()["versao"] == 2


def test_cada_um_ve_so_as_suas(client, curador, criar_usuario):
    colega = Pessoa(client, criar_usuario(perfil=UserRole.curador))
    curador.gravar([medida("a")], 0)
    curador.gravar([], 1)
    assert colega.ler().json()["itens"] == [] and colega.versoes() == [] and len(curador.versoes()) == 1
    assert colega.gravar([medida("b")], 0).status_code == 200
    assert curador.ler().json()["itens"] == []
    # a sessao trocou de pessoa com a tela aberta: nada e gravado na conta errada
    colega.id = curador.id
    assert colega.gravar([medida("c")], 1).status_code == 403


def test_quem_nao_abre_a_serie_nao_le_nem_grava(client, curador, criar_usuario):
    aluno = Pessoa(client, criar_usuario(perfil=UserRole.estudante))
    assert aluno.ler().status_code == 404 and aluno.gravar([medida()], 0).status_code == 404
    assert aluno.ler(f"{URL}/versoes").status_code == 404
    assert client.get(URL).status_code == 401 and client.put(URL, json={}).status_code == 401


def test_serie_gerada_na_pasta_so_para_o_dono(client, curador, criar_usuario, serie, db):
    gerada = f"{SERIE}.77"
    item = PastaItem(usuario_id=curador.id, orthanc_reference_id=serie.id, estudo_origem_uid="1.2", estudo_uid="1.2.3", serie_uid=gerada,
                     numero_serie=1, tipo="reformatacao", nome="x", parametros={}, total_imagens=1, bytes=1, instancias_orthanc=[])
    db.add(item)
    db.commit()
    url = f"/medidas/serie/{gerada}"
    assert curador.gravar([medida()], 0, url).status_code == 200
    assert Pessoa(client, criar_usuario(perfil=UserRole.curador)).ler(url).status_code == 404
    db.query(MedidasGuardadas).filter(MedidasGuardadas.serie_uid == gerada).delete()
    db.delete(item)
    db.commit()


@pytest.mark.parametrize("errada", [
    {"tipo": "regua"}, {"pontos": [[1, 2, 3]]}, {"pontos": [[1, 2], [3, 4]]}, {"pontos": [[1, 2, 3], [1, 2, 1e9]]}, {"plano": "tresD"},
    {"nome": "x" * 31}, {"texto": "x" * 81}, {"corte": 0}, {"normal": [0, 0, 5]}, {"uid": "<b>"}, {"valor_mm": 3},
])
def test_recusa_dado_invalido(curador, errada):
    assert curador.gravar([{**medida(), **errada}], 0).status_code == 422
    assert curador.ler().json()["itens"] == []


def test_recusa_repetida_e_demais(curador):
    assert curador.gravar([medida(), medida()], 0).status_code == 422
    assert curador.gravar([medida(f"m-{i}") for i in range(modulo.MAX_MEDIDAS + 1)], 0).status_code == 422
    assert curador.gravar([medida(f"m-{i}") for i in range(modulo.MAX_MEDIDAS)], 0).status_code == 200


def test_versoes_anteriores(curador, monkeypatch):
    a, b, c = medida("a"), medida("b"), medida("c")
    curador.gravar([a], 0)
    assert curador.versoes() == []
    curador.gravar([a, b], 1)  # a primeira mudanca guarda
    curador.gravar([a, b, c], 2)  # logo depois e nada saiu: nao guarda
    assert [len(v["medidas"]) for v in curador.versoes()] == [1]
    curador.gravar([], 3)  # "Apagar todas": sempre guarda
    assert curador.versoes()[0]["medidas"] == [a, b, c]
    curador.gravar([a], 4)
    curador.gravar([a, b], 5, guardar_anterior=True)  # a tela voltou a uma versao
    assert [len(v["medidas"]) for v in curador.versoes()] == [1, 3, 1]
    monkeypatch.setattr(modulo, "INTERVALO", timedelta(0))
    monkeypatch.setattr(modulo, "MAX_VERSOES", 4)
    for i in range(6, 12):
        curador.gravar([medida(f"m-{n}") for n in range(i)], i)
    total = [len(v["medidas"]) for v in curador.versoes()]
    assert len(total) == 4 and total[0] == 10 and total[-1] == 1  # a mais nova e a mais antiga ficam


def test_apagar_a_conta_leva_as_medidas(client, criar_usuario, serie, db):
    p = Pessoa(client, criar_usuario(perfil=UserRole.curador))
    p.gravar([medida()], 0)
    p.gravar([], 1)
    ids = [i for (i,) in db.query(MedidasGuardadas.id).filter(MedidasGuardadas.usuario_id == p.id)]
    from sqlalchemy import delete, text
    try:
        # so para provar a regra do banco: a conta tem registros de auditoria, que ficam
        assert ids and db.query(MedidasVersao).filter(MedidasVersao.medidas_id.in_(ids)).count() == 1
        regras = db.execute(text("select confdeltype from pg_constraint where conrelid in ('medidas_guardadas'::regclass, 'medidas_versoes'::regclass) and contype = 'f'")).scalars().all()
        assert len(regras) == 2 and all(r in ("c", b"c") for r in regras)
        db.execute(delete(MedidasGuardadas).where(MedidasGuardadas.id.in_(ids)))
        db.commit()
        assert db.query(MedidasVersao).filter(MedidasVersao.medidas_id.in_(ids)).count() == 0
    finally:
        db.rollback()
    assert db.get(User, p.id)
