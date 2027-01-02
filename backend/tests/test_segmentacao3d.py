"""
RECONSTRUCAO 3D DA ESTRUTURA PINTADA (Documento Mestre 5.3, 05/12/2026).

Conferido:
- cada plano vai para o lugar certo do grid da tomografia (axial = z,
  sagital = x, coronal = y; sagital/coronal com o z desvirado, como a
  imagem mostrada);
- mascara do tamanho da imagem mostrada (pixels quadrados) e levada ao
  tamanho do grid;
- interpolacao so entre cortes axiais proximos (lacuna ate MAX_LACUNA) e
  sem inventar nada fora deles;
- caixa em volta da estrutura, origem e espacamento em mm (correspondencia
  espacial com o volume original), empacotar/desempacotar sem perda;
- rota: quem ve a pintura ve o 3D; estrutura procurada pelo nome sem
  diferenca de maiusculas; estrutura inexistente 404; nada e gravado.
Dados inventados (grid pequeno, Orthanc simulado).
"""

import base64
import threading
import time

import numpy as np
import pytest

from app.modules import segmentacao3d as s3
from app.modules.curations import StatusCuradoria
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_segmentacoes import _auth, _png


def _auth_plano(client, db, criar_usuario, perfil, plano):
    """Autentica um usuario de um perfil/plano específicos (a volumetria passou
    a exigir o plano Workstation em 21/12/2026; equipe interna é isenta)."""
    u = criar_usuario(perfil=perfil)
    u.plano = plano
    db.commit()
    return cabecalho_auth(obter_token(client, u.email))

GRADE = s3.GradeVolume(cortes=10, linhas=8, colunas=12, espacamento=(2.0, 0.5, 0.5))


def _m(altura, largura, caixa):
    m = np.zeros((altura, largura), dtype=bool)
    y0, y1, x0, x1 = caixa
    m[y0:y1, x0:x1] = True
    return m


def test_axial_vai_para_o_corte_z():
    f = s3.FatiaPintada("axial", 3, _m(8, 12, (2, 4, 5, 7)))
    vol = s3.montar_volume([f], GRADE)
    assert vol.shape == (10, 8, 12)
    assert vol[3, 2:4, 5:7].all() and vol.sum() == 4


def test_sagital_vai_para_a_coluna_x_com_z_desvirado():
    # imagem sagital: linhas = z de cima para baixo; colunas = y
    m = np.zeros((10, 8), dtype=bool)
    m[0, 1] = True  # linha 0 da imagem = corte mais alto (z = 9)
    vol = s3.montar_volume([s3.FatiaPintada("sagital", 4, m)], GRADE)
    assert vol[9, 1, 4] and vol.sum() == 1


def test_coronal_vai_para_a_linha_y():
    m = np.zeros((10, 12), dtype=bool)
    m[9, 7] = True  # ultima linha da imagem = corte mais baixo (z = 0)
    vol = s3.montar_volume([s3.FatiaPintada("coronal", 2, m)], GRADE)
    assert vol[0, 2, 7] and vol.sum() == 1


def test_mascara_da_imagem_mostrada_e_levada_ao_grid():
    # imagem axial mostrada com o dobro do tamanho: 24 x 16
    m = _m(16, 24, (4, 8, 10, 14))
    _, _, g = s3.fatia_no_grid(s3.FatiaPintada("axial", 0, m), GRADE)
    assert g.shape == (8, 12)
    assert g[2:4, 5:7].all() and g.sum() == 4


def test_corte_fora_da_tomografia_e_recusado():
    with pytest.raises(ValueError):
        s3.fatia_no_grid(s3.FatiaPintada("axial", 10, _m(8, 12, (0, 1, 0, 1))), GRADE)
    with pytest.raises(ValueError):
        s3.fatia_no_grid(s3.FatiaPintada("obliquo", 0, _m(8, 12, (0, 1, 0, 1))), GRADE)


def test_interpolacao_preenche_so_lacunas_curtas():
    a = _m(8, 12, (2, 6, 2, 6))
    pintadas = {0: a, 4: a}
    saida = s3.interpolar_axiais(pintadas, max_lacuna=5)
    assert sorted(saida) == [0, 1, 2, 3, 4]
    assert saida[2][3:5, 3:5].all()          # o meio da forma continua
    assert not saida[2][0, 0] and not saida[2][7, 11]  # nada fora dela
    longe = s3.interpolar_axiais({0: a, 9: a}, max_lacuna=5)
    assert sorted(longe) == [0, 9]


def test_sem_interpolar_so_os_cortes_pintados():
    a = _m(8, 12, (2, 6, 2, 6))
    vol = s3.montar_volume([s3.FatiaPintada("axial", 0, a), s3.FatiaPintada("axial", 3, a)], GRADE, interpolar=False)
    assert vol[1].sum() == 0 and vol[2].sum() == 0
    vol2 = s3.montar_volume([s3.FatiaPintada("axial", 0, a), s3.FatiaPintada("axial", 3, a)], GRADE)
    assert vol2[1].sum() > 0 and vol2[2].sum() > 0


def test_empacotar_caixa_origem_e_mm():
    vol = np.zeros((10, 8, 12), dtype=bool)
    vol[4:6, 2:3, 7:9] = True
    p = s3.empacotar(vol, GRADE)
    # caixa com 1 voxel de folga: z 3..6, y 1..3, x 6..9
    assert p["dimensoes"] == [4, 3, 4]
    assert p["origem_mm"] == [6 * 0.5, 1 * 0.5, 3 * 2.0]
    assert p["espacamento_mm"] == [0.5, 0.5, 2.0]
    assert p["voxels_pintados"] == 4
    assert p["volume_mm3"] == 4 * 0.5 * 0.5 * 2.0
    sub = s3.desempacotar(p["dados"], p["dimensoes"])
    assert np.array_equal(sub, vol[3:7, 1:4, 6:10])


