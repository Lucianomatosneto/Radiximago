"""
DENTE RAPIDO GUARDADO (RDX-207, 28/12/2026; teste do Luciano na versao 212).

Os pontos do dente rapido, o numero de raizes e o que a gravacao mudou viviam so na pagina
aberta. Ao reabrir o exame, a tela pedia o ponto 1 de novo, e remarcar somava o dente novo
ao antigo. Aqui eles ficam com a estrutura, na area pessoal de quem marcou.

- Grava junto com a pintura, no mesmo commit (ver pintar_varios_cortes): ou entram os dois,
  ou nenhum.
- De cada corte fica a impressao digital da pintura como a conta a deixou, e nao a versao:
  trocar o nome, ou o filtro de densidade, nao muda o desenho. Se a impressao mudou, a pessoa
  pintou depois, e a tela nao troca nada sem perguntar.
- Acompanha a estrutura: muda de nome, e apagada e recuperada com ela.
"""

import hashlib
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import (
    JSON,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    and_,
    false,
    func,
    or_,
)
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.database import Base
from app.modules.segmentacoes_escudo import Area
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal

MAX_PONTOS = 100


class DenteDaEstrutura(Base):
    __tablename__ = "segmentacoes_dentes_rapidos"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # de quem e, e o exame, como em SegmentacaoPessoal
    dono_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    orthanc_reference_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True, index=True)
    series_instance_uid: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    nome: Mapped[str] = mapped_column(String(60), nullable=False)
    pontos: Mapped[list] = mapped_column(JSON, nullable=False)
    raizes: Mapped[int] = mapped_column(Integer, nullable=False)
    # [{plano, corte, sha, anterior}]: o que a ultima gravacao mudou; vazio = foi desfeita
    cortes: Mapped[list] = mapped_column(JSON, nullable=False)
    # o filtro de densidade que a pintura tinha ao ser desfeita: a proxima gravacao o devolve
    limiar_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    limiar_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    # a estrutura foi apagada inteira (segmentacoes_apagadas): espera com ela
    apagada_lote: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PontoDoDente(BaseModel):
    papel: Literal["coroa", "apice", "mesial", "distal", "vestibular", "lingual", "extra"]
    coluna: int = Field(ge=0, le=100000)
    linha: int = Field(ge=0, le=100000)
    corte: int = Field(ge=0, le=100000)
    dentro: bool | None = None  # so nos pontos a mais

    @model_validator(mode="after")
    def _conferir(self):
        if (self.papel == "extra") != (self.dentro is not None):
            raise ValueError("Só o ponto a mais é de dentro ou de fora.")
        return self


class DenteRapido(BaseModel):
    pontos: list[PontoDoDente] = Field(min_length=6, max_length=MAX_PONTOS)
    raizes: int = Field(ge=1, le=3)


def _chave(nome: str) -> str:
    return nome.strip().lower()


def _da_area(area: Area):
    D = DenteDaEstrutura
    mesmo_exame = [false() if area.orthanc_reference_id is None else D.orthanc_reference_id == area.orthanc_reference_id]
    if area.series_instance_uid:
        mesmo_exame.append(D.series_instance_uid == area.series_instance_uid)
    return and_(D.dono_id == area.dono_id, or_(*mesmo_exame))


def _dentes(db: Session, area: Area) -> list[DenteDaEstrutura]:
    return db.query(DenteDaEstrutura).filter(_da_area(area), DenteDaEstrutura.apagada_lote.is_(None)).order_by(DenteDaEstrutura.id).populate_existing().all()


def dente_da_estrutura(db: Session, area: Area, nome: str) -> DenteDaEstrutura | None:
    return next((d for d in _dentes(db, area) if _chave(d.nome) == _chave(nome)), None)


def _digital(mascara: bytes) -> str:
    return hashlib.sha256(mascara).hexdigest()


