"""
FICHA DO ACHADO NO "?" (29/11/2026 - pedido do Luciano): ao marcar carie, o
"?" mostra definicao + principais achados radiograficos + imagem ilustrativa.

- exige login;
- "Cárie em dentina" sem ficha propria usa a ficha do grupo "carie";
- so aparece ficha "aprovado": true (rascunho nao vaza para a tela);
- nunca usa a ficha de outro achado;
- imagem so por codigo da lista fechada (sem caminho do usuario);
- o arquivo real tem a carie aprovada e os 26 achados da ficha em rascunho.
"""

import json

import pytest

from app.modules import descritores_achados
from app.modules.prancha import ALTERACOES
from app.modules.users import UserRole
from tests.conftest import cabecalho_auth, obter_token


@pytest.fixture()
def cab(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


@pytest.fixture()
def conteudo_teste(tmp_path, monkeypatch):
    (tmp_path / "carie.png").write_bytes(b"\x89PNG\r\n\x1a\nteste")
    (tmp_path / "conteudo.json").write_text(json.dumps({
        "grupos": {"carie": {"nome": "Cárie Dental", "definicao": "Def. grupo.", "achados_radiograficos": ["A", " ", "B"], "fonte": "F", "aprovado": True}},
        "achados": {
            "carie_secundaria": {"definicao": "Def. secundaria.", "achados_radiograficos": ["S"], "aprovado": True},
            "lesao_periapical": {"definicao": "Rascunho.", "achados_radiograficos": ["R"], "aprovado": False},
        },
    }), encoding="utf-8")
    monkeypatch.setattr(descritores_achados, "PASTA", tmp_path)
    monkeypatch.setattr(descritores_achados, "ARQUIVO", tmp_path / "conteudo.json")


def test_exige_login(client):
    assert client.get("/descritores/ficha", params={"texto": "Cárie"}).status_code == 401


def test_achado_sem_ficha_propria_usa_a_do_grupo(client, cab, conteudo_teste):
    r = client.get("/descritores/ficha", params={"texto": "Cárie em dentina"}, headers=cab)
    assert r.status_code == 200
    d = r.json()
    assert (d["codigo"], d["origem"], d["nome"], d["imagem"]) == ("carie_dentina", "carie", "Cárie Dental", "carie")
    assert d["achados_radiograficos"] == ["A", "B"]


def test_ficha_propria_tem_preferencia(client, cab, conteudo_teste):
    d = client.get("/descritores/ficha", params={"texto": "Cárie secundária (sob restauração)"}, headers=cab).json()
    assert d["origem"] == "carie_secundaria" and d["definicao"] == "Def. secundaria."
    assert d["imagem"] == "carie"  # sem imagem propria: a do grupo


@pytest.mark.parametrize("texto", ["Lesão periapical", "Cisto", "texto qualquer", "../conteudo.json"])
def test_rascunho_ou_desconhecido_nao_aparece(client, cab, conteudo_teste, texto):
    assert client.get("/descritores/ficha", params={"texto": texto}, headers=cab).status_code == 404


def test_imagem_por_codigo_e_lista_fechada(client, cab, conteudo_teste):
    assert client.get("/descritores/imagem/carie", headers=cab).status_code == 200
    for codigo in ("cisto", "conteudo", "..%2Fconteudo.json", "carie.png"):
        assert client.get(f"/descritores/imagem/{codigo}", headers=cab).status_code == 404


def test_arquivo_real_carie_aprovada_e_rascunhos_completos():
    dados = json.loads((descritores_achados.PASTA / "conteudo.json").read_text(encoding="utf-8"))
    assert dados["grupos"]["carie"]["aprovado"] is True
    assert set(dados["achados"]) == set(ALTERACOES)  # um rascunho para cada achado da ficha
    for codigo, entrada in dados["achados"].items():
        assert entrada["aprovado"] is False, codigo  # so entra com validacao
        assert entrada["definicao"] and len(entrada["achados_radiograficos"]) >= 2
    assert descritores_achados.caminho_imagem("carie") is not None
