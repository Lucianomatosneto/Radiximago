"""
MPR NA CURADORIA (30/11/2026 - relatorio de auditoria, ponto 30).

05/12/2026 (decisao do Luciano): a tela MPR antiga da Curadoria e as rotas
dela (POST/GET /reconstrucao/{ref}/mpr e /{ref}/mpr/{id}/imagem.png) foram
REMOVIDAS - a Estacao de trabalho grava series pela angulacao
(tests/test_serie_obliqua.py). Fica aqui:
- o motor dos planos (ainda usado pelo corte da curadoria);
- a confirmacao de que as rotas antigas nao existem mais.
Tomografia ARTIFICIAL de tests/test_reconstrucao_api.py - nenhum dado real.
"""
import numpy as np
import pytest

from app.modules.reconstrucao.motor import Volume, corte_mpr, posicoes_mpr
from tests.test_reconstrucao_api import (  # noqa: F401 - fixtures reaproveitadas
    COLUNAS, ESP_XY, ESP_Z, ESTUDO, LINHAS, NZ, SERIE, _cab, orthanc_falso, tomografia,
)


# ------------------------------------------------------------------ motor
def test_motor_planos_e_faixa():
    dados = np.zeros((10, 8, 6), dtype=np.int16)
    dados[:, :, 3] = 100  # um "plano" sagital claro em x=3
    vol = Volume(dados=dados, espacamento=(2.0, 1.0, 1.0))
    img, px = corte_mpr(vol, "sagital", 3.0)
    assert px == 1.0 and img.shape == (20, 8)  # z reamostrado para pixel de 1 mm: 10 cortes de 2 mm -> 20 linhas
    assert np.allclose(img, 100)
    media, _ = corte_mpr(vol, "sagital", 3.0, espessura_mm=2.0)  # x = 2,3,4 -> media 33.3
    mip, _ = corte_mpr(vol, "sagital", 3.0, espessura_mm=2.0, modo="mip")
    assert np.allclose(media, 100 / 3, atol=0.01) and np.allclose(mip, 100)
    assert posicoes_mpr(dados.shape, vol.espacamento, "axial", 0, 18, 6) == [0, 6, 12, 18]
    with pytest.raises(ValueError):
        posicoes_mpr(dados.shape, vol.espacamento, "axial", 0, 30, 1)  # passa de 18 mm
    with pytest.raises(ValueError, match="Cortes demais"):
        posicoes_mpr((1000, 8, 6), (1.0, 1.0, 1.0), "axial", 0, 999, 1)  # 1000 cortes > 400


# ------------------------------------------------------------------ servidor
def test_rotas_da_mpr_antiga_nao_existem_mais(client, criar_usuario, tomografia, orthanc_falso):  # noqa: F811
    cab = _cab(client, criar_usuario)
    corpo = {"plano": "sagital", "inicio_mm": 10, "fim_mm": 18, "intervalo_mm": 2, "espessura_mm": 0}
    assert client.post(f"/reconstrucao/{tomografia.id}/mpr", headers=cab, json=corpo).status_code in (404, 405)
    assert client.get(f"/reconstrucao/{tomografia.id}/mpr", headers=cab).status_code in (404, 405)
    assert client.get(f"/reconstrucao/{tomografia.id}/mpr/1/imagem.png", headers=cab).status_code in (404, 405)
