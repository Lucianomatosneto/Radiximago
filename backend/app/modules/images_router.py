"""
Roteador de Imagens.

Endpoints:
- GET  /images/                                   -> lista as imagens ativas (PERFIS_ENVIO_IMAGENS)
- POST /images/import-from-orthanc              -> sincroniza em lote (varre o Orthanc) (PERFIS_IMAGENS)
- POST /images/upload                            -> upload direto de um arquivo DICOM (PERFIS_ENVIO_IMAGENS)
- GET  /images/{orthanc_reference_id}             -> consulta uma imagem (PERFIS_ENVIO_IMAGENS)
- PATCH /images/{orthanc_reference_id}/deactivate -> desativa (soft delete) (PERFIS_IMAGENS)
- PATCH /images/{orthanc_reference_id}/activate   -> reativa (PERFIS_IMAGENS)

PERFIS_IMAGENS = administrador, suporte (import em lote e ativar/desativar -
acoes administrativas sobre imagens de terceiros).
PERFIS_ENVIO_IMAGENS = administrador, suporte, curador, professor (listar,
consultar e enviar imagens novas - ver auth.py para o raciocinio completo).
"""

import io
import logging

import httpx
import pydicom
from pydicom.errors import InvalidDicomError
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.core.database import get_db
from app.core.config import settings
from app.core.rate_limit import LIMITE_IMPORTACAO_ORTHANC, LIMITE_UPLOAD_DICOM, limiter
from app.modules.auth import exigir_perfis, PERFIS_IMAGENS, PERFIS_ENVIO_IMAGENS
from app.modules.users import User, UserRole
from app.modules.substituir_instancia import e_corte_de_volume
from app.modules.orthanc_references import (
    DestinoImagem, OrigemImagem, OrthancReference, contar_cortes, filtro_exame_unico, propagar_ao_exame,
)
from app.modules.curations import Curation
from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog

logger = logging.getLogger(__name__)

from app.modules.geometria_imagem import RECORTADA, SEM_BORDA  # noqa: E402

ENQUADRAMENTOS_PRONTOS_PARA_CURADORIA = (RECORTADA, SEM_BORDA)  # mesma regra de curation/consultas.py

router = APIRouter(prefix="/images", tags=["Imagens"])


def _extrair_uids(detalhes: dict, tags_simplificadas: dict) -> dict:
    """
    Extrai os UIDs DICOM de uma instancia do Orthanc.

    'detalhes' (GET /instances/{id}) so tem o SOPInstanceUID e o ParentSeries
    (ID interno do Orthanc, nao UID DICOM, e nao existe ParentStudy nesse
    nivel). O StudyInstanceUID real vem de 'tags_simplificadas'
    (GET /instances/{id}/simplified-tags), que expoe a tag DICOM diretamente.
    """
    tags = detalhes.get("MainDicomTags", {})
    return {
        "sop_instance_uid": tags.get("SOPInstanceUID"),
        "series_instance_uid": detalhes.get("ParentSeries"),
        "study_instance_uid": tags_simplificadas.get("StudyInstanceUID"),
    }


# Assinaturas (primeiros bytes) de arquivos compactados: zip, rar, 7z.
_ASSINATURAS_COMPACTADOS = {b"PK\x03\x04", b"PK\x05\x06", b"Rar!", b"7z\xbc\xaf"}


