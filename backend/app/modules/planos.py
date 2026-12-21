"""
Planos e cotas de download (20/12/2026 - Fluxo de Acesso v6, Secoes 3.1 e 8).

Plano e uma dimensao SEPARADA do perfil:
- 'pago'  -> acesso total, SEM cota (default das contas existentes/institucionais);
- 'free'  -> usuario publico, com cota mensal de download.

Cota do Free (REINICIA a cada mes, NAO acumula), ancorada em users.plano_desde:
- imagens 2D: COTA_FREE_2D_MES por mes (padrao 10);
- exames TC/RM: COTA_FREE_TCRM_MES1 no 1o mes (padrao 3) e COTA_FREE_TCRM_DEMAIS
  nos meses seguintes (padrao 2).

TC/RM e identificado por tipo_radiografia in (tomografia, ressonancia); o resto
conta como imagem 2D. O plano 'pago' nunca e barrado.

A cota conta CURADORIAS DISTINTAS baixadas no mes: rebaixar a mesma imagem (ou
baixar os dois formatos - imagens.zip e dicom.zip - da mesma ficha) no mesmo mes
nao consome a cota de novo.
"""
from __future__ import annotations

import calendar
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import settings
from app.core.database import Base

TIPO_2D = "2D"
TIPO_TCRM = "TCRM"
PLANO_FREE = "free"
PLANO_PAGO = "pago"
PLANO_WORKSTATION = "workstation"
PLANOS_VALIDOS = (PLANO_FREE, PLANO_PAGO, PLANO_WORKSTATION)

# Hierarquia dos planos (cada nivel contem o anterior): free < pago < workstation.
_NIVEL_PLANO = {PLANO_FREE: 0, PLANO_PAGO: 1, PLANO_WORKSTATION: 2}

# Nome amigavel do plano exigido, para a mensagem de erro.
_NOME_PLANO = {PLANO_PAGO: "Pago", PLANO_WORKSTATION: "Workstation"}

# Perfis de EQUIPE INTERNA: passam por qualquer cadeado de plano, pois
# precisam das ferramentas independentemente da dimensao comercial
# (DECISAO_planos_3_niveis_workstation_2026-12-21). O plano Workstation e a
# dimensao comercial para profissionais EXTERNOS, nao para a equipe.
_PERFIS_EQUIPE = {"administrador", "curador", "suporte"}


def _valor_perfil(usuario: Any) -> str:
    perfil = getattr(usuario, "perfil", None)
    return str(getattr(perfil, "value", perfil) or "")


def _eh_equipe(usuario: Any) -> bool:
    return _valor_perfil(usuario) in _PERFIS_EQUIPE


def nivel_plano(plano: str | None) -> int:
    """Nivel numerico do plano; desconhecido/nulo cai em 'pago' (default das
    contas existentes, para nao barrar quem ja tinha acesso)."""
    return _NIVEL_PLANO.get(plano or PLANO_PAGO, _NIVEL_PLANO[PLANO_PAGO])


def plano_libera(usuario: Any, plano_minimo: str) -> bool:
    """O usuario tem acesso a um recurso que exige 'plano_minimo'?
    Equipe interna (admin/curador/suporte) sempre libera."""
    if _eh_equipe(usuario):
        return True
    return nivel_plano(getattr(usuario, "plano", PLANO_PAGO)) >= _NIVEL_PLANO[plano_minimo]


def exigir_plano_minimo(usuario: Any, plano_minimo: str, recurso: str) -> None:
    """Barra (HTTP 403) quem nao tem o plano necessario para um recurso.
    Equipe interna passa. Use dentro de um endpoint que ja tem o 'usuario'."""
    if plano_libera(usuario, plano_minimo):
        return
    nome = _NOME_PLANO.get(plano_minimo, plano_minimo)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            f"O recurso '{recurso}' faz parte do plano {nome}. "
            f"Assine o plano {nome} para utilizá-lo."
        ),
    )

# tipos_radiografia que contam como exame de TC/RM (o resto conta como 2D)
_TIPOS_TCRM = {"tomografia", "ressonancia"}


class DownloadRealizado(Base):
    """Um download do acervo por um usuario Free, para a contagem da cota mensal.
    Uma linha por (usuario, curadoria) baixada no mes."""

    __tablename__ = "downloads_realizados"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    curation_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    tipo: Mapped[str] = mapped_column(String(8), nullable=False)  # '2D' | 'TCRM'
    data: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


