"""
TRIAGEM DA MODALIDADE EM LOTE (pedido do Luciano, 23/11/2026).

O reconhecimento automatico na entrada (tipo_automatico.py) so separa
tomografia e panoramica: periapical, interproximal e oclusal tem o mesmo
DICOM e ficam como "intraoral". Aqui o curador (ou o administrador) ve as
miniaturas da fila, seleciona varias e diz o tipo de uma vez. Quem decide e
um profissional; a decisao fica na auditoria (triagem_modalidade) e vira o
tipo inicial da ficha quando a imagem for curada.

- POST /curation/triagem  {orthanc_reference_ids: [...], tipo}
  So mudam as imagens que ainda estao na fila (ativas, destino fila, sem
  ficha); as demais voltam contadas como "ignoradas".
- CORRIGIR (23/11/2026, pedido do Luciano: "classificou como interproximal
  mas e uma periapical"): vale tambem para tirar uma imagem da modalidade
  errada e por na certa. A sugestao enviada pelo professor, que fica na
  fila com a ficha dele, tambem e corrigida: o tipo da ficha muda e fica no
  historico da ficha.
"""

from typing import List

from fastapi import Depends
from pydantic import BaseModel, Field
from sqlalchemy import and_, not_, or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import PERFIS_CURADORIA_ESCRITA, exigir_perfis
from app.modules.curations import Curation, TipoRadiografia
from app.modules.orthanc_references import DestinoImagem, OrthancReference
from app.modules.users import User

from .common import STATUS_EDITAVEIS, _perfil_de, _registrar_auditoria, _registrar_historico, limite_reserva
from .router import router

MAX_POR_VEZ = 100
ORIGEM_TRIAGEM = "triagem"


class TriagemEntrada(BaseModel):
    orthanc_reference_ids: List[int] = Field(min_length=1, max_length=MAX_POR_VEZ)
    tipo: TipoRadiografia


@router.post("/triagem")
def triar_modalidade(
    dados: TriagemEntrada,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    ids = sorted(set(dados.orthanc_reference_ids))
    # ELEGIBILIDADE igual a da fila (consultas.listar_pendentes): a triagem pode
    # corrigir TODA imagem que aparece na fila - sem ficha, com sugestao de
    # professor, com ficha aberta/abandonada (editavel, sem reserva ativa) ou com
    # a MINHA reserva ativa. Antes so pegava "sem ficha" ou "sugestao de
    # professor"; uma imagem com ficha editavel comum era ignorada e, como a fila
    # agrupa por Curation.tipo_radiografia (coalesce), continuava na categoria
    # errada mesmo com o aviso ("avisa mas nao move").
    reserva_ativa_sql = and_(
        Curation.curador_id.isnot(None),
        Curation.salvo_em.isnot(None),
        Curation.salvo_em >= limite_reserva(),
    )
    rascunho_professor = and_(
        Curation.sugerida_por_id.isnot(None),
        Curation.sugestao_enviada_em.is_(None),
    )
    editavel = Curation.status.in_(STATUS_EDITAVEIS)
    disponivel = and_(editavel, not_(reserva_ativa_sql), not_(rascunho_professor))
    if _perfil_de(usuario) == "administrador":
        minha_reserva = and_(reserva_ativa_sql, editavel)
    else:
        minha_reserva = and_(Curation.curador_id == usuario.id, reserva_ativa_sql, editavel)
    elegivel = or_(Curation.id.is_(None), disponivel, minha_reserva)
    na_fila = (
        db.query(OrthancReference, Curation)
        .outerjoin(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(
            OrthancReference.id.in_(ids),
            OrthancReference.ativo.is_(True),
            OrthancReference.destino == DestinoImagem.FILA.value,
            elegivel,
        )
        .all()
    )
    for ref, ficha in na_fila:
        ref.tipo_preliminar = dados.tipo.value
        ref.tipo_preliminar_origem = ORIGEM_TRIAGEM
        if ficha is not None and ficha.tipo_radiografia != dados.tipo.value:
            anterior = ficha.tipo_radiografia
            ficha.tipo_radiografia = dados.tipo.value
            _registrar_historico(
                db, ficha.id, usuario.id, "triagem_modalidade", ficha.status, ficha.status,
                f"Tipo de radiografia corrigido na triagem: {anterior} -> {dados.tipo.value}.",
            )
    alteradas = [ref.id for ref, _ in na_fila]
    _registrar_auditoria(
        db, usuario.id, "triagem_modalidade", None, "sucesso",
        f"tipo={dados.tipo.value}; alteradas={len(alteradas)}; ids={','.join(map(str, alteradas))}",
        entidade="orthanc_reference",
    )
    db.commit()
    return {"alteradas": len(alteradas), "ignoradas": len(ids) - len(alteradas)}
