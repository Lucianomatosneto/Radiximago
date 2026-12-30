"""
RDX-261 (30/12/2026): desistir de um rascunho ja salvo.

O que a voz preenche fica guardado na hora, e nao havia como voltar atras sem descartar a
imagem. Desistir apaga so o rascunho que e inteiro da propria pessoa; com trabalho de outra
pessoa, uma decisao anterior ou algo ligado a ficha, recusa e diz por que.
"""

import threading

import pytest
from sqlalchemy import event, func

from app.core.database import engine
from app.main import app
from app.modules.achados import Achado, ErroTecnico
from app.modules.audit_logs import AuditLog
from app.modules.curations import Curation, CurationHistory, StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.users import UserRole
from app.modules.vocabulario import CurationTermo, TermoVocabulario
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _nova

RASCUNHO = {
    "tipo_radiografia": "periapical", "descricao_didatica": "Do ditado.", "erros_tecnicos": ["alongamento"],
    "achados": [{"tipo": "lesao_periapical", "dentes": [36], "marcacoes": []}],
}


@pytest.fixture
def cab(client, criar_usuario):
    def _cab(perfil=UserRole.curador):
        app.state.limiter.reset()  # muitas contas no mesmo teste
        return cabecalho_auth(obter_token(client, criar_usuario(perfil=perfil).email))

    return _cab


@pytest.fixture(autouse=True)
def limpar(db, criar_referencia, criar_usuario):
    """as fichas que ficaram (de proposito) saem antes de a suite apagar as imagens e as contas"""
    ultima = db.query(func.coalesce(func.max(Curation.id), 0)).scalar()
    yield
    db.rollback()
    for modelo in (SegmentacaoCuradoria, Achado, ErroTecnico, CurationTermo, CurationHistory):
        db.query(modelo).filter(modelo.curation_id > ultima).delete()
    db.query(Curation).filter(Curation.id > ultima).delete()
    db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado.like("termo do teste %")).delete()
    db.commit()


def abrir(client, h, referencia_id) -> int:
    r = client.post(f"/curation/{referencia_id}", headers=h, json={})
    assert r.status_code in (200, 201), r.text
    return r.json()["curation_id"]


def rascunho(client, h, referencia_id) -> int:
    ficha_id = abrir(client, h, referencia_id)
    r = client.patch(f"/curation/{ficha_id}", headers=h, json=RASCUNHO)
    assert r.status_code == 200, r.text
    return ficha_id


def desistir(client, h, ficha_id):
    return client.post(f"/curation/{ficha_id}/desistir", headers=h)


def ficou(db, ficha_id) -> bool:
    db.expire_all()
    ficha = db.get(Curation, ficha_id)
    return ficha is not None and ficha.descricao_didatica == "Do ditado."


def test_apaga_o_rascunho_inteiro_e_a_imagem_volta_para_a_fila(client, db, cab, criar_referencia):
    h, ref = cab(), criar_referencia()
    ficha_id = rascunho(client, h, ref.id)
    termo = TermoVocabulario(termo=f"Termo do teste {ficha_id}", termo_normalizado=f"termo do teste {ficha_id}")
    db.add(termo)
    db.flush()
    db.add(CurationTermo(curation_id=ficha_id, termo_id=termo.id))
    db.commit()
    tabelas = (Achado, ErroTecnico, CurationTermo, CurationHistory)
    assert all(db.query(m).filter(m.curation_id == ficha_id).count() for m in tabelas)

    assert desistir(client, h, ficha_id).status_code == 204
    db.expire_all()
    assert db.get(Curation, ficha_id) is None
    assert not any(db.query(m).filter(m.curation_id == ficha_id).count() for m in tabelas)
    registro = db.query(AuditLog).filter(AuditLog.acao == "rascunho_desistido", AuditLog.entidade_id == ficha_id).one()
    assert "Do ditado" not in registro.detalhes
    assert db.get(OrthancReference, ref.id).ativo
    # outra pessoa ja pode abrir, com a ficha em branco
    outra = cab()
    nova = abrir(client, outra, ref.id)
    assert nova != ficha_id
    assert client.get(f"/curation/{nova}", headers=outra).json()["descricao_didatica"] is None
    assert desistir(client, h, ficha_id).status_code == 404  # clique repetido


def test_ficha_de_outra_pessoa_nem_o_administrador_apaga(client, db, cab, criar_referencia):
    ficha_id = rascunho(client, cab(), criar_referencia().id)
    for perfil in (UserRole.curador, UserRole.administrador):
        r = desistir(client, cab(perfil), ficha_id)
        assert r.status_code == 409 and "Só quem está fazendo o rascunho" in r.json()["detail"]
    for perfil in (UserRole.estudante, UserRole.suporte):
        assert desistir(client, cab(perfil), ficha_id).status_code == 403
    assert desistir(client, cab(UserRole.professor), ficha_id).status_code == 404
    assert client.post(f"/curation/{ficha_id}/desistir").status_code == 401
    assert ficou(db, ficha_id)


