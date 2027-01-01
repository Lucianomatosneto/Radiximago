"""
N2-06 — CONVENÇÃO DE NUMERAÇÃO DOS CORTES AXIAIS (ataque com exame sintético).

O reteste do Luciano achou numeração INVERTIDA entre a Estação (Cornerstone, no
navegador) e a Pintura/painel de lesões (plano.png, no backend): o mesmo número
mostrava anatomias de extremos opostos.

Aqui provamos, com valores conhecidos, QUAL é a convenção do BACKEND (a que
Pintura, painel de lesões, Momentos e Aula usam). Isso fixa o "certo" para o qual
a Estação terá de se alinhar. O exame sintético tem duas marcas em extremos
opostos de z, em cantos diferentes:
  - MARCA_BASE  (z baixo)  no canto (24, 24) do corte;
  - MARCA_TOPO  (z alto)   no canto (96, 96) do corte.

Resultado esperado e testado:
  - o backend numera o corte axial por z CRESCENTE (índice 0 = corte mais baixo),
    então a MARCA_BASE aparece nos índices BAIXOS e a MARCA_TOPO nos ALTOS;
  - isso vale INDEPENDENTE da ordem que o Orthanc devolve as instâncias (a
    geometria normaliza pela posição z do DICOM).
Nenhuma imagem de paciente.
"""

import io

import numpy as np
import pytest

from app.modules import orthanc_client
from app.modules.reconstrucao import fonte
from app.modules.reconstrucao.motor import montar_volume
from tests.exame_sintetico import (
    NX,
    NY,
    ESP,
    MARCA_BASE,
    MARCA_TOPO,
    NZ,
    cortes_coronais,
    cortes_dicom,
    cortes_inclinados,
)

# posição das marcas no corte (voxel = pixel de saída, pois o axial não redimensiona)
PX_BASE = (int(round(MARCA_BASE.cy / ESP)), int(round(MARCA_BASE.cx / ESP)))  # (24, 24)
PX_TOPO = (int(round(MARCA_TOPO.cy / ESP)), int(round(MARCA_TOPO.cx / ESP)))  # (96, 96)
I_BASE = sum(MARCA_BASE.indices_z()) // 2   # índice no meio da marca da base
I_TOPO = sum(MARCA_TOPO.indices_z()) // 2   # índice no meio da marca do topo


def _servir_sintetico(monkeypatch, *, ordem="asc", com_escala=True, cortes=None):
    """Faz o orthanc_client servir o exame sintético. 'desc' devolve as
    instâncias na ordem inversa, para provar que a geometria normaliza."""
    mapa, ids = {}, []
    for i, ds in enumerate(cortes or cortes_dicom(com_escala=com_escala)):
        buf = io.BytesIO()
        ds.save_as(buf, write_like_original=False)
        oid = f"id-{i:03d}"
        mapa[oid] = buf.getvalue()
        ids.append(oid)
    if ordem == "desc":
        ids = ids[::-1]
    monkeypatch.setattr(orthanc_client, "obter_detalhes_instancia", lambda _id: {"ParentSeries": "serie-sint"})
    monkeypatch.setattr(orthanc_client, "listar_cortes_ordenados", lambda _s: list(ids))
    monkeypatch.setattr(orthanc_client, "obter_arquivo_instancia", lambda oid, **k: mapa[oid])
    monkeypatch.setattr(fonte, "buscar_calibracao", None)  # fator = 1 (sem DB)


def _claro(img, pos) -> bool:
    return img[pos] > 200


def _escuro(img, pos) -> bool:
    return img[pos] < 60


def test_backend_numera_axial_por_z_crescente(monkeypatch):
    _servir_sintetico(monkeypatch, ordem="asc")
    g = fonte.geometria("exame-sint")
    assert len(g.ids) == NZ
    base = fonte.imagem_do_plano(g, "axial", I_BASE)
    topo = fonte.imagem_do_plano(g, "axial", I_TOPO)
    # índice BAIXO mostra a marca da BASE (e não a do topo); e vice-versa
    assert _claro(base, PX_BASE) and _escuro(base, PX_TOPO), (base[PX_BASE], base[PX_TOPO])
    assert _claro(topo, PX_TOPO) and _escuro(topo, PX_BASE), (topo[PX_TOPO], topo[PX_BASE])


