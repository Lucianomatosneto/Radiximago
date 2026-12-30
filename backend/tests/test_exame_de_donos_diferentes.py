"""
RDX-184: a mesma tomografia pode ter cortes enviados por pessoas diferentes.
Cada acao alcanca so os cortes que a pessoa pode mudar, e o corte de outra
pessoa nao esconde o exame de quem deve ve-lo. Dados sinteticos, sem Orthanc.
"""
import uuid

import pytest

from app.modules.admin_router import contar_imagens_por_situacao
from app.modules import dados_paciente as dp
from app.modules.curations import Curation, CurationHistory
from app.modules.orthanc_references import OrthancReference
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.fixture()
def serie(db):
    """serie((dono, destino, campos), ...) -> cortes da mesma tomografia, na ordem de chegada."""
    ids: list[int] = []

    def _nova(*cortes):
        m = uuid.uuid4().hex[:12]
        refs = [OrthancReference(
            orthanc_id=f"donos-{m}-{n}", study_instance_uid=f"2.25.{m}", series_instance_uid=f"serie-{m}",
            resource_type="instance", em_volume=True, enquadramento="sem_borda", texto_na_imagem="sem_texto",
            enviado_por_id=dono.id if dono else None, destino=destino, **campos,
        ) for n, (dono, destino, campos) in enumerate(cortes)]
        for ref in refs:   # um por vez: a ordem de chegada e a do id
            db.add(ref)
            db.commit()
            ids.append(ref.id)
        return refs

    yield _nova
    db.rollback()
    fichas = [i for (i,) in db.query(Curation.id).filter(Curation.orthanc_reference_id.in_(ids))]
    db.query(CurationHistory).filter(CurationHistory.curation_id.in_(fichas)).delete(synchronize_session=False)
    db.query(Curation).filter(Curation.id.in_(fichas)).delete(synchronize_session=False)
    db.query(dp.DadosPacienteEnvio).filter(dp.DadosPacienteEnvio.orthanc_reference_id.in_(ids)).delete(
        synchronize_session=False)
    db.query(OrthancReference).filter(OrthancReference.id.in_(ids)).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def pessoa(client, criar_usuario):
    def _nova(perfil):
        client.app.state.limiter.reset()
        u = criar_usuario(perfil=perfil)
        u.cab = cabecalho_auth(obter_token(client, u.email))
        return u
    return _nova


def _estado(db, refs):
    db.expire_all()
    return [(r.destino, r.ativo) for r in refs]


def _na_fila(client, curador, refs):
    r = client.get("/curation/pending", params={"limit": 200}, headers=curador.cab)
    assert r.status_code == 200, r.text
    ids = {x.id for x in refs}
    return [i["orthanc_reference_id"] for i in r.json()["itens"] if i["orthanc_reference_id"] in ids]


# --- o que cada acao alcanca -----------------------------------------------------

def test_retirar_tira_so_os_cortes_da_pessoa(client, pessoa, serie, db):
    a, b = pessoa(UserRole.professor), pessoa(UserRole.professor)
    refs = serie((a, "pessoal", {}), (a, "pessoal", {}), (a, "fila", {}), (b, "pessoal", {}), (b, "fila", {}))
    r = client.delete(f"/envios/{refs[0].id}", headers=a.cab)
    assert r.status_code == 200, r.text
    # o corte da propria pessoa que ja esta na fila tambem nao pode ser retirado por aqui
    assert [ativo for _, ativo in _estado(db, refs)] == [False, False, True, True, True]


def test_pedir_analise_leva_so_os_cortes_da_pessoa(client, pessoa, serie, db):
    a, b, analista = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.curador)
    refs = serie((a, "pessoal", {}), (b, "pessoal", {}), (a, "pessoal", {}), (a, "fila", {}))
    r = client.post(f"/envios/{refs[0].id}/analise", headers=a.cab, json={"analista_id": analista.id})
    assert r.status_code == 200, r.text
    assert [d for d, _ in _estado(db, refs)] == ["analise", "pessoal", "analise", "fila"]
    assert refs[1].analise_destinatario_id is None


