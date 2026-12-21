"""
LIMIAR DA SEGMENTAÇÃO (21/12/2026, precisão semiautomática — groundwork).

Base de dados do limiar: a faixa de cinza/HU (limiar_min/limiar_max) é aceita,
guardada e devolvida pela segmentação (oficial e pessoal); min > max é recusado;
'sem_limiar' remove. O USO do limiar (filtrar o volume pelo HU) vem numa fatia
seguinte — aqui só se confere o armazenamento.
"""
from app.modules.curations import StatusCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _auth, _nova


def test_oficial_guarda_e_devolve_o_limiar(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    h = _auth(client, criar_usuario)  # curador
    corpo = {**_nova(), "limiar_min": 200.0, "limiar_max": 1800.0}
    r = client.post(f"/segmentacoes/ficha/{ficha.id}", json=corpo, headers=h)
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["limiar_min"] == 200.0 and j["limiar_max"] == 1800.0
    sid = j["id"]
    # alterar a faixa
    r2 = client.patch(f"/segmentacoes/{sid}", json={"limiar_min": 300.0}, headers=h)
    assert r2.status_code == 200 and r2.json()["limiar_min"] == 300.0 and r2.json()["limiar_max"] == 1800.0
    # remover o limiar
    r3 = client.patch(f"/segmentacoes/{sid}", json={"sem_limiar": True}, headers=h)
    assert r3.status_code == 200 and r3.json()["limiar_min"] is None and r3.json()["limiar_max"] is None


def test_limiar_min_maior_que_max_recusado(client, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    h = _auth(client, criar_usuario)
    corpo = {**_nova(), "limiar_min": 1800.0, "limiar_max": 200.0}
    assert client.post(f"/segmentacoes/ficha/{ficha.id}", json=corpo, headers=h).status_code == 422


def test_sem_limiar_e_o_padrao(client, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="periapical")
    h = _auth(client, criar_usuario)
    j = client.post(f"/segmentacoes/ficha/{ficha.id}", json=_nova(), headers=h).json()
    assert j["limiar_min"] is None and j["limiar_max"] is None


def test_pessoal_guarda_o_limiar(client, db, criar_usuario, criar_ficha):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="periapical")
    aluno = criar_usuario(perfil=UserRole.estudante)  # default plano pago -> pode pintar
    h = cabecalho_auth(obter_token(client, aluno.email))
    corpo = {**_nova(), "limiar_min": -500.0, "limiar_max": 500.0}
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}", json=corpo, headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["limiar_min"] == -500.0 and r.json()["limiar_max"] == 500.0