def tipo_da_ficha(ficha: Any) -> str:
    """Classifica a curadoria para efeito de cota: TC/RM ou 2D."""
    tr = (getattr(ficha, "tipo_radiografia", None) or "").lower()
    return TIPO_TCRM if tr in _TIPOS_TCRM else TIPO_2D


def _add_meses(dt: datetime, n: int) -> datetime:
    """dt + n meses, limitando o dia ao ultimo dia do mes de destino."""
    base = dt.month - 1 + n
    ano = dt.year + base // 12
    mes = base % 12 + 1
    dia = min(dt.day, calendar.monthrange(ano, mes)[1])
    return dt.replace(year=ano, month=mes, day=dia)


def janela_do_mes(plano_desde: datetime, agora: datetime) -> tuple[int, datetime, datetime]:
    """(indice_do_mes, inicio, fim) da janela mensal corrente, ancorada em
    plano_desde. indice 0 = primeiro mes; janela = [inicio, fim)."""
    i = max((agora.year - plano_desde.year) * 12 + (agora.month - plano_desde.month), 0)
    while i > 0 and _add_meses(plano_desde, i) > agora:
        i -= 1
    while _add_meses(plano_desde, i + 1) <= agora:
        i += 1
    return i, _add_meses(plano_desde, i), _add_meses(plano_desde, i + 1)


def allowance(tipo: str, indice_mes: int) -> int:
    """Quantas unidades daquele tipo o Free pode baixar na janela do mes."""
    if tipo == TIPO_2D:
        return settings.COTA_FREE_2D_MES
    return settings.COTA_FREE_TCRM_MES1 if indice_mes == 0 else settings.COTA_FREE_TCRM_DEMAIS


def _ancora(usuario: Any) -> datetime:
    """Data que ancora o calculo mensal: plano_desde, ou a criacao da conta."""
    dt = getattr(usuario, "plano_desde", None) or getattr(usuario, "criado_em", None)
    if dt is None:
        dt = datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _usados_distintos(
    db: Session, user_id: int, tipo: str, inicio: datetime, fim: datetime
) -> int:
    total = (
        db.query(func.count(func.distinct(DownloadRealizado.curation_id)))
        .filter(
            DownloadRealizado.user_id == user_id,
            DownloadRealizado.tipo == tipo,
            DownloadRealizado.data >= inicio,
            DownloadRealizado.data < fim,
        )
        .scalar()
    )
    return int(total or 0)


def _ja_baixou_no_mes(
    db: Session, user_id: int, curation_id: int, inicio: datetime, fim: datetime
) -> bool:
    existe = (
        db.query(DownloadRealizado.id)
        .filter(
            DownloadRealizado.user_id == user_id,
            DownloadRealizado.curation_id == curation_id,
            DownloadRealizado.data >= inicio,
            DownloadRealizado.data < fim,
        )
        .first()
    )
    return existe is not None


def verificar_cota_download(db: Session, usuario: Any, ficha: Any) -> None:
    """Barra (HTTP 403) um download do acervo que ultrapasse a cota do Free.
    Nao faz efeito para quem nao e Free. So VERIFICA (nao registra nada)."""
    if getattr(usuario, "plano", PLANO_FREE) != PLANO_FREE:
        return
    agora = datetime.now(timezone.utc)
    indice, inicio, fim = janela_do_mes(_ancora(usuario), agora)
    tipo = tipo_da_ficha(ficha)
    # rebaixar a mesma imagem no mesmo mes nao consome cota de novo
    if _ja_baixou_no_mes(db, usuario.id, ficha.id, inicio, fim):
        return
    limite = allowance(tipo, indice)
    if _usados_distintos(db, usuario.id, tipo, inicio, fim) >= limite:
        nome = "exames de tomografia/ressonância" if tipo == TIPO_TCRM else "imagens 2D"
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Você atingiu a cota do plano gratuito para {nome} este mês "
                f"(limite de {limite}). Assine o plano pago para baixar sem limites."
            ),
        )


def registrar_download(db: Session, usuario: Any, ficha: Any) -> None:
    """Registra um download do acervo (so para Free; idempotente por mes/curadoria).
    Chamar APOS o download ter sido montado com sucesso."""
    if getattr(usuario, "plano", PLANO_FREE) != PLANO_FREE:
        return
    agora = datetime.now(timezone.utc)
    _indice, inicio, fim = janela_do_mes(_ancora(usuario), agora)
    if _ja_baixou_no_mes(db, usuario.id, ficha.id, inicio, fim):
        return
    db.add(
        DownloadRealizado(user_id=usuario.id, curation_id=ficha.id, tipo=tipo_da_ficha(ficha))
    )
    db.commit()
