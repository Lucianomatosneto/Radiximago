"""
Consultas/leitura de curadoria: fila de imagens pendentes, fila de
segundas opinioes pendentes, link do OHIF, series/preview de uma imagem
ainda sem ficha, ficha completa e historico de segundas opinioes de uma
ficha.
"""


from typing import Literal

from fastapi import Depends, HTTPException, Query, Response
from sqlalchemy import and_, func, not_, or_
from sqlalchemy.orm import Session

from app.core.acesso_imagens import PERFIS_VEEM_RETIRADAS
from app.core.cabecalhos import disposicao_de_arquivo
from app.core.config import settings
from app.core.database import devolver_conexao, get_db
from app.core.dia_no_brasil import agora_no_brasil
from app.modules.auth import exigir_perfis, PERFIS_CURADORIA, PERFIS_FICHA_LEITURA
from app.modules.users import User, perfil_texto
from app.modules.orthanc_references import (
    DestinoImagem, OrthancReference, contar_cortes, cortes_da_serie, filtro_exame_unico, no_acervo, texto_do_exame,
    visivel_para,
)
from app.modules import orthanc_client
from app.modules.geometria_imagem import RECORTADA, SEM_BORDA
from app.modules.search_router import TAMANHOS_REDUZIDOS, reduzir_para_miniatura
from app.modules.curations import (
    so_fichas_ativas,
    Curation, CurationHistory, CurationReview, CurationReviewNote, SituacaoAnotacao, StatusCuradoria, StatusRevisao,
    TipoRadiografia,
)

from app.modules.vocabulario import CurationTermo
from app.modules.achados import Achado, ErroTecnico
from .common import STATUS_EDITAVEIS, _buscar_ficha, limite_reserva, reserva_ativa_em
from .rascunho import motivo_para_nao_desistir
from .router import router


# imagens que podem ser curadas: sem moldura (ver listar_pendentes)
ENQUADRAMENTOS_PRONTOS_PARA_CURADORIA = (RECORTADA, SEM_BORDA)


def pronta_para_curadoria():
    """Imagem com a moldura branca resolvida (recortada ou sem borda) - OU
    corte de exame em volume (tomografia). 29/11/2026 (relatorio, ponto 27b):
    a moldura branca e coisa de placa/filme escaneado ou fotografado;
    tomografia nunca passa pelo recorte. Um exame em volume importado sem o
    resultado do recorte (ou marcado "incerto") ficava fora da fila para
    sempre - e as tomografias nao apareciam para a curadora."""
    # coalesce: sem isso, enquadramento NULO dava NULL no SQL e o "nao pronta"
    # (~pronta) tambem saia NULL - as imagens que esperam o recorte sumiam da
    # contagem "aguardando recorte"
    return or_(
        func.coalesce(OrthancReference.enquadramento, "").in_(ENQUADRAMENTOS_PRONTOS_PARA_CURADORIA),
        OrthancReference.em_volume.is_(True),
    )


def _nomes_usuarios(db: Session, ids: set[int]) -> dict[int, str]:
    """Nome de cada usuario (quem pediu / quem revisou a segunda opiniao)."""
    if not ids:
        return {}
    return dict(db.query(User.id, User.nome).filter(User.id.in_(ids)).all())



def _perfil(usuario: User) -> str:
    return perfil_texto(usuario)


PERFIS_SEGUNDA_OPINIAO = ("curador", "administrador")
REVISAO_EM_ANDAMENTO = (StatusRevisao.SOLICITADA.value, StatusRevisao.RESPONDIDA.value)


def _pode_ver_imagem(db: Session, imagem: OrthancReference, usuario: User) -> bool:
    """
    Quem pode abrir a imagem (link do visualizador, series, previa).
    Regra geral: visivel_para (destino fila/analise/pessoal). Excecao
    (relatorio de auditoria, ponto 24 - 29/11/2026): imagem com SEGUNDA
    OPINIAO EM ANDAMENTO abre para os perfis da Segunda opiniao - antes, a
    imagem enviada "para analise" de um curador aparecia na fila do revisor,
    mas nao abria (404).
    """
    perfil = _perfil(usuario)
    if visivel_para(imagem, usuario.id, perfil):
        return True
    if perfil not in PERFIS_SEGUNDA_OPINIAO:
        return False
    return db.query(
        db.query(CurationReview.id)
        .join(Curation, Curation.id == CurationReview.curation_id)
        .filter(Curation.orthanc_reference_id == imagem.id, CurationReview.status.in_(REVISAO_EM_ANDAMENTO))
        .exists()
    ).scalar()


