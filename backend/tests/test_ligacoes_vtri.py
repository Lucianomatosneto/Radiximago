"""
LIGACOES DO VTRI POR TIPO DE RELACAO (29/11/2026 - recomendacao aceita pelo
Luciano). Termos sem achado de mesmo nome na ficha (ex.: "Granuloma
Periapical") encontram o que o curador marca pela tabela
app/assets/vocabulario/ligacoes_vtri.json:
- a tabela so usa valores que existem na ficha (achados, regioes, grupos,
  situacoes, estruturas) e cada termo aparece uma vez;
- sinonimo / mais amplo / mais especifico / anatomia trazem as fichas certas;
- "mais especifico" devolve um aviso para a tela;
- a classificacao do curador nao muda.
"""

import json

import pytest

from app.modules.achados import Achado, RegiaoAnatomica, TipoAchado
from app.modules.busca_termos import GRUPOS_ACHADO
from app.modules.curations import EstruturaExtradental, SituacaoDente
from app.modules.users import UserRole
from app.modules.vocabulario import TermoVocabulario, normalizar
from app.modules.vocabulario_ponte import ARQUIVO_LIGACOES, RELACOES, ligacao_do_termo
from tests.conftest import cabecalho_auth, obter_token

VALIDOS = {
    "achados": {t.value for t in TipoAchado},
    "regioes": {r.value for r in RegiaoAnatomica},
    "grupos": set(GRUPOS_ACHADO),
    "situacoes": {s.value for s in SituacaoDente},
    "estruturas": {e.value for e in EstruturaExtradental},
}


def test_tabela_so_usa_valores_da_ficha():
    dados = json.loads(ARQUIVO_LIGACOES.read_text(encoding="utf-8"))
    nomes = [normalizar(i["termo"]) for i in dados["ligacoes"]]
    assert len(nomes) == len(set(nomes)) == 32
    for item in dados["ligacoes"]:
        assert item["relacao"] in RELACOES, item
        for campo, validos in VALIDOS.items():
            assert set(item.get(campo, [])) <= validos, (item["termo"], campo)
        if item["relacao"] != "sem_ligacao":
            assert any(item.get(c) for c in VALIDOS), item["termo"]


def test_tipos_de_relacao():
    assert ligacao_do_termo(normalizar("Granuloma Periapical"))["relacao"] == "mais_especifico"
    assert ligacao_do_termo(normalizar("Cárie Dentária"))["grupos"] == ["carie"]
    assert ligacao_do_termo(normalizar("Ápice Dentário"))["regioes"] == ["regiao_periapical"]
    assert ligacao_do_termo(normalizar("Cárie em dentina"))["relacao"] == "mesmo_nome"
    assert ligacao_do_termo(normalizar("Radiografia Dentária")) is None  # sem ligacao


@pytest.fixture()
def h(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


@pytest.fixture()
def termo_vocab(db):
    criados, religados = [], []

    def _criar(nome):
        n = normalizar(nome)
        t = db.query(TermoVocabulario).filter_by(termo_normalizado=n).first()
        if t is None:
            t = TermoVocabulario(termo=nome, termo_normalizado=n, categoria="achado")
            db.add(t)
            criados.append(t)
        else:  # ja existe no banco de teste: liga so durante o teste
            religados.append((t, t.ativo, t.na_busca))
            t.ativo, t.na_busca = True, True
        db.commit()
        return t

    yield _criar
    for t in criados:
        db.delete(t)
    for t, ativo, na_busca in religados:
        t.ativo, t.na_busca = ativo, na_busca
    db.commit()


def _buscar(client, h, termo_id):
    r = client.get("/search", params={"limit": 200, "termos": f"vocab:{termo_id}"}, headers=h)
    assert r.status_code == 200, r.text
    return {i["curation_id"] for i in r.json()["itens"]}, r.json()["avisos_termos"]


@pytest.mark.parametrize(("nome", "achado", "regiao", "aviso"), [
    ("Granuloma Periapical", "lesao_periapical", None, True),   # mais especifico
    ("Cárie Dentária", "carie_esmalte", None, False),           # mais amplo (grupo)
    ("Dente Impactado", "dente_incluso", None, False),          # sinonimo
    ("Ápice Dentário", "cisto", "regiao_periapical", False),    # anatomia
])
def test_termo_acha_o_que_o_curador_marcou(client, db, h, criar_ficha, termo_vocab, nome, achado, regiao, aviso):
    ficha, outra = criar_ficha(), criar_ficha()
    db.add(Achado(curation_id=ficha.id, tipo=achado, regiao_anatomica=regiao, dentes=[46]))
    db.add(Achado(curation_id=outra.id, tipo="calculo_dentario", regiao_anatomica="coroa", dentes=[11]))
    db.commit()
    termo = termo_vocab(nome)
    try:
        ids, avisos = _buscar(client, h, termo.id)
        assert ficha.id in ids and outra.id not in ids
        assert bool(avisos) is aviso
        if aviso:
            assert normalizar(avisos[0]["termo"]) == normalizar(nome) and "achado:lesao_periapical" in avisos[0]["mostrando"]
        db.expire_all()
        assert [a.tipo for a in db.query(Achado).filter_by(curation_id=ficha.id)] == [achado]  # classificacao intacta
    finally:
        db.query(Achado).filter(Achado.curation_id.in_([ficha.id, outra.id])).delete(synchronize_session=False)
        db.commit()


def test_situacao_e_estrutura(client, db, h, criar_ficha, termo_vocab):
    ausente, ateroma, nada = criar_ficha(), criar_ficha(), criar_ficha()
    ausente.situacao_dentes = {"36": ["ausente"]}
    ateroma.estruturas_extradentais = ["ateroma_carotideo"]
    db.commit()
    ids, _ = _buscar(client, h, termo_vocab("Boca Edêntula").id)
    assert ausente.id in ids and ateroma.id not in ids and nada.id not in ids
    ids, avisos = _buscar(client, h, termo_vocab("Estenose das Carótidas").id)
    assert ateroma.id in ids and ausente.id not in ids
    assert avisos and "estrutura:ateroma_carotideo" in avisos[0]["mostrando"]
