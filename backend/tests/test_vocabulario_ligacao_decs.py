"""
DeCS 2026 - fase F3: carga do VTRI conferida com o DeCS e ligacoes (06/12/2026).
Dados INVENTADOS (tests/dados/terminologia/vocab_ficticio_*.xml) carregados
numa fonte com sigla aleatoria - nunca toca no DeCS de verdade.

Requisitos cobertos:
- termo so com nome em ingles ganha o nome OFICIAL em portugues do DeCS;
- termo com nome da tela do Radix mantem o nome; diferenca vai para revisao
  e a ligacao entra como "proximo" (closeMatch), nao "igual";
- definicao pt do DeCS com a fonte; texto de curador NUNCA e trocado;
- sinonimos so do conceito PREFERIDO (conceito mais especifico nao e sinonimo);
- tudo nasce "a_conferir"; simulacao nao grava; repetir nao duplica;
- sem edicao ativa, nada acontece.
"""

import json
import uuid
from pathlib import Path

import pytest
from sqlalchemy import select, text

from app.modules.audit_logs import AuditLog
from app.modules.terminologia.importacao import MARCA_IMPORTADOR, MetadadosEdicao, aplicar, ativar, localizar_arquivos
from app.modules.terminologia.modelo import Edicao, Fonte
from app.modules.vocabulario import SinonimoTermo, TermoVocabulario, normalizar
from app.modules.vocabulario_ligacao import ACAO_LIGACAO, VocabularioMapeamento, VocabularioRotulo, ligar

PASTA = Path(__file__).parent / "dados" / "terminologia"
NOME_DECS_PT = "Lesão Dentária Fictícia"     # nome pt do D900001 no arquivo inventado
NOME_TELA = "Sinal Ósseo Diferente"           # nome da tela do Radix para o D900002 (o DeCS diz outro)


@pytest.fixture()
def ambiente(db):
    sigla = f"T{uuid.uuid4().hex[:12]}"
    local = f"Termo Local Teste {uuid.uuid4().hex[:6]}"
    ultimo_log = db.query(AuditLog.id).order_by(AuditLog.id.desc()).limit(1).scalar() or 0
    aplicar(db, localizar_arquivos(PASTA), MetadadosEdicao(sigla=sigla), normalizar, "teste")
    ativar(db, sigla, "2026", "teste")
    yield {"sigla": sigla, "local": local}
    db.rollback()
    nomes = [normalizar(n) for n in (NOME_DECS_PT, NOME_TELA, local)]
    db.query(TermoVocabulario).filter(TermoVocabulario.termo_normalizado.in_(nomes)).delete(synchronize_session=False)
    db.commit()
    db.execute(text(MARCA_IMPORTADOR))
    fonte_id = db.scalar(select(Fonte.id).where(Fonte.sigla == sigla))
    db.query(Edicao).filter(Edicao.fonte_id == fonte_id).delete(synchronize_session=False)
    db.query(Fonte).filter(Fonte.id == fonte_id).delete(synchronize_session=False)
    db.execute(text("SET LOCAL session_replication_role = replica"))
    db.query(AuditLog).filter(AuditLog.id > ultimo_log).delete(synchronize_session=False)
    db.commit()


def _itens(local):
    return [
        {"vtri_id": "VTRI-T00001", "termo": "Fictional Tooth Lesion", "idioma_rotulo": "en", "mesh_ui": "D900001",
         "codigo_decs": "VTRI-T00001;D900001", "categoria_radix": "achado",
         "definicao": "English definition (MeSH).", "definicao_fonte": "MeSH", "sinonimos": []},
        {"vtri_id": "VTRI-T00002", "termo": NOME_TELA, "idioma_rotulo": "pt", "mesh_ui": "D900002",
         "codigo_decs": "VTRI-T00002;D900002", "categoria_radix": "achado", "sinonimos": []},
        {"vtri_id": "VTRI-T00003", "termo": local, "idioma_rotulo": "pt", "mesh_ui": None, "codigo_decs": "VTRI-T00003",
         "categoria_radix": "outro", "sinonimos": [{"texto": f"{local} EN", "idioma": "en", "tipo": "preferido"}]},
        {"vtri_id": "VTRI-T00004", "termo": "English Only Without DeCS", "idioma_rotulo": "en", "mesh_ui": None,
         "sinonimos": []},
        {"vtri_id": "VTRI-T00005", "termo": "Code Not In DeCS", "idioma_rotulo": "en", "mesh_ui": "D999999",
         "sinonimos": []},
    ]


def _termo(db, nome):
    db.expire_all()
    return db.scalar(select(TermoVocabulario).where(TermoVocabulario.termo_normalizado == normalizar(nome)))


def test_sem_edicao_ativa_nao_faz_nada(db):
    with pytest.raises(RuntimeError, match="Nao ha edicao ativa"):
        ligar(db, _itens("x"), aplicar=True, sigla=f"T{uuid.uuid4().hex[:12]}")


