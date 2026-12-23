"""RDX-035 (R-01): da para voltar a pintura a uma versao anterior."""

from datetime import timedelta

import numpy as np
import pytest

from app.modules import segmentacoes_versoes as modulo
from app.modules.curations import StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.segmentacoes import recortar_mascara
from app.modules.segmentacoes_versoes import SegmentacaoVersao
from app.modules.substituir_instancia import substituir_arquivo
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token
from tests.test_geometria_imagem import _dicom, _radiografia
from tests.test_girar_imagem import OrthancFalso
from tests.test_segmentacoes import _matriz, _nova, _png

GRANDE, MAIOR, PEQUENA = (5, 2, 15, 10), (5, 2, 16, 10), (5, 2, 7, 4)


@pytest.fixture(params=["segmentacoes-pessoais", "segmentacoes"])
def pintura(request, client, criar_usuario, criar_ficha):
    """Uma estrutura pintada numa das duas areas, com atalhos para gravar e listar."""
    h = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))
    ficha = criar_ficha(status=StatusCuradoria.EM_ANALISE.value)
    nova = client.post(f"/{request.param}/ficha/{ficha.id}", json=_nova(caixa=(0, 0, 0, 0)), headers=h).json()

    class P:
        rota, cabecalho, ficha_id, imagem_id = f"/{request.param}/{nova['id']}", h, ficha.id, ficha.orthanc_reference_id

        def gravar(self, caixa=None, **outros):
            r = client.patch(self.rota, json=outros or {"mascara": _png(caixa=caixa)}, headers=h)
            assert r.status_code == 200, r.text
            return r.json()

        def versoes(self):
            r = client.get(f"{self.rota}/versoes", headers=h)
            assert r.status_code == 200, r.text
            return r.json()["itens"]

    p = P()
    yield p
    client.delete(p.rota, headers=h)


def test_volta_ao_que_era(pintura):
    antes = pintura.gravar(GRANDE)
    assert pintura.versoes() == []  # a estrutura nasceu vazia: nada para guardar
    pintura.gravar(PEQUENA)
    (v,) = pintura.versoes()
    assert v["mascara"] == antes["mascara"] and v["pixels"] == 80 and v["salva_em"] == antes["atualizado_em"]
    # voltar e gravar o desenho antigo
    assert pintura.gravar(mascara=v["mascara"])["mascara"] == antes["mascara"]


def test_tracos_seguidos_nao_enchem_mas_apagar_sempre_guarda(pintura, monkeypatch):
    pintura.gravar(GRANDE)
    pintura.gravar(MAIOR)  # a primeira troca guarda
    pintura.gravar(GRANDE)  # logo depois, e perdeu pouco: nao guarda
    assert [v["pixels"] for v in pintura.versoes()] == [80]
    pintura.gravar(PEQUENA)  # perdeu quase tudo
    assert [v["pixels"] for v in pintura.versoes()] == [80, 80]
    monkeypatch.setattr(modulo, "INTERVALO", timedelta(0))
    pintura.gravar(GRANDE)
    assert [v["pixels"] for v in pintura.versoes()] == [4, 80, 80]
    # mesmo desenho, nome ou cor: nao ha versao nova
    pintura.gravar(GRANDE)
    pintura.gravar(cor="#009e73")
    assert len(pintura.versoes()) == 3


def test_trocar_por_outro_desenho_do_mesmo_tamanho_guarda(pintura):
    pintura.gravar(GRANDE)
    pintura.gravar(MAIOR)
    pintura.gravar((20, 2, 32, 10))  # logo depois, maior, em outro lugar: o anterior sumiu inteiro
    assert [v["pixels"] for v in pintura.versoes()] == [88, 80]


def test_ao_encher_fica_a_mais_antiga_e_a_mais_nova(pintura, monkeypatch):
    monkeypatch.setattr(modulo, "INTERVALO", timedelta(0))
    monkeypatch.setattr(modulo, "MAX_VERSOES", 4)
    for largura in range(1, 11):
        pintura.gravar((0, 0, largura, 1))
    pixels = [v["pixels"] for v in pintura.versoes()]
    assert len(pixels) == 4 and pixels[0] == 9 and pixels[-1] == 1
    # se envios ao mesmo tempo passarem do limite, o seguinte corrige
    monkeypatch.setattr(modulo, "MAX_VERSOES", 3)
    pintura.gravar((0, 0, 11, 1))
    assert len(pintura.versoes()) == 3


def test_ninguem_mais_ve(client, pintura, criar_usuario):
    pintura.gravar(GRANDE)
    pintura.gravar(PEQUENA)
    aluno = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))
    assert client.get(f"{pintura.rota}/versoes", headers=aluno).status_code in (403, 404)
    assert client.get(f"{pintura.rota}/versoes").status_code == 401
    if "pessoais" in pintura.rota:
        colega = cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))
        assert client.get(f"{pintura.rota}/versoes", headers=colega).status_code == 404


def test_girar_a_imagem_gira_as_versoes(client, db, pintura, monkeypatch):
    orthanc = OrthancFalso(monkeypatch)
    orthanc.guardar(db.get(OrthancReference, pintura.imagem_id).orthanc_id, _dicom(_radiografia(120, 200)))
    pintura.gravar(GRANDE)
    pintura.gravar(PEQUENA)
    original = _matriz(pintura.versoes()[0]["mascara"])
    r = client.post(f"/curation/imagem/{pintura.imagem_id}/girar", json={"graus": 90}, headers=pintura.cabecalho)
    assert r.status_code == 200, r.text
    assert np.array_equal(_matriz(pintura.versoes()[0]["mascara"]), np.rot90(original, -1))


def test_recortar_a_imagem_acerta_o_total_da_versao(client, db, pintura, monkeypatch):
    orthanc = OrthancFalso(monkeypatch)
    ref = db.get(OrthancReference, pintura.imagem_id)
    orthanc.guardar(ref.orthanc_id, _dicom(_radiografia(200, 400)))
    pintura.gravar(GRANDE)
    pintura.gravar(PEQUENA)
    substituir_arquivo(
        db, ref, _dicom(_radiografia(200, 100)), acao="moldura_recortada", detalhes="teste.", usuario_id=None,
        marcacoes=lambda m: m or [], ponto=lambda x, y: (x, y), mascara=lambda png: recortar_mascara(png, (0, 0, 100, 200), 400, 200),
    )
    (v,) = pintura.versoes()
    assert v["pixels"] == _matriz(v["mascara"]).sum() == 5 * 8


def test_apagar_a_estrutura_leva_as_versoes(client, db, pintura):
    pintura.gravar(GRANDE)
    pintura.gravar(PEQUENA)
    ids = [v["id"] for v in pintura.versoes()]
    assert client.delete(pintura.rota, headers=pintura.cabecalho).status_code in (200, 204)
    assert db.query(SegmentacaoVersao).filter(SegmentacaoVersao.id.in_(ids)).count() == 0
