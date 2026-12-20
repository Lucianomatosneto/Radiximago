"""
Etapa C (08/11/2026): professor e curador montam os PROPRIOS
grupos e enviam imagens a pessoas e grupos. A imagem enviada pelo professor
continua indo para a fila de curadoria; quem recebeu consegue ver.

17/11/2026 (D1, Luciano): ninguem entra direto num grupo. A lista de pessoas
do formulario vira CONVITE, e a pessoa so participa depois de aceitar. Os
testes de entrada estao em tests/test_grupos_entrada_consentida.py.
"""

import pytest

from app.modules.audit_logs import AuditLog
from app.modules.grupos import GrupoEnvio
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_envios_imagens import _enviar, orthanc_falso  # noqa: F401 (fixture)


@pytest.fixture()
def limpar_grupos(db):
    criados: list[int] = []
    yield criados
    for gid in criados:
        g = db.get(GrupoEnvio, gid)
        if g:
            db.delete(g)
    db.commit()


_CABS: dict[int, dict] = {}


def _cab(client, u):
    # um login por pessoa (o limite de tentativas de login vale nos testes)
    if u.id not in _CABS:
        from app.main import app
        app.state.limiter.reset()
        _CABS[u.id] = cabecalho_auth(obter_token(client, u.email))
    return _CABS[u.id]


def _aceitar_convites(client, gid, pessoas):
    """Cada pessoa aceita o convite do grupo (so assim ela participa)."""
    for u in pessoas:
        convites = client.get("/grupos/convites-recebidos", headers=_cab(client, u)).json()["convites"]
        cid = next(c["id"] for c in convites if c["grupo"]["id"] == gid)
        assert client.post(f"/grupos/convites-recebidos/{cid}/aceitar", headers=_cab(client, u)).status_code == 200


def test_grupos_sao_do_dono_e_estudante_nao_cria(client, criar_usuario, limpar_grupos, db):
    prof, outro_prof = criar_usuario(perfil=UserRole.professor), criar_usuario(perfil=UserRole.professor)
    a1, a2, bloqueado = criar_usuario(), criar_usuario(), criar_usuario()
    bloqueado.bloqueado = True
    db.commit()
    cab, cab_outro = _cab(client, prof), _cab(client, outro_prof)

    r = client.post("/grupos", headers=cab, json={"nome": "Turma A", "membros_ids": [a1.id, a2.id, bloqueado.id, prof.id]})
    assert r.status_code == 200, r.text
    grupo = r.json()
    limpar_grupos.append(grupo["id"])
    assert grupo["membros"] == []                                   # ninguem entra direto (D1)
    assert {c["pessoa"]["id"] for c in grupo["convites"]} == {a1.id, a2.id}   # sem bloqueado e sem o proprio dono
    assert all("•••" in c["pessoa"]["email"] for c in grupo["convites"])      # e-mail mascarado
    _aceitar_convites(client, grupo["id"], [a1, a2])
    assert client.post("/grupos", headers=cab, json={"nome": "Turma A"}).status_code == 409

    assert client.get("/grupos", headers=cab_outro).json()["grupos"] == []
    assert client.put(f"/grupos/{grupo['id']}", headers=cab_outro, json={"nome": "x"}).status_code == 404
    assert client.delete(f"/grupos/{grupo['id']}", headers=cab_outro).status_code == 404
    assert client.post("/grupos", headers=_cab(client, a1), json={"nome": "Meu"}).status_code == 403

    r = client.put(f"/grupos/{grupo['id']}", headers=cab, json={"nome": "Turma A - 2026", "membros_ids": [a1.id]})
    assert [m["id"] for m in r.json()["membros"]] == [a1.id]
    achados = {p["id"] for p in client.get("/grupos/pessoas", headers=cab, params={"busca": a2.nome}).json()["pessoas"]}
    assert a2.id in achados