def test_simulacao_nao_grava(db, ambiente):
    plano, _ = ligar(db, _itens(ambiente["local"]), aplicar=False, sigla=ambiente["sigla"])
    assert plano.nome_trocado_pelo_decs == 1 and len(plano.itens_carga) == 3
    assert _termo(db, NOME_DECS_PT) is None
    assert db.query(VocabularioMapeamento).filter(VocabularioMapeamento.descritor_ui == "D900001").count() == 0


def test_nome_em_ingles_vira_o_nome_oficial_em_portugues(db, ambiente):
    plano, r = ligar(db, _itens(ambiente["local"]), aplicar=True, sigla=ambiente["sigla"])
    termo = _termo(db, NOME_DECS_PT)
    assert termo is not None and termo.codigo_decs == "D900001"
    assert termo.definicao == "Definição inventada para testes." and "BIREME" in termo.definicao_fonte
    sinonimos = {s.sinonimo for s in db.scalars(select(SinonimoTermo).where(SinonimoTermo.termo_id == termo.id))}
    assert {"Lesões Fictícias", "Fictional Tooth Lesion"} <= sinonimos
    assert "Mancha Fictícia" not in sinonimos  # conceito mais especifico (M900002) NAO e sinonimo
    ligacao = db.scalar(select(VocabularioMapeamento).where(VocabularioMapeamento.termo_id == termo.id))
    assert (ligacao.descritor_ui, ligacao.tipo, ligacao.situacao) == ("D900001", "exactMatch", "a_conferir")
    rotulos = {r.idioma: (r.rotulo, r.origem, r.situacao) for r in
               db.scalars(select(VocabularioRotulo).where(VocabularioRotulo.termo_id == termo.id))}
    assert rotulos["pt"] == (NOME_DECS_PT, "decs", "a_conferir")
    assert rotulos["en"] == ("Fictional Tooth Lesion", "decs", "a_conferir")
    assert "fr" not in rotulos  # o arquivo inventado nao tem frances
    # o que fica de fora: sem nome pt e sem DeCS; codigo que o DeCS nao tem
    assert _termo(db, "English Only Without DeCS") is None and _termo(db, "Code Not In DeCS") is None
    assert plano.sem_descritor_no_decs == ["VTRI-T00005 (D999999)"]


def test_nome_da_tela_fica_e_diferenca_vai_para_revisao(db, ambiente):
    plano, _ = ligar(db, _itens(ambiente["local"]), aplicar=True, sigla=ambiente["sigla"])
    termo = _termo(db, NOME_TELA)
    ligacao = db.scalar(select(VocabularioMapeamento).where(VocabularioMapeamento.termo_id == termo.id))
    assert (ligacao.descritor_ui, ligacao.tipo) == ("D900002", "closeMatch")
    assert plano.rotulo_radix_diferente_do_decs == [
        {"vtri_id": "VTRI-T00002", "descritor": "D900002", "radix": NOME_TELA, "decs_pt": "Sinal Ósseo Fictício"}]
    rotulo_pt = db.scalar(select(VocabularioRotulo).where(VocabularioRotulo.termo_id == termo.id,
                                                          VocabularioRotulo.idioma == "pt"))
    assert (rotulo_pt.rotulo, rotulo_pt.origem) == (NOME_TELA, "radix")


def test_termo_da_equipe_sem_decs_ganha_rotulo_da_equipe(db, ambiente):
    ligar(db, _itens(ambiente["local"]), aplicar=True, sigla=ambiente["sigla"])
    termo = _termo(db, ambiente["local"])
    assert db.query(VocabularioMapeamento).filter(VocabularioMapeamento.termo_id == termo.id).count() == 0
    en = db.scalar(select(VocabularioRotulo).where(VocabularioRotulo.termo_id == termo.id,
                                                   VocabularioRotulo.idioma == "en"))
    assert (en.rotulo, en.origem) == (f"{ambiente['local']} EN", "equipe")


def test_texto_do_curador_nunca_e_trocado(db, ambiente):
    db.add(TermoVocabulario(termo=NOME_TELA, termo_normalizado=normalizar(NOME_TELA), categoria="achado",
                            definicao="Texto escrito pelo curador.", definicao_fonte="Curador"))
    db.commit()
    ligar(db, _itens(ambiente["local"]), aplicar=True, sigla=ambiente["sigla"])
    termo = _termo(db, NOME_TELA)
    assert (termo.definicao, termo.definicao_fonte) == ("Texto escrito pelo curador.", "Curador")


def test_repetir_nao_duplica_e_auditoria_registra(db, ambiente):
    _, primeira = ligar(db, _itens(ambiente["local"]), aplicar=True, sigla=ambiente["sigla"])
    _, segunda = ligar(db, _itens(ambiente["local"]), aplicar=True, sigla=ambiente["sigla"])
    assert primeira.ligacoes_criadas == 2 and segunda.ligacoes_criadas == 0 and segunda.ligacoes_ja_existentes == 2
    assert segunda.rotulos_criados == 0 and segunda.carga["criados"] == 0
    log = db.scalars(select(AuditLog).where(AuditLog.acao == ACAO_LIGACAO).order_by(AuditLog.id.desc())).first()
    dados = json.loads(log.detalhes)
    assert dados["ligacoes_criadas"] == 0 and dados["edicao"].endswith("2026")
