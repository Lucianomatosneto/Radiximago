"""
PINTURA PESSOAL DE ESTRUTURAS — rotas (20/12/2026, revisão da D16).

Camada PESSOAL: qualquer perfil que pode ABRIR a imagem pinta estruturas para
uso próprio (privadas por dono). Diferente da curadoria (só curador/admin, camada
oficial que todos veem). Reaproveita os schemas e a sanitização da curadoria.

- GET    /segmentacoes-pessoais/ficha/{id}  -> as MINHAS pinturas desta imagem
- POST   /segmentacoes-pessoais/ficha/{id}  -> cria uma pintura minha
- PATCH  /segmentacoes-pessoais/{id}        -> altera uma pintura MINHA
- DELETE /segmentacoes-pessoais/{id}        -> apaga uma pintura MINHA

Segurança/LGPD: só o DONO vê/edita/apaga (outro recebe 404, sem revelar que
existe). A imagem precisa estar visível para quem pinta (_pode_ver). Cada ação
é auditada. A imagem original nunca é alterada (máscara = papel vegetal).
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.curation.common import _registrar_auditoria
from app.modules.planos import PLANO_PAGO, exigir_plano_minimo
from app.modules.segmentacoes import (
    MAX_CORTES_PINTADOS_POR_FICHA,
    MAX_SEGMENTACOES_POR_FICHA,
    MascaraInvalida,
    SegmentacaoCuradoria,
    mascara_para_exibir,
    pixels_pintados,
    sanitizar_mascara,
)
from app.modules.segmentacoes_pessoais import (
    MAX_CORTES_PESSOAIS_POR_FICHA,
    MAX_SEGMENTACOES_PESSOAIS_POR_FICHA,
    SegmentacaoPessoal,
    minhas_neste_exame,
)
from app.modules.segmentacoes_router import (
    SegmentacaoAlteracao,
    SegmentacaoEntrada,
    _exigir_pintor,
    _ficha,
    _pode_ver,
    conferir_versao,
)
from app.modules.segmentacoes_versoes import guardar_versao, listar_versoes
from app.modules.users import User

router = APIRouter(prefix="/segmentacoes-pessoais", tags=["Pintura pessoal de estruturas"])


def _sanitizar(texto: str) -> tuple[bytes, int, int]:
    try:
        return sanitizar_mascara(texto)
    except MascaraInvalida as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro


def _saida(s: SegmentacaoPessoal, ficha_id: int | None = None) -> dict:
    return {
        "id": s.id,
        "curation_id": ficha_id or s.curation_id,
        "nome": s.nome,
        "dente": s.dente,
        "cor": s.cor,
        "largura": s.largura,
        "altura": s.altura,
        "mascara": mascara_para_exibir(s.mascara),
        "plano": s.plano,
        "corte": s.corte,
        "limiar_min": s.limiar_min,
        "limiar_max": s.limiar_max,
        "pessoal": True,
        "atualizado_em": s.atualizado_em.isoformat() if s.atualizado_em else None,
    }


@router.get("/ficha/{curation_id}")
def listar(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    itens = (
        db.query(SegmentacaoPessoal)
        .filter(minhas_neste_exame(ficha, usuario.id))
        .order_by(SegmentacaoPessoal.id)
        .all()
    )
    return {"curation_id": ficha.id, "itens": [_saida(s, ficha.id) for s in itens]}


@router.post("/ficha/{curation_id}", status_code=201)
def criar(
    curation_id: int,
    dados: SegmentacaoEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    # 21/12/2026: o paint (mesmo pessoal) faz parte do plano Pago (equipe isenta).
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    na_tc = dados.plano is not None
    total = (
        db.query(SegmentacaoPessoal)
        .filter(
            minhas_neste_exame(ficha, usuario.id),
            SegmentacaoPessoal.plano.isnot(None) if na_tc else SegmentacaoPessoal.plano.is_(None),
        )
        .count()
    )
    limite = MAX_CORTES_PESSOAIS_POR_FICHA if na_tc else MAX_SEGMENTACOES_PESSOAIS_POR_FICHA
    if total >= limite:
        raise HTTPException(
            status_code=422,
            detail=f"Limite de {limite} cortes pintados por tomografia." if na_tc else f"Limite de {limite} estruturas por imagem.",
        )
    png, largura, altura = _sanitizar(dados.mascara)
    nova = SegmentacaoPessoal(
        usuario_id=usuario.id, curation_id=ficha.id, orthanc_reference_id=ficha.orthanc_reference_id,
        series_instance_uid=ficha.orthanc_reference.series_instance_uid,
        nome=dados.nome.strip(), dente=dados.dente, cor=dados.cor,
        mascara=png, largura=largura, altura=altura, plano=dados.plano, corte=dados.corte,
        limiar_min=dados.limiar_min, limiar_max=dados.limiar_max,
    )
    db.add(nova)
    db.flush()
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_criada", ficha.id, "sucesso",
        f"Pintura pessoal '{nova.nome}' (id {nova.id}) criada; {pixels_pintados(png)} pixels em {largura}x{altura}"
        + (f" no corte {nova.corte} do plano {nova.plano}." if na_tc else "."),
    )
    db.commit()
    db.refresh(nova)
    return _saida(nova)


def _minha(db: Session, segmentacao_id: int, usuario: User) -> SegmentacaoPessoal:
    s = db.query(SegmentacaoPessoal).filter(SegmentacaoPessoal.id == segmentacao_id).first()
    if not s or s.usuario_id != usuario.id:
        # 404 (nao revela que existe de outra pessoa)
        raise HTTPException(status_code=404, detail="Pintura não encontrada.")
    return s


@router.patch("/{segmentacao_id}")
def alterar(
    segmentacao_id: int,
    dados: SegmentacaoAlteracao,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    s = _minha(db, segmentacao_id, usuario)
    conferir_versao(db, s, dados.versao_esperada)
    mudou = []
    if dados.nome is not None and dados.nome.strip() != s.nome:
        s.nome = dados.nome.strip()
        mudou.append("nome")
    if dados.sem_dente and s.dente is not None:
        s.dente = None
        mudou.append("dente")
    elif dados.dente is not None and dados.dente != s.dente:
        s.dente = dados.dente
        mudou.append("dente")
    if dados.cor is not None and dados.cor != s.cor:
        s.cor = dados.cor
        mudou.append("cor")
    if dados.mascara is not None:
        png, largura, altura = _sanitizar(dados.mascara)
        guardar_versao(db, s, png)
        s.mascara, s.largura, s.altura = png, largura, altura
        mudou.append(f"pintura ({pixels_pintados(png)} pixels)")
    if dados.sem_limiar:
        if s.limiar_min is not None or s.limiar_max is not None:
            s.limiar_min, s.limiar_max = None, None
            mudou.append("limiar removido")
    else:
        if dados.limiar_min is not None and dados.limiar_min != s.limiar_min:
            s.limiar_min = dados.limiar_min
            mudou.append("limiar_min")
        if dados.limiar_max is not None and dados.limiar_max != s.limiar_max:
            s.limiar_max = dados.limiar_max
            mudou.append("limiar_max")
    if mudou:
        _registrar_auditoria(
            db, usuario.id, "segmentacao_pessoal_alterada", s.curation_id, "sucesso",
            f"Pintura pessoal '{s.nome}' (id {s.id}) alterada: {', '.join(mudou)}.",
        )
        db.commit()
        db.refresh(s)
    return _saida(s)


@router.get("/{segmentacao_id}/versoes")
def versoes(segmentacao_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """RDX-035: como esta pintura estava antes. So o dono ve."""
    return {"itens": listar_versoes(db, _minha(db, segmentacao_id, usuario))}


@router.delete("/{segmentacao_id}")
def apagar(segmentacao_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    s = _minha(db, segmentacao_id, usuario)
    curation_id, nome, ident = s.curation_id, s.nome, s.id
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_apagada", curation_id, "sucesso",
        f"Pintura pessoal '{nome}' (id {ident}) apagada.",
    )
    db.delete(s)
    db.commit()
    return {"ok": True}


class PedidoPublicar(BaseModel):
    nome: str = Field(..., min_length=1, max_length=60)


@router.post("/ficha/{curation_id}/publicar", status_code=201)
def publicar(
    curation_id: int,
    pedido: PedidoPublicar,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    PUBLICAR NO ACERVO (20/12/2026, revisão da D16): o CURADOR promove a PRÓPRIA
    pintura pessoal para a camada OFICIAL (de ensino, que todos veem). Copia (não
    move): a cópia pessoal do autor é mantida. Só curador/admin (_exigir_pintor,
    403 para os demais). Respeita os limites da camada oficial. Auditado.
    """
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)  # só curador/admin
    alvo = pedido.nome.strip().lower()
    minhas = (
        db.query(SegmentacaoPessoal)
        .filter(
            minhas_neste_exame(ficha, usuario.id),
            func.lower(func.trim(SegmentacaoPessoal.nome)) == alvo,
        )
        .order_by(SegmentacaoPessoal.id)
        .all()
    )
    if not minhas:
        raise HTTPException(status_code=404, detail="Você não tem essa pintura pessoal nesta imagem.")
    # respeita os limites da camada OFICIAL (radiografia x tomografia)
    na_tc = minhas[0].plano is not None
    ja_oficiais = (
        db.query(SegmentacaoCuradoria)
        .filter(
            SegmentacaoCuradoria.curation_id == ficha.id,
            SegmentacaoCuradoria.plano.isnot(None) if na_tc else SegmentacaoCuradoria.plano.is_(None),
        )
        .count()
    )
    limite = MAX_CORTES_PINTADOS_POR_FICHA if na_tc else MAX_SEGMENTACOES_POR_FICHA
    if ja_oficiais + len(minhas) > limite:
        raise HTTPException(
            status_code=422,
            detail=f"Publicar excede o limite de {limite} cortes pintados por tomografia." if na_tc else f"Publicar excede o limite de {limite} estruturas por imagem.",
        )
    nome_oficial = minhas[0].nome
    for s in minhas:
        db.add(SegmentacaoCuradoria(
            curation_id=ficha.id, nome=s.nome, dente=s.dente, cor=s.cor,
            mascara=s.mascara, largura=s.largura, altura=s.altura, criado_por_id=usuario.id,
            plano=s.plano, corte=s.corte,
        ))
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_publicada", ficha.id, "sucesso",
        f"Pintura pessoal '{nome_oficial}' publicada no acervo oficial ({len(minhas)} "
        + ("cortes de tomografia)." if na_tc else "estrutura(s))."),
    )
    db.commit()
    return {"curation_id": ficha.id, "nome": nome_oficial, "publicadas": len(minhas)}
