"""
SUGESTAO DO PROFESSOR (etapa C, 08/11/2026 - decisao do Luciano).

O professor usa a MESMA tela de Curadoria, mas so com as imagens que ele
enviou. Ele preenche a ficha (tipo, regiao, achados, desenhos sobre a imagem,
descricao) e escolhe:
- "Enviar ao curador": a ficha entra na fila do curador ja preenchida; o
  curador corrige o que precisar e e o UNICO que publica no banco geral;
- "Guardar em Minhas imagens": a imagem fica so com ele (destino "pessoal"),
  com as marcacoes, e ele pode continuar editando depois.

- GET  /curation/professor/fila                 imagens dele para marcar
- POST /curation/{curation_id}/enviar-sugestao  manda ao curador
- POST /curation/{curation_id}/guardar-para-mim guarda so para ele
"""

from fastapi import Depends, HTTPException
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.core.database import get_db
from app.modules.auth import exigir_perfis
from app.modules.curations import Curation, StatusCuradoria
from app.modules.dados_paciente import anonimizar_das_imagens
from app.modules.orthanc_references import DestinoImagem, OrthancReference, contar_cortes, filtro_exame_unico, propagar_ao_exame
from app.modules.users import User, UserRole

from .common import _buscar_ficha, _registrar_auditoria, _registrar_historico
from .router import router


@router.get("/professor/fila")
def fila_do_professor(usuario: User = Depends(exigir_perfis(UserRole.professor)), db: Session = Depends(get_db)):
    """Imagens que o professor enviou e ainda pode marcar: sem ficha, ou com o
    rascunho dele ainda nao enviado ao curador. A tomografia e um item so (RDX-189):
    com ficha em um corte, os outros nao entram, nem depois de a ficha ser enviada.
    Todo rascunho entra, mesmo se houver dois no mesmo exame: trabalho nunca some da lista."""
    def dele(ref):
        return and_(ref.enviado_por_id == usuario.id, ref.ativo.is_(True), ref.destino != DestinoImagem.ANALISE.value)

    linhas = (
        db.query(OrthancReference, Curation.id)
        .outerjoin(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(
            dele(OrthancReference),
            or_(
                and_(Curation.id.is_(None), filtro_exame_unico(dele, rascunho_conta=True)),
                and_(Curation.sugerida_por_id == usuario.id, Curation.sugestao_enviada_em.is_(None),
                     Curation.status == StatusCuradoria.EM_ANALISE.value),
            ),
        )
        .order_by(OrthancReference.id)
        .limit(500)
        .all()
    )
    cortes = contar_cortes(db, [ref for ref, _ in linhas])
    itens = [
        {
            "orthanc_reference_id": ref.id,
            "em_volume": ref.em_volume,  # com `cortes`, a tela mostra o selo da tomografia
            "cortes": cortes[ref.id],
            "curation_id": curation_id,
            "destino": ref.destino,
            "study_instance_uid": ref.study_instance_uid,
            "series_instance_uid": ref.series_instance_uid,
            "sop_instance_uid": ref.sop_instance_uid,
            "orthanc_id": ref.orthanc_id,
            "resource_type": ref.resource_type,
            "dicomweb_url": ref.dicomweb_url,
        }
        for ref, curation_id in linhas
    ]
    return {"total_pendentes": len(itens), "aguardando_recorte": 0, "skip": 0, "limit": len(itens),
            "quantidade_retornada": len(itens), "itens": itens}


def _rascunho(db: Session, curation_id: int, usuario: User) -> tuple[Curation, OrthancReference]:
    ficha = _buscar_ficha(db, curation_id, usuario, escrita=True)
    if ficha.sugerida_por_id != usuario.id:
        raise HTTPException(status_code=404, detail="Ficha nao encontrada.")
    ref = db.get(OrthancReference, ficha.orthanc_reference_id)
    if ref is None:
        raise HTTPException(status_code=404, detail="Ficha nao encontrada.")
    return ficha, ref


def _mudar_destino(db: Session, ref: OrthancReference, usuario: User, de: DestinoImagem,
                   para: DestinoImagem) -> list[OrthancReference]:
    """RDX-184: o exame do professor muda de lugar inteiro. Ficam onde estao os
    cortes de outra pessoa, os que estao em analise e os que ja tem outra ficha."""
    com_ficha = {i for (i,) in db.query(Curation.orthanc_reference_id)
                 .join(OrthancReference, OrthancReference.id == Curation.orthanc_reference_id)
                 .filter(OrthancReference.series_instance_uid == ref.series_instance_uid)}
    return propagar_ao_exame(
        db, ref, lambda c: c.enviado_por_id == usuario.id and c.destino == de.value and c.id not in com_ficha,
        destino=para.value)


@router.post("/{curation_id}/enviar-sugestao")
def enviar_sugestao(curation_id: int, usuario: User = Depends(exigir_perfis(UserRole.professor)),
                    db: Session = Depends(get_db)):
    ficha, ref = _rascunho(db, curation_id, usuario)
    ficha.sugestao_enviada_em = func.now()
    mudaram = _mudar_destino(db, ref, usuario, de=DestinoImagem.PESSOAL, para=DestinoImagem.FILA)
    # indo para a curadoria, os dados do paciente do envio sao apagados na hora (RDX-190)
    anonimizar_das_imagens(db, mudaram, "fila_curadoria", usuario.id)
    _registrar_historico(db, ficha.id, usuario.id, "envio_ao_curador", ficha.status, ficha.status,
                         "Professor enviou a ficha preenchida ao curador.")
    _registrar_auditoria(db, usuario.id, "sugestao_professor_enviada", ficha.id, "sucesso",
                         f"Imagem {ref.id}: sugestao enviada a fila do curador.")
    db.commit()
    return {"mensagem": "Sugestao enviada ao curador. So ele publica a imagem no banco de imagens."}


@router.post("/{curation_id}/guardar-para-mim")
def guardar_para_mim(curation_id: int, usuario: User = Depends(exigir_perfis(UserRole.professor)),
                     db: Session = Depends(get_db)):
    ficha, ref = _rascunho(db, curation_id, usuario)
    _mudar_destino(db, ref, usuario, de=DestinoImagem.FILA, para=DestinoImagem.PESSOAL)
    _registrar_auditoria(db, usuario.id, "sugestao_professor_guardada", ficha.id, "sucesso",
                         f"Imagem {ref.id}: guardada em Minhas imagens com as marcacoes.")
    db.commit()
    return {"mensagem": "Guardada em Minhas imagens. Voce pode continuar marcando e enviar ao curador depois."}
