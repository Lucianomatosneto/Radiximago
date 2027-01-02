"""
Rotas da SEGMENTACAO (pintura de estruturas) - ver segmentacoes.py.

  GET    /segmentacoes/ficha/{curation_id}  -> lista as pinturas da ficha
  GET    /segmentacoes/areas/{curation_id}  -> quantas estruturas ha na ficha e na
                                               area pessoal de quem pergunta
  POST   /segmentacoes/ficha/{curation_id}  -> nova estrutura (curador)
  PATCH  /segmentacoes/{id}                 -> muda nome/dente/cor/mascara (curador)
  DELETE /segmentacoes/{id}                 -> apaga a estrutura (curador)
  PUT    /segmentacoes/ficha/{curation_id}/estrutura-nome    -> troca o nome em todos os cortes
  PUT    /segmentacoes/ficha/{curation_id}/estrutura-limiar  -> faixa de densidade em todos os cortes
  GET    /segmentacoes/ficha/{curation_id}/estrutura3d?nome=...
                                            -> volume da estrutura pintada nos
                                               cortes da tomografia, para o 3D
                                               (Documento Mestre 5.3; ver
                                               segmentacao3d.py)

Quem PINTA: so os perfis de curadoria, e so enquanto a ficha esta em
curadoria (mesma regra da edicao da ficha). Quem VE: curadoria sempre;
os demais so imagem APROVADA ou compartilhada com a propria pessoa (mesma
regra das imagens - visualizador_router.py). Toda gravacao fica na
auditoria (acoes segmentacao_criada / _alterada / _apagada).
"""

import base64
import logging
import math
import re
from datetime import datetime
from typing import Annotated, Literal, Optional

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.modules.auth import PERFIS_CURADORIA, PERFIS_CURADORIA_ESCRITA, obter_usuario_atual
from app.modules.compartilhamentos import CompartilhamentoImagem
from app.modules.curation.common import _registrar_auditoria
from app.modules.curations import Curation, DENTES_PERMANENTES, StatusCuradoria
from app.modules.planos import PLANO_WORKSTATION, exigir_plano_minimo
from app.modules.segmentacoes import (
    MAX_CARACTERES_MASCARA,
    MAX_CORTES_PINTADOS_POR_FICHA,
    MAX_SEGMENTACOES_POR_FICHA,
    MascaraInvalida,
    SegmentacaoCuradoria,
    mascara_para_exibir,
    pixels_pintados,
    sanitizar_mascara,
)
from app.modules.segmentacoes_pessoais import SegmentacaoPessoal, minhas_neste_exame
from app.modules.segmentacoes_apagadas import NaoCabe, NomeEmUso, apagar_estrutura, listar_apagadas, recuperar_estrutura, renomear_estrutura
from app.modules.segmentacoes_escudo import EscudoDaEstrutura, area_da_ficha, area_da_pintura, escudo_da_estrutura, pinta_fora
from app.modules.segmentacoes_ocupacao import ocupados_na_caixa
from app.modules.segmentacoes_versoes import guardar_versao, listar_versoes
from app.modules.orthanc_references import OrthancReference
from app.modules.pintura_e_giro import conferir_imagem, imagem_da_pintura, segurar_imagem
from app.modules.segmentacao3d import (
    EstruturaGrandeDemais,
    EstruturaVazia,
    FatiaPintada,
    GradeVolume,
    empacotar,
    empacotar_bits,
    filtrar_por_hu,
    lacunas_axiais_grandes,
    cortes_que_tocam,
    ler_mascara_png,
    mascara_para_png_colorida,
    montar_volume,
    reslice,
)
from app.modules.users import User, perfil_texto

_log = logging.getLogger(__name__)
MARGEM_DOS_TONS = 6  # voxels em volta da estrutura, para ver onde ela encosta (RDX-364)
FOLGA_PARA_COMPLETAR_MM = 1.8  # a conta da tinta que falta precisa ver o que esta longe dela (RDX-366)
MAX_VOXELS_COM_TONS = 3_000_000  # uns 6 MB de densidades: cabe um dente, e nao uma arcada
MAX_VIZINHOS = 8  # cortes de cada lado que a secao pode trazer de uma vez (RDX-180)
router = APIRouter(prefix="/segmentacoes", tags=["Segmentacao (pintura de estruturas)"])

COR_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
Nome = Annotated[str, Field(min_length=1, max_length=60)]
Mascara = Annotated[str, Field(min_length=1, max_length=MAX_CARACTERES_MASCARA)]
Cor = Annotated[str, Field(min_length=7, max_length=7)]


def _validar_cor(valor: Optional[str]) -> Optional[str]:
    if valor is not None and not COR_HEX.match(valor):
        raise ValueError("Cor inválida (use #RRGGBB).")
    return valor.lower() if valor else valor


def _validar_dente(valor: Optional[int]) -> Optional[int]:
    if valor is not None and valor not in DENTES_PERMANENTES:
        raise ValueError("Dente inválido (use a notação FDI, 11 a 48).")
    return valor


# LIMIAR (21/12/2026): faixa de cinza/HU. Bem larga para caber TC (HU, negativos)
# e cinza bruto; o min tem de ser <= max quando os dois vêm.
Limiar = Annotated[float, Field(ge=-100000, le=100000)]


def _validar_faixa_limiar(lo: Optional[float], hi: Optional[float]) -> None:
    if lo is not None and hi is not None and lo > hi:
        raise ValueError("limiar_min não pode ser maior que limiar_max.")


class SegmentacaoEntrada(BaseModel):
    nome: Nome
    dente: Optional[int] = None
    cor: Cor
    mascara: Mascara
    # tomografia (24/11/2026, recurso 8): o corte pintado; os dois juntos
    plano: Optional[Literal["axial", "sagital", "coronal"]] = None
    corte: Optional[int] = Field(default=None, ge=0, le=100000)
    # precisão semiautomática: faixa de cinza/HU que define a estrutura
    limiar_min: Optional[Limiar] = None
    limiar_max: Optional[Limiar] = None

    @model_validator(mode="after")
    def _plano_e_corte_juntos(self):
        if (self.plano is None) != (self.corte is None):
            raise ValueError("Informe o plano e o corte juntos (pintura na tomografia).")
        _validar_faixa_limiar(self.limiar_min, self.limiar_max)
        return self

    @field_validator("cor")
    @classmethod
    def _cor(cls, v):
        return _validar_cor(v)

    @field_validator("dente")
    @classmethod
    def _dente(cls, v):
        return _validar_dente(v)


