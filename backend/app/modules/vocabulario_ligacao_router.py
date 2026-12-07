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
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA, PERFIS_CURADORIA_ESCRITA, exigir_perfis, obter_usuario_atual
from app.modules.terminologia.importacao import edicao_ativa
from app.modules.terminologia.modelo import (ArquivoImportado, Conceito, Descritor, DescritorTexto, Fonte, Importacao,
                                             NotaEscopo)
from app.modules.users import User
from app.modules.vocabulario import SinonimoTermo, TermoVocabulario, normalizar
from app.modules.vocabulario_ligacao import VocabularioMapeamento, VocabularioRotulo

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
                rotulos: list[VocabularioRotulo], decisor: str | None) -> dict:
    return {
        "id": m.id, "termo_id": termo.id, "termo": termo.termo, "descritor": m.descritor_ui,
        "nome_oficial": nomes, "tipo": m.tipo, "situacao": m.situacao, "justificativa": m.justificativa,
        "decidido_por": decisor, "decidido_em": m.decidido_em.isoformat() if m.decidido_em else None,
        "rotulos": [{"id": r.id, "idioma": r.idioma, "rotulo": r.rotulo, "origem": r.origem, "situacao": r.situacao}
                    for r in sorted(rotulos, key=lambda r: ("pt", "en", "es", "fr").index(r.idioma))],
    }


@router.get("/ligacoes")
def listar_ligacoes(
    filtro: str | None = Query(default=None, max_length=20, pattern=r"^(a_conferir|validado|rejeitado|nome_diferente)$"),
    q: str | None = Query(default=None, max_length=100),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=MAX_POR_PAGINA),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """Ligacoes da edicao ativa, com contagens por situacao. `nome_diferente` =
    o nome da tela do Radix difere do DeCS (tipo diferente de "igual")."""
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
    if q and q.strip():
        base = base.where(TermoVocabulario.termo.ilike(f"%{q.strip()}%"))
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    linhas = db.execute(base.order_by(TermoVocabulario.termo).offset(skip).limit(limit)).all()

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
    return {
        "edicao": f"DeCS {edicao.versao}", "total": total, "contagens": contagens, "skip": skip, "limit": limit,
        "itens": [_serializar(m, t, nomes.get(m.descritor_ui, {}), rotulos.get(t.id, []),
                              decisores.get(m.decidido_por_id)) for m, t in linhas],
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
