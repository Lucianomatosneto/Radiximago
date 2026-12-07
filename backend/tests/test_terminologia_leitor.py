"""
DeCS 2026 - fase F1: leitor do XML e simulacao (06/12/2026).
Sem banco de dados. Usa SO dados inventados (tests/dados/terminologia/
vocab_ficticio_*.xml): o conteudo real do DeCS e licenciado e nao pode ir
para o repositorio publico.

Cada teste corresponde a um achado da auditoria dos 5 arquivos reais
(docs/TERMINOLOGIAS.md, secao "O que o leitor trata").
"""

from pathlib import Path

import pytest

from app.modules.terminologia.importacao import ErroImportacao, localizar_arquivos, simular
from app.modules.terminologia.leitor_decs import (ORIGEM_BIREME, ORIGEM_BIREME_LOCAL, ORIGEM_MESH,
                                                  ArquivoNaoReconhecido, Ocorrencias, idioma_do_arquivo,
                                                  ler_descritores, limpar, separar_nome)
from app.modules.vocabulario import normalizar

PASTA = Path(__file__).parent / "dados" / "terminologia"
EN, PT, ES_ES = (PASTA / f"vocab_ficticio_{c}2026.xml" for c in ("eng", "por", "esp"))


def _por_ui(caminho, ocorrencias=None):
    return {d.ui: d for d in ler_descritores(caminho, ocorrencias)}


def test_idioma_vem_do_nome_do_arquivo_e_nao_do_language_code():
    # o es-ES real diz LanguageCode="spa", igual ao espanhol geral
    assert idioma_do_arquivo("bireme_decs_esp2026.xml") == "es-ES"
    assert idioma_do_arquivo("bireme_decs_spa2026.xml") == "es"
    assert idioma_do_arquivo("bireme_decs_por2026.xml") == "pt"
    assert idioma_do_arquivo("bireme_decs_fre2026.xml") == "fr"
    assert idioma_do_arquivo(ES_ES) == "es-ES"
    with pytest.raises(ArquivoNaoReconhecido):
        idioma_do_arquivo("decs.xml")


def test_limpa_espacos_e_quebras_de_linha():
    assert limpar("\n       Cárie   Dentária\n      ") == "Cárie Dentária"
    assert limpar("   ") is None and limpar(None) is None


def test_separa_nome_local_e_ingles():
    assert separar_nome("Cárie Dentária[Dental Caries]", "pt") == ("Cárie Dentária", "Dental Caries")
    assert separar_nome("Dental Caries", "en") == ("Dental Caries", "Dental Caries")
    assert separar_nome("Sem colchete", "pt") == ("Sem colchete", None)
    # mesmos casos de borda da expressao antiga (trocada em 07/12/2026, Sonar S8786)
    assert separar_nome("Nome [Inglês [com] colchete]", "pt") == ("Nome", "Inglês [com] colchete")
    assert separar_nome("[So ingles]", "pt") == (None, "So ingles")
    assert separar_nome("Aberto [sem fechar", "pt") == ("Aberto [sem fechar", None)
    assert separar_nome("Fechado] sem abrir]", "pt") == ("Fechado] sem abrir]", None)
    assert separar_nome("  Cárie \n Dentária  [ Dental  Caries ]  ", "pt") == ("Cárie Dentária", "Dental Caries")
    assert separar_nome("a" * 5000 + " [" + "b" * 5000, "pt")[1] is None  # texto longo sem "]": rapido


def test_arquivo_ingles_traz_termos_mesh_e_os_criados_pelo_decs():
    d = _por_ui(EN)["D900002"]
    origens = {t.texto: t.origem for t in d.conceitos[0].termos}
    assert origens == {"Fictional Bone Sign": ORIGEM_MESH, "Fake Bone Sign": ORIGEM_BIREME_LOCAL}
    assert d.arvores == ("Z01.200", "Z02.100")


def test_arquivo_portugues_nao_repete_o_ingles_e_conta_o_que_deixou_de_fora():
    ocorrencias = Ocorrencias()
    d = _por_ui(PT, ocorrencias)["D900001"]
    textos = [t.texto for t in d.conceitos[0].termos]
    assert "Fictional Tooth Lesion" not in textos and "Fake English" not in textos
    assert "Lesão Dentária Fictícia" in textos
    assert ocorrencias.ingles_repetido == 4                     # 3 termos T + 1 engd
    assert ocorrencias.prefixo_inesperado == 1                  # termo "spad" dentro do arquivo pt
    assert ocorrencias.exemplos_prefixo_inesperado == [("D900001", "spad900001")]
    assert (d.nome, d.nome_ingles) == ("Lesão Dentária Fictícia", "Fictional Tooth Lesion")
    assert d.anotacao == "ANOTAÇÃO INVENTADA"
    assert d.conceitos[0].nota_escopo == "Definição inventada para testes."


