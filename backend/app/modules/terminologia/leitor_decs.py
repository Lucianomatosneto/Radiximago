"""
Leitor do XML do DeCS (formato MeSH da NLM, um arquivo por idioma).

Nao usa banco de dados: so le e devolve os registros ja limpos. E usado pela
simulacao (que roda em qualquer computador) e pela carga.

O que a auditoria de 06/12/2026 mostrou nos 5 arquivos do DeCS 2026, e que
este leitor trata (ver docs/TERMINOLOGIAS.md):

1. O idioma NAO pode vir do atributo LanguageCode: o espanhol da Espanha
   ("esp") tambem diz "spa". O idioma vem do NOME do arquivo
   (bireme_decs_<eng|por|spa|esp|fre><ano>.xml).
2. Os arquivos pt/es/fr trazem TAMBEM os termos em ingles do MeSH (codigo de
   termo comecando por "T") e os termos em ingles criados pelo DeCS ("engd").
   Para nao repetir o ingles 5 vezes, num arquivo que nao e o ingles so
   entram os termos do proprio idioma (prefixos em PREFIXOS_DO_IDIOMA). Os
   demais sao contados como "ingles_repetido" ou "prefixo_inesperado".
3. O nome do descritor vem como "Cárie Dentária[Dental Caries]": separado em
   nome no idioma e nome em ingles.
4. Os textos vem com espacos e quebras de linha em volta: tudo e limpo.
5. O codigo do termo (TermUI) pode faltar (82 mil termos no es-ES, e alguns
   em todos os arquivos): vira None e o termo e aceito. Se o texto for igual a
   um termo ingles do mesmo descritor, a importacao CONTA (nao descarta): no
   es-ES e no fr quase sempre e a mesma palavra nas duas linguas ("abdomen").
6. IsPermutedTermYN pode vir vazio nos termos traduzidos: vira None
   ("desconhecido"), nunca "nao".
7. O mesmo conceito pode aparecer DUAS vezes no mesmo descritor (ex.: um
   "esboco" vazio marcado como preferido e outro com os termos - D003142 e
   D000088642 no DeCS 2026). As ocorrencias sao JUNTADAS num conceito so; o
   "preferido" vale o da ocorrencia que tem termos.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

# codigo do idioma no nome do arquivo -> idioma no Radix
IDIOMA_DO_ARQUIVO = {"eng": "en", "por": "pt", "spa": "es", "esp": "es-ES", "fre": "fr"}
IDIOMAS = ("en", "pt", "es", "es-ES", "fr")

# Prefixos (letras iniciais do TermUI, em minusculas) aceitos em cada idioma.
# "" = termo sem codigo. Outros prefixos (ex.: um codigo de CONCEITO "M..." no
# lugar do codigo do termo, ou "spad" dentro do arquivo pt) sao recusados e
# contados com exemplos no relatorio.
PREFIXOS_DO_IDIOMA: dict[str, frozenset[str]] = {
    "en": frozenset({"t", "engd", ""}),
    "pt": frozenset({"por", "pord", ""}),
    "es": frozenset({"spa", "spad", ""}),
    "es-ES": frozenset({"spa", "spad", "esp", "espd", ""}),
    "fr": frozenset({"fre", "fred", ""}),
}
PREFIXOS_INGLES = frozenset({"t", "engd"})

ORIGEM_MESH = "mesh"                  # termo do MeSH (NLM), em ingles
ORIGEM_BIREME = "bireme"              # traducao oficial da BIREME
ORIGEM_BIREME_LOCAL = "bireme_local"  # termo criado pelo proprio DeCS

_ARQUIVO = re.compile(r"_(eng|por|spa|esp|fre)(\d{4})?\.xml$", re.IGNORECASE)
_PREFIXO = re.compile(r"[A-Za-z]+")


class ArquivoNaoReconhecido(ValueError):
    """O nome do arquivo nao diz o idioma (ex.: bireme_decs_por2026.xml)."""


def nome_reconhecido(caminho: str | Path) -> bool:
    """O nome do arquivo diz o idioma? (ex.: bireme_decs_por2026.xml)"""
    return bool(_ARQUIVO.search(Path(caminho).name))


def idioma_do_arquivo(caminho: str | Path) -> str:
    achado = _ARQUIVO.search(Path(caminho).name)
    if not achado:
        raise ArquivoNaoReconhecido(
            f"Nao sei o idioma de '{Path(caminho).name}': o nome deve terminar em "
            "_eng, _por, _spa, _esp ou _fre (com o ano opcional) e .xml"
        )
    return IDIOMA_DO_ARQUIVO[achado.group(1).lower()]


def limpar(texto: str | None) -> str | None:
    """Tira espacos e quebras de linha repetidos. Texto vazio vira None."""
    if texto is None:
        return None
    limpo = re.sub(r"\s+", " ", texto).strip()
    return limpo or None


def prefixo_do_termo(term_ui: str | None) -> str:
    achado = _PREFIXO.match(term_ui or "")
    return achado.group(0).lower() if achado else ""


def origem_do_termo(prefixo: str, idioma: str) -> str:
    if prefixo == "t":
        return ORIGEM_MESH
    if len(prefixo) == 4 and prefixo.endswith("d"):
        return ORIGEM_BIREME_LOCAL
    if prefixo == "" and idioma == "en":
        return ORIGEM_BIREME_LOCAL  # o MeSH sempre da codigo ao termo: sem codigo, veio do DeCS
    return ORIGEM_BIREME


def separar_nome(nome: str | None, idioma: str) -> tuple[str | None, str | None]:
    """'Cárie Dentária[Dental Caries]' -> ('Cárie Dentária', 'Dental Caries').
    No arquivo em ingles o nome ja e o ingles."""
    nome = limpar(nome)
    if nome is None:
        return None, None
    if idioma == "en":
        return nome, nome
    # sem expressao regular (Sonar S8786, 07/12/2026: a antiga podia ficar lenta
    # com nomes longos): o ingles e o que vem entre o PRIMEIRO "[" e o "]" final.
    # Conferido em 200 mil textos aleatorios: mesmo resultado da expressao antiga.
    abre = nome.find("[")
    if abre < 0 or not nome.endswith("]"):
        return nome, None
    return limpar(nome[:abre]), limpar(nome[abre + 1:-1])


def _sim_nao(valor: str | None) -> bool | None:
    if valor == "Y":
        return True
    if valor == "N":
        return False
    return None


def _data(elemento: ET.Element | None) -> date | None:
    if elemento is None:
        return None
    try:
        return date(int(elemento.findtext("Year")), int(elemento.findtext("Month")), int(elemento.findtext("Day")))
    except (TypeError, ValueError):
        return None


@dataclass(frozen=True)
class TermoLido:
    texto: str
    term_ui: str | None
    preferido_conceito: bool
    preferido_registro: bool
    permutado: bool | None
    origem: str


@dataclass
class ConceitoLido:
    ui: str
    preferido: bool
    termos: list[TermoLido] = field(default_factory=list)
    nota_escopo: str | None = None
    relacoes: list[tuple[str, str, str]] = field(default_factory=list)  # (tipo, ui_de, ui_para)


@dataclass
class DescritorLido:
    ui: str
    classe: str | None
    nome: str | None             # no idioma do arquivo
    nome_ingles: str | None
    arvores: tuple[str, ...]
    conceitos: list[ConceitoLido]
    anotacao: str | None
    data_criacao: date | None
    data_revisao: date | None


@dataclass
class Ocorrencias:
    """O que foi deixado de fora de cada arquivo, contado (nada some calado)."""

    ingles_repetido: int = 0
    prefixo_inesperado: int = 0
    exemplos_prefixo_inesperado: list[tuple[str, str | None]] = field(default_factory=list)  # (descritor, TermUI)
    termo_vazio: int = 0
    conceito_sem_codigo: int = 0
    conceito_repetido_no_registro: int = 0
    descritor_sem_codigo: int = 0

    MAX_EXEMPLOS = 20

    def anotar_prefixo(self, descritor_ui: str, term_ui: str | None) -> None:
        self.prefixo_inesperado += 1
        if len(self.exemplos_prefixo_inesperado) < self.MAX_EXEMPLOS:
            self.exemplos_prefixo_inesperado.append((descritor_ui, term_ui))


def _ler_termo(termo: ET.Element, idioma: str, descritor_ui: str, ocorrencias: Ocorrencias) -> TermoLido | None:
    texto = limpar(termo.findtext("String"))
    term_ui = limpar(termo.findtext("TermUI"))
    prefixo = prefixo_do_termo(term_ui)
    if idioma != "en" and prefixo in PREFIXOS_INGLES:
        ocorrencias.ingles_repetido += 1
        return None
    if prefixo not in PREFIXOS_DO_IDIOMA[idioma]:
        ocorrencias.anotar_prefixo(descritor_ui, term_ui)
        return None
    if texto is None:
        ocorrencias.termo_vazio += 1
        return None
    return TermoLido(
        texto=texto,
        term_ui=term_ui,
        preferido_conceito=termo.get("ConceptPreferredTermYN") == "Y",
        preferido_registro=termo.get("RecordPreferredTermYN") == "Y",
        permutado=_sim_nao(termo.get("IsPermutedTermYN")),
        origem=origem_do_termo(prefixo, idioma),
    )


def _juntar(primeiro: ConceitoLido, segundo: ConceitoLido) -> ConceitoLido:
    """Duas ocorrencias do mesmo conceito no registro viram uma so."""
    if primeiro.termos and segundo.termos:
        preferido = primeiro.preferido or segundo.preferido
    else:  # um deles e um "esboco" vazio: vale a marcacao de quem tem termos
        preferido = (primeiro if primeiro.termos else segundo).preferido
    relacoes = primeiro.relacoes + [r for r in segundo.relacoes if r not in primeiro.relacoes]
    return ConceitoLido(ui=primeiro.ui, preferido=preferido, termos=primeiro.termos + segundo.termos,
                        nota_escopo=primeiro.nota_escopo or segundo.nota_escopo, relacoes=relacoes)


def _ler_descritor(registro: ET.Element, idioma: str, ocorrencias: Ocorrencias) -> DescritorLido | None:
    ui = limpar(registro.findtext("DescriptorUI"))
    if ui is None:
        ocorrencias.descritor_sem_codigo += 1
        return None
    nome, nome_ingles = separar_nome(registro.findtext("DescriptorName/String"), idioma)
    conceitos: dict[str, ConceitoLido] = {}
    for conceito in registro.findall("ConceptList/Concept"):
        conceito_ui = limpar(conceito.findtext("ConceptUI"))
        if conceito_ui is None:
            ocorrencias.conceito_sem_codigo += 1
            continue
        lido = ConceitoLido(ui=conceito_ui, preferido=conceito.get("PreferredConceptYN") == "Y",
                            nota_escopo=limpar(conceito.findtext("ScopeNote")))
        for termo in conceito.findall("TermList/Term"):
            termo_lido = _ler_termo(termo, idioma, ui, ocorrencias)
            if termo_lido is not None:
                lido.termos.append(termo_lido)
        for relacao in conceito.findall("ConceptRelationList/ConceptRelation"):
            de, para = limpar(relacao.findtext("Concept1UI")), limpar(relacao.findtext("Concept2UI"))
            tipo = relacao.get("RelationName")
            if de and para and tipo:
                lido.relacoes.append((tipo, de, para))
        if conceito_ui in conceitos:
            ocorrencias.conceito_repetido_no_registro += 1
            conceitos[conceito_ui] = _juntar(conceitos[conceito_ui], lido)
        else:
            conceitos[conceito_ui] = lido
    arvores = tuple(sorted({a for a in (limpar(t.text) for t in registro.findall("TreeNumberList/TreeNumber")) if a}))
    return DescritorLido(
        ui=ui,
        classe=registro.get("DescriptorClass"),
        nome=nome,
        nome_ingles=nome_ingles,
        arvores=arvores,
        conceitos=list(conceitos.values()),
        anotacao=limpar(registro.findtext("Annotation")),
        data_criacao=_data(registro.find("DateCreated")),
        data_revisao=_data(registro.find("DateRevised")),
    )


def ler_descritores(caminho: str | Path, ocorrencias: Ocorrencias | None = None,
                    idioma: str | None = None) -> Iterator[DescritorLido]:
    """Le o arquivo registro a registro (sem carregar os 380 MB na memoria)."""
    idioma = idioma or idioma_do_arquivo(caminho)
    if idioma not in PREFIXOS_DO_IDIOMA:
        raise ArquivoNaoReconhecido(f"idioma desconhecido: {idioma}")
    ocorrencias = ocorrencias if ocorrencias is not None else Ocorrencias()
    for _, elemento in ET.iterparse(str(caminho), events=("end",)):
        if elemento.tag != "DescriptorRecord":
            continue
        lido = _ler_descritor(elemento, idioma, ocorrencias)
        elemento.clear()
        if lido is not None:
            yield lido
