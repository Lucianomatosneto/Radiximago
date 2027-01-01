"""
ENVIO DE IMAGENS POR TODOS OS PERFIS - etapa B (08/11/2026).

- POST   /envios                      envia arquivo DICOM (desde 10/11/2026, SO DICOM)
- POST   /envios/foto/iniciar         abre a janela de 5 minutos para enviar uma foto
- GET    /envios/foto/janela          a janela ainda aberta (tela recarregada no celular)
- POST   /envios/foto                 envia a foto (negatoscopio/celular) dentro da janela
- GET    /envios/meus                 o que EU enviei (Minhas imagens)
- GET    /envios/para-analisar        o que mandaram para EU analisar
- GET    /envios/analistas            professores e curadores que podem analisar
- POST   /envios/{id}/analise         dono manda uma imagem pessoal para analise
- POST   /envios/{id}/decidir         quem analisa: colocar na fila ou devolver
- DELETE /envios/{id}                 dono retira uma imagem pessoal ou em analise
- GET    /envios/{id}/preview         miniatura (dono, quem analisa, quem recebeu, curadoria)
- POST   /envios/{id}/enviar-para     professor/curador manda a imagem a pessoas e grupos (etapa C)
- GET    /envios/recebidas            imagens que colegas me enviaram (etapa C)

REGRAS (decisoes do Luciano, 08/11/2026):
- ESTUDANTE escolhe "so para mim" (fica so com ele, em Minhas imagens) ou
  "enviar para analise" de UM professor ou curador. A imagem vai SO para essa
  pessoa, que decide colocar na fila de curadoria ou devolver com um recado.
- PROFESSOR e CURADOR enviam para a fila de curadoria (ou "so para mim").
- So o CURADOR publica no banco geral (aprovando a ficha na Curadoria):
  nenhuma imagem pessoal ou em analise aparece na pesquisa.
- Toda imagem passa pela MESMA entrada (receber_dicom): anonimizacao, texto
  gravado na imagem, recorte da moldura. Foto vira DICOM sem os metadados
  do celular (foto_para_dicom.py).

FOTO DO NEGATOSCOPIO PELO CELULAR - Fase 1 (10/11/2026,
docs/ESPECIFICACAO_FASE1_FOTO_CELULAR.md; decisoes do Luciano):
- toda foto entra por /envios/foto, dentro de uma JANELA de 5 minutos
  aberta no servidor (janela_foto.py), com a confirmacao "a imagem nao mostra
  dados do paciente"; /envios passou a aceitar so DICOM (sem atalho);
- a tela gira, recorta e aplica TARJA no proprio celular antes de enviar;
- no servidor, a foto vira DICOM e o texto gravado na imagem e procurado e
  tarjado ANTES de qualquer gravacao no Orthanc; depois segue o caminho de
  sempre (receber_dicom) e a ficha nasce com modalidade OT;
- destinos por perfil sao os mesmos de 08/11.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import and_
from sqlalchemy.orm import Session
from sqlalchemy.sql import func

from app.core.database import get_db
from app.core.cabecalhos import disposicao_de_arquivo
from app.core.limites import TextoMedio
from app.core.rate_limit import LIMITE_FOTO, LIMITE_JANELA_FOTO, LIMITE_UPLOAD_DICOM, limiter
from app.modules import dados_paciente, foto_para_dicom, janela_foto, orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.auth import exigir_perfis, obter_usuario_atual
from app.core.config import settings
from app.modules.curations import Curation, TipoRadiografia
from app.modules.grupos import EnvioDestinatario
from app.modules.grupos_router import membros_dos_grupos, pessoas_validas
from app.modules.images_router import ler_arquivo_limitado, receber_dicom
from app.modules.orthanc_references import (
    DestinoImagem, OrthancReference, contar_cortes, filtro_exame_unico, propagar_ao_exame, visivel_para,
)
from app.modules.saved_images import garantir_imagem_propria_salva
from app.modules.users import User, UserRole, perfil_texto

router = APIRouter(prefix="/envios", tags=["Envio de imagens"])

PERFIS_QUE_ENVIAM = (UserRole.estudante, UserRole.professor, UserRole.curador, UserRole.administrador)
# 29/11/2026 (relatorio, ponto 14; decisao do Luciano): o estudante pode mandar
# a foto para Professor, Curador OU Pesquisador - os tres analisam igual
# (devolver com recado ou colocar na fila). Outro estudante nunca.
PERFIS_QUE_ANALISAM = (UserRole.professor, UserRole.curador, UserRole.pesquisador)
DESTINOS_POR_PERFIL = {
    UserRole.estudante: {DestinoImagem.PESSOAL.value, DestinoImagem.ANALISE.value},
    UserRole.professor: {DestinoImagem.FILA.value, DestinoImagem.PESSOAL.value},
    UserRole.curador: {DestinoImagem.FILA.value, DestinoImagem.PESSOAL.value},
    UserRole.administrador: {DestinoImagem.FILA.value, DestinoImagem.PESSOAL.value},
}
NOTA_MAX = 500
# Aviso com aceite ao entrar em "Enviar imagem" (pedido de 22/11/2026). O
# texto fica nas mensagens da tela (EnviarImagem.avisoEnvio); se mudar, suba
# a versao - a auditoria guarda qual versao a pessoa aceitou.
AVISO_ENVIO_VERSAO = "2026-11-22"


def _perfil(usuario: User) -> str:
    return perfil_texto(usuario)


def _analista_valido(db: Session, destinatario_id: int | None, usuario: User) -> User:
    if not destinatario_id or destinatario_id == usuario.id:
        raise HTTPException(status_code=422, detail="Escolha o professor, curador ou pesquisador que vai analisar a imagem.")
    pessoa = db.get(User, destinatario_id)
    if (not pessoa or pessoa.excluido or not pessoa.ativo or pessoa.bloqueado
            or pessoa.perfil not in PERFIS_QUE_ANALISAM):
        raise HTTPException(status_code=422, detail="So um professor, curador ou pesquisador ativo pode analisar a imagem.")
    return pessoa


def _nota(texto: str | None) -> str | None:
    texto = (texto or "").strip()
    if len(texto) > NOTA_MAX:
        raise HTTPException(status_code=422, detail=f"O recado pode ter no maximo {NOTA_MAX} caracteres.")
    return texto or None


def _tipo_informado(tipo: str | None) -> str | None:
    """Tipo de exame informado por quem envia (opcional, 23/11/2026): vira a
    modalidade preliminar da imagem na fila da curadoria."""
    texto = (tipo or "").strip()
    if not texto:
        return None
    if texto not in {t.value for t in TipoRadiografia}:
        raise HTTPException(status_code=422, detail="Tipo de exame desconhecido.")
    return texto


def _situacao(ref: OrthancReference, aprovada: bool) -> str:
    if aprovada:
        return "no_banco"
    if ref.destino == DestinoImagem.ANALISE.value:
        return "em_analise"
    if ref.destino == DestinoImagem.FILA.value:
        return "na_fila"
    return "devolvida" if ref.devolucao_nota else "so_para_mim"


def _tipo_do_envio(curadoria: Curation | None, ref: OrthancReference) -> str | None:
    tipo = getattr(curadoria, "tipo_radiografia", None) if curadoria else None
    if tipo:
        return getattr(tipo, "value", tipo)
    return "tomografia" if ref.em_volume else None


def _item(db: Session, ref: OrthancReference) -> dict:
    curadoria = (db.query(Curation).filter(Curation.orthanc_reference_id == ref.id)
                 .order_by(Curation.id.desc()).first())
    analista = db.get(User, ref.analise_destinatario_id) if ref.analise_destinatario_id else None
    dono = db.get(User, ref.enviado_por_id) if ref.enviado_por_id else None
    return {
        "id": ref.id,
        "situacao": _situacao(ref, bool(curadoria and curadoria.status == "aprovada")),
        "destino": ref.destino,
        "enviado_em": ref.criado_em.isoformat() if ref.criado_em else None,
        "enviado_por": dono.nome if dono else None,
        "analista": analista.nome if analista else None,
        "analise_nota": ref.analise_nota,
        "devolucao_nota": ref.devolucao_nota,
        "texto_na_imagem": ref.texto_na_imagem,
        "curation_id": curadoria.id if curadoria and curadoria.status == "aprovada" else None,
        # filtro por tipo em Minhas imagens (22/11/2026): o tipo da ficha
        # (qualquer situacao); sem ficha, volume e tomografia; senao, vazio
        "tipo_radiografia": _tipo_do_envio(curadoria, ref),
        # abrir no visualizador (a portaria das imagens confere quem pode ver)
        "study_instance_uid": ref.study_instance_uid,
        "viewer_url": (f"{settings.OHIF_BASE_URL}/viewer?StudyInstanceUIDs={ref.study_instance_uid}"
                       if ref.study_instance_uid else None),
        "enviada_para": db.query(EnvioDestinatario).filter(EnvioDestinatario.orthanc_reference_id == ref.id).count(),
        # tomografia (18/11/2026): um exame = um item; quantos cortes
        "em_volume": ref.em_volume,
        "cortes": contar_cortes(db, [ref])[ref.id],
    }


# 20/12/2026 (Fluxo de Acesso v6, Secao 5): o estudante tambem pode enviar a
# pessoas/grupos, mas SO com a imagem anonimizada (ver enviar_imagem). Os demais
# perfis enviam sem anonimizar (o professor/curador precisa dos dados do paciente).
PERFIS_QUE_ENVIAM_A_PESSOAS = (UserRole.estudante, UserRole.professor, UserRole.curador, UserRole.administrador)
DESTINATARIOS_MAX = 300


def _ids(texto: str | None) -> list[int]:
    """'3,8, 12' -> [3, 8, 12] (formulario de envio)."""
    try:
        return [int(p) for p in (texto or "").replace(" ", "").split(",") if p][:DESTINATARIOS_MAX]
    except ValueError as causa:
        raise HTTPException(status_code=422, detail="Lista de pessoas ou grupos invalida.") from causa


def enviar_a_pessoas(db: Session, ref: OrthancReference, remetente: User,
                     pessoas_ids: list[int], grupos_ids: list[int]) -> int:
    """Grava o envio da imagem para as pessoas e os membros dos grupos (so
    grupos do proprio remetente). Devolve quantas pessoas NOVAS receberam."""
    alvo = set(pessoas_ids) | membros_dos_grupos(db, remetente.id, grupos_ids)
    alvo.discard(remetente.id)
    ja = {d for (d,) in db.query(EnvioDestinatario.destinatario_id)
          .filter(EnvioDestinatario.orthanc_reference_id == ref.id)}
    novos = [u for u in pessoas_validas(db, list(alvo)) if u.id not in ja]
    for u in novos:
        db.add(EnvioDestinatario(orthanc_reference_id=ref.id, remetente_id=remetente.id, destinatario_id=u.id))
    if novos:
        _auditar(db, remetente, "imagem_enviada_pessoas", ref,
                 f"{len(novos)} pessoa(s); grupos usados: {len(set(grupos_ids))}")
    return len(novos)


def recebeu(db: Session, ref: OrthancReference, usuario_id: int) -> bool:
    return db.query(EnvioDestinatario.id).filter(EnvioDestinatario.orthanc_reference_id == ref.id,
                                                 EnvioDestinatario.destinatario_id == usuario_id).first() is not None


def _buscar(db: Session, imagem_id: int) -> OrthancReference:
    ref = db.get(OrthancReference, imagem_id)
    if not ref or not ref.ativo:
        raise HTTPException(status_code=404, detail="Imagem nao encontrada.")
    return ref


def _destinos_do_perfil(usuario: User) -> set[str]:
    return DESTINOS_POR_PERFIL.get(usuario.perfil, set()) if usuario.perfil is not None else set()


def _referencia_recebida(db: Session, resultado: dict) -> OrthancReference:
    """Referencia que o recebimento acabou de gravar (ou achar, se repetida)."""
    ref = db.get(OrthancReference, resultado["orthanc_reference_id"])
    if ref is None:  # nao deve acontecer: o recebimento acabou de gravar a referencia
        raise HTTPException(status_code=500, detail="Referencia da imagem nao encontrada.")
    return ref


def _auditar(db: Session, usuario: User, acao: str, ref: OrthancReference, detalhes: str) -> None:
    db.add(AuditLog(usuario_id=usuario.id, acao=acao, entidade="orthanc_reference",
                    entidade_id=ref.id, resultado="sucesso", detalhes=detalhes))


@router.post("")
@limiter.limit(LIMITE_UPLOAD_DICOM)
def enviar_imagem(
    request: Request,
    arquivo: UploadFile = File(...),
    destino: str = Form(..., max_length=10),
    analista_id: int | None = Form(None, ge=1),
    nota: str | None = Form(None, max_length=NOTA_MAX),
    pessoas: str | None = Form(None, max_length=4000),
    grupos: str | None = Form(None, max_length=4000),
    tipo_radiografia: str | None = Form(None, max_length=20),
    usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ENVIAM)),
    db: Session = Depends(get_db),
):
    """Arquivo DICOM. Foto (JPG/PNG/WebP) entra so por /envios/foto (janela de 5 minutos)."""
    if destino not in _destinos_do_perfil(usuario):
        raise HTTPException(status_code=422, detail="Destino nao permitido para o seu perfil.")
    nota_limpa = _nota(nota)
    tipo = _tipo_informado(tipo_radiografia)
    pessoas_ids, grupos_ids = _ids(pessoas), _ids(grupos)
    if (pessoas_ids or grupos_ids) and usuario.perfil not in PERFIS_QUE_ENVIAM_A_PESSOAS:
        raise HTTPException(status_code=403, detail="Seu perfil nao envia imagens para pessoas ou grupos.")
    destinatario_id = None
    if destino == DestinoImagem.ANALISE.value:
        destinatario_id = _analista_valido(db, analista_id, usuario).id
    conteudo = ler_arquivo_limitado(arquivo)
    if foto_para_dicom.e_foto(conteudo):
        raise HTTPException(status_code=422, detail=(
            "Fotos sao enviadas pela opcao Foto (ajuste, tarja e confirmacao em ate "
            f"{settings.FOTO_JANELA_MINUTOS} minutos)."))
    resultado = receber_dicom(db, usuario, conteudo, destino=destino,
                              destinatario_id=destinatario_id, nota=nota_limpa, tipo_informado=tipo)
    if destino == DestinoImagem.ANALISE.value and resultado.get("status") == "importada":
        ref = _referencia_recebida(db, resultado)
        _auditar(db, usuario, "imagem_enviada_analise", ref, f"para usuario_id={destinatario_id}")
        db.commit()
    resultado["enviada_para"] = 0
    if pessoas_ids or grupos_ids:
        ref = _referencia_recebida(db, resultado)
        if ref.enviado_por_id == usuario.id:
            # LGPD (v6 Secao 5): quando o ALUNO envia a pessoas/grupos, a imagem
            # vai ANONIMIZADA (remove os dados do paciente antes de chegar aos
            # destinatarios), igual ao envio para a fila de curadoria. Os demais
            # perfis nao anonimizam (precisam dos dados para analisar/curar).
            if usuario.perfil == UserRole.estudante.value:
                dados_paciente.anonimizar_da_imagem(db, ref.id, "envio_a_pessoas", usuario.id)
            resultado["enviada_para"] = enviar_a_pessoas(db, ref, usuario, pessoas_ids, grupos_ids)
            db.commit()
    # 20/12/2026 (Fluxo de Acesso v6, Secao 5): o aluno mantem uma copia da
    # PROPRIA imagem em "Minhas imagens" (lista estrela) sempre que envia.
    if usuario.perfil == UserRole.estudante.value:
        ref = _referencia_recebida(db, resultado)
        if ref.enviado_por_id == usuario.id and garantir_imagem_propria_salva(db, usuario.id, ref.id):
            db.commit()
    resultado["destino"] = destino
    resultado["foto_convertida"] = False
    return resultado


# --- FOTO DO NEGATOSCOPIO (Fase 1) --------------------------------------------

def _auditar_recusa(db: Session, usuario: User, motivo: str, janela_id: int | None = None) -> None:
    db.rollback()
    db.add(AuditLog(usuario_id=usuario.id, acao="foto_recusada", entidade="janela_envio_foto",
                    entidade_id=janela_id, resultado="falha", detalhes=f"motivo={motivo}"))
    db.commit()


@router.post("/aviso-ciente")
def registrar_aviso_ciente(usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ENVIAM)),
                           db: Session = Depends(get_db)):
    """A pessoa marcou "Estou ciente" no aviso da tela Enviar imagem: a
    imagem nao tem finalidade diagnostica e a original vai ao prontuario do
    paciente conforme o protocolo da instituicao. Fica na auditoria."""
    db.add(AuditLog(usuario_id=usuario.id, acao="aviso_envio_ciente", entidade="user",
                    entidade_id=usuario.id, resultado="sucesso",
                    detalhes=f"versao {AVISO_ENVIO_VERSAO}"))
    db.commit()
    return {"versao": AVISO_ENVIO_VERSAO}


@router.post("/foto/iniciar")
@limiter.limit(LIMITE_JANELA_FOTO)
def iniciar_envio_foto(request: Request, usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ENVIAM)),
                       db: Session = Depends(get_db)):
    """Abre a janela para enviar UMA foto. A hora de termino e a do servidor."""
    comprovante, janela = janela_foto.abrir_janela(db, usuario.id)
    db.add(AuditLog(usuario_id=usuario.id, acao="foto_janela_aberta", entidade="janela_envio_foto",
                    entidade_id=janela.id, resultado="sucesso",
                    detalhes=f"{settings.FOTO_JANELA_MINUTOS} min"))
    db.commit()
    return {
        "comprovante": comprovante,
        "expira_em": janela.expira_em.isoformat(),
        "agora_servidor": janela.aberta_em.isoformat(),
        "duracao_segundos": settings.FOTO_JANELA_MINUTOS * 60,
        "tamanho_max_mb": settings.FOTO_TAMANHO_MAX_MB,
    }


@router.get("/foto/janela")
def janela_em_andamento(usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ENVIAM)), db: Session = Depends(get_db)):
    """Se o celular recarregou a pagina (comum ao voltar da camera), a tela
    pergunta aqui: a janela continua valendo, com o mesmo prazo."""
    janela = janela_foto.janela_aberta(db, usuario.id)
    if not janela:
        return {"aberta": False}
    return {"aberta": True, "comprovante": janela_foto.assinar(janela), "expira_em": janela.expira_em.isoformat(),
            "agora_servidor": janela_foto.agora().isoformat(), "duracao_segundos": settings.FOTO_JANELA_MINUTOS * 60,
            "tamanho_max_mb": settings.FOTO_TAMANHO_MAX_MB}


def _ler_foto_limitada(arquivo: UploadFile) -> bytes:
    limite = settings.FOTO_TAMANHO_MAX_MB * 1024 * 1024
    conteudo = arquivo.file.read(limite + 1)
    if len(conteudo) > limite:
        raise HTTPException(status_code=413, detail=f"Foto maior que {settings.FOTO_TAMANHO_MAX_MB} MB.")
    if not conteudo:
        raise HTTPException(status_code=422, detail="Arquivo vazio.")
    return conteudo


@router.post("/foto")
@limiter.limit(LIMITE_FOTO)
def enviar_foto(
    request: Request,
    arquivo: UploadFile = File(...),
    comprovante: str = Form(..., max_length=2000),
    destino: str = Form(..., max_length=10),
    analista_id: int | None = Form(None, ge=1),
    nota: str | None = Form(None, max_length=NOTA_MAX),
    confirmacao_sem_identificacao: bool = Form(False),
    tipo_radiografia: str | None = Form(None, max_length=20),
    usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ENVIAM)),
    db: Session = Depends(get_db),
):
    """Foto do negatoscopio (ou da galeria), ja ajustada e tarjada no celular."""
    if destino not in _destinos_do_perfil(usuario):
        raise HTTPException(status_code=422, detail="Destino nao permitido para o seu perfil.")
    if not confirmacao_sem_identificacao:
        raise HTTPException(status_code=422,
                            detail="Confirme que a imagem nao mostra dados que identifiquem o paciente.")
    nota_limpa = _nota(nota)
    tipo = _tipo_informado(tipo_radiografia)
    destinatario_id = None
    if destino == DestinoImagem.ANALISE.value:
        # reconferido no envio: a pessoa pode ter sido desativada durante a janela
        destinatario_id = _analista_valido(db, analista_id, usuario).id

    try:
        janela = janela_foto.usar_janela(db, usuario.id, comprovante)
    except janela_foto.JanelaRecusada as recusa:
        _auditar_recusa(db, usuario, recusa.motivo)
        raise

    try:
        conteudo = _ler_foto_limitada(arquivo)
        if not foto_para_dicom.e_foto(conteudo):
            raise HTTPException(status_code=422, detail="O arquivo nao e uma foto JPG ou PNG.")
        try:
            dicom = foto_para_dicom.converter(conteudo, negatoscopio=True)
        except foto_para_dicom.FotoInvalida as erro:
            raise HTTPException(status_code=422, detail=str(erro)) from erro
        # texto gravado na foto (ex.: nome no filme) e procurado e tarjado
        # ANTES de qualquer gravacao no Orthanc
        from app.modules.texto_na_imagem import tarjar_texto
        dicom, texto_antes = tarjar_texto(dicom)
        resultado = receber_dicom(db, usuario, dicom, destino=destino, destinatario_id=destinatario_id,
                                  nota=nota_limpa, formato_entrada="foto", tipo_informado=tipo)
    except HTTPException as erro:
        motivos = {413: "arquivo_grande", 422: "arquivo_invalido"}
        janela_foto.liberar_janela(db, janela)   # pode tentar de novo dentro do prazo
        _auditar_recusa(db, usuario, motivos.get(erro.status_code, f"falha_{erro.status_code}"), janela.id)
        raise

    ref = _referencia_recebida(db, resultado)
    if texto_antes.situacao == "tarjado":
        # a 2a leitura (na anonimizacao) ja nao acha o que foi coberto: o
        # curador precisa saber que havia texto
        ref.texto_na_imagem = "tarjado"
        ref.texto_regioes = (texto_antes.regioes or 0) + (ref.texto_regioes or 0)
    _auditar(db, usuario, "foto_recebida", ref,
             f"janela={janela.id}; confirmacao sem identificacao marcada; texto antes do Orthanc: {texto_antes.situacao}")
    _auditar(db, usuario, "foto_convertida_dicom", ref,
             "Foto convertida em DICOM de captura secundaria (OT), tons de cinza, sem escala; metadados descartados.")
    if destino == DestinoImagem.ANALISE.value and resultado.get("status") == "importada":
        _auditar(db, usuario, "foto_enviada_analise", ref, f"para usuario_id={destinatario_id}")
    db.commit()
    resultado["destino"] = destino
    resultado["foto_convertida"] = True
    return resultado


class PedidoEnvioPessoas(BaseModel):
    pessoas_ids: list[int] = Field(default_factory=list, max_length=DESTINATARIOS_MAX)
    grupos_ids: list[int] = Field(default_factory=list, max_length=100)


@router.post("/{imagem_id}/enviar-para")
def enviar_para(imagem_id: int, pedido: PedidoEnvioPessoas,
                usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ENVIAM_A_PESSOAS)), db: Session = Depends(get_db)):
    """Quem enviou a imagem a manda para mais pessoas e grupos."""
    ref = _buscar(db, imagem_id)
    if ref.enviado_por_id != usuario.id:
        raise HTTPException(status_code=404, detail="Imagem nao encontrada.")
    n = enviar_a_pessoas(db, ref, usuario, pedido.pessoas_ids, pedido.grupos_ids)
    db.commit()
    return {"mensagem": f"Imagem enviada para {n} pessoa(s)." if n else "Essas pessoas ja tinham recebido a imagem.",
            "enviada_para": n}


@router.get("/recebidas")
def recebidas(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Imagens que colegas me enviaram (antes ou depois de entrar no banco geral)."""
    linhas = (db.query(OrthancReference, EnvioDestinatario)
              .join(EnvioDestinatario, EnvioDestinatario.orthanc_reference_id == OrthancReference.id)
              .filter(EnvioDestinatario.destinatario_id == usuario.id, OrthancReference.ativo.is_(True))
              .order_by(EnvioDestinatario.id.desc()).limit(500).all())
    itens = []
    for ref, envio in linhas:
        item = _item(db, ref)
        item["recebida_em"] = envio.criado_em.isoformat() if envio.criado_em else None
        item["nova"] = envio.visto_em is None
        item.pop("analise_nota", None)
        item.pop("devolucao_nota", None)
        item.pop("enviada_para", None)
        itens.append(item)
    return {"itens": itens}