def test_estrutura_vazia_e_grande_demais(monkeypatch):
    with pytest.raises(s3.EstruturaVazia):
        s3.empacotar(np.zeros((10, 8, 12), dtype=bool), GRADE)
    monkeypatch.setattr(s3, "MAX_VOXELS_SAIDA", 2)
    vol = np.ones((10, 8, 12), dtype=bool)
    with pytest.raises(s3.EstruturaGrandeDemais):
        s3.empacotar(vol, GRADE)


# ------------------------------------------------------------------ rota


@pytest.fixture
def tomografia_simulada(monkeypatch):
    from app.modules.reconstrucao import fonte

    class Cab:
        ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
        ImagePositionPatient = [-30.0, -40.5, 99.0]
        PixelSpacing = [0.5, 0.5]

    class G:
        ids = [f"c{i}" for i in range(10)]
        linhas, colunas, espacamento = 8, 12, (2.0, 0.5, 0.5)
        primeiro = Cab()
        z_inicial = 12.5
        calibrado = False
        escala = fonte.Escala()

    monkeypatch.setattr(fonte, "geometria", lambda orthanc_id: G())
    return G


def _pintar(client, h, ficha_id, nome, plano, corte, caixa):
    corpo = {"nome": nome, "dente": 36, "cor": "#56b4e9", "mascara": _png(largura=12, altura=8, caixa=caixa), "plano": plano, "corte": corte}
    r = client.post(f"/segmentacoes/ficha/{ficha_id}", json=corpo, headers=h)
    assert r.status_code == 201, r.text


def test_rota_devolve_o_volume_da_estrutura(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Dente 36", "axial", 5, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Lesão 1", "axial", 5, (0, 0, 2, 2))
    antes = db.query(SegmentacaoCuradoria).count()
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "  dente 36 "}, headers=h)
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["nome"] == "Dente 36" and j["dente"] == 36 and j["cortes_pintados"] == {"axial": 2}
    assert j["grade_paciente_mm"] == [-30.0, -40.5, 12.5]
    sub = s3.desempacotar(j["dados"], j["dimensoes"])
    # cortes 2 a 5, com os do meio interpolados (folga de 1 corte: z 1..6)
    assert j["origem_mm"][2] == 1 * 2.0
    assert [bool(sub[z].any()) for z in range(sub.shape[0])] == [False, True, True, True, True, False]
    assert db.query(SegmentacaoCuradoria).count() == antes  # nada gravado
    sem = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36", "interpolar": "false"}, headers=h).json()
    sub2 = s3.desempacotar(sem["dados"], sem["dimensoes"])
    assert [bool(sub2[z].any()) for z in range(sub2.shape[0])] == [False, True, False, False, True, False]


def test_corte_que_ficou_sem_tinta_nao_entra_no_total(client, criar_usuario, criar_ficha, tomografia_simulada):
    # RDX-181: a lista de estruturas conta so os cortes com tinta; a janela 3D contava tambem o que foi apagado
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Dente 36", "axial", 5, (0, 0, 0, 0))
    _pintar(client, h, ficha.id, "Dente 36", "sagital", 5, (0, 0, 0, 0))
    lista = client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()
    com_tinta = [s for s in lista["itens"] if s["pixels"]]
    j = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=h).json()
    assert len(com_tinta) == 1 and j["cortes_pintados"] == {"axial": 1}


def test_diz_quando_o_tamanho_do_pixel_e_provisorio(client, criar_usuario, criar_ficha, tomografia_simulada):
    # RDX-173: 1 mm por pixel so para montar o volume nao pode passar por valor do arquivo
    from app.modules.reconstrucao import fonte

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    ler = lambda: client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=h).json()["pixel_provisorio"]  # noqa: E731
    assert ler() is False
    tomografia_simulada.primeiro.PixelSpacing = None
    assert ler() is True
    tomografia_simulada.escala = fonte.Escala(pixel_mm=0.3, calibrada=True)  # o curador informou o tamanho
    assert ler() is False


def test_rota_estrutura_inexistente_e_acesso(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Canal"}, headers=h).status_code == 404
    # estudante (mesmo no Workstation) nao ve pintura de ficha em analise: 404
    # (passa o cadeado de plano, cai na visibilidade). Sem Workstation seria 403.
    he = _auth_plano(client, db, criar_usuario, UserRole.estudante, "workstation")
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=he).status_code == 404
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "x" * 61}, headers=h).status_code == 422


def test_rota_estudante_workstation_ve_3d_da_ficha_aprovada(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    # 21/12/2026: a volumetria exige o plano Workstation. Um estudante COM esse
    # plano vê o 3D de uma ficha aprovada (que ele pode abrir).
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    ficha.status = StatusCuradoria.APROVADA.value
    db.commit()
    he = _auth_plano(client, db, criar_usuario, UserRole.estudante, "workstation")
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=he).status_code == 200