@pytest.mark.parametrize("acao,destino", [("fila", "fila"), ("devolver", "pessoal")])
def test_decidir_alcanca_so_o_pedido_decidido(client, pessoa, serie, db, acao, destino):
    a, b = pessoa(UserRole.professor), pessoa(UserRole.professor)
    analista, outro = pessoa(UserRole.curador), pessoa(UserRole.curador)
    com = {"analise_destinatario_id": analista.id}
    refs = serie((a, "analise", com), (a, "analise", com), (b, "pessoal", {}), (b, "analise", com),
                 (b, "analise", {"analise_destinatario_id": outro.id}))
    r = client.post(f"/envios/{refs[0].id}/decidir", headers=analista.cab, json={"acao": acao, "nota": "recado"})
    assert r.status_code == 200, r.text
    assert [d for d, _ in _estado(db, refs)] == [destino, destino, "pessoal", "analise", "analise"]
    assert refs[2].devolucao_nota is None and refs[3].devolucao_nota is None


def test_administrador_continua_mudando_o_exame_inteiro(client, pessoa, serie, db):
    a, b, adm = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.administrador)
    refs = serie((a, "fila", {}), (b, "pessoal", {}))
    assert client.patch(f"/images/{refs[0].id}/deactivate", headers=adm.cab).status_code == 200
    assert [ativo for _, ativo in _estado(db, refs)] == [False, False]


# --- o corte alheio nao esconde o exame ------------------------------------------

def test_cada_pessoa_ve_o_exame_nas_proprias_listas(client, pessoa, serie):
    a, b, analista = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.curador)
    com = {"analise_destinatario_id": analista.id}
    refs = serie((a, "pessoal", {}), (a, "analise", com), (a, "analise", com), (b, "analise", com), (b, "analise", com))
    ids = {r.id for r in refs}

    def lista(rota, quem):
        r = client.get(rota, headers=quem.cab)
        assert r.status_code == 200, r.text
        itens = r.json()["itens"] if isinstance(r.json(), dict) else r.json()
        return [i["id"] for i in itens if i["id"] in ids]

    assert lista("/envios/meus", a) == [refs[0].id]
    assert lista("/envios/meus", b) == [refs[3].id]
    assert sorted(lista("/envios/para-analisar", analista)) == [refs[1].id, refs[3].id]   # um por pedido
    assert lista("/images/", b) == [refs[3].id]
    assert lista("/images/", analista) == [refs[1].id]


def test_corte_pessoal_ou_retirado_de_outro_nao_tira_o_exame_da_fila(client, pessoa, serie, db):
    a, b, curador = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.curador)
    antes = contar_imagens_por_situacao(db)["por_situacao"]["sem_ficha"]
    refs = serie((a, "pessoal", {}), (a, "fila", {"ativo": False}), (b, "fila", {}), (b, "fila", {}))
    assert _na_fila(client, curador, refs) == [refs[2].id]
    db.rollback()
    assert contar_imagens_por_situacao(db)["por_situacao"]["sem_ficha"] == antes + 1   # o painel bate com a fila


def test_a_ficha_comecada_continua_na_fila_quando_chega_corte_anterior(client, pessoa, serie, db):
    """O outro dono coloca na fila um corte que chegou antes: o exame nao ganha segunda ficha."""
    a, b, curador = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.curador)
    refs = serie((a, "pessoal", {}), (b, "fila", {}), (b, "fila", {}))
    r = client.post(f"/curation/{refs[1].id}", headers=curador.cab, json={"tipo_radiografia": "tomografia"})
    assert r.status_code == 200, r.text
    refs[0].destino = "fila"
    db.commit()
    assert _na_fila(client, curador, refs) == [refs[1].id]
    # ficha encerrada: o exame sai da fila, e o corte anterior nao volta como exame novo
    ficha = db.get(Curation, r.json()["curation_id"])
    ficha.status = "descartada"
    db.commit()
    assert _na_fila(client, curador, refs) == []


# --- rascunho do professor -------------------------------------------------------

