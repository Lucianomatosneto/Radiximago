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
- CALIBRACAO GUIADA (RDX-037 / R-03, 23/12/2026): calibrar ja muda a escala,
  mas a marca "nao calibrado" so sai depois de CONFERIR em um segundo objeto de
  tamanho conhecido. Fica registrado quem conferiu, quando, o que e a diferenca.
  Calibrar de novo pede nova conferencia;
- SERIE GERADA (RDX-071): leva no arquivo a escala da hora em que foi feita. Se a
  calibracao da origem mudar depois, os mm dela ficam com "nao calibrado". Vale
  tambem para os cortes da panoramica da pasta e para as series com o canal
  desenhado (RDX-070), e para a posicao dos melhores momentos (RDX-151);
- o servidor aplica nas contas da tomografia (reconstrucao/fonte.py) e a
  Estacao aplica nos metadados antes de montar o volume.

Rotas:
- GET    /calibracao/serie/{uid}  -> a calibracao (ou {"calibracao": null}) e
  "confirmada": a escala foi conferida pelo curador? (null = nao se sabe)
- PUT    /calibracao/serie/{uid}  -> grava ou troca (curador/admin)
- POST   /calibracao/serie/{uid}/conferencia -> confere no 2o objeto (curador/admin)
- DELETE /calibracao/serie/{uid}  -> desfaz (curador/admin)
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Integer, String, or_
from sqlalchemy.orm import Mapped, Session, mapped_column
from sqlalchemy.sql import func

from app.core.database import Base, SessionLocal, get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA_ESCRITA, exigir_perfis, obter_usuario_atual
from app.modules.users import User

MM_MIN, MM_MAX = 0.02, 4.0  # faixa aceita para o tamanho do pixel (mm)
# CONFERENCIA: diferenca aceita entre o medido e o real, ou 1 pixel (o erro de quem
# clica), o que for maior. O objeto precisa ter MIN_PIXELS para 1 pixel pesar pouco.
TOLERANCIA = 0.05
MIN_PIXELS = 10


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
    # a medida usada para calibrar (identificador na Estacao): a conferencia pede outra
    referencia_uid: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # RDX-037: a conferencia no 2o objeto. Nulo = calibrada, mas ainda nao conferida
    conferencia_medido_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    conferencia_real_mm: Mapped[float | None] = mapped_column(Float, nullable=True)
    conferencia_estrutura: Mapped[str | None] = mapped_column(String(120), nullable=True)
    conferido_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL", name="fk_calibracoes_serie_conferido_por"), nullable=True)
    conferido_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


def mm_por_pixel_da_serie(serie_uid: str) -> float | None:
    """Para o servidor (reconstrucao/fonte.py): o tamanho calibrado do pixel
    da serie, ou None. Sessao curta e propria (BUG-15: nao segura conexao)."""
    db = SessionLocal()
    try:
        c = db.query(CalibracaoSerie.mm_por_pixel).filter(CalibracaoSerie.serie_uid == serie_uid).first()
        return float(c[0]) if c else None
    finally:
        db.close()


def escala_conferida(serie_uid: str) -> bool:
    """Para o servidor (reconstrucao/fonte.py): a calibracao desta serie ja foi
    conferida em um segundo objeto?"""
    db = SessionLocal()
    try:
        return _conferida(db, serie_uid)
    finally:
        db.close()


def gerada_na_escala_atual(serie_gerada: str, serie_origem: str) -> bool:
    """Para o servidor (reconstrucao/fonte.py): a serie que o Radix gerou foi feita
    com a escala que vale agora na de origem? Sem registro, nao da para negar."""
    db = SessionLocal()
    try:
        gerada = _registro_da_gerada(db, serie_gerada)
        return gerada is None or not _de_outra_escala(db, serie_origem, gerada.parametros)
    finally:
        db.close()


def _da_pasta(serie_uid: str):
    """o item da pasta com esta serie: a principal ou os cortes transversais da panoramica"""
    from app.modules.pasta import PastaItem

    return or_(PastaItem.serie_uid == serie_uid, PastaItem.parametros.contains({"serie_cortes_uid": serie_uid}))