def test_numeracao_nao_depende_da_ordem_do_orthanc(monkeypatch):
    # mesmo quando o Orthanc devolve as instâncias de cima para baixo, a marca da
    # base continua no índice BAIXO (a geometria reordena por posição z do DICOM)
    _servir_sintetico(monkeypatch, ordem="desc")
    g = fonte.geometria("exame-sint")
    base = fonte.imagem_do_plano(g, "axial", I_BASE)
    assert _claro(base, PX_BASE) and _escuro(base, PX_TOPO)


def test_marcas_estao_em_extremos_opostos():
    # sanidade do exame: as marcas não se sobrepõem e estão em z opostos
    b0, b1 = MARCA_BASE.indices_z()
    t0, t1 = MARCA_TOPO.indices_z()
    assert b1 < t0, (b1, t0)       # base toda abaixo do topo
    assert PX_BASE != PX_TOPO      # cantos diferentes do corte


# ---------------------------------------------------------------- RDX-057: arquivo sem tamanho de pixel
def test_sem_tamanho_de_pixel_a_tomografia_abre_com_1_mm_por_pixel(monkeypatch):
    # respondia erro 500: a geometria lia o PixelSpacing direto
    _servir_sintetico(monkeypatch, com_escala=False)
    g = fonte.geometria("exame-sint")
    assert g.espacamento == pytest.approx((ESP, 1.0, 1.0))  # entre cortes, vale o arquivo
    assert _claro(fonte.imagem_do_plano(g, "axial", I_BASE), PX_BASE)
    volume = fonte.carregar_volume(g, (0, NY, 0, NX))
    assert volume.dados.shape == (NZ, NY, NX) and volume.espacamento == pytest.approx((ESP, 1.0, 1.0))


def test_sem_tamanho_de_pixel_calibrar_nao_muda_a_distancia_entre_cortes(monkeypatch):
    _servir_sintetico(monkeypatch, com_escala=False)
    monkeypatch.setattr(fonte, "buscar_calibracao", lambda _uid: ESP)
    g = fonte.geometria("exame-sint")
    assert g.espacamento == pytest.approx((ESP, ESP, ESP))
    assert g.z_inicial == pytest.approx(0.0)
    assert g.calibrado is False  # falta conferir no segundo objeto


def test_sem_tamanho_de_pixel_o_motor_de_calculo_tambem_monta_o_volume():
    volume = montar_volume(cortes_dicom(com_escala=False))
    assert volume.dados.shape == (NZ, NY, NX) and volume.espacamento == pytest.approx((ESP, 1.0, 1.0))


# ---------------------------------------------------------------- RDX-075: exame adquirido em outro plano
@pytest.mark.parametrize("ordem", ["asc", "desc"])
@pytest.mark.parametrize("cortes, ultimo", [(cortes_coronais, NY - 1), (cortes_inclinados, NZ - 1)])
def test_a_ordem_dos_cortes_nao_depende_de_como_o_orthanc_devolve(monkeypatch, ordem, cortes, ultimo):
    # em coronal a altura e igual em todos: pela altura, a ordem ficava a do Orthanc.
    # A Estacao conta na direcao linha x coluna da imagem (contaParaFrente, em contagem.ts)
    _servir_sintetico(monkeypatch, ordem=ordem, cortes=cortes())
    ids, primeiro, fim = fonte.de_baixo_para_cima(orthanc_client.listar_cortes_ordenados("serie-sint"))
    assert ids == [f"id-{i:03d}" for i in range(ultimo + 1)]
    assert (primeiro.InstanceNumber, fim.InstanceNumber) == (1, ultimo + 1)


def test_coronal_gravado_de_tras_para_a_frente(monkeypatch):
    # a coluna da imagem aponta para cima: linha x coluna inverte, e a contagem junto
    cortes = cortes_coronais()
    for ds in cortes:
        ds.ImageOrientationPatient = [1, 0, 0, 0, 0, 1]
    _servir_sintetico(monkeypatch, cortes=cortes)
    ids = fonte.de_baixo_para_cima(orthanc_client.listar_cortes_ordenados("serie-sint"))[0]
    assert ids[0] == f"id-{NY - 1:03d}"
