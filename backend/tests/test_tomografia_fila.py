"""
Tomografia como UM item na fila de curadoria (Parte B, 18/11/2026).

Com os UIDs fixos (Parte A), os cortes de uma tomografia ficam no mesmo
exame. Aqui: o exame entra na fila uma vez so (o primeiro corte), a ficha
vale para todos os cortes, o aviso de texto considera o exame inteiro e o
recorte de moldura nao e aplicado a cortes. Radiografias nao mudam.
Sem rede, sem Orthanc real e sem imagem real.
"""
import uuid

import pytest

from app.modules import orthanc_client
from app.modules.curations import Curation, CurationHistory
from app.modules.orthanc_references import DestinoImagem, OrthancReference, texto_do_exame
from app.modules.substituir_instancia import e_corte_de_volume
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


# --- o que e corte de volume --------------------------------------------------------

@pytest.mark.parametrize("tags,esperado", [
    ({"Modality": "CT"}, True),
    ({"Modality": "MR"}, True),
    ({"Modality": "", "ImagePositionPatient": "0\\0\\1"}, True),
    ({"Modality": "IO"}, False),
    ({"Modality": "IO", "ImagePositionPatient": "0\\0\\1"}, False),  # serie de periapicais
    ({"Modality": "PX"}, False),
    ({"Modality": "OT"}, False),
    ({}, False),
])
def test_corte_de_volume_pela_modalidade(tags, esperado):
    assert e_corte_de_volume(tags) is esperado


def test_corte_de_tomografia_nao_e_recortado(monkeypatch):
    """Recortar um corte mudaria o tamanho dele e desalinharia o volume."""
    class _Resposta:
        content = b"dicom-anonimizado"

        def raise_for_status(self):
            return None

    def recorte_proibido(arquivo):
        raise AssertionError("recorte de moldura chamado para um corte de tomografia")

    monkeypatch.setattr(orthanc_client, "obter_tags_simplificadas_instancia",
                        lambda oid: {"Modality": "CT", "StudyInstanceUID": "1.2.3"})
    monkeypatch.setattr(orthanc_client._client, "post", lambda url, json, timeout: _Resposta())
    monkeypatch.setattr("app.modules.geometria_imagem.recortar_moldura", recorte_proibido)
    monkeypatch.setattr("app.modules.texto_na_imagem.tarjar_texto", lambda a: (a, None))
    monkeypatch.setattr(orthanc_client, "enviar_instancia", lambda a: {"ID": "x"})
    _, _, recorte = orthanc_client.anonimizar_instancia("corte-1")
    assert recorte.situacao == "sem_borda"
    assert "volume" in recorte.detalhe


def test_radiografia_continua_sendo_recortada(monkeypatch):
    chamado = []

    class _Resposta:
        content = b"dicom-anonimizado"

        def raise_for_status(self):
            return None

    monkeypatch.setattr(orthanc_client, "obter_tags_simplificadas_instancia", lambda oid: {"Modality": "IO"})
    monkeypatch.setattr(orthanc_client._client, "post", lambda url, json, timeout: _Resposta())
    monkeypatch.setattr("app.modules.geometria_imagem.recortar_moldura", lambda a: chamado.append(1) or (a, None))
    monkeypatch.setattr("app.modules.texto_na_imagem.tarjar_texto", lambda a: (a, None))
    monkeypatch.setattr(orthanc_client, "enviar_instancia", lambda a: {"ID": "x"})
    orthanc_client.anonimizar_instancia("periapical")
    assert chamado == [1]


# --- aviso de texto do exame inteiro -------------------------------------------------

class _C:
    def __init__(self, situacao, regioes=None):
        self.texto_na_imagem, self.texto_regioes = situacao, regioes


