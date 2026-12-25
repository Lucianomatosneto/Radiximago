"""
PASTA DO USUARIO (01/12/2026) - rotas. Modelo e regras: app/modules/pasta.py.

- GET    /pasta?estudo=<uid>          -> itens DA PESSOA daquela tomografia (ou da
                                         propria pasta) + espaco usado
- POST   /pasta/reformatacao          -> serie por angulacao na pasta (todos os perfis)
- POST   /pasta/rotacao               -> aquisicao em rotacao do 3D (fotos enviadas pela
                                         Estacao, uma por angulo) na pasta
- GET    /pasta/{id}/imagem/{n}       -> uma imagem do item (PNG), so o dono
- GET    /pasta/{id}/zip              -> todas as imagens do item (PNG em ZIP), so o dono
- GET    /pasta/{id}/prancha          -> PRANCHA DE CORTES em PDF (numerados, com regua), so o dono
- DELETE /pasta/{id}                  -> apaga o item (Orthanc e registro), so o dono

Seguranca: so o DONO ve, baixa e apaga (outra pessoa recebe 404, sem revelar
que o item existe). A tomografia de origem precisa estar visivel para quem
gera (visivel_para). Limites: 1 GiB e 300 itens por pessoa; rotacao ate 18
imagens por direcao (73 no total), PNG ate 4 MB e 2048 px por lado.
"""

from __future__ import annotations

import io
import json
import zipfile
from dataclasses import replace
from typing import Literal

import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, Path, Query, Response, UploadFile
from PIL import Image
from pydantic import BaseModel, Field, ValidationError
from pydicom.uid import generate_uid
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.cabecalhos import disposicao_de_arquivo
from app.core.database import get_db
from app.modules import orthanc_client
from app.modules.audit_logs import AuditLog
from app.modules.auth import obter_usuario_atual
from app.modules.orthanc_references import OrthancReference
from app.modules.pasta import DIAS_GUARDAR_PASTA, PastaItem, PastaNome, apagar_itens, expira_em
from app.modules.reconstrucao.dicom_derivado import gerar_instancia_colorida
from app.modules.reconstrucao.router import (
    TRAVA,
    UID_DICOM,
    PedidoObliquo,
    PedidoReconstrucao,
    _geometria,
    calcular_obliqua,
    calcular_panoramica,
    gravar_panoramica,
    recortar_cortes,
)
from app.modules.users import User

router = APIRouter(prefix="/pasta", tags=["Pasta do usuário (Estação de trabalho)"])

LIMITE_BYTES = 1024 ** 3  # 1 GiB por pessoa
LIMITE_ITENS = 300
SERIE_BASE_PASTA = 9901
MAX_POR_DIRECAO = 18
MAX_PNG_BYTES = 4 * 1024 * 1024
MAX_LADO_PNG = 2048
ASSINATURA_PNG = b"\x89PNG\r\n\x1a\n"


def _uso(db: Session, usuario: User) -> tuple[int, int]:
    total, itens = db.query(func.coalesce(func.sum(PastaItem.bytes), 0), func.count(PastaItem.id)).filter(
        PastaItem.usuario_id == usuario.id).one()
    return int(total), int(itens)


def _conferir_espaco(db: Session, usuario: User) -> None:
    usados, itens = _uso(db, usuario)
    if itens >= LIMITE_ITENS or usados >= LIMITE_BYTES:
        raise HTTPException(status_code=409, detail="Sua pasta está cheia. Apague itens antigos para gerar novos.")


def _estudo_privado(db: Session, usuario: User, ref: OrthancReference) -> tuple[str, int]:
    """o estudo privado da pessoa para esta tomografia (cria na 1a vez) e o proximo numero de serie"""
    existentes = (db.query(PastaItem.estudo_uid, PastaItem.numero_serie, PastaItem.tipo)
                  .filter(PastaItem.usuario_id == usuario.id, PastaItem.estudo_origem_uid == ref.study_instance_uid)
                  .all())
    if existentes:
        # a panoramica usa DOIS numeros de serie (a panoramica e os cortes)
        ultimo = max(n + (1 if tipo == "panoramica" else 0) for _, n, tipo in existentes)
        return existentes[0][0], ultimo + 1
    return generate_uid(), SERIE_BASE_PASTA