def test_curador_nao_assume_rascunho_que_o_professor_nao_enviou(client, pessoa, serie, db):
    prof, curador = pessoa(UserRole.professor), pessoa(UserRole.curador)
    (ref,) = serie((prof, "fila", {}))
    cid = client.post(f"/curation/{ref.id}", headers=prof.cab, json={"tipo_radiografia": "tomografia"}).json()["curation_id"]
    r = client.post(f"/curation/{ref.id}", headers=curador.cab, json={"tipo_radiografia": "tomografia"})
    assert r.status_code == 409, r.text
    db.expire_all()
    assert db.get(Curation, cid).curador_id is None
    # depois de enviada, o curador assume como sempre
    assert client.post(f"/curation/{cid}/enviar-sugestao", headers=prof.cab).status_code == 200
    r = client.post(f"/curation/{ref.id}", headers=curador.cab, json={"tipo_radiografia": "tomografia"})
    assert r.status_code == 200 and r.json()["curation_id"] == cid


def test_guardar_e_enviar_levam_o_exame_do_professor_e_so_ele(client, pessoa, serie, db):
    prof, outro, curador = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.curador)
    analise = {"analise_destinatario_id": curador.id}
    refs = serie((prof, "fila", {}), (prof, "fila", {}), (prof, "analise", analise), (outro, "pessoal", {}))
    cid = client.post(f"/curation/{refs[0].id}", headers=prof.cab, json={"tipo_radiografia": "tomografia"}).json()["curation_id"]
    assert _na_fila(client, curador, refs) == []
    assert client.post(f"/curation/{cid}/guardar-para-mim", headers=prof.cab).status_code == 200
    assert [d for d, _ in _estado(db, refs)] == ["pessoal", "pessoal", "analise", "pessoal"]
    assert _na_fila(client, curador, refs) == []   # guardado so para ele: nao reaparece por outro corte
    assert client.post(f"/curation/{cid}/enviar-sugestao", headers=prof.cab).status_code == 200
    assert [d for d, _ in _estado(db, refs)] == ["fila", "fila", "analise", "pessoal"]
    assert _na_fila(client, curador, refs) == [refs[0].id]


@pytest.mark.parametrize("situacao", ["em_analise", "aprovada"])
def test_guardar_nao_tira_da_fila_o_corte_que_ja_tem_outra_ficha(client, pessoa, serie, db, situacao):
    prof, curador = pessoa(UserRole.professor), pessoa(UserRole.curador)
    refs = serie((prof, "fila", {}), (prof, "fila", {}), (prof, "fila", {}))
    r = client.post(f"/curation/{refs[1].id}", headers=curador.cab, json={"tipo_radiografia": "tomografia"})
    db.get(Curation, r.json()["curation_id"]).status = situacao
    db.commit()
    cid = client.post(f"/curation/{refs[0].id}", headers=prof.cab, json={"tipo_radiografia": "tomografia"}).json()["curation_id"]
    assert client.post(f"/curation/{cid}/guardar-para-mim", headers=prof.cab).status_code == 200
    assert [d for d, _ in _estado(db, refs)] == ["pessoal", "fila", "pessoal"]


# --- dados do paciente informados no envio (RDX-190) ------------------------------

@pytest.mark.parametrize("caminho", ["sugestao", "analise", "retirada"])
def test_dados_do_envio_somem_em_todo_corte_que_mudou_e_so_neles(client, pessoa, serie, db, caminho):
    prof, outro, analista = pessoa(UserRole.professor), pessoa(UserRole.professor), pessoa(UserRole.curador)
    if caminho == "analise":
        meu = ("analise", {"analise_destinatario_id": analista.id})
    else:
        meu = ("pessoal", {})
    refs = serie((prof, *meu), (prof, *meu), (outro, "pessoal", {}))
    for ref in refs:
        db.add(dp.DadosPacienteEnvio(
            orthanc_reference_id=ref.id, enviado_por_id=ref.enviado_por_id, criado_em=dp.agora(), atualizado_em=dp.agora(),
            identificacao_cifrada=dp.cifrar_identificacao({"nome": "Paciente Sintetico"}), idade_min=30, idade_max=34))
    db.commit()

    if caminho == "sugestao":
        cid = client.post(f"/curation/{refs[0].id}", headers=prof.cab, json={"tipo_radiografia": "tomografia"}).json()["curation_id"]
        r = client.post(f"/curation/{cid}/enviar-sugestao", headers=prof.cab)
    elif caminho == "analise":
        r = client.post(f"/envios/{refs[0].id}/decidir", headers=analista.cab, json={"acao": "fila"})
    else:
        r = client.delete(f"/envios/{refs[0].id}", headers=prof.cab)
    assert r.status_code == 200, r.text
    db.expire_all()
    registros = [dp.registro_da_imagem(db, ref.id) for ref in refs]
    assert [reg.identificacao_cifrada is None for reg in registros] == [True, True, False]
    assert registros[0].idade_min == 30   # a faixa etaria fica