def guardar_dente(db: Session, area: Area, nome: str, dente: DenteRapido, mudaram: list[tuple[SegmentacaoPessoal, str | None]], nomes_do_exame: set[str]) -> None:
    """`mudaram`: cada corte ja com a pintura nova, e como ele estava antes."""
    pontos = dente.model_dump(exclude_none=True)["pontos"]
    guardado = None
    for d in _dentes(db, area):
        if _chave(d.nome) == _chave(nome):
            guardado = d
        elif _chave(d.nome) not in nomes_do_exame:
            db.delete(d)  # a estrutura saiu corte por corte
    # o pedido repetido, porque a resposta se perdeu: nada mudou agora, e vale o que ja esta guardado
    if guardado is not None and not mudaram and guardado.pontos == pontos and guardado.raizes == dente.raizes:
        return
    if guardado is None:
        guardado = DenteDaEstrutura(dono_id=area.dono_id, orthanc_reference_id=area.orthanc_reference_id, series_instance_uid=area.series_instance_uid, nome=nome)
        db.add(guardado)
    guardado.pontos, guardado.raizes = pontos, dente.raizes
    guardado.cortes = [{"plano": s.plano, "corte": s.corte, "sha": _digital(s.mascara), "anterior": antes} for s, antes in mudaram]


def faixa_de(pinturas: list[SegmentacaoPessoal]) -> tuple[float | None, float | None]:
    """O filtro de densidade da estrutura: vale para todos os cortes dela."""
    return next(((s.limiar_min, s.limiar_max) for s in pinturas if s.limiar_min is not None or s.limiar_max is not None), (None, None))


def desfez(db: Session, area: Area, voltaram: list[tuple[SegmentacaoPessoal, bytes | None]]) -> None:
    """Estes cortes voltaram a esta mascara (nula = sairam). Se ja nao e a que a conta deixou, a
    gravacao do dente que os mudou ja nao vale."""
    depois = {(_chave(s.nome), s.plano, s.corte): mascara for s, mascara in voltaram}
    for d in _dentes(db, area):
        for c in d.cortes:
            qual = (_chave(d.nome), c["plano"], c["corte"])
            if qual in depois and (depois[qual] is None or _digital(depois[qual]) != c["sha"]):
                d.cortes = []
                d.limiar_min, d.limiar_max = faixa_de([s for s, _ in voltaram if _chave(s.nome) == _chave(d.nome)])
                break


def listar_dentes(db: Session, area: Area, pinturas: list[SegmentacaoPessoal]) -> list[dict]:
    """Os das estruturas que ainda existem. `itens` nulo: a pintura mudou depois da conta."""
    # ha nomes repetidos em exames antigos: vale a primeira, como na tela
    por_corte: dict[tuple, SegmentacaoPessoal] = {}
    for s in pinturas:
        por_corte.setdefault((_chave(s.nome), s.plano, s.corte), s)
    existem = {nome for nome, _, _ in por_corte}
    saida = []
    for d in _dentes(db, area):
        if _chave(d.nome) not in existem:
            continue
        itens: list[dict] | None = []
        for c in d.cortes:
            s = por_corte.get((_chave(d.nome), c["plano"], c["corte"]))
            if s is None or _digital(s.mascara) != c["sha"]:
                itens = None
                break
            itens.append({"id": s.id, "versao": s.atualizado_em.isoformat(), "anterior": c["anterior"]})
        saida.append({"nome": d.nome, "pontos": d.pontos, "raizes": d.raizes, "itens": itens})
    return saida


# ------------------------------------------- acompanha a estrutura inteira
def renomear_dente(db: Session, area: Area, nome: str, novo: str) -> None:
    d = dente_da_estrutura(db, area, nome)
    # quem chama ja viu que nao ha outra estrutura com o nome novo: os pontos dela sao de uma que saiu
    for sobra in _dentes(db, area):
        if sobra is not d and _chave(sobra.nome) == _chave(novo):
            db.delete(sobra)
    if d is not None:
        d.nome = novo


def guardar_dente_com_a_apagada(db: Session, area: Area, nome: str, lote: str | None) -> None:
    d = dente_da_estrutura(db, area, nome)
    if d is None:
        return
    if lote is None:
        db.delete(d)
    else:
        d.apagada_lote = lote


def devolver_dente_com_a_recuperada(db: Session, area: Area, nome: str, lote: str, refeita: bool) -> None:
    """`refeita`: a estrutura ganhou outra pintura enquanto isso, e valem os pontos dela. Sem
    pintura, os que sobraram sao de um dente desfeito."""
    guardado = db.query(DenteDaEstrutura).filter(_da_area(area), DenteDaEstrutura.apagada_lote == lote).first()
    if guardado is None:
        return
    atual = dente_da_estrutura(db, area, nome)
    if atual is not None and refeita:
        db.delete(guardado)
        return
    if atual is not None:
        db.delete(atual)
    guardado.apagada_lote = None
