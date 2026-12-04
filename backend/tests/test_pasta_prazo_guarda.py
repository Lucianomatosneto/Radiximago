"""
PASTA PESSOAL - PRAZO DE GUARDA E EXCLUSAO DA CONTA (LGPD, 04/12/2026).

Criterios de aceite (Orthanc FALSO - nenhum dado real):
- cada item fica DIAS_GUARDAR_PASTA (1 ano) e a lista mostra quando sai;
- a limpeza diaria apaga so os vencidos: imagens no Orthanc e registro,
  com um registro de auditoria (sem dado pessoal);
- excluir a conta apaga a pasta inteira da pessoa (e so dela), mesmo com
  imagem que ja nao esta no Orthanc; a auditoria da exclusao diz quantos.
"""
from datetime import datetime, timedelta, timezone

import pytest

from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.pasta import DIAS_GUARDAR_PASTA, PastaItem, apagar_pasta_vencida
from app.modules.retencao import limpar_registros_vencidos
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.fixture()
def apagadas(monkeypatch):
    lista: list[str] = []

    def excluir(ident):
        if ident.startswith("sumiu"):
            raise RuntimeError("ja apagada")
        lista.append(ident)

    monkeypatch.setattr(orthanc_client, "excluir_instancia", excluir)
    return lista


@pytest.fixture()
def criar_item(db, criar_referencia):
    ref = criar_referencia()
    ref.study_instance_uid = "1.2.826.0.1.999"
    db.commit()
    criados: list[int] = []

    def criar(usuario, dias_atras=0, instancias=("a", "b"), serie=None):
        item = PastaItem(
            usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
            estudo_uid="9.9.9", serie_uid=serie or f"9.9.9.{len(criados) + 1}.{usuario.id}", numero_serie=9901 + len(criados),
            tipo="reformatacao", nome="", parametros={}, total_imagens=len(instancias), bytes=10,
            instancias_orthanc=[f"{i}-{len(criados)}" for i in instancias],
        )
        db.add(item)
        db.commit()
        item.criado_em = datetime.now(timezone.utc) - timedelta(days=dias_atras)
        db.commit()
        criados.append(item.id)
        return item

    yield criar
    db.query(PastaItem).filter(PastaItem.id.in_(criados)).delete(synchronize_session=False)
    db.commit()


def test_lista_mostra_quando_cada_item_sai(client, criar_usuario, criar_item):
    pessoa = criar_usuario(perfil=UserRole.estudante)
    item = criar_item(pessoa, dias_atras=10)
    lista = client.get("/pasta?estudo=9.9.9", headers=cabecalho_auth(obter_token(client, pessoa.email))).json()
    assert lista["dias_guarda"] == DIAS_GUARDAR_PASTA == 365
    sai = datetime.fromisoformat(lista["itens"][0]["expira_em"])
    assert abs((sai - (item.criado_em + timedelta(days=365))).total_seconds()) < 1


def test_limpeza_diaria_apaga_so_os_vencidos(db, criar_usuario, criar_item, apagadas):
    pessoa = criar_usuario(perfil=UserRole.estudante)
    novo = criar_item(pessoa, dias_atras=364)
    velho = criar_item(pessoa, dias_atras=366, instancias=("x", "sumiu"))
    velho_id, novo_id = velho.id, novo.id
    resultado = limpar_registros_vencidos()
    assert resultado["pasta_pessoal"] == 1
    db.expire_all()
    assert db.get(PastaItem, velho_id) is None and db.get(PastaItem, novo_id) is not None
    assert apagadas == ["x-1"]  # "sumiu" ja nao estava no Orthanc: nao impede
    log = db.query(AuditLog).filter(AuditLog.acao == "pasta_itens_vencidos").order_by(AuditLog.id.desc()).first()
    assert log.usuario_id is None and "1 itens" in log.detalhes and "365 dias" in log.detalhes
    # nada vencido: nada apagado, sem registro novo
    antes = db.query(AuditLog).filter(AuditLog.acao == "pasta_itens_vencidos").count()
    assert limpar_registros_vencidos()["pasta_pessoal"] == 0
    assert db.query(AuditLog).filter(AuditLog.acao == "pasta_itens_vencidos").count() == antes
    # com uma data de referencia la na frente, o novo tambem vence
    assert apagar_pasta_vencida(db, datetime.now(timezone.utc) + timedelta(days=5)) == 1
    db.commit()


def test_excluir_a_conta_apaga_a_pasta_da_pessoa(client, db, criar_usuario, criar_item, apagadas):
    admin = criar_usuario(perfil=UserRole.administrador)
    criar_usuario(perfil=UserRole.administrador)  # outro admin ativo
    pessoa = criar_usuario(perfil=UserRole.professor)
    outra = criar_usuario(perfil=UserRole.estudante)
    a = criar_item(pessoa, instancias=("p", "sumiu"))
    b = criar_item(pessoa, instancias=("q",))
    c = criar_item(outra, instancias=("r",))
    ids = (a.id, b.id, c.id)
    r = client.delete(f"/users/{pessoa.id}", headers=cabecalho_auth(obter_token(client, admin.email)))
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(PastaItem, ids[0]) is None and db.get(PastaItem, ids[1]) is None
    assert db.get(PastaItem, ids[2]) is not None  # a pasta de outra pessoa fica
    assert sorted(apagadas) == ["p-0", "q-1"]
    log = db.query(AuditLog).filter(AuditLog.acao == "exclusao_usuario", AuditLog.entidade_id == pessoa.id).one()
    assert "Pasta pessoal apagada: 2 itens, 3 imagens." in log.detalhes
    # conta sem pasta: o registro nao fala da pasta
    sem = criar_usuario(perfil=UserRole.estudante)
    client.delete(f"/users/{sem.id}", headers=cabecalho_auth(obter_token(client, admin.email)))
    assert "Pasta" not in db.query(AuditLog).filter(AuditLog.acao == "exclusao_usuario", AuditLog.entidade_id == sem.id).one().detalhes