def test_reslice_poe_a_seccao_no_lugar_certo_em_cada_plano():
    # 21/12/2026 (modo paint da Estação): a secção do volume em cada plano é o
    # inverso de fatia_no_grid (sagital/coronal com o z desvirado para a tela).
    vol = np.zeros((10, 8, 12), dtype=bool)  # (cortes=z, linhas=y, colunas=x)
    vol[3, 2, 5] = True
    ax = s3.reslice(vol, "axial", 3)
    assert ax.shape == (8, 12) and ax[2, 5] and ax.sum() == 1
    sg = s3.reslice(vol, "sagital", 5)
    assert sg.shape == (10, 8) and sg[10 - 1 - 3, 2] and sg.sum() == 1  # z de cima p/ baixo
    co = s3.reslice(vol, "coronal", 2)
    assert co.shape == (10, 12) and co[10 - 1 - 3, 5] and co.sum() == 1
    # corte vazio -> nada; corte fora -> erro
    assert s3.reslice(vol, "axial", 4).sum() == 0
    with pytest.raises(ValueError):
        s3.reslice(vol, "sagital", 99)


def test_reslice_axial_bate_com_a_pintura_axial():
    # pintar um corte axial e reslice no mesmo corte devolve a mesma marca
    m = _m(8, 12, (2, 4, 5, 7))
    vol = s3.montar_volume([s3.FatiaPintada("axial", 3, m)], GRADE)
    secao = s3.reslice(vol, "axial", 3)
    assert np.array_equal(secao, m)
    assert s3.reslice(vol, "axial", 0).sum() == 0


def test_mascara_para_png_colorida_e_transparente_fora():
    m = np.zeros((4, 6), dtype=bool)
    m[1, 2] = True
    png = s3.mascara_para_png_colorida(m, "#56b4e9", alfa=150)
    from PIL import Image as _Img
    import io as _io
    img = np.asarray(_Img.open(_io.BytesIO(png)).convert("RGBA"))
    assert img.shape == (4, 6, 4)
    assert tuple(img[1, 2]) == (86, 180, 233, 150)  # cor da estrutura
    assert img[0, 0, 3] == 0  # fora = transparente


def test_filtrar_por_hu_mantem_so_a_faixa():
    # precisão semiautomática (opção A): resultado = (pintura) E (HU na faixa)
    mascara = np.ones((2, 2, 3), dtype=bool)
    hu = np.array([[[100, 500, 2000], [-10, 800, 1200]],
                   [[0, 1600, 300], [50, 50, 50]]], dtype=np.int16)
    # faixa [400, 1500]: ficam 500, 800, 1200 (dentro); caem 100, 2000, -10, 0, 1600, 300, 50...
    r = s3.filtrar_por_hu(mascara, hu, 400, 1500)
    assert r[0, 0, 1] and r[0, 1, 1] and r[0, 1, 2]  # 500, 800, 1200
    assert not r[0, 0, 0] and not r[0, 0, 2] and not r[1, 0, 1]  # 100, 2000, 1600
    assert int(r.sum()) == 3


def test_filtrar_por_hu_limites_abertos_e_sem_faixa():
    mascara = np.ones((1, 1, 4), dtype=bool)
    hu = np.array([[[-100, 0, 500, 1500]]], dtype=np.int16)
    # só mínimo: >= 0
    assert int(s3.filtrar_por_hu(mascara, hu, 0, None).sum()) == 3
    # só máximo: <= 500
    assert int(s3.filtrar_por_hu(mascara, hu, None, 500).sum()) == 3
    # sem faixa: devolve a máscara como está (o MESMO objeto, sem custo)
    assert s3.filtrar_por_hu(mascara, hu, None, None) is mascara


def test_filtrar_por_hu_so_na_pintura():
    # fora da pintura nada entra, mesmo com HU na faixa
    mascara = np.zeros((1, 1, 3), dtype=bool)
    mascara[0, 0, 1] = True
    hu = np.full((1, 1, 3), 1000, dtype=np.int16)
    r = s3.filtrar_por_hu(mascara, hu, 500, 1500)
    assert int(r.sum()) == 1 and r[0, 0, 1]


def test_filtrar_por_hu_recusa_formas_diferentes():
    with pytest.raises(ValueError, match="formas diferentes"):
        s3.filtrar_por_hu(np.ones((2, 2), dtype=bool), np.ones((2, 3), dtype=np.int16), 0, 1)


def test_origem_paciente_so_com_cortes_axiais_retos():
    from app.modules.reconstrucao.fonte import Escala
    from app.modules.segmentacoes_router import _origem_paciente

    class G:
        z_inicial = 5.0
        escala = Escala()

        class primeiro:
            ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
            ImagePositionPatient = [1.0, 2.0, 3.0]

    assert _origem_paciente(G) == [1.0, 2.0, 5.0]
    G.primeiro.ImageOrientationPatient = [0.9, 0.1, 0, 0, 1, 0]
    assert _origem_paciente(G) is None
    del G.primeiro.ImageOrientationPatient
    assert _origem_paciente(G) is None



def test_rota_volume_da_estrutura(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    # 20/12/2026 (C-3): volume leve (mm3/cm3) da estrutura pintada, sem o 3D pesado
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Dente 36", "axial", 5, (4, 2, 8, 6))
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-volume", params={"nome": " dente 36 "}, headers=h)
    assert r.status_code == 200, r.text
    # N1-04: o volume e o 3D dizem se a escala foi confirmada pelo curador
    assert r.json()["calibrado"] is False
    r3 = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=h)
    assert r3.json()["calibrado"] is False
    j = r.json()
    assert j["nome"] == "Dente 36"
    assert j["uso"] == "ensino_pesquisa"
    assert j["volume_mm3"] > 0
    assert j["volume_cm3"] == round(j["volume_mm3"] / 1000.0, 3)
    assert db.query(SegmentacaoCuradoria).count() == 2  # nada gravado alem das pinturas


