"""
RDX-185: a auditoria e uma fila unica (o lacre encadeado prende a fila ate o commit).
Quem a grava antes do resto pode travar com outra pessoa, e o banco derruba uma das
duas com erro 500. app/modules/audit_logs.py grava os registros sempre por ultimo.
"""

import threading
import uuid

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import DBAPIError

from app.core.database import SessionLocal, engine
from app.modules import substituir_instancia
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.users import UserRole
from tests.test_geometria_imagem import _dicom, _radiografia
from tests.test_girar_imagem import _token, orthanc  # noqa: F401 (fixture)


def _acoes(db, marca):
    return [a for (a,) in db.query(AuditLog.acao).filter(AuditLog.detalhes == marca).order_by(AuditLog.id)]


@pytest.fixture
def ordem():
    """cada transacao, na ordem: 'auditoria' ou a tabela gravada"""
    transacoes: list[list[str]] = [[]]

    def anotar(_conexao, _cursor, sql, *_):
        partes = sql.lower().split()
        if partes[0] in ("insert", "update", "delete"):
            tabela = partes[1] if partes[0] == "update" else partes[2]
            transacoes[-1].append("auditoria" if tabela == "audit_logs" else tabela)

    def fim(_conexao):
        transacoes.append([])

    event.listen(engine, "before_cursor_execute", anotar)
    event.listen(engine, "commit", fim)
    yield transacoes
    event.remove(engine, "before_cursor_execute", anotar)
    event.remove(engine, "commit", fim)


def test_girar_e_triar_ao_mesmo_tempo_terminam_os_dois(client, db, criar_usuario, criar_referencia, orthanc, monkeypatch):  # noqa: F811
    ref = criar_referencia()
    orthanc.guardar(ref.orthanc_id, _dicom(_radiografia(40, 60)))
    h = _token(client, criar_usuario)
    enviar = substituir_instancia.orthanc_client.enviar_instancia
    respostas: dict[str, object] = {}
    girando, continuar = threading.Event(), threading.Event()

    def enviar_devagar(conteudo):  # aqui o giro ja prendeu a imagem e ainda nao gravou a auditoria
        girando.set()
        continuar.wait(20)
        return enviar(conteudo)

    monkeypatch.setattr(substituir_instancia.orthanc_client, "enviar_instancia", enviar_devagar)

    def pedir(nome, url, corpo):
        try:
            respostas[nome] = client.post(url, json=corpo, headers=h).status_code
        except Exception as erro:  # o cliente de teste repassa o erro 500 como excecao
            respostas[nome] = f"{type(erro).__name__}: {str(erro)[:150]}"

    giro = threading.Thread(target=pedir, args=("giro", f"/curation/imagem/{ref.id}/girar", {"graus": 90}))
    giro.start()
    assert girando.wait(20)
    triagem = threading.Thread(target=pedir, args=("triagem", "/curation/triagem", {"orthanc_reference_ids": [ref.id], "tipo": "periapical"}))
    triagem.start()
    with engine.connect() as conexao:  # a triagem precisa estar mesmo esperando a imagem
        for _ in range(100):
            if conexao.execute(text("select count(*) from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()")).scalar():
                break
            conexao.rollback()
            triagem.join(0.1)
        else:
            continuar.set()
            pytest.fail("a triagem nao chegou a esperar o giro")
    continuar.set()
    giro.join(30)
    triagem.join(30)
    assert respostas == {"giro": 200, "triagem": 200}
    db.expire_all()
    ref = db.get(OrthancReference, ref.id)
    assert (ref.giro_graus, ref.tipo_preliminar) == (90, "periapical")


def test_nas_rotas_nada_e_gravado_depois_da_auditoria(client, criar_usuario, criar_ficha, criar_referencia, ordem):
    ficha, ref = criar_ficha(status=StatusCuradoria.EM_ANALISE.value), criar_referencia()
    h = _token(client, criar_usuario, UserRole.administrador)  # entrar e aceitar os termos ja passa por aqui
    pedidos = [
        client.post("/curation/triagem", json={"orthanc_reference_ids": [ref.id], "tipo": "oclusal"}, headers=h),
        client.patch(f"/curation/{ficha.id}", json={"descricao_didatica": "texto de teste"}, headers=h),
        client.patch(f"/images/{ref.id}/deactivate", headers=h),
    ]
    assert [r.status_code for r in pedidos] == [200] * 3, [r.text[:200] for r in pedidos]
    com_auditoria = [t for t in ordem if "auditoria" in t]
    assert len([t for t in com_auditoria if set(t) != {"auditoria"}]) >= 5
    for transacao in com_auditoria:
        assert set(transacao[transacao.index("auditoria"):]) == {"auditoria"}, transacao


def test_registros_saem_na_ordem_e_so_no_commit():
    marca = f"rdx-185 {uuid.uuid4()}"  # a auditoria nao pode ser apagada: cada rodada usa a sua
    with SessionLocal() as db:
        db.add(AuditLog(acao="a", detalhes=marca))
        db.flush()
        db.add_all([AuditLog(acao="b", detalhes=marca), AuditLog(acao="c", detalhes=marca)])
        db.flush()
        assert _acoes(db, marca) == []
        db.commit()
        assert _acoes(db, marca)[-3:] == ["a", "b", "c"]
        total = len(_acoes(db, marca))
        db.commit()  # nao repete
        assert len(_acoes(db, marca)) == total


@pytest.mark.parametrize("desfazer", ["rollback", "close"])
def test_acao_desfeita_nao_deixa_registro_para_a_seguinte(desfazer):
    marca = f"rdx-185 {desfazer}"
    with SessionLocal() as db:
        db.add(AuditLog(acao="desfeita", detalhes=marca))
        db.flush()
        getattr(db, desfazer)()
        db.add(AuditLog(acao="seguinte", detalhes=marca))
        db.commit()
        assert set(_acoes(db, marca)) == {"seguinte"}


def test_se_a_auditoria_falha_a_acao_tambem_falha(db, criar_referencia):
    ref = criar_referencia()
    with SessionLocal() as outra:
        outra.get(OrthancReference, ref.id).ativo = False
        outra.add(AuditLog(acao="x" * 200, detalhes="nao cabe na coluna"))
        with pytest.raises(DBAPIError):
            outra.commit()
        outra.rollback()
        outra.commit()  # a sessao continua servindo, sem o registro que falhou
    db.expire_all()
    assert db.get(OrthancReference, ref.id).ativo is True
    with SessionLocal() as outra:
        outra.get(OrthancReference, ref.id).ativo = True
        outra.add(AuditLog(acao="depois_da_falha", detalhes="rdx-185 falha"))
        outra.commit()
        assert "depois_da_falha" in _acoes(outra, "rdx-185 falha")