def test_texto_do_exame_e_o_pior_caso_entre_os_cortes():
    assert texto_do_exame([_C("sem_texto"), _C("tarjado", 2), _C("tarjado", 1)]) == ("tarjado", 3)
    assert texto_do_exame([_C("sem_texto"), _C("nao_verificado")]) == ("nao_verificado", None)
    assert texto_do_exame([_C("sem_texto"), _C(None)]) == ("nao_verificado", None)
    assert texto_do_exame([_C("sem_texto"), _C("sem_texto")]) == ("sem_texto", None)
    assert texto_do_exame([_C("tarjado", 4)]) == ("tarjado", 4)  # radiografia: igual a antes


# --- fila de curadoria ---------------------------------------------------------------

@pytest.fixture()
def exame(db):
    """Uma tomografia de 3 cortes e uma periapical, prontos para a fila."""
    marca = uuid.uuid4().hex[:10]
    serie = f"serie-tc-{marca}"
    refs = []
    for n in range(3):
        refs.append(OrthancReference(
            orthanc_id=f"tc-{marca}-{n}", study_instance_uid=f"2.25.{marca}", series_instance_uid=serie,
            sop_instance_uid=f"2.25.{marca}.{n}", resource_type="instance", em_volume=True,
            enquadramento="sem_borda", destino=DestinoImagem.FILA.value,
            texto_na_imagem="tarjado" if n == 2 else "sem_texto", texto_regioes=2 if n == 2 else 0,
        ))
    refs.append(OrthancReference(
        orthanc_id=f"rx-{marca}", study_instance_uid=f"2.25.rx{marca}", series_instance_uid=f"serie-rx-{marca}",
        sop_instance_uid=f"2.25.rx{marca}.1", resource_type="instance", enquadramento="sem_borda",
        destino=DestinoImagem.FILA.value, texto_na_imagem="sem_texto",
    ))
    db.add_all(refs)
    db.commit()
    yield refs
    db.rollback()
    ids = [r.id for r in refs]
    fichas = [c.id for c in db.query(Curation).filter(Curation.orthanc_reference_id.in_(ids)).all()]
    if fichas:
        db.query(CurationHistory).filter(CurationHistory.curation_id.in_(fichas)).delete(synchronize_session=False)
    db.query(Curation).filter(Curation.orthanc_reference_id.in_(ids)).delete(synchronize_session=False)
    db.query(OrthancReference).filter(OrthancReference.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def curador(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))


