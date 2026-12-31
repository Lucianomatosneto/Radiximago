"""
LINHA ESCUDO - rotas (RDX-166). A regra e a conta estao em segmentacoes_escudo.py.

  GET    /segmentacoes/ficha/{id}/escudos?pessoal=        -> as linhas do exame
  PUT    /segmentacoes/ficha/{id}/escudo                  -> desenha, corrige, liga ou desliga
  DELETE /segmentacoes/ficha/{id}/escudo?nome=&pessoal=   -> apaga a linha (a pintura fica)
  GET    /segmentacoes/ficha/{id}/escudo/fora?nome=       -> quanto da pintura esta fora dela
  POST   /segmentacoes/ficha/{id}/escudo/apagar-fora      -> apaga o que esta fora

Quem pode: as mesmas pessoas que pintam em cada area. Na pessoal, quem ve a imagem e tem
o plano que pinta; na da ficha, a curadoria. Cada mudanca vai para a auditoria.
"""

from typing import Annotated

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.curation.common import _registrar_auditoria
from app.modules.curations import Curation
from app.modules.planos import PLANO_PAGO, exigir_plano_minimo
from app.modules.segmentacao3d import ler_mascara_png
from app.modules.segmentacoes import mascara_de_pontos
from app.modules.segmentacoes_escudo import (
    MAX_ESCUDOS,
    MAX_PONTOS,
    Area,
    EscudoDaEstrutura,
    area_da_ficha,
    deixa_pintar,
    dentro_do_contorno,
    escudo_da_estrutura,
    escudos,
    esperar_a_vez,
    meios,
    pontos_fora,
)
from app.modules.segmentacoes_router import Nome, _exigir_pintor, _ficha, _grade_da_tomografia, _linhas_pintura, _pode_ver, _validar_dente
from app.modules.segmentacoes_versoes import guardar_versao
from app.modules.users import User

router = APIRouter(prefix="/segmentacoes/ficha/{curation_id}", tags=["Linha escudo (limite da pintura)"])

NomeNaBusca = Annotated[str, Query(min_length=1, max_length=60)]
Fracao = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Corte = Annotated[int, Field(ge=0, le=100000)]


class PedidoDaEstrutura(BaseModel):
    nome: Nome
    pessoal: bool = False


Contorno = Annotated[list[tuple[Fracao, Fracao]], Field(min_length=3, max_length=MAX_PONTOS)]


# quem comeca por outro plano nao tem limite no axial
AXIAL_INTEIRO = [[0, 0], [1, 0], [1, 1], [0, 1]]


class LinhaEscudo(PedidoDaEstrutura):
    """RDX-211: o que nao veio fica como esta. Cada janela manda so o que mudou, e uma nao
    desfaz o que a outra desenhou noutro plano."""
    pontos: Contorno | None = None
    # RDX-205: nulo tira a linha daquele plano
    sagital: Contorno | None = None
    coronal: Contorno | None = None
    corte_inicial: Corte | None = None
    corte_final: Corte | None = None  # nulo = ate o ultimo corte do exame
    ligada: bool | None = None
    dente: int | None = None  # RDX-232; nao veio = fica como esta

    @field_validator("dente")
    @classmethod
    def _dente(cls, v):
        return _validar_dente(v)

    @model_validator(mode="after")
    def _conferir(self):
        if not self.nome.strip():
            raise ValueError("Informe a estrutura.")
        if self.corte_final is not None and self.corte_inicial is not None and self.corte_inicial > self.corte_final:
            raise ValueError("O corte inicial não pode ser maior que o final.")
        return self


def _abrir(db: Session, usuario: User, curation_id: int, pessoal: bool, mudar: bool) -> tuple[Curation, Area]:
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    if mudar and pessoal:
        exigir_plano_minimo(usuario, PLANO_PAGO, "pintura")
    elif mudar:
        _exigir_pintor(usuario, ficha)
    return ficha, area_da_ficha(ficha, usuario.id if pessoal else None)


