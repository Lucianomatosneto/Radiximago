"""
Busca multilingue pelo DeCS (fase F4 do plano de 06/12/2026).

Caminho: o que a pessoa digitou (em pt, en, es, es-ES ou fr, ou o codigo do
descritor) -> descritor(es) do DeCS -> termos do Radix LIGADOS a ele
(vocabulario_mapeamento) -> a busca que ja existe (nome, sinonimos e fichas
ligadas a esses termos).

A ponte entre os idiomas e SEMPRE o codigo do descritor, nunca a traducao
palavra a palavra: "caries dental" (es), "dental caries" (en) e "Caries
dentaires" (fr) chegam todos a D003731 e dai ao termo do Radix.

Regras:
- so a edicao ATIVA do DeCS e usada;
- comparacao exata do texto normalizado (sem acento, minusculas) - a mesma
  regra da busca por sinonimos que ja existia;
- ligacoes "a_conferir" e "validado" entram; "rejeitado" nunca. A explicacao
  mostra a situacao, para a tela avisar quando a ligacao ainda nao foi
  conferida pela curadoria;
- licenca BIR-DIR-317/26 (proteger contra copia): as respostas trazem so o
  texto que bateu com o que a pessoa digitou e o termo do Radix - nunca listas
  do DeCS. As sugestoes sao no maximo MAX_SUGESTOES e exigem login.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.terminologia.importacao import edicao_ativa
from app.modules.terminologia.modelo import Conceito, Descritor, Termo
from app.modules.vocabulario import TermoVocabulario, normalizar

SIGLA_BUSCA = "DeCS"
SITUACOES_NA_BUSCA = ("a_conferir", "validado")
MAX_DESCRITORES = 20
MAX_SUGESTOES = 10
MIN_LETRAS_SUGESTAO = 3
_CODIGO = re.compile(r"^(d\d{6,9}|ddcs\d{6})$")


@dataclass(frozen=True)
class Correspondencia:
    """Por que um termo do Radix apareceu para a consulta."""

    descritor: str
    via: str                 # "codigo" | "termo_decs"
    idioma: str | None       # idioma do texto do DeCS que bateu
    texto: str | None        # o texto do DeCS que bateu (o mesmo que a pessoa digitou)
    relacao: str             # "nome_preferido" | "sinonimo" | "conceito_mais_especifico" | "codigo"
    termo_id: int
    termo: str
    tipo_ligacao: str        # exactMatch, closeMatch...
    situacao_ligacao: str    # a_conferir | validado

    def como_dict(self) -> dict:
        return dict(self.__dict__)


def _ligados(db: Session, edicao_id: int, uis: list[str]) -> list[tuple]:
    from app.modules.vocabulario_ligacao import VocabularioMapeamento  # evita import circular

    if not uis:
        return []
    return db.execute(
        select(VocabularioMapeamento.descritor_ui, VocabularioMapeamento.tipo, VocabularioMapeamento.situacao,
               TermoVocabulario)
        .join(TermoVocabulario, TermoVocabulario.id == VocabularioMapeamento.termo_id)
        .where(VocabularioMapeamento.edicao_id == edicao_id, VocabularioMapeamento.descritor_ui.in_(uis),
               VocabularioMapeamento.situacao.in_(SITUACOES_NA_BUSCA), TermoVocabulario.ativo.is_(True))
        .order_by(TermoVocabulario.termo)
    ).all()


def correspondencias(db: Session, consulta: str) -> list[Correspondencia]:
    """Termos do Radix alcancados pela consulta atraves do DeCS (vazio se nada bate)."""
    q = normalizar(consulta)
    if not q:
        return []
    edicao = edicao_ativa(db, SIGLA_BUSCA)
    if edicao is None:
        return []
    achados: dict[str, tuple[str, str | None, str | None, str]] = {}  # ui -> (via, idioma, texto, relacao)
    if _CODIGO.match(q):
        achados[q.upper()] = ("codigo", None, None, "codigo")
    else:
        linhas = db.execute(
            select(Descritor.ui, Termo.idioma, Termo.texto, Termo.preferido_registro, Conceito.preferido)
            .join(Conceito, Conceito.id == Termo.conceito_id)
            .join(Descritor, Descritor.id == Conceito.descritor_id)
            .where(Termo.edicao_id == edicao.id, Termo.texto_normalizado == q)
            .order_by(Termo.preferido_registro.desc(), Conceito.preferido.desc())
            .limit(MAX_DESCRITORES)
        ).all()
        for ui, idioma, texto, preferido_registro, conceito_preferido in linhas:
            relacao = ("nome_preferido" if preferido_registro else
                       "sinonimo" if conceito_preferido else "conceito_mais_especifico")
            achados.setdefault(ui, ("termo_decs", idioma, texto, relacao))
    resultado = []
    for ui, tipo, situacao, termo in _ligados(db, edicao.id, list(achados)):
        via, idioma, texto, relacao = achados[ui]
        resultado.append(Correspondencia(descritor=ui, via=via, idioma=idioma, texto=texto, relacao=relacao,
                                         termo_id=termo.id, termo=termo.termo, tipo_ligacao=tipo,
                                         situacao_ligacao=situacao))
    return resultado


def termos_pelo_decs(db: Session, consulta: str) -> list[TermoVocabulario]:
    vistos: dict[int, TermoVocabulario] = {}
    for c in correspondencias(db, consulta):
        if c.termo_id not in vistos:
            vistos[c.termo_id] = db.get(TermoVocabulario, c.termo_id)
    return list(vistos.values())


def sugestoes(db: Session, consulta: str, idioma: str | None = None) -> list[dict]:
    """Ate MAX_SUGESTOES termos do Radix cujo descritor tem um termo do DeCS que
    COMECA com o que foi digitado (autocompletar). Traz o texto do DeCS que bateu
    e o idioma dele - nunca listas do DeCS."""
    q = normalizar(consulta)
    if len(q) < MIN_LETRAS_SUGESTAO:
        return []
    edicao = edicao_ativa(db, SIGLA_BUSCA)
    if edicao is None:
        return []
    prefixo = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    filtro = [Termo.edicao_id == edicao.id, Termo.texto_normalizado.like(prefixo, escape="\\")]
    if idioma:
        filtro.append(Termo.idioma == idioma)
    linhas = db.execute(
        select(Descritor.ui, Termo.idioma, Termo.texto)
        .join(Conceito, Conceito.id == Termo.conceito_id)
        .join(Descritor, Descritor.id == Conceito.descritor_id)
        .where(*filtro)
        .order_by(Termo.texto_normalizado)
        .limit(200)
    ).all()
    primeiro: dict[str, tuple[str, str]] = {}
    for ui, idioma_termo, texto in linhas:
        primeiro.setdefault(ui, (idioma_termo, texto))
    saida: list[dict] = []
    vistos: set[int] = set()
    for ui, tipo, situacao, termo in _ligados(db, edicao.id, list(primeiro)):
        if termo.id in vistos or termo.na_busca is False:
            continue
        vistos.add(termo.id)
        idioma_termo, texto = primeiro[ui]
        saida.append({"termo_id": termo.id, "termo": termo.termo, "token": f"vocab:{termo.id}", "descritor": ui,
                      "texto_digitado_bateu_com": texto, "idioma": idioma_termo, "situacao_ligacao": situacao})
        if len(saida) >= MAX_SUGESTOES:
            break
    return saida


def explicacao_da_busca(db: Session, texto: str | None, termos: list[str] | None) -> list[dict]:
    """Para a tela: de cada texto livre buscado (campo texto ou termos "texto:..."),
    os termos do Radix que vieram pelo DeCS e por que. Vazio quando nada veio pelo DeCS."""
    consultas = [texto] if texto else []
    consultas += [tk.partition(":")[2] for tk in termos or [] if tk.startswith("texto:")]
    saida = []
    for consulta in dict.fromkeys(c.strip() for c in consultas if c and c.strip()):
        encontrados = correspondencias(db, consulta)
        if encontrados:
            saida.append({"consulta": consulta, "pelo_decs": [c.como_dict() for c in encontrados]})
    return saida