# ---------------------------------------------------------------------
# GET /curation/pending
# ---------------------------------------------------------------------
# Filtro da fila por modalidade (23/11/2026): os tipos de radiografia, o
# "intraoral" do reconhecimento automatico e as imagens sem tipo conhecido
NAO_INFORMADO = "nao_informado"
FILTROS_TIPO = [t.value for t in TipoRadiografia] + ["intraoral", NAO_INFORMADO]


@router.get("/pending")
def listar_pendentes(
    skip: int = Query(0, ge=0, description="Quantos registros pular (paginacao)"),
    limit: int = Query(50, ge=1, le=200, description="Maximo de registros a retornar"),
    tipo: str | None = Query(None, max_length=20, description="Modalidade preliminar (ver FILTROS_TIPO)"),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """
    Lista as imagens ainda sem ficha de curadoria.

    So entram imagens SEM MOLDURA (pedido de 20/10/2026, inicio da curadoria
    profissional): a moldura ja foi recortada ("recortada") ou nunca existiu
    ("sem_borda"). As "incertas", as nao verificadas e as recebidas antes do
    recorte automatico (enquadramento vazio) ficam fora da fila ate passarem
    pelo recorte (roteiro recortar_molduras.py) - ver geometria_imagem.py.
    """

    # 15/12/2026 (pedido do Luciano): ABRIR nao reserva mais - so o Salvar
    # reserva, e a reserva vale UMA SEMANA. "Reserva ativa" = a ficha foi salva
    # (salvo_em) ha menos de 7 dias. Sem reserva ativa, o exame fica na fila
    # geral; depois de uma semana sem finalizar, volta para a fila.
    # reserva ativa = um curador DONO (curador_id) salvou ha menos de 7 dias.
    # Exige curador_id: uma sugestao de professor enviada mas ainda nao assumida
    # (curador_id NULL) nunca conta como reservada, mesmo com salvo_em preenchido.
    reserva_ativa_sql = and_(
        Curation.curador_id.isnot(None),
        Curation.salvo_em.isnot(None),
        Curation.salvo_em >= limite_reserva(),
    )
    # rascunho PRIVADO do professor (criado e ainda nao enviado) nunca entra na
    # fila do curador
    rascunho_professor = and_(
        Curation.sugerida_por_id.isnot(None),
        Curation.sugestao_enviada_em.is_(None),
    )
    editavel = Curation.status.in_(STATUS_EDITAVEIS)
    # disponivel na fila geral: editavel, SEM reserva ativa e nao e rascunho
    # privado de professor (inclui exame nunca curado, aberto e nao salvo, ou com
    # a reserva de 7 dias ja expirada - de qualquer curador)
    disponivel = and_(editavel, not_(reserva_ativa_sql), not_(rascunho_professor))
    # minhas reservas ativas (para continuar): eu salvei e a semana ainda vale
    minha_reserva = and_(Curation.curador_id == usuario.id, reserva_ativa_sql, editavel)
    # o administrador ve tambem as reservas ativas de QUALQUER curador
    if _perfil(usuario) == "administrador":
        minha_reserva = and_(reserva_ativa_sql, editavel)
    # Tomografia (18/11/2026): um exame em volume entra na fila como UM item -
    # o corte com a ficha ou o primeiro que chegou (os demais ficam fora da
    # fila; a ficha dele vale para o exame inteiro e o visualizador abre
    # o estudo completo). Radiografias nao sao afetadas (em_volume = falso).
    nao_e_corte_seguinte = filtro_exame_unico(no_acervo)
    if tipo is not None and tipo not in FILTROS_TIPO:
        raise HTTPException(status_code=422, detail="Modalidade desconhecida.")
    # modalidade preliminar (23/11/2026): a sugestao de professor ja tem o
    # tipo na ficha; as demais usam o tipo conhecido na entrada da imagem
    tipo_da_fila = func.coalesce(Curation.tipo_radiografia, OrthancReference.tipo_preliminar, NAO_INFORMADO)
    consulta_toda = (
        db.query(OrthancReference, Curation.id, Curation.sugerida_por_id, tipo_da_fila, Curation.curador_id, Curation.salvo_em)
        .outerjoin(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(or_(Curation.id.is_(None), disponivel, minha_reserva))
        .filter(OrthancReference.ativo.is_(True))
        # etapa B (08/11/2026): imagens "so para mim" e em analise nao entram
        .filter(OrthancReference.destino == DestinoImagem.FILA.value)
        .filter(pronta_para_curadoria())
        .filter(nao_e_corte_seguinte)
        .order_by(OrthancReference.id)
    )
    # contagem de CADA modalidade na fila inteira (para o curador escolher)
    por_tipo = {
        valor: total
        for valor, total in consulta_toda.order_by(None)
        .with_entities(tipo_da_fila, func.count(OrthancReference.id))
        .group_by(tipo_da_fila)
        .all()
    }
    consulta_base = consulta_toda.filter(tipo_da_fila == tipo) if tipo else consulta_toda

    total_pendentes = consulta_base.count()
    # 01/11/2026 (QA item 9): imagens sem ficha que AINDA nao entram na fila
    # (moldura incerta / nao recortada) - a tela explica a diferenca entre a
    # fila e o "Aguardando curadoria" de Imagens recebidas
    aguardando_recorte = (
        db.query(OrthancReference.id)
        .outerjoin(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.id.is_(None), OrthancReference.ativo.is_(True),
                OrthancReference.destino == DestinoImagem.FILA.value)
        .filter(~pronta_para_curadoria())
        .filter(nao_e_corte_seguinte)
        .count()
    )
    # 29/11/2026 (relatorio, ponto 27b): exames que OUTRO curador ja abriu
    # (abrir cria a ficha) saem da fila dos demais - "cada um cuida das
    # suas". Sem aviso, parecia que as tomografias tinham sumido. A fila agora
    # INFORMA quantos estao com outro curador e com quem (nada e reatribuido).
    em_andamento_outros = []
    if _perfil(usuario) != "administrador":
        linhas = (
            db.query(tipo_da_fila, Curation.curador_id, func.count(OrthancReference.id))
            .select_from(OrthancReference)
            .join(Curation, Curation.orthanc_reference_id == OrthancReference.id)
            .filter(
                Curation.curador_id.isnot(None),
                Curation.curador_id != usuario.id,
                Curation.status.in_(STATUS_EDITAVEIS),
                reserva_ativa_sql,
                OrthancReference.ativo.is_(True),
                OrthancReference.destino == DestinoImagem.FILA.value,
                nao_e_corte_seguinte,
            )
            .group_by(tipo_da_fila, Curation.curador_id)
            .all()
        )
        nomes_outros = _nomes_usuarios(db, {cid for _, cid, _ in linhas if cid is not None})
        em_andamento_outros = [
            {"tipo": tipo_linha, "curador": nomes_outros.get(cid) if cid is not None else None, "total": total}
            for tipo_linha, cid, total in linhas
        ]
    registros = consulta_base.offset(skip).limit(limit).all()
    cortes = contar_cortes(db, [ref for ref, *_ in registros])

    ids_nomes = {sid for _, _, sid, *_ in registros if sid} | {
        cid for *_, cid, _ in registros if cid is not None and cid != usuario.id}
    nomes = {u.id: u.nome for u in db.query(User).filter(User.id.in_(ids_nomes))} if ids_nomes else {}
    itens = [
        {
            "curation_id": curation_id,
            "sugerida_por": nomes.get(sugerida_por_id) if sugerida_por_id is not None else None,
            "orthanc_reference_id": ref.id,
            "orthanc_id": ref.orthanc_id,
            "study_instance_uid": ref.study_instance_uid,
            "series_instance_uid": ref.series_instance_uid,
            "sop_instance_uid": ref.sop_instance_uid,
            "resource_type": ref.resource_type,
            "dicomweb_url": ref.dicomweb_url,
            # exame em volume: quantos cortes a ficha vai cobrir (1 = radiografia)
            "em_volume": ref.em_volume,
            "cortes": cortes[ref.id],
            # modalidade preliminar (23/11/2026); None = nao informado
            "tipo_preliminar": None if tipo_item == NAO_INFORMADO else tipo_item,
            # 15/12/2026: ficha que ESTE curador SALVOU e cuja reserva (uma
            # semana) ainda vale - aparece como "continuar"
            "em_andamento": curation_id is not None and curador_id == usuario.id and reserva_ativa_em(salvo_item),
            # reserva ativa de OUTRO curador (so o administrador ve)
            "em_andamento_de": nomes.get(curador_id) if curation_id is not None and curador_id not in (None, usuario.id) and reserva_ativa_em(salvo_item) else None,
        }
        for ref, curation_id, sugerida_por_id, tipo_item, curador_id, salvo_item in registros
    ]

    return {
        "total_pendentes": total_pendentes,
        "por_tipo": por_tipo,
        "em_andamento_outros": em_andamento_outros,
        "aguardando_recorte": aguardando_recorte,
        "skip": skip,
        "limit": limit,
        "quantidade_retornada": len(itens),
        "itens": itens,
    }


# ---------------------------------------------------------------------
# GET /curation/reviews/pending  -> fila de segundas opinioes aguardando resposta
# ---------------------------------------------------------------------
@router.get("/reviews/pending")
def listar_reviews_pendentes(
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """
    Lista as solicitacoes de segunda opiniao com status 'solicitada'
    (ainda sem resposta do revisor), com o contexto da ficha e da imagem
    vinculadas para dar visao de qual imagem e qual e o caso.

    Imagem retirada do acervo (RDX-318): a portaria nao a mostra ao curador,
    entao ele nao recebe o pedido de outra pessoa. Quem pediu continua vendo, e
    tambem administrador e suporte, que abrem a imagem; o item vai com
    "ativo": false. Reativada a imagem, o pedido volta para todos.
    """
    resultados = (
        db.query(CurationReview, Curation, OrthancReference)
        .join(Curation, Curation.id == CurationReview.curation_id)
        .join(OrthancReference, OrthancReference.id == Curation.orthanc_reference_id)
        .filter(
            CurationReview.status == StatusRevisao.SOLICITADA.value,
            or_(
                OrthancReference.ativo.is_(True),
                CurationReview.solicitante_id == usuario.id,
                _perfil(usuario) in PERFIS_VEEM_RETIRADAS,
            ),
        )
        .order_by(CurationReview.id)
        .all()
    )

    nomes = _nomes_usuarios(db, {r.solicitante_id for r, _, _ in resultados})
    itens = [
        {
            "id": review.id,
            "motivo": review.motivo,
            "primeiro_parecer": review.primeiro_parecer,
            "criado_em": review.criado_em.isoformat() if review.criado_em else None,
            # quem pediu (nome) e se ESTE usuario pode responder (nao pode a propria)
            "solicitante": {"id": review.solicitante_id, "nome": nomes.get(review.solicitante_id)},
            "pode_responder": review.solicitante_id != usuario.id,
            "curation": {
                "id": curation.id,
                "achado_principal": curation.achado_principal,
                "tipo_radiografia": curation.tipo_radiografia,
            },
            "orthanc_reference": {
                "id": imagem.id,
                "orthanc_id": imagem.orthanc_id,
                "ativo": imagem.ativo,  # False: retirada do acervo, a imagem nao abre
            },
        }
        for review, curation, imagem in resultados
    ]

    return {
        "quantidade": len(itens),
        "itens": itens,
    }


# ---------------------------------------------------------------------
# GET /curation/reviews/answered  -> fila de segundas opinioes ja
# respondidas, aguardando a decisao final de quem solicitou
# ---------------------------------------------------------------------
@router.get("/reviews/answered")
def listar_reviews_respondidas(
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """
    Lista as solicitacoes de segunda opiniao com status 'respondida' (o
    revisor ja deu o parecer, falta aplicar a decisao final via
    POST /{curation_id}/apply-review-decision) - somente as que o usuario
    autenticado solicitou, pra cada curador so ver o que ele mesmo pediu.
    Mesmo formato de contexto (ficha + imagem) de GET /reviews/pending; o
    parecer do revisor (concordancia/parecer_revisor/decisao_final) fica
    fora daqui de proposito - ja existe em GET /{curation_id}/reviews.
    """
    resultados = (
        db.query(CurationReview, Curation, OrthancReference)
        .join(Curation, Curation.id == CurationReview.curation_id)
        .join(OrthancReference, OrthancReference.id == Curation.orthanc_reference_id)
        .filter(
            CurationReview.status == StatusRevisao.RESPONDIDA.value,
            CurationReview.solicitante_id == usuario.id,
        )
        .order_by(CurationReview.id)
        .all()
    )

    nomes = _nomes_usuarios(db, {r.revisor_id for r, _, _ in resultados if r.revisor_id})
    pendentes: dict[int, int] = dict(
        db.query(CurationReviewNote.review_id, func.count(CurationReviewNote.id))
        .filter(
            CurationReviewNote.review_id.in_([r.id for r, _, _ in resultados] or [0]),
            CurationReviewNote.situacao == SituacaoAnotacao.PENDENTE.value,
        )
        .group_by(CurationReviewNote.review_id)
        .all()
    )
    itens = [
        {
            "id": review.id,
            "motivo": review.motivo,
            "primeiro_parecer": review.primeiro_parecer,
            "criado_em": review.criado_em.isoformat() if review.criado_em else None,
            "respondido_em": review.respondido_em.isoformat() if review.respondido_em else None,
            "revisor": {"id": review.revisor_id, "nome": nomes.get(review.revisor_id)} if review.revisor_id else None,
            "classificacao": review.classificacao,
            "concordancia": review.concordancia,
            "anotacoes_pendentes": pendentes.get(review.id, 0),
            "curation": {
                "id": curation.id,
                "achado_principal": curation.achado_principal,
                "tipo_radiografia": curation.tipo_radiografia,
            },
            "orthanc_reference": {
                "id": imagem.id,
                "orthanc_id": imagem.orthanc_id,
                "ativo": imagem.ativo,  # False: retirada do acervo, a imagem nao abre
            },
        }
        for review, curation, imagem in resultados
    ]

    return {
        "quantidade": len(itens),
        "itens": itens,
    }


# ---------------------------------------------------------------------
# GET /curation/{orthanc_reference_id}/viewer-url  -> link do OHIF
# ---------------------------------------------------------------------
@router.get("/{orthanc_reference_id}/viewer-url")
def obter_link_visualizador(
    orthanc_reference_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    """
    Devolve o link para abrir a imagem no visualizador OHIF.

    Se a imagem tiver StudyInstanceUID, retorna o link pronto do OHIF.
    Caso contrario (ex.: imagem sintetica sem metadados), informa que
    a abertura por link direto nao e possivel para esta imagem.
    """

    imagem = (
        db.query(OrthancReference)
        .filter(OrthancReference.id == orthanc_reference_id)
        .first()
    )
    if not imagem or not _pode_ver_imagem(db, imagem, usuario):
        raise HTTPException(
            status_code=404,
            detail=f"Imagem {orthanc_reference_id} nao encontrada em orthanc_references.",
        )

    # retirada do acervo: so administrador e suporte abrem, como na portaria
    # (visualizador_router.py). Antes o link saia e a imagem era recusada (RDX-318).
    # A portaria decide pelo ESTUDO, e aqui vale a IMAGEM: com outra do mesmo estudo
    # ativa, o link abriria essa outra no lugar da retirada
    if not imagem.ativo and _perfil(usuario) not in PERFIS_VEEM_RETIRADAS:
        return {
            "abrivel": False,
            "codigo": "imagem_retirada",
            "motivo": "Esta imagem foi retirada do acervo.",
            "orthanc_reference_id": imagem.id,
            "orthanc_id": imagem.orthanc_id,
            "dicomweb_url": None,
            "viewer_url": None,
        }

    if not imagem.study_instance_uid:
        return {
            "abrivel": False,
            "motivo": "A imagem nao possui StudyInstanceUID; nao pode ser aberta por link direto no OHIF.",
            "orthanc_reference_id": imagem.id,
            "orthanc_id": imagem.orthanc_id,
            "dicomweb_url": imagem.dicomweb_url,
            "viewer_url": None,
        }

    # O nome da data source ('dicomweb') precisa ir no PATH da rota do OHIF v3,
    # nao so configurado no app-config.js - sem isso /viewer sozinho cai numa
    # rota generica diferente (a de "abrir por URL direta"), que reclama
    # "No URL was specified. Use ?url=$yourURL" mesmo com StudyInstanceUIDs
    # presente na query string.
    viewer_url = (
        f"{settings.OHIF_BASE_URL}/viewer/dicomweb"
        f"?StudyInstanceUIDs={imagem.study_instance_uid}"
    )

    return {
        "abrivel": True,
        "orthanc_reference_id": imagem.id,
        "orthanc_id": imagem.orthanc_id,
        "study_instance_uid": imagem.study_instance_uid,
        # 05/12/2026: tomografia na Curadoria abre na Estacao (precisa da serie)
        # o banco guarda o ID interno do Orthanc; a Estacao precisa do UID DICOM
        "series_instance_uid": (orthanc_client.series_instance_uid_dicom(imagem.series_instance_uid)
                                if imagem.series_instance_uid else None),
        "viewer_url": viewer_url,
        # posicao da imagem (girar na Curadoria) e resultado do recorte da moldura
        "giro_graus": imagem.giro_graus or 0,
        "enquadramento": imagem.enquadramento,
    }


# ---------------------------------------------------------------------
# GET /curation/{orthanc_reference_id}/series  -> series do estudo (fila de curadoria)
# ---------------------------------------------------------------------
@router.get("/{orthanc_reference_id}/series")
def obter_series_do_estudo_pendente(
    orthanc_reference_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    """
    Lista as series ("pastas" de imagens) do estudo dessa imagem - mesma
    logica de /search/{curation_id}/series, mas sem exigir ficha aprovada
    (usada na coluna de series da tela de Curadoria, onde a imagem ainda
    esta sendo analisada).
    """
    imagem = (
        db.query(OrthancReference)
        .filter(OrthancReference.id == orthanc_reference_id)
        .first()
    )
    if not imagem or not _pode_ver_imagem(db, imagem, usuario):
        raise HTTPException(
            status_code=404,
            detail=f"Imagem {orthanc_reference_id} nao encontrada em orthanc_references.",
        )

    detalhes_instancia = orthanc_client.obter_detalhes_instancia(imagem.orthanc_id)
    detalhes_serie = orthanc_client.obter_detalhes_serie(detalhes_instancia["ParentSeries"])
    orthanc_study_id = detalhes_serie["ParentStudy"]
    series = orthanc_client.listar_series_do_estudo(orthanc_study_id)
    return {"series": series}


# ---------------------------------------------------------------------
# GET /curation/{orthanc_reference_id}/preview  -> miniatura PNG (fila de curadoria)
# ---------------------------------------------------------------------
@router.get("/{orthanc_reference_id}/preview")
def obter_preview_pendente(
    orthanc_reference_id: int,
    tamanho: Literal["original", "miniatura", "ampliada"] = Query(
        "original", description="Versao reduzida e leve, para as grades de escolha (como em /search)"),
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    """
    Renderizacao PNG (mesmo janelamento automatico do Orthanc usado em
    /search/{curation_id}/preview) para uma imagem ainda sem ficha
    aprovada - usada como miniatura na fila lateral da tela de Curadoria e,
    reduzida, na Triagem da modalidade (RDX-303).
    """
    imagem = (
        db.query(OrthancReference)
        .filter(OrthancReference.id == orthanc_reference_id)
        .first()
    )
    if not imagem or not _pode_ver_imagem(db, imagem, usuario):
        raise HTTPException(
            status_code=404,
            detail=f"Imagem {orthanc_reference_id} nao encontrada em orthanc_references.",
        )

    orthanc_id = imagem.orthanc_id
    devolver_conexao(db)  # BUG-15: dezenas de miniaturas juntas ocupavam o banco, e a lista esperava
    conteudo, tipo = orthanc_client.obter_preview_instancia(orthanc_id), "image/png"
    if tamanho != "original":
        conteudo, tipo = reduzir_para_miniatura(conteudo, TAMANHOS_REDUZIDOS[tamanho])
    extensao = "jpg" if tipo == "image/jpeg" else "png"
    return Response(
        content=conteudo,
        media_type=tipo,
        headers={"Content-Disposition": disposicao_de_arquivo(f"radix-imago-imagem-{orthanc_reference_id}.{extensao}")},
    )


# ---------------------------------------------------------------------
# GET /curation/minhas-estatisticas -> resumo pessoal do curador (mes atual)
#
# Precisa vir ANTES de GET /{curation_id} abaixo: como "minhas-estatisticas"
# tambem tem 1 segmento de path, se essa rota literal fosse registrada
# DEPOIS da rota dinamica {curation_id}, o FastAPI tentaria converter
# "minhas-estatisticas" pra int (curation_id) e devolveria 422 antes mesmo
# de considerar esta rota - Starlette resolve por ordem de registro, nao
# por especificidade.
# ---------------------------------------------------------------------
@router.get("/minhas-estatisticas")
def obter_minhas_estatisticas(
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA)),
    db: Session = Depends(get_db),
):
    """
    Resumo pessoal do curador autenticado, referente ao mes corrente:
    quantas fichas ele aprovou e sua posicao no ranking de curadorias
    CONCLUIDAS (aprovadas) no mes - mesmo criterio do "por_curador" de
    GET /admin/stats. Devolve so a
    POSICAO e o TOTAL de curadores no mes - nunca nome, id ou contagem de
    outro curador - pra dar uma nocao de classificacao sem expor
    desempenho individual de colegas.
    """
    # o mes vira a meia-noite de Brasilia, e nao as 21h do ultimo dia (RDX-090)
    inicio_mes = agora_no_brasil().replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    # CurationHistory (nao Curation.status) porque guarda o momento exato
    # de CADA aprovacao (status_novo == aprovada), inclusive as vindas de
    # segunda opiniao (acao "aprovacao_pos_segunda_opiniao") - Curation so
    # tem o status ATUAL, sem historico de quando cada transicao ocorreu.
    # 30/11/2026 (relatorio, ponto 25 - 2a parte): o MESMO criterio do
    # "Curadorias por curador" do painel (docs/CRITERIOS_DOS_INDICADORES.md):
    # conta CURADORIA CONCLUIDA (aprovacao) de imagem ativa do acervo, por
    # pessoa real. Antes o ranking contava toda ficha CRIADA no mes - e abrir
    # uma imagem ja cria a ficha - e a mesma ficha aprovada duas vezes
    # (reaberta) contava 2.
    from app.modules.admin_router import DOMINIO_DEMO
    from app.modules.orthanc_references import DestinoImagem, OrthancReference

    def _aprovacoes_no_mes():
        return (
            so_fichas_ativas(
                db.query(CurationHistory.usuario_id, func.count(func.distinct(CurationHistory.curation_id)))
                .join(Curation, Curation.id == CurationHistory.curation_id)
            )
            .join(User, User.id == CurationHistory.usuario_id)
            .filter(
                OrthancReference.destino == DestinoImagem.FILA.value,
                CurationHistory.status_novo == StatusCuradoria.APROVADA.value,
                CurationHistory.criado_em >= inicio_mes,
                ~func.lower(User.email).endswith(DOMINIO_DEMO),
            )
            .group_by(CurationHistory.usuario_id)
        )

    contagem_por_curador: dict[int, int] = dict(_aprovacoes_no_mes().all())
    aprovadas_no_mes = contagem_por_curador.get(usuario.id, 0)
    curadorias_no_mes = aprovadas_no_mes
    total_curadores = len(contagem_por_curador)
    # So entra no ranking quem tem pelo menos 1 curadoria no mes - sem
    # isso, um curador com 0 curadorias (fora do dict acima) contaria
    # como "pior que todo mundo" e sairia com posicao = total_curadores + 1
    # (ex.: "4a de 3"), o que nao faz sentido pra exibir.
    posicao_ranking = (
        1 + sum(1 for total in contagem_por_curador.values() if total > curadorias_no_mes)
        if usuario.id in contagem_por_curador
        else None
    )

    # "Meus dados" (pedido do video, 22/11/2026): TODAS as fichas do
    # curador logado (nao so do mes), por situacao - so do acervo
    minhas_por_status: dict[str, int] = dict(
        so_fichas_ativas(db.query(Curation.status, func.count(Curation.id)))
        .filter(Curation.curador_id == usuario.id, OrthancReference.destino == DestinoImagem.FILA.value)
        .group_by(Curation.status)
        .all()
    )

    return {
        "aprovadas_no_mes": aprovadas_no_mes,
        "curadorias_no_mes": curadorias_no_mes,
        "posicao_ranking": posicao_ranking,
        "total_curadores": total_curadores,
        "minhas_fichas_total": sum(minhas_por_status.values()),
        "minhas_por_status": minhas_por_status,
    }


# ---------------------------------------------------------------------
# GET /curation/{curation_id}  -> ficha de curadoria completa
# ---------------------------------------------------------------------
@router.get("/{curation_id}")
def obter_ficha(
    curation_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    """Busca uma ficha de curadoria especifica, com todos os campos."""
    ficha = _buscar_ficha(db, curation_id, usuario, escrita=False)
    cortes_exame = cortes_da_serie(db, ficha.orthanc_reference) if ficha.orthanc_reference else []
    texto_exame = texto_do_exame(cortes_exame) if cortes_exame else (None, None)

    return {
        "id": ficha.id,
        "orthanc_reference_id": ficha.orthanc_reference_id,
        "modalidade": ficha.modalidade,
        "tipo_radiografia": ficha.tipo_radiografia,
        "dentes": ficha.dentes,
        "idade_min": ficha.idade_min,
        "idade_max": ficha.idade_max,
        "genero": ficha.genero,
        "achado_principal": ficha.achado_principal,
        "marcacoes": ficha.marcacoes,
        "medidas": ficha.medidas or [],
        "achados_detalhe": ficha.achados_detalhe,
        "alteracoes_observadas": ficha.alteracoes_observadas,
        "regioes_imagem": ficha.regioes_imagem,
        "denticao": ficha.denticao,
        "situacao_dentes": ficha.situacao_dentes,
        "estruturas_extradentais": ficha.estruturas_extradentais,
        "qualidade_tecnica": ficha.qualidade_tecnica,
        "dificuldade": ficha.dificuldade,
        "descricao_didatica": ficha.descricao_didatica,
        "observacoes_internas": ficha.observacoes_internas,
        "informacoes_adicionais": ficha.informacoes_adicionais,
        "status": ficha.status,
        "anonimizacao_validada": ficha.anonimizacao_validada,
        "origem": ficha.orthanc_reference.origem if ficha.orthanc_reference else None,
        # verificacao de texto gravado nos pixels (texto_na_imagem.py) - a tela
        # mostra um aviso ao lado de "Anonimizacao validada" quando o curador
        # precisa conferir a imagem com atencao
        # exame em volume (tomografia, 18/11/2026): o aviso considera TODOS os
        # cortes (pior caso), porque a ficha e a aprovacao valem para o exame
        "texto_na_imagem": texto_exame[0],
        "texto_regioes": texto_exame[1],
        "em_volume": bool(ficha.orthanc_reference and ficha.orthanc_reference.em_volume),
        "cortes": len(cortes_exame),
        "termos": [
            t for (t,) in db.query(CurationTermo.termo_id).filter(CurationTermo.curation_id == ficha.id).all()
        ],
        "curador_id": ficha.curador_id,
        "criado_em": ficha.criado_em.isoformat() if ficha.criado_em else None,
        "atualizado_em": ficha.atualizado_em.isoformat() if ficha.atualizado_em else None,
        # item 5: a tela sabe se a ficha ja foi salva (rascunho) ou e so uma
        # reserva aberta (solta ao sair sem salvar)
        "salvo_em": ficha.salvo_em.isoformat() if ficha.salvo_em else None,
        # RDX-261: a tela nao oferece "Desistir do rascunho" quando ele seria recusado (o servidor confere de novo)
        "pode_desistir": motivo_para_nao_desistir(db, ficha, usuario) is None,
        # P7 (13/12/2026): modo de curadoria ('completa' ou 'metadados')
        "modo_curadoria": ficha.modo_curadoria,
        # secao unica "Achados" (ver ficha._sincronizar_achados)
        "achados": [
            {
                "tipo": a.tipo,
                "regiao_anatomica": a.regiao_anatomica,
                "regiao_origem": a.regiao_origem,
                "dentes": a.dentes or [],
                "dente_nao_identificado": a.dente_nao_identificado,
                "descricao": a.descricao,
                "termo_id": a.termo_id,
                "marcacoes": a.marcacoes or [],
            }
            for a in db.query(Achado).filter(Achado.curation_id == ficha.id).order_by(Achado.id).all()
        ],
        "sem_alteracoes": ficha.achado_principal == "normal",
        "erros_tecnicos": [
            t for (t,) in db.query(ErroTecnico.tipo).filter(ErroTecnico.curation_id == ficha.id).order_by(ErroTecnico.id).all()
        ],
    }


# ---------------------------------------------------------------------
# GET /curation/{curation_id}/reviews  -> historico de segundas opinioes
# ---------------------------------------------------------------------
@router.get("/{curation_id}/reviews")
def listar_reviews_da_ficha(
    curation_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_FICHA_LEITURA)),
    db: Session = Depends(get_db),
):
    """Lista o historico de segundas opinioes (CurationReview) de uma ficha."""
    _buscar_ficha(db, curation_id, usuario, escrita=False)

    reviews = (
        db.query(CurationReview)
        .filter(CurationReview.curation_id == curation_id)
        .order_by(CurationReview.id)
        .all()
    )

    itens = [
        {
            "id": r.id,
            "solicitante_id": r.solicitante_id,
            "motivo": r.motivo,
            "primeiro_parecer": r.primeiro_parecer,
            "revisor_id": r.revisor_id,
            "parecer_revisor": r.parecer_revisor,
            "concordancia": r.concordancia,
            "classificacao": r.classificacao,
            "decisao_final": r.decisao_final,
            "observacoes": r.observacoes,
            "status": r.status,
            "criado_em": r.criado_em.isoformat() if r.criado_em else None,
            "respondido_em": r.respondido_em.isoformat() if r.respondido_em else None,
        }
        for r in reviews
    ]

    return {
        "curation_id": curation_id,
        "quantidade": len(itens),
        "itens": itens,
    }