def _da_reconstrucao(serie_uid: str):
    """a reconstrucao com esta serie: panoramica, cortes, ou as mesmas com o canal desenhado"""
    from app.modules.reconstrucao.modelo import ReconstrucaoTomografia as R

    return or_(R.serie_cortes_uid == serie_uid, R.serie_panoramica_uid == serie_uid,
               R.canal.contains({"serie_panoramica_uid": serie_uid}), R.canal.contains({"serie_cortes_uid": serie_uid}),
               R.canal.contains({"series_anteriores": [serie_uid]}))


def _registro_da_gerada(db: Session, serie_uid: str):
    from app.modules.pasta import PastaItem
    from app.modules.reconstrucao.modelo import ReconstrucaoMPR, ReconstrucaoTomografia

    M = ReconstrucaoMPR
    return (db.query(PastaItem).filter(_da_pasta(serie_uid)).first()
            or db.query(M).filter(M.serie_uid == serie_uid).first()
            or db.query(ReconstrucaoTomografia).filter(_da_reconstrucao(serie_uid)).first())


def _de_outra_escala(db: Session, serie_origem: str, parametros: dict | None) -> bool:
    """RDX-071: a serie gerada leva no arquivo a escala da hora em que foi feita. Se o
    curador calibrou, trocou ou desfez depois, os mm dela nao valem mais. As geradas
    antes de 25/12/2026 nao guardaram a escala: nao se sabe."""
    feita = (parametros or {}).get("pixel_origem_mm")
    if feita is None:
        return False
    agora = db.query(CalibracaoSerie.mm_por_pixel).filter(CalibracaoSerie.serie_uid == serie_origem).first()
    return agora is not None and abs(float(feita) - float(agora[0])) > 0.00002


def _conferida(db: Session, serie_uid: str) -> bool:
    return db.query(CalibracaoSerie.id).filter(CalibracaoSerie.serie_uid == serie_uid, CalibracaoSerie.conferido_em.isnot(None)).first() is not None


def _saida(c: CalibracaoSerie | None, db: Session) -> dict:
    if not c:
        return {"calibracao": None, "confirmada": False}
    autor = db.get(User, c.calibrado_por_id) if c.calibrado_por_id else None
    conferente = db.get(User, c.conferido_por_id) if c.conferido_por_id else None
    conferencia = {
        "medido_mm": c.conferencia_medido_mm, "real_mm": c.conferencia_real_mm, "estrutura": c.conferencia_estrutura,
        "conferido_por": conferente.nome if conferente else None, "conferido_em": c.conferido_em.isoformat(),
    } if c.conferido_em else None
    return {"confirmada": conferencia is not None, "calibracao": {
        "mm_por_pixel": c.mm_por_pixel, "pixel_arquivo_mm": c.pixel_arquivo_mm, "metodo": c.metodo,
        "referencia_mm": c.referencia_mm, "estrutura": c.estrutura,
        "calibrado_por": autor.nome if autor else None,
        "calibrado_em": c.calibrado_em.isoformat() if c.calibrado_em else None,
        "referencia_uid": c.referencia_uid, "conferencia": conferencia,
    }}


class PedidoCalibracao(BaseModel):
    mm_por_pixel: float = Field(..., ge=MM_MIN, le=MM_MAX)
    pixel_arquivo_mm: float | None = Field(default=None, gt=0, le=50)
    metodo: Literal["linha", "valor"]
    referencia_mm: float | None = Field(default=None, gt=0, le=500)
    estrutura: str = Field(default="", max_length=120)
    referencia_uid: str | None = Field(default=None, max_length=64, pattern=r"^[0-9a-zA-Z.\-]+$")

    @model_validator(mode="after")
    def _linha_tem_referencia(self):
        if self.metodo == "linha" and not self.referencia_mm:
            raise ValueError("Na calibração pela linha, informe o tamanho real (mm).")
        if self.metodo == "linha" and not self.estrutura.strip():
            raise ValueError("Na calibração pela linha, informe o que foi medido.")
        return self


