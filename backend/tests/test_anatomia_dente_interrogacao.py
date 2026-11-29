"""
"?" AUTOMATICO DAS MARCACOES: ANATOMIA DO DENTE + DESCRICAO DO ACHADO
(29/11/2026 - pedido do Luciano; Relatorio de auditoria, pontos 09 e 34).

- GET /anatomia/dentes/{fdi}: qualquer usuario logado; dente fora da FDI ->
  404; dente sem material aprovado -> "pendente" (nada inventado);
- com material no conteudo.json, o texto e a imagem aparecem;
- a imagem so e lida de dentro da pasta (nome simples "11.png");
- a marcacao aceita "dentes" (FDI) e recusa numero fora da FDI.
"""

import json

import pytest
from pydantic import ValidationError

from app.modules import anatomia_dentaria
from app.modules.curation.schemas import Marcacao
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.fixture()
def cab(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


@pytest.fixture()
def conteudo_teste(tmp_path, monkeypatch):
    """Troca a pasta do conteudo por uma temporaria (o arquivo real fica intocado)."""
    (tmp_path / "11.png").write_bytes(b"\x89PNG\r\n\x1a\nteste")
    (tmp_path / "conteudo.json").write_text(json.dumps({"dentes": {
        "11": {"descricao": "Texto anatômico de teste.", "fonte": "Fonte de teste", "imagem": "11.png"},
        "21": {"descricao": "Outro texto.", "imagem": "../conteudo.json"},
    }}), encoding="utf-8")
    monkeypatch.setattr(anatomia_dentaria, "PASTA", tmp_path)
    monkeypatch.setattr(anatomia_dentaria, "ARQUIVO", tmp_path / "conteudo.json")
    yield


def test_exige_login(client):
    assert client.get("/anatomia/dentes/11").status_code == 401


def test_dente_fora_da_fdi_e_404(client, cab):
    assert client.get("/anatomia/dentes/19", headers=cab).status_code == 404
    assert client.get("/anatomia/dentes/99/imagem", headers=cab).status_code == 404


def test_dente_sem_material_fica_pendente(client, cab):
    r = client.get("/anatomia/dentes/46", headers=cab)
    assert r.status_code == 200
    assert r.json() == {"dente": 46, "deciduo": False, "descricao": None, "fonte": None, "tem_imagem": False, "pendente": True}
    assert client.get("/anatomia/dentes/46/imagem", headers=cab).status_code == 404


def test_dente_com_material_mostra_texto_e_imagem(client, cab, conteudo_teste):
    r = client.get("/anatomia/dentes/11", headers=cab).json()
    assert r["descricao"] == "Texto anatômico de teste." and r["fonte"] == "Fonte de teste"
    assert r["tem_imagem"] is True and r["pendente"] is False
    img = client.get("/anatomia/dentes/11/imagem", headers=cab)
    assert img.status_code == 200 and img.content.startswith(b"\x89PNG")


def test_imagem_nunca_sai_da_pasta(client, cab, conteudo_teste):
    r = client.get("/anatomia/dentes/21", headers=cab).json()
    assert r["tem_imagem"] is False
    assert client.get("/anatomia/dentes/21/imagem", headers=cab).status_code == 404


def test_marcacao_guarda_dentes_fdi():
    m = Marcacao(id="m1", tipo="seta", x1=0.1, y1=0.1, x2=0.2, y2=0.2, achado="carie", dentes=[21, 11, 11],
                 achado_rotulo="Cárie em dentina")
    assert m.dentes == [11, 21] and m.achado_rotulo == "Cárie em dentina"
    with pytest.raises(ValidationError):
        Marcacao(id="m2", tipo="seta", x1=0.1, y1=0.1, x2=0.2, y2=0.2, dentes=[19])


def test_basta_salvar_a_imagem_com_o_numero_do_dente(client, cab, tmp_path, monkeypatch):
    """Sem cadastro: 12.jpg salvo na pasta aparece no '?' do dente 12; o 13 nao tem."""
    (tmp_path / "12.jpg").write_bytes(b"\xff\xd8\xffteste")
    (tmp_path / "conteudo.json").write_text('{"dentes": {}}', encoding="utf-8")
    monkeypatch.setattr(anatomia_dentaria, "PASTA", tmp_path)
    monkeypatch.setattr(anatomia_dentaria, "ARQUIVO", tmp_path / "conteudo.json")
    r = client.get("/anatomia/dentes/12", headers=cab).json()
    assert r["tem_imagem"] is True and r["pendente"] is True  # imagem sim, texto ainda nao
    assert client.get("/anatomia/dentes/12/imagem", headers=cab).content.startswith(b"\xff\xd8")
    assert client.get("/anatomia/dentes/13", headers=cab).json()["tem_imagem"] is False
