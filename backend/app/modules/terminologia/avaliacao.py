"""
DeCS 2026 - fase F6 (validacao): MEDICAO da busca multilingue nas imagens
(07/12/2026). Somente leitura: nada e gravado.

PERGUNTA: quem busca o NOME OFICIAL de um descritor do DeCS em ingles,
espanhol, espanhol da Espanha ou frances encontra as MESMAS imagens que o
curador ligou ao termo do Radix?

PADRAO-OURO (o que e "imagem relevante"): fichas APROVADAS, de imagem ativa,
que o curador ligou ao termo do Radix (curation_termos). E o julgamento do
especialista ja registrado no sistema - nao uma suposicao da medicao.

PARA CADA ligacao nao rejeitada da edicao ativa cujo termo tem ao menos uma
imagem relevante, e para cada idioma:
  consulta  = nome preferido do descritor naquele idioma (DeCS);
  achadas   = o que a busca por texto da tela devolve (a mesma condicao
              usada em /search: condicao_busca_texto + so aprovadas/ativas);
  precisao  = relevantes achadas / achadas;
  revocacao = relevantes achadas / relevantes;
  F1        = media harmonica das duas.
Tambem mede a MESMA consulta com a ponte do DeCS DESLIGADA (linha de base,
"antes da F4"), para mostrar o ganho, e o tempo do autocompletar (p50/p95).

LICENCA (BIR-DIR-317/26): o resultado so tem codigos, contagens e medidas -
nunca textos do DeCS. Pode ir para a dissertacao e para o repositorio.
"""

from __future__ import annotations

import random
import statistics
import time
from contextlib import contextmanager
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.curations import Curation, StatusCuradoria
from app.modules.orthanc_references import OrthancReference
from app.modules.terminologia import busca as busca_decs
from app.modules.terminologia.importacao import edicao_ativa
from app.modules.terminologia.modelo import Descritor, DescritorTexto
from app.modules.vocabulario import CurationTermo
from app.modules.vocabulario_ligacao import VocabularioMapeamento

IDIOMAS = ("pt", "en", "es", "es-ES", "fr")
AMOSTRA_AUTOCOMPLETAR = 200
LIMITE_P95_MS = 300.0  # meta do plano (secao 10)


@dataclass
class Contagem:
    consultas: int = 0
    relevantes: int = 0
    achadas: int = 0
    acertos: int = 0
    f1_por_consulta: list[float] = field(default_factory=list)

    def somar(self, relevantes: set[int], achadas: set[int]) -> None:
        acertos = len(relevantes & achadas)
        self.consultas += 1
        self.relevantes += len(relevantes)
        self.achadas += len(achadas)
        self.acertos += acertos
        p = acertos / len(achadas) if achadas else 0.0
        r = acertos / len(relevantes) if relevantes else 0.0
        self.f1_por_consulta.append(2 * p * r / (p + r) if p + r else 0.0)

    def resumo(self) -> dict:
        p = self.acertos / self.achadas if self.achadas else 0.0
        r = self.acertos / self.relevantes if self.relevantes else 0.0
        return {
            "consultas": self.consultas,
            "imagens_relevantes": self.relevantes,
            "imagens_achadas": self.achadas,
            "acertos": self.acertos,
            "precisao_micro": round(p, 4),
            "revocacao_micro": round(r, 4),
            "f1_micro": round(2 * p * r / (p + r), 4) if p + r else 0.0,
            "f1_macro": round(statistics.fmean(self.f1_por_consulta), 4) if self.f1_por_consulta else 0.0,
        }


def fichas_relevantes(db: Session, termo_id: int) -> set[int]:
    return set(db.scalars(
        select(Curation.id)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .join(CurationTermo, CurationTermo.curation_id == Curation.id)
        .where(CurationTermo.termo_id == termo_id, Curation.status == StatusCuradoria.APROVADA.value,
               OrthancReference.ativo.is_(True))))


def fichas_achadas(db: Session, consulta: str) -> set[int]:
    """Exatamente a condicao de texto da busca da tela (/search?texto=)."""
    from app.modules.busca_texto import (
        condicao_busca_texto,  # import local: evita ciclo
    )

    condicao = condicao_busca_texto(db, consulta)
    if condicao is None:
        return set()
    return set(db.scalars(
        select(Curation.id)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .where(Curation.status == StatusCuradoria.APROVADA.value, OrthancReference.ativo.is_(True), condicao)))


