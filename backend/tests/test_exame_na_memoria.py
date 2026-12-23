"""N2-09 (RDX-026): o volume com filtro de densidade nao le a tomografia de novo a cada chamada."""

import io
import threading
import time

import numpy as np
import pytest
from pydicom import dcmread

from app.modules import orthanc_client
from app.modules.reconstrucao import fonte
from app.modules.segmentacoes_router import _aplicar_limiar_hu
from tests.test_reconstrucao_api import COLUNAS, LINHAS, NZ, _corte, orthanc_falso  # noqa: F401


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


def test_exame_fora_de_hu_tem_a_mesma_escala_com_e_sem_a_memoria(monkeypatch):
    """TCFC na escala do aparelho. Estes valores caem no caso em que contar com
    inteiros, em vez de decimais, mudava a escala e, com ela, o volume."""
    sorteio = np.random.default_rng(1133)
    ar, mole = int(sorteio.integers(0, 200)), int(sorteio.integers(700, 1300))
    valores = np.concatenate([sorteio.integers(ar, ar + 40, 1500), sorteio.integers(mole - 60, mole + 60, 1500), sorteio.integers(2000, 2600, 200)])
    arquivos = {}
    for k, fatia in enumerate(valores.astype(np.uint16).reshape(10, 16, 20)):
        ds = dcmread(io.BytesIO(_corte(k)))
        ds.Rows, ds.Columns, ds.RescaleIntercept, ds.PixelData = 16, 20, 0, fatia.tobytes()
        buf = io.BytesIO()
        ds.save_as(buf, enforce_file_format=True)
        arquivos[f"c{k}"] = buf.getvalue()
    monkeypatch.setattr(orthanc_client, "obter_detalhes_instancia", lambda _: {"ParentSeries": "s"})
    monkeypatch.setattr(orthanc_client, "listar_cortes_ordenados", lambda _: sorted(arquivos))
    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", arquivos.__getitem__)
    g = fonte.geometria("c0")
    direta = fonte.escala_do_exame(g)
    fonte.carregar_volume(g, (0, 16, 0, 20))
    assert fonte._ULTIMO_EXAME.dados is not None and not direta[2]
    assert fonte.escala_do_exame(g) == direta


def test_densidade_com_casas_decimais_que_nao_cabe_para_no_comeco(leituras, monkeypatch):
    """Em decimais o exame ocupa o dobro: nem chega a montar inteiro para jogar fora."""
    ler = orthanc_client.obter_arquivo_instancia

    def decimais(oid):
        ds = dcmread(io.BytesIO(ler(oid)))
        ds.RescaleSlope = 0.5
        buf = io.BytesIO()
        ds.save_as(buf, enforce_file_format=True)
        return buf.getvalue()

    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", decimais)
    monkeypatch.setattr(fonte, "LIMITE_EXAME_BYTES", NZ * LINHAS * COLUNAS * 3)
    g = fonte.geometria("corte-00")
    leituras.clear()
    assert fonte.carregar_volume(g, (0, 10, 0, 10)).dados.dtype == np.float32
    assert len(leituras) == NZ + 1
    leituras.clear()
    fonte.carregar_volume(g, (0, 10, 0, 10))
    assert len(leituras) == NZ and fonte._ULTIMO_EXAME.dados is None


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