def _mock_hu(monkeypatch, valor):
    """Simula fonte.carregar_volume devolvendo HU constante `valor` na janela
    pedida (forma do recorte), para testar o filtro por limiar de ponta a ponta."""
    from app.modules.reconstrucao import fonte

    class _Vol:
        def __init__(self, dados):
            self.dados = dados

    def _cv(g, recorte):
        l0, l1, c0, c1 = recorte
        return _Vol(np.full((len(g.ids), l1 - l0, c1 - c0), valor, dtype=np.int16))

    monkeypatch.setattr(fonte, "carregar_volume", _cv)
    # exame já em HU (a=1, b=0): o limiar em HU vale direto, como neste teste.
    # P1-02 (22/12/2026): _aplicar_limiar_hu agora converte o limiar pela escala
    # do exame; aqui simulamos um exame que já está em HU (identidade).
    monkeypatch.setattr(fonte, "escala_do_exame", lambda g: (1.0, 0.0, True))


def _pintar_limiar(client, h, ficha_id, nome, plano, corte, caixa, lo, hi):
    corpo = {"nome": nome, "dente": 36, "cor": "#56b4e9",
             "mascara": _png(largura=12, altura=8, caixa=caixa), "plano": plano, "corte": corte,
             "limiar_min": lo, "limiar_max": hi}
    assert client.post(f"/segmentacoes/ficha/{ficha_id}", json=corpo, headers=h).status_code == 201


def test_volume_aplica_limiar_hu(client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    # OPÇÃO A (21/12/2026): o limiar refina o VOLUME no cálculo (não a pintura).
    # HU todo na faixa -> volume cheio; HU todo fora -> volume zera. A pintura
    # gravada (máscara) não muda em nenhum dos casos.
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), 500, 1500)
    url = f"/segmentacoes/ficha/{ficha.id}/estrutura-volume"

    _mock_hu(monkeypatch, 1000)  # dentro de [500, 1500]
    cheio = client.get(url, params={"nome": "Dente 36"}, headers=h).json()["volume_mm3"]
    assert cheio > 0

    _mock_hu(monkeypatch, 0)  # fora da faixa -> nada sobra
    vazio = client.get(url, params={"nome": "Dente 36"}, headers=h).json()["volume_mm3"]
    assert vazio == 0.0

    # a pintura em si (máscara gravada) continua intacta
    assert db.query(SegmentacaoCuradoria).count() == 1


@pytest.mark.parametrize("pessoal", [False, True])
def test_faixa_num_pedido_so_vale_em_todos_os_cortes_e_ja_devolve_o_volume(
    client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch, pessoal
):
    # RDX-084: antes a tela gravava corte por corte, um pedido para cada
    from app.modules.audit_logs import AuditLog

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    base = "/segmentacoes-pessoais" if pessoal else "/segmentacoes"
    ids = {}
    for nome, corte in (("Dente 36", 2), (" dente 36", 3), ("Outro", 2)):
        corpo = {"nome": nome, "dente": 36, "cor": "#56b4e9", "mascara": _png(largura=12, altura=8, caixa=(4, 2, 8, 6)), "plano": "axial", "corte": corte}
        r = client.post(f"{base}/ficha/{ficha.id}", json=corpo, headers=h)
        assert r.status_code == 201, r.text
        ids[(nome.strip().lower(), corte)] = r.json()["id"]
    url, volume = f"/segmentacoes/ficha/{ficha.id}/estrutura-limiar", f"/segmentacoes/ficha/{ficha.id}/estrutura-volume"
    q = {"nome": "Dente 36", "pessoal": str(pessoal).lower()}
    faixas = lambda: {s["id"]: (s["limiar_min"], s["limiar_max"]) for s in client.get(f"{base}/ficha/{ficha.id}", headers=h).json()["itens"]}  # noqa: E731

    _mock_hu(monkeypatch, 1000)
    antes = db.query(AuditLog).count()
    r = client.put(url, json={"nome": "Dente 36", "pessoal": pessoal, "limiar_min": 500, "limiar_max": 1500}, headers=h)
    assert r.status_code == 200, r.text
    do_dente = {i for (nome, _), i in ids.items() if nome == "dente 36"}
    assert faixas() == {i: (500.0, 1500.0) if i in do_dente else (None, None) for i in ids.values()}
    assert r.json()["volume"] == client.get(volume, params=q, headers=h).json()
    assert r.json()["volume"]["volume_mm3"] > 0
    assert db.query(AuditLog).count() == antes + 1
    # a versao devolvida e a que o reenvio da pintura exige (RDX-059)
    versoes = {s["id"]: s["atualizado_em"] for s in client.get(f"{base}/ficha/{ficha.id}", headers=h).json()["itens"]}
    assert {i["id"]: i["atualizado_em"] for i in r.json()["itens"]} == {i: versoes[i] for i in do_dente}

    # fora da faixa: zero; sem filtro: limpa
    r = client.put(url, json={"nome": "Dente 36", "pessoal": pessoal, "limiar_min": 1500, "limiar_max": 2000}, headers=h)
    assert r.json()["volume"]["volume_mm3"] == 0.0
    r = client.put(url, json={"nome": "Dente 36", "pessoal": pessoal, "sem_limiar": True}, headers=h)
    assert set(faixas().values()) == {(None, None)} and r.json()["volume"]["volume_mm3"] > 0


