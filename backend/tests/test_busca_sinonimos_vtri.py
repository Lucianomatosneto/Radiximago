"""
SINONIMOS EM INGLES/ESPANHOL ENCONTRAM O QUE O CURADOR MARCOU EM PORTUGUES
(29/11/2026 - pedido do Luciano).

O curador marca o achado "Cárie em dentina" (ficha). O vocabulario (VTRI)
tem o termo "Cárie em dentina" com os sinonimos "dentin caries" (en) e
"caries de dentina" (es). Quem escolhe esse termo na Pesquisa avancada
(achado pelo sinonimo na caixa de termos) recebe a imagem, sem nenhuma
mudanca na classificacao do curador. Vale tambem para as regioes.
"""

import json
from pathlib import Path

import pytest

from app.modules.achados import Achado
from app.modules.users import UserRole
from app.modules.vocabulario import SinonimoTermo, TermoVocabulario, normalizar
from app.modules.vocabulario_ponte import NOMES_PT_REGIOES, achado_do_termo, regiao_do_termo
from tests.conftest import cabecalho_auth, obter_token

RAIZ = Path(__file__).resolve().parents[2]


@pytest.fixture()
def h(client, criar_usuario):
    return cabecalho_auth(obter_token(client, criar_usuario(perfil=UserRole.estudante).email))


def _termo(db, nome, sinonimos):
    n = normalizar(nome)
    termo = db.query(TermoVocabulario).filter_by(termo_normalizado=n).first()
    criado = termo is None
    if criado:
        termo = TermoVocabulario(termo=nome, termo_normalizado=n, categoria="achado")
        db.add(termo)
        db.flush()
        antes = None
    else:  # ja existe no banco de teste (ex.: carga do VTRI): liga so durante o teste
        antes = (termo.ativo, termo.na_busca)
        termo.ativo, termo.na_busca = True, True
    novos = []
    for s in sinonimos:
        if not db.query(SinonimoTermo).filter_by(sinonimo_normalizado=normalizar(s)).first():
            sin = SinonimoTermo(termo_id=termo.id, sinonimo=s, sinonimo_normalizado=normalizar(s))
            db.add(sin)
            novos.append(sin)
    db.commit()
    return termo, criado, novos, antes


def _ids(client, h, termo_id):
    r = client.get("/search", params={"limit": 200, "termos": f"vocab:{termo_id}"}, headers=h)
    assert r.status_code == 200, r.text
    return {i["curation_id"] for i in r.json()["itens"]}


def test_ponte_por_nome():
    assert achado_do_termo(normalizar("Cárie em dentina")) == "carie_dentina"
    assert achado_do_termo(normalizar("Dente incluso/impactado")) == "dente_incluso"
    assert regiao_do_termo(normalizar("Região periapical")) == "regiao_periapical"
    assert achado_do_termo(normalizar("Plasmablastic Lymphoma")) is None


def test_nomes_das_regioes_iguais_aos_da_tela():
    pt = json.loads((RAIZ / "frontend/messages/pt.json").read_text(encoding="utf-8"))
    assert pt["Curadoria"]["achadosEstruturados"]["regioes"] == NOMES_PT_REGIOES


@pytest.mark.parametrize(("nome", "campo", "valor"), [
    ("Cárie em dentina", "tipo", "carie_dentina"),
    ("Região periapical", "regiao_anatomica", "regiao_periapical"),
])
def test_sinonimo_em_ingles_ou_espanhol_acha_a_marcacao_do_curador(client, db, h, criar_ficha, nome, campo, valor):
    ficha = criar_ficha()
    outra = criar_ficha()  # sem esse achado: nao pode aparecer
    dados = {"tipo": "carie_dentina" if campo == "tipo" else "cisto", "dentes": [36]}
    if campo == "regiao_anatomica":
        dados["regiao_anatomica"] = valor
    db.add(Achado(curation_id=ficha.id, **dados))
    db.add(Achado(curation_id=outra.id, tipo="calculo_dentario", regiao_anatomica="coroa", dentes=[11]))
    db.commit()
    termo, criado, novos, antes = _termo(db, nome, [f"{nome} (en teste)", f"{nome} (es teste)"])
    try:
        ids = _ids(client, h, termo.id)
        assert ficha.id in ids and outra.id not in ids
        # a classificacao do curador continua a mesma
        db.expire_all()
        assert {a.tipo for a in db.query(Achado).filter_by(curation_id=ficha.id)} == {dados["tipo"]}
    finally:
        db.query(Achado).filter(Achado.curation_id.in_([ficha.id, outra.id])).delete(synchronize_session=False)
        for s in novos:
            db.delete(s)
        if criado:
            db.delete(termo)
        else:
            termo.ativo, termo.na_busca = antes
        db.commit()


def test_nomes_das_regioes_iguais_na_tela_de_busca():
    """A ponte da tela (frontend/src/lib/nomesPtAchados.ts) usa os mesmos nomes."""
    import re

    ts = (RAIZ / "frontend/src/lib/nomesPtAchados.ts").read_text(encoding="utf-8")
    bloco = ts.split("NOMES_PT_REGIOES", 1)[1].split("}", 1)[0]
    assert dict(re.findall(r"(\w+): '([^']+)'", bloco)) == NOMES_PT_REGIOES