def _exame_da_serie(db: Session, serie_uid: str, usuario: User) -> OrthancReference:
    """a tomografia de origem: a MESMA regra da portaria das imagens - se a
    pessoa pode abrir o estudo no visualizador, pode gerar na propria pasta"""
    from app.modules.visualizador_router import _uids_permitidos

    # o banco guarda o ID interno do Orthanc; a Estacao manda o UID DICOM (BUG-03)
    from app.modules.orthanc_references import chaves_da_serie
    refs = (db.query(OrthancReference)
            .filter(OrthancReference.series_instance_uid.in_(chaves_da_serie(serie_uid)), OrthancReference.ativo.is_(True))
            .order_by(OrthancReference.id).all())
    for ref in refs:
        if ref.study_instance_uid and _uids_permitidos(db, usuario, frozenset({ref.study_instance_uid})):
            return ref
    raise HTTPException(status_code=404, detail="Série não encontrada (ou é uma série gerada: use a série original da tomografia).")


def _item_do_dono(db: Session, item_id: int, usuario: User) -> PastaItem:
    item = db.get(PastaItem, item_id)
    if not item or item.usuario_id != usuario.id:
        raise HTTPException(status_code=404, detail="Item não encontrado na sua pasta.")
    return item


def _saida(item: PastaItem) -> dict:
    return {
        "id": item.id,
        "tipo": item.tipo,
        "nome": item.nome,
        "estudo_uid": item.estudo_uid,
        "estudo_origem_uid": item.estudo_origem_uid,
        "serie_uid": item.serie_uid,
        "numero_serie": item.numero_serie,
        "total_imagens": item.total_imagens,
        "bytes": item.bytes,
        "parametros": item.parametros,
        "criado_em": item.criado_em.isoformat() if item.criado_em else None,
        "expira_em": vence.isoformat() if (vence := expira_em(item)) else None,
    }


def _auditar(db: Session, usuario: User, acao: str, ref_id: int, detalhes: str) -> None:
    db.add(AuditLog(usuario_id=usuario.id, acao=acao, entidade="orthanc_reference", entidade_id=ref_id,
                    resultado="sucesso", detalhes=detalhes))