def _total(client, h):
    r = client.get("/curation/pending", params={"limit": 1}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()["total_pendentes"]


def test_tomografia_entra_na_fila_uma_vez_e_radiografia_continua_igual(client, curador, db, criar_usuario):
    h = curador
    antes = _total(client, h)
    refs = []
    marca = uuid.uuid4().hex[:10]
    for n in range(3):
        refs.append(OrthancReference(
            orthanc_id=f"tcf-{marca}-{n}", study_instance_uid=f"2.25.{marca}", series_instance_uid=f"s-{marca}",
            sop_instance_uid=f"2.25.{marca}.{n}", resource_type="instance", em_volume=True,
            enquadramento="sem_borda", destino=DestinoImagem.FILA.value))
    refs.append(OrthancReference(
        orthanc_id=f"rxf-{marca}", study_instance_uid=f"2.25.r{marca}", series_instance_uid=f"sr-{marca}",
        sop_instance_uid=f"2.25.r{marca}.1", resource_type="instance", enquadramento="sem_borda",
        destino=DestinoImagem.FILA.value))
    db.add_all(refs)
    db.commit()
    try:
        total = _total(client, h)
        assert total == antes + 2  # 3 cortes = 1 item; + 1 periapical
        r = client.get("/curation/pending", params={"skip": total - 2, "limit": 2}, headers=h)
        itens = {i["orthanc_reference_id"]: i for i in r.json()["itens"]}
        assert set(itens) == {refs[0].id, refs[3].id}  # o PRIMEIRO corte representa o exame
        assert itens[refs[0].id]["em_volume"] is True and itens[refs[0].id]["cortes"] == 3
        assert itens[refs[3].id]["em_volume"] is False and itens[refs[3].id]["cortes"] == 1
    finally:
        ids = [r.id for r in refs]
        db.query(OrthancReference).filter(OrthancReference.id.in_(ids)).delete(synchronize_session=False)
        db.commit()


def test_depois_da_ficha_nenhum_outro_corte_volta_para_a_fila(client, curador, exame):
    h = curador
    antes = _total(client, h)
    r = client.post(f"/curation/{exame[0].id}", json={"tipo_radiografia": "tomografia"}, headers=h)
    assert r.status_code in (200, 201), r.text
    # 23/11/2026: o exame fica na fila de quem abriu como "em andamento" (para
    # continuar); os OUTROS cortes continuam fora - o total nao muda
    assert _total(client, h) == antes


def test_abrir_por_outro_corte_devolve_a_mesma_ficha(client, curador, db, exame):
    # RDX-073: criava uma segunda ficha para a mesma tomografia
    abrir = lambda i: client.post(f"/curation/{exame[i].id}", json={"tipo_radiografia": "tomografia"}, headers=curador)  # noqa: E731
    antes = _total(client, curador)
    do_meio = abrir(1).json()
    assert do_meio["orthanc_reference_id"] == exame[0].id  # sem ficha: vale o corte que a fila mostra
    for i in (2, 0, 1):
        assert abrir(i).json()["curation_id"] == do_meio["curation_id"]
    assert db.query(Curation).filter(Curation.orthanc_reference_id.in_([r.id for r in exame])).count() == 1
    assert _total(client, curador) == antes
    # a radiografia ao lado continua com a ficha dela
    assert abrir(3).json()["orthanc_reference_id"] == exame[3].id


def test_ficha_antiga_em_corte_do_meio_e_a_que_vale(client, curador, db, exame):
    antiga = Curation(orthanc_reference_id=exame[1].id, modalidade="RX", tipo_radiografia="tomografia", status="em_analise")
    db.add(antiga)
    db.commit()
    for i in (0, 2):
        r = client.post(f"/curation/{exame[i].id}", json={}, headers=curador)
        assert r.status_code in (200, 201) and r.json()["curation_id"] == antiga.id, r.text
    # aprovada: qualquer corte recebe a mesma recusa de quem abre pelo corte dela
    antiga.status = "aprovada"
    db.commit()
    for i in range(3):
        r = client.post(f"/curation/{exame[i].id}", json={}, headers=curador)
        assert r.status_code == 409 and str(antiga.id) in r.json()["detail"]


@pytest.mark.parametrize("destino, acao, fica", [("pessoal", "enviar-sugestao", "fila"), ("fila", "guardar-para-mim", "pessoal")])
def test_professor_envia_ou_guarda_o_exame_inteiro(client, db, criar_usuario, exame, destino, acao, fica):
    """RDX-073: so o corte da ficha mudava de lugar, e abrir o corte seguinte criava outra ficha."""
    professor = criar_usuario(perfil=UserRole.professor)
    cortes = exame[:3]
    for ref in cortes:
        ref.enviado_por_id, ref.destino = professor.id, destino
    db.commit()
    h = cabecalho_auth(obter_token(client, professor.email))
    na_fila = lambda: [i["orthanc_reference_id"] for i in client.get("/curation/professor/fila", headers=h).json()["itens"]]  # noqa: E731
    assert na_fila() == [cortes[0].id]
    ficha = client.post(f"/curation/{cortes[0].id}", json={}, headers=h).json()["curation_id"]
    assert client.post(f"/curation/{ficha}/{acao}", headers=h).status_code == 200
    db.expire_all()
    assert {r.destino for r in cortes} == {fica}
    r = client.post(f"/curation/{cortes[1].id}", json={}, headers=h)
    if fica == "fila":
        assert r.status_code == 409 and str(ficha) in r.json()["detail"] and na_fila() == []
    else:
        assert r.json()["curation_id"] == ficha and na_fila() == [cortes[0].id]
    assert db.query(Curation).filter(Curation.orthanc_reference_id.in_([c.id for c in cortes])).count() == 1


def _do_professor(client, db, criar_usuario, cortes, destino):
    professor = criar_usuario(perfil=UserRole.professor)
    for ref in cortes:
        ref.enviado_por_id, ref.destino = professor.id, destino
    db.commit()
    h = cabecalho_auth(obter_token(client, professor.email))
    return h, lambda: [i["orthanc_reference_id"] for i in client.get("/curation/professor/fila", headers=h).json()["itens"]]


def test_enviar_nao_leva_o_corte_que_outra_pessoa_guardou_para_si(client, db, criar_usuario, exame):
    aluno = criar_usuario(perfil=UserRole.estudante)
    exame[0].enviado_por_id, exame[0].destino = aluno.id, "pessoal"
    h, na_fila = _do_professor(client, db, criar_usuario, exame[1:3], "pessoal")
    assert na_fila() == [exame[1].id]  # o 1o corte e de outra pessoa: a tomografia nao some da lista
    ficha = client.post(f"/curation/{exame[1].id}", json={}, headers=h).json()["curation_id"]
    assert client.post(f"/curation/{ficha}/enviar-sugestao", headers=h).status_code == 200
    db.expire_all()
    assert [r.destino for r in exame[:3]] == ["pessoal", "fila", "fila"]


def test_guardar_nao_tira_da_fila_o_exame_de_um_curador(client, curador, db, criar_usuario, exame):
    do_curador = client.post(f"/curation/{exame[0].id}", json={}, headers=curador).json()["curation_id"]
    h, _ = _do_professor(client, db, criar_usuario, [exame[2]], "fila")
    antes = _total(client, curador)
    ficha = client.post(f"/curation/{exame[2].id}", json={}, headers=h).json()["curation_id"]
    assert client.post(f"/curation/{ficha}/guardar-para-mim", headers=h).status_code == 200
    db.expire_all()
    assert [r.destino for r in exame[:3]] == ["fila", "fila", "pessoal"]
    assert _total(client, curador) == antes
    assert client.post(f"/curation/{exame[0].id}", json={}, headers=curador).json()["curation_id"] == do_curador


def test_lista_do_professor_com_corte_inativo_ou_rascunho_repetido(client, db, criar_usuario, exame):
    h, na_fila = _do_professor(client, db, criar_usuario, exame[:3], "pessoal")
    exame[0].ativo = False
    db.commit()
    assert na_fila() == [exame[1].id]
    # de antes desta mudanca: um corte ja enviado e outro com rascunho. O rascunho continua a mao
    exame[0].ativo = True
    db.commit()
    ficha = client.post(f"/curation/{exame[0].id}", json={}, headers=h).json()["curation_id"]
    client.post(f"/curation/{ficha}/enviar-sugestao", headers=h)
    assert na_fila() == []
    rascunho = Curation(orthanc_reference_id=exame[1].id, modalidade="RX", tipo_radiografia="tomografia", status="em_analise",
                        sugerida_por_id=db.get(Curation, ficha).sugerida_por_id)
    db.add(rascunho)
    db.commit()
    assert na_fila() == [exame[1].id]


@pytest.mark.parametrize("situacao", ["em_analise", "aprovada", "descartada"])
def test_fichas_repetidas_de_antes_o_corte_aberto_fica_com_a_dele(client, curador, db, exame, situacao):
    antiga = Curation(orthanc_reference_id=exame[1].id, modalidade="RX", tipo_radiografia="tomografia", status=situacao)
    db.add(antiga)
    db.flush()
    da_fila = Curation(orthanc_reference_id=exame[0].id, modalidade="RX", tipo_radiografia="tomografia", status="em_analise")
    db.add(da_fila)
    db.commit()
    abrir = lambda i: client.post(f"/curation/{exame[i].id}", json={}, headers=curador)  # noqa: E731
    assert abrir(0).json()["curation_id"] == da_fila.id
    # corte sem ficha: a que ainda pode ser editada
    assert abrir(2).json()["curation_id"] == (antiga.id if situacao == "em_analise" else da_fila.id)


def test_corte_desativado_ou_de_outra_pessoa_nao_conta(client, db, criar_usuario, curador, exame):
    # o 1o corte saiu do sistema: a ficha nasce no seguinte
    exame[0].ativo = False
    professor = criar_usuario(perfil=UserRole.professor)
    exame[2].enviado_por_id = professor.id
    db.commit()
    h = cabecalho_auth(obter_token(client, professor.email))
    assert client.post(f"/curation/{exame[1].id}", json={}, headers=h).status_code == 404  # nao e dele
    r = client.post(f"/curation/{exame[2].id}", json={}, headers=h)
    assert r.status_code in (200, 201) and r.json()["orthanc_reference_id"] == exame[2].id, r.text


def test_ficha_do_exame_mostra_cortes_e_aviso_de_todos_os_cortes(client, curador, exame):
    h = curador
    ficha = client.post(f"/curation/{exame[0].id}", json={"tipo_radiografia": "tomografia"}, headers=h).json()
    dados = client.get(f"/curation/{ficha['curation_id']}", headers=h).json()
    assert dados["em_volume"] is True
    assert dados["cortes"] == 3
    # o corte 3 foi tarjado: o aviso aparece mesmo abrindo pelo corte 1
    assert dados["texto_na_imagem"] == "tarjado" and dados["texto_regioes"] == 2


def test_ficha_de_radiografia_continua_igual(client, curador, exame):
    h = curador
    ficha = client.post(f"/curation/{exame[3].id}", json={"tipo_radiografia": "periapical"}, headers=h).json()
    dados = client.get(f"/curation/{ficha['curation_id']}", headers=h).json()
    assert dados["em_volume"] is False and dados["cortes"] == 1
    assert dados["texto_na_imagem"] == "sem_texto"


# --- telas de listagem e contagens (18/11/2026) ------------------------------------

@pytest.fixture()
def admin(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.administrador).email))