def _anonimizar_e_excluir_original(orthanc_id_original: str):
    """
    Manda o Orthanc anonimizar a instancia (perfil padrao DICOM PS3.15) e
    apaga o original identificavel em seguida. Devolve o orthanc_id da
    instancia anonimizada - e essa que deve ser referenciada dai em diante,
    nunca o original. Devolve tambem o resultado da verificacao de texto
    nos pixels (ResultadoTexto - ver app/modules/texto_na_imagem.py) e o do
    recorte da moldura branca (ResultadoRecorte - app/modules/geometria_imagem.py).

    Se a anonimizacao falhar (ou o Orthanc nao devolver um ID valido),
    tenta apagar o original mesmo assim (melhor esforco) antes de propagar
    o erro, pra nao deixar um arquivo identificavel orfao - sem nenhuma
    referencia no banco - parado no Orthanc.
    """
    try:
        resultado, resultado_texto, resultado_recorte = orthanc_client.anonimizar_instancia(orthanc_id_original)
    except Exception:
        _apagar_sem_engolir("original", orthanc_id_original)
        raise

    orthanc_id_anonimizado = resultado.get("ID")
    # Com os UIDs fixos (uids_anonimizados.py), reenviar um arquivo que o
    # Radix ja tem gera EXATAMENTE a mesma imagem anonimizada, e o Orthanc
    # responde "AlreadyStored". Essa imagem ja pertence ao acervo (pode ter
    # ficha, achados, compartilhamentos): NUNCA pode ser apagada aqui.
    ja_guardada = resultado.get("Status") == "AlreadyStored"
    if not orthanc_id_anonimizado:
        _apagar_sem_engolir("original", orthanc_id_original)
        raise RuntimeError(
            f"Orthanc nao retornou um ID valido para a instancia anonimizada "
            f"(original={orthanc_id_original})."
        )

    try:
        orthanc_client.excluir_instancia(orthanc_id_original)
    except Exception:
        # Nao deixa a copia anonimizada orfa (sem registro no banco): remove-a
        # para que uma nova tentativa nao duplique. O original continua no
        # Orthanc e o erro sobe para a rota, que registra a falha.
        logger.critical(
            "Falha ao apagar o original identificavel (orthanc_id=%s) apos anonimizar; "
            "removendo a copia anonimizada %s para permitir nova tentativa.",
            orthanc_id_original, orthanc_id_anonimizado,
        )
        if not ja_guardada:
            _apagar_sem_engolir("copia anonimizada", orthanc_id_anonimizado)
        raise
    return orthanc_id_anonimizado, resultado_texto, resultado_recorte


def _apagar_sem_engolir(descricao: str, orthanc_id: str) -> None:
    """Melhor esforco para apagar uma instancia, mas SEM silenciar a falha:
    registra no log (so o ID interno do Orthanc, sem dado de paciente)."""
    try:
        orthanc_client.excluir_instancia(orthanc_id)
    except Exception:
        logger.error("Nao foi possivel apagar %s no Orthanc (orthanc_id=%s); verificar manualmente.",
                     descricao, orthanc_id, exc_info=True)


def _determinar_origem(orthanc_id_original: str) -> str:
    """
    Descobre se a instancia original chegou ao Orthanc por envio direto do
    equipamento de raio-X (protocolo DICOM/C-STORE, porta 4242 - caminho
    usado por aparelhos cadastrados) ou por upload manual
    (API REST, tela "Imagens recebidas").

    CRITICO: isso precisa ser checado ANTES da anonimizacao. A versao
    anonimizada e uma instancia NOVA, criada pelo proprio Orthanc via chamada
    de API - a Origin dela seria sempre "RestApi"/interna, nunca refletindo
    de onde a imagem ORIGINAL de fato veio. Por isso esta funcao recebe o id
    original, e e chamada antes de _anonimizar_e_excluir_original.

    Se a checagem falhar por qualquer motivo (Orthanc fora do ar, etc.),
    assume "externa" por seguranca - mais conservador do que afirmar uma
    origem "aparelho" sem ter certeza.
    """
    try:
        origin = orthanc_client.obter_metadado_instancia(orthanc_id_original, "Origin")
    except Exception:
        logger.exception("Falha ao consultar a origem da instancia %s no Orthanc.", orthanc_id_original)
        return OrigemImagem.EXTERNA.value
    return OrigemImagem.APARELHO.value if origin == "DicomProtocol" else OrigemImagem.EXTERNA.value