# --------------------------------------------------------------------- listar
@router.get("")
def listar_pasta(
    estudo: str = Query(..., max_length=64, pattern=UID_DICOM),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    itens = (db.query(PastaItem)
             .filter(PastaItem.usuario_id == usuario.id,
                     or_(PastaItem.estudo_origem_uid == estudo, PastaItem.estudo_uid == estudo))
             .order_by(PastaItem.id.desc()).all())
    usados, total_itens = _uso(db, usuario)
    nome_pasta = db.query(PastaNome.nome).filter(PastaNome.usuario_id == usuario.id, PastaNome.estudo_uid == estudo).scalar() or ""
    return {"itens": [_saida(i) for i in itens], "bytes_usados": usados, "limite_bytes": LIMITE_BYTES,
            "itens_usados": total_itens, "limite_itens": LIMITE_ITENS, "dias_guarda": DIAS_GUARDAR_PASTA,
            "nome_pasta": nome_pasta}


class PedidoNomePasta(BaseModel):
    estudo: str = Field(..., max_length=64, pattern=UID_DICOM)
    nome: str = Field("", max_length=60, pattern=r"^[\w\s.,()/+-]*$")


@router.put("/nome")
def definir_nome_pasta(pedido: PedidoNomePasta, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Nome que a pessoa deu a sua Pasta do exame deste estudo (11/12/2026).
    So um rotulo pessoal (o estudo ja e anonimo); vazio = sem nome. Um por
    (pessoa, estudo): se ja existe, atualiza."""
    nome = pedido.nome.strip()
    registro = (db.query(PastaNome)
                .filter(PastaNome.usuario_id == usuario.id, PastaNome.estudo_uid == pedido.estudo)
                .one_or_none())
    if registro is None:
        registro = PastaNome(usuario_id=usuario.id, estudo_uid=pedido.estudo, nome=nome)
        db.add(registro)
    else:
        registro.nome = nome
    db.commit()
    return {"nome_pasta": nome}


# --------------------------------------------------------------------- reformatacao
class PedidoReformatacao(PedidoObliquo):
    serie_uid: str = Field(..., max_length=64, pattern=UID_DICOM)


@router.post("/reformatacao", status_code=201)
def gerar_reformatacao(pedido: PedidoReformatacao, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ref = _exame_da_serie(db, pedido.serie_uid, usuario)
    _conferir_espaco(db, usuario)
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        estudo_uid, numero = _estudo_privado(db, usuario, ref)
        r = calcular_obliqua(ref, pedido, numero, estudo_destino=estudo_uid, prefixo="RADIX - Minha reformatação")
        item = PastaItem(
            usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
            estudo_uid=estudo_uid, serie_uid=r.serie_uid, numero_serie=numero, tipo="reformatacao",
            nome=pedido.nome.strip(),
            parametros={
                "normal": [round(v, 6) for v in r.plano.normal.tolist()],
                "cima": [round(-v, 6) for v in r.plano.baixo.tolist()],
                "centro": [round(float(v), 4) for v in pedido.centro],
                "inicio_mm": r.plano.posicoes_mm[0], "fim_mm": r.plano.posicoes_mm[-1],
                "intervalo_mm": pedido.intervalo_mm, "espessura_mm": pedido.espessura_mm, "modo": pedido.modo,
                "pixel_mm": r.plano.pixel_mm, "linhas": r.plano.linhas, "colunas": r.plano.colunas,
                "pixel_origem_mm": r.pixel_origem_mm,
            },
            total_imagens=len(r.instancias), bytes=r.bytes_gravados, instancias_orthanc=r.instancias,
        )
        db.add(item)
        _auditar(db, usuario, "pasta_reformatacao", ref.id,
                 f"Reformatacao na pasta pessoal: {len(r.instancias)} cortes, a cada {pedido.intervalo_mm:g} mm, {r.faixa}.")
        db.commit()
        db.refresh(item)
        return _saida(item)
    finally:
        TRAVA.release()


# --------------------------------------------------------------------- recorte de cortes
class PedidoRecorteCortes(BaseModel):
    serie_uid: str = Field(..., max_length=64, pattern=UID_DICOM)
    # 1-based, inclusivo (como a pessoa vê os cortes na Estação: "corte 1..N")
    primeiro: int = Field(..., ge=1)
    ultimo: int = Field(..., ge=1)
    nome: str = Field("", max_length=40, pattern=r"^[\w\s.,()/+-]*$")


@router.post("/recorte-cortes", status_code=201)
def gerar_recorte_cortes(pedido: PedidoRecorteCortes, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """
    RECORTE DE CORTES (08/12/2026): salva na pasta pessoal um recorte contíguo
    [primeiro..ultimo] da série aberta (qualquer perfil). Os cortes são copiados
    fiéis (sem recálculo de pixels) para uma série nova no estudo privado do dono.
    Depois, a prancha em PDF sai pelo fluxo que já existe (GET /pasta/{id}/prancha).
    """
    if pedido.primeiro > pedido.ultimo:
        raise HTTPException(status_code=422, detail="O primeiro corte precisa vir antes do último.")
    ref = _exame_da_serie(db, pedido.serie_uid, usuario)
    _conferir_espaco(db, usuario)
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        estudo_uid, numero = _estudo_privado(db, usuario, ref)
        try:
            r = recortar_cortes(ref.orthanc_id, pedido.serie_uid, pedido.primeiro, pedido.ultimo, pedido.nome.strip(), numero, estudo_uid)
        except ValueError as erro:
            raise HTTPException(status_code=422, detail=str(erro)) from erro
        item = PastaItem(
            usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
            estudo_uid=estudo_uid, serie_uid=r.serie_uid, numero_serie=numero, tipo="recorte",
            nome=pedido.nome.strip(),
            parametros={"primeiro": r.primeiro, "ultimo": r.ultimo, "total_origem": r.total_origem, "pixel_origem_mm": r.pixel_origem_mm},
            total_imagens=len(r.instancias), bytes=r.bytes_gravados, instancias_orthanc=r.instancias,
        )
        db.add(item)
        _auditar(db, usuario, "pasta_recorte_cortes", ref.id,
                 f"Recorte na pasta pessoal: cortes {r.primeiro} a {r.ultimo} de {r.total_origem} ({len(r.instancias)} cortes).")
        db.commit()
        db.refresh(item)
        return _saida(item)
    finally:
        TRAVA.release()


# --------------------------------------------------------------------- panoramica
class PedidoPanoramicaPasta(PedidoReconstrucao):
    serie_uid: str = Field(..., max_length=64, pattern=UID_DICOM)
    nome: str = Field("", max_length=40, pattern=r"^[\w\s.,()/+-]*$")


@router.post("/panoramica", status_code=201)
def gerar_panoramica(pedido: PedidoPanoramicaPasta, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """PANORAMICA A PARTIR DO VOLUME (Estacao de trabalho, 04/12/2026): pontos
    da arcada clicados no axial -> panoramica + cortes transversais na PASTA
    pessoal (qualquer perfil que pode abrir a tomografia; so a pessoa ve)"""
    ref = _exame_da_serie(db, pedido.serie_uid, usuario)
    _conferir_espaco(db, usuario)
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        g = _geometria(ref)
        imagens = calcular_panoramica(g, pedido)
        estudo_uid, numero = _estudo_privado(db, usuario, ref)
        gravada = gravar_panoramica(g, imagens, pedido, numero, estudo_destino=estudo_uid, prefixo="RADIX - Minha")
        item = PastaItem(
            usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
            estudo_uid=estudo_uid, serie_uid=gravada.serie_panoramica_uid, numero_serie=numero, tipo="panoramica",
            nome=pedido.nome.strip(),
            parametros={
                "pontos_px": [[round(float(c), 2), round(float(r), 2)] for c, r in pedido.pontos_px],
                "espessura_mm": pedido.espessura_mm, "intervalo_mm": pedido.intervalo_mm,
                "largura_mm": pedido.largura_mm, "modo": pedido.modo, "tamanho_pixel_mm": imagens.passo, "pixel_origem_mm": g.espacamento[2],
                "serie_cortes_uid": gravada.serie_cortes_uid, "total_cortes": len(imagens.cortes),
                "rotulos": ["Panorâmica"] + [f"Corte {i}" for i in range(1, len(imagens.cortes) + 1)],
            },
            total_imagens=len(gravada.instancias), bytes=gravada.bytes_gravados, instancias_orthanc=gravada.instancias,
        )
        db.add(item)
        _auditar(db, usuario, "pasta_panoramica", ref.id,
                 f"Panoramica + {len(imagens.cortes)} cortes transversais na pasta pessoal; faixa {pedido.espessura_mm:g} mm, "
                 f"intervalo {pedido.intervalo_mm:g} mm, largura {pedido.largura_mm:g} mm, projecao {pedido.modo}, {len(pedido.pontos_px)} pontos.")
        db.commit()
        db.refresh(item)
        return _saida(item)
    finally:
        TRAVA.release()


# --------------------------------------------------------------------- rotacao do 3D
class PedidoRotacao(BaseModel):
    serie_uid: str = Field(..., max_length=64, pattern=UID_DICOM)
    nome: str = Field("", max_length=40, pattern=r"^[\w\s.,()/+-]*$")
    passo_graus: int = Field(10, ge=1, le=45)
    esquerda: int = Field(0, ge=0, le=MAX_POR_DIRECAO)
    direita: int = Field(0, ge=0, le=MAX_POR_DIRECAO)
    cima: int = Field(0, ge=0, le=MAX_POR_DIRECAO)
    baixo: int = Field(0, ge=0, le=MAX_POR_DIRECAO)
    # um rotulo por imagem, na ordem (ex.: "Esquerda 20°")
    rotulos: list[str] = Field(..., min_length=1, max_length=4 * MAX_POR_DIRECAO + 1)
    predefinicao: Literal["osso", "dentes", "pele", "viasAereas", "mip"] = "osso"


def _ler_png(arquivo: UploadFile) -> np.ndarray:
    dados = arquivo.file.read(MAX_PNG_BYTES + 1)
    if len(dados) > MAX_PNG_BYTES:
        raise HTTPException(status_code=413, detail="Imagem grande demais (máximo 4 MB cada).")
    if not dados.startswith(ASSINATURA_PNG):
        raise HTTPException(status_code=422, detail="As imagens da rotação precisam ser PNG.")
    try:
        with Image.open(io.BytesIO(dados)) as img:
            if max(img.size) > MAX_LADO_PNG:
                raise HTTPException(status_code=422, detail=f"Imagem maior que {MAX_LADO_PNG} pixels por lado.")
            return np.asarray(img.convert("RGB"))
    except HTTPException:
        raise
    except Exception as erro:  # PNG corrompido
        raise HTTPException(status_code=422, detail="Imagem PNG inválida.") from erro


@router.post("/rotacao", status_code=201)
def gerar_rotacao(
    dados: str = Form(..., max_length=20000),
    imagens: list[UploadFile] = File(..., max_length=4 * MAX_POR_DIRECAO + 1),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    try:
        pedido = PedidoRotacao.model_validate(json.loads(dados))
    except (ValueError, ValidationError) as erro:
        raise HTTPException(status_code=422, detail="Dados da rotação inválidos.") from erro
    total = pedido.esquerda + pedido.direita + pedido.cima + pedido.baixo + 1
    if total < 2:
        raise HTTPException(status_code=422, detail="Escolha pelo menos uma imagem para algum lado.")
    if len(imagens) != total or len(pedido.rotulos) != total:
        raise HTTPException(status_code=422, detail=f"Eram esperadas {total} imagens (uma por ângulo, mais a de frente).")
    ref = _exame_da_serie(db, pedido.serie_uid, usuario)
    _conferir_espaco(db, usuario)
    pixels = [_ler_png(a) for a in imagens]
    g = _geometria(ref)
    estudo_uid, numero = _estudo_privado(db, usuario, ref)
    serie_uid = generate_uid()
    nome = pedido.nome.strip()
    descricao = f"RADIX - Rotação 3D {nome}".strip() if nome else "RADIX - Rotação 3D"
    derivacao = (
        f"Aquisicao em rotacao do 3D (Estacao de trabalho, Radix Imago) da serie {g.primeiro.SeriesInstanceUID}: "
        f"passo {pedido.passo_graus} graus; esquerda {pedido.esquerda}, direita {pedido.direita}, "
        f"cima {pedido.cima}, baixo {pedido.baixo}; predefinicao {pedido.predefinicao}. Imagens renderizadas na tela."
    )
    enviados: list[str] = []
    total_bytes = 0
    try:
        for i, (img, rotulo) in enumerate(zip(pixels, pedido.rotulos, strict=True)):
            conteudo = gerar_instancia_colorida(g.primeiro, img, serie_uid, numero, descricao, i + 1, derivacao,
                                                rotulo[:64], estudo_uid)
            total_bytes += len(conteudo)
            enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
    except Exception:
        for ident in enviados:  # nao deixa meia serie para tras
            try:
                orthanc_client.excluir_instancia(ident)
            except Exception:  # noqa: S110 - limpeza best effort
                pass
        raise
    item = PastaItem(
        usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
        estudo_uid=estudo_uid, serie_uid=serie_uid, numero_serie=numero, tipo="rotacao3d", nome=nome,
        parametros={"passo_graus": pedido.passo_graus, "esquerda": pedido.esquerda, "direita": pedido.direita,
                    "cima": pedido.cima, "baixo": pedido.baixo, "predefinicao": pedido.predefinicao,
                    "rotulos": [r[:64] for r in pedido.rotulos]},
        total_imagens=len(enviados), bytes=total_bytes, instancias_orthanc=enviados,
    )
    db.add(item)
    _auditar(db, usuario, "pasta_rotacao3d", ref.id,
             f"Aquisicao em rotacao do 3D na pasta pessoal: {len(enviados)} imagens, passo {pedido.passo_graus} graus.")
    db.commit()
    db.refresh(item)
    return _saida(item)


# --------------------------------------------------------------------- angulos do 3D escolhidos
class PedidoAngulos3d(BaseModel):
    serie_uid: str = Field(..., max_length=64, pattern=UID_DICOM)
    # os momentos (angulos capturados) escolhidos, na ordem desejada
    momento_ids: list[int] = Field(..., min_length=1, max_length=4 * MAX_POR_DIRECAO + 1)
    nome: str = Field("", max_length=40, pattern=r"^[\w\s.,()/+-]*$")


@router.post("/angulos-3d", status_code=201)
def gerar_angulos_3d(pedido: PedidoAngulos3d, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """
    ANGULOS DO 3D ESCOLHIDOS (09/12/2026, Fase 3): salva na pasta pessoal os
    angulos que a pessoa escolheu (os "momentos" capturados na Estacao), como
    uma serie de imagens DICOM Secondary Capture coloridas no estudo privado do
    dono. Diferente de /rotacao (volta automatica), aqui sao os angulos a dedo.
    A imagem ja esta salva como momento, entao nao ha reenvio. A prancha em PDF
    sai depois pela Minha pasta (fluxo que ja existe).
    """
    # import local: momentos_router importa deste modulo (evita ciclo no topo)
    from app.modules.momentos_router import momentos_para_prancha
    ref = _exame_da_serie(db, pedido.serie_uid, usuario)
    _conferir_espaco(db, usuario)
    momentos = momentos_para_prancha(db, usuario, pedido.momento_ids)
    if not momentos:
        raise HTTPException(status_code=404, detail="Nenhum momento encontrado para salvar.")
    g = _geometria(ref)
    estudo_uid, numero = _estudo_privado(db, usuario, ref)
    serie_uid = generate_uid()
    nome = pedido.nome.strip()
    descricao = f"RADIX - Angulos do 3D {nome}".strip() if nome else "RADIX - Angulos do 3D"
    derivacao = (
        f"Angulos do 3D escolhidos (Estacao de trabalho, Radix Imago) da serie "
        f"{g.primeiro.SeriesInstanceUID}: {len(momentos)} imagens renderizadas na tela, selecionadas pela pessoa."
    )
    enviados: list[str] = []
    total_bytes = 0
    try:
        for i, m in enumerate(momentos):
            with Image.open(io.BytesIO(m.imagem_png)) as img:
                pixels = np.asarray(img.convert("RGB"))
            rotulo = (m.estrutura or m.descricao or f"Angulo {i + 1}")[:64]
            conteudo = gerar_instancia_colorida(g.primeiro, pixels, serie_uid, numero, descricao, i + 1, derivacao,
                                                rotulo, estudo_uid)
            total_bytes += len(conteudo)
            enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
    except Exception:
        for ident in enviados:  # nao deixa meia serie para tras
            try:
                orthanc_client.excluir_instancia(ident)
            except Exception:  # noqa: S110 - limpeza best effort
                pass
        raise
    item = PastaItem(
        usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
        estudo_uid=estudo_uid, serie_uid=serie_uid, numero_serie=numero, tipo="angulo3d", nome=nome,
        parametros={"momentos": len(momentos)},
        total_imagens=len(enviados), bytes=total_bytes, instancias_orthanc=enviados,
    )
    db.add(item)
    _auditar(db, usuario, "pasta_angulos_3d", ref.id,
             f"Angulos do 3D escolhidos salvos na pasta pessoal: {len(enviados)} imagens.")
    db.commit()
    db.refresh(item)
    return _saida(item)


# --------------------------------------------------------------------- filme (Grupo E, 13/12/2026)
@router.get("/filme")
def filme_da_pasta(
    item: list[int] = Query(..., description="IDs dos itens da pasta que entram no filme"),
    colunas: int = Query(..., ge=1, le=4),
    linhas: int = Query(..., ge=1, le=5),
    titulo: str | None = Query(None, max_length=90),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """FILME DE IMPRESSÃO (Grupo E): monta as imagens dos itens ESCOLHIDOS num
    layout colunas x linhas (1x1, 1x2, 2x1, 2x2, 2x3, 3x3, 3x4, 4x5) e devolve
    o PDF. Só do dono dos itens. Reusa o motor da prancha (prancha_cortes)."""
    from app.modules.calibracao import escala_da_origem
    from app.modules.prancha_cortes import LAYOUTS_FILME, MAX_CORTES_PRANCHA, corte_do_dicom, filme_em_pdf

    if (colunas, linhas) not in LAYOUTS_FILME:
        raise HTTPException(status_code=422, detail="Layout de filme não suportado.")
    if not item:
        raise HTTPException(status_code=422, detail="Escolha ao menos um item para o filme.")
    cortes = []
    for item_id in item:
        it = _item_do_dono(db, item_id, usuario)  # 404 se não for do dono
        calibrado = escala_da_origem(db, db.get(OrthancReference, it.orthanc_reference_id), it)
        for ident in list(it.instancias_orthanc):
            if len(cortes) >= MAX_CORTES_PRANCHA:
                break
            try:
                cortes.append(replace(corte_do_dicom(orthanc_client.obter_arquivo_instancia(ident)), calibrado=calibrado))
            except Exception:  # noqa: BLE001 - imagem ilegível: o filme sai sem ela
                continue
    if not cortes:
        raise HTTPException(status_code=502, detail="Não foi possível ler as imagens escolhidas.")
    titulo_final = (titulo or f"Filme · {len(cortes)} imagens")[:90]
    pdf = filme_em_pdf(cortes, titulo_final, colunas, linhas)
    db.add(AuditLog(usuario_id=usuario.id, acao="pasta_filme", entidade="pasta_item", entidade_id=item[0],
                    resultado="sucesso",
                    detalhes=f"Filme de impressão {colunas}x{linhas}: {len(cortes)} imagens de {len(item)} itens."))
    db.commit()
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": disposicao_de_arquivo("radix-filme.pdf", baixar=True)})


# ----------------------------------------------- salvar o filme como imagem (Grupo E, Fase 3)
class PedidoFilmeSalvar(BaseModel):
    serie_uid: str = Field(..., max_length=64, pattern=UID_DICOM)
    nome: str = Field("", max_length=40, pattern=r"^[\w\s.,()/+-]*$")
    colunas: int = Field(..., ge=1, le=4)
    linhas: int = Field(..., ge=1, le=5)
    # os itens que entraram no filme, só para rastreabilidade (auditoria)
    itens: list[int] = Field(..., min_length=1, max_length=200)


@router.post("/filme/salvar", status_code=201)
def salvar_filme(
    dados: str = Form(..., max_length=20000),
    imagem: UploadFile = File(...),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """SALVAR O FILME COMO IMAGEM (Grupo E, Fase 3): recebe a grade do filme já
    montada na tela (um PNG) e guarda em Minhas imagens como uma imagem
    (tipo "filme"), que abre no visualizador, serve aos modos do Radix e pode ser
    compartilhada pelo fluxo de imagem que já existe. Mesmo caminho de
    armazenamento da rotação 3D (imagem feita na tela -> instância no Orthanc)."""
    from app.modules.prancha_cortes import LAYOUTS_FILME

    try:
        pedido = PedidoFilmeSalvar.model_validate(json.loads(dados))
    except (ValueError, ValidationError) as erro:
        raise HTTPException(status_code=422, detail="Dados do filme inválidos.") from erro
    if (pedido.colunas, pedido.linhas) not in LAYOUTS_FILME:
        raise HTTPException(status_code=422, detail="Layout de filme não suportado.")
    ref = _exame_da_serie(db, pedido.serie_uid, usuario)
    _conferir_espaco(db, usuario)
    for item_id in pedido.itens:  # confere que cada item é do dono (404 se não for)
        _item_do_dono(db, item_id, usuario)
    pixels = _ler_png(imagem)
    g = _geometria(ref)
    estudo_uid, numero = _estudo_privado(db, usuario, ref)
    serie_uid = generate_uid()
    nome = pedido.nome.strip()
    descricao = f"RADIX - Filme {nome}".strip() if nome else "RADIX - Filme de impressão"
    derivacao = (
        f"Filme de impressao (Estacao de trabalho, Radix Imago) layout {pedido.colunas}x{pedido.linhas} "
        f"a partir de {len(pedido.itens)} item(ns) da pasta. Grade montada na tela."
    )
    conteudo = gerar_instancia_colorida(g.primeiro, pixels, serie_uid, numero, descricao, 1, derivacao,
                                        "Filme", estudo_uid)
    ident = orthanc_client.enviar_instancia(conteudo)["ID"]
    try:
        item = PastaItem(
            usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
            estudo_uid=estudo_uid, serie_uid=serie_uid, numero_serie=numero, tipo="filme", nome=nome,
            parametros={"colunas": pedido.colunas, "linhas": pedido.linhas, "itens": list(pedido.itens),
                        "rotulos": ["Filme"]},
            total_imagens=1, bytes=len(conteudo), instancias_orthanc=[ident],
        )
        db.add(item)
        _auditar(db, usuario, "pasta_filme_salvo", ref.id,
                 f"Filme salvo em Minhas imagens: layout {pedido.colunas}x{pedido.linhas}, {len(pedido.itens)} item(ns).")
        db.commit()
    except Exception:  # não deixa instância órfã no Orthanc se o banco falhar
        try:
            orthanc_client.excluir_instancia(ident)
        except Exception:  # noqa: S110 - limpeza best effort
            pass
        raise
    db.refresh(item)
    return _saida(item)


# --------------------------------------------------------------------- ver, baixar, apagar
@router.get("/{item_id}/imagem/{n}")
def imagem_do_item(item_id: int, n: int = Path(..., ge=1, le=10000), usuario: User = Depends(obter_usuario_atual),
                   db: Session = Depends(get_db)):
    item = _item_do_dono(db, item_id, usuario)
    if n > len(item.instancias_orthanc):
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    png = orthanc_client.obter_preview_instancia(item.instancias_orthanc[n - 1])
    return Response(content=png, media_type="image/png", headers={
        "Cache-Control": "private, max-age=300",
        "Content-Disposition": disposicao_de_arquivo(f"pasta-{item.id}-{n:03d}.png")})


@router.get("/{item_id}/zip")
def zip_do_item(item_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    item = _item_do_dono(db, item_id, usuario)
    saida = io.BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as z:
        for n, ident in enumerate(item.instancias_orthanc, start=1):
            z.writestr(f"imagem_{n:03d}.png", orthanc_client.obter_preview_instancia(ident))
    db.add(AuditLog(usuario_id=usuario.id, acao="pasta_item_baixado", entidade="pasta_item", entidade_id=item.id,
                    resultado="sucesso", detalhes=f"{len(item.instancias_orthanc)} imagens em ZIP (PNG)."))
    db.commit()
    nome = f"radix-pasta-{item.tipo}-{item.id}.zip"
    return Response(content=saida.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": disposicao_de_arquivo(nome, baixar=True)})


NOMES_TIPO = {"reformatacao": "Reformatação", "panoramica": "Panorâmica e cortes transversais", "rotacao": "Rotação 3D", "recorte": "Recorte de cortes", "angulo3d": "Ângulos do 3D"}


@router.get("/{item_id}/prancha")
def prancha_do_item(item_id: int, por_folha: int = Query(12, ge=6, le=20), usuario: User = Depends(obter_usuario_atual),
                    db: Session = Depends(get_db)):
    """PRANCHA DE CORTES (05/12/2026, Onda 3): folha A4 com os cortes numerados,
    legenda e regua de 10 mm (app/modules/prancha_cortes.py)."""
    from app.modules.calibracao import escala_da_origem
    from app.modules.prancha_cortes import GRADES, MAX_CORTES_PRANCHA, corte_do_dicom, prancha_em_pdf

    if por_folha not in GRADES:
        raise HTTPException(status_code=422, detail="Escolha 6, 12 ou 20 cortes por folha.")
    item = _item_do_dono(db, item_id, usuario)
    ids = list(item.instancias_orthanc)[:MAX_CORTES_PRANCHA]
    calibrado = escala_da_origem(db, db.get(OrthancReference, item.orthanc_reference_id), item)
    cortes = []
    for ident in ids:
        try:
            cortes.append(replace(corte_do_dicom(orthanc_client.obter_arquivo_instancia(ident)), calibrado=calibrado))
        except Exception as erro:  # noqa: BLE001 - corte ilegivel: a prancha sai sem ele
            if not cortes and ident == ids[-1]:
                raise HTTPException(status_code=502, detail="Não foi possível ler os cortes desta série.") from erro
    if not cortes:
        raise HTTPException(status_code=502, detail="Não foi possível ler os cortes desta série.")
    titulo = f"{NOMES_TIPO.get(item.tipo, item.tipo)}{' · ' + item.nome if item.nome else ''} · série {item.numero_serie}"
    pdf = prancha_em_pdf(cortes, titulo, por_folha)
    db.add(AuditLog(usuario_id=usuario.id, acao="pasta_prancha_cortes", entidade="pasta_item", entidade_id=item.id,
                    resultado="sucesso", detalhes=f"Prancha de cortes em PDF: {len(cortes)} cortes, {por_folha} por folha."))
    db.commit()
    return Response(content=pdf, media_type="application/pdf", headers={
        "Content-Disposition": disposicao_de_arquivo(f"radix-prancha-cortes-{item.id}.pdf", baixar=True)})


@router.delete("/{item_id}")
def apagar_item(item_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    item = _item_do_dono(db, item_id, usuario)
    ref_id, tipo, total = item.orthanc_reference_id, item.tipo, item.total_imagens
    _, falhas = apagar_itens(db, [item])
    _auditar(db, usuario, "pasta_item_apagado", ref_id,
             f"Item da pasta pessoal apagado ({tipo}, {total} imagens"
             + (f"; {falhas} ja nao estavam no Orthanc" if falhas else "") + ").")
    db.commit()
    return {"mensagem": "Item apagado da sua pasta."}