def test_professor_envia_a_grupo_e_pessoa_que_veem_e_a_imagem_vai_para_a_fila(
        client, criar_usuario, orthanc_falso, limpar_grupos, db):  # noqa: F811
    prof, curador = criar_usuario(perfil=UserRole.professor), criar_usuario(perfil=UserRole.curador)
    a1, a2, fora = criar_usuario(), criar_usuario(), criar_usuario()
    colega = criar_usuario(perfil=UserRole.professor)
    cab = _cab(client, prof)
    gid = client.post("/grupos", headers=cab, json={"nome": "Turma B", "membros_ids": [a1.id, a2.id]}).json()["id"]
    limpar_grupos.append(gid)
    _aceitar_convites(client, gid, [a1, a2])

    r = _enviar(client, cab, "fila", pessoas=f"{colega.id}", grupos=f"{gid}")
    assert r.status_code == 200, r.text
    assert r.json()["enviada_para"] == 3
    ref_id = r.json()["orthanc_reference_id"]

    for quem in (a1, a2, colega):
        itens = client.get("/envios/recebidas", headers=_cab(client, quem)).json()["itens"]
        assert [i["enviado_por"] for i in itens if i["id"] == ref_id] == [prof.nome]
        assert client.get(f"/envios/{ref_id}/preview", headers=_cab(client, quem)).status_code == 200
    cab_fora = _cab(client, fora)
    assert ref_id not in {i["id"] for i in client.get("/envios/recebidas", headers=cab_fora).json()["itens"]}
    assert client.get(f"/envios/{ref_id}/preview", headers=cab_fora).status_code == 404
    # a imagem continua na fila do curador (so ele publica)
    pend = client.get("/curation/pending?limit=200", headers=_cab(client, curador)).json()["itens"]
    assert ref_id in {p["orthanc_reference_id"] for p in pend}

    # mandar de novo nao duplica; grupo de outro dono e ignorado
    gid_alheio = client.post("/grupos", headers=_cab(client, colega), json={"nome": "Do colega", "membros_ids": [fora.id]}).json()["id"]
    limpar_grupos.append(gid_alheio)
    r = client.post(f"/envios/{ref_id}/enviar-para", headers=cab, json={"pessoas_ids": [a1.id], "grupos_ids": [gid_alheio]})
    assert r.status_code == 200 and r.json()["enviada_para"] == 0
    # so quem enviou manda adiante
    assert client.post(f"/envios/{ref_id}/enviar-para", headers=_cab(client, colega), json={"pessoas_ids": [fora.id]}).status_code == 404

    novas = client.get("/envios/recebidas", headers=_cab(client, a1)).json()["itens"]
    assert [i["nova"] for i in novas if i["id"] == ref_id] == [True]
    client.post("/envios/recebidas/vistas", headers=_cab(client, a1))
    vistas = client.get("/envios/recebidas", headers=_cab(client, a1)).json()["itens"]
    assert [i["nova"] for i in vistas if i["id"] == ref_id] == [False]
    assert db.query(AuditLog).filter(AuditLog.acao == "imagem_enviada_pessoas", AuditLog.entidade_id == ref_id).count() == 1


def test_estudante_envia_para_pessoas_com_copia_automatica(client, criar_usuario, orthanc_falso, db):  # noqa: F811
    # 20/12/2026 (Fluxo de Acesso v6, Secao 5): o aluno PASSA a poder enviar a
    # pessoas/grupos (antes era 403), e a imagem vai para o "Minhas imagens" dele.
    from app.modules.grupos import EnvioDestinatario
    from app.modules.saved_images import SavedImage
    aluno, outro = criar_usuario(), criar_usuario()
    r = _enviar(client, _cab(client, aluno), "pessoal", pessoas=str(outro.id))
    assert r.status_code == 200
    ref_id = r.json()["orthanc_reference_id"]
    # o destinatario recebeu
    assert db.query(EnvioDestinatario).filter(
        EnvioDestinatario.orthanc_reference_id == ref_id,
        EnvioDestinatario.destinatario_id == outro.id,
    ).count() == 1
    # copia automatica em "Minhas imagens" (lista estrela) de quem enviou
    assert db.query(SavedImage).filter(
        SavedImage.user_id == aluno.id, SavedImage.orthanc_reference_id == ref_id,
    ).count() == 1
    proprias = client.get("/saved-images/", headers=_cab(client, aluno)).json()["proprias"]
    assert ref_id in [p["id"] for p in proprias]


