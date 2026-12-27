"""RDX-074: pintura gravada no mesmo instante em que a radiografia e girada ou recortada.

O giro troca o arquivo da imagem (orthanc_id) e leva junto as pinturas que ja existem. A que
estava a caminho foi feita sobre a imagem de antes: gravada depois, ficaria torta. Ela e
recusada (409), e a tela rele a imagem e pergunta. So radiografia: corte de tomografia nao gira.
"""

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.modules.curations import Curation
from app.modules.orthanc_references import OrthancReference
from app.modules.segmentacoes import SegmentacaoCuradoria
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal


def _recusar_se_mudou(antes: str | None, agora: str | None) -> None:
    if antes != agora:
        raise HTTPException(status_code=409, detail="A imagem foi girada ou recortada enquanto a pintura era enviada. Abra a imagem de novo e confira a pintura.")


def esperar_o_giro(db: Session, orthanc_reference_id: int) -> str | None:
    """Espera o giro em andamento e, ate o commit, nenhum outro comeca. Devolve o arquivo da imagem.
    KEY SHARE: so o giro (FOR UPDATE) espera por isto. Quem muda outro dado da imagem (origem,
    triagem) escreve na auditoria antes dela, e com uma trava mais forte os dois se travariam."""
    return db.query(OrthancReference.orthanc_id).filter(OrthancReference.id == orthanc_reference_id).with_for_update(read=True, key_share=True).scalar()


def segurar_imagem(db: Session, orthanc_reference_id: int) -> None:
    """Para criar pintura: a feita sobre a imagem de antes do giro e recusada."""
    antes = db.query(OrthancReference.orthanc_id).filter(OrthancReference.id == orthanc_reference_id).scalar()
    _recusar_se_mudou(antes, esperar_o_giro(db, orthanc_reference_id))


def imagem_da_pintura(db: Session, modelo: type[SegmentacaoCuradoria] | type[SegmentacaoPessoal], segmentacao_id: int) -> str | None:
    """O arquivo da imagem em que a pintura esta. Ler ANTES de prender a pintura e entregar a
    `conferir_imagem` depois: o giro prende as pinturas, entao quem as prende ja ve o resultado dele."""
    busca = db.query(OrthancReference.orthanc_id)
    if modelo is SegmentacaoCuradoria:
        busca = busca.join(Curation, Curation.orthanc_reference_id == OrthancReference.id).join(SegmentacaoCuradoria, SegmentacaoCuradoria.curation_id == Curation.id)
    else:
        busca = busca.join(SegmentacaoPessoal, SegmentacaoPessoal.orthanc_reference_id == OrthancReference.id)
    return busca.filter(modelo.id == segmentacao_id, modelo.plano.is_(None)).scalar()


def conferir_imagem(db: Session, modelo: type[SegmentacaoCuradoria] | type[SegmentacaoPessoal], segmentacao_id: int, antes: str | None) -> None:
    _recusar_se_mudou(antes, imagem_da_pintura(db, modelo, segmentacao_id))