def test_faixa_num_pedido_so_recusas(client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _mock_hu(monkeypatch, 1000)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), None, None)
    url = f"/segmentacoes/ficha/{ficha.id}/estrutura-limiar"
    faixa = {"nome": "Dente 36", "limiar_min": 1, "limiar_max": 2}
    assert client.put(url, json={**faixa, "limiar_min": 3}, headers=h).status_code == 422
    assert client.put(url, json={"nome": "Dente 36"}, headers=h).status_code == 422
    assert client.put(url, json={**faixa, "sem_limiar": True}, headers=h).status_code == 422
    assert client.put(url, json={**faixa, "nome": "Nao ha"}, headers=h).status_code == 404
    # a pintura da ficha e da curadoria, mesmo para quem tem o plano da volumetria
    professor = _auth_plano(client, db, criar_usuario, UserRole.professor, "workstation")
    assert client.put(url, json=faixa, headers=professor).status_code == 403
    # a area pessoal e de cada um: a do curador nao existe para o professor
    _pintar_pessoal(client, h, ficha.id, "Dente 36", 2, (4, 2, 8, 6))
    assert client.put(url, json={**faixa, "pessoal": True}, headers=professor).status_code == 404
    pago = _auth_plano(client, db, criar_usuario, UserRole.professor, "pago")
    assert client.put(url, json={**faixa, "pessoal": True}, headers=pago).status_code == 403
    linhas = client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()["itens"]
    assert [(s["limiar_min"], s["limiar_max"]) for s in linhas] == [(None, None)]


def test_faixa_fica_gravada_mesmo_sem_dar_para_calcular_o_volume(client, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    from app.core.config import settings

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), None, None)
    monkeypatch.setattr(settings, "RECURSO_VOLUMETRIA_ESTRUTURA", False)
    r = client.put(f"/segmentacoes/ficha/{ficha.id}/estrutura-limiar", json={"nome": "Dente 36", "limiar_min": 1, "limiar_max": 2}, headers=h)
    assert r.status_code == 200 and r.json()["volume"] is None
    assert client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()["itens"][0]["limiar_max"] == 2.0


@pytest.mark.parametrize("falha", ["conexao", "resposta", "memoria"])
def test_faixa_gravada_com_o_servidor_de_imagens_fora_nao_responde_erro(
    client, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch, falha
):
    # a pessoa leria que falhou, com a faixa ja valendo para todos
    import httpx

    from app.modules.reconstrucao import fonte

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), None, None)
    pedido = httpx.Request("GET", "http://imagens")
    erro = {
        "conexao": httpx.ConnectError("fora", request=pedido),
        "resposta": httpx.HTTPStatusError("500", request=pedido, response=httpx.Response(500, request=pedido)),
        "memoria": MemoryError(),
    }[falha]

    def _cair(*_a, **_k):
        raise erro

    monkeypatch.setattr(fonte, "geometria", _cair)
    r = client.put(f"/segmentacoes/ficha/{ficha.id}/estrutura-limiar", json={"nome": "Dente 36", "limiar_min": 1, "limiar_max": 2}, headers=h)
    assert r.status_code == 200 and r.json()["volume"] is None and len(r.json()["itens"]) == 1
    assert client.get(f"/segmentacoes/ficha/{ficha.id}", headers=h).json()["itens"][0]["limiar_max"] == 2.0


@pytest.mark.parametrize("pessoal", [False, True])
def test_trocar_o_nome_vale_em_todos_os_cortes_e_nao_junta_estruturas(client, db, criar_usuario, criar_ficha, tomografia_simulada, pessoal):
    # RDX-086: e o nome que junta os cortes da tomografia numa estrutura so
    from app.modules.audit_logs import AuditLog

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    base = "/segmentacoes-pessoais" if pessoal else "/segmentacoes"
    ids = []
    for nome, plano, corte in (("Dente 36", "axial", 2), (" dente 36", "sagital", 3), ("Outro", "axial", 2)):
        corpo = {"nome": nome, "dente": 36, "cor": "#56b4e9", "mascara": _png(largura=12, altura=8, caixa=(4, 2, 8, 6)), "plano": plano, "corte": corte}
        r = client.post(f"{base}/ficha/{ficha.id}", json=corpo, headers=h)
        assert r.status_code == 201, r.text
        ids.append(r.json()["id"])
    url = f"{base}/ficha/{ficha.id}/estrutura-nome"
    itens = lambda: {s["id"]: s for s in client.get(f"{base}/ficha/{ficha.id}", headers=h).json()["itens"]}  # noqa: E731
    nomes = lambda: [itens()[i]["nome"] for i in ids]  # noqa: E731
    antes, registros = itens(), db.query(AuditLog).count()

    # o nome de outra estrutura juntaria as duas, sem volta
    r = client.put(url, json={"nome": "Dente 36", "novo_nome": " OUTRO "}, headers=h)
    assert r.status_code == 409 and nomes() == [antes[i]["nome"] for i in ids]
    r = client.put(url, json={"nome": "Dente 36", "novo_nome": " Teste 194 "}, headers=h)
    assert r.status_code == 200 and r.json() == {"nome": "Teste 194", "cortes": 2}
    assert nomes() == ["Teste 194", "Teste 194", "Outro"]
    assert db.query(AuditLog).count() == registros + 1
    assert [itens()[i]["mascara"] for i in ids] == [antes[i]["mascara"] for i in ids]
    # so maiusculas: e a mesma estrutura, nao outra
    assert client.put(url, json={"nome": "Teste 194", "novo_nome": "TESTE 194"}, headers=h).status_code == 200
    assert nomes() == ["TESTE 194", "TESTE 194", "Outro"]
    assert client.put(url, json={"nome": "Nao ha", "novo_nome": "X"}, headers=h).status_code == 404
    for ruim in ("", "   ", "x" * 61):
        assert client.put(url, json={"nome": "Outro", "novo_nome": ruim}, headers=h).status_code == 422


