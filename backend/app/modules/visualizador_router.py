"""
GET /visualizador/autorizar - "portaria" das imagens DICOM.

Quem chama esta rota NAO e a tela do Radix: e o proxy Nginx que fica na
frente do Orthanc (orthanc/cors-proxy.conf.template, diretiva auth_request).
Para cada pedido de imagem do visualizador OHIF, o Nginx pergunta aqui
antes de repassar ao Orthanc, mandando:
- o cookie de login do Radix (o mesmo das outras telas);
- X-Original-URI: o endereco pedido (ex.: /dicom-web/studies/1.2.3/...);
- X-Original-Method: GET, POST, DELETE...

Respostas: 204 = pode; 401 = sem login (ou login expirado); 403 = logado,
mas sem permissao para aquela imagem. As regras estao em
app/core/acesso_imagens.py. Acessos NEGADOS a quem esta logado ficam na
auditoria (acao "acesso_imagem_negado" - OWASP ASVS 16.3.2); os permitidos
nao sao registrados um a um (cada imagem gera varios pedidos).

Fora do limite geral de frequencia (app/core/rate_limit.py): o
visualizador pede um corte por vez, e uma tomografia tem centenas - o
limite cortaria a leitura no meio. A rota so responde "pode/nao pode",
nao devolve imagem nem dado.
"""

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Response
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.core.acesso_imagens import PedidoImagem, classificar_pedido, decidir
from app.core.database import get_db
from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA, obter_usuario_atual
from app.modules.compartilhamentos import CompartilhamentoImagem
from app.modules.grupos import EnvioDestinatario
from app.modules.curations import Curation, CurationReview, StatusCuradoria, StatusRevisao
from app.modules.orthanc_references import DestinoImagem, OrthancReference
from app.modules.pasta import PastaItem
from app.modules.users import User, perfil_texto

router = APIRouter(prefix="/visualizador", tags=["Visualizador (portaria das imagens)"])


def _perfil(usuario: User) -> str:
    return perfil_texto(usuario)


def _uids_permitidos(db: Session, usuario: User, uids: frozenset[str]) -> set[str]:
    """Dentre os estudos pedidos, quais este usuario pode ver."""
    ativos = db.query(OrthancReference.study_instance_uid).filter(
        OrthancReference.study_instance_uid.in_(list(uids)),
        OrthancReference.ativo.is_(True),
    )
    # etapa B (08/11/2026): as proprias imagens enviadas e as que mandaram
    # para esta pessoa analisar (ainda fora do banco geral)
    proprias = {
        u for (u,) in ativos.filter(or_(
            OrthancReference.enviado_por_id == usuario.id,
            and_(OrthancReference.destino == DestinoImagem.ANALISE.value,
                 OrthancReference.analise_destinatario_id == usuario.id),
            # etapa C: imagens que um colega enviou para esta pessoa
            OrthancReference.id.in_(
                db.query(EnvioDestinatario.orthanc_reference_id)
                .filter(EnvioDestinatario.destinatario_id == usuario.id)
            ),
        )).all() if u
    }
    # 01/12/2026: a PASTA da pessoa (reformatacoes e rotacoes do 3D que ela
    # gerou, num estudo privado) - so o dono abre
    proprias |= {
        u for (u,) in db.query(PastaItem.estudo_uid)
        .filter(PastaItem.usuario_id == usuario.id, PastaItem.estudo_uid.in_(list(uids))).all() if u
    }
    if usuario.perfil in PERFIS_CURADORIA:
        # curador: estudos da fila de curadoria (ja anonimizados); imagens
        # "so para mim" e em analise de outra pessoa ficam de fora
        # relatorio de auditoria, ponto 24 (29/11/2026): estudo com SEGUNDA
        # OPINIAO EM ANDAMENTO abre para a curadoria - inclusive a imagem que
        # tinha sido enviada "para analise" de outro curador
        em_segunda_opiniao = {
            u
            for (u,) in ativos.join(Curation, Curation.orthanc_reference_id == OrthancReference.id)
            .join(CurationReview, CurationReview.curation_id == Curation.id)
            .filter(CurationReview.status.in_((StatusRevisao.SOLICITADA.value, StatusRevisao.RESPONDIDA.value)))
            .all() if u
        }
        fila = {u for (u,) in ativos.filter(OrthancReference.destino == DestinoImagem.FILA.value).all() if u}
        return fila | em_segunda_opiniao | proprias
    aprovados = {
        u
        for (u,) in ativos.join(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .filter(Curation.status == StatusCuradoria.APROVADA.value)
        .all() if u
    }
    compartilhados = {
        u
        for (u,) in ativos.join(Curation, Curation.orthanc_reference_id == OrthancReference.id)
        .join(CompartilhamentoImagem, CompartilhamentoImagem.curation_id == Curation.id)
        .filter(CompartilhamentoImagem.destinatario_id == usuario.id)
        .all() if u
    }
    return aprovados | compartilhados | proprias


@router.get("/autorizar", status_code=204, include_in_schema=False)
def autorizar_imagem(
    x_original_uri: str = Header(default="/"),
    x_original_method: str = Header(default="GET"),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    pedido = classificar_pedido(x_original_uri)
    pode = decidir(_perfil(usuario), x_original_method, pedido, lambda uids: _uids_permitidos(db, usuario, uids))
    if not pode:
        db.add(AuditLog(
            usuario_id=usuario.id,
            acao="acesso_imagem_negado",
            entidade="imagem",
            resultado="negado",
            # reteste do M3 (01/11/2026): so o CAMINHO, sem a busca (?...) -
            # a busca do visualizador pode levar o identificador do paciente
            # (tag DICOM 00100020), mesmo pseudonimizado (LGPD: minimo necessario)
            detalhes=f"Visualizador pediu {x_original_method[:10]} {x_original_uri.split('?', 1)[0][:200]}",
        ))
        db.commit()
        raise HTTPException(status_code=403, detail="Sem permissão para esta imagem.")
    return Response(status_code=204)


@router.get("/serie/{orthanc_reference_id}")
def serie_da_imagem(
    orthanc_reference_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    O SeriesInstanceUID DICOM da serie a que a imagem pertence (RDX-327). O visor
    pergunta so quando o estudo tem mais de uma serie (imagem de localizacao, serie
    gerada pela Estacao): antes abria a primeira, que podia ser outra. Mesma
    permissao da portaria. null = o cadastro nao sabe a serie.
    """
    imagem = db.get(OrthancReference, orthanc_reference_id)
    if imagem is None or not imagem.study_instance_uid or not decidir(
        _perfil(usuario), "GET", PedidoImagem("estudo", frozenset({imagem.study_instance_uid})),
        lambda uids: _uids_permitidos(db, usuario, uids),
    ):
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    guardada = imagem.series_instance_uid
    if not guardada or "." in guardada:  # o cadastro guarda o ID interno do Orthanc; com ponto, ja e o UID DICOM
        return {"series_instance_uid": guardada or None}
    try:
        uid = orthanc_client.obter_detalhes_serie(guardada).get("MainDicomTags", {}).get("SeriesInstanceUID")
    except (httpx.HTTPError, ValueError) as causa:
        raise HTTPException(status_code=502, detail="O servidor de imagens não respondeu.") from causa
    return {"series_instance_uid": uid}
