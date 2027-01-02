"""
TIRAR UM PEDACO DA PINTURA DA TOMOGRAFIA (RDX-364, 02/01/2027).

  POST /segmentacoes/ficha/{id}/estrutura-tirar           -> tira os voxels pedidos de todos os cortes
  POST /segmentacoes/ficha/{id}/estrutura-tirar/desfazer  -> devolve os cortes como estavam

O Radix aponta, na janela 3D, pedacos de tinta que parecem fora do dente (frontend/src/lib/tintaFora.ts).
Aqui nada e decidido: o servidor so tira o que a pessoa aceitou tirar. O pedaco vem em voxels da tomografia, e a
mesma parte do dente pode ter sido pintada no axial, no sagital e no coronal: sai dos tres, ou de nenhum.

Cada corte guarda como estava, em "Versoes anteriores", e vai para a auditoria quem aceitou e quanto saiu.
Quem pode: as mesmas pessoas que pintam em cada area (ver _abrir). A tomografia nao muda.
"""

import base64
import binascii
from datetime import datetime
from typing import Annotated

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.modules.auth import obter_usuario_atual
from app.modules.curation.common import _registrar_auditoria
from app.modules.segmentacao3d import GradeVolume, ler_mascara_png
from app.modules.segmentacoes import mascara_de_pontos, mascara_para_exibir
from app.modules.segmentacoes_escudo import escudo_da_estrutura, esperar_a_vez
from app.modules.segmentacoes_escudo_router import PedidoDaEstrutura, _abrir
from app.modules.segmentacoes_pessoais_router import MascaraDoLote, _limitar_total
from app.modules.segmentacoes_router import _grade_da_tomografia, _linhas_pintura, _sanitizar, conferir_escudo
from app.modules.segmentacoes_versoes import guardar_versao
from app.modules.users import User

router = APIRouter(prefix="/segmentacoes/ficha/{curation_id}/estrutura-tirar", tags=["Segmentacao (pintura de estruturas)"])

MAX_VOXELS = 3_000_000  # a caixa do pedaco; o mesmo limite da tela
MAX_CORTES = 4000
Lado = Annotated[int, Field(ge=1, le=4096)]
Inicio = Annotated[int, Field(ge=0, le=100000)]


