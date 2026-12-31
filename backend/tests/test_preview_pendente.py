"""
Miniatura das imagens sem ficha (Triagem da modalidade), RDX-303: versao leve
para escolher, e o banco livre enquanto o servidor de imagens desenha.
"""

import io

import pytest
from PIL import Image

from app.core.database import engine
from app.modules import orthanc_client
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


def _png(largura: int, altura: int) -> bytes:
    saida = io.BytesIO()
    Image.new("L", (largura, altura), 128).save(saida, format="PNG")
    return saida.getvalue()


@pytest.fixture()
def curador(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.curador).email))


def test_versao_leve_so_quando_pedida(client, curador, criar_ficha, monkeypatch):
    ref = criar_ficha().orthanc_reference_id
    original = _png(3000, 2000)
    monkeypatch.setattr(orthanc_client, "obter_preview_instancia", lambda i: original)

    r = client.get(f"/curation/{ref}/preview?tamanho=ampliada", headers=curador)
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    assert r.headers["content-disposition"].endswith('.jpg"')
    with Image.open(io.BytesIO(r.content)) as img:
        assert img.size == (400, 267)

    # sem o parametro: resolucao completa, como sempre (Pintura e marcacao usam esta)
    r = client.get(f"/curation/{ref}/preview", headers=curador)
    assert r.headers["content-type"] == "image/png" and r.content == original
    assert client.get(f"/curation/{ref}/preview?tamanho=gigante", headers=curador).status_code == 422


def test_versao_leve_segue_a_mesma_permissao(client, criar_usuario, criar_ficha):
    ref = criar_ficha().orthanc_reference_id
    estudante = cabecalho_auth(obter_token(client, criar_usuario().email))
    assert client.get(f"/curation/{ref}/preview?tamanho=ampliada", headers=estudante).status_code == 403


def test_nao_segura_o_banco_enquanto_a_imagem_e_desenhada(client, curador, criar_ficha, monkeypatch):
    ref = criar_ficha().orthanc_reference_id
    antes = engine.pool.checkedout()
    em_uso = []
    monkeypatch.setattr(orthanc_client, "obter_preview_instancia", lambda i: em_uso.append(engine.pool.checkedout()) or _png(10, 10))
    assert client.get(f"/curation/{ref}/preview", headers=curador).status_code == 200
    assert em_uso == [antes]
