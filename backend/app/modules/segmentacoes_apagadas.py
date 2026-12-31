"""
APAGAR E RECUPERAR UMA ESTRUTURA INTEIRA (RDX-156, 25/12/2026).

Na tomografia, cada corte pintado e um registro. Apagar uma estrutura de 87 cortes
pedia 87 cliques. Aqui saem todos de uma vez e ficam guardados por VALIDADE, para
dar para voltar atras. Vale para as duas areas (pessoal e da ficha).

Volta o desenho, a cor, o dente e a faixa de densidade de cada corte. As versoes
anteriores de cada corte (segmentacoes_versoes) nao voltam. A linha escudo da estrutura
(segmentacoes_escudo) e os pontos do dente rapido (segmentacoes_dentes) saem e voltam junto.

Trocar o nome da estrutura inteira (RDX-086) tambem fica aqui: usa as mesmas travas.
"""

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import DateTime, Float, ForeignKey, Integer, LargeBinary, String, and_, func, or_
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.core.database import Base
from app.modules.curations import Curation
from app.modules.segmentacoes import SegmentacaoCuradoria, pixels_pintados, somar_mascaras
from app.modules.segmentacoes_dentes import (
    DenteDaEstrutura,
    devolver_dente_com_a_recuperada,
    guardar_dente_com_a_apagada,
    renomear_dente,
)
from app.modules.segmentacoes_escudo import (
    EscudoDaEstrutura,
    area_da_ficha,
    devolver_com_a_recuperada,
    escudo_da_estrutura,
    esperar_a_vez,
    guardar_com_a_apagada,
    renomear_escudo,
)
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal, minhas_neste_exame
from app.modules.segmentacoes_versoes import guardar_versao

VALIDADE = timedelta(days=30)
# Por exame, em cada area (e por pessoa, na pessoal). A tela promete 30 dias; este teto e so para um uso fora do comum nao
# encher o banco. Eram 10, e a mais antiga sumia sem aviso antes do prazo (RDX-235)
MAX_GUARDADAS = 200


class SegmentacaoApagada(Base):
    __tablename__ = "segmentacoes_apagadas"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # os cortes apagados juntos
    lote: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    apagada_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    # area pessoal: de quem e (apagar a conta apaga). Area da ficha: nulo
    dono_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    # area da ficha: quem pintou
    criado_por_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    curation_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("curations.id", ondelete="SET NULL"), nullable=True, index=True)
    # o exame, como em SegmentacaoPessoal: a pintura pessoal sobrevive a ficha
    orthanc_reference_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("orthanc_references.id", ondelete="SET NULL"), nullable=True, index=True)
    series_instance_uid: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    nome: Mapped[str] = mapped_column(String(60), nullable=False)
    dente: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cor: Mapped[str] = mapped_column(String(7), nullable=False)
    mascara: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    largura: Mapped[int] = mapped_column(Integer, nullable=False)
    altura: Mapped[int] = mapped_column(Integer, nullable=False)
    plano: Mapped[str] = mapped_column(String(10), nullable=False)
    corte: Mapped[int] = mapped_column(Integer, nullable=False)
    limiar_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    limiar_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    criado_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


Pintura = SegmentacaoPessoal | SegmentacaoCuradoria
_COPIADAS = ("nome", "dente", "cor", "mascara", "largura", "altura", "plano", "corte", "limiar_min", "limiar_max", "criado_em")


def _chave(nome: str) -> str:
    """O mesmo nome, como a tela junta: sem espacos nas pontas, maiusculas iguais."""
    return nome.strip().lower()


def _pinturas(db: Session, ficha: Curation, dono_id: int | None) -> list[Pintura]:
    """As da tomografia, presas ate o commit: um traco que chegue agora espera."""
    modelo = SegmentacaoCuradoria if dono_id is None else SegmentacaoPessoal
    filtro = SegmentacaoCuradoria.curation_id == ficha.id if dono_id is None else minhas_neste_exame(ficha, dono_id)
    return db.query(modelo).filter(filtro, modelo.plano.isnot(None)).order_by(modelo.id).with_for_update().populate_existing().all()