@router.post("/recebidas/vistas")
def marcar_vistas(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    db.query(EnvioDestinatario).filter(EnvioDestinatario.destinatario_id == usuario.id,
                                       EnvioDestinatario.visto_em.is_(None)).update(
        {EnvioDestinatario.visto_em: func.now()}, synchronize_session=False)
    db.commit()
    return {"mensagem": "ok"}


@router.get("/meus")
def meus_envios(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    refs = (db.query(OrthancReference)
            .filter(OrthancReference.enviado_por_id == usuario.id, OrthancReference.ativo.is_(True))
            .filter(filtro_exame_unico(lambda c: and_(c.enviado_por_id == usuario.id, c.ativo.is_(True))))
            .order_by(OrthancReference.id.desc()).limit(500).all())
    return {"itens": [_item(db, r) for r in refs]}


# 20/12/2026 (Fluxo de Acesso v6, Secao 7): eventos do ciclo de vida de uma
# imagem enviada que compoem a "linha do tempo". So o TIPO e o QUANDO entram no
# historico (nunca os detalhes, que podem ter dados sensiveis).
_ACOES_HISTORICO = (
    "upload_imagem",                 # enviada
    "dados_paciente_anonimizados",   # anonimizada
    "imagem_enviada_analise",        # enviada para analise
    "imagem_analise_devolvida",      # devolvida pelo analista
    "imagem_analise_para_fila",      # encaminhada a fila de curadoria
    "imagem_enviada_pessoas",        # enviada a pessoas/grupos
    "imagem_pessoal_retirada",       # retirada pelo dono
)


@router.get("/{imagem_id}/historico")
def historico_envio(imagem_id: int, usuario: User = Depends(obter_usuario_atual),
                    db: Session = Depends(get_db)):
    """Linha do tempo DATADA de UMA imagem enviada, so para o DONO. Deriva dos
    eventos ja registrados na auditoria da propria imagem; devolve apenas o tipo
    do evento e quando (sem detalhes). 20/12/2026, v6 Secao 7."""
    ref = _buscar(db, imagem_id)
    if ref.enviado_por_id != usuario.id:
        raise HTTPException(status_code=403, detail="Voce so ve o historico das suas proprias imagens.")
    eventos = (
        db.query(AuditLog.acao, AuditLog.criado_em)
        .filter(AuditLog.entidade == "orthanc_reference",
                AuditLog.entidade_id == imagem_id,
                AuditLog.acao.in_(_ACOES_HISTORICO),
                AuditLog.resultado == "sucesso")
        .order_by(AuditLog.criado_em.asc())
        .all()
    )
    return {"eventos": [{"acao": acao, "quando": quando.isoformat() if quando else None}
                        for acao, quando in eventos]}


@router.get("/para-analisar")
def para_analisar(usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ANALISAM)), db: Session = Depends(get_db)):
    refs = (db.query(OrthancReference)
            .filter(OrthancReference.destino == DestinoImagem.ANALISE.value,
                    OrthancReference.analise_destinatario_id == usuario.id,
                    OrthancReference.ativo.is_(True))
            # cada pessoa que pediu a analise e um item (a decisao vale para os cortes dela)
            .filter(filtro_exame_unico(lambda c: and_(
                c.destino == DestinoImagem.ANALISE.value, c.analise_destinatario_id == usuario.id,
                c.ativo.is_(True)), separar_por_dono=True))
            .order_by(OrthancReference.analise_em.asc()).limit(500).all())
    return {"itens": [_item(db, r) for r in refs]}