@pytest.mark.parametrize("pessoal", [False, True])
def test_duas_trocas_ao_mesmo_tempo_para_o_mesmo_nome_nao_juntam_estruturas(client, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch, pessoal):
    from app.modules import segmentacoes_router

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    for nome, corte in (("A", 2), ("B", 3)):
        if pessoal:
            _pintar_pessoal(client, h, ficha.id, nome, corte, (4, 2, 8, 6))
        else:
            _pintar_limiar(client, h, ficha.id, nome, "axial", corte, (4, 2, 8, 6), None, None)
    registrar = segmentacoes_router._registrar_auditoria

    def devagar(*a, **k):  # da tempo de a outra chegar a conferencia antes do commit
        time.sleep(0.5)
        return registrar(*a, **k)

    monkeypatch.setattr(segmentacoes_router, "_registrar_auditoria", devagar)
    juntas, status = threading.Barrier(2), []

    def trocar(nome):
        juntas.wait()
        r = client.put(f"/segmentacoes{'-pessoais' if pessoal else ''}/ficha/{ficha.id}/estrutura-nome", json={"nome": nome, "novo_nome": "C"}, headers=h)
        status.append(r.status_code)

    pedidos = [threading.Thread(target=trocar, args=(n,)) for n in "AB"]
    for p in pedidos:
        p.start()
    for p in pedidos:
        p.join()
    assert sorted(status) == [200, 409]


def test_trocar_o_nome_respeita_quem_pode_pintar(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), None, None)
    _pintar_pessoal(client, h, ficha.id, "Dente 36", 2, (4, 2, 8, 6))
    da_ficha, minha = (f"{base}/ficha/{ficha.id}/estrutura-nome" for base in ("/segmentacoes", "/segmentacoes-pessoais"))
    pedido = {"nome": "Dente 36", "novo_nome": "Meu"}
    professor = _auth_plano(client, db, criar_usuario, UserRole.professor, "pago")
    assert client.put(da_ficha, json=pedido, headers=professor).status_code == 403
    assert client.put(minha, json=pedido, headers=professor).status_code == 404  # a do curador nao existe para ele
    gratis = _auth_plano(client, db, criar_usuario, UserRole.estudante, "free")
    assert client.put(minha, json=pedido, headers=gratis).status_code == 403
    for base in ("/segmentacoes", "/segmentacoes-pessoais"):
        assert [s["nome"] for s in client.get(f"{base}/ficha/{ficha.id}", headers=h).json()["itens"]] == ["Dente 36"]


def test_volume_tcfc_converte_limiar_de_hu_para_a_escala_do_exame(
    client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch
):
    # P1-02 (22/12/2026): numa TCFC o volume NÃO está em HU (ex.: HU ≈ valor-1000).
    # O usuário informa o limiar em HU; o filtro converte para a escala do exame.
    # Antes, 1131 do aparelho (≈131 HU) era comparado como 1131 contra [300,3071]
    # e passava (bug). Agora é convertido e corretamente EXCLUÍDO; já um voxel de
    # ~1000 HU (valor 2000) é mantido.
    from app.modules.reconstrucao import fonte

    class _Vol:
        def __init__(self, dados):
            self.dados = dados

    def _mock_tcfc(valor_exame):
        def _cv(g, recorte):
            l0, l1, c0, c1 = recorte
            return _Vol(np.full((len(g.ids), l1 - l0, c1 - c0), valor_exame, dtype=np.int16))
        monkeypatch.setattr(fonte, "carregar_volume", _cv)
        # escala TCFC: valor = 1000 + 1*HU  (a=1, b=1000, não-HU)
        monkeypatch.setattr(fonte, "escala_do_exame", lambda g: (1.0, 1000.0, False))

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), 300, 3071)
    url = f"/segmentacoes/ficha/{ficha.id}/estrutura-volume"

    _mock_tcfc(1131)  # ≈131 HU -> abaixo de 300 HU -> excluído
    assert client.get(url, params={"nome": "Dente 36"}, headers=h).json()["volume_mm3"] == 0.0

    _mock_tcfc(2000)  # ≈1000 HU -> dentro de [300, 3071] -> mantido
    assert client.get(url, params={"nome": "Dente 36"}, headers=h).json()["volume_mm3"] > 0


def test_3d_zera_com_limiar_fora_da_faixa(client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    # estrutura3d: se o limiar derruba todos os voxels, a estrutura fica vazia (422)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), 500, 1500)
    _mock_hu(monkeypatch, 0)  # tudo fora
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 422
    _mock_hu(monkeypatch, 1000)  # tudo dentro -> volta a ter 3D
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=h).status_code == 200


def test_reslice_ignora_o_limiar(client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    # OPÇÃO A: o reslice AO VIVO mostra a pintura crua (não aplica o filtro),
    # então não chama carregar_volume nem some com a estrutura.
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_limiar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6), 500, 1500)

    from app.modules.reconstrucao import fonte

    def _boom(*a, **k):  # se o reslice tentar HU, o teste falha
        raise AssertionError("o reslice não deve carregar HU (opção A)")

    monkeypatch.setattr(fonte, "carregar_volume", _boom)
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-reslice",
                   params={"nome": "Dente 36", "plano": "axial", "corte": 2}, headers=h)
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"


