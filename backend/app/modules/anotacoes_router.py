"""
Rotas de "Anotacoes" - notas pessoais de estudo que qualquer usuario pode
criar numa imagem, com cor/tamanho/negrito/italico escolhidos por ele.

Autoatendimento (mesmo padrao de saved_images_router.py): sempre em cima
do proprio usuario logado, nunca mostra nem deixa mexer na anotacao de
outro usuario.

Endpoints:
- GET    /annotations/{curation_id}   -> lista as anotacoes do usuario logado numa imagem
- POST   /annotations/{curation_id}   -> cria uma anotacao nova
- PUT    /annotations/{annotation_id} -> edita uma anotacao (texto e/ou estilo/posicao)
- DELETE /annotations/{annotation_id} -> remove uma anotacao
"""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.users import User
from app.modules.curations import Curation
from app.modules.anotacoes import AnotacaoImagem

router = APIRouter(prefix="/annotations", tags=["Anotacoes"])


class GeometriaForma(BaseModel):
    """Forma pessoal desenhada sobre a imagem - MESMO formato de Marcacao
    (curation/schemas.py), coords relativas (0-1): oval/retangulo usam
    x,y,largura,altura; seta usa x1,y1 (cauda) + x2,y2 (ponta). `angulo`
    gira a forma (opcional)."""

    tipo: Literal["oval", "retangulo", "seta"]
    x: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    y: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    largura: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    altura: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    x1: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    y1: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    x2: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    y2: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    angulo: Optional[float] = None
    # RDX-330: em tomografia, a forma vale so no corte em que foi feita, como
    # na marcacao do curador. Sem os dois, vale na imagem inteira.
    plano: Optional[Literal["axial", "sagital", "coronal"]] = None
    corte: Optional[int] = Field(default=None, ge=0, le=100000)

    @model_validator(mode="after")
    def _coerente(self):
        """Cada forma precisa das proprias coordenadas (OWASP ASVS 2.2.3):
        uma 'seta' sem ponta ou um 'oval' sem tamanho nao sao validos."""
        exigidas = ("x1", "y1", "x2", "y2") if self.tipo == "seta" else ("x", "y", "largura", "altura")
        faltando = [c for c in exigidas if getattr(self, c) is None]
        if faltando:
            raise ValueError(f"{self.tipo} precisa de {', '.join(exigidas)}")
        if (self.plano is None) != (self.corte is None):
            raise ValueError("Marcação de tomografia precisa do plano e do número do corte.")
        return self


class AnotacaoCreate(BaseModel):
    # texto agora e OPCIONAL: uma marcacao por forma pode nao ter texto. Uma
    # nota de texto (legado) ainda exige texto (ver validador abaixo).
    texto: Optional[str] = Field(default=None, max_length=2000)
    cor: str = Field(default="#facc15", max_length=20)
    tamanho_fonte: int = Field(default=14, ge=10, le=48)
    negrito: bool = False
    italico: bool = False
    pos_x: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    pos_y: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    # Ponto pra onde a seta aponta - so vem preenchido se o usuario clicou
    # E arrastou ao criar a nota. Se None, a nota nao tem seta.
    alvo_x: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    alvo_y: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    # Se True, a nota fica sempre visivel na imagem (nao so um marcador
    # pequeno que precisa ser clicado).
    fixada: bool = False
    # MARCACAO PESSOAL POR FORMA (16/12/2026): forma + geometria. NULL = nota
    # de texto. O descritor oficial (DeCS) e so APOIO, opcional.
    forma: Optional[Literal["oval", "retangulo", "seta"]] = None
    geometria: Optional[GeometriaForma] = None
    descritor_codigo: Optional[str] = Field(default=None, max_length=50)
    descritor_rotulo: Optional[str] = Field(default=None, max_length=300)

    @model_validator(mode="after")
    def _forma_ou_texto(self):
        if self.forma is not None:
            if self.geometria is None:
                raise ValueError("marcação por forma precisa de geometria")
            if self.geometria.tipo != self.forma:
                raise ValueError("forma e geometria.tipo devem coincidir")
        elif not (self.texto and self.texto.strip()):
            raise ValueError("nota de texto precisa de texto")
        return self


class AnotacaoUpdate(BaseModel):
    # Tudo opcional: o frontend sempre manda o objeto inteiro reenviado,
    # mas a API aceita atualizacao parcial tambem, sem quebrar se um dia
    # mudar isso.
    texto: Optional[str] = Field(default=None, min_length=1, max_length=2000)
    cor: Optional[str] = Field(default=None, max_length=20)
    tamanho_fonte: Optional[int] = Field(default=None, ge=10, le=48)
    negrito: Optional[bool] = None
    italico: Optional[bool] = None
    pos_x: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    pos_y: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    alvo_x: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    alvo_y: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    fixada: Optional[bool] = None
    forma: Optional[Literal["oval", "retangulo", "seta"]] = None
    geometria: Optional[GeometriaForma] = None
    descritor_codigo: Optional[str] = Field(default=None, max_length=50)
    descritor_rotulo: Optional[str] = Field(default=None, max_length=300)


