"""
MEDIDAS QUE FICAM GUARDADAS (RDX-036 / R-02, 23/12/2026).

As medidas feitas na Estacao (distancia, angulo, densidade, areas e seta) sumiam
ao fechar a pagina. Agora ficam aqui, por PESSOA e por SERIE: so o dono ve, muda
e apaga. O arquivo DICOM nunca muda.

O que se guarda e a POSICAO na imagem (coluna, linha e corte do volume, com
casas decimais), nunca o valor em mm: se o curador calibrar a escala depois, a
medida reaberta sai com o valor certo. O numero mostrado e sempre recalculado
pela tela. So a media de cinza das areas vem junto, porque depende da imagem.

A lista e gravada inteira, com o numero da versao que a tela tinha. Se outra
janela gravou antes, o servidor recusa (409) e a tela junta as duas.

Versoes anteriores: como na pintura (RDX-035), ate MAX_VERSOES. Guarda quando a
ultima tem mais de INTERVALO, quando alguma medida sai da lista ou quando a tela
pede (ao voltar a uma versao).

Rotas:
- GET /medidas/serie/{uid}          -> as MINHAS medidas nesta serie
- PUT /medidas/serie/{uid}          -> grava a lista
- GET /medidas/serie/{uid}/versoes  -> como a lista estava antes
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base, get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.calibracao import UID, _origem_da_serie_gerada, _serie_permitida
from app.modules.segmentacoes_versoes import abrir_vaga
from app.modules.users import User

INTERVALO = timedelta(minutes=2)
MAX_VERSOES = 15
MAX_MEDIDAS = 200


class MedidasGuardadas(Base):
    __tablename__ = "medidas_guardadas"
    __table_args__ = (UniqueConstraint("usuario_id", "serie_uid", name="uq_medidas_guardadas_pessoa_serie"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # o dono e autor. Apagar a conta apaga as medidas.
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    serie_uid: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    itens: Mapped[list] = mapped_column(JSON, nullable=False)
    versao: Mapped[int] = mapped_column(Integer, nullable=False)
    salva_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MedidasVersao(Base):
    __tablename__ = "medidas_versoes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    medidas_id: Mapped[int] = mapped_column(Integer, ForeignKey("medidas_guardadas.id", ondelete="CASCADE"), nullable=False, index=True)
    itens: Mapped[list] = mapped_column(JSON, nullable=False)
    # quando a lista estava assim (o ultimo salvamento dela)
    salva_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    guardada_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


Posicao = Annotated[float, Field(ge=-100000, le=100000, allow_inf_nan=False)]
Ponto = Annotated[list[Posicao], Field(min_length=3, max_length=3)]
Direcao = Annotated[list[Annotated[float, Field(ge=-1.001, le=1.001, allow_inf_nan=False)]], Field(min_length=3, max_length=3)]
PONTOS_POR_TIPO = {"distancia": 2, "angulo": 3, "densidade": 1, "area": 4, "retangulo": 4, "seta": 2}


class Medida(BaseModel):
    model_config = ConfigDict(extra="forbid")

    uid: str = Field(min_length=1, max_length=64, pattern=r"^[0-9a-zA-Z.\-]+$")
    tipo: Literal["distancia", "angulo", "densidade", "area", "retangulo", "seta"]
    nome: str = Field(default="", max_length=30)
    plano: Literal["axial", "sagital", "coronal"]
    # o numero mostrado no quadro; nulo com as linhas giradas
    corte: int | None = Field(default=None, ge=1, le=100000)
    pontos: list[Ponto] = Field(min_length=1, max_length=4)
    normal: Direcao
    cima: Direcao
    texto: str = Field(default="", max_length=80)
    # onde a pessoa deixou o texto da medida (nulo = lugar automatico)
    rotulo: Ponto | None = None
    media: float | None = Field(default=None, allow_inf_nan=False)

    @model_validator(mode="after")
    def _pontos_do_tipo(self):
        if len(self.pontos) != PONTOS_POR_TIPO[self.tipo]:
            raise ValueError("Quantidade de pontos incompatível com o tipo da medida.")
        return self


class PedidoMedidas(BaseModel):
    itens: list[Medida] = Field(max_length=MAX_MEDIDAS)
    # a versao que a tela tinha (0 = nenhuma)
    versao: int = Field(ge=0)
    # de quem sao: a sessao pode ter mudado de pessoa com a tela aberta
    autor_id: int
    guardar_anterior: bool = False

    @model_validator(mode="after")
    def _sem_repetir(self):
        if len({m.uid for m in self.itens}) != len(self.itens):
            raise ValueError("Medida repetida.")
        return self


router = APIRouter(prefix="/medidas", tags=["Medidas guardadas"])


def _conferir_acesso(db: Session, serie_uid: str, usuario: User) -> None:
    """Quem pode abrir a serie (a original ou uma gerada a partir dela)."""
    try:
        _serie_permitida(db, serie_uid, usuario)
    except HTTPException:
        if _origem_da_serie_gerada(db, serie_uid, usuario) is None:
            raise


def _minhas(db: Session, serie_uid: str, usuario: User):
    return db.query(MedidasGuardadas).filter(MedidasGuardadas.usuario_id == usuario.id, MedidasGuardadas.serie_uid == serie_uid)


def _saida(m: MedidasGuardadas | None, usuario: User) -> dict:
    return {
        "autor": usuario.nome, "autor_id": usuario.id,
        "itens": m.itens if m else [], "versao": m.versao if m else 0, "salva_em": m.salva_em.isoformat() if m else None,
    }


def _versoes(db: Session, m: MedidasGuardadas) -> list[MedidasVersao]:
    """Da mais nova para a mais antiga."""
    return db.query(MedidasVersao).filter(MedidasVersao.medidas_id == m.id).order_by(MedidasVersao.salva_em.desc(), MedidasVersao.id.desc()).all()


def _guardar_anterior(db: Session, m: MedidasGuardadas, novos: list[dict], agora: datetime, sempre: bool) -> None:
    if not m.itens:
        return
    guardadas = _versoes(db, m)
    saiu_alguma = {i["uid"] for i in m.itens} - {i["uid"] for i in novos}
    if guardadas and not sempre and not saiu_alguma and agora - max(v.guardada_em for v in guardadas) < INTERVALO:
        return
    abrir_vaga(db, guardadas, MAX_VERSOES)
    db.add(MedidasVersao(medidas_id=m.id, itens=m.itens, salva_em=m.salva_em, guardada_em=agora))


@router.get("/serie/{serie_uid}")
def ler(serie_uid: str = UID, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    _conferir_acesso(db, serie_uid, usuario)
    return _saida(_minhas(db, serie_uid, usuario).first(), usuario)


@router.put("/serie/{serie_uid}")
def gravar(pedido: PedidoMedidas, serie_uid: str = UID, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    if pedido.autor_id != usuario.id:
        raise HTTPException(status_code=403, detail="Estas medidas são de outra pessoa.")
    _conferir_acesso(db, serie_uid, usuario)
    mudou = HTTPException(status_code=409, detail="As medidas mudaram em outra janela.")
    m = _minhas(db, serie_uid, usuario).with_for_update().first()
    if (m.versao if m else 0) != pedido.versao:
        raise mudou
    novos = [i.model_dump() for i in pedido.itens]
    if m and m.itens == novos:
        return _saida(m, usuario)
    agora = datetime.now(timezone.utc)
    if m:
        _guardar_anterior(db, m, novos, agora, pedido.guardar_anterior)
    else:
        m = MedidasGuardadas(usuario_id=usuario.id, serie_uid=serie_uid, versao=0)
        db.add(m)
    antes = len(m.itens or [])
    m.itens, m.versao, m.salva_em = novos, m.versao + 1, agora
    try:
        db.flush()
    except IntegrityError as erro:  # duas janelas gravando a primeira medida ao mesmo tempo
        db.rollback()
        raise mudou from erro
    db.add(AuditLog(usuario_id=usuario.id, acao="medidas_guardadas", entidade="serie", resultado="sucesso",
                    detalhes=f"Série {serie_uid}: medidas pessoais, de {antes} para {len(novos)}."))
    saida = _saida(m, usuario)  # antes do commit: depois dele, ja podiam ser as medidas de outra janela (RDX-374)
    db.commit()
    return saida


@router.get("/serie/{serie_uid}/versoes")
def versoes(serie_uid: str = UID, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    _conferir_acesso(db, serie_uid, usuario)
    m = _minhas(db, serie_uid, usuario).first()
    return {"itens": [{"id": v.id, "salva_em": v.salva_em.isoformat(), "medidas": v.itens} for v in (_versoes(db, m) if m else [])]}