@router.get("/analistas")
def analistas(usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Professores e curadores ativos (nome e perfil; o e-mail nao sai)."""
    pessoas = (db.query(User)
               .filter(User.perfil.in_(PERFIS_QUE_ANALISAM), User.ativo.is_(True),
                       User.excluido.is_(False), User.bloqueado.isnot(True), User.id != usuario.id)
               .order_by(User.nome).limit(500).all())
    return {"pessoas": [{"id": p.id, "nome": p.nome, "perfil": _perfil(p)} for p in pessoas]}


class PedidoAnalise(BaseModel):
    analista_id: int = Field(ge=1)
    nota: TextoMedio | None = None


@router.post("/{imagem_id}/analise")
def pedir_analise(imagem_id: int, pedido: PedidoAnalise, usuario: User = Depends(obter_usuario_atual),
                  db: Session = Depends(get_db)):
    """O dono manda uma imagem "so para mim" (ou devolvida) para analise."""
    ref = _buscar(db, imagem_id)
    if ref.enviado_por_id != usuario.id:
        raise HTTPException(status_code=404, detail="Imagem nao encontrada.")
    if ref.destino != DestinoImagem.PESSOAL.value:
        raise HTTPException(status_code=409, detail="So uma imagem sua que nao esta na fila nem em analise pode ser enviada.")
    pessoa = _analista_valido(db, pedido.analista_id, usuario)
    # exame em volume: os cortes desta pessoa que estao so com ela seguem juntos
    propagar_ao_exame(db, ref, lambda c: c.enviado_por_id == usuario.id and c.destino == DestinoImagem.PESSOAL.value,
                      destino=DestinoImagem.ANALISE.value, analise_destinatario_id=pessoa.id,
                      analise_nota=_nota(pedido.nota), analise_em=func.now(), devolucao_nota=None)
    _auditar(db, usuario, "imagem_enviada_analise", ref, f"para usuario_id={pessoa.id}")
    db.commit()
    return {"mensagem": f"Imagem enviada para {pessoa.nome} analisar."}


class Decisao(BaseModel):
    acao: Literal["fila", "devolver"]
    nota: TextoMedio | None = None


@router.post("/{imagem_id}/decidir")
def decidir_analise(imagem_id: int, decisao: Decisao,
                    usuario: User = Depends(exigir_perfis(*PERFIS_QUE_ANALISAM)), db: Session = Depends(get_db)):
    """Quem analisa coloca a imagem na fila de curadoria ou a devolve ao dono."""
    ref = _buscar(db, imagem_id)
    if ref.destino != DestinoImagem.ANALISE.value or ref.analise_destinatario_id != usuario.id:
        raise HTTPException(status_code=404, detail="Imagem nao encontrada na sua lista para analisar.")
    nota = _nota(decisao.nota)

    def mesmo_pedido(corte: OrthancReference) -> bool:
        return (corte.destino == DestinoImagem.ANALISE.value and corte.analise_destinatario_id == usuario.id
                and corte.enviado_por_id == ref.enviado_por_id)

    if decisao.acao == "fila":
        mudaram = propagar_ao_exame(db, ref, mesmo_pedido, destino=DestinoImagem.FILA.value)
        _auditar(db, usuario, "imagem_analise_para_fila", ref, "colocada na fila de curadoria")
        # ponto 14 (29/11/2026): indo para a curadoria, os dados do paciente
        # sao apagados na hora (ficam faixa etaria, sexo e o termo cifrado)
        dados_paciente.anonimizar_das_imagens(db, mudaram, "fila_curadoria", usuario.id)
        mensagem = "Imagem colocada na fila de curadoria."
    else:
        if not nota:
            raise HTTPException(status_code=422, detail="Escreva um recado dizendo por que a imagem foi devolvida.")
        propagar_ao_exame(db, ref, mesmo_pedido, destino=DestinoImagem.PESSOAL.value, devolucao_nota=nota)
        # o prazo de 30 dias dos dados do paciente recomeca na devolucao
        registro = dados_paciente.registro_da_imagem(db, ref.id)
        if registro and registro.identificacao_cifrada is not None:
            registro.atualizado_em = dados_paciente.agora()
        _auditar(db, usuario, "imagem_analise_devolvida", ref, "devolvida ao estudante com recado")
        mensagem = "Imagem devolvida com o seu recado."
    db.commit()
    return {"mensagem": mensagem}


@router.delete("/{imagem_id}")
def retirar_imagem(imagem_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """O dono retira uma imagem SO SUA ou EM ANALISE (ainda nao na fila nem
    aprovada - 10/11/2026). Fica desativada; nada e apagado do Orthanc."""
    ref = _buscar(db, imagem_id)
    if ref.enviado_por_id != usuario.id:
        raise HTTPException(status_code=404, detail="Imagem nao encontrada.")
    retiraveis = (DestinoImagem.PESSOAL.value, DestinoImagem.ANALISE.value)
    if ref.destino not in retiraveis:
        raise HTTPException(status_code=409, detail="Imagem na fila de curadoria nao pode ser retirada por aqui.")
    mudaram = propagar_ao_exame(
        db, ref, lambda c: c.enviado_por_id == usuario.id and c.destino in retiraveis, ativo=False)
    _auditar(db, usuario, "imagem_pessoal_retirada", ref, f"retirada pelo dono (desativada; destino={ref.destino})")
    dados_paciente.anonimizar_das_imagens(db, mudaram, "retirada_pelo_dono", usuario.id)
    db.commit()
    return {"mensagem": "Imagem retirada."}


@router.get("/{imagem_id}/preview")
def miniatura(imagem_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ref = _buscar(db, imagem_id)
    if not (visivel_para(ref, usuario.id, _perfil(usuario)) or recebeu(db, ref, usuario.id)):
        raise HTTPException(status_code=404, detail="Imagem nao encontrada.")
    conteudo = orthanc_client.obter_preview_instancia(ref.orthanc_id)
    return Response(content=conteudo, media_type="image/png",
                    headers={"Content-Disposition": disposicao_de_arquivo(f"radix-imago-imagem-{ref.id}.png"),
                             "Cache-Control": "private, no-store"})
