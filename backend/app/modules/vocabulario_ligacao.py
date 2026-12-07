"""
Ligacao do vocabulario do Radix ao DeCS (fase F3 do plano de 06/12/2026).

Duas camadas (docs/TERMINOLOGIAS.md):
- REFERENCIA (esquema "terminologia"): o DeCS oficial, somente leitura;
- CURADORIA (aqui): o que o Radix DECIDE sobre ele. Cada termo do Radix
  ganha uma LIGACAO a um descritor do DeCS (tipo SKOS: igual, proximo,
  mais amplo, mais especifico, relacionado) e ROTULOS por idioma. Tudo nasce
  "a_conferir": so vira "validado" com um curador (telas na fase F5).

A carga do VTRI (403 termos, 29/11/2026) entra AGORA, uma unica vez, ja
conferida com o DeCS:
- termo que so tinha nome em INGLES (318) ganha o nome OFICIAL em portugues
  do DeCS (ex.: "Malocclusion, Angle Class I" -> nome pt do D008311);
- termo com nome em portugues da tela do Radix (85) CONTINUA com o nome da
  tela; se o DeCS usa outro nome, isso vai para o relatorio (revisao da
  professora) e a ligacao entra como "proximo" (closeMatch), nao "igual";
- a definicao em portugues vem do DeCS (nota de escopo), com a fonte;
  nunca e traduzida automaticamente e nunca substitui texto de curador;
- os sinonimos em portugues do conceito PREFERIDO do DeCS entram como
  sinonimos. Termos de conceitos mais especificos NAO (nao sao sinonimos).

A gravacao usa a carga que ja existe (scripts/carregar_vtri_provisorio.py:
nunca sobrescreve curador, idempotente) e acrescenta as ligacoes e os
rotulos NA MESMA TRANSACAO.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, select
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base
from app.modules.terminologia.importacao import edicao_ativa
from app.modules.terminologia.modelo import Conceito, Descritor, DescritorTexto, NotaEscopo, Termo
from app.modules.vocabulario import TermoVocabulario, normalizar

TIPOS_SKOS = ("exactMatch", "closeMatch", "broadMatch", "narrowMatch", "relatedMatch")
SITUACOES = ("a_conferir", "validado", "rejeitado")
IDIOMAS_ROTULO = ("pt", "en", "es", "fr")
ORIGENS_ROTULO = ("radix", "decs", "equipe")
ACAO_LIGACAO = "vocabulario_ligacao_decs"
VERSAO_CARGA = "VTRI 0.2.0 (DeCS 2026)"
MAX_TEXTO = 150  # limite das colunas termo/sinonimo existentes


class VocabularioMapeamento(Base):
    """Termo do Radix -> descritor do DeCS (edicao fixa). Decisao de curadoria."""

    __tablename__ = "vocabulario_mapeamento"
    __table_args__ = (
        UniqueConstraint("termo_id", "edicao_id", "descritor_ui", name="uq_vocabulario_mapeamento"),
        CheckConstraint("tipo in ('exactMatch','closeMatch','broadMatch','narrowMatch','relatedMatch')",
                        name="ck_vocabulario_mapeamento_tipo"),
        CheckConstraint("situacao in ('a_conferir','validado','rejeitado')", name="ck_vocabulario_mapeamento_situacao"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    termo_id: Mapped[int] = mapped_column(Integer, ForeignKey("termos_vocabulario.id", ondelete="CASCADE"),
                                          nullable=False, index=True)
    edicao_id: Mapped[int] = mapped_column(Integer, ForeignKey("terminologia.edicao.id"), nullable=False)
    descritor_ui: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    tipo: Mapped[str] = mapped_column(String(12), nullable=False)
    situacao: Mapped[str] = mapped_column(String(12), nullable=False, default="a_conferir")
    origem: Mapped[str] = mapped_column(String(60), nullable=False)
    justificativa: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    decidido_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"),
                                                        nullable=True)
    decidido_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class VocabularioRotulo(Base):
    """Nome do termo do Radix em cada idioma da tela (pt, en, es, fr)."""

    __tablename__ = "vocabulario_rotulo"
    __table_args__ = (
        UniqueConstraint("termo_id", "idioma", name="uq_vocabulario_rotulo"),
        CheckConstraint("idioma in ('pt','en','es','fr')", name="ck_vocabulario_rotulo_idioma"),
        CheckConstraint("origem in ('radix','decs','equipe')", name="ck_vocabulario_rotulo_origem"),
        CheckConstraint("situacao in ('a_conferir','validado')", name="ck_vocabulario_rotulo_situacao"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    termo_id: Mapped[int] = mapped_column(Integer, ForeignKey("termos_vocabulario.id", ondelete="CASCADE"),
                                          nullable=False, index=True)
    idioma: Mapped[str] = mapped_column(String(5), nullable=False)
    rotulo: Mapped[str] = mapped_column(String(200), nullable=False)
    origem: Mapped[str] = mapped_column(String(8), nullable=False)
    situacao: Mapped[str] = mapped_column(String(12), nullable=False, default="a_conferir")
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    validado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"),
                                                        nullable=True)
    validado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# --------------------------------------------------------------------------
# leitura do DeCS (camada de referencia)
# --------------------------------------------------------------------------

@dataclass
class DadosDescritor:
    ui: str
    nomes: dict[str, str] = field(default_factory=dict)       # idioma -> nome oficial
    sinonimos_pt: list[str] = field(default_factory=list)     # termos pt do conceito preferido
    nota_pt: str | None = None


def ler_decs(db: Session, edicao_id: int, uis: set[str]) -> dict[str, DadosDescritor]:
    """Nomes por idioma, sinonimos pt e definicao pt dos descritores pedidos."""
    if not uis:
        return {}
    ids = dict(db.execute(select(Descritor.id, Descritor.ui)
                          .where(Descritor.edicao_id == edicao_id, Descritor.ui.in_(uis))).all())
    dados = {ui: DadosDescritor(ui=ui) for ui in ids.values()}
    for descritor_id, idioma, nome in db.execute(
            select(DescritorTexto.descritor_id, DescritorTexto.idioma, DescritorTexto.nome)
            .where(DescritorTexto.descritor_id.in_(ids))).all():
        if nome:
            dados[ids[descritor_id]].nomes[idioma] = nome
    # conceito preferido (se o DeCS marcar dois, fica o de menor id: o primeiro do registro)
    preferido: dict[int, int] = {}
    for conceito_id, descritor_id in db.execute(
            select(Conceito.id, Conceito.descritor_id)
            .where(Conceito.descritor_id.in_(ids), Conceito.preferido.is_(True)).order_by(Conceito.id)).all():
        preferido.setdefault(descritor_id, conceito_id)
    descritor_do_conceito = {c: d for d, c in preferido.items()}
    for conceito_id, texto, registro in db.execute(
            select(Termo.conceito_id, Termo.texto, Termo.preferido_registro)
            .where(Termo.conceito_id.in_(preferido.values()), Termo.idioma == "pt").order_by(Termo.id)).all():
        if not registro:
            dados[ids[descritor_do_conceito[conceito_id]]].sinonimos_pt.append(texto)
    for conceito_id, texto in db.execute(
            select(NotaEscopo.conceito_id, NotaEscopo.texto)
            .where(NotaEscopo.conceito_id.in_(preferido.values()), NotaEscopo.idioma == "pt")).all():
        dados[ids[descritor_do_conceito[conceito_id]]].nota_pt = texto
    return dados


# --------------------------------------------------------------------------
# plano: o que cada item do VTRI vira (sem gravar nada)
# --------------------------------------------------------------------------

@dataclass
class PlanoItem:
    vtri_id: str
    nome_pt: str
    descritor_ui: str | None
    tipo: str | None
    rotulos: dict[str, tuple[str, str]]  # idioma -> (texto, origem)


@dataclass
class Plano:
    itens_carga: list[dict] = field(default_factory=list)
    planos: list[PlanoItem] = field(default_factory=list)
    nome_trocado_pelo_decs: int = 0
    sem_descritor_no_decs: list[str] = field(default_factory=list)          # vtri_id (codigo)
    sem_nome_pt_no_decs: list[str] = field(default_factory=list)
    rotulo_radix_diferente_do_decs: list[dict] = field(default_factory=list)
    nome_pt_repetido: list[dict] = field(default_factory=list)
    sem_ligacao_decs: int = 0


def _fonte_decs(sigla: str, versao: str) -> str:
    return f"{sigla} {versao} – BIREME/OPAS/OMS (licença BIR-DIR-317/26). Definição oficial em português."


def planejar(itens: list[dict], decs: dict[str, DadosDescritor], sigla: str = "DeCS",
             versao: str = "2026") -> Plano:
    plano = Plano()
    vistos: dict[str, str] = {}  # nome pt normalizado -> vtri_id
    for item in itens:
        vtri_id = item.get("vtri_id") or "?"
        nome = (item.get("termo") or "").strip()
        idioma = (item.get("idioma_rotulo") or "pt").lower()
        ui = item.get("mesh_ui") or None
        dados = decs.get(ui) if ui else None
        novo = dict(item)
        sinonimos = list(item.get("sinonimos") or [])
        rotulos: dict[str, tuple[str, str]] = {}
        tipo = None

        if ui and dados is None:
            plano.sem_descritor_no_decs.append(f"{vtri_id} ({ui})")
        if dados is not None:
            nome_pt_decs = dados.nomes.get("pt")
            if idioma != "pt":
                if not nome_pt_decs:
                    plano.sem_nome_pt_no_decs.append(f"{vtri_id} ({ui})")
                    continue
                # o nome em ingles continua achando o termo (ate a busca multilingue, F4)
                sinonimos.append({"texto": nome, "idioma": idioma, "tipo": "rotulo_anterior"})
                nome, idioma = nome_pt_decs, "pt"
                novo.update(termo=nome, idioma_rotulo="pt", codigo_decs=ui)
                plano.nome_trocado_pelo_decs += 1
                tipo = "exactMatch"
                rotulos["pt"] = (nome, "decs")
            else:
                igual = bool(nome_pt_decs) and normalizar(nome_pt_decs) == normalizar(nome)
                tipo = "exactMatch" if igual else "closeMatch"
                rotulos["pt"] = (nome, "radix")
                if not igual:
                    plano.rotulo_radix_diferente_do_decs.append(
                        {"vtri_id": vtri_id, "descritor": ui, "radix": nome, "decs_pt": nome_pt_decs})
            for idioma_tela in ("en", "es", "fr"):
                if dados.nomes.get(idioma_tela):
                    rotulos[idioma_tela] = (dados.nomes[idioma_tela], "decs")
            if dados.nota_pt:
                novo.update(definicao=dados.nota_pt, definicao_fonte=_fonte_decs(sigla, versao))
            sinonimos.extend({"texto": s, "idioma": "pt", "tipo": "decs"} for s in dados.sinonimos_pt)
        else:
            plano.sem_ligacao_decs += 1
            if idioma == "pt":
                rotulos["pt"] = (nome, "radix")
            for s in item.get("sinonimos") or []:
                if isinstance(s, dict) and s.get("tipo") == "preferido" and s.get("idioma") in ("en", "es", "fr"):
                    rotulos.setdefault(s["idioma"], (s["texto"], "equipe"))
            if idioma != "pt":
                continue  # sem nome em portugues e sem DeCS: continua de fora

        chave = normalizar(nome)
        if chave in vistos:
            plano.nome_pt_repetido.append({"nome": nome, "vtri_ids": [vistos[chave], vtri_id]})
        vistos.setdefault(chave, vtri_id)
        novo["sinonimos"] = sinonimos
        plano.itens_carga.append(novo)
        plano.planos.append(PlanoItem(vtri_id=vtri_id, nome_pt=nome, descritor_ui=ui if dados else None,
                                      tipo=tipo, rotulos=rotulos))
    return plano


# --------------------------------------------------------------------------
# gravacao (uma transacao: termos + sinonimos + ligacoes + rotulos)
# --------------------------------------------------------------------------

@dataclass
class ResultadoLigacao:
    carga: dict
    ligacoes_criadas: int = 0
    ligacoes_ja_existentes: int = 0
    rotulos_criados: int = 0
    rotulos_ja_existentes: int = 0
    termos_nao_encontrados: list[str] = field(default_factory=list)
    termo_com_mais_de_um_descritor: list[str] = field(default_factory=list)


def ligar(db: Session, itens: list[dict], aplicar: bool, sigla: str = "DeCS") -> tuple[Plano, ResultadoLigacao]:
    """Simulacao (aplicar=False) ou gravacao de tudo numa transacao."""
    # mesma regra da carga provisoria (nunca sobrescreve curador; idempotente) - reaproveitada, nao copiada
    from scripts.carregar_vtri_provisorio import carregar

    edicao = edicao_ativa(db, sigla)
    if edicao is None:
        raise RuntimeError(f"Nao ha edicao ativa de {sigla}. Rode antes scripts/importar_terminologia.py --ativar.")
    uis = {i["mesh_ui"] for i in itens if i.get("mesh_ui")}
    plano = planejar(itens, ler_decs(db, edicao.id, uis), sigla, edicao.versao)
    try:
        rel = carregar(db, plano.itens_carga, aplicar=aplicar, confirmar=False, versao=VERSAO_CARGA)
        resultado = ResultadoLigacao(carga=rel.contagens())
        if not aplicar:
            return plano, resultado  # carregar() ja desfez tudo

        termos = {t.termo_normalizado: t for t in db.scalars(select(TermoVocabulario))}
        ligacoes = {(m.termo_id, m.descritor_ui) for m in db.scalars(
            select(VocabularioMapeamento).where(VocabularioMapeamento.edicao_id == edicao.id))}
        rotulos = {(r.termo_id, r.idioma) for r in db.scalars(select(VocabularioRotulo))}
        descritores_por_termo: dict[int, set[str]] = {}
        for p in plano.planos:
            termo = termos.get(normalizar(p.nome_pt))
            if termo is None:
                resultado.termos_nao_encontrados.append(p.vtri_id)
                continue
            if p.descritor_ui:
                descritores_por_termo.setdefault(termo.id, set()).add(p.descritor_ui)
                if (termo.id, p.descritor_ui) in ligacoes:
                    resultado.ligacoes_ja_existentes += 1
                else:
                    db.add(VocabularioMapeamento(termo_id=termo.id, edicao_id=edicao.id, descritor_ui=p.descritor_ui,
                                                 tipo=p.tipo, situacao="a_conferir", origem=f"{VERSAO_CARGA} {p.vtri_id}"))
                    ligacoes.add((termo.id, p.descritor_ui))
                    resultado.ligacoes_criadas += 1
            for idioma, (texto, origem) in p.rotulos.items():
                if (termo.id, idioma) in rotulos:  # nunca troca rotulo existente (pode ja estar validado)
                    resultado.rotulos_ja_existentes += 1
                    continue
                db.add(VocabularioRotulo(termo_id=termo.id, idioma=idioma, rotulo=texto[:200], origem=origem,
                                         situacao="a_conferir"))
                rotulos.add((termo.id, idioma))
                resultado.rotulos_criados += 1
        resultado.termo_com_mais_de_um_descritor = sorted(
            f"{t}: {', '.join(sorted(d))}" for t, d in descritores_por_termo.items() if len(d) > 1)

        from app.modules.audit_logs import AuditLog

        db.add(AuditLog(acao=ACAO_LIGACAO, entidade="vocabulario", resultado="sucesso", detalhes=json.dumps({
            "edicao": f"{sigla} {edicao.versao}", "carga": resultado.carga,
            "ligacoes_criadas": resultado.ligacoes_criadas, "rotulos_criados": resultado.rotulos_criados,
            "nomes_trocados_pelo_decs": plano.nome_trocado_pelo_decs,
            "rotulos_radix_diferentes_do_decs": len(plano.rotulo_radix_diferente_do_decs),
        }, ensure_ascii=False)))
        db.commit()
        return plano, resultado
    except Exception:
        db.rollback()
        raise


def relatorio(plano: Plano, resultado: ResultadoLigacao) -> dict:
    """Relatorio para a revisao (tem textos do DeCS: guardar FORA do repositorio)."""
    return {
        "itens_que_entram": len(plano.itens_carga),
        "ligacoes_previstas": sum(1 for p in plano.planos if p.descritor_ui),
        "rotulos_previstos": sum(len(p.rotulos) for p in plano.planos),
        "nomes_em_ingles_trocados_pelo_nome_oficial_pt": plano.nome_trocado_pelo_decs,
        "sem_ligacao_decs_termos_da_equipe": plano.sem_ligacao_decs,
        "carga": resultado.carga,
        "ligacoes_criadas": resultado.ligacoes_criadas,
        "ligacoes_ja_existentes": resultado.ligacoes_ja_existentes,
        "rotulos_criados": resultado.rotulos_criados,
        "rotulos_ja_existentes": resultado.rotulos_ja_existentes,
        "para_revisao": {
            "rotulo_radix_diferente_do_decs": plano.rotulo_radix_diferente_do_decs,
            "codigo_que_nao_existe_no_decs": plano.sem_descritor_no_decs,
            "descritor_sem_nome_pt_no_decs": plano.sem_nome_pt_no_decs,
            "dois_itens_com_o_mesmo_nome_pt": plano.nome_pt_repetido,
            "termo_ligado_a_mais_de_um_descritor": resultado.termo_com_mais_de_um_descritor,
            "termos_nao_encontrados_apos_a_carga": resultado.termos_nao_encontrados,
        },
    }


# ---------------------------------------------------------------------------
# REVISAO INDEPENDENTE (fase F6, 07/12/2026): concordancia entre revisores.
# Cada revisor (a professora, um 2o especialista) da o SEU parecer sobre cada
# ligacao SEM ver o dos outros nem a decisao oficial: um dos 5 tipos SKOS ou
# "rejeitar". Com dois ou mais revisores, o kappa de Cohen mede a
# concordancia alem do acaso (Cohen, 1960; leitura de Landis & Koch, 1977).
# Nao muda a ligacao: a decisao oficial continua em vocabulario_mapeamento
# (tomada depois, por consenso).
# ---------------------------------------------------------------------------

CATEGORIAS_REVISAO = ("exactMatch", "closeMatch", "broadMatch", "narrowMatch", "relatedMatch", "rejeitar")


class VocabularioRevisaoIndependente(Base):
    __tablename__ = "vocabulario_revisao_independente"
    __table_args__ = (
        UniqueConstraint("mapeamento_id", "revisor_id", name="uq_vocabulario_revisao_independente"),
        CheckConstraint("categoria in ('exactMatch','closeMatch','broadMatch','narrowMatch','relatedMatch',"
                        "'rejeitar')", name="ck_vocabulario_revisao_categoria"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    mapeamento_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("vocabulario_mapeamento.id", ondelete="CASCADE"), nullable=False, index=True)
    revisor_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                                            nullable=False, index=True)
    categoria: Mapped[str] = mapped_column(String(12), nullable=False)
    comentario: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def kappa_de_cohen(pares: list[tuple[str, str]]) -> dict:
    """Concordancia entre DOIS revisores sobre os mesmos itens.

    po = proporcao de itens com a mesma resposta;
    pe = concordancia esperada pelo acaso (soma, por categoria, do produto
         das proporcoes de cada revisor);
    kappa = (po - pe) / (1 - pe). Com pe = 1 (os dois usaram uma so e a
    mesma categoria em tudo) o kappa nao e definido: devolve None.
    """
    n = len(pares)
    if n == 0:
        return {"itens": 0, "concordancia": None, "kappa": None, "leitura": None}
    po = sum(1 for a, b in pares if a == b) / n
    categorias = {c for par in pares for c in par}
    pe = sum((sum(1 for a, _ in pares if a == c) / n) * (sum(1 for _, b in pares if b == c) / n)
             for c in categorias)
    kappa = None if pe >= 1 else (po - pe) / (1 - pe)
    return {"itens": n, "concordancia": round(po, 4), "kappa": None if kappa is None else round(kappa, 4),
            "leitura": leitura_kappa(kappa)}


def leitura_kappa(kappa: float | None) -> str | None:
    """Faixas de Landis & Koch (1977)."""
    if kappa is None:
        return None
    for limite, texto in ((0.0, "pobre"), (0.20, "leve"), (0.40, "razoavel"), (0.60, "moderada"),
                          (0.80, "substancial")):
        if kappa <= limite:
            return texto
    return "quase_perfeita"