def _guardadas(ficha: Curation, dono_id: int | None):
    """As deste exame, na area da ficha (dono_id nulo) ou na desta pessoa, ainda no prazo."""
    A = SegmentacaoApagada
    no_prazo = A.apagada_em > datetime.now(timezone.utc) - VALIDADE
    if dono_id is None:
        return and_(no_prazo, A.dono_id.is_(None), A.curation_id == ficha.id)
    imagem = ficha.orthanc_reference
    mesmo_exame = [A.curation_id == ficha.id, A.orthanc_reference_id == imagem.id]
    if imagem.em_volume and imagem.series_instance_uid:
        mesmo_exame.append(A.series_instance_uid == imagem.series_instance_uid)
    return and_(no_prazo, A.dono_id == dono_id, or_(*mesmo_exame))


def listar_apagadas(db: Session, ficha: Curation, dono_id: int | None) -> list[dict]:
    """Da apagada por ultimo para a primeira."""
    A = SegmentacaoApagada
    linhas = (
        db.query(A.lote, func.min(A.nome), func.min(A.cor), func.count(A.id), A.apagada_em)
        .filter(_guardadas(ficha, dono_id))
        .group_by(A.lote, A.apagada_em)
        .order_by(A.apagada_em.desc(), A.lote)
        .all()
    )
    return [
        {"lote": lote, "nome": nome, "cor": cor, "cortes": cortes, "apagada_em": em.isoformat(), "guardada_ate": (em + VALIDADE).isoformat()}
        for lote, nome, cor, cortes, em in linhas
    ]


def limpar_vencidas(db: Session, agora: datetime) -> int:
    """As que passaram do prazo, de qualquer exame: ao apagar outra, e uma vez por dia (retencao.py)."""
    return _esquecer(db, SegmentacaoApagada.apagada_em <= agora - VALIDADE)


def _esquecer(db: Session, quais) -> int:
    lotes = db.query(SegmentacaoApagada.lote).filter(quais)
    for junto in (EscudoDaEstrutura, DenteDaEstrutura):
        db.query(junto).filter(junto.apagada_lote.in_(lotes.scalar_subquery())).delete(synchronize_session=False)
    return db.query(SegmentacaoApagada).filter(quais).delete(synchronize_session=False)


def apagar_estrutura(db: Session, ficha: Curation, dono_id: int | None, nome: str, so_a_pintura: bool = False) -> int | None:
    """Tira a estrutura de todos os cortes. `so_a_pintura`: outra entra no lugar agora, e a linha
    escudo fica com ela; os pontos do dente rapido sao da pintura que sai. Devolve em quantos ela estava pintada, ou None
    se nao ha estrutura com esse nome. Quem chama faz o commit."""
    area = area_da_ficha(ficha, dono_id)
    esperar_a_vez(db, area)
    linhas = [s for s in _pinturas(db, ficha, dono_id) if _chave(s.nome) == _chave(nome)]
    if not linhas:
        return None
    agora = datetime.now(timezone.utc)
    lote = uuid.uuid4().hex
    pintadas = [s for s in linhas if pixels_pintados(s.mascara)]  # a vazia nao faz falta
    for s in pintadas:
        db.add(SegmentacaoApagada(
            lote=lote, apagada_em=agora, dono_id=dono_id, criado_por_id=getattr(s, "criado_por_id", None), curation_id=ficha.id,
            orthanc_reference_id=ficha.orthanc_reference_id, series_instance_uid=ficha.orthanc_reference.series_instance_uid,
            **{c: getattr(s, c) for c in _COPIADAS},
        ))
    for s in linhas:
        db.delete(s)
    if not so_a_pintura:
        guardar_com_a_apagada(db, area, nome, lote if pintadas else None)
    if dono_id is not None:
        guardar_dente_com_a_apagada(db, area, nome, lote if pintadas else None)
    db.flush()
    limpar_vencidas(db, agora)
    demais = [g["lote"] for g in listar_apagadas(db, ficha, dono_id)[MAX_GUARDADAS:]]
    if demais:
        _esquecer(db, SegmentacaoApagada.lote.in_(demais))
    return len(pintadas)