def test_volume_gateado_pela_chave_desligada(client, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    # com a chave RECURSO_VOLUMETRIA_ESTRUTURA desligada, o recurso some (404)
    from app.core.config import settings
    monkeypatch.setattr(settings, "RECURSO_VOLUMETRIA_ESTRUTURA", False)
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-volume", params={"nome": "Dente 36"}, headers=h)
    assert r.status_code == 404


def _pintar_pessoal(client, h, ficha_id, nome, corte, caixa):
    corpo = {"nome": nome, "dente": 36, "cor": "#56b4e9", "mascara": _png(largura=12, altura=8, caixa=caixa), "plano": "axial", "corte": corte}
    r = client.post(f"/segmentacoes-pessoais/ficha/{ficha_id}", json=corpo, headers=h)
    assert r.status_code == 201, r.text


def test_endpoint_reslice_mostra_a_estrutura_nos_tres_planos(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    # 21/12/2026 (modo paint da Estação): pinta um corte axial e pede a secção
    # da estrutura em cada plano — PNG com pixels no plano certo.
    import io as _io
    import numpy as _np
    from PIL import Image as _Img
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)  # curador (equipe, isenta do plano)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))

    def secao(plano, corte):
        r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-reslice",
                       params={"nome": "Dente 36", "plano": plano, "corte": corte}, headers=h)
        assert r.status_code == 200, r.text
        assert r.headers["content-type"] == "image/png"
        return _np.asarray(_Img.open(_io.BytesIO(r.content)).convert("RGBA"))

    # opaca: a transparência é da tela, uma só para a secção e o desenho do corte (RDX-174)
    assert set(_np.unique(secao("axial", 2)[..., 3])) == {0, 255}
    # no corte axial pintado há pixels; num corte axial vazio, nada
    assert secao("axial", 2)[..., 3].sum() > 0
    assert secao("axial", 0)[..., 3].sum() == 0
    # a estrutura também aparece nas vistas sagital e coronal (reprojetada)
    assert secao("sagital", 5)[..., 3].sum() > 0
    assert secao("coronal", 3)[..., 3].sum() > 0
    # plano inválido -> 422
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-reslice",
                      params={"nome": "Dente 36", "plano": "obliquo", "corte": 0}, headers=h).status_code == 422


def test_reslice_com_vizinhos_da_as_mesmas_secoes_de_um_pedido_por_corte(client, criar_usuario, criar_ficha, tomografia_simulada):
    # RDX-180: um pedido so traz os cortes ao lado, iguais aos pedidos um a um
    import base64
    import io
    from PIL import Image
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Dente 36", "axial", 6, (2, 2, 6, 6))
    _pintar(client, h, ficha.id, "Dente 36", "sagital", 9, (1, 1, 5, 5))
    url = f"/segmentacoes/ficha/{ficha.id}/estrutura-reslice"
    pedir = lambda **q: client.get(url, params={"nome": "Dente 36", **q}, headers=h)  # noqa: E731
    pintados = 0
    for plano, corte in (("axial", 0), ("axial", 2), ("axial", 4), ("sagital", 5), ("coronal", 3)):
        r = pedir(plano=plano, corte=corte, vizinhos=2)
        assert r.status_code == 200 and r.headers["cache-control"] == "no-store", r.text
        cortes = r.json()["cortes"]
        assert [c["corte"] for c in cortes] == list(range(max(0, corte - 2), corte + 3))
        for c in cortes:
            sozinha = pedir(plano=plano, corte=c["corte"]).content
            assert base64.b64decode(c["png"]) == sozinha, (plano, corte, c["corte"])
            pintados += Image.open(io.BytesIO(sozinha)).convert("RGBA").getextrema()[3][1] > 0
    assert pintados > 10
    # na beira do exame, so os cortes que existem; fora dele, recusa
    ultimo = pedir(plano="axial", corte=0, vizinhos=8).json()["cortes"][-1]["corte"]
    assert pedir(plano="axial", corte=ultimo + 50, vizinhos=2).status_code == 422
    assert pedir(plano="axial", corte=2, vizinhos=9).status_code == 422


def test_endpoint_reslice_exige_workstation(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    ficha = criar_ficha(status=StatusCuradoria.APROVADA.value, tipo_radiografia="tomografia")
    hp = _auth_plano(client, db, criar_usuario, UserRole.professor, "pago")
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-reslice",
                   params={"nome": "Dente 36", "plano": "axial", "corte": 0}, headers=hp)
    assert r.status_code == 403, r.text


def test_volumetria_na_camada_pessoal(client, db, criar_usuario, criar_ficha, tomografia_simulada):
    # PR 2 da pintura pessoal: a volumetria (3D/volume) funciona sobre a camada
    # pessoal quando pedido com pessoal=true; a oficial segue separada.
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar_pessoal(client, h, ficha.id, "Dente 36", 2, (4, 2, 8, 6))
    _pintar_pessoal(client, h, ficha.id, "Dente 36", 5, (4, 2, 8, 6))
    # a camada OFICIAL está vazia -> 404 sem pessoal
    assert client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36"}, headers=h).status_code == 404
    # com pessoal=true, acha a estrutura pintada por mim
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36", "pessoal": "true"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["nome"] == "Dente 36"
    # volume leve na camada pessoal
    v = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura-volume", params={"nome": "Dente 36", "pessoal": "true"}, headers=h).json()
    assert v["volume_cm3"] > 0 and v["uso"] == "ensino_pesquisa"


