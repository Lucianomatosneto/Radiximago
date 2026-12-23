"""
CALIBRACAO DAS MEDIDAS PELO CURADOR (06/12/2026, relatorio de teste,
BUG-02 e BUG-16; decisao do Luciano: "Calibracao pelo curador").

Por que existe: o tamanho do pixel vem do cabecalho DICOM, e arquivos de
origem externa podem trazer um valor errado (a tomografia do acervo diz
1,00 mm e a arcada media 343 mm, cerca de 3 vezes o real). O curador
informa o tamanho real e o Radix guarda AQUI, sem alterar o arquivo.

Regras:
- uma calibracao por serie (UID DICOM); vale para todos que abrem a serie;
- so curador e administrador calibram ou desfazem; tudo na auditoria;
- ler: qualquer pessoa que pode abrir a serie (a mesma regra do visualizador);
- dois metodos: "valor" (digitou o tamanho do pixel) ou "linha" (mediu algo
  de tamanho conhecido; guarda a referencia em mm e a estrutura);
- o servidor aplica nas contas da tomografia (reconstrucao/fonte.py) e a
  Estacao aplica nos metadados antes de montar o volume.

Rotas:
- GET    /calibracao/serie/{uid}  -> a calibracao (ou {"calibracao": null}) e
  "confirmada": a escala foi conferida pelo curador? (null = nao se sabe)
- PUT    /calibracao/serie/{uid}  -> grava ou troca (curador/admin)
- DELETE /calibracao/serie/{uid}  -> desfaz (curador/admin)
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base, SessionLocal, get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA_ESCRITA, exigir_perfis, obter_usuario_atual
from app.modules.users import User

MM_MIN, MM_MAX = 0.02, 4.0  # faixa aceita para o tamanho do pixel (mm)


class CalibracaoSerie(Base):
    __tablename__ = "calibracoes_serie"
    __table_args__ = (
        CheckConstraint("metodo in ('linha','valor')", name="ck_calibracoes_serie_metodo"),
        CheckConstraint("mm_por_pixel > 0.01 and mm_por_pixel < 5", name="ck_calibracoes_serie_faixa"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    serie_uid: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    mm_por_pixel: Mapped[float] = mapped_column(Float, nullable=False)
    pixel_arquivo_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    metodo: Mapped[str] = mapped_column(String(10), nullable=False)
    referencia_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    estrutura: Mapped[str] = mapped_column(String(120), nullable=False, server_default="")
    calibrado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    calibrado_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


def mm_por_pixel_da_serie(serie_uid: str) -> float | None:
    """Para o servidor (reconstrucao/fonte.py): o tamanho calibrado do pixel
    da serie, ou None. Sessao curta e propria (BUG-15: nao segura conexao)."""
    db = SessionLocal()
    try:
        c = db.query(CalibracaoSerie.mm_por_pixel).filter(CalibracaoSerie.serie_uid == serie_uid).first()
        return float(c[0]) if c else None
    finally:
        db.close()


def _saida(c: CalibracaoSerie | None, db: Session) -> dict:
    if not c:
        return {"calibracao": None, "confirmada": False}
    autor = db.get(User, c.calibrado_por_id) if c.calibrado_por_id else None
    return {"confirmada": True, "calibracao": {
        "mm_por_pixel": c.mm_por_pixel, "pixel_arquivo_mm": c.pixel_arquivo_mm, "metodo": c.metodo,
        "referencia_mm": c.referencia_mm, "estrutura": c.estrutura,
        "calibrado_por": autor.nome if autor else None,
        "calibrado_em": c.calibrado_em.isoformat() if c.calibrado_em else None,
    }}


class PedidoCalibracao(BaseModel):
    mm_por_pixel: float = Field(..., ge=MM_MIN, le=MM_MAX)
    pixel_arquivo_mm: float | None = Field(default=None, gt=0, le=50)
    metodo: Literal["linha", "valor"]
    referencia_mm: float | None = Field(default=None, gt=0, le=500)
    estrutura: str = Field(default="", max_length=120)

    @model_validator(mode="after")
    def _linha_tem_referencia(self):
        if self.metodo == "linha" and not self.referencia_mm:
            raise ValueError("Na calibração pela linha, informe o tamanho real (mm).")
        return self


router = APIRouter(prefix="/calibracao", tags=["Calibração das medidas"])
UID = Path(..., min_length=3, max_length=64, pattern=r"^[0-9a-zA-Z.\-]+$")


def _serie_permitida(db: Session, serie_uid: str, usuario: User) -> None:
    from app.modules.pasta_router import _exame_da_serie  # mesma regra da portaria das imagens

    _exame_da_serie(db, serie_uid, usuario)


def escala_da_origem(db: Session, ref) -> bool | None:
    """Para o que o Radix GEROU a partir do exame `ref` (N1-04): False se o exame
    nunca foi calibrado; None se foi, porque a serie pode ser de antes disso, ou
    se o Orthanc nao disser qual e o exame."""
    from app.modules import orthanc_client

    uid = ref.series_instance_uid or ""
    if "." not in uid:  # o banco guarda o ID interno do Orthanc
        uid = orthanc_client.series_instance_uid_dicom(uid) if uid else None
    if not uid or db.query(CalibracaoSerie.id).filter(CalibracaoSerie.serie_uid == uid).first():
        return None
    return False


def _origem_da_serie_gerada(db: Session, serie_uid: str, usuario: User):
    """o exame de onde saiu a serie gerada (pasta pessoal do proprio usuario,
    panoramica, cortes transversais ou MPR de um exame que ele pode abrir)"""
    from app.modules.orthanc_references import OrthancReference
    from app.modules.pasta import PastaItem
    from app.modules.reconstrucao.modelo import ReconstrucaoMPR, ReconstrucaoTomografia
    from app.modules.visualizador_router import _uids_permitidos

    item = db.query(PastaItem).filter(PastaItem.serie_uid == serie_uid, PastaItem.usuario_id == usuario.id).first()
    if item:
        return db.get(OrthancReference, item.orthanc_reference_id)
    R, M = ReconstrucaoTomografia, ReconstrucaoMPR
    feita = (db.query(M.orthanc_reference_id).filter(M.serie_uid == serie_uid).first()
             or db.query(R.orthanc_reference_id).filter((R.serie_cortes_uid == serie_uid) | (R.serie_panoramica_uid == serie_uid)).first())
    ref = db.get(OrthancReference, feita[0]) if feita else None
    if ref and ref.ativo and ref.study_instance_uid and _uids_permitidos(db, usuario, frozenset({ref.study_instance_uid})):
        return ref
    return None


@router.get("/serie/{serie_uid}")
def ler_calibracao(serie_uid: str = UID, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    try:
        _serie_permitida(db, serie_uid, usuario)
    except HTTPException:
        origem = _origem_da_serie_gerada(db, serie_uid, usuario)
        if origem is None:
            raise
        return {"calibracao": None, "confirmada": escala_da_origem(db, origem)}
    return _saida(db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == serie_uid).first(), db)


@router.put("/serie/{serie_uid}")
def gravar_calibracao(
    pedido: PedidoCalibracao,
    serie_uid: str = UID,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    _serie_permitida(db, serie_uid, usuario)
    c = db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == serie_uid).first()
    antes = f"{c.mm_por_pixel:g} mm" if c else "sem calibração"
    if not c:
        c = CalibracaoSerie(serie_uid=serie_uid)
        db.add(c)
    c.mm_por_pixel = round(pedido.mm_por_pixel, 5)
    c.pixel_arquivo_mm = pedido.pixel_arquivo_mm
    c.metodo = pedido.metodo
    c.referencia_mm = pedido.referencia_mm if pedido.metodo == "linha" else None
    c.estrutura = pedido.estrutura.strip()
    c.calibrado_por_id = usuario.id
    c.calibrado_em = func.now()
    detalhe = f" (linha de {pedido.referencia_mm:g} mm em {c.estrutura or 'estrutura não informada'})" if pedido.metodo == "linha" else ""
    db.add(AuditLog(usuario_id=usuario.id, acao="calibracao_medidas", entidade="serie", resultado="sucesso",
                    detalhes=f"Série {serie_uid}: pixel {antes} -> {c.mm_por_pixel:g} mm, método {pedido.metodo}{detalhe}."[:1000]))
    db.commit()
    db.refresh(c)
    return _saida(c, db)


@router.delete("/serie/{serie_uid}")
def desfazer_calibracao(
    serie_uid: str = UID,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    _serie_permitida(db, serie_uid, usuario)
    c = db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == serie_uid).first()
    if c:
        db.add(AuditLog(usuario_id=usuario.id, acao="calibracao_medidas_desfeita", entidade="serie", resultado="sucesso",
                        detalhes=f"Série {serie_uid}: calibração de {c.mm_por_pixel:g} mm desfeita (volta ao valor do arquivo)."))
        db.delete(c)
        db.commit()
    return {"calibracao": None, "confirmada": False}