class NomeEmUso(Exception):
    """Ja ha outra estrutura com o nome novo neste exame."""


def renomear_estrutura(db: Session, ficha: Curation, dono_id: int | None, nome: str, novo: str) -> tuple[str, int] | None:
    """Troca o nome em TODOS os cortes: (nome antigo, cortes), ou None se ela nao existe. E o
    nome que junta os cortes: mudar um so partiria a estrutura em duas. Pelo mesmo motivo, o
    nome de outra estrutura e recusado: as duas virariam uma, sem volta. Quem chama faz o commit."""
    area = area_da_ficha(ficha, dono_id)
    esperar_a_vez(db, area)
    todas = _pinturas(db, ficha, dono_id)
    linhas = [s for s in todas if _chave(s.nome) == _chave(nome)]
    if not linhas:
        return None
    # tambem o nome de uma linha escudo desenhada antes do 1o traco: ela passaria a valer para esta
    if _chave(novo) != _chave(nome) and (any(_chave(s.nome) == _chave(novo) for s in todas) or escudo_da_estrutura(db, area, novo)):
        raise NomeEmUso
    antigo = linhas[0].nome
    for s in linhas:
        s.nome = novo
    renomear_escudo(db, area, nome, novo)
    if dono_id is not None:
        renomear_dente(db, area, nome, novo)
    db.flush()
    return antigo, len(linhas)


class NaoCabe(Exception):
    """Recuperar passaria do limite de cortes pintados do exame."""


def recuperar_estrutura(db: Session, ficha: Curation, dono_id: int | None, lote: str, limite: int) -> tuple[str, int] | None:
    """Devolve a pintura a cada corte: (nome, cortes), ou None se nao esta mais guardada. Se a
    estrutura foi refeita enquanto isso, SOMA: nada do que esta pintado sai."""
    area = area_da_ficha(ficha, dono_id)
    esperar_a_vez(db, area)
    atuais = _pinturas(db, ficha, dono_id)  # primeiro a pintura, depois a guardada, como ao apagar
    guardadas = (
        db.query(SegmentacaoApagada)
        .filter(_guardadas(ficha, dono_id), SegmentacaoApagada.lote == lote)
        .order_by(SegmentacaoApagada.id)
        .with_for_update()
        .all()
    )
    if not guardadas:
        return None
    # ha nomes repetidos em exames antigos: vale a primeira, como na tela
    existentes: dict[tuple[str, str, int], Pintura] = {}
    for s in atuais:
        existentes.setdefault((_chave(s.nome), s.plano, s.corte), s)
    if len(atuais) + sum((_chave(g.nome), g.plano, g.corte) not in existentes for g in guardadas) > limite:
        raise NaoCabe
    for g in guardadas:
        s = existentes.get((_chave(g.nome), g.plano, g.corte))
        if s is not None:
            soma = somar_mascaras(s.mascara, g.mascara)
            guardar_versao(db, s, soma)
            s.mascara = soma
        else:
            dados = {c: getattr(g, c) for c in _COPIADAS}
            if dono_id is None:
                db.add(SegmentacaoCuradoria(curation_id=ficha.id, criado_por_id=g.criado_por_id, **dados))
            else:
                db.add(SegmentacaoPessoal(
                    usuario_id=dono_id, curation_id=ficha.id, orthanc_reference_id=ficha.orthanc_reference_id,
                    series_instance_uid=ficha.orthanc_reference.series_instance_uid, **dados,
                ))
        db.delete(g)
    devolver_com_a_recuperada(db, area, guardadas[0].nome, lote)
    if dono_id is not None:
        devolver_dente_com_a_recuperada(db, area, guardadas[0].nome, lote, any(_chave(s.nome) == _chave(guardadas[0].nome) for s in atuais))
    return guardadas[0].nome, len(guardadas)