class PedidoConferencia(BaseModel):
    # a escala que a tela usava ao medir: se mudou, a medida nao vale
    mm_por_pixel: float = Field(..., ge=MM_MIN, le=MM_MAX)
    medido_mm: float = Field(..., gt=0, le=2000, allow_inf_nan=False)
    real_mm: float = Field(..., gt=0, le=500, allow_inf_nan=False)
    estrutura: str = Field(..., min_length=1, max_length=120, pattern=r"\S")
    medida_uid: str | None = Field(default=None, max_length=64, pattern=r"^[0-9a-zA-Z.\-]+$")


router = APIRouter(prefix="/calibracao", tags=["Calibração das medidas"])
UID = Path(..., min_length=3, max_length=64, pattern=r"^[0-9a-zA-Z.\-]+$")


def _serie_permitida(db: Session, serie_uid: str, usuario: User) -> None:
    from app.modules.pasta_router import _exame_da_serie  # mesma regra da portaria das imagens

    _exame_da_serie(db, serie_uid, usuario)


def uid_da_origem(ref) -> str | None:
    """O UID DICOM da serie do exame; None se o Orthanc nao disser."""
    from app.modules import orthanc_client

    uid = ref.series_instance_uid or ""
    if "." not in uid:  # o banco guarda o ID interno do Orthanc
        uid = orthanc_client.series_instance_uid_dicom(uid) if uid else None
    return uid or None


def escala_da_origem(db: Session, ref, gerada=None) -> bool | None:
    """Para o que o Radix GEROU a partir do exame `ref` (N1-04): False se a escala do
    exame nunca foi conferida, ou se `gerada` (o registro da serie, com `parametros`)
    foi feita em outra escala (RDX-071); None se foi conferida, porque a serie pode ser
    de antes disso, ou se o Orthanc nao disser qual e o exame."""
    return escala_da_gerada(db, uid_da_origem(ref), gerada)


def escala_da_gerada(db: Session, uid: str | None, gerada=None) -> bool | None:
    """A mesma resposta, para quem ja tem o UID da origem (uma lista pergunta ao Orthanc uma vez so)."""
    if gerada is not None and uid and _de_outra_escala(db, uid, gerada.parametros):
        return False
    if not uid or _conferida(db, uid):
        return None
    return False


def escala_do_momento(db: Session, ref, momento) -> bool | None:
    """RDX-151: a posicao (mm) do melhor momento vale na escala da hora em que ele foi
    registrado; trocada a calibracao depois, False. Numa serie gerada, a escala e a do arquivo dela."""
    uid = uid_da_origem(ref)
    gerada = _registro_da_gerada(db, momento.serie_uid)
    situacao = escala_da_gerada(db, uid, gerada)
    if situacao is False or not uid or gerada is not None:
        return situacao
    c = db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == uid).first()
    if c is None:
        return situacao
    # os momentos de antes de 27/12/2026 nao guardaram a escala: vale a data da calibracao
    outra = c.calibrado_em > momento.criado_em if momento.pixel_mm is None else abs(c.mm_por_pixel - momento.pixel_mm) > 0.00002
    return False if outra else situacao


def _origem_da_serie_gerada(db: Session, serie_uid: str, usuario: User):
    """(exame, registro) da serie gerada (pasta pessoal do proprio usuario,
    panoramica, cortes transversais ou MPR de um exame que ele pode abrir)"""
    from app.modules.orthanc_references import OrthancReference
    from app.modules.pasta import PastaItem
    from app.modules.reconstrucao.modelo import ReconstrucaoMPR, ReconstrucaoTomografia
    from app.modules.visualizador_router import _uids_permitidos

    item = db.query(PastaItem).filter(PastaItem.usuario_id == usuario.id, _da_pasta(serie_uid)).first()
    if item:
        return db.get(OrthancReference, item.orthanc_reference_id), item
    feita = (db.query(ReconstrucaoMPR).filter(ReconstrucaoMPR.serie_uid == serie_uid).first()
             or db.query(ReconstrucaoTomografia).filter(_da_reconstrucao(serie_uid)).first())
    ref = db.get(OrthancReference, feita.orthanc_reference_id) if feita else None
    if ref and ref.ativo and ref.study_instance_uid and _uids_permitidos(db, usuario, frozenset({ref.study_instance_uid})):
        return ref, feita
    return None