class SegmentacaoAlteracao(BaseModel):
    nome: Optional[Nome] = None
    dente: Optional[int] = None
    sem_dente: bool = False  # tira o dente (dente=None sozinho significa "nao mudar")
    cor: Optional[Cor] = None
    mascara: Optional[Mascara] = None
    # precisão semiautomática: altera a faixa de limiar. 'sem_limiar' tira o limiar
    # (voltar a contar toda a área). limiar_min/max sozinhos: "não mudar" se nulos.
    limiar_min: Optional[Limiar] = None
    limiar_max: Optional[Limiar] = None
    sem_limiar: bool = False
    # RDX-059 (22/12/2026): reenvio de pintura guardada no navegador. Se a
    # estrutura mudou desde esta versao (`atualizado_em`), nada e gravado (409)
    versao_esperada: Optional[datetime] = None

    @model_validator(mode="after")
    def _faixa(self):
        _validar_faixa_limiar(self.limiar_min, self.limiar_max)
        return self

    @field_validator("cor")
    @classmethod
    def _cor(cls, v):
        return _validar_cor(v)

    @field_validator("dente")
    @classmethod
    def _dente(cls, v):
        return _validar_dente(v)


def _perfil(usuario: User) -> str:
    return perfil_texto(usuario)


def _eh_curadoria(usuario: User) -> bool:
    return _perfil(usuario) in {p.value for p in PERFIS_CURADORIA}


def _pode_ver(db: Session, usuario: User, ficha: Curation) -> bool:
    if _eh_curadoria(usuario) or ficha.status == StatusCuradoria.APROVADA.value:
        return True
    return (
        db.query(CompartilhamentoImagem.id)
        .filter(CompartilhamentoImagem.curation_id == ficha.id, CompartilhamentoImagem.destinatario_id == usuario.id)
        .first()
        is not None
    )


def _ficha(db: Session, curation_id: int) -> Curation:
    ficha = db.query(Curation).filter(Curation.id == curation_id).first()
    if not ficha:
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    return ficha


def _eh_curadoria_escrita(usuario: User) -> bool:
    return _perfil(usuario) in {p.value for p in PERFIS_CURADORIA_ESCRITA}


def _exigir_pintor(usuario: User, ficha: Curation) -> None:
    # As estruturas pintadas sao CAMADA DE ENSINO (decisao do Luciano, 14/12/2026):
    # material didatico sobre a imagem, NAO o registro diagnostico. Por isso a
    # curadoria pode pinta-las/edita-las em QUALQUER status da ficha, inclusive
    # depois de aprovada - diferente dos achados/laudo, que seguem imutaveis apos
    # a aprovacao (regra em outro modulo). Toda acao aqui continua auditada
    # (_registrar_auditoria nos endpoints), garantindo rastreabilidade (LGPD).
    if not _eh_curadoria_escrita(usuario):
        raise HTTPException(status_code=403, detail="Somente a curadoria pode pintar estruturas.")


def _saida(s: SegmentacaoCuradoria) -> dict:
    return {
        "id": s.id,
        "curation_id": s.curation_id,
        "nome": s.nome,
        "dente": s.dente,
        "cor": s.cor,
        "largura": s.largura,
        "altura": s.altura,
        "mascara": mascara_para_exibir(s.mascara),
        "pixels": pixels_pintados(s.mascara),  # 0 = criada e nunca pintada, ou toda apagada
        "plano": s.plano,
        "corte": s.corte,
        "limiar_min": s.limiar_min,
        "limiar_max": s.limiar_max,
        "atualizado_em": s.atualizado_em.isoformat() if s.atualizado_em else None,
    }


def _sanitizar(texto: str) -> tuple[bytes, int, int]:
    try:
        return sanitizar_mascara(texto)
    except MascaraInvalida as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro


def conferir_escudo(e: Optional[EscudoDaEstrutura], plano: Optional[str], corte: Optional[int], antes: Optional[bytes], depois: bytes) -> None:
    """RDX-157: com a linha escudo ligada, nenhuma ferramenta grava ponto novo fora dela."""
    if pinta_fora(e, plano, corte, antes, depois):
        raise HTTPException(status_code=422, detail="Nada foi gravado: a pintura passa da linha escudo desta estrutura. Recarregue a página para ver a linha.")


def conferir_escudo_na_mudanca(db: Session, s, nome_antes: str, png: Optional[bytes]) -> None:
    """Chamar antes de trocar a mascara. Com outro nome, o corte passa a ser de outra estrutura:
    vale a linha dela, e tudo o que esta pintado e novo."""
    mudou_de_estrutura = s.nome.strip().lower() != nome_antes.strip().lower()
    if s.plano is None or (png is None and not mudou_de_estrutura):
        return
    escudo = escudo_da_estrutura(db, area_da_pintura(s), s.nome)
    conferir_escudo(escudo, s.plano, s.corte, None if mudou_de_estrutura else s.mascara, png if png is not None else s.mascara)


