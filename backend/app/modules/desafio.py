"""
RESULTADOS DO MODO DESAFIO PARA A PESQUISA (pedido do Luciano, 24/11/2026:
"vamos inserir no sistema, mas nao vou rodar ate que consigamos o TCLE").

O modo desafio (tela da tomografia aprovada) mostra ao estudante quantas
lesoes ele encontrou. Guardar esse resultado serve para MEDIR O APRENDIZADO
na pesquisa do mestrado - mas sao dados de estudantes (pessoas), entao so
podem ser guardados com o TCLE (Termo de Consentimento Livre e Esclarecido)
aprovado pelo comite de etica e com o consentimento de CADA estudante
(LGPD, art. 7, I e art. 11, II, c / Resolucao CNS 510/2016).

Duas travas, as duas no servidor:
1. DESAFIO_REGISTRO_ATIVO (configuracao) - desligado por padrao;
2. TCLE_PESQUISA_VERSAO (configuracao) preenchida E o estudante com o
   consentimento DESSA versao aceito e nao revogado.
Faltando qualquer uma, o resultado e descartado (nada e gravado).

Minimizacao (LGPD art. 6, III): guarda so contagens - total de lesoes,
quantas encontrou e quantos palpites - sem as coordenadas dos cliques.
Apagar a conta do estudante (ou a ficha) apaga os resultados (CASCADE).
"""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.config import settings
from app.core.database import Base, get_db
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.users import User


class ConsentimentoPesquisa(Base):
    """Aceite do TCLE da pesquisa por um usuario (uma linha por versao)."""

    __tablename__ = "consentimentos_pesquisa"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    versao_tcle: Mapped[str] = mapped_column(String(20), nullable=False)
    aceito_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())
    revogado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ResultadoDesafio(Base):
    """Resultado de uma rodada do modo desafio (so contagens)."""

    __tablename__ = "resultados_desafio"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    usuario_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    curation_id: Mapped[int] = mapped_column(Integer, ForeignKey("curations.id", ondelete="CASCADE"), nullable=False, index=True)
    total_lesoes: Mapped[int] = mapped_column(Integer, nullable=False)
    encontradas: Mapped[int] = mapped_column(Integer, nullable=False)
    palpites: Mapped[int] = mapped_column(Integer, nullable=False)
    versao_tcle: Mapped[str] = mapped_column(String(20), nullable=False)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now())


router = APIRouter(prefix="/desafio", tags=["Modo desafio (pesquisa)"])


class ResultadoEntrada(BaseModel):
    total_lesoes: int = Field(..., ge=1, le=500)
    encontradas: int = Field(..., ge=0, le=500)
    palpites: int = Field(..., ge=0, le=502)

    @model_validator(mode="after")
    def _coerente(self):
        if self.encontradas > self.total_lesoes:
            raise ValueError("Encontradas nao pode passar do total de lesoes.")
        if self.palpites > self.total_lesoes + 2:
            raise ValueError("Palpites acima do permitido (lesoes + 2).")
        return self


def _consentimento_vigente(db: Session, usuario_id: int, versao: str) -> ConsentimentoPesquisa | None:
    return (
        db.query(ConsentimentoPesquisa)
        .filter(
            ConsentimentoPesquisa.usuario_id == usuario_id,
            ConsentimentoPesquisa.versao_tcle == versao,
            ConsentimentoPesquisa.revogado_em.is_(None),
        )
        .first()
    )


