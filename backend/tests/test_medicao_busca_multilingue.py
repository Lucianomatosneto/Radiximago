"""
DeCS 2026 - fase F6: a medicao da busca multilingue (07/12/2026).
Dados INVENTADOS (vocab_ficticio_*.xml, codigos D9xxxxx), fonte com sigla
aleatoria. Confere a conta (precisao, revocacao, F1), a linha de base sem o
DeCS, que ligacao rejeitada fica de fora, que nada e gravado e que o
resultado nao leva textos do DeCS (licenca).
"""

import json

from sqlalchemy import func, select

from app.modules.terminologia import avaliacao
from app.modules.vocabulario import CurationTermo
from app.modules.vocabulario_ligacao import VocabularioMapeamento
from tests.test_busca_multilingue_decs import (
    cenario,  # noqa: F401 - fixture reaproveitada
)


def test_conta_contagem():
    c = avaliacao.Contagem()
    c.somar({1, 2, 3, 4}, {1, 2, 9})      # P=2/3 R=2/4
    c.somar({5}, set())                    # nada achado: F1 0
    r = c.resumo()
    assert (r["acertos"], r["imagens_achadas"], r["imagens_relevantes"]) == (2, 3, 5)
    assert r["precisao_micro"] == round(2 / 3, 4) and r["revocacao_micro"] == 0.4
    assert r["f1_macro"] == round((2 * (2 / 3) * 0.5 / (2 / 3 + 0.5)) / 2, 4)


def test_medicao_com_e_sem_a_ponte_do_decs(db, cenario, criar_ficha, monkeypatch):  # noqa: F811
    monkeypatch.setattr(avaliacao.busca_decs, "SIGLA_BUSCA", avaliacao.busca_decs.SIGLA_BUSCA)
    relevante, outra, rejeitada = criar_ficha(), criar_ficha(), criar_ficha()
    db.add(CurationTermo(curation_id=relevante.id, termo_id=cenario["a"].id))   # D900001 (a conferir)
    db.add(CurationTermo(curation_id=rejeitada.id, termo_id=cenario["b"].id))   # D900002 (rejeitada)
    db.commit()
    antes = db.scalar(select(func.count()).select_from(VocabularioMapeamento))
    try:
        r = avaliacao.medir(db)
        assert r["ligacoes_nao_rejeitadas"] == 1 and r["ligacoes_medidas"] == 1
        com, sem = r["com_ponte_decs"], r["sem_ponte_decs"]
        # pt, en, es-ES tem nome preferido nos arquivos inventados; com a ponte, a
        # imagem relevante e achada em todos e nenhuma outra entra
        for idioma in ("pt", "en", "es-ES"):
            assert com[idioma]["consultas"] == 1, idioma
            assert com[idioma]["revocacao_micro"] == 1.0 and com[idioma]["precisao_micro"] == 1.0, idioma
            assert sem[idioma]["revocacao_micro"] == 0.0, idioma  # sem o DeCS o termo nao e alcancado
        assert r["por_situacao_da_ligacao"]["a_conferir"]["consultas"] >= 3
        assert r["autocompletar_ms"]["amostra"] > 0 and r["autocompletar_ms"]["p95"] >= 0
        # licenca: nenhum texto do DeCS no resultado
        texto = json.dumps(r, ensure_ascii=False).lower()
        assert "fictional" not in texto and "fictícia" not in texto and "ficticia" not in texto
        # nada gravado
        assert db.scalar(select(func.count()).select_from(VocabularioMapeamento)) == antes
        assert outra.id  # a outra ficha so existe para nao ser achada
    finally:
        db.query(CurationTermo).filter(CurationTermo.curation_id.in_([relevante.id, rejeitada.id])).delete()
        db.commit()


def test_sem_edicao_ativa(db, monkeypatch):
    monkeypatch.setattr(avaliacao.busca_decs, "SIGLA_BUSCA", "NAOEXISTE")
    assert "erro" in avaliacao.medir(db)