def test_permutado_vazio_vira_desconhecido_e_nao_nao():
    termos = {t.texto: t for t in _por_ui(PT)["D900001"].conceitos[0].termos}
    assert termos["Lesões Fictícias"].permutado is None
    assert termos["Lesões Fictícias"].origem == ORIGEM_BIREME_LOCAL
    assert termos["Lesão Dentária Fictícia"].permutado is False
    assert termos["Lesão Dentária Fictícia"].origem == ORIGEM_BIREME


def test_termo_sem_codigo_no_ingles_vem_do_decs():
    termos = {t.texto: t for t in _por_ui(EN)["D900001"].conceitos[0].termos}
    assert termos["Lesion Without Code"].term_ui is None
    assert termos["Lesion Without Code"].origem == ORIGEM_BIREME_LOCAL


def test_conceito_repetido_no_registro_vira_um_so():
    # DeCS 2026 real: D003142 e D000088642 trazem o conceito duas vezes (um esboco vazio)
    ocorrencias = Ocorrencias()
    d = _por_ui(PT, ocorrencias)["D900002"]
    assert [c.ui for c in d.conceitos] == ["M900003"]
    assert d.conceitos[0].preferido and [t.texto for t in d.conceitos[0].termos] == ["Sinal Ósseo Fictício"]
    assert ocorrencias.conceito_repetido_no_registro == 1


def test_espanhol_da_espanha_aceita_termo_sem_codigo():
    termos = _por_ui(ES_ES)["D900001"].conceitos[0].termos
    assert [t.term_ui for t in termos][:2] == [None, None]
    assert termos[0].texto == "lesión dental ficticia" and termos[0].preferido_registro


def test_relacoes_entre_conceitos_e_datas():
    d = _por_ui(EN)["D900001"]
    assert d.conceitos[0].relacoes == [("NRW", "M900001", "M900002")]
    assert str(d.data_criacao) == "2020-01-15" and str(d.data_revisao) == "2025-06-30"


def test_localizar_exige_o_ingles():
    assert list(localizar_arquivos(PASTA)) == ["en", "pt", "es-ES"]  # sempre o ingles primeiro
    with pytest.raises(ErroImportacao):
        simular({"pt": PT}, normalizar)


def test_simulacao_conta_tudo_e_compara_com_o_ingles():
    r = simular(localizar_arquivos(PASTA), normalizar)
    en, pt, es = (r["por_idioma"][i] for i in ("en", "pt", "es-ES"))
    assert (en["registros"], en["descritores_mesh"], en["descritores_decs"]) == (3, 2, 1)
    assert (en["conceitos"], en["termos"]) == (4, 8)
    assert pt["termos"] == 8 and pt["termos_repetidos"] == 1      # "Lesao dentaria ficticia" = mesmo texto sem acento
    # sem codigo e igual ao ingles: fica (no es-ES real e "abdomen" = "Abdomen") e e contado
    assert pt["termos_sem_codigo_iguais_ao_ingles"] == 1
    assert pt["preferidos_sem_termo_no_idioma"] == 0
    assert pt["deixados_de_fora"]["ingles_repetido_de_outro_arquivo"] == 4
    assert pt["deixados_de_fora"]["conceito_repetido_no_registro_juntado"] == 1
    assert es["termos"] == 5
    cmp_es = r["comparacao_com_o_ingles"]["es-ES"]
    assert cmp_es["descritores_do_ingles_que_faltam"] == 2
    assert cmp_es["exemplos_que_sobram"] == ["DDCS900099"]
    assert cmp_es["conceitos_que_nao_estao_no_ingles"] == 2
    # M900050 so existe nas traducoes (pt e es-ES): conta UMA vez no total (06/12: a simulacao somava 2x)
    assert r["comparacao_com_o_ingles"]["pt"]["conceitos_que_nao_estao_no_ingles"] == 1
    assert r["comparacao_com_o_ingles"]["pt"]["descritores_com_arvore_diferente_do_ingles"] == 0
    assert r["a_gravar"] == {"descritores": 4, "conceitos": 6, "termos": 21}
    assert r["modo"].startswith("simulacao")