def _serializar(anotacao: AnotacaoImagem) -> dict:
    return {
        "id": anotacao.id,
        "curation_id": anotacao.curation_id,
        "texto": anotacao.texto,
        "cor": anotacao.cor,
        "tamanho_fonte": anotacao.tamanho_fonte,
        "negrito": anotacao.negrito,
        "italico": anotacao.italico,
        "pos_x": anotacao.pos_x,
        "pos_y": anotacao.pos_y,
        "alvo_x": anotacao.alvo_x,
        "alvo_y": anotacao.alvo_y,
        "fixada": anotacao.fixada,
        "forma": anotacao.forma,
        "geometria": anotacao.geometria,
        "descritor_codigo": anotacao.descritor_codigo,
        "descritor_rotulo": anotacao.descritor_rotulo,
        "criado_em": anotacao.criado_em.isoformat() if anotacao.criado_em else None,
        "atualizado_em": anotacao.atualizado_em.isoformat() if anotacao.atualizado_em else None,
    }


@router.get("/{curation_id}")
def listar_anotacoes(
    curation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Lista as anotacoes do usuario logado numa imagem especifica."""
    anotacoes = (
        db.query(AnotacaoImagem)
        .filter(
            AnotacaoImagem.curation_id == curation_id,
            AnotacaoImagem.usuario_id == usuario.id,
        )
        .order_by(AnotacaoImagem.criado_em)
        .all()
    )
    return {"itens": [_serializar(a) for a in anotacoes]}


@router.post("/{curation_id}")
def criar_anotacao(
    curation_id: int,
    dados: AnotacaoCreate,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Cria uma anotacao nova (nota pessoal de estudo) numa imagem."""
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    if not ficha:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")

    anotacao = AnotacaoImagem(
        curation_id=curation_id,
        usuario_id=usuario.id,
        texto=(dados.texto.strip() if dados.texto else None),
        cor=dados.cor,
        tamanho_fonte=dados.tamanho_fonte,
        negrito=dados.negrito,
        italico=dados.italico,
        pos_x=dados.pos_x,
        pos_y=dados.pos_y,
        alvo_x=dados.alvo_x,
        alvo_y=dados.alvo_y,
        fixada=dados.fixada,
        forma=dados.forma,
        geometria=(dados.geometria.model_dump() if dados.geometria else None),
        descritor_codigo=dados.descritor_codigo,
        descritor_rotulo=dados.descritor_rotulo,
    )
    db.add(anotacao)
    db.commit()
    db.refresh(anotacao)
    return _serializar(anotacao)


@router.put("/{annotation_id}")
def editar_anotacao(
    annotation_id: int,
    dados: AnotacaoUpdate,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Edita uma anotacao - so o proprio autor pode editar a dele."""
    anotacao = (
        db.query(AnotacaoImagem)
        .filter(AnotacaoImagem.id == annotation_id, AnotacaoImagem.usuario_id == usuario.id)
        .first()
    )
    if not anotacao:
        raise HTTPException(status_code=404, detail="Anotação não encontrada.")

    if dados.texto is not None:
        anotacao.texto = dados.texto.strip()
    if dados.cor is not None:
        anotacao.cor = dados.cor
    if dados.tamanho_fonte is not None:
        anotacao.tamanho_fonte = dados.tamanho_fonte
    if dados.negrito is not None:
        anotacao.negrito = dados.negrito
    if dados.italico is not None:
        anotacao.italico = dados.italico
    if dados.pos_x is not None:
        anotacao.pos_x = dados.pos_x
    if dados.pos_y is not None:
        anotacao.pos_y = dados.pos_y
    # alvo_x/alvo_y sao sempre sobrescritos (mesmo com None), diferente dos
    # campos acima: o usuario pode querer REMOVER a seta (o "Remover seta"
    # do frontend manda null de proposito). Como o frontend sempre reenvia
    # o estado completo da nota a cada salvamento, isso e seguro.
    anotacao.alvo_x = dados.alvo_x
    anotacao.alvo_y = dados.alvo_y
    if dados.fixada is not None:
        anotacao.fixada = dados.fixada
    if dados.forma is not None:
        anotacao.forma = dados.forma
    if dados.geometria is not None:
        anotacao.geometria = dados.geometria.model_dump()
    # descritor de APOIO: sobrescreve sempre (o frontend reenvia o estado
    # completo), o que permite remover o descritor mandando null - igual ao alvo
    anotacao.descritor_codigo = dados.descritor_codigo
    anotacao.descritor_rotulo = dados.descritor_rotulo

    db.commit()
    db.refresh(anotacao)
    return _serializar(anotacao)


@router.delete("/{annotation_id}")
def remover_anotacao(
    annotation_id: int,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Remove uma anotacao - so o proprio autor pode remover a dele."""
    anotacao = (
        db.query(AnotacaoImagem)
        .filter(AnotacaoImagem.id == annotation_id, AnotacaoImagem.usuario_id == usuario.id)
        .first()
    )
    if not anotacao:
        raise HTTPException(status_code=404, detail="Anotação não encontrada.")

    db.delete(anotacao)
    db.commit()
    return {"mensagem": "Anotação removida."}
