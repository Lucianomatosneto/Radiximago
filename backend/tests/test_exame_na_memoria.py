"""N2-09 (RDX-026): o volume com filtro de densidade nao le a tomografia de novo a cada chamada."""

import threading
import time

import numpy as np
import pytest

from app.modules import orthanc_client
from app.modules.reconstrucao import fonte
from app.modules.segmentacoes_router import _aplicar_limiar_hu
from tests.test_reconstrucao_api import COLUNAS, LINHAS, NZ, orthanc_falso  # noqa: F401


@pytest.fixture()
def leituras(orthanc_falso, monkeypatch):  # noqa: F811
    vistas: list[str] = []
    ler = orthanc_client.obter_arquivo_instancia
    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", lambda oid: vistas.append(oid) or ler(oid))
    return vistas


def _filtrar(g):
    mascara = np.zeros((NZ, LINHAS, COLUNAS), dtype=bool)
    mascara[5:35, 10:30, 25:45] = True
    return _aplicar_limiar_hu(g, mascara, 300, 3071)


def test_segunda_chamada_nao_le_nenhum_corte_e_da_o_mesmo_resultado(leituras):
    g = fonte.geometria("corte-00")
    leituras.clear()
    primeira = _filtrar(g)
    assert len(leituras) == NZ
    leituras.clear()
    assert np.array_equal(_filtrar(g), primeira) and primeira.any()
    assert leituras == []


def test_igual_a_leitura_direta_e_ninguem_altera_a_copia(leituras, monkeypatch):
    g = fonte.geometria("corte-00")
    janela = (5, 30, 10, 40)
    da_memoria = fonte.carregar_volume(g, janela).dados
    with pytest.raises(ValueError):
        da_memoria[0, 0, 0] = 1
    escala = fonte.escala_do_exame(g)
    fonte.limpar_volume()
    monkeypatch.setattr(fonte, "LIMITE_EXAME_BYTES", 0)
    assert np.array_equal(fonte.carregar_volume(g, janela).dados, da_memoria)
    assert fonte.escala_do_exame(g) == escala


def test_exame_que_nao_cabe_nao_fica_guardado(leituras, monkeypatch):
    monkeypatch.setattr(fonte, "LIMITE_EXAME_BYTES", NZ * LINHAS * COLUNAS * 2 - 1)
    g = fonte.geometria("corte-00")
    _filtrar(g)
    assert fonte._ULTIMO_EXAME.dados is None


def test_guarda_so_o_ultimo_e_esquece_depois_de_parado(leituras, monkeypatch):
    g = fonte.geometria("corte-00")
    fonte.carregar_volume(g, (0, 10, 0, 10))
    outro = fonte.Geometria(**{**g.__dict__, "ids": g.ids[:-1]})
    fonte.carregar_volume(outro, (0, 10, 0, 10))
    assert fonte._ULTIMO_EXAME.dados.shape[0] == NZ - 1
    monkeypatch.setattr(fonte, "EXAME_VALE_S", 0.05)
    fonte.carregar_volume(outro, (0, 10, 0, 10))
    time.sleep(0.4)
    assert fonte._ULTIMO_EXAME.dados is None


def test_dois_pedidos_ao_mesmo_tempo_leem_uma_vez(leituras):
    g = fonte.geometria("corte-00")
    leituras.clear()
    pedidos = [threading.Thread(target=_filtrar, args=(g,)) for _ in range(4)]
    [p.start() for p in pedidos]
    [p.join() for p in pedidos]
    assert len(leituras) == NZ


def test_falha_no_meio_nao_deixa_exame_pela_metade(leituras, monkeypatch):
    g = fonte.geometria("corte-00")
    ler = orthanc_client.obter_arquivo_instancia

    def falhar(oid):
        if oid == "corte-20":
            raise RuntimeError("caiu")
        return ler(oid)

    with monkeypatch.context() as m:
        m.setattr(orthanc_client, "obter_arquivo_instancia", falhar)
        with pytest.raises(RuntimeError):
            fonte.carregar_volume(g, (0, 10, 0, 10))
    assert fonte.carregar_volume(g, (0, 10, 0, 10)).dados.shape == (NZ, 10, 10)