@router.get("/ficha/{curation_id}")
def listar(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        # mesma resposta de "nao existe": nao revela fichas fora do alcance
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    itens = (
        db.query(SegmentacaoCuradoria)
        .filter(SegmentacaoCuradoria.curation_id == ficha.id)
        .order_by(SegmentacaoCuradoria.id)
        .all()
    )
    return {"curation_id": ficha.id, "itens": [_saida(s) for s in itens]}


def _total_de_estruturas(db: Session, modelo, *filtros) -> int:
    """Conta como a tela: na tomografia, o mesmo nome em varios cortes e UMA
    estrutura; na radiografia, cada pintura e uma."""
    nomes_na_tc = func.count(func.distinct(func.lower(func.trim(modelo.nome)))).filter(modelo.plano.isnot(None))
    na_radiografia = func.count(modelo.id).filter(modelo.plano.is_(None))
    return db.query(nomes_na_tc + na_radiografia).filter(*filtros).scalar()


@router.get("/areas/{curation_id}")
def areas(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """RDX-060: a pintura tem duas areas, a da ficha e a pessoal, e cada tela so
    mostra uma. So os totais, para uma avisar da outra; nada e copiado."""
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    return {
        "curation_id": ficha.id,
        "pessoal": _total_de_estruturas(db, SegmentacaoPessoal, minhas_neste_exame(ficha, usuario.id)),
        "ficha": _total_de_estruturas(db, SegmentacaoCuradoria, SegmentacaoCuradoria.curation_id == ficha.id),
    }


def _origem_paciente(g) -> list[float] | None:
    """Posicao (mm, sistema do paciente do DICOM) do 1o voxel do 1o corte,
    para a Estacao encaixar o 3D da estrutura sobre o volume. So quando os
    cortes sao axiais "retos" (orientacao 1,0,0 / 0,1,0, o caso da TCFC);
    senao None (a Estacao nao sobrepoe, para nao desenhar fora do lugar)."""
    try:
        orient = [round(float(v), 3) for v in g.primeiro.ImageOrientationPatient]
        ipp = [float(v) for v in g.primeiro.ImagePositionPatient]
    except (AttributeError, TypeError, ValueError):
        return None
    if orient != [1.0, 0.0, 0.0, 0.0, 1.0, 0.0]:
        return None
    fator = g.escala.fator
    return [ipp[0] * fator, ipp[1] * fator, float(g.z_inicial)]  # z_inicial ja calibrado (BUG-02)


def _grade_da_tomografia(db: Session, ficha: Curation):
    """Devolve (geometria, grade de voxels, origem no paciente) da tomografia da
    ficha. A geometria `g` é necessária para carregar o HU real (filtro por
    limiar); a grade e a origem, para montar/posicionar o volume da estrutura."""
    # importado aqui: a reconstrucao puxa pydicom/numpy e o cliente do Orthanc
    from app.modules.reconstrucao import fonte

    ref = db.query(OrthancReference).filter(OrthancReference.id == ficha.orthanc_reference_id).first()
    if not ref:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    try:
        g = fonte.geometria(ref.orthanc_id)
    except ValueError as erro:  # nao e tomografia
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    grade = GradeVolume(cortes=len(g.ids), linhas=g.linhas, colunas=g.colunas, espacamento=g.espacamento)
    return g, grade, _origem_paciente(g)


def _limiar_efetivo(linhas) -> tuple[float | None, float | None]:
    """A faixa de limiar (HU) EFETIVA da estrutura: a do corte pintado mais
    recente que a definiu (mesma lógica da cor, que usa a do último corte).
    Nenhum corte com limiar => (None, None) e nada é filtrado."""
    for s in reversed(linhas):
        if s.limiar_min is not None or s.limiar_max is not None:
            return s.limiar_min, s.limiar_max
    return None, None


def _janela_xy(mascara) -> tuple[int, int, int, int] | None:
    """(linha0, linha1, coluna0, coluna1) em volta da estrutura, somando todos os
    cortes; None se não há tinta."""
    ys, xs = np.nonzero(mascara.any(axis=0))
    if ys.size == 0:
        return None
    _, linhas_n, colunas_n = mascara.shape
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    # carregar_volume exige janela de pelo menos 2 px em cada eixo
    if y1 - y0 < 2:
        y0, y1 = max(0, min(y0, linhas_n - 2)), max(2, min(y1, linhas_n))
    if x1 - x0 < 2:
        x0, x1 = max(0, min(x0, colunas_n - 2)), max(2, min(x1, colunas_n))
    return y0, y1, x0, x1


def _tons_da_estrutura(g, mascara) -> dict:
    """RDX-362: a densidade de cada voxel PINTADO (int16, base64), na ordem de
    `empacotar` (x mais rápido). Só dentro da tinta: o resto do exame não sai.
    Em HU ou, se o exame vem na escala do aparelho, na estimativa em HU que a
    Estação já mostra com "≈" (`tons_em_hu` diz qual)."""
    from app.modules.reconstrucao import fonte

    y0, y1, x0, x1 = _janela_xy(mascara)  # quem chama já recusou a máscara vazia
    dados = fonte.carregar_volume(g, (y0, y1, x0, x1)).dados[mascara[:, y0:y1, x0:x1]].astype(np.float32)
    a, b, em_hu = fonte.escala_do_exame(g)
    hu = np.clip(np.rint((dados - b) / a), -32768, 32767).astype("<i2")
    return {"tons": base64.b64encode(hu.tobytes()).decode("ascii"), "tons_em_hu": bool(em_hu)}


def _tons_da_caixa(g, pacote: dict) -> dict:
    """RDX-364: a densidade de TODOS os voxels da caixa de `empacotar`, na mesma ordem e
    escala de `_tons_da_estrutura`. Com ela a tela acha a tinta fora do dente e mostra os
    cortes em volta; quem pede já vê o exame inteiro (_pode_ver)."""
    from app.modules.reconstrucao import fonte

    nx, ny, nz = pacote["dimensoes"]
    x0, y0, z0 = (round(o / e) for o, e in zip(pacote["origem_mm"], pacote["espacamento_mm"], strict=True))
    dados = fonte.carregar_volume(g, (y0, y0 + ny, x0, x0 + nx)).dados[z0:z0 + nz].astype(np.float32)
    a, b, em_hu = fonte.escala_do_exame(g)
    hu = np.clip(np.rint((dados - b) / a), -32768, 32767).astype("<i2")
    return {"tons_da_caixa": base64.b64encode(hu.tobytes()).decode("ascii"), "tons_em_hu": bool(em_hu)}


def _aplicar_limiar_hu(g, mascara, limiar_min: float | None, limiar_max: float | None):
    """OPÇÃO A (21/12/2026): refina a MÁSCARA volumétrica mantendo só os voxels
    com HU na faixa. Carrega o HU real APENAS na caixa da estrutura (econômico) e
    só quando há faixa — sem faixa, devolve a máscara como está, sem tocar no
    Orthanc. A pintura do curador não muda; o filtro vale para o volume/3D/série
    derivada. Ergue ValueError do carregamento (tomografia inválida) para o
    chamador tratar como 422."""
    if limiar_min is None and limiar_max is None:
        return mascara
    from app.modules.reconstrucao import fonte

    janela_xy = _janela_xy(mascara)
    if janela_xy is None:
        return mascara  # máscara vazia: nada a filtrar
    y0, y1, x0, x1 = janela_xy
    volume = fonte.carregar_volume(g, (y0, y1, x0, x1)).dados  # [cortes, y1-y0, x1-x0], escala do exame
    janela = mascara[:, y0:y1, x0:x1]
    # P1-02 (22/12/2026): o volume vem na ESCALA DO EXAME (TCFC muitas vezes não
    # é HU). O usuário informa o limiar em HU, então convertemos o limiar para a
    # escala do exame (valor = b + a*HU) antes de comparar — a mesma escala do
    # visor. Sem isso, partes moles (HU baixo) passavam pelo filtro.
    a, b, _em_hu = fonte.escala_do_exame(g)
    lim_min_exame = None if limiar_min is None else b + a * limiar_min
    lim_max_exame = None if limiar_max is None else b + a * limiar_max
    filtrada = filtrar_por_hu(janela, volume, lim_min_exame, lim_max_exame)
    saida = np.zeros_like(mascara)
    saida[:, y0:y1, x0:x1] = filtrada
    return saida


def _aviso_lacunas(fatias, grade, interpolar: bool) -> str | None:
    """P1-03 (22/12/2026): avisa quando há vãos grandes entre cortes axiais
    pintados (distantes demais para interpolar). Nesses trechos o volume fica
    sem preenchimento e a medida SUBESTIMA — melhor dizer do que calcular em
    silêncio. Só vale com interpolação ligada (desligada, o usuário já sabe que
    só conta o que pintou). None quando não há vão grande."""
    if not interpolar:
        return None
    vaos = lacunas_axiais_grandes(fatias, grade)
    if not vaos:
        return None
    return (
        f"Atenção: {len(vaos)} vão(s) grande(s) entre cortes axiais pintados, distantes "
        "demais para interpolar com segurança. Esses trechos ficam sem preenchimento, "
        "então o volume provavelmente SUBESTIMA o real. Pinte cortes intermediários "
        "para uma medida confiável."
    )


def _linhas_pintura(db: Session, ficha: Curation, alvo: str, usuario: User, pessoal: bool, travar: bool = False):
    """As pinturas (cortes) da estrutura `alvo` na camada escolhida:
    - pessoal=False: camada OFICIAL (curadoria), o que todos veem;
    - pessoal=True: a camada PESSOAL do próprio usuário (uso próprio).
    Mesma forma de dados (plano/corte/mascara), então a volumetria é idêntica."""
    modelo = SegmentacaoPessoal if pessoal else SegmentacaoCuradoria
    da_camada = minhas_neste_exame(ficha, usuario.id) if pessoal else SegmentacaoCuradoria.curation_id == ficha.id
    q = db.query(modelo).filter(da_camada, modelo.plano.isnot(None), func.lower(func.trim(modelo.nome)) == alvo)
    q = q.order_by(modelo.id)
    return (q.with_for_update() if travar else q).all()  # travar: ver _segmentacao


def _linhas_da_area(db: Session, ficha: Curation, usuario: User, pessoal: bool):
    """A consulta de TODAS as pinturas da tomografia nesta area, na ordem em que as gravacoes as prendem."""
    modelo = SegmentacaoPessoal if pessoal else SegmentacaoCuradoria
    da_camada = minhas_neste_exame(ficha, usuario.id) if pessoal else SegmentacaoCuradoria.curation_id == ficha.id
    return db.query(modelo).filter(da_camada, modelo.plano.isnot(None)).order_by(modelo.id)


@router.get("/ficha/{curation_id}/estrutura3d")
def estrutura_3d(
    curation_id: int,
    nome: Annotated[str, Query(min_length=1, max_length=60)],
    interpolar: bool = True,
    pessoal: bool = False,
    tons: bool = False,
    tons_da_caixa: bool = False,
    ocupados: bool = False,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """
    RECONSTRUCAO 3D (Documento Mestre 5.3, 05/12/2026): junta os cortes da
    tomografia em que a estrutura `nome` foi pintada (axial, sagital ou
    coronal) num volume no grid da propria tomografia e devolve a caixa em
    volta dela, compactada. O navegador desenha a superficie (vtk.js).
    So leitura: nada e gravado e a tomografia original nao muda. Quem ve:
    as mesmas pessoas que veem a pintura (_pode_ver). Com `tons`, vai junto a
    densidade dos voxels pintados, no mesmo pedido: a tinta e os tons nunca sao
    de momentos diferentes. Com `tons_da_caixa`, vai a densidade da caixa inteira (RDX-364).
    Com `ocupados`, vai tambem onde a tinta nova nao pode entrar: outras estruturas e fora da linha escudo (RDX-366).
    """
    # 21/12/2026: a volumetria/3D faz parte da Estação profissional (plano Workstation).
    exigir_plano_minimo(usuario, PLANO_WORKSTATION, "volumetria")
    from app.modules.reconstrucao.fonte import pixel_do_arquivo

    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    alvo = nome.strip().lower()
    linhas = _linhas_pintura(db, ficha, alvo, usuario, pessoal)
    if not linhas:
        raise HTTPException(status_code=404, detail="Estrutura não encontrada nesta tomografia.")
    g, grade, origem_paciente = _grade_da_tomografia(db, ficha)
    try:
        fatias = [FatiaPintada(plano=s.plano or "", corte=int(s.corte or 0), mascara=ler_mascara_png(s.mascara)) for s in linhas]
        volume = montar_volume(fatias, grade, interpolar=interpolar)
        volume = _aplicar_limiar_hu(g, volume, *_limiar_efetivo(linhas))
        margem = max(MARGEM_DOS_TONS, math.ceil(FOLGA_PARA_COMPLETAR_MM / min(grade.espacamento) - 1e-6)) if ocupados else MARGEM_DOS_TONS
        pacote = empacotar(volume, grade, margem, MAX_VOXELS_COM_TONS) if tons_da_caixa else empacotar(volume, grade)
    except EstruturaGrandeDemais as erro:
        raise HTTPException(status_code=422, detail="A estrutura é grande demais: esta procura serve para um dente." if tons_da_caixa else str(erro)) from erro
    except EstruturaVazia as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    except ValueError as erro:  # corte fora da tomografia (pintura antiga) ou HU não carregável
        raise HTTPException(status_code=422, detail=f"Pintura incompatível com esta tomografia: {erro}") from erro
    if tons or tons_da_caixa:
        try:
            pacote |= _tons_da_caixa(g, pacote) if tons_da_caixa else _tons_da_estrutura(g, volume)
        except ValueError as erro:  # a pintura esta certa: e o exame que nao da para ler
            raise HTTPException(status_code=422, detail=str(erro)) from erro
    if ocupados:
        outras = _linhas_da_area(db, ficha, usuario, pessoal).filter(func.lower(func.trim((SegmentacaoPessoal if pessoal else SegmentacaoCuradoria).nome)) != alvo)
        inicio = (round(o / e) for o, e in zip(pacote["origem_mm"], pacote["espacamento_mm"], strict=True))
        escudo = escudo_da_estrutura(db, area_da_ficha(ficha, usuario.id if pessoal else None), nome)
        pacote["ocupados"] = empacotar_bits(ocupados_na_caixa(outras, escudo, grade, (*inicio, *pacote["dimensoes"])))
    planos: dict[str, int] = {}
    for f in fatias:
        if f.mascara.any():  # o corte que ficou sem tinta nao conta, como na lista de estruturas (RDX-181)
            planos[f.plano] = planos.get(f.plano, 0) + 1
    return {
        "curation_id": ficha.id,
        "nome": linhas[0].nome,
        "dente": next((s.dente for s in linhas if s.dente), None),
        "cor": linhas[-1].cor,
        "cortes_pintados": planos,
        "interpolado": interpolar,
        # onde o grid comeca no sistema do paciente (mm): a Estacao soma
        # origem_mm a este ponto para por o 3D sobre o volume (None: nao sobrepor)
        "grade_paciente_mm": origem_paciente,
        "calibrado": g.calibrado,
        # sem o tamanho do pixel no arquivo nem calibracao, os mm usam 1 mm por pixel (RDX-057)
        "pixel_provisorio": pixel_do_arquivo(g.primeiro) is None and not g.escala.calibrada,
        "aviso": _aviso_lacunas(fatias, grade, interpolar),
        **pacote,
    }


@router.get("/ficha/{curation_id}/estrutura-volume")
def volume_da_estrutura(
    curation_id: int,
    nome: Annotated[str, Query(min_length=1, max_length=60)],
    interpolar: bool = True,
    pessoal: bool = False,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """Volume (mm3 e cm3) da estrutura pintada, de forma LEVE (sem o 3D pesado),
    para ver o volume sem abrir a tela 3D. 20/12/2026 (C-3) — uso de ENSINO E
    PESQUISA. Gateado por RECURSO_VOLUMETRIA_ESTRUTURA (pode ser desligado no
    Radix). So leitura; nao muda a tomografia original."""
    if not settings.RECURSO_VOLUMETRIA_ESTRUTURA:
        raise HTTPException(status_code=404, detail="Recurso de volumetria indisponível no momento.")
    # 21/12/2026: volumetria é da Estação profissional (plano Workstation).
    exigir_plano_minimo(usuario, PLANO_WORKSTATION, "volumetria")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    alvo = nome.strip().lower()
    linhas = _linhas_pintura(db, ficha, alvo, usuario, pessoal)
    if not linhas:
        raise HTTPException(status_code=404, detail="Estrutura não encontrada nesta tomografia.")
    g, grade, _ = _grade_da_tomografia(db, ficha)
    try:
        fatias = [FatiaPintada(plano=s.plano or "", corte=int(s.corte or 0), mascara=ler_mascara_png(s.mascara)) for s in linhas]
        volume = montar_volume(fatias, grade, interpolar=interpolar)
        volume = _aplicar_limiar_hu(g, volume, *_limiar_efetivo(linhas))
    except (EstruturaVazia, EstruturaGrandeDemais) as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    except ValueError as erro:  # pintura antiga incompativel ou HU não carregável
        raise HTTPException(status_code=422, detail=f"Pintura incompatível com esta tomografia: {erro}") from erro
    dz, dy, dx = grade.espacamento
    mm3 = round(float(volume.sum()) * dx * dy * dz, 1)
    return {
        "curation_id": ficha.id,
        "calibrado": g.calibrado,
        "nome": linhas[0].nome,
        "interpolado": interpolar,
        "volume_mm3": mm3,
        "volume_cm3": round(mm3 / 1000.0, 3),
        "uso": "ensino_pesquisa",
        "aviso": _aviso_lacunas(fatias, grade, interpolar),
    }


class FaixaDaEstrutura(BaseModel):
    nome: Nome
    pessoal: bool = False
    limiar_min: Optional[Limiar] = None
    limiar_max: Optional[Limiar] = None
    sem_limiar: bool = False

    @model_validator(mode="after")
    def _faixa(self):
        if self.sem_limiar == (self.limiar_min is not None or self.limiar_max is not None):
            raise ValueError("Informe a faixa de densidade ou sem_limiar.")
        _validar_faixa_limiar(self.limiar_min, self.limiar_max)
        return self


@router.put("/ficha/{curation_id}/estrutura-limiar")
def faixa_da_estrutura(
    curation_id: int,
    pedido: FaixaDaEstrutura,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """RDX-084: grava a faixa de densidade em TODOS os cortes da estrutura e ja
    devolve o volume. Antes a tela fazia um pedido por corte pintado e mais um para o
    volume, e cada um esperava a internet. Ou muda em todos os cortes, ou em nenhum.
    `volume` vem vazio quando a conta nao e possivel: a faixa fica gravada."""
    exigir_plano_minimo(usuario, PLANO_WORKSTATION, "volumetria")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    if not pedido.pessoal:
        _exigir_pintor(usuario, ficha)
    linhas = _linhas_pintura(db, ficha, pedido.nome.strip().lower(), usuario, pedido.pessoal, travar=True)
    if not linhas:
        raise HTTPException(status_code=404, detail="Estrutura não encontrada nesta tomografia.")
    ids = [s.id for s in linhas]
    faixa = (pedido.limiar_min, pedido.limiar_max)
    mudaram = [s for s in linhas if (s.limiar_min, s.limiar_max) != faixa]
    if mudaram:
        for s in mudaram:
            s.limiar_min, s.limiar_max = faixa
        _registrar_auditoria(
            db, usuario.id, "segmentacao_pessoal_alterada" if pedido.pessoal else "segmentacao_alterada", ficha.id, "sucesso",
            f"Estrutura '{linhas[0].nome}': faixa de densidade "
            f"{'removida' if pedido.sem_limiar else f'de {faixa[0]} a {faixa[1]}'} em {len(mudaram)} corte(s).",
        )
    modelo = SegmentacaoPessoal if pedido.pessoal else SegmentacaoCuradoria
    db.flush()
    # antes do commit: depois dele, a versao ja podia ser a de um traco de outra aba (RDX-373)
    itens = [
        {"id": ident, "atualizado_em": quando.isoformat() if quando else None}
        for ident, quando in db.query(modelo.id, modelo.atualizado_em).filter(modelo.id.in_(ids)).order_by(modelo.id)
    ]
    db.commit()  # tambem sem mudanca: solta os cortes antes da conta do volume, que demora
    try:
        volume = volume_da_estrutura(curation_id, pedido.nome, True, pedido.pessoal, usuario, db)
    except Exception:  # a faixa ja esta gravada: responder erro diria o contrario (ex.: servidor de imagens fora)
        _log.warning("Faixa gravada, mas o volume da estrutura nao foi calculado", exc_info=True)
        volume = None
    return {"itens": itens, "volume": volume}


class NomeDaEstrutura(BaseModel):
    nome: Nome
    novo_nome: Nome

    @field_validator("novo_nome")
    @classmethod
    def _novo_nome(cls, v):
        if not v.strip():
            raise ValueError("Escreva um nome.")
        return v.strip()


def trocar_nome(db: Session, usuario: User, ficha: Curation, pedido: NomeDaEstrutura, pessoal: bool) -> dict:
    """A parte comum das duas areas: a rota ja conferiu quem pode."""
    try:
        feito = renomear_estrutura(db, ficha, usuario.id if pessoal else None, pedido.nome, pedido.novo_nome)
    except NomeEmUso as erro:
        raise HTTPException(status_code=409, detail="Já existe uma estrutura com esse nome neste exame. Escolha outro.") from erro
    if feito is None:
        raise HTTPException(status_code=404, detail="Esta estrutura não existe mais neste exame.")
    antigo, cortes = feito
    _registrar_auditoria(
        db, usuario.id, "segmentacao_pessoal_alterada" if pessoal else "segmentacao_alterada", ficha.id, "sucesso",
        f"Estrutura '{antigo}' passou a se chamar '{pedido.novo_nome}' em {cortes} corte(s).",
    )
    db.commit()
    return {"nome": pedido.novo_nome, "cortes": cortes}


@router.put("/ficha/{curation_id}/estrutura-nome")
def nome_da_estrutura(
    curation_id: int, pedido: NomeDaEstrutura, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db),
):
    """RDX-086: troca o nome da estrutura em todos os cortes da tomografia, ou em nenhum."""
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)
    return trocar_nome(db, usuario, ficha, pedido, pessoal=False)


_PLANOS_RESLICE = ("axial", "sagital", "coronal")


@router.get("/ficha/{curation_id}/estrutura-reslice")
def estrutura_reslice(
    curation_id: int,
    nome: Annotated[str, Query(min_length=1, max_length=60)],
    plano: Annotated[str, Query(min_length=1, max_length=10)],
    corte: Annotated[int, Query(ge=0, le=100000)],
    interpolar: bool = True,
    pessoal: bool = False,
    vizinhos: Annotated[int, Query(ge=0, le=MAX_VIZINHOS)] = 0,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """MODO PAINT DA ESTAÇÃO (21/12/2026): devolve a SECÇÃO da estrutura pintada
    `nome` no (plano, corte), como PNG RGBA (cor da estrutura, transparente fora),
    para sobrepor na vista daquele plano. É o que faz a pintura "aparecer nos
    outros planos". Só leitura; a tomografia não muda. Recurso do plano
    Workstation (volumetria). Quem vê: quem vê a pintura (_pode_ver).
    `vizinhos` (RDX-180): em vez do PNG, um JSON com esse corte e tantos de cada lado, para a
    pintura já estar na tela quando a pessoa passa o corte. A conta do volume é uma só."""
    exigir_plano_minimo(usuario, PLANO_WORKSTATION, "volumetria")
    if plano not in _PLANOS_RESLICE:
        raise HTTPException(status_code=422, detail="Plano inválido (use axial, sagital ou coronal).")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    alvo = nome.strip().lower()
    linhas = _linhas_pintura(db, ficha, alvo, usuario, pessoal)
    cor = linhas[-1].cor if linhas else None
    primeiro, ultimo = max(0, corte - vizinhos), corte + vizinhos
    tocam = cortes_que_tocam([(s.plano or "", int(s.corte or 0)) for s in linhas], plano, primeiro, ultimo)
    linhas = [s for s, toca in zip(linhas, tocam, strict=True) if toca]
    # OPÇÃO A: o reslice AO VIVO mostra a pintura como está (o limiar refina só o
    # volume/3D, não o rabisco na tela). Por isso aqui NÃO aplicamos o filtro HU.
    _g, grade, _ = _grade_da_tomografia(db, ficha)
    try:
        if linhas:
            fatias = [FatiaPintada(plano=s.plano or "", corte=int(s.corte or 0), mascara=ler_mascara_png(s.mascara)) for s in linhas]
            vol = montar_volume(fatias, grade, interpolar=interpolar)
        else:
            vol = np.zeros((grade.cortes, grade.linhas, grade.colunas), dtype=bool)
        secao = reslice(vol, plano, corte)
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=f"Corte incompatível com esta tomografia: {erro}") from erro
    # opaca: a transparencia e da tela, junto com o desenho do corte (RDX-174)
    if vizinhos:
        total = {"axial": grade.cortes, "sagital": grade.colunas, "coronal": grade.linhas}[plano]
        cortes = [
            {"corte": c, "png": base64.b64encode(mascara_para_png_colorida(reslice(vol, plano, c), cor)).decode("ascii")}
            for c in range(primeiro, min(ultimo, total - 1) + 1)
        ]
        return JSONResponse({"plano": plano, "cortes": cortes}, headers={"Cache-Control": "no-store"})
    png = mascara_para_png_colorida(secao, cor)
    # sem cache do navegador: a secção muda a cada pincelada
    return Response(
        content=png,
        media_type="image/png",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'inline; filename="radix-imago-{ficha.id}-reslice.png"',
        },
    )


def _geometria_e_ref(db: Session, ficha: Curation):
    """A geometria (cortes em ordem espacial) + a OrthancReference da tomografia."""
    from app.modules.reconstrucao import fonte

    ref = db.query(OrthancReference).filter(OrthancReference.id == ficha.orthanc_reference_id).first()
    if not ref:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    try:
        g = fonte.geometria(ref.orthanc_id)
    except ValueError as erro:  # nao e tomografia
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    return g, ref


class PedidoEstruturaDerivada(BaseModel):
    nome: str = Field(..., min_length=1, max_length=60)
    interpolar: bool = True
    pessoal: bool = False


def _derivar_serie_estrutura(db: Session, usuario: User, curation_id: int,
                             pedido: PedidoEstruturaDerivada, *, extrair: bool) -> dict:
    """
    Núcleo comum da SUBTRAÇÃO e da EXTRAÇÃO (C-3, ENSINO E PESQUISA): gera na
    PASTA pessoal uma série derivada da tomografia a partir da estrutura pintada
    `nome`, gateada por RECURSO_VOLUMETRIA_ESTRUTURA (desligável no Radix; por
    ora só para testes). A tomografia ORIGINAL não muda. Quem pode: quem vê a
    pintura e pode abrir a tomografia (_pode_ver). A série nova é
    DERIVED/SECONDARY, referenciando a original.
    - extrair=False -> "sem a estrutura" (estrutura virada para ar; o resto fica)
    - extrair=True  -> "só a estrutura" (HU reais dentro; ar fora)
    """
    if not settings.RECURSO_VOLUMETRIA_ESTRUTURA:
        raise HTTPException(status_code=404, detail="Recurso de volumetria indisponível no momento.")
    # 21/12/2026: subtração/extração são da Estação profissional (plano Workstation).
    exigir_plano_minimo(usuario, PLANO_WORKSTATION, "volumetria")
    ficha = _ficha(db, curation_id)
    if not _pode_ver(db, usuario, ficha):
        raise HTTPException(status_code=404, detail="Ficha não encontrada.")
    alvo = pedido.nome.strip().lower()
    pessoal = pedido.pessoal
    linhas = _linhas_pintura(db, ficha, alvo, usuario, pessoal)
    if not linhas:
        raise HTTPException(status_code=404, detail="Estrutura não encontrada nesta tomografia.")

    # importados aqui: a pasta pessoal e a reconstrução puxam pydicom/numpy/Orthanc
    from app.modules.pasta import PastaItem
    from app.modules.pasta_router import _auditar, _conferir_espaco, _estudo_privado
    from app.modules.reconstrucao.router import TRAVA, gerar_serie_extraida, gerar_serie_subtraida

    g, ref = _geometria_e_ref(db, ficha)
    grade = GradeVolume(cortes=len(g.ids), linhas=g.linhas, colunas=g.colunas, espacamento=g.espacamento)
    try:
        fatias = [FatiaPintada(plano=s.plano or "", corte=int(s.corte or 0), mascara=ler_mascara_png(s.mascara)) for s in linhas]
        mascara = montar_volume(fatias, grade, interpolar=pedido.interpolar)
    except (EstruturaVazia, EstruturaGrandeDemais) as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    except ValueError as erro:  # pintura antiga incompativel com a tomografia
        raise HTTPException(status_code=422, detail=f"Pintura incompatível com esta tomografia: {erro}") from erro
    if not mascara.any():
        raise HTTPException(status_code=422, detail="A estrutura pintada está vazia.")

    nome = linhas[0].nome
    tipo = "extracao" if extrair else "subtracao"
    acao = "pasta_extracao_estrutura" if extrair else "pasta_subtracao_estrutura"
    gerar = gerar_serie_extraida if extrair else gerar_serie_subtraida
    _conferir_espaco(db, usuario)
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        estudo_uid, numero = _estudo_privado(db, usuario, ref)
        serie_origem = ref.series_instance_uid or getattr(g.primeiro, "SeriesInstanceUID", "")
        try:
            r = gerar(g, mascara, nome, numero, estudo_uid, serie_origem)
        except ValueError as erro:
            raise HTTPException(status_code=422, detail=str(erro)) from erro
        item = PastaItem(
            usuario_id=usuario.id, orthanc_reference_id=ref.id, estudo_origem_uid=ref.study_instance_uid,
            estudo_uid=estudo_uid, serie_uid=r.serie_uid, numero_serie=numero, tipo=tipo,
            nome=nome,
            parametros={
                "estrutura": nome, "cortes_alterados": r.cortes_alterados,
                "total_cortes": r.total_cortes, "interpolado": pedido.interpolar, "uso": "ensino_pesquisa",
                "pixel_origem_mm": g.espacamento[2],
            },
            total_imagens=len(r.instancias), bytes=r.bytes_gravados, instancias_orthanc=r.instancias,
        )
        db.add(item)
        rotulo = "só a estrutura" if extrair else "sem a estrutura"
        _auditar(db, usuario, acao, ref.id,
                 f"Série {rotulo} '{nome}' salva na pasta pessoal (ensino/pesquisa): "
                 f"{r.total_cortes} cortes, estrutura presente em {r.cortes_alterados}.")
        db.commit()
        db.refresh(item)
        return {
            "curation_id": ficha.id, "serie_uid": r.serie_uid, "total_cortes": r.total_cortes,
            "cortes_alterados": r.cortes_alterados, "item_id": item.id, "uso": "ensino_pesquisa",
        }
    finally:
        TRAVA.release()


@router.post("/ficha/{curation_id}/subtrair-estrutura", status_code=201)
def subtrair_estrutura(
    curation_id: int,
    pedido: PedidoEstruturaDerivada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """SÉRIE SEM A ESTRUTURA (C-3): estrutura pintada virada para ar; o resto
    fica. Para ver/medir "o resto". Ver _derivar_serie_estrutura."""
    return _derivar_serie_estrutura(db, usuario, curation_id, pedido, extrair=False)


@router.post("/ficha/{curation_id}/extrair-estrutura", status_code=201)
def extrair_estrutura(
    curation_id: int,
    pedido: PedidoEstruturaDerivada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """SÉRIE SÓ DA ESTRUTURA (C-3): mantém as HU reais dentro da estrutura
    pintada e vira para ar tudo fora. Ver _derivar_serie_estrutura."""
    return _derivar_serie_estrutura(db, usuario, curation_id, pedido, extrair=True)


@router.post("/ficha/{curation_id}", status_code=201)
def criar(
    curation_id: int,
    dados: SegmentacaoEntrada,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)
    # radiografia e tomografia tem limites proprios (cada corte pintado da
    # tomografia e uma linha)
    na_tc = dados.plano is not None
    if not na_tc:
        segurar_imagem(db, ficha.orthanc_reference_id)
    total = (
        db.query(SegmentacaoCuradoria)
        .filter(
            SegmentacaoCuradoria.curation_id == ficha.id,
            SegmentacaoCuradoria.plano.isnot(None) if na_tc else SegmentacaoCuradoria.plano.is_(None),
        )
        .count()
    )
    limite = MAX_CORTES_PINTADOS_POR_FICHA if na_tc else MAX_SEGMENTACOES_POR_FICHA
    if total >= limite:
        raise HTTPException(
            status_code=422,
            detail=f"Limite de {limite} cortes pintados por tomografia." if na_tc else f"Limite de {limite} estruturas por imagem.",
        )
    png, largura, altura = _sanitizar(dados.mascara)
    if na_tc:
        conferir_escudo(escudo_da_estrutura(db, area_da_ficha(ficha, None), dados.nome), dados.plano, dados.corte, None, png)
    nova = SegmentacaoCuradoria(
        curation_id=ficha.id, nome=dados.nome.strip(), dente=dados.dente, cor=dados.cor,
        mascara=png, largura=largura, altura=altura, criado_por_id=usuario.id,
        plano=dados.plano, corte=dados.corte,
        limiar_min=dados.limiar_min, limiar_max=dados.limiar_max,
    )
    db.add(nova)
    db.flush()
    _registrar_auditoria(
        db, usuario.id, "segmentacao_criada", ficha.id, "sucesso",
        f"Estrutura '{nova.nome}' (id {nova.id}{', dente ' + str(nova.dente) if nova.dente else ''}) criada; "
        f"{pixels_pintados(png)} pixels pintados em {largura}x{altura}"
        + (f" no corte {nova.corte} do plano {nova.plano}." if na_tc else "."),
    )
    # a resposta antes do commit: depois dele, a versao ja podia ser a de um traco de outra aba (RDX-373)
    db.flush()
    saida = _saida(nova)
    db.commit()
    return saida


def conferir_versao(db: Session, s, esperada: Optional[datetime]) -> None:
    """Recusa gravar por cima de uma versao mais nova. A linha fica travada ate o
    fim do pedido: outra gravacao no mesmo instante espera a vez."""
    if esperada is None:
        return
    db.refresh(s, with_for_update=True)
    if s.atualizado_em != esperada:
        raise HTTPException(status_code=409, detail="A pintura mudou desde que esta versão foi guardada.")


def _segmentacao(db: Session, segmentacao_id: int, travar: bool = False) -> SegmentacaoCuradoria:
    """`travar`: quem vai gravar prende a pintura ANTES de escrever na auditoria, que e uma fila so.
    Na ordem contraria, duas gravacoes ao mesmo tempo esperavam uma pela outra (RDX-141)."""
    busca = db.query(SegmentacaoCuradoria).filter(SegmentacaoCuradoria.id == segmentacao_id)
    s = (busca.with_for_update() if travar else busca).first()
    if not s:
        raise HTTPException(status_code=404, detail="Estrutura não encontrada.")
    return s


@router.patch("/{segmentacao_id}")
def alterar(
    segmentacao_id: int,
    dados: SegmentacaoAlteracao,
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    imagem = imagem_da_pintura(db, SegmentacaoCuradoria, segmentacao_id) if dados.mascara is not None else None
    s = _segmentacao(db, segmentacao_id, travar=True)
    ficha = _ficha(db, s.curation_id)
    _exigir_pintor(usuario, ficha)
    conferir_versao(db, s, dados.versao_esperada)
    if dados.mascara is not None:
        conferir_imagem(db, SegmentacaoCuradoria, segmentacao_id, imagem)
    mudou = []
    nome_antes = s.nome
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
    png, largura, altura = _sanitizar(dados.mascara) if dados.mascara is not None else (None, 0, 0)
    conferir_escudo_na_mudanca(db, s, nome_antes, png)
    if png is not None:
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
            db, usuario.id, "segmentacao_alterada", ficha.id, "sucesso",
            f"Estrutura '{s.nome}' (id {s.id}) alterada: {', '.join(mudou)}.",
        )
        db.flush()
    saida = _saida(s)  # antes do commit, como em criar (RDX-373)
    db.commit()
    return saida


@router.delete("/ficha/{curation_id}/estrutura")
def apagar_estrutura_inteira(
    curation_id: int,
    nome: str = Query(min_length=1, max_length=60),
    usuario: User = Depends(obter_usuario_atual),
    db: Session = Depends(get_db),
):
    """RDX-156: a estrutura em todos os cortes da tomografia, de uma vez. Fica guardada por 30 dias."""
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)
    cortes = apagar_estrutura(db, ficha, None, nome)
    if cortes is None:
        raise HTTPException(status_code=404, detail="Esta estrutura não existe mais neste exame.")
    _registrar_auditoria(
        db, usuario.id, "segmentacao_estrutura_apagada", ficha.id, "sucesso",
        f"Estrutura '{nome.strip()}' apagada em todos os cortes ({cortes} pintados); da para recuperar por 30 dias.",
    )
    db.commit()
    return {"nome": nome.strip(), "cortes": cortes}


@router.get("/ficha/{curation_id}/apagadas")
def apagadas(curation_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)
    return {"itens": listar_apagadas(db, ficha, None)}


@router.post("/ficha/{curation_id}/apagadas/{lote}/recuperar")
def recuperar_apagada(curation_id: int, lote: str = Path(max_length=32), usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    ficha = _ficha(db, curation_id)
    _exigir_pintor(usuario, ficha)
    try:
        feito = recuperar_estrutura(db, ficha, None, lote, MAX_CORTES_PINTADOS_POR_FICHA)
    except NaoCabe as erro:
        raise HTTPException(status_code=422, detail=f"Não coube: o limite é de {MAX_CORTES_PINTADOS_POR_FICHA} cortes pintados por tomografia.") from erro
    except MascaraInvalida as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    if feito is None:
        raise HTTPException(status_code=404, detail="Esta estrutura não está mais guardada.")
    nome, cortes = feito
    _registrar_auditoria(
        db, usuario.id, "segmentacao_estrutura_recuperada", ficha.id, "sucesso", f"Estrutura '{nome}' recuperada em {cortes} cortes.",
    )
    db.commit()
    return {"nome": nome, "cortes": cortes}


@router.get("/{segmentacao_id}/versoes")
def versoes(segmentacao_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    """RDX-035: como esta pintura estava antes. Para voltar, a tela grava o desenho escolhido (PATCH)."""
    s = _segmentacao(db, segmentacao_id)
    _exigir_pintor(usuario, _ficha(db, s.curation_id))
    return {"itens": listar_versoes(db, s)}


@router.delete("/{segmentacao_id}")
def apagar(segmentacao_id: int, usuario: User = Depends(obter_usuario_atual), db: Session = Depends(get_db)):
    s = _segmentacao(db, segmentacao_id, travar=True)
    ficha = _ficha(db, s.curation_id)
    _exigir_pintor(usuario, ficha)
    _registrar_auditoria(
        db, usuario.id, "segmentacao_apagada", ficha.id, "sucesso", f"Estrutura '{s.nome}' (id {s.id}) apagada.",
    )
    db.delete(s)
    db.commit()
    return {"mensagem": "Estrutura apagada."}