@router.post("/{curation_id}/resultado")
def registrar_resultado(
    curation_id: int,
    dados: ResultadoEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Recebe o resultado de uma rodada; so GRAVA com as duas travas abertas
    (registro ligado + TCLE configurado e aceito pelo usuario). Senao
    descarta e diz o motivo."""
    from app.modules.search_router import _buscar_ficha_aprovada

    ficha = _buscar_ficha_aprovada(db, curation_id)
    if not settings.DESAFIO_REGISTRO_ATIVO:
        return {"registrado": False, "motivo": "registro_desligado"}
    versao = settings.TCLE_PESQUISA_VERSAO.strip()
    if not versao:
        return {"registrado": False, "motivo": "tcle_indisponivel"}
    if not _consentimento_vigente(db, usuario.id, versao):
        return {"registrado": False, "motivo": "sem_consentimento"}
    db.add(ResultadoDesafio(
        usuario_id=usuario.id, curation_id=ficha.id, total_lesoes=dados.total_lesoes,
        encontradas=dados.encontradas, palpites=dados.palpites, versao_tcle=versao,
    ))
    db.commit()
    return {"registrado": True, "motivo": None}


@router.get("/consentimento")
def situacao_consentimento(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    versao = settings.TCLE_PESQUISA_VERSAO.strip()
    return {
        "versao_tcle": versao or None,
        "aceito": bool(versao) and _consentimento_vigente(db, usuario.id, versao) is not None,
        "registro_ativo": settings.DESAFIO_REGISTRO_ATIVO,
    }


@router.post("/consentimento", status_code=201)
def aceitar_consentimento(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    versao = settings.TCLE_PESQUISA_VERSAO.strip()
    if not versao:
        raise HTTPException(status_code=409, detail="O TCLE da pesquisa ainda não está disponível.")
    if not _consentimento_vigente(db, usuario.id, versao):
        db.add(ConsentimentoPesquisa(usuario_id=usuario.id, versao_tcle=versao))
        db.add(AuditLog(
            usuario_id=usuario.id, acao="consentimento_pesquisa_aceito", entidade="user", entidade_id=usuario.id,
            resultado="sucesso", detalhes=f"Aceitou o TCLE da pesquisa (versão {versao}).",
        ))
        db.commit()
    return {"versao_tcle": versao, "aceito": True}


@router.delete("/consentimento")
def revogar_consentimento(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    vigentes = (
        db.query(ConsentimentoPesquisa)
        .filter(ConsentimentoPesquisa.usuario_id == usuario.id, ConsentimentoPesquisa.revogado_em.is_(None))
        .all()
    )
    agora = datetime.now(timezone.utc)
    for c in vigentes:
        c.revogado_em = agora
    if vigentes:
        db.add(AuditLog(
            usuario_id=usuario.id, acao="consentimento_pesquisa_revogado", entidade="user", entidade_id=usuario.id,
            resultado="sucesso", detalhes="Revogou o consentimento da pesquisa (novos resultados deixam de ser guardados).",
        ))
    db.commit()
    return {"aceito": False}


# ------------------------------------------------------------------ resultados
# 30/11/2026 (pedido do Luciano: "preciso ter tudo ativado enquanto esta
# localhost, vamos testar"): o pesquisador precisa VER os resultados
# guardados para avaliar a funcao. So o ADMINISTRADOR (o pesquisador
# responsavel). Saida PSEUDONIMIZADA (LGPD art. 13, par. 4): cada estudante
# vira um codigo "P-xxxxxxxx" (HMAC do numero de cadastro com a chave do
# sistema) - o mesmo estudante tem sempre o mesmo codigo, mas o codigo nao
# revela quem e. Sem nome, e-mail ou numero de cadastro. Cada consulta fica
# na auditoria.
import csv  # noqa: E402
import hashlib  # noqa: E402
import hmac  # noqa: E402
import io  # noqa: E402

from fastapi import Query  # noqa: E402
from fastapi.responses import Response  # noqa: E402

from app.modules.auth import PERFIS_ADMIN, exigir_perfis  # noqa: E402


def _chave_pseudonimo() -> bytes:
    """Chave so para os codigos de participante (30/11/2026, ASVS 11.1.1):
    derivada da JWT_SECRET_KEY por HKDF-SHA256 com contexto proprio, como o
    cofre do login em duas etapas. Assim a chave que assina as sessoes nunca
    e usada diretamente para outra finalidade. Trocar a JWT_SECRET_KEY muda
    os codigos (docs/CRIPTOGRAFIA.md)."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"radix-imago/desafio-pseudonimo/v1").derive(
        settings.JWT_SECRET_KEY.encode("utf-8")
    )


def codigo_participante(usuario_id: int) -> str:
    return "P-" + hmac.new(_chave_pseudonimo(), f"desafio:{usuario_id}".encode(), hashlib.sha256).hexdigest()[:8]


@router.get("/resultados")
def listar_resultados(
    formato: str = Query("json", max_length=4, pattern="^(json|csv)$"),
    usuario: User = Depends(exigir_perfis(*PERFIS_ADMIN)),
    db: Session = Depends(get_db),
):
    from app.modules.curations import Curation

    linhas = (
        db.query(ResultadoDesafio, Curation.tipo_radiografia)
        .join(Curation, Curation.id == ResultadoDesafio.curation_id)
        .order_by(ResultadoDesafio.id)
        .all()
    )
    itens = [
        {
            "participante": codigo_participante(r.usuario_id),
            "ficha": r.curation_id,
            "tipo_exame": tipo,
            "total_lesoes": r.total_lesoes,
            "encontradas": r.encontradas,
            "palpites": r.palpites,
            "acerto": round(r.encontradas / r.total_lesoes, 4) if r.total_lesoes else None,
            "versao_tcle": r.versao_tcle,
            "data": r.criado_em.isoformat() if r.criado_em else None,
        }
        for r, tipo in linhas
    ]
    participantes = {i["participante"] for i in itens}
    consentimentos = db.query(func.count(ConsentimentoPesquisa.id)).filter(ConsentimentoPesquisa.revogado_em.is_(None)).scalar() or 0
    db.add(AuditLog(
        usuario_id=usuario.id, acao="consulta_resultados_desafio", entidade="resultados_desafio", entidade_id=None,
        resultado="sucesso", detalhes=f"Consultou os resultados do modo desafio ({formato}): {len(itens)} rodadas, pseudonimizadas.",
    ))
    db.commit()
    if formato == "csv":
        saida = io.StringIO()
        campos = ["participante", "ficha", "tipo_exame", "total_lesoes", "encontradas", "palpites", "acerto", "versao_tcle", "data"]
        escritor = csv.DictWriter(saida, fieldnames=campos, delimiter=";")
        escritor.writeheader()
        escritor.writerows(itens)
        return Response(
            content=saida.getvalue().encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="radix-imago-resultados-desafio.csv"', "Cache-Control": "no-store"},
        )
    acertos = [float(i["acerto"]) for i in itens if i["acerto"] is not None]
    return {
        "registro_ativo": settings.DESAFIO_REGISTRO_ATIVO,
        "versao_tcle": settings.TCLE_PESQUISA_VERSAO.strip() or None,
        "consentimentos_vigentes": consentimentos,
        "total_rodadas": len(itens),
        "total_participantes": len(participantes),
        "acerto_medio": round(sum(acertos) / len(acertos), 4) if acertos else None,
        "itens": itens,
    }
