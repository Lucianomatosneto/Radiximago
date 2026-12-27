"""
16 DENTES NUM EXAME SO (RDX-100, 27/12/2026). Um dente ocupa de 75 a 110 cortes, e o
limite de 400 cortes por pessoa e exame dava para uns 4. A lista vem inteira a cada
corte aberto: ela nao pode redesenhar cada mascara. Dados inventados.
"""

import base64
import io
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from app.modules import segmentacoes_router
from app.modules.segmentacao3d import (
    FatiaPintada,
    GradeVolume,
    cortes_que_tocam,
    montar_volume,
    reslice,
)
from app.modules.segmentacoes import (
    MAX_CORTES_PINTADOS_POR_FICHA,
    mascara_de_pontos,
    mascara_para_exibir,
    pixels_pintados,
    sanitizar_mascara,
)
from app.modules.segmentacoes_pessoais import MAX_CORTES_PESSOAIS_POR_FICHA, MAX_CORTES_POR_LOTE
from tests.test_pintura_em_lote import _itens, _lote, exame  # noqa: F401  (exame e uma fixture)
from tests.test_segmentacao3d import _auth, _pintar, tomografia_simulada  # noqa: F401  (idem)


def _pontos(linhas, colunas, semente=0):
    return np.random.default_rng(semente).random((linhas, colunas)) < 0.3


def _rgba(data_url):
    with Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1]))) as img:
        return np.asarray(img.convert("RGBA"))


@pytest.mark.parametrize("linhas, colunas", [(8, 8), (9, 13), (64, 65), (33, 127)])
def test_o_desenho_que_vai_para_a_tela(linhas, colunas):
    pontos = _pontos(linhas, colunas)
    png = mascara_de_pontos(pontos)
    visto = _rgba(mascara_para_exibir(png))
    assert (visto[pontos] == 255).all()  # branco opaco
    assert not visto[~pontos][:, 3].any()  # transparente
    assert pixels_pintados(png) == pontos.sum()


def test_vazia_e_toda_pintada():
    for valor in (False, True):
        png = mascara_de_pontos(np.full((20, 11), valor))
        assert pixels_pintados(png) == 220 * valor
        assert (_rgba(mascara_para_exibir(png))[..., 3] == 255 * valor).all()


def test_o_desenho_volta_igual_ao_servidor():
    """A tela devolve o desenho que recebeu, por exemplo ao desfazer."""
    png = mascara_de_pontos(_pontos(30, 21))
    assert sanitizar_mascara(mascara_para_exibir(png)) == (png, 21, 30)


def test_a_lista_nao_abre_o_desenho_para_mostrar(monkeypatch):
    png = mascara_de_pontos(_pontos(30, 21))

    def nao_abrir(*_a, **_k):
        raise AssertionError("abriu a imagem")

    monkeypatch.setattr(Image, "open", nao_abrir)
    assert mascara_para_exibir(png).startswith("data:image/png;base64,")


def test_mascara_de_outro_tipo_tambem_aparece():
    saida = io.BytesIO()
    Image.fromarray(np.eye(12, dtype=np.uint8) * 255).save(saida, format="PNG")
    assert (_rgba(mascara_para_exibir(saida.getvalue()))[..., 3] == np.eye(12) * 255).all()


def test_ler_so_os_cortes_que_tocam_da_a_mesma_secao():
    """Sorteia pinturas nos tres planos, com vaos preenchidos e vaos grandes demais."""
    grade = GradeVolume(cortes=40, linhas=9, colunas=10, espacamento=(1.0, 1.0, 1.0))
    tamanho = {"axial": (9, 10), "sagital": (40, 9), "coronal": (40, 10)}
    ultimo = {"axial": 40, "sagital": 10, "coronal": 9}
    poupou = 0
    for semente in range(25):
        sorteio = np.random.default_rng(semente)
        planos = ["axial"] * int(sorteio.integers(0, 6)) + ["sagital", "coronal"][: int(sorteio.integers(0, 3))]
        fatias = [
            FatiaPintada(plano=p, corte=int(sorteio.integers(ultimo[p])), mascara=sorteio.random(tamanho[p]) < 0.5)
            for p in planos
        ]
        inteiro = montar_volume(fatias, grade)
        for plano, n in ultimo.items():
            for corte in range(n):
                tocam = cortes_que_tocam([(f.plano, f.corte) for f in fatias], plano, corte)
                poupou += tocam.count(False)
                so_eles = montar_volume([f for f, toca in zip(fatias, tocam, strict=True) if toca], grade)
                assert (reslice(so_eles, plano, corte) == reslice(inteiro, plano, corte)).all(), (semente, plano, corte)
    assert poupou > 0


def test_abrir_um_corte_axial_le_so_o_que_toca_nele(client, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):  # noqa: F811
    ficha = criar_ficha(tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    for corte in (0, 1, 2, 4):
        _pintar(client, h, ficha.id, "Dente 36", "axial", corte, (4, 2, 8, 6))
    lidas = []
    ler = segmentacoes_router.ler_mascara_png
    monkeypatch.setattr(segmentacoes_router, "ler_mascara_png", lambda png: lidas.append(1) or ler(png))

    def abrir(plano, corte):
        lidas.clear()
        r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-reslice", params={"nome": "Dente 36", "plano": plano, "corte": corte}, headers=h)
        assert r.status_code == 200, r.text
        with Image.open(io.BytesIO(r.content)) as img:
            return len(lidas), bool(np.asarray(img)[..., 3].any())

    assert abrir("axial", 1) == (1, True)
    assert abrir("axial", 3) == (2, True)  # vao preenchido entre o 2 e o 4
    assert abrir("sagital", 5) == (4, True)


def test_cabem_16_dentes(client, exame):  # noqa: F811
    ficha, _, h = exame
    url = f"/segmentacoes-pessoais/ficha/{ficha.id}/lote"
    for dente in range(16):
        r = client.post(url, json=_lote(range(100, 210), nome=f"Estrutura {dente}"), headers=h)
        assert r.status_code == 201, r.text
    itens = _itens(client, ficha, h)
    assert len(itens) == 16 * 110 and {i["pixels"] for i in itens} == {80}


def test_as_duas_areas_tem_o_mesmo_limite():
    assert MAX_CORTES_PINTADOS_POR_FICHA == MAX_CORTES_PESSOAIS_POR_FICHA == 1800


def test_um_pedido_continua_com_o_tamanho_de_antes(client, exame):  # noqa: F811
    ficha, _, h = exame
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha.id}/lote", json=_lote(range(MAX_CORTES_POR_LOTE + 1)), headers=h)
    assert MAX_CORTES_POR_LOTE == 400 and r.status_code == 422


def test_o_exemplo_que_o_navegador_confere_e_o_que_o_servidor_manda():
    """O mesmo arquivo e aberto pela Estacao em estacao-real/muitos-cortes.spec.ts."""
    exemplo = json.loads((Path(__file__).parent / "dados" / "mascara_para_exibir.json").read_text(encoding="utf-8"))
    pontos = np.zeros((120, 120), dtype=bool)
    pontos[20:60, 30:35] = pontos[55:60, 30:50] = True
    assert pontos.sum() == exemplo["pontos"]
    agora = mascara_para_exibir(mascara_de_pontos(pontos))
    assert (_rgba(agora) == _rgba(exemplo["mascara"])).all()
    # o cabecalho e a transparencia, byte a byte; a compactacao pode mudar com a versao da zlib
    assert base64.b64decode(agora.split(",")[1])[:47] == base64.b64decode(exemplo["mascara"].split(",")[1])[:47]