@router.get("/serie/{serie_uid}")
def ler_calibracao(serie_uid: str = UID, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    try:
        _serie_permitida(db, serie_uid, usuario)
    except HTTPException:
        origem = _origem_da_serie_gerada(db, serie_uid, usuario)
        if origem is None:
            raise
        return {"calibracao": None, "confirmada": escala_da_origem(db, *origem)}
    return _saida(db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == serie_uid).first(), db)


@router.put("/serie/{serie_uid}")
def gravar_calibracao(
    pedido: PedidoCalibracao,
    serie_uid: str = UID,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    _serie_permitida(db, serie_uid, usuario)
    # a trava evita que uma conferencia da escala antiga, feita no mesmo instante, valha para a nova
    c = db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == serie_uid).with_for_update().first()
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
    c.referencia_uid = pedido.referencia_uid if pedido.metodo == "linha" else None
    # escala nova: a conferencia da anterior nao vale
    c.conferencia_medido_mm = c.conferencia_real_mm = c.conferencia_estrutura = c.conferido_por_id = c.conferido_em = None
    detalhe = f" (linha de {pedido.referencia_mm:g} mm em {c.estrutura or 'estrutura não informada'})" if pedido.metodo == "linha" else ""
    db.add(AuditLog(usuario_id=usuario.id, acao="calibracao_medidas", entidade="serie", resultado="sucesso",
                    detalhes=f"Série {serie_uid}: pixel {antes} -> {c.mm_por_pixel:g} mm, método {pedido.metodo}{detalhe}."[:1000]))
    db.commit()
    db.refresh(c)
    return _saida(c, db)


def _igual(a: str | None, b: str | None) -> bool:
    return bool(a and b) and " ".join(a.lower().split()) == " ".join(b.lower().split())


@router.post("/serie/{serie_uid}/conferencia")
def conferir_calibracao(
    pedido: PedidoConferencia,
    serie_uid: str = UID,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """RDX-037: mede um SEGUNDO objeto conhecido. Se bater, a escala fica confirmada."""
    _serie_permitida(db, serie_uid, usuario)
    c = db.query(CalibracaoSerie).filter(CalibracaoSerie.serie_uid == serie_uid).with_for_update().first()
    if not c:
        raise HTTPException(status_code=409, detail="Calibre a série antes de conferir.")
    if abs(c.mm_por_pixel - pedido.mm_por_pixel) > 0.00002:
        raise HTTPException(status_code=409, detail="A calibração mudou. Recarregue a página e meça de novo.")
    if _igual(c.estrutura, pedido.estrutura) or (c.referencia_uid and c.referencia_uid == pedido.medida_uid):
        raise HTTPException(status_code=422, detail="A conferência precisa de outro objeto, diferente do usado para calibrar.")
    if pedido.real_mm < MIN_PIXELS * c.mm_por_pixel:
        raise HTTPException(status_code=422, detail=f"Objeto pequeno demais para conferir: use um com pelo menos {MIN_PIXELS * c.mm_por_pixel:.1f} mm.".replace(".", ",", 1))
    diferenca = pedido.medido_mm - pedido.real_mm
    if abs(diferenca) > max(TOLERANCIA * pedido.real_mm, c.mm_por_pixel) + 1e-6:
        pct = f"{abs(diferenca) / pedido.real_mm * 100:.1f}".replace(".", ",")
        raise HTTPException(status_code=422, detail=f"A medida ficou {pct}% diferente do tamanho real. A escala continua sem confirmação: meça de novo ou refaça a calibração.")
    c.conferencia_medido_mm, c.conferencia_real_mm = round(pedido.medido_mm, 3), pedido.real_mm
    c.conferencia_estrutura = pedido.estrutura.strip()
    c.conferido_por_id = usuario.id
    c.conferido_em = func.now()
    db.add(AuditLog(usuario_id=usuario.id, acao="calibracao_conferida", entidade="serie", resultado="sucesso",
                    detalhes=f"Série {serie_uid}: pixel de {c.mm_por_pixel:g} mm conferido em {c.conferencia_estrutura}: medido {c.conferencia_medido_mm:g} mm, real {c.conferencia_real_mm:g} mm."[:1000]))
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