def _registrar_referencia_se_nova(db: Session, orthanc_id: str) -> tuple[OrthancReference, bool]:
    """
    Garante que existe uma orthanc_reference para este orthanc_id.
    Retorna (referencia, criada_agora). Compartilhado pela sincronizacao em
    lote e pelo upload direto - e por isso o unico ponto por onde TODA
    imagem nova passa, seja ela recebida via C-STORE direto do computador
    radiografico (descoberta depois pela sincronizacao) ou via upload manual.

    Antes de registrar, manda anonimizar a instancia original no Orthanc
    (perfil padrao DICOM PS3.15) e apaga o original identificavel - a
    referencia gravada no banco aponta so pra versao anonimizada, o arquivo
    com os dados originais nunca fica persistido.
    """
    existente = (
        db.query(OrthancReference)
        .filter(OrthancReference.orthanc_id == orthanc_id)
        .first()
    )
    if existente:
        return existente, False

    origem = _determinar_origem(orthanc_id)
    orthanc_id_anonimizado, resultado_texto, resultado_recorte = _anonimizar_e_excluir_original(orthanc_id)

    # Arquivo repetido (18/11/2026): com os UIDs fixos, a versao anonimizada
    # de um arquivo ja recebido e a MESMA imagem que o Radix ja registrou.
    # O original identificavel ja foi apagado acima; aqui so devolvemos o
    # registro existente, sem criar outro nem mexer no arquivo dele.
    ja_registrada = (
        db.query(OrthancReference)
        .filter(OrthancReference.orthanc_id == orthanc_id_anonimizado)
        .first()
    )
    if ja_registrada:
        return ja_registrada, False

    # importado aqui: o pacote de curadoria carrega varios roteadores
    from app.modules.curation.tipo_automatico import tipo_preliminar_automatico

    try:
        detalhes = orthanc_client.obter_detalhes_instancia(orthanc_id_anonimizado)
        tags_simplificadas = orthanc_client.obter_tags_simplificadas_instancia(orthanc_id_anonimizado)
        uids = _extrair_uids(detalhes, tags_simplificadas)
        dicomweb_url = f"{settings.DICOMWEB_URL}/instances/{orthanc_id_anonimizado}"

        nova_ref = OrthancReference(
            orthanc_id=orthanc_id_anonimizado,
            study_instance_uid=uids["study_instance_uid"],
            series_instance_uid=uids["series_instance_uid"],
            sop_instance_uid=uids["sop_instance_uid"],
            resource_type="instance",
            dicomweb_url=dicomweb_url,
            anonimizacao_status="concluida",
            origem=origem,
            texto_na_imagem=resultado_texto.situacao,
            texto_regioes=resultado_texto.regioes,
            enquadramento=resultado_recorte.situacao,
            em_volume=e_corte_de_volume(tags_simplificadas),
            # modalidade preliminar para o filtro da fila (23/11/2026)
            tipo_preliminar=tipo_preliminar_automatico(tags_simplificadas),
            tipo_preliminar_origem="automatico",
        )
        db.add(nova_ref)
        db.commit()
    except IntegrityError:
        # envio concorrente do MESMO arquivo: a outra referencia vale
        raise
    except Exception:
        # nada pela metade (10/11/2026): sem registro no banco, a versao
        # anonimizada nao fica "orfa" no Orthanc
        db.rollback()
        try:
            orthanc_client.excluir_instancia(orthanc_id_anonimizado)
        except Exception:
            logger.exception("Instancia anonimizada %s ficou no Orthanc sem registro.", orthanc_id_anonimizado)
        raise
    return nova_ref, True


def _alterar_ativo_imagem(db: Session, orthanc_reference_id: int, ativo: bool, usuario: User) -> OrthancReference:
    """
    Ativa ou desativa uma imagem (soft delete). Compartilhado por
    desativar_imagem/ativar_imagem para nao duplicar a logica. O `acao` da
    auditoria e derivado de `ativo`, nao recebido como parametro separado,
    para nao correr o risco de os dois ficarem dessincronizados.
    """
    imagem = (
        db.query(OrthancReference)
        .filter(OrthancReference.id == orthanc_reference_id)
        .first()
    )
    if not imagem:
        raise HTTPException(
            status_code=404,
            detail=f"Imagem {orthanc_reference_id} nao encontrada.",
        )

    # exame em volume: ativar/desativar vale para todos os cortes
    propagar_ao_exame(db, imagem, ativo=ativo)
    estado = "ativada" if ativo else "desativada"
    acao = "reativacao_imagem" if ativo else "desativacao_imagem"
    db.add(AuditLog(
        usuario_id=usuario.id, acao=acao, entidade="orthanc_reference",
        entidade_id=imagem.id, resultado="sucesso",
        detalhes=f"Imagem {imagem.orthanc_id} foi {estado}.",
    ))
    db.commit()
    return imagem