@pytest.mark.parametrize("status", [StatusCuradoria.APROVADA, StatusCuradoria.DESCARTADA, StatusCuradoria.SEGUNDA_OPINIAO])
def test_depois_de_uma_decisao_nao_apaga(client, db, cab, criar_referencia, status):
    h = cab()
    ficha_id = rascunho(client, h, criar_referencia().id)
    db.query(Curation).filter(Curation.id == ficha_id).update({"status": status.value})
    db.commit()
    assert desistir(client, h, ficha_id).status_code == 409
    assert ficou(db, ficha_id)


def test_ficha_ja_aprovada_e_reaberta_para_corrigir_nao_e_rascunho(client, db, cab, criar_referencia):
    h = cab()
    ficha_id = rascunho(client, h, criar_referencia().id)
    db.query(Curation).filter(Curation.id == ficha_id).update({"status": StatusCuradoria.APROVADA.value})
    db.commit()
    assert client.post(f"/curation/{ficha_id}/reabrir", headers=h).status_code == 200
    r = desistir(client, h, ficha_id)
    assert r.status_code == 409 and "já passou por uma decisão" in r.json()["detail"]
    assert ficou(db, ficha_id)


def test_com_trabalho_de_outra_pessoa_nao_apaga(client, db, cab, criar_usuario, criar_referencia):
    h = cab()
    ficha_id = rascunho(client, h, criar_referencia().id)
    outro = criar_usuario(perfil=UserRole.curador)
    db.add(CurationHistory(curation_id=ficha_id, usuario_id=outro.id, acao="edicao", status_anterior="em_analise", status_novo="em_analise"))
    db.commit()
    r = desistir(client, h, ficha_id)
    assert r.status_code == 409 and "Outra pessoa" in r.json()["detail"]
    assert ficou(db, ficha_id)


def test_com_pintura_nao_apaga(client, db, cab, criar_referencia):
    h = cab()
    ficha_id = rascunho(client, h, criar_referencia().id)
    r = client.post(f"/segmentacoes/ficha/{ficha_id}", headers=h, json=_nova())
    assert r.status_code in (200, 201), r.text
    r = desistir(client, h, ficha_id)
    assert r.status_code == 409 and "pintura" in r.json()["detail"]
    assert ficou(db, ficha_id)


def test_professor_desiste_do_proprio_e_o_curador_nao_apaga_o_dele(client, db, criar_usuario, criar_referencia):
    professor, curador = criar_usuario(perfil=UserRole.professor), criar_usuario(perfil=UserRole.curador)
    hp, hc = (cabecalho_auth(obter_token(client, u.email)) for u in (professor, curador))

    def do_professor() -> int:
        ref = criar_referencia()
        ref.enviado_por_id = professor.id
        db.commit()
        return rascunho(client, hp, ref.id)

    primeiro = do_professor()
    assert desistir(client, hc, primeiro).status_code == 404  # o curador nem ve
    assert desistir(client, hp, primeiro).status_code == 204
    db.expire_all()
    assert db.get(Curation, primeiro) is None

    segundo = do_professor()
    assert client.post(f"/curation/{segundo}/enviar-sugestao", headers=hp).status_code == 200
    assert desistir(client, hp, segundo).status_code == 409  # ja enviada
    assert abrir(client, hc, db.get(Curation, segundo).orthanc_reference_id) == segundo  # o curador assume
    r = desistir(client, hc, segundo)
    assert r.status_code == 409 and "professor" in r.json()["detail"]
    assert ficou(db, segundo)


def test_salvar_que_chega_enquanto_apaga_nao_da_erro_500(client, db, cab, criar_referencia):
    h = cab()
    ficha_id = rascunho(client, h, criar_referencia().id)
    respostas: list = []

    def salvar():
        try:
            respostas.append(client.patch(f"/curation/{ficha_id}", headers=h, json={"descricao_didatica": "Tarde."}).status_code)
        except Exception as erro:
            respostas.append(erro)

    fio = threading.Thread(target=salvar)

    def antes_de_confirmar(_conexao):
        if not fio.ident:
            fio.start()
            fio.join(1.5)  # espera pela trava da ficha

    event.listen(engine, "commit", antes_de_confirmar)
    try:
        resposta = desistir(client, h, ficha_id)
    finally:
        event.remove(engine, "commit", antes_de_confirmar)
    fio.join(20)
    assert resposta.status_code == 204
    assert respostas == [404], respostas