def _achar(db: Session, area: Area, nome: str) -> EscudoDaEstrutura:
    e = escudo_da_estrutura(db, area, nome)
    if e is None:
        raise HTTPException(status_code=404, detail="Esta estrutura não tem linha escudo.")
    return e


def _saida(e: EscudoDaEstrutura) -> dict:
    return {
        "nome": e.nome, "dente": e.dente, "pontos": e.pontos, "sagital": e.sagital, "coronal": e.coronal, "corte_inicial": e.corte_inicial, "corte_final": e.corte_final, "ligada": e.ligada,
        "cortes": e.cortes, "linhas": e.linhas, "colunas": e.colunas,
        "atualizado_em": e.atualizado_em.isoformat() if e.atualizado_em else None,
    }


def _auditar(db: Session, usuario: User, ficha: Curation, pessoal: bool, acao: str, detalhes: str) -> None:
    _registrar_auditoria(db, usuario.id, f"segmentacao_{'pessoal_' if pessoal else ''}escudo_{acao}", ficha.id, "sucesso", detalhes)


@router.get("/escudos")
def listar(curation_id: int, pessoal: bool = False, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    _, area = _abrir(db, usuario, curation_id, pessoal, mudar=False)
    return {"itens": [_saida(e) for e in escudos(db, area)]}


@router.put("/escudo")
def gravar(curation_id: int, pedido: LinhaEscudo, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Uma linha por estrutura: desenhar de novo troca a anterior. A pintura nao muda."""
    ficha, area = _abrir(db, usuario, curation_id, pedido.pessoal, mudar=True)
    _g, grade, _origem = _grade_da_tomografia(db, ficha)  # antes da vez: pode demorar
    esperar_a_vez(db, area)
    todas = escudos(db, area)
    e = next((x for x in todas if x.nome.strip().lower() == pedido.nome.strip().lower()), None)
    if e is None:
        if not (pedido.pontos or pedido.sagital or pedido.coronal):  # apagada noutra janela: mudar os cortes nao a cria de novo
            raise HTTPException(status_code=404, detail="Esta estrutura não tem mais linha escudo. Desenhe de novo.")
        if len(todas) >= MAX_ESCUDOS:
            raise HTTPException(status_code=422, detail=f"Limite de {MAX_ESCUDOS} linhas escudo por tomografia.")
        e = EscudoDaEstrutura(**area._asdict(), nome=pedido.nome.strip(), pontos=AXIAL_INTEIRO, corte_inicial=0, corte_final=grade.cortes - 1, ligada=True)
    if pedido.pontos:
        e.pontos = [list(p) for p in pedido.pontos]
    for plano in pedido.model_fields_set & {"sagital", "coronal"}:
        novo = getattr(pedido, plano)
        setattr(e, plano, novo and [list(p) for p in novo])
    if pedido.model_fields_set & {"pontos", "sagital", "coronal"} and not (e.sagital or e.coronal) and e.pontos == AXIAL_INTEIRO:
        # a tela nao sabia que o outro plano ja tinha saido: ficaria uma linha ligada, sem limite nenhum
        raise HTTPException(status_code=409, detail="Esta é a única linha que restou. Para tirar o limite, use \"Apagar a linha\".")
    if pedido.corte_inicial is not None:
        e.corte_inicial = pedido.corte_inicial
    if "corte_final" in pedido.model_fields_set:
        e.corte_final = grade.cortes - 1 if pedido.corte_final is None else pedido.corte_final
    if pedido.dente is not None:
        e.dente = pedido.dente
    if pedido.ligada is not None:
        e.ligada = pedido.ligada
    if max(e.corte_inicial, e.corte_final) >= grade.cortes:
        raise HTTPException(status_code=422, detail=f"A tomografia tem {grade.cortes} cortes.")
    if e.corte_inicial > e.corte_final:
        raise HTTPException(status_code=422, detail="O corte inicial não pode ser maior que o final.")
    e.cortes, e.linhas, e.colunas = grade.cortes, grade.linhas, grade.colunas
    for pontos, largura, altura in ((e.pontos, grade.colunas, grade.linhas), (e.sagital, grade.linhas, grade.cortes), (e.coronal, grade.colunas, grade.cortes)):
        if pontos and not dentro_do_contorno(pontos, meios(largura), meios(altura)).any():
            raise HTTPException(status_code=422, detail="A linha não fecha nenhuma área. Desenhe em volta da estrutura.")
    if not deixa_pintar(e):
        raise HTTPException(status_code=422, detail="As linhas dos planos não se encontram: nada poderia ser pintado. Desenhe em volta da mesma estrutura, ou apague a linha do outro plano.")
    db.add(e)
    db.flush()  # antes da auditoria (RDX-141)
    _auditar(db, usuario, ficha, pedido.pessoal, "gravada",
             f"Linha escudo de '{e.nome}' {'ligada' if e.ligada else 'desligada'}, em {1 + bool(e.sagital) + bool(e.coronal)} plano(s), do corte {e.corte_inicial + 1} ao {e.corte_final + 1}.")
    db.refresh(e)
    saida = _saida(e)  # antes do commit: depois dele, outro pedido ja pode ter apagado a linha
    db.commit()
    return saida


@router.delete("/escudo")
def apagar(curation_id: int, nome: NomeNaBusca, pessoal: bool = False, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    # como a pintura pessoal: quem voltou ao plano gratis ainda apaga o que e seu
    ficha, area = _abrir(db, usuario, curation_id, pessoal, mudar=not pessoal)
    esperar_a_vez(db, area)
    e = _achar(db, area, nome)
    db.delete(e)
    db.flush()
    _auditar(db, usuario, ficha, pessoal, "apagada", f"Linha escudo de '{e.nome}' apagada. A pintura não mudou.")
    db.commit()
    return {"nome": e.nome}


def _fora(e: EscudoDaEstrutura, linhas) -> list[tuple]:
    """(pintura, mascara, o que esta fora) de cada corte que passa da linha"""
    achadas = []
    for s in linhas:
        mascara = ler_mascara_png(s.mascara)
        fora = pontos_fora(e, s.plano, s.corte, mascara)
        if fora.any():
            achadas.append((s, mascara, fora))
    return achadas


def _resumo(achadas: list[tuple]) -> dict:
    return {"cortes": len(achadas), "pixels": sum(int(np.count_nonzero(fora)) for _, _, fora in achadas)}


@router.get("/escudo/fora")
def contar_fora(curation_id: int, nome: NomeNaBusca, pessoal: bool = False, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha, area = _abrir(db, usuario, curation_id, pessoal, mudar=False)
    e = _achar(db, area, nome)
    return _resumo(_fora(e, _linhas_pintura(db, ficha, nome.strip().lower(), usuario, pessoal)))


@router.post("/escudo/apagar-fora")
def apagar_fora(curation_id: int, pedido: PedidoDaEstrutura, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Em todos os cortes, ou em nenhum. Cada um guarda como estava, em "Versões anteriores"."""
    ficha, area = _abrir(db, usuario, curation_id, pedido.pessoal, mudar=True)
    esperar_a_vez(db, area)
    e = _achar(db, area, pedido.nome)
    achadas = _fora(e, _linhas_pintura(db, ficha, pedido.nome.strip().lower(), usuario, pedido.pessoal, travar=True))
    for s, mascara, fora in achadas:
        png = mascara_de_pontos(mascara & ~fora)
        guardar_versao(db, s, png, sempre=True)
        s.mascara = png
    resumo = _resumo(achadas)
    if achadas:
        db.flush()
        _auditar(db, usuario, ficha, pedido.pessoal, "limpou_fora",
                 f"Estrutura '{e.nome}': apagado o que estava fora da linha escudo, em {resumo['cortes']} corte(s) ({resumo['pixels']} pixels).")
    db.commit()
    return resumo