def test_imagens_recebidas_mostram_o_exame_uma_vez(client, admin, exame):
    r = client.get("/images/", headers=admin)
    assert r.status_code == 200, r.text
    ids = {i["id"]: i for i in r.json()}
    assert exame[0].id in ids and exame[1].id not in ids and exame[2].id not in ids
    assert ids[exame[0].id]["cortes"] == 3 and ids[exame[0].id]["em_volume"] is True
    assert ids[exame[3].id]["cortes"] == 1


def test_contagem_dos_paineis_conta_o_exame_uma_vez(db, exame):
    from app.modules.admin_router import contar_imagens_por_situacao

    com = contar_imagens_por_situacao(db)["total"]
    for r in exame:
        r.ativo = False
    db.commit()
    sem = contar_imagens_por_situacao(db)["total"]
    assert com - sem == 2  # 1 tomografia + 1 periapical


def test_desativar_o_exame_desativa_todos_os_cortes(client, admin, db, exame):
    r = client.patch(f"/images/{exame[0].id}/deactivate", headers=admin)
    assert r.status_code == 200, r.text
    for corte in exame[:3]:
        db.refresh(corte)
        assert corte.ativo is False
    db.refresh(exame[3])
    assert exame[3].ativo is True  # a periapical nao e tocada


def test_minhas_imagens_e_retirar_valem_para_o_exame(client, criar_usuario, db, exame):
    dono = criar_usuario(perfil=UserRole.estudante)
    h = cabecalho_auth(obter_token(client, dono.email))
    for corte in exame[:3]:
        corte.enviado_por_id, corte.destino = dono.id, DestinoImagem.PESSOAL.value
    db.commit()
    itens = client.get("/envios/meus", headers=h).json()["itens"]
    assert [i["id"] for i in itens] == [exame[0].id]
    assert itens[0]["cortes"] == 3
    assert client.delete(f"/envios/{exame[0].id}", headers=h).status_code == 200
    for corte in exame[:3]:
        db.refresh(corte)
        assert corte.ativo is False