@router.get("/")
def listar_imagens(
    usuario: User = Depends(exigir_perfis(*PERFIS_ENVIO_IMAGENS)),
    db: Session = Depends(get_db),
):
    """
    Lista as imagens ativas (orthanc_references com ativo=True), trazendo
    o status da ficha de curadoria mais recente vinculada a cada uma
    (None se ainda nao houver ficha).

    Leitura apenas (import em lote e ativar/desativar continuam restritos a
    PERFIS_IMAGENS, so admin/suporte): curador e professor tambem precisam
    ver a fila de imagens recebidas - inclusive pra conferir o que eles
    mesmos acabaram de enviar - mas nao gerenciam a ingestao/remocao de
    imagens de terceiros.
    """
    # 01/11/2026 (QA com perfil professor - decisao do Luciano): o PROFESSOR
    # ve so as imagens que ELE enviou (minimo necessario). 08/11/2026 (etapa
    # B): quem enviou passou a ficar na propria imagem (enviado_por_id); o
    # CURADOR ve a fila de curadoria e as imagens que mandaram para ele
    # analisar - imagens "so para mim" de estudantes nao aparecem para ele.
    def nesta_lista(corte):
        if usuario.perfil == UserRole.professor:
            return and_(corte.ativo.is_(True), corte.enviado_por_id == usuario.id)
        if usuario.perfil == UserRole.curador:
            return and_(corte.ativo.is_(True), or_(
                corte.destino == DestinoImagem.FILA.value,
                corte.enviado_por_id == usuario.id,
                and_(corte.destino == DestinoImagem.ANALISE.value, corte.analise_destinatario_id == usuario.id),
            ))
        return corte.ativo.is_(True)

    # tomografia (18/11/2026): um exame = uma linha
    imagens = (db.query(OrthancReference).filter(nesta_lista(OrthancReference), filtro_exame_unico(nesta_lista))
               .order_by(OrthancReference.id).all())
    cortes = contar_cortes(db, imagens)

    ids = [imagem.id for imagem in imagens]
    status_mais_recente_por_imagem: dict[int, str] = {}
    ficha_mais_recente_por_imagem: dict[int, int] = {}
    if ids:
        curadorias = (
            db.query(Curation)
            .filter(Curation.orthanc_reference_id.in_(ids))
            .order_by(
                Curation.orthanc_reference_id,
                Curation.criado_em.desc(),
                Curation.id.desc(),
            )
            .all()
        )
        for curadoria in curadorias:
            status_mais_recente_por_imagem.setdefault(
                curadoria.orthanc_reference_id, curadoria.status
            )
            ficha_mais_recente_por_imagem.setdefault(curadoria.orthanc_reference_id, curadoria.id)

    return [
        {
            "id": imagem.id,
            "orthanc_id": imagem.orthanc_id,
            "resource_type": imagem.resource_type,
            "anonimizacao_status": imagem.anonimizacao_status,
            "origem": imagem.origem,
            "criado_em": imagem.criado_em.isoformat() if imagem.criado_em else None,
            "status_curadoria": status_mais_recente_por_imagem.get(imagem.id),
            # para arquivar / desarquivar direto da lista (18/11/2026)
            "curation_id": ficha_mais_recente_por_imagem.get(imagem.id),
            # 01/11/2026 (QA item 9): sem ficha e com a moldura resolvida = esta
            # na fila da Curadoria; sem ficha e moldura pendente = aguarda recorte
            "aguarda_recorte": imagem.id not in status_mais_recente_por_imagem
            and imagem.enquadramento not in ENQUADRAMENTOS_PRONTOS_PARA_CURADORIA
            and not imagem.em_volume,  # tomografia nao passa pelo recorte (ponto 27b)
            "destino": imagem.destino,
            "em_volume": imagem.em_volume,
            "cortes": cortes[imagem.id],
        }
        for imagem in imagens
    ]