# --- RDX-189: a lista de marcacao do professor -------------------------------------

def _lista(client, prof, refs):
    r = client.get("/curation/professor/fila", headers=prof.cab)
    assert r.status_code == 200, r.text
    ids = {x.id for x in refs}
    return [(i["orthanc_reference_id"], i["curation_id"], i.get("cortes")) for i in r.json()["itens"] if i["orthanc_reference_id"] in ids]


def _marcar(client, prof, ref):
    r = client.post(f"/curation/{ref.id}", headers=prof.cab, json={"tipo_radiografia": "tomografia"})
    assert r.status_code == 200, r.text
    return r.json()["curation_id"]


@pytest.mark.parametrize("qual", [0, 2])
def test_tomografia_e_um_item_so_na_lista_do_professor_e_sai_depois_de_enviada(client, pessoa, serie, qual):
    prof = pessoa(UserRole.professor)
    refs = serie(*[(prof, "fila", {})] * 4)
    assert _lista(client, prof, refs) == [(refs[0].id, None, 4)]
    ficha = _marcar(client, prof, refs[qual])
    assert _lista(client, prof, refs) == [(refs[qual].id, ficha, 4)]  # o corte marcado, e so ele
    assert client.post(f"/curation/{ficha}/guardar-para-mim", headers=prof.cab).status_code == 200
    assert _lista(client, prof, refs) == [(refs[qual].id, ficha, 4)]
    assert client.post(f"/curation/{ficha}/enviar-sugestao", headers=prof.cab).status_code == 200
    assert _lista(client, prof, refs) == []


def test_cortes_de_outro_professor_nao_escondem_os_meus(client, pessoa, serie):
    a, b = pessoa(UserRole.professor), pessoa(UserRole.professor)
    refs = serie((a, "fila", {}), (b, "fila", {}), (a, "fila", {}), (b, "fila", {}))
    assert [i[0] for i in _lista(client, a, refs)] == [refs[0].id]
    assert [i[0] for i in _lista(client, b, refs)] == [refs[1].id]
    assert client.post(f"/curation/{_marcar(client, a, refs[0])}/enviar-sugestao", headers=a.cab).status_code == 200
    assert _lista(client, a, refs) == []
    assert [i[0] for i in _lista(client, b, refs)] == [refs[1].id]


def test_corte_retirado_ou_em_analise_nao_representa_o_exame(client, pessoa, serie):
    prof = pessoa(UserRole.professor)
    refs = serie((prof, "fila", {"ativo": False}), (prof, "analise", {}), (prof, "fila", {}), (prof, "pessoal", {}))
    assert [i[0] for i in _lista(client, prof, refs)] == [refs[2].id]


def test_dois_rascunhos_no_mesmo_exame_continuam_na_lista(client, pessoa, serie, db):
    """de antes da RDX-073: esconder um deles seria sumir com o trabalho"""
    prof = pessoa(UserRole.professor)
    refs = serie(*[(prof, "fila", {})] * 3)
    for ref in refs[1:]:
        db.add(Curation(orthanc_reference_id=ref.id, marcacoes=[], sugerida_por_id=prof.id, status="em_analise", tipo_radiografia="tomografia"))
    db.commit()
    assert [i[0] for i in _lista(client, prof, refs)] == [refs[1].id, refs[2].id]
