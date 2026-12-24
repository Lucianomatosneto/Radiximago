"""RDX-117: letras de lado na panoramica (matematica pura, sem banco)."""

import numpy as np
import pytest

from app.modules.reconstrucao.lados import com_letras, lados_da_curva


@pytest.mark.parametrize("pontos, esperado", [
    ([(10, 45), (35, 20), (60, 45)], ("D", "E")),
    ([(60, 45), (35, 20), (10, 45)], ("E", "D")),
    ([(10, 45), (12, 20), (30, 5)], ("D", "E")),  # meia arcada
    ([(10, 45), (10.5, 20), (11, 5)], None),  # de tras para a frente: sem lado a dizer
    ([(10, 45)], None),
])
def test_lado_de_cada_ponta(pontos, esperado):
    assert lados_da_curva(pontos) == esperado


def test_letras_so_nos_cantos_de_cima_e_sem_mudar_a_janela():
    rng = np.random.default_rng(1)
    img = rng.normal(500, 300, (200, 500)).astype(np.float32)
    original = img.copy()
    com = com_letras(img, ("D", "E"))
    assert np.array_equal(img, original)  # a de entrada nao muda
    mudou = com != img
    assert mudou[:40, :60].any() and mudou[:40, -60:].any()
    assert not mudou[40:].any() and not mudou[:, 60:-60].any()
    assert com.min() >= img.min() and com.max() <= img.max()
    assert com_letras(img, None) is img
