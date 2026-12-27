"""
Rotas dos MELHORES MOMENTOS (05/12/2026). Regras em app/modules/momentos.py.

- POST   /momentos                 -> registra (formulario com o PNG do quadro)
- GET    /momentos?serie=...       -> os meus da serie (ou ?curation_ids=1,2 para a prancha)
- GET    /momentos/{id}/imagem     -> o PNG
- PATCH  /momentos/{id}            -> muda descricao, estrutura, complementares
- DELETE /momentos/{id}            -> apaga
"""
from __future__ import annotations

import io
import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from PIL import Image
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.cabecalhos import disposicao_de_arquivo
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.curations import Curation
from app.modules.momentos import LIMITE_MOMENTOS, PLANOS_MOMENTO, MelhorMomento
from app.modules.pasta_router import _exame_da_serie, _ler_png
from app.modules.users import User

router = APIRouter(prefix="/momentos", tags=["Melhores momentos"])


def _auditar(db: Session, usuario: User, acao: str, momento_id: int, detalhes: str) -> None:
    db.add(AuditLog(usuario_id=usuario.id, acao=acao, entidade="melhor_momento", entidade_id=momento_id,
                    resultado="sucesso", detalhes=detalhes[:1000]))


def _saida(m: MelhorMomento) -> dict:
    return {
        "id": m.id, "serie_uid": m.serie_uid, "plano": m.plano, "corte": m.corte, "total_cortes": m.total_cortes,
        "posicao_mm": m.posicao_mm, "descricao": m.descricao, "estrutura": m.estrutura,
        "complementares": m.complementares, "orthanc_reference_id": m.orthanc_reference_id,
        "criado_em": m.criado_em.isoformat() if m.criado_em else None,
    }


def _texto(valor: Optional[str], maximo: int) -> str:
    texto = (valor or "").strip()
    if len(texto) > maximo:
        raise HTTPException(status_code=422, detail=f"Texto grande demais (máximo {maximo} caracteres).")
    return texto


