"""
Roteador de "Minhas imagens" (imagens salvas).

Endpoints:
- POST   /saved-images/{curation_id}  -> salva uma imagem aprovada pro usuario logado
- DELETE /saved-images/{curation_id}  -> remove dos salvos
- GET    /saved-images/               -> lista as imagens salvas do usuario logado

Autoatendimento: sempre em cima do proprio usuario logado (obter_usuario_atual),
nao existe acao de admin aqui.
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.config import settings
from app.modules.achados import erros_por_ficha
from app.modules.auth import obter_usuario_atual
from app.modules.users import User
from app.modules.orthanc_references import OrthancReference, contar_cortes
from app.modules.curations import Curation, StatusCuradoria
from app.modules.saved_images import SavedImage
from app.modules.segmentacoes import contar_por_ficha

router = APIRouter(prefix="/saved-images", tags=["Minhas imagens"])


@router.post("/{curation_id}")
def salvar_imagem(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    ficha = (
        db.query(Curation)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.id == curation_id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .filter(OrthancReference.ativo.is_(True))
        .first()
    )
    if not ficha:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")

    ja_salva = (
        db.query(SavedImage)
        .filter(SavedImage.user_id == usuario.id, SavedImage.curation_id == curation_id)
        .first()
    )
    if ja_salva:
        return {"mensagem": "Imagem já estava salva."}

    salva = SavedImage(user_id=usuario.id, curation_id=curation_id)
    db.add(salva)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return {"mensagem": "Imagem já estava salva."}

    return {"mensagem": "Imagem salva com sucesso."}


@router.delete("/{curation_id}")
def remover_imagem_salva(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    salva = (
        db.query(SavedImage)
        .filter(SavedImage.user_id == usuario.id, SavedImage.curation_id == curation_id)
        .first()
    )
    if not salva:
        raise HTTPException(status_code=404, detail="Essa imagem não está salva.")

    db.delete(salva)
    db.commit()
    return {"mensagem": "Imagem removida dos salvos."}


@router.delete("/propria/{orthanc_reference_id}")
def remover_imagem_propria_salva(
    orthanc_reference_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Tira dos salvos uma imagem PROPRIA (20/12/2026, v6 Secao 5). So mexe na
    propria entrada; nao apaga a imagem nem o envio."""
    removidos = (
        db.query(SavedImage)
        .filter(
            SavedImage.user_id == usuario.id,
            SavedImage.orthanc_reference_id == orthanc_reference_id,
        )
        .delete()
    )
    if not removidos:
        raise HTTPException(status_code=404, detail="Essa imagem não está salva.")
    db.commit()
    return {"mensagem": "Imagem removida dos salvos."}


@router.get("/")
def listar_imagens_salvas(
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    todas = (
        db.query(SavedImage, Curation, OrthancReference)
        .join(Curation, SavedImage.curation_id == Curation.id)
        .join(OrthancReference, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(SavedImage.user_id == usuario.id)
        .order_by(SavedImage.criado_em.desc())
        .all()
    )
    # 29/11/2026 (relatorio de auditoria, ponto 16): a imagem salva so aparece
    # se puder ser EXIBIDA - mesma regra da miniatura (/search/{id}/preview):
    # ficha aprovada e imagem ativa. Antes, salva cuja ficha depois foi
    # arquivada, desativada ou voltou para analise virava um quadrado vazio
    # na grade. Nada e apagado: se a ficha voltar a ser aprovada, a imagem
    # reaparece; a tela informa quantas estao indisponiveis.
    resultados = [
        r for r in todas if r[1].status == StatusCuradoria.APROVADA.value and r[2].ativo
    ]
    indisponiveis = len(todas) - len(resultados)

    erros = erros_por_ficha(db, [r[1].id for r in resultados])
    # estruturas pintadas pelo curador (icone de pintura no quadrado)
    segmentacoes = contar_por_ficha(db, [r[1].id for r in resultados])
    # contagem real de cortes: o visor decide volume por ela, nao pelo rotulo
    cortes = contar_cortes(db, [r[2] for r in resultados])
    itens = []
    for salva, ficha, ref in resultados:
        if ref.study_instance_uid:
            viewer_url = f"{settings.OHIF_BASE_URL}/viewer?StudyInstanceUIDs={ref.study_instance_uid}"
        else:
            viewer_url = None
        itens.append({
            "curation_id": ficha.id,
            "orthanc_reference_id": ref.id,
            "modalidade": ficha.modalidade,
            "tipo_radiografia": ficha.tipo_radiografia,
            "dentes": ficha.dentes,
            "achado_principal": ficha.achado_principal,
            "achados_detalhe": ficha.achados_detalhe,
            "alteracoes_observadas": ficha.alteracoes_observadas,
            "marcacoes": ficha.marcacoes,
            "total_segmentacoes": segmentacoes.get(ficha.id, 0),
            "qualidade_tecnica": ficha.qualidade_tecnica,
            "dificuldade": ficha.dificuldade,
            "descricao_didatica": ficha.descricao_didatica,
            "erros_tecnicos": erros.get(ficha.id, []),
            "study_instance_uid": ref.study_instance_uid,
            "viewer_url": viewer_url,
            "em_volume": ref.em_volume,
            "cortes": cortes[ref.id],
            "salvo_em": salva.criado_em.isoformat() if salva.criado_em else None,
        })

    # 20/12/2026 (Fluxo de Acesso v6, Secao 5): imagens PROPRIAS que o usuario
    # enviou e ficaram guardadas aqui (ainda sem curadoria). Reusa o mesmo
    # formato das "Enviadas" (_item) para o frontend renderizar igual.
    from app.modules.envios_router import _item as _item_envio
    proprias_rows = (
        db.query(SavedImage, OrthancReference)
        .join(OrthancReference, SavedImage.orthanc_reference_id == OrthancReference.id)
        .filter(
            SavedImage.user_id == usuario.id,
            SavedImage.orthanc_reference_id.isnot(None),
            OrthancReference.ativo.is_(True),
        )
        .order_by(SavedImage.criado_em.desc())
        .all()
    )
    proprias = []
    for salva, ref in proprias_rows:
        item = _item_envio(db, ref)
        item["salvo_em"] = salva.criado_em.isoformat() if salva.criado_em else None
        item["origem"] = "propria"
        proprias.append(item)

    return {
        "quantidade": len(itens),
        "itens": itens,
        "indisponiveis": indisponiveis,
        "proprias": proprias,
    }