@contextmanager
def ponte_decs_desligada():
    """Linha de base: a busca como era antes da F4 (sem o DeCS)."""
    original = busca_decs.termos_pelo_decs
    busca_decs.termos_pelo_decs = lambda db, consulta: []
    try:
        yield
    finally:
        busca_decs.termos_pelo_decs = original


def _percentil(valores: list[float], p: float) -> float:
    if not valores:
        return 0.0
    ordenados = sorted(valores)
    k = max(0, min(len(ordenados) - 1, round(p / 100 * len(ordenados) + 0.5) - 1))
    return ordenados[k]


def medir(db: Session, sigla: str | None = None, semente: int = 2026) -> dict:
    sigla = sigla or busca_decs.SIGLA_BUSCA
    edicao = edicao_ativa(db, sigla)
    if edicao is None:
        return {"erro": f"Nenhuma edicao {sigla} ativa."}

    ligacoes = db.scalars(select(VocabularioMapeamento).where(
        VocabularioMapeamento.edicao_id == edicao.id, VocabularioMapeamento.situacao != "rejeitado")).all()
    nomes: dict[tuple[str, str], str] = {
        (ui, idioma): nome for ui, idioma, nome in db.execute(
            select(Descritor.ui, DescritorTexto.idioma, DescritorTexto.nome)
            .join(DescritorTexto, DescritorTexto.descritor_id == Descritor.id)
            .where(Descritor.edicao_id == edicao.id,
                   Descritor.ui.in_({lg.descritor_ui for lg in ligacoes}),
                   DescritorTexto.nome.is_not(None)))}

    com_ponte = {i: Contagem() for i in IDIOMAS}
    sem_ponte = {i: Contagem() for i in IDIOMAS}
    por_situacao: dict[str, Contagem] = {}
    medidas = 0
    sem_imagem = 0
    for lg in ligacoes:
        relevantes = fichas_relevantes(db, lg.termo_id)
        if not relevantes:
            sem_imagem += 1
            continue
        medidas += 1
        for idioma in IDIOMAS:
            consulta = nomes.get((lg.descritor_ui, idioma))
            if not consulta:
                continue
            achadas = fichas_achadas(db, consulta)
            com_ponte[idioma].somar(relevantes, achadas)
            por_situacao.setdefault(lg.situacao, Contagem()).somar(relevantes, achadas)
            with ponte_decs_desligada():
                sem_ponte[idioma].somar(relevantes, fichas_achadas(db, consulta))

    # autocompletar: prefixos de 3 a 8 letras dos nomes, sorteados (semente fixa)
    sorteio = random.Random(semente)
    prefixos = [n[: sorteio.randint(3, 8)] for n in nomes.values() if len(n) >= 3]
    sorteio.shuffle(prefixos)
    tempos = []
    for prefixo in prefixos[:AMOSTRA_AUTOCOMPLETAR]:
        inicio = time.perf_counter()
        busca_decs.sugestoes(db, prefixo)
        tempos.append((time.perf_counter() - inicio) * 1000)

    return {
        "edicao": f"{sigla} {edicao.versao}",
        "metodo": "padrao-ouro = fichas aprovadas ligadas ao termo pelo curador; consulta = nome preferido do "
                  "descritor em cada idioma; mesma condicao de texto do /search",
        "ligacoes_nao_rejeitadas": len(ligacoes),
        "ligacoes_medidas": medidas,
        "ligacoes_sem_imagem_relevante": sem_imagem,
        "com_ponte_decs": {i: c.resumo() for i, c in com_ponte.items()},
        "sem_ponte_decs": {i: c.resumo() for i, c in sem_ponte.items()},
        "por_situacao_da_ligacao": {s: c.resumo() for s, c in sorted(por_situacao.items())},
        "autocompletar_ms": {
            "amostra": len(tempos),
            "p50": round(_percentil(tempos, 50), 1),
            "p95": round(_percentil(tempos, 95), 1),
            "meta_p95": LIMITE_P95_MS,
            "dentro_da_meta": _percentil(tempos, 95) < LIMITE_P95_MS,
        },
    }