@router.post("", status_code=201)
@limiter.limit("30/minute")
def registrar_momento(
    request: Request,
    serie_uid: str = Form(..., min_length=3, max_length=64),
    plano: str = Form(..., max_length=12),
    corte: Optional[int] = Form(default=None, ge=0, le=100000),
    total_cortes: Optional[int] = Form(default=None, ge=0, le=100000),
    posicao_mm: Optional[str] = Form(default=None, max_length=200),
    pixel_mm: Optional[float] = Form(default=None, gt=0, le=50, allow_inf_nan=False),
    descricao: Optional[str] = Form(default=None, max_length=1000),
    estrutura: Optional[str] = Form(default=None, max_length=200),
    complementares: Optional[str] = Form(default=None, max_length=1000),
    imagem: UploadFile = File(...),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    if plano not in PLANOS_MOMENTO:
        raise HTTPException(status_code=422, detail="Plano inválido.")
    posicao = None
    if posicao_mm:
        try:
            posicao = [round(float(v), 2) for v in json.loads(posicao_mm)]
        except (ValueError, TypeError) as erro:
            raise HTTPException(status_code=422, detail="Posição inválida.") from erro
        if len(posicao) != 3:
            raise HTTPException(status_code=422, detail="Posição inválida.")
    ref = _exame_da_serie(db, serie_uid, usuario)  # a mesma regra do visualizador
    if db.query(MelhorMomento).filter(MelhorMomento.usuario_id == usuario.id).count() >= LIMITE_MOMENTOS:
        raise HTTPException(status_code=409, detail=f"Limite de {LIMITE_MOMENTOS} melhores momentos. Apague alguns para registrar novos.")
    pixels = _ler_png(imagem)  # confere tamanho, formato e dimensoes
    saida = io.BytesIO()
    Image.fromarray(pixels).save(saida, "PNG", optimize=True)  # regrava: so os pixels, sem metadados
    momento = MelhorMomento(
        usuario_id=usuario.id, orthanc_reference_id=ref.id, serie_uid=serie_uid, plano=plano, corte=corte,
        total_cortes=total_cortes, posicao_mm=posicao, pixel_mm=pixel_mm, descricao=_texto(descricao, 1000),
        estrutura=_texto(estrutura, 200), complementares=_texto(complementares, 1000), imagem_png=saida.getvalue(),
    )
    db.add(momento)
    db.flush()
    _auditar(db, usuario, "momento_registrado", momento.id, f"ref={ref.id}; plano={plano}; corte={corte}")
    db.commit()
    db.refresh(momento)
    return _saida(momento)


@router.get("")
def listar_momentos(
    serie: Optional[str] = Query(default=None, max_length=64),
    curation_ids: Optional[str] = Query(default=None, max_length=1000),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    consulta = db.query(MelhorMomento).filter(MelhorMomento.usuario_id == usuario.id)
    if serie:
        consulta = consulta.filter(MelhorMomento.serie_uid == serie)
    elif curation_ids:
        try:
            ids = [int(v) for v in curation_ids.split(",") if v.strip()][:100]
        except ValueError as erro:
            raise HTTPException(status_code=422, detail="Lista de imagens inválida.") from erro
        refs = [r for (r,) in db.query(Curation.orthanc_reference_id).filter(Curation.id.in_(ids)).all()]
        consulta = consulta.filter(MelhorMomento.orthanc_reference_id.in_(refs or [-1]))
    else:
        raise HTTPException(status_code=422, detail="Informe a série ou as imagens.")
    return {"itens": [_saida(m) for m in consulta.order_by(MelhorMomento.criado_em).limit(LIMITE_MOMENTOS).all()]}


def _meu(db: Session, momento_id: int, usuario: User) -> MelhorMomento:
    momento = db.get(MelhorMomento, momento_id)
    if not momento or momento.usuario_id != usuario.id:
        raise HTTPException(status_code=404, detail="Registro não encontrado.")
    return momento


@router.get("/{momento_id}/imagem")
def imagem_do_momento(momento_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    momento = _meu(db, momento_id, usuario)
    return Response(content=momento.imagem_png, media_type="image/png", headers={
        "Content-Disposition": disposicao_de_arquivo(f"melhor-momento-{momento.id}.png", baixar=False),
        "Cache-Control": "private, no-store"})


class EdicaoMomento(BaseModel):
    descricao: Optional[str] = Field(default=None, max_length=1000)
    estrutura: Optional[str] = Field(default=None, max_length=200)
    complementares: Optional[str] = Field(default=None, max_length=1000)


@router.patch("/{momento_id}")
def editar_momento(momento_id: int, dados: EdicaoMomento, usuario: User = Depends(obter_usuario_atual),
                   db: Session = Depends(get_db)):
    momento = _meu(db, momento_id, usuario)
    for campo in ("descricao", "estrutura", "complementares"):
        valor = getattr(dados, campo)
        if valor is not None:
            setattr(momento, campo, valor.strip())
    db.commit()
    return _saida(momento)


@router.delete("/{momento_id}")
def apagar_momento(momento_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    momento = _meu(db, momento_id, usuario)
    _auditar(db, usuario, "momento_apagado", momento.id, f"ref={momento.orthanc_reference_id}")
    db.delete(momento)
    db.commit()
    return {"apagado": momento_id}


def momentos_para_prancha(db: Session, usuario: User, ids: list[int]) -> list[MelhorMomento]:
    """Os registros escolhidos para a prancha, so os da propria pessoa, na ordem pedida."""
    if not ids:
        return []
    achados = {m.id: m for m in db.query(MelhorMomento).filter(
        MelhorMomento.id.in_(ids), MelhorMomento.usuario_id == usuario.id).all()}
    return [achados[i] for i in dict.fromkeys(ids) if i in achados]