class PacoteDeVoxels(PedidoDaEstrutura):
    """`dados`: 1 bit por voxel da caixa (o 1o voxel e o bit 0), x mais rapido, como em `empacotar`."""
    dimensoes: tuple[Lado, Lado, Lado]  # x, y, z
    inicio: tuple[Inicio, Inicio, Inicio]  # x, y, z do 1o voxel da caixa na tomografia
    dados: Annotated[str, Field(min_length=4, max_length=MAX_VOXELS // 6 + 8)]

    @model_validator(mode="after")
    def _conferir(self):
        nx, ny, nz = self.dimensoes
        if nx * ny * nz > MAX_VOXELS:
            raise ValueError("Pedaço grande demais.")
        return self

    def voxels(self) -> np.ndarray:
        nx, ny, nz = self.dimensoes
        try:
            bruto = base64.b64decode(self.dados, validate=True)
        except (binascii.Error, ValueError) as erro:
            raise HTTPException(status_code=422, detail="Pedaço com codificação inválida.") from erro
        if len(bruto) != (nx * ny * nz + 7) // 8:
            raise HTTPException(status_code=422, detail="O pedaço não tem o tamanho informado.")
        return np.unpackbits(np.frombuffer(bruto, dtype=np.uint8), bitorder="little")[: nx * ny * nz].astype(bool).reshape(nz, ny, nx)

    def conferir_lugar(self, grade: GradeVolume) -> None:
        if any(i + n > lado for i, n, lado in zip(self.inicio, self.dimensoes, (grade.colunas, grade.linhas, grade.cortes), strict=True)):
            raise HTTPException(status_code=422, detail="O pedaço passa do tamanho da tomografia.")


def secao_do_pedaco(pedaco: np.ndarray, inicio: tuple[int, int, int], grade: GradeVolume, plano: str, corte: int) -> np.ndarray | None:
    """O que o pedaco ocupa neste corte, na orientacao da imagem mostrada (ver segmentacao3d.reslice); None = nada."""
    x0, y0, z0 = inicio
    nz, ny, nx = pedaco.shape
    no_eixo = {"axial": (corte - z0, nz), "sagital": (corte - x0, nx), "coronal": (corte - y0, ny)}[plano]
    if not 0 <= no_eixo[0] < no_eixo[1]:
        return None
    k = no_eixo[0]
    if plano == "axial":
        s = np.zeros((grade.linhas, grade.colunas), dtype=bool)
        s[y0:y0 + ny, x0:x0 + nx] = pedaco[k]
    elif plano == "sagital":
        s = np.zeros((grade.cortes, grade.linhas), dtype=bool)
        s[z0:z0 + nz, y0:y0 + ny] = pedaco[:, :, k]
        s = s[::-1]
    else:
        s = np.zeros((grade.cortes, grade.colunas), dtype=bool)
        s[z0:z0 + nz, x0:x0 + nx] = pedaco[:, k, :]
        s = s[::-1]
    return s if s.any() else None


def no_tamanho_da_mascara(secao: np.ndarray, forma: tuple[int, ...], inteiro: bool = True) -> np.ndarray:
    """A secao, em voxels, no tamanho da mascara guardada. O ponto da mascara que vale por varios voxels
    sai quando metade deles ou mais e do pedaco; com `inteiro` falso, basta um."""
    parte = secao.astype(np.float32)
    for eixo, lado in enumerate(forma):
        voxels = parte.shape[eixo]
        if lado >= voxels:
            parte = np.take(parte, ((np.arange(lado) + 0.5) * voxels / lado).astype(int), axis=eixo)
            continue
        ponto = ((np.arange(voxels) + 0.5) * lado / voxels).astype(int)  # de que ponto sai cada voxel, como no 3D
        comeca = np.searchsorted(ponto, np.arange(lado))
        quantos = np.bincount(ponto, minlength=lado).astype(np.float32)
        parte = np.add.reduceat(parte, comeca, axis=eixo) / (quantos[:, None] if eixo == 0 else quantos)
    return parte >= 0.5 if inteiro else parte > 0


@router.post("")
def tirar(curation_id: int, pedido: PacoteDeVoxels, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Em todos os cortes, ou em nenhum. Devolve os que mudaram, com o que havia neles, para desfazer, e a versao que
    tinham (`versao_antes`): a tela so junta duas mudancas num desfazer se ninguem pintou entre elas.
    Repetir o pedido, porque a resposta se perdeu, nao tira mais nada."""
    ficha, area = _abrir(db, usuario, curation_id, pedido.pessoal, mudar=True)
    pedaco = pedido.voxels()
    _g, grade, _origem = _grade_da_tomografia(db, ficha)  # antes da vez: pode demorar
    pedido.conferir_lugar(grade)
    esperar_a_vez(db, area)
    linhas = _linhas_pintura(db, ficha, pedido.nome.strip().lower(), usuario, pedido.pessoal, travar=True)
    if not linhas:
        raise HTTPException(status_code=404, detail="Esta estrutura não existe mais neste exame.")
    mudaram: list[tuple] = []
    pixels = 0
    for s in linhas:
        secao = secao_do_pedaco(pedaco, pedido.inicio, grade, s.plano, s.corte)
        if secao is None:
            continue
        mascara = ler_mascara_png(s.mascara)
        sai = mascara & no_tamanho_da_mascara(secao, mascara.shape)
        if not sai.any():
            continue
        pixels += int(np.count_nonzero(sai))
        mudaram.append((s, mascara_para_exibir(s.mascara), s.atualizado_em.isoformat()))
        png = mascara_de_pontos(mascara & ~sai)
        guardar_versao(db, s, png, sempre=True)
        s.mascara = png
    if mudaram:
        db.flush()  # antes da auditoria (RDX-141)
        _registrar_auditoria(
            db, usuario.id, f"segmentacao_{'pessoal_' if pedido.pessoal else ''}pedaco_tirado", ficha.id, "sucesso",
            f"Estrutura '{linhas[0].nome}': a pessoa aceitou tirar um pedaço apontado como fora do dente, em {len(mudaram)} corte(s) ({pixels} pixels).",
        )
    # antes do commit: depois dele, a versao ja podia ser a de um traco que esperava a vez, e o desfazer o apagaria
    itens = [{"id": s.id, "versao": s.atualizado_em.isoformat(), "versao_antes": era, "anterior": antes} for s, antes, era in mudaram]
    db.commit()
    return {"itens": itens, "pixels": pixels}


class CorteADevolver(BaseModel):
    id: int
    versao: datetime
    anterior: MascaraDoLote


class PedidoDeDevolver(PedidoDaEstrutura):
    itens: Annotated[list[CorteADevolver], Field(min_length=1, max_length=MAX_CORTES)]

    @model_validator(mode="after")
    def _conferir(self):
        if len({i.id for i in self.itens}) != len(self.itens):
            raise ValueError("Corte repetido.")
        _limitar_total([i.anterior for i in self.itens])
        return self


@router.post("/desfazer")
def devolver(curation_id: int, pedido: PedidoDeDevolver, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """Se um dos cortes mudou depois, nada volta: apagaria o traco novo. Repetido, porque a resposta se
    perdeu, diz que deu certo."""
    ficha, area = _abrir(db, usuario, curation_id, pedido.pessoal, mudar=True)
    esperar_a_vez(db, area)
    pedidos = {i.id: i for i in pedido.itens}
    linhas = [s for s in _linhas_pintura(db, ficha, pedido.nome.strip().lower(), usuario, pedido.pessoal, travar=True) if s.id in pedidos]
    novas = {i: _sanitizar(p.anterior) for i, p in pedidos.items()}
    if len(linhas) == len(pedidos) and all(s.mascara == novas[s.id][0] for s in linhas):
        return {"desfeitos": 0}
    if len(linhas) != len(pedidos) or any(s.atualizado_em != pedidos[s.id].versao for s in linhas):
        raise HTTPException(status_code=409, detail="A pintura mudou depois. Nada foi desfeito.")
    escudo = escudo_da_estrutura(db, area, pedido.nome)
    for s in linhas:
        png, largura, altura = novas[s.id]
        if (largura, altura) != (s.largura, s.altura):
            raise HTTPException(status_code=422, detail="A pintura deste corte tem outro tamanho.")
        conferir_escudo(escudo, s.plano, s.corte, s.mascara, png)
        guardar_versao(db, s, png)
        s.mascara = png
    db.flush()
    _registrar_auditoria(
        db, usuario.id, f"segmentacao_{'pessoal_' if pedido.pessoal else ''}pedaco_devolvido", ficha.id, "sucesso",
        f"Estrutura '{linhas[0].nome}': {len(linhas)} corte(s) voltaram ao que eram antes das mudanças pela janela 3D (tirar ou completar a tinta).",
    )
    db.commit()
    return {"desfeitos": len(linhas)}