# ---------------------------------------------------------------------------
# P1-03 (22/12/2026): vãos grandes entre cortes axiais pintados são pulados pela
# interpolação. O volume fica "furado" e SUBESTIMA — então avisamos o usuário.
def test_lacunas_axiais_grandes_detecta_vao_distante():
    grade = s3.GradeVolume(cortes=40, linhas=8, colunas=12, espacamento=(2.0, 0.5, 0.5))
    cx = (2, 4, 5, 7)
    longe = [s3.FatiaPintada("axial", 0, _m(8, 12, cx)), s3.FatiaPintada("axial", 20, _m(8, 12, cx))]
    assert s3.lacunas_axiais_grandes(longe, grade) == [(0, 20)]  # vão 19 > 12
    perto = [s3.FatiaPintada("axial", 0, _m(8, 12, cx)), s3.FatiaPintada("axial", 5, _m(8, 12, cx))]
    assert s3.lacunas_axiais_grandes(perto, grade) == []  # vão 4 <= 12


def test_aviso_lacunas_so_quando_interpola_e_ha_vao():
    from app.modules.segmentacoes_router import _aviso_lacunas

    grade = s3.GradeVolume(cortes=40, linhas=8, colunas=12, espacamento=(2.0, 0.5, 0.5))
    cx = (2, 4, 5, 7)
    longe = [s3.FatiaPintada("axial", 0, _m(8, 12, cx)), s3.FatiaPintada("axial", 20, _m(8, 12, cx))]
    perto = [s3.FatiaPintada("axial", 0, _m(8, 12, cx)), s3.FatiaPintada("axial", 3, _m(8, 12, cx))]
    # com interpolação e vão grande: avisa
    assert _aviso_lacunas(longe, grade, interpolar=True) is not None
    # sem interpolação: o usuário já sabe que só conta o pintado -> sem aviso
    assert _aviso_lacunas(longe, grade, interpolar=False) is None
    # sem vão grande: sem aviso
    assert _aviso_lacunas(perto, grade, interpolar=True) is None


def test_tons_da_estrutura_so_dentro_da_tinta_e_no_voxel_certo(client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    # RDX-362: cada voxel do exame simulado tem um valor so dele; o que sai e so o dos pintados, no lugar
    from app.modules.reconstrucao import fonte

    exame = (np.arange(10 * 8 * 12).reshape(10, 8, 12) * 2 + 1000).astype(np.int16)
    lidas = []

    def _cv(g, recorte):
        lidas.append(recorte)
        l0, l1, c0, c1 = recorte
        return type("V", (), {"dados": exame[:, l0:l1, c0:c1]})()

    monkeypatch.setattr(fonte, "carregar_volume", _cv)
    # escala do aparelho: valor = 1000 + 2 x HU
    monkeypatch.setattr(fonte, "escala_do_exame", lambda g: (2.0, 1000.0, False))
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    _pintar(client, h, ficha.id, "Dente 36", "axial", 3, (5, 3, 7, 5))
    url = f"/segmentacoes/ficha/{ficha.id}/estrutura3d"

    sem = client.get(url, params={"nome": "Dente 36"}, headers=h).json()
    assert "tons" not in sem and not lidas  # so quem pede le o exame
    j = client.get(url, params={"nome": "Dente 36", "tons": "true"}, headers=h).json()
    assert {k: v for k, v in j.items() if k not in ("tons", "tons_em_hu")} == sem
    assert j["tons_em_hu"] is False
    tons = np.frombuffer(base64.b64decode(j["tons"]), dtype="<i2")
    assert len(tons) == j["voxels_pintados"]
    tinta = s3.desempacotar(j["dados"], j["dimensoes"])
    dx, dy, dz = j["espacamento_mm"]
    x0, y0, z0 = (round(o / e) for o, e in zip(j["origem_mm"], (dx, dy, dz)))
    nx, ny, nz = j["dimensoes"]
    esperado = ((exame[z0:z0 + nz, y0:y0 + ny, x0:x0 + nx].astype(int) - 1000) // 2)[tinta]
    assert tons.tolist() == esperado.tolist()
    assert len(set(tons.tolist())) == len(tons)
    assert lidas == [(2, 6, 4, 8)]  # so a caixa da tinta


def test_tons_so_para_quem_ve_a_pintura(client, db, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))
    _mock_hu(monkeypatch, 1000)
    url, pedido = f"/segmentacoes/ficha/{ficha.id}/estrutura3d", {"nome": "Dente 36", "tons": "true"}
    assert "tons" in client.get(url, params=pedido, headers=h).json()
    # ficha ainda em analise: nao e de quem estuda. Sem o plano, nem o 3D. Sem entrar, nada
    estudante = _auth_plano(client, db, criar_usuario, UserRole.estudante, "workstation")
    sem_plano = _auth_plano(client, db, criar_usuario, UserRole.estudante, "pago")
    for cabecalho, codigo in ((estudante, 404), (sem_plano, 403), ({}, 401)):
        client.cookies.clear()
        r = client.get(url, params=pedido, headers=cabecalho)
        assert r.status_code == codigo and "tons" not in r.json()


def test_tons_que_nao_dao_para_ler_dizem_por_que(client, criar_usuario, criar_ficha, tomografia_simulada, monkeypatch):
    from app.modules.reconstrucao import fonte

    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value, tipo_radiografia="tomografia")
    h = _auth(client, criar_usuario)
    _pintar(client, h, ficha.id, "Dente 36", "axial", 2, (4, 2, 8, 6))

    def _falha(g, recorte):
        raise ValueError("Os cortes têm espaçamento irregular.")

    monkeypatch.setattr(fonte, "carregar_volume", _falha)
    r = client.get(f"/segmentacoes/ficha/{ficha.id}/estrutura3d", params={"nome": "Dente 36", "tons": "true"}, headers=h)
    assert (r.status_code, r.json()["detail"]) == (422, "Os cortes têm espaçamento irregular.")  # sem culpar a pintura
