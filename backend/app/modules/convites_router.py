"""
Rotas do CONVITE PARA QUEM AINDA NAO TEM CADASTRO (05/12/2026). Regras no
topo de app/modules/convites.py.

- POST   /convites                    -> gera o convite (devolve o link UMA vez)
- GET    /convites/meus               -> convites que eu gerei e a situacao
- DELETE /convites/{id}               -> revoga
- POST   /convites/aceitar            -> quem acabou de se cadastrar liga a conta
- POST   /convites/{id}/compartilhar  -> quem convidou AUTORIZA: so agora as
                                         imagens vao para "Compartilhadas comigo"
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.compartilhamentos_router import _ficha_compartilhavel, _gravar_compartilhamento
from app.modules.convites import (
    DIAS_VALIDADE,
    MAX_IMAGENS_CONVITE,
    ConviteCadastro,
    novo_token,
    resumo_token,
    situacao,
    validade_padrao,
)
from app.modules.users import User

router = APIRouter(prefix="/convites", tags=["Convites"])

CONVITE_INVALIDO = "Convite inválido, vencido ou já usado."


class NovoConvite(BaseModel):
    curation_ids: List[int] = Field(min_length=1, max_length=MAX_IMAGENS_CONVITE)
    recado: Optional[str] = Field(default=None, max_length=500)


class AceitarConvite(BaseModel):
    token: str = Field(min_length=20, max_length=200)


def _auditar(db: Session, usuario_id: int, acao: str, convite_id: int, detalhes: str) -> None:
    db.add(AuditLog(usuario_id=usuario_id, acao=acao, entidade="convite_cadastro",
                    entidade_id=convite_id, resultado="sucesso", detalhes=detalhes))


def _saida(c: ConviteCadastro, db: Session) -> dict:
    convidado = db.get(User, c.usado_por_id) if c.usado_por_id else None
    return {
        "id": c.id,
        "total_imagens": len(c.curation_ids),
        "curation_ids": list(c.curation_ids),
        "recado": c.recado,
        "situacao": situacao(c),
        "criado_em": c.criado_em.isoformat() if c.criado_em else None,
        "expira_em": c.expira_em.isoformat(),
        # so o NOME de quem aceitou (o e-mail de outra pessoa nunca sai)
        "convidado": convidado.nome if convidado else None,
    }


@router.post("", status_code=201)
@limiter.limit("20/minute")
def criar_convite(request: Request, dados: NovoConvite, usuario: User = Depends(obter_usuario_atual),
                  db: Session = Depends(get_db)):
    ids = list(dict.fromkeys(dados.curation_ids))
    for cid in ids:
        _ficha_compartilhavel(db, cid)  # so imagens aprovadas e ativas
    token = novo_token()
    convite = ConviteCadastro(
        token_hash=resumo_token(token), criado_por_id=usuario.id, curation_ids=ids,
        recado=(dados.recado or "").strip() or None, expira_em=validade_padrao(),
    )
    db.add(convite)
    db.flush()
    _auditar(db, usuario.id, "convite_criado", convite.id, f"imagens={len(ids)}; validade={DIAS_VALIDADE} dias")
    db.commit()
    db.refresh(convite)
    return {
        **_saida(convite, db),
        # o link so aparece AGORA (no banco fica so o resumo do token)
        "link": f"{settings.FRONTEND_URL}/solicitar-acesso?convite={token}",
    }


@router.get("/meus")
def meus_convites(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    convites = (db.query(ConviteCadastro).filter(ConviteCadastro.criado_por_id == usuario.id)
                .order_by(ConviteCadastro.criado_em.desc()).limit(100).all())
    return {"itens": [_saida(c, db) for c in convites]}


def _meu_convite(db: Session, convite_id: int, usuario: User) -> ConviteCadastro:
    convite = db.get(ConviteCadastro, convite_id)
    if not convite or convite.criado_por_id != usuario.id:
        raise HTTPException(status_code=404, detail="Convite não encontrado.")
    return convite


@router.delete("/{convite_id}")
def revogar_convite(convite_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    convite = _meu_convite(db, convite_id, usuario)
    if not convite.revogado_em:
        convite.revogado_em = datetime.now(timezone.utc)
        _auditar(db, usuario.id, "convite_revogado", convite.id, f"situacao_anterior={situacao(convite)}")
        db.commit()
    return _saida(convite, db)


@router.post("/aceitar")
@limiter.limit("10/minute")
def aceitar_convite(request: Request, dados: AceitarConvite, usuario: User = Depends(obter_usuario_atual),
                    db: Session = Depends(get_db)):
    convite = db.query(ConviteCadastro).filter(ConviteCadastro.token_hash == resumo_token(dados.token)).first()
    if not convite or situacao(convite) != "pendente" or convite.criado_por_id == usuario.id:
        # mesma resposta para token errado, vencido, revogado ou ja usado
        raise HTTPException(status_code=404, detail=CONVITE_INVALIDO)
    convite.usado_por_id = usuario.id
    convite.usado_em = datetime.now(timezone.utc)
    _auditar(db, usuario.id, "convite_aceito", convite.id, f"convidado_por={convite.criado_por_id}")
    db.commit()
    # nenhuma imagem aqui: quem convidou ainda precisa autorizar
    return {"mensagem": "Convite aceito. As imagens aparecem em “Compartilhadas comigo” assim que quem convidou autorizar."}


@router.post("/{convite_id}/compartilhar")
@limiter.limit("20/minute")
def compartilhar_convite(request: Request, convite_id: int, usuario: User = Depends(obter_usuario_atual),
                         db: Session = Depends(get_db)):
    convite = _meu_convite(db, convite_id, usuario)
    if situacao(convite) != "aceito" or not convite.usado_por_id:
        raise HTTPException(status_code=409, detail="Só dá para compartilhar depois que a pessoa aceitar o convite.")
    destino = db.get(User, convite.usado_por_id)
    if not destino or not destino.ativo or destino.bloqueado or destino.excluido:
        raise HTTPException(status_code=409, detail="A conta de quem aceitou não está ativa.")
    compartilhadas = 0
    for cid in convite.curation_ids:
        try:
            _ficha_compartilhavel(db, cid)
        except HTTPException:
            continue  # imagem que deixou de estar aprovada fica de fora
        _gravar_compartilhamento(db, usuario.id, destino.id, cid, convite.recado)
        compartilhadas += 1
    convite.compartilhado_em = datetime.now(timezone.utc)
    _auditar(db, usuario.id, "convite_compartilhado", convite.id,
             f"destinatario_id={destino.id}; imagens={compartilhadas}")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Tente de novo.") from None
    return {**_saida(convite, db), "compartilhadas": compartilhadas}