@router.post("/import-from-orthanc")
@limiter.limit(LIMITE_IMPORTACAO_ORTHANC)
def importar_do_orthanc(
    request: Request,
    usuario: User = Depends(exigir_perfis(*PERFIS_IMAGENS)),
    db: Session = Depends(get_db),
):
    """
    Sincroniza as imagens do Orthanc com o banco (tabela orthanc_references).
    Varre todas as instancias do Orthanc e registra as que ainda nao existem.
    Retorna um resumo com numeros.
    """
    ids_orthanc = orthanc_client.listar_instancias()

    total = len(ids_orthanc)
    novas = 0
    ja_existentes = 0
    erros = 0
    detalhes_resultado = []

    # reconstrucoes da tomografia (23/11/2026): series geradas pelo Radix
    # para visualizar e ensinar - nao viram imagens novas da fila
    from app.modules.reconstrucao.router import instancias_derivadas
    derivadas = instancias_derivadas(db)

    for orthanc_id in ids_orthanc:
        if orthanc_id in derivadas:
            ja_existentes += 1
            continue
        try:
            ref, criada = _registrar_referencia_se_nova(db, orthanc_id)
            if criada:
                novas += 1
                detalhes_resultado.append(
                    {"orthanc_id": orthanc_id, "status": "importada"}
                )
            else:
                ja_existentes += 1
                detalhes_resultado.append(
                    {"orthanc_id": orthanc_id, "status": "ja_existente"}
                )
        except Exception as e:
            db.rollback()
            erros += 1
            detalhes_resultado.append(
                {"orthanc_id": orthanc_id, "status": "erro", "mensagem": str(e)}
            )

    db.add(AuditLog(
        usuario_id=usuario.id,
        acao="importacao_orthanc",
        entidade="orthanc_reference",
        resultado="erro" if erros > 0 else "sucesso",
        detalhes=f"Sincronizacao com Orthanc: total={total}, novas={novas}, ja_existentes={ja_existentes}, erros={erros}.",
    ))
    db.commit()

    return {
        "total_no_orthanc": total,
        "novas_importadas": novas,
        "ja_existentes": ja_existentes,
        "erros": erros,
        "detalhes": detalhes_resultado,
    }


@router.post("/upload")
@limiter.limit(LIMITE_UPLOAD_DICOM)
def upload_imagem(
    request: Request,
    arquivo: UploadFile = File(...),
    usuario: User = Depends(exigir_perfis(*PERFIS_ENVIO_IMAGENS)),
    db: Session = Depends(get_db),
):
    """
    Recebe um arquivo DICOM, envia para o Orthanc, anonimiza (perfil padrao
    DICOM PS3.15, via _registrar_referencia_se_nova) e registra a
    referencia apontando pra versao anonimizada. A checagem manual humana
    no fluxo de curadoria (anonimizacao_validada) continua existindo como
    segunda camada antes da aprovacao, mas nao e mais a unica protecao.

    Liberado tambem para curador e professor (PERFIS_ENVIO_IMAGENS), nao so
    admin/suporte: cada upload fica registrado na auditoria com o usuario
    (usuario.id) e a imagem (ref.id/orthanc_id), permitindo saber sempre
    quem incluiu qual imagem.
    """
    conteudo = ler_arquivo_limitado(arquivo)
    return receber_dicom(db, usuario, conteudo)


def ler_arquivo_limitado(arquivo: UploadFile) -> bytes:
    """Le o arquivo enviado em pedacos de 1MB, recusando acima do limite (413)."""
    limite_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    partes = bytearray()
    while True:
        pedaco = arquivo.file.read(1024 * 1024)
        if not pedaco:
            break
        partes.extend(pedaco)
        if len(partes) > limite_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"Arquivo maior que o limite permitido ({settings.MAX_UPLOAD_SIZE_MB}MB).",
            )
    return bytes(partes)


