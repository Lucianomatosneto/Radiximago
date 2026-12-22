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


# ----------------------------------------------------------------------------
# P1-02 (22/12/2026): a ESCALA do exame (HU vs escala do aparelho). O filtro de
# densidade compara o volume contra o limiar em HU; para TCFC (que não vem em
# HU) o limiar precisa ser convertido para a escala do exame (valor = b + a*HU).
# escala_de_amostra() descobre esse mapa, igual ao frontend (escala.ts)/OHIF.
import numpy as np  # noqa: E402
from app.modules.reconstrucao.fonte import escala_de_amostra  # noqa: E402


def _amostra_tcfc():
    """Amostra de uma TCFC: ar em 0 (~ -1000 HU), pico das partes moles em 1040
    (~40 HU) e osso em 3000. Ou seja, HU ≈ valor - 1000."""
    ar = np.zeros(50000, dtype=np.float32)
    moles = np.full(30000, 1040.0, dtype=np.float32)
    osso = np.full(5000, 3000.0, dtype=np.float32)
    return np.concatenate([ar, moles, osso])


def test_escala_tcfc_nao_e_hu_e_converte_limiar():
    a, b, em_hu = escala_de_amostra(_amostra_tcfc())
    assert em_hu is False
    # o mapa deve ser ~ valor = HU + 1000  (a≈1, b≈1000)
    assert abs(a - 1.0) < 0.05
    assert abs(b - 1000.0) < 60.0
    # um limiar de 300 HU vira ~1300 na escala do exame — então 1131 (≈131 HU,
    # parte mole) fica ABAIXO do limiar e é corretamente excluído.
    limiar_exame = b + a * 300.0
    assert limiar_exame > 1131.0


def test_escala_ja_em_hu_nao_mexe():
    # ar perto de -1000 => já está em HU: a=1, b=0, em_hu=True
    ar = np.full(50000, -1000.0, dtype=np.float32)
    moles = np.full(30000, 40.0, dtype=np.float32)
    osso = np.full(5000, 1500.0, dtype=np.float32)
    a, b, em_hu = escala_de_amostra(np.concatenate([ar, moles, osso]))
    assert em_hu is True and a == 1.0 and b == 0.0


def test_escala_amostra_minuscula_cai_no_padrao():
    a, b, em_hu = escala_de_amostra(np.array([1.0, 2.0, 3.0], dtype=np.float32))
    assert (a, b, em_hu) == (1.0, 0.0, True)
