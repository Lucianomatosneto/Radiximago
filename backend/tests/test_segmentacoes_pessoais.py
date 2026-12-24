"""
PINTURA PESSOAL DE ESTRUTURAS (camada pessoal, 20/12/2026 — revisão da D16).

Confere:
- QUALQUER perfil que pode abrir a imagem pinta para si (ex.: estudante numa
  imagem aprovada) — 201, dono = o usuário, auditado;
- é PRIVADA: outro usuário não vê, não altera, não apaga (404);
- quem NÃO pode ver a ficha (estudante numa ficha em análise não compartilhada)
  recebe 404 ao tentar criar;
- a camada pessoal é separada da oficial (não aparece em /segmentacoes).
"""

import threading

import pytest
from sqlalchemy import text

from app.core.database import SessionLocal
from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes import pixels_pintados
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _nova


def _user(client, criar_usuario, perfil):
    u = criar_usuario(perfil=perfil)
    return u, cabecalho_auth(obter_token(client, u.email))


def test_qualquer_perfil_pinta_para_si(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    aluno, h = _user(client, criar_usuario, UserRole.estudante)
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=h)
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["pessoal"] is True and j["nome"] == "Dente 36"
    s = db.get(SegmentacaoPessoal, j["id"])
    assert s is not None and s.usuario_id == aluno.id and s.curation_id == ficha.id
    # auditada
    assert (db.query(AuditLog).filter(AuditLog.usuario_id == aluno.id, AuditLog.acao == "segmentacao_pessoal_criada").first()) is not None
    # listar devolve a minha; a camada OFICIAL (curadoria) segue vazia
    lst = client.get(f"/segmentacoes-pessoais/ficha/{ficha.id}", headers=h).json()
    assert len(lst["itens"]) == 1 and lst["itens"][0]["pessoal"] is True
    # RDX-123: a tela distingue a estrutura vazia da pintada
    assert lst["itens"][0]["pixels"] == pixels_pintados(s.mascara) > 0
    oficial = client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()
    assert oficial["itens"] == []
    db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.id == j["id"]).delete()
    db.commit()


def test_pintura_pessoal_e_privada(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    _dono, hd = _user(client, criar_usuario, UserRole.professor)
    _outro, ho = _user(client, criar_usuario, UserRole.estudante)
    rid = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=hd).json()["id"]
    # o outro NÃO vê a pintura do dono
    assert client.get(f"/segmentacoes-pessoais/ficha/{ficha.id}", headers=ho).json()["itens"] == []
    # o outro NÃO altera nem apaga (404, sem revelar que existe)
    assert client.patch(f"/segmentacoes-pessoais/{rid}", json={"nome": "X"}, headers=ho).status_code == 404
    assert client.delete(f"/segmentacoes-pessoais/{rid}", headers=ho).status_code == 404
    # o dono edita e apaga a SUA
    assert client.patch(f"/segmentacoes-pessoais/{rid}", json={"nome": "Canal"}, headers=hd).json()["nome"] == "Canal"
    assert client.delete(f"/segmentacoes-pessoais/{rid}", headers=hd).status_code == 200
    assert db.get(SegmentacaoPessoal, rid) is None


def test_sem_poder_ver_a_ficha_404(client, criar_usuario, criar_ficha):
    # ficha em análise, não compartilhada: o estudante não pode ver -> não pinta
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _aluno, h = _user(client, criar_usuario, UserRole.estudante)
    assert client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=h).status_code == 404


def test_curador_publica_a_propria_pintura_no_acervo(client, db, criar_usuario, criar_ficha):
    # PR 3: o curador promove a PRÓPRIA pintura pessoal para a camada oficial;
    # mantém a cópia pessoal. Só curador/admin publica.
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    curador, h = _user(client, criar_usuario, UserRole.curador)
    rid = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=h).json()["id"]
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}/publicar", json={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["publicadas"] == 1
    # a OFICIAL ganhou a cópia
    oficial = client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()["itens"]
    assert len(oficial) == 1 and oficial[0]["nome"] == "Dente 36"
    # a PESSOAL continua lá (cópia, não movimento)
    assert db.get(SegmentacaoPessoal, rid) is not None
    assert (db.query(AuditLog).filter(AuditLog.usuario_id == curador.id, AuditLog.acao == "segmentacao_pessoal_publicada").first()) is not None
    # limpeza
    from app.modules.segmentacoes import SegmentacaoCuradoria
    db.query(SegmentacaoCuradoria).filter(SegmentacaoCuradoria.curation_id == ficha.id).delete()
    db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.id == rid).delete()
    db.commit()


def test_nao_curador_nao_publica(client, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    _aluno, h = _user(client, criar_usuario, UserRole.estudante)
    client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=h)
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}/publicar", json={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 403