def receber_dicom(
    db: Session,
    usuario: User,
    conteudo: bytes,
    destino: str = DestinoImagem.FILA.value,
    destinatario_id: int | None = None,
    nota: str | None = None,
    formato_entrada: str = "dicom",
    tipo_informado: str | None = None,
) -> dict:
    """
    Caminho UNICO de entrada de um arquivo DICOM enviado por alguem (tela
    Imagens recebidas ou tela Enviar imagem): confere que e DICOM, manda ao
    Orthanc, anonimiza e registra. `destino` diz se a imagem vai para a fila
    de curadoria, so para o dono ou para a analise de uma pessoa (etapa B,
    08/11/2026). Uma imagem que ja existia nao muda de destino nem de dono.
    """
    # Arquivos compactados sao recusados ANTES de chegar ao Orthanc: o
    # Orthanc abre .zip sozinho e importaria tudo que estiver dentro (sem
    # limite de tamanho descompactado nem de quantidade - "bomba de
    # compactacao"). OWASP ASVS 5.2.3; achado da auditoria de 18/10/2026.
    if conteudo[:4] in _ASSINATURAS_COMPACTADOS or conteudo[:2] == b"\x1f\x8b":
        raise HTTPException(status_code=422, detail="Arquivos compactados (.zip, .rar, .7z, .gz) nao sao aceitos. Envie o arquivo DICOM.")

    preambulo_ausente = False
    try:
        pydicom.dcmread(io.BytesIO(conteudo))
    except InvalidDicomError as causa:
        try:
            ds = pydicom.dcmread(io.BytesIO(conteudo), force=True)
        except Exception as causa_leitura:
            raise HTTPException(status_code=422, detail="Arquivo enviado nao e um DICOM valido.") from causa_leitura
        # sem o cabecalho "DICM", o modo tolerante do pydicom aceita quase
        # qualquer coisa: so segue se houver os identificadores minimos de
        # uma imagem DICOM de verdade
        if not getattr(ds, "SOPClassUID", None) or not getattr(ds, "SOPInstanceUID", None):
            raise HTTPException(status_code=422, detail="Arquivo enviado nao e um DICOM valido.") from causa
        preambulo_ausente = True
    except Exception as causa:
        raise HTTPException(status_code=422, detail="Arquivo enviado nao e um DICOM valido.") from causa

    try:
        resultado_orthanc = orthanc_client.enviar_instancia(conteudo)
    except httpx.HTTPStatusError as e:
        # O Orthanc e a autoridade final sobre o que e um DICOM valido: um
        # 4xx dele significa que o proprio conteudo foi rejeitado (a validacao
        # do pydicom com force=True e permissiva demais para pegar tudo).
        if e.response.status_code < 500:
            raise HTTPException(status_code=422, detail="Arquivo enviado nao e um DICOM valido (rejeitado pelo Orthanc).") from e
        logger.exception("Falha ao enviar arquivo para o Orthanc.")
        raise HTTPException(status_code=502, detail="Falha ao enviar o arquivo para o Orthanc.") from e
    except httpx.HTTPError as causa:
        logger.exception("Falha ao enviar arquivo para o Orthanc.")
        raise HTTPException(status_code=502, detail="Falha ao enviar o arquivo para o Orthanc.") from causa

    orthanc_id = resultado_orthanc.get("ID")
    if not orthanc_id:
        raise HTTPException(status_code=502, detail="Orthanc nao retornou um ID valido para o arquivo enviado.")

    try:
        ref, criada = _registrar_referencia_se_nova(db, orthanc_id)
        if criada:
            ref.enviado_por_id = usuario.id
            ref.destino = destino
            ref.formato_entrada = formato_entrada
            if tipo_informado:
                # quem enviou disse o tipo (23/11/2026): vale mais que o automatico
                ref.tipo_preliminar = tipo_informado
                ref.tipo_preliminar_origem = "envio"
            if destino == DestinoImagem.ANALISE.value:
                ref.analise_destinatario_id = destinatario_id
                ref.analise_nota = nota
                ref.analise_em = func.now()
            db.commit()
    except IntegrityError as causa:
        # orthanc_id e unico no banco: se a insercao colidiu, e porque um
        # upload concorrente do mesmo arquivo ja registrou a referencia
        # entre a checagem e o commit. Nao e uma falha de verdade.
        db.rollback()
        existente = db.query(OrthancReference).filter(OrthancReference.orthanc_id == orthanc_id).first()
        if not existente:
            raise HTTPException(
                status_code=502,
                detail="Arquivo foi enviado ao Orthanc, mas falhou ao registrar a referencia no sistema. Contate o suporte.",
            ) from causa
        ref = existente
        criada = False
    except Exception as e:
        db.rollback()
        db.add(AuditLog(
            usuario_id=usuario.id, acao="upload_imagem", entidade="orthanc_reference",
            resultado="erro",
            detalhes=f"Falha ao registrar referencia apos upload no Orthanc (orthanc_id={orthanc_id}): {e}",
        ))
        db.commit()
        raise HTTPException(
            status_code=502,
            detail="Arquivo foi enviado ao Orthanc, mas falhou ao registrar a referencia no sistema. Contate o suporte.",
        ) from e

    db.add(AuditLog(
        usuario_id=usuario.id, acao="upload_imagem", entidade="orthanc_reference", entidade_id=ref.id,
        resultado="sucesso",
        detalhes=(f"Upload direto: orthanc_id={orthanc_id}, {'nova imagem' if criada else 'imagem ja existente'}, "
                  f"destino={ref.destino}."),
    ))
    if preambulo_ausente:
        db.add(AuditLog(
            usuario_id=usuario.id, acao="upload_sem_preambulo_dicom", entidade="orthanc_reference",
            entidade_id=ref.id, resultado="sucesso",
            detalhes=(
                f"Arquivo aceito com force=True: nao tinha o preambulo DICOM padrao "
                f"de 128 bytes + 'DICM'. orthanc_id={orthanc_id}."
            ),
        ))
    db.commit()

    return {
        "mensagem": "Imagem enviada com sucesso." if criada else "Este arquivo ja estava registrado (imagem existente).",
        "orthanc_reference_id": ref.id,
        "orthanc_id": ref.orthanc_id,
        "status": "importada" if criada else "ja_existente",
        "preambulo_dicom_ausente": preambulo_ausente,
    }