def test_envio_a_pessoas_do_aluno_anonimiza_os_dados_do_paciente(client, criar_usuario, orthanc_falso, db):  # noqa: F811
    # LGPD: o aluno so envia a pessoas com a imagem ANONIMIZADA. Aqui simulamos a
    # imagem COM dados do paciente e conferimos que a anonimizacao (mesmo motivo
    # que o envio usa) apaga a identificacao.
    from datetime import datetime, timezone
    from app.modules.dados_paciente import DadosPacienteEnvio, anonimizar_da_imagem
    aluno = criar_usuario()
    ref_id = _enviar(client, _cab(client, aluno), "pessoal").json()["orthanc_reference_id"]
    reg = DadosPacienteEnvio(
        orthanc_reference_id=ref_id, enviado_por_id=aluno.id,
        identificacao_cifrada="dados-do-paciente", criado_em=datetime.now(timezone.utc),
        atualizado_em=datetime.now(timezone.utc),
    )
    db.add(reg)
    db.commit()
    assert anonimizar_da_imagem(db, ref_id, "envio_a_pessoas", aluno.id) is True
    db.commit()
    db.refresh(reg)
    assert reg.identificacao_cifrada is None
    assert reg.motivo_anonimizacao == "envio_a_pessoas"


def test_telas_de_grupos_e_recebidas():
    from pathlib import Path

    front = Path(__file__).resolve().parents[2] / "frontend/src"
    assert "href: '/grupos'" in (front / "components/Sidebar.tsx").read_text(encoding="utf-8")
    # 22/11/2026: a lista de grupos que criei virou componente da tela Grupos unica
    assert "somentePessoas" in (front / "components/grupos/GruposCriados.tsx").read_text(encoding="utf-8")
    # o endereco antigo /meus-grupos leva a aba "Grupos de que participo" (sem pagina propria)
    config = (front.parent / "next.config.mjs").read_text(encoding="utf-8")
    assert "source: '/meus-grupos'" in config and "destination: '/grupos?aba=participo'" in config
    assert not (front / "app/meus-grupos/page.tsx").exists()
    # 22/11/2026: as recebidas de colegas viraram grade (GradeEnvios modo recebidas)
    assert '<GradeEnvios modo="recebidas"' in (front / "app/compartilhadas-comigo/page.tsx").read_text(encoding="utf-8")
    envio = (front / "app/enviar-imagem/page.tsx").read_text(encoding="utf-8")
    assert "dados.append('grupos'" in envio and "!ehEstudante || destino !== 'analise'" in envio


def test_historico_do_envio_traz_etapas_datadas(client, criar_usuario, orthanc_falso, db):  # noqa: F811
    # 20/12/2026 (v6 Secao 7): linha do tempo da imagem enviada, so para o dono.
    aluno, outro = criar_usuario(), criar_usuario()
    ref_id = _enviar(client, _cab(client, aluno), "pessoal", pessoas=str(outro.id)).json()["orthanc_reference_id"]
    corpo = client.get(f"/envios/{ref_id}/historico", headers=_cab(client, aluno)).json()
    acoes = [e["acao"] for e in corpo["eventos"]]
    assert "upload_imagem" in acoes and "imagem_enviada_pessoas" in acoes
    # ordenado por data (crescente), com data e SEM detalhes (dados sensiveis)
    quando = [e["quando"] for e in corpo["eventos"]]
    assert all(quando) and quando == sorted(quando)
    assert all("detalhes" not in e for e in corpo["eventos"])


def test_historico_so_do_proprio_dono(client, criar_usuario, orthanc_falso, db):  # noqa: F811
    aluno, outro = criar_usuario(), criar_usuario()
    ref_id = _enviar(client, _cab(client, aluno), "pessoal").json()["orthanc_reference_id"]
    assert client.get(f"/envios/{ref_id}/historico", headers=_cab(client, outro)).status_code == 403