@pytest.mark.parametrize("camada", ["segmentacoes-pessoais", "segmentacoes"])
def test_reenvio_com_versao_antiga_nao_passa_por_cima(client, db, criar_usuario, criar_ficha, camada):
    # RDX-059 (22/12/2026): a pintura guardada no navegador so entra se a do
    # servidor ainda for a mesma de quando o exame foi conferido
    _, h = _user(client, criar_usuario, UserRole.curador)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    nova = client.post(f"/{camada}/ficha/{ficha.id}", json=_nova(), headers=h).json()
    url, antiga = f"/{camada}/{nova['id']}", nova["atualizado_em"]
    r = client.patch(url, json={"cor": "#e69f00", "versao_esperada": antiga}, headers=h)
    assert r.status_code == 200, r.text
    atual = r.json()["atualizado_em"]
    assert atual != antiga
    r = client.patch(url, json={"cor": "#009e73", "versao_esperada": antiga}, headers=h)
    assert r.status_code == 409
    no_servidor = client.get(f"/{camada}/ficha/{ficha.id}", headers=h).json()["itens"][0]
    assert (no_servidor["cor"], no_servidor["atualizado_em"]) == ("#e69f00", atual)
    # o salvamento normal (sem a versao) continua gravando
    assert client.patch(url, json={"cor": "#cc79a7"}, headers=h).status_code == 200
    assert client.delete(url, headers=h).status_code in (200, 204)


@pytest.mark.parametrize(("camada", "tabela"), [("segmentacoes-pessoais", "segmentacoes_pessoais"), ("segmentacoes", "segmentacoes_curadoria")])
def test_reenvio_espera_a_gravacao_que_esta_em_andamento(client, criar_usuario, criar_ficha, camada, tabela):
    # sem travar a linha, o reenvio conferiria a versao antiga e gravaria depois
    _, h = _user(client, criar_usuario, UserRole.curador)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    nova = client.post(f"/{camada}/ficha/{ficha.id}", json=_nova(), headers=h).json()
    url = f"/{camada}/{nova['id']}"
    respostas = []
    outra = SessionLocal()
    try:
        outra.execute(text(f"UPDATE {tabela} SET cor = '#111111', atualizado_em = clock_timestamp() WHERE id = :id"), {"id": nova["id"]})
        reenvio = threading.Thread(
            target=lambda: respostas.append(client.patch(url, json={"cor": "#222222", "versao_esperada": nova["atualizado_em"]}, headers=h).status_code)
        )
        reenvio.start()
        reenvio.join(0.7)
        assert reenvio.is_alive()  # esperando a outra gravacao
        outra.commit()
    finally:
        outra.close()
    reenvio.join(10)
    assert respostas == [409]
    assert client.get(f"/{camada}/ficha/{ficha.id}", headers=h).json()["itens"][0]["cor"] == "#111111"
    client.delete(url, headers=h)


def test_areas_conta_as_estruturas_das_duas_sem_misturar(client, criar_usuario, criar_ficha):
    # RDX-060: quem pinta na Estacao (pessoal) e abre a Curadoria (ficha) precisa
    # saber que ha pintura do outro lado. A mesma estrutura em 2 cortes conta 1 vez.
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    _c, hc = _user(client, criar_usuario, UserRole.curador)
    _a, ha = _user(client, criar_usuario, UserRole.estudante)

    def pintar(rota, nome, corte):
        r = client.post(f"/{rota}/ficha/{ficha.id}", json={**_nova(nome), "plano": "axial", "corte": corte}, headers=hc)
        assert r.status_code == 201, r.text

    for nome, corte in (("Osso", 1), (" osso ", 2), ("Lesão", 1), ("Canal", 1)):
        pintar("segmentacoes-pessoais", nome, corte)
    pintar("segmentacoes", "Osso", 1)

    r = client.get(f"/segmentacoes/areas/{ficha.id}", headers=hc)
    assert r.status_code == 200, r.text
    assert r.json() == {"curation_id": ficha.id, "pessoal": 3, "ficha": 1}
    # a area pessoal do curador nao aparece nem como numero para outra pessoa
    assert client.get(f"/segmentacoes/areas/{ficha.id}", headers=ha).json()["pessoal"] == 0


def test_areas_na_radiografia_conta_cada_estrutura(client, criar_usuario, criar_ficha):
    # na radiografia a lista mostra cada pintura, mesmo com nomes iguais
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    _c, hc = _user(client, criar_usuario, UserRole.curador)
    for _ in range(2):
        assert client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=_nova(), headers=hc).status_code == 201
    assert client.get(f"/segmentacoes/areas/{ficha.id}", headers=hc).json() == {"curation_id": ficha.id, "pessoal": 2, "ficha": 0}


def test_areas_sem_poder_ver_a_ficha_404(client, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    _a, ha = _user(client, criar_usuario, UserRole.estudante)
    assert client.get(f"/segmentacoes/areas/{ficha.id}", headers=ha).status_code == 404
    assert client.get(f"/segmentacoes/areas/{ficha.id}").status_code == 401