@router.get("/{orthanc_reference_id}")
def obter_imagem(
    orthanc_reference_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_ENVIO_IMAGENS)),
    db: Session = Depends(get_db),
):
    """Busca uma unica imagem (orthanc_reference) pelo id interno."""
    imagem = (
        db.query(OrthancReference)
        .filter(OrthancReference.id == orthanc_reference_id)
        .first()
    )
    if not imagem:
        raise HTTPException(
            status_code=404,
            detail=f"Imagem {orthanc_reference_id} nao encontrada.",
        )

    return {
        "id": imagem.id,
        "orthanc_id": imagem.orthanc_id,
        "study_instance_uid": imagem.study_instance_uid,
        "series_instance_uid": imagem.series_instance_uid,
        "sop_instance_uid": imagem.sop_instance_uid,
        "resource_type": imagem.resource_type,
        "dicomweb_url": imagem.dicomweb_url,
        "ativo": imagem.ativo,
        "origem": imagem.origem,
        "criado_em": imagem.criado_em.isoformat() if imagem.criado_em else None,
    }


@router.patch("/{orthanc_reference_id}/deactivate")
def desativar_imagem(
    orthanc_reference_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_IMAGENS)),
    db: Session = Depends(get_db),
):
    """Desativa (soft delete) uma imagem - some das listagens ativas (pending/search)."""
    imagem = _alterar_ativo_imagem(db, orthanc_reference_id, False, usuario)
    return {"mensagem": "Imagem desativada com sucesso.", "id": imagem.id, "ativo": imagem.ativo}


@router.patch("/{orthanc_reference_id}/activate")
def ativar_imagem(
    orthanc_reference_id: int,
    usuario: User = Depends(exigir_perfis(*PERFIS_IMAGENS)),
    db: Session = Depends(get_db),
):
    """Reativa uma imagem previamente desativada."""
    imagem = _alterar_ativo_imagem(db, orthanc_reference_id, True, usuario)
    return {"mensagem": "Imagem reativada com sucesso.", "id": imagem.id, "ativo": imagem.ativo}