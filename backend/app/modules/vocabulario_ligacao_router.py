"""
Curadoria das ligacoes do vocabulario ao DeCS (fase F5, 07/12/2026).

O curador (ou a professora, com perfil de curadoria) confere cada ligacao
termo do Radix -> descritor do DeCS, criada "a_conferir" na fase F3:
- VALIDAR: confirma, escolhendo o tipo SKOS (igual, proximo, mais amplo,
  mais especifico, relacionado) e, se quiser, uma justificativa;
- REJEITAR: a ligacao sai da busca (fase F4 nunca usa "rejeitado").
Os nomes por idioma (rotulos) tambem sao conferidos e podem ser corrigidos.

O dado do DeCS (esquema terminologia) NUNCA muda: so a decisao do Radix.
Cada decisao vai para a auditoria com quem decidiu e quando.

Licenca BIR-DIR-317/26: a lista mostra o nome oficial do descritor ligado
(para conferencia), paginada (no maximo 100) e so para perfis de curadoria.
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime, timezone
from itertools import combinations
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import (
    PERFIS_ADMIN,
    PERFIS_CURADORIA,
    PERFIS_CURADORIA_ESCRITA,
    PERFIS_FICHA_LEITURA,
    exigir_perfis,
    obter_usuario_atual,
)
from app.modules.terminologia.importacao import edicao_ativa
from app.modules.terminologia.modelo import (ArquivoImportado, Conceito, Descritor, DescritorTexto, Fonte, Importacao,
                                             NotaEscopo)
from app.modules.users import User
from app.modules.vocabulario import DefinicaoTermo, SinonimoTermo, TermoVocabulario, normalizar
from app.modules.vocabulario_ligacao import (CATEGORIAS_REVISAO, VocabularioMapeamento, VocabularioRevisaoIndependente,
                                             VocabularioRotulo, kappa_de_cohen)

router = APIRouter(prefix="/vocabulario", tags=["Vocabulário controlado"])

MAX_POR_PAGINA = 100
SIGLA = "DeCS"  # os testes trocam por uma fonte inventada


class DecisaoEntrada(BaseModel):
    acao: Literal["validar", "rejeitar"]
    tipo: Literal["exactMatch", "closeMatch", "broadMatch", "narrowMatch", "relatedMatch"] | None = None
    justificativa: str | None = Field(default=None, max_length=1000)
    validar_rotulos: bool = True


class RotuloEntrada(BaseModel):
    rotulo: str | None = Field(default=None, min_length=1, max_length=200)
    validar: bool = True


def _agora() -> datetime:
    return datetime.now(timezone.utc)


def _serializar(m: VocabularioMapeamento, termo: TermoVocabulario, nomes: dict[str, str],
                rotulos: list[VocabularioRotulo], decisor: str | None,
                sinonimos: list[SinonimoTermo] | None = None) -> dict:
    return {
        "id": m.id, "termo_id": termo.id, "termo": termo.termo, "descritor": m.descritor_ui,
        "nome_oficial": nomes, "tipo": m.tipo, "situacao": m.situacao, "justificativa": m.justificativa,
        "decidido_por": decisor, "decidido_em": m.decidido_em.isoformat() if m.decidido_em else None,
        "rotulos": [{"id": r.id, "idioma": r.idioma, "rotulo": r.rotulo, "origem": r.origem, "situacao": r.situacao}
                    for r in sorted(rotulos, key=lambda r: ("pt", "en", "es", "fr").index(r.idioma))],
        # 07/12/2026: sinonimos do termo do Radix, com o idioma (a tela mostra so os do idioma do site)
        "sinonimos": [{"id": s.id, "sinonimo": s.sinonimo, "idioma": s.idioma_efetivo} for s in (sinonimos or [])],
    }


@router.get("/ligacoes")
def listar_ligacoes(
    filtro: str | None = Query(default=None, max_length=20, pattern=r"^(a_conferir|validado|rejeitado|nome_diferente)$"),
    q: str | None = Query(default=None, max_length=100),
    idioma: str = Query(default="pt", max_length=2, pattern=r"^(pt|en|es|fr)$"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=MAX_POR_PAGINA),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """Ligacoes da edicao ativa, com contagens por situacao. `nome_diferente` =
    o nome da tela do Radix difere do DeCS (tipo diferente de "igual").

    `idioma` (07/12/2026): ordem alfabetica pelo nome do termo no idioma do
    site (sem nome nesse idioma, vale o portugues); `q` procura nesse nome,
    no termo em portugues e no codigo do descritor."""
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return {"edicao": None, "total": 0, "contagens": {}, "itens": []}
    base = (select(VocabularioMapeamento, TermoVocabulario)
            .join(TermoVocabulario, TermoVocabulario.id == VocabularioMapeamento.termo_id)
            .where(VocabularioMapeamento.edicao_id == edicao.id))
    contagens = dict(db.execute(
        select(VocabularioMapeamento.situacao, func.count()).where(VocabularioMapeamento.edicao_id == edicao.id)
        .group_by(VocabularioMapeamento.situacao)).all())
    contagens["nome_diferente"] = db.scalar(
        select(func.count()).select_from(VocabularioMapeamento)
        .where(VocabularioMapeamento.edicao_id == edicao.id, VocabularioMapeamento.tipo != "exactMatch")) or 0
    if filtro == "nome_diferente":
        base = base.where(VocabularioMapeamento.tipo != "exactMatch")
    elif filtro:
        base = base.where(VocabularioMapeamento.situacao == filtro)
    rotulo_tela = (select(VocabularioRotulo.rotulo)
                   .where(VocabularioRotulo.termo_id == TermoVocabulario.id, VocabularioRotulo.idioma == idioma)
                   .limit(1).correlate(TermoVocabulario).scalar_subquery())
    nome_tela = func.coalesce(rotulo_tela, TermoVocabulario.termo) if idioma != "pt" else TermoVocabulario.termo
    if q and q.strip():
        alvo = f"%{q.strip()}%"
        base = base.where(or_(TermoVocabulario.termo.ilike(alvo), nome_tela.ilike(alvo),
                              VocabularioMapeamento.descritor_ui.ilike(alvo)))
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    linhas = db.execute(base.order_by(func.lower(func.unaccent(nome_tela)), VocabularioMapeamento.id).offset(skip).limit(limit)).all()

    uis = [m.descritor_ui for m, _ in linhas]
    nomes: dict[str, dict[str, str]] = {}
    for ui, idioma, nome in db.execute(
            select(Descritor.ui, DescritorTexto.idioma, DescritorTexto.nome)
            .join(DescritorTexto, DescritorTexto.descritor_id == Descritor.id)
            .where(Descritor.edicao_id == edicao.id, Descritor.ui.in_(uis),
                   DescritorTexto.idioma.in_(("pt", "en", "es", "fr")))).all():
        if nome:
            nomes.setdefault(ui, {})[idioma] = nome
    termo_ids = [t.id for _, t in linhas]
    rotulos: dict[int, list[VocabularioRotulo]] = {}
    for r in db.scalars(select(VocabularioRotulo).where(VocabularioRotulo.termo_id.in_(termo_ids))):
        rotulos.setdefault(r.termo_id, []).append(r)
    decisores = {u.id: u.nome for u in db.scalars(select(User).where(User.id.in_(
        [m.decidido_por_id for m, _ in linhas if m.decidido_por_id])))}
    sinonimos: dict[int, list[SinonimoTermo]] = {}
    for s in db.scalars(select(SinonimoTermo).where(SinonimoTermo.termo_id.in_(termo_ids))
                        .order_by(SinonimoTermo.sinonimo)):
        sinonimos.setdefault(s.termo_id, []).append(s)
    return {
        "edicao": f"DeCS {edicao.versao}", "total": total, "contagens": contagens, "skip": skip, "limit": limit,
        "idioma": idioma,
        "itens": [_serializar(m, t, nomes.get(m.descritor_ui, {}), rotulos.get(t.id, []),
                              decisores.get(m.decidido_por_id), sinonimos.get(t.id, [])) for m, t in linhas],
    }


@router.post("/ligacoes/{ligacao_id}/decisao")
def decidir_ligacao(
    ligacao_id: int,
    entrada: DecisaoEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    m = db.get(VocabularioMapeamento, ligacao_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Ligação não encontrada.")
    anterior = {"situacao": m.situacao, "tipo": m.tipo}
    agora = _agora()
    m.situacao = "validado" if entrada.acao == "validar" else "rejeitado"
    if entrada.tipo:
        m.tipo = entrada.tipo
    m.justificativa = (entrada.justificativa or "").strip() or None
    m.decidido_por_id, m.decidido_em = usuario.id, agora
    rotulos_validados = 0
    if entrada.acao == "validar" and entrada.validar_rotulos:
        for r in db.scalars(select(VocabularioRotulo).where(VocabularioRotulo.termo_id == m.termo_id,
                                                            VocabularioRotulo.situacao == "a_conferir")):
            r.situacao, r.validado_por_id, r.validado_em = "validado", usuario.id, agora
            rotulos_validados += 1
    db.add(AuditLog(
        usuario_id=usuario.id, acao="vocabulario_ligacao_decidida", entidade="vocabulario_mapeamento",
        entidade_id=m.id, resultado="sucesso",
        detalhes=json.dumps({"termo_id": m.termo_id, "descritor": m.descritor_ui, "acao": entrada.acao,
                             "antes": anterior, "depois": {"situacao": m.situacao, "tipo": m.tipo},
                             "rotulos_validados": rotulos_validados}, ensure_ascii=False),
    ))
    db.commit()
    return {"id": m.id, "situacao": m.situacao, "tipo": m.tipo, "rotulos_validados": rotulos_validados}


@router.put("/rotulos/{rotulo_id}")
def corrigir_rotulo(
    rotulo_id: int,
    entrada: RotuloEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """Corrige o nome de um termo num idioma e/ou o confirma. Texto trocado
    passa a ser da equipe (origem "equipe")."""
    r = db.get(VocabularioRotulo, rotulo_id)
    if r is None:
        raise HTTPException(status_code=404, detail="Nome não encontrado.")
    anterior = r.rotulo
    if entrada.rotulo is not None and entrada.rotulo.strip() and entrada.rotulo.strip() != r.rotulo:
        r.rotulo, r.origem = entrada.rotulo.strip(), "equipe"
    if entrada.validar:
        r.situacao, r.validado_por_id, r.validado_em = "validado", usuario.id, _agora()
    else:
        r.situacao, r.validado_por_id, r.validado_em = "a_conferir", None, None
    db.add(AuditLog(
        usuario_id=usuario.id, acao="vocabulario_rotulo_conferido", entidade="vocabulario_rotulo", entidade_id=r.id,
        resultado="sucesso", detalhes=json.dumps({"termo_id": r.termo_id, "idioma": r.idioma,
                                                   "trocado": anterior != r.rotulo, "situacao": r.situacao},
                                                  ensure_ascii=False),
    ))
    db.commit()
    return {"id": r.id, "idioma": r.idioma, "rotulo": r.rotulo, "origem": r.origem, "situacao": r.situacao}


def _data(d: date | None) -> str | None:
    return d.isoformat() if d else None


@router.get("/fonte-oficial")
def fonte_oficial(
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """Tela "Terminologias" (somente leitura): edicao ativa, licenca, conteudo
    por idioma, historico de importacoes e situacao das ligacoes."""
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return {"edicao": None}
    fonte = db.get(Fonte, edicao.fonte_id)
    importacoes = db.scalars(select(Importacao).where(Importacao.edicao_id == edicao.id)
                             .order_by(Importacao.id.desc())).all()
    arquivos = db.scalars(select(ArquivoImportado).where(
        ArquivoImportado.importacao_id.in_([i.id for i in importacoes]))).all()
    resumo = next((i.contagens or {} for i in importacoes if i.situacao == "concluida"), {}).get("resumo", {})
    ligacoes = dict(db.execute(select(VocabularioMapeamento.situacao, func.count())
                               .where(VocabularioMapeamento.edicao_id == edicao.id)
                               .group_by(VocabularioMapeamento.situacao)).all())
    return {
        "edicao": {"sigla": fonte.sigla, "nome": fonte.nome, "detentor": fonte.detentor, "versao": edicao.versao,
                   "situacao": edicao.situacao, "ativada_em": edicao.ativada_em.isoformat() if edicao.ativada_em else None,
                   "referencia_licenca": edicao.referencia_licenca, "data_licenca": _data(edicao.data_licenca),
                   "vencimento_licenca": _data(edicao.vencimento_licenca), "aviso_copyright": fonte.aviso_copyright,
                   "url_oficial": fonte.url_oficial},
        "conteudo": resumo,
        "importacoes": [{"id": i.id, "iniciada_em": i.iniciada_em.isoformat() if i.iniciada_em else None,
                         "concluida_em": i.concluida_em.isoformat() if i.concluida_em else None,
                         "executada_por": i.executada_por, "situacao": i.situacao,
                         "arquivos": [{"idioma": a.idioma, "nome": a.nome_arquivo, "sha256": a.sha256,
                                       "registros": a.registros} for a in arquivos if a.importacao_id == i.id]}
                        for i in importacoes],
        "ligacoes": {"a_conferir": ligacoes.get("a_conferir", 0), "validado": ligacoes.get("validado", 0),
                     "rejeitado": ligacoes.get("rejeitado", 0)},
    }


IDIOMAS_TELA = ("pt", "en", "es", "fr")
_MESH = re.compile(r"^D\d{6,9}$")
SEM_TERMO_DECS = "Este achado ainda não tem termo do DeCS ligado."


def _termo_pelo_texto(db: Session, texto: str) -> TermoVocabulario | None:
    """O mesmo jeito do "?" (/vocabulario/definicao): pelo nome ou por um sinonimo."""
    n = normalizar(texto)
    if not n:
        return None
    termo = db.scalar(select(TermoVocabulario).where(TermoVocabulario.termo_normalizado == n,
                                                      TermoVocabulario.ativo.is_(True)))
    if termo is None:
        termo = db.scalar(select(TermoVocabulario).join(SinonimoTermo, SinonimoTermo.termo_id == TermoVocabulario.id)
                          .where(SinonimoTermo.sinonimo_normalizado == n, TermoVocabulario.ativo.is_(True)).limit(1))
    return termo


@router.get("/descritor-do-achado")
def descritor_do_achado(
    texto: str = Query(min_length=1, max_length=150),
    idioma: str = Query(default="pt", max_length=2, pattern=r"^(pt|en|es|fr)$"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Imagem aberta (fase F5, 07/12/2026): o termo do achado marcado com o
    codigo do DeCS, o nome nos 4 idiomas do site e a definicao oficial.

    Licenca BIR-DIR-317/26: um descritor por pedido, so com login, sem listas.
    Ligacao rejeitada (ou sem ligacao) nao aparece: a mesma resposta 404.
    Os nomes por idioma vem da camada de curadoria do Radix (vocabulario_rotulo),
    nunca direto do DeCS; a definicao e a nota de escopo do conceito preferido,
    no idioma da tela (sem ela, em portugues)."""
    edicao = edicao_ativa(db, SIGLA)
    termo = _termo_pelo_texto(db, texto) if edicao else None
    ligacao = None
    if termo is not None:
        ligacao = db.scalar(select(VocabularioMapeamento).where(
            VocabularioMapeamento.termo_id == termo.id, VocabularioMapeamento.edicao_id == edicao.id,
            VocabularioMapeamento.situacao != "rejeitado").order_by(VocabularioMapeamento.id).limit(1))
    if termo is None or ligacao is None:
        raise HTTPException(status_code=404, detail=SEM_TERMO_DECS)
    fonte = db.get(Fonte, edicao.fonte_id)
    rotulos = {r.idioma: r for r in db.scalars(select(VocabularioRotulo).where(
        VocabularioRotulo.termo_id == termo.id, VocabularioRotulo.situacao != "rejeitado"))}
    notas = dict(db.execute(
        select(NotaEscopo.idioma, NotaEscopo.texto)
        .join(Conceito, Conceito.id == NotaEscopo.conceito_id)
        .join(Descritor, Descritor.id == Conceito.descritor_id)
        .where(Descritor.edicao_id == edicao.id, Descritor.ui == ligacao.descritor_ui,
               Conceito.preferido.is_(True), NotaEscopo.idioma.in_(IDIOMAS_TELA))).all())
    idioma_def = idioma if notas.get(idioma) else "pt"
    definicao = (notas.get(idioma_def) or "").strip() or None
    return {
        "termo": rotulos["pt"].rotulo if "pt" in rotulos else termo.termo,
        "descritor": ligacao.descritor_ui,
        "tipo": ligacao.tipo,
        "situacao": ligacao.situacao,
        "nomes": [{"idioma": i, "nome": rotulos[i].rotulo, "situacao": rotulos[i].situacao}
                  for i in IDIOMAS_TELA if i in rotulos and i != "pt"],
        "definicao": definicao,
        "definicao_idioma": idioma_def if definicao else None,
        "fonte": f"{fonte.sigla} {edicao.versao}",
        "detentor": fonte.detentor,
        "licenca": edicao.referencia_licenca,
        "url_fonte": fonte.url_oficial,
        "url_mesh": f"https://meshb.nlm.nih.gov/record/ui?ui={ligacao.descritor_ui}"
        if _MESH.match(ligacao.descritor_ui) else None,
    }


# --- Revisao independente e kappa (fase F6, 07/12/2026) ---------------------
# Cada revisor ve a ligacao (termo do Radix -> codigo e nome oficial do DeCS)
# SEM a decisao oficial, o tipo proposto ou o parecer dos outros, e escolhe
# um dos 5 tipos SKOS ou "rejeitar". So o administrador ve a concordancia, e
# so em numeros agregados (nunca o parecer de cada um por item).

class ParecerEntrada(BaseModel):
    categoria: Literal["exactMatch", "closeMatch", "broadMatch", "narrowMatch", "relatedMatch", "rejeitar"]
    comentario: str | None = Field(default=None, max_length=1000)


@router.get("/revisao-independente")
def listar_para_revisao(
    filtro: str = Query(default="pendentes", max_length=12, pattern=r"^(pendentes|respondidas|todas)$"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=MAX_POR_PAGINA),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return {"edicao": None, "total": 0, "respondidas": 0, "itens": []}
    meus = {p.mapeamento_id: p for p in db.scalars(select(VocabularioRevisaoIndependente).join(
        VocabularioMapeamento, VocabularioMapeamento.id == VocabularioRevisaoIndependente.mapeamento_id).where(
        VocabularioRevisaoIndependente.revisor_id == usuario.id, VocabularioMapeamento.edicao_id == edicao.id))}
    base = (select(VocabularioMapeamento, TermoVocabulario)
            .join(TermoVocabulario, TermoVocabulario.id == VocabularioMapeamento.termo_id)
            .where(VocabularioMapeamento.edicao_id == edicao.id))
    total_geral = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    if filtro == "pendentes":
        base = base.where(VocabularioMapeamento.id.not_in(list(meus) or [0]))
    elif filtro == "respondidas":
        base = base.where(VocabularioMapeamento.id.in_(list(meus) or [0]))
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    linhas = db.execute(base.order_by(TermoVocabulario.termo, VocabularioMapeamento.id)
                        .offset(skip).limit(limit)).all()
    nomes: dict[str, dict[str, str]] = {}
    for ui, idioma, nome in db.execute(
            select(Descritor.ui, DescritorTexto.idioma, DescritorTexto.nome)
            .join(DescritorTexto, DescritorTexto.descritor_id == Descritor.id)
            .where(Descritor.edicao_id == edicao.id, Descritor.ui.in_([m.descritor_ui for m, _ in linhas]),
                   DescritorTexto.idioma.in_(("pt", "en", "es", "fr")))).all():
        if nome:
            nomes.setdefault(ui, {})[idioma] = nome
    return {
        "edicao": f"DeCS {edicao.versao}", "total_geral": total_geral, "respondidas": len(meus), "total": total,
        "skip": skip, "limit": limit,
        # sem tipo, situacao nem decisao oficial: a revisao e cega
        "itens": [{"id": m.id, "termo": t.termo, "descritor": m.descritor_ui,
                   "nome_oficial": nomes.get(m.descritor_ui, {}),
                   "meu_parecer": ({"categoria": meus[m.id].categoria, "comentario": meus[m.id].comentario}
                                   if m.id in meus else None)} for m, t in linhas],
    }


@router.put("/revisao-independente/{ligacao_id}")
def registrar_parecer(
    ligacao_id: int,
    entrada: ParecerEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    m = db.get(VocabularioMapeamento, ligacao_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Ligação não encontrada.")
    p = db.scalar(select(VocabularioRevisaoIndependente).where(
        VocabularioRevisaoIndependente.mapeamento_id == m.id, VocabularioRevisaoIndependente.revisor_id == usuario.id))
    anterior = p.categoria if p else None
    if p is None:
        p = VocabularioRevisaoIndependente(mapeamento_id=m.id, revisor_id=usuario.id, categoria=entrada.categoria)
        db.add(p)
    else:
        p.categoria, p.atualizado_em = entrada.categoria, _agora()
    p.comentario = (entrada.comentario or "").strip() or None
    db.flush()
    db.add(AuditLog(
        usuario_id=usuario.id, acao="vocabulario_revisao_independente", entidade="vocabulario_mapeamento",
        entidade_id=m.id, resultado="sucesso",
        detalhes=json.dumps({"descritor": m.descritor_ui, "antes": anterior, "depois": p.categoria},
                            ensure_ascii=False),
    ))
    db.commit()
    return {"id": m.id, "categoria": p.categoria}


def _aceita(categoria: str) -> str:
    return "rejeitar" if categoria == "rejeitar" else "aceitar"


@router.get("/revisao-independente/concordancia")
def concordancia(
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    """Kappa de Cohen para cada par de revisores, sobre as ligacoes que os
    dois responderam: (a) nas 6 categorias; (b) so aceitar x rejeitar.
    Numeros agregados: nenhum parecer individual e devolvido."""
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return {"edicao": None, "ligacoes": 0, "revisores": [], "pares": []}
    total = db.scalar(select(func.count()).select_from(VocabularioMapeamento)
                      .where(VocabularioMapeamento.edicao_id == edicao.id)) or 0
    respostas: dict[int, dict[int, str]] = {}
    for revisor_id, mapeamento_id, categoria in db.execute(
            select(VocabularioRevisaoIndependente.revisor_id, VocabularioRevisaoIndependente.mapeamento_id,
                   VocabularioRevisaoIndependente.categoria)
            .join(VocabularioMapeamento, VocabularioMapeamento.id == VocabularioRevisaoIndependente.mapeamento_id)
            .where(VocabularioMapeamento.edicao_id == edicao.id)).all():
        respostas.setdefault(revisor_id, {})[mapeamento_id] = categoria
    nomes = {u.id: u.nome for u in db.scalars(select(User).where(User.id.in_(list(respostas) or [0])))}
    pares = []
    for a, b in combinations(sorted(respostas), 2):
        comuns = sorted(set(respostas[a]) & set(respostas[b]))
        pares_cat = [(respostas[a][i], respostas[b][i]) for i in comuns]
        pares.append({
            "revisor_a": nomes.get(a), "revisor_b": nomes.get(b),
            "seis_categorias": kappa_de_cohen(pares_cat),
            "aceitar_ou_rejeitar": kappa_de_cohen([(_aceita(x), _aceita(y)) for x, y in pares_cat]),
        })
    return {
        "edicao": f"DeCS {edicao.versao}", "ligacoes": total, "categorias": list(CATEGORIAS_REVISAO),
        "revisores": [{"nome": nomes.get(r), "respondidas": len(v)} for r, v in sorted(respostas.items())],
        "pares": pares,
    }



# --- Descritores oficiais na lista de achados da curadoria (07/12/2026) ------
# Pedido do Luciano: ao marcar um achado, o curador ve o descritor oficial do
# DeCS ligado a cada termo (codigo e nome) e pode procurar tambem pelo nome
# oficial em en/es/fr. Escolhe-se sempre o TERMO DO RADIX (vocabulario
# controlado); o DeCS aparece como referencia. So os descritores ja ligados
# (nunca o vocabulario inteiro - licenca BIR-DIR-317/26), e so com login.
# 18/12/2026 (pedido do Luciano): o PROFESSOR tambem ve esses descritores ao
# abrir a ficha de um achado (PainelAchadosFicha). Por isso usa-se
# PERFIS_FICHA_LEITURA (admin, suporte, curador, professor) em vez de
# PERFIS_CURADORIA. Continua SO LEITURA e SO dos descritores ja ligados -
# nao amplia o acesso ao vocabulario inteiro nem fere a licenca.

@router.get("/descritores-ligados")
def descritores_ligados(
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return {"edicao": None, "termos": []}
    linhas = db.execute(
        select(VocabularioMapeamento, TermoVocabulario)
        .join(TermoVocabulario, TermoVocabulario.id == VocabularioMapeamento.termo_id)
        .where(VocabularioMapeamento.edicao_id == edicao.id, VocabularioMapeamento.situacao != "rejeitado",
               TermoVocabulario.ativo.is_(True))
        .order_by(TermoVocabulario.id, VocabularioMapeamento.id)).all()
    nomes: dict[str, dict[str, str]] = {}
    for ui, idioma, nome in db.execute(
            select(Descritor.ui, DescritorTexto.idioma, DescritorTexto.nome)
            .join(DescritorTexto, DescritorTexto.descritor_id == Descritor.id)
            .where(Descritor.edicao_id == edicao.id, Descritor.ui.in_({m.descritor_ui for m, _ in linhas}),
                   DescritorTexto.idioma.in_(("pt", "en", "es", "fr")))).all():
        if nome:
            nomes.setdefault(ui, {})[idioma] = nome
    vistos: set[int] = set()
    termos = []
    for m, t in linhas:
        if t.id in vistos:  # um termo -> o primeiro descritor ligado
            continue
        vistos.add(t.id)
        termos.append({"termo_id": t.id, "termo": t.termo, "termo_normalizado": t.termo_normalizado,
                       "descritor": m.descritor_ui,
                       "situacao": m.situacao, "nomes": nomes.get(m.descritor_ui, {})})
    return {"edicao": f"DeCS {edicao.versao}", "termos": termos}


# --- Definicao no idioma do site (07/12/2026) ---------------------------------
# Pedido do Luciano: a descricao do descritor aparece em portugues no site em
# portugues, em ingles no site em ingles, e assim por diante. Para cada idioma:
#   1. a definicao escrita pela EQUIPE nesse idioma (vocabulario_definicao);
#   2. a definicao antiga do termo, se for desse idioma (a da carga do VTRI
#      veio do MeSH, em ingles - a fonte diz "MeSH"/"ingles");
#   3. a definicao oficial do DeCS nesse idioma (nota de escopo do conceito
#      preferido do descritor ligado) - LIDA do DeCS, nunca copiada.
# Licenca BIR-DIR-317/26: um termo por pedido, so com login.

_FONTE_EM_INGLES = re.compile(r"\bmesh\b|ingles|english", re.IGNORECASE)


def idioma_da_definicao_antiga(termo: TermoVocabulario) -> str | None:
    """Idioma da definicao antiga (campo unico, sem idioma): a do MeSH e em
    ingles; a escrita pelo curador, em portugues."""
    if not (termo.definicao or "").strip():
        return None
    return "en" if _FONTE_EM_INGLES.search(normalizar(termo.definicao_fonte or "")) else "pt"


def _notas_decs(db: Session, termo_id: int) -> tuple[dict[str, str], str | None]:
    """Definicoes oficiais do DeCS (por idioma) do descritor ligado ao termo e a fonte."""
    edicao = edicao_ativa(db, SIGLA)
    if edicao is None:
        return {}, None
    ui = db.scalar(select(VocabularioMapeamento.descritor_ui).where(
        VocabularioMapeamento.termo_id == termo_id, VocabularioMapeamento.edicao_id == edicao.id,
        VocabularioMapeamento.situacao != "rejeitado").order_by(VocabularioMapeamento.id).limit(1))
    if ui is None:
        return {}, None
    brutas = {i: (t or "").strip() for i, t in db.execute(
        select(NotaEscopo.idioma, NotaEscopo.texto)
        .join(Conceito, Conceito.id == NotaEscopo.conceito_id)
        .join(Descritor, Descritor.id == Conceito.descritor_id)
        .where(Descritor.edicao_id == edicao.id, Descritor.ui == ui,
               Conceito.preferido.is_(True), NotaEscopo.idioma.in_((*IDIOMAS_TELA, "es-ES")))).all()}
    notas = {i: brutas[i] for i in IDIOMAS_TELA if brutas.get(i)}
    if "es" not in notas and brutas.get("es-ES"):  # so o espanhol da Espanha: vale para o site em espanhol
        notas["es"] = brutas["es-ES"]
    fonte = db.get(Fonte, edicao.fonte_id)
    credito = f"{fonte.sigla} {edicao.versao} – {fonte.detentor}" if fonte else None
    return {i: t for i, t in notas.items() if t}, credito


def definicoes_por_idioma(db: Session, termo: TermoVocabulario) -> dict[str, dict | None]:
    """{idioma: {texto, fonte, origem: equipe|antiga|decs} ou None} nos 4 idiomas do site."""
    da_equipe = {d.idioma: d for d in db.scalars(select(DefinicaoTermo).where(DefinicaoTermo.termo_id == termo.id))}
    idioma_antiga = idioma_da_definicao_antiga(termo)
    notas, credito = _notas_decs(db, termo.id)
    resultado: dict[str, dict | None] = {}
    for idioma in IDIOMAS_TELA:
        if idioma in da_equipe:
            d = da_equipe[idioma]
            resultado[idioma] = {"texto": d.texto, "fonte": d.fonte, "origem": "equipe"}
        elif idioma == idioma_antiga:
            resultado[idioma] = {"texto": termo.definicao.strip(), "fonte": termo.definicao_fonte, "origem": "antiga"}
        elif idioma in notas:
            resultado[idioma] = {"texto": notas[idioma], "fonte": credito, "origem": "decs"}
        else:
            resultado[idioma] = None
    return resultado


@router.get("/termos/{termo_id}/definicoes")
def ver_definicoes(
    termo_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """Tela Vocabulario: a definicao do termo em cada idioma do site, com a origem."""
    termo = db.get(TermoVocabulario, termo_id)
    if termo is None:
        raise HTTPException(status_code=404, detail="Termo não encontrado.")
    return {"termo_id": termo.id, "definicoes": definicoes_por_idioma(db, termo)}


class DefinicaoEntrada(BaseModel):
    # texto vazio apaga a definicao da equipe nesse idioma
    texto: str = Field(default="", max_length=2000)
    fonte: str = Field(default="", max_length=300)


@router.put("/termos/{termo_id}/definicoes/{idioma}")
def salvar_definicao(
    termo_id: int,
    idioma: Literal["pt", "en", "es", "fr"],
    entrada: DefinicaoEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """A equipe escreve (ou apaga) a definicao do termo num idioma - sempre com a fonte."""
    termo = db.get(TermoVocabulario, termo_id)
    if termo is None:
        raise HTTPException(status_code=404, detail="Termo não encontrado.")
    texto, fonte = entrada.texto.strip(), entrada.fonte.strip()
    if texto and not fonte:
        raise HTTPException(status_code=422, detail="Indique a fonte da definição (ex.: DeCS/BIREME ou texto do curador).")
    atual = db.scalar(select(DefinicaoTermo).where(DefinicaoTermo.termo_id == termo.id, DefinicaoTermo.idioma == idioma))
    if texto:
        if atual is None:
            atual = DefinicaoTermo(termo_id=termo.id, idioma=idioma, texto=texto, fonte=fonte)
            db.add(atual)
        else:
            atual.texto, atual.fonte = texto, fonte
        atual.atualizado_por_id = usuario.id
    elif atual is not None:
        db.delete(atual)
    db.add(AuditLog(
        usuario_id=usuario.id, acao="vocabulario_definicao_idioma", entidade="termo_vocabulario",
        entidade_id=termo.id, resultado="sucesso",
        detalhes=json.dumps({"termo": termo.termo, "idioma": idioma, "apagada": not texto}, ensure_ascii=False),
    ))
    db.commit()
    return {"termo_id": termo.id, "definicoes": definicoes_por_idioma(db, termo)}
