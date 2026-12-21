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

from app.modules.audit_logs import AuditLog
from app.modules.curations import StatusCuradoria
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
