"""
RECONSTRUCAO PANORAMICA DA TOMOGRAFIA - rotas (pedido do Luciano,
23/11/2026). Para VISUALIZAR e ENSINAR (decisao dele): as imagens geradas
viram series novas DENTRO do estudo da tomografia; nao entram na fila de
curadoria nem na pesquisa como radiografia.

- GET  /reconstrucao/{ref}/geometria  -> medidas da tomografia (tela de tracar)
- GET  /reconstrucao/{ref}/axial.png  -> corte axial (MIP de uma faixa) para
                                         clicar os pontos da arcada
- GET  /reconstrucao/{ref}/plano.png  -> um corte axial, sagital ou coronal,
                                         para MARCAR a lesao no corte (23/11/2026)
- POST /reconstrucao/{ref}            -> gera a panoramica e os cortes
                                         transversais e grava no Orthanc
- GET  /reconstrucao/{ref}/lista      -> reconstrucoes ja feitas desse exame
- GET  /reconstrucao/{ref}/{rec}/panoramica(.png) -> a panoramica gerada,
                                         para marcar o canal mandibular
- POST /reconstrucao/{ref}/{rec}/canal -> desenha o canal na panoramica e nos
                                         cortes (series novas; 23/11/2026)
- POST /reconstrucao/{ref}/mpr         -> MPR: grava uma serie de cortes de um
                                         plano no mesmo estudo (30/11/2026, ponto 30)
- GET  /reconstrucao/{ref}/mpr         -> MPRs ja salvas desse exame (autoria e data)
- GET  /reconstrucao/{ref}/mpr/{id}/imagem.png?n= -> um corte de uma MPR salva
- POST /reconstrucao/serie/{serie_uid}/obliqua -> SERIE POR ANGULACAO (Estacao
                                         de trabalho, 30/11/2026, etapa 1b): cortes
                                         paralelos ao plano girado, gravados como
                                         serie nova de tomografia no mesmo estudo
- GET  /reconstrucao/serie/{serie_uid}/obliqua -> series por angulacao ja geradas

Quem pode: curador e administrador (quem escreve na curadoria). Ver as
series geradas segue a regra do estudo (portaria do visualizador).
Uma reconstrucao por vez no servidor (TRAVA): o calculo usa memoria e CPU,
e o resto do Radix nao pode ficar lento por causa dele.
"""

from __future__ import annotations

import io
import threading
from datetime import datetime, timezone
from typing import Annotated, Literal, NamedTuple

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from PIL import Image
from pydantic import BaseModel, Field
from pydicom.uid import generate_uid
from sqlalchemy.orm import Session

from app.core.cabecalhos import disposicao_de_arquivo
from app.core.database import devolver_conexao, get_db
from app.modules import orthanc_client
from app.modules.orthanc_references import chaves_da_serie
from app.modules.audit_logs import AuditLog
from app.modules.auth import PERFIS_CURADORIA_ESCRITA, exigir_perfis
from app.modules.orthanc_references import OrthancReference, visivel_para
from app.modules.reconstrucao import canal as desenho_canal
from app.modules.reconstrucao import fonte
from app.modules.reconstrucao.dicom_derivado import _estudo_da_pasta, gerar_instancia, gerar_instancia_reformatada, janela_da_serie
from app.modules.reconstrucao.lados import com_letras, lados_da_curva
from app.modules.reconstrucao.modelo import ReconstrucaoMPR, ReconstrucaoTomografia
from app.modules.reconstrucao.motor import (
    ESPESSURA_MAX,
    ESPESSURA_MIN,
    INTERVALO_MAX,
    INTERVALO_MIN,
    LARGURA_MAX,
    LARGURA_MIN,
    MPR_ESPESSURA_MAX,
    corte_obliquo,
    cortes_transversais,
    panoramica,
    PlanoObliquo,
    plano_obliquo,
)
from app.modules.users import User, perfil_texto

router = APIRouter(prefix="/reconstrucao", tags=["Reconstrução panorâmica (tomografia)"])

# uma reconstrucao por vez no servidor
TRAVA = threading.Lock()
# serie da panoramica = 9001, 9003...; cortes = 9002, 9004... (uma dupla por reconstrucao)
SERIE_BASE = 9001
# canal mandibular desenhado: panoramica = 9501, 9503...; cortes = 9502, 9504...
SERIE_BASE_CANAL = 9501
MARGEM_MM = 5.0  # folga ao redor da curva no recorte do volume
# MPR salva (30/11/2026): series 9801, 9802... (uma por MPR)
SERIE_BASE_MPR = 9801
NOME_PLANO = {"axial": "axial", "sagital": "sagital", "coronal": "coronal"}


def _perfil(usuario: User) -> str:
    return perfil_texto(usuario)


def _exame(db: Session, ref_id: int, usuario: User) -> OrthancReference:
    ref = db.query(OrthancReference).filter(OrthancReference.id == ref_id, OrthancReference.ativo.is_(True)).first()
    if not ref or not visivel_para(ref, usuario.id, _perfil(usuario)):
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    return ref


def _geometria(ref: OrthancReference) -> fonte.Geometria:
    try:
        return fonte.geometria(ref.orthanc_id)
    except ValueError as erro:  # NaoETomografia e multi-frame
        raise HTTPException(status_code=422, detail=str(erro)) from erro


@router.get("/{ref_id}/geometria")
def obter_geometria(ref_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)), db: Session = Depends(get_db)):
    g = _geometria(_exame(db, ref_id, usuario))
    dz, dy, dx = g.espacamento
    return {
        "cortes": len(g.ids),
        "linhas": g.linhas,
        "colunas": g.colunas,
        "espacamento_mm": [dz, dy, dx],
        "altura_mm": (len(g.ids) - 1) * dz,
        "calibrado": g.calibrado,
        # a Estacao pode estar com OUTRA serie do exame aberta: so com a mesma
        # serie o numero do corte vale nas duas telas (RDX-031)
        "serie_uid": str(getattr(g.primeiro, "SeriesInstanceUID", "")),
        "limites": {
            "espessura_mm": [ESPESSURA_MIN, ESPESSURA_MAX],
            "intervalo_mm": [INTERVALO_MIN, INTERVALO_MAX],
            "largura_mm": [LARGURA_MIN, LARGURA_MAX],
        },
    }


@router.get("/{ref_id}/plano.png")
def obter_plano(
    ref_id: int,
    plano: Literal["axial", "sagital", "coronal"] = Query(...),
    indice: int = Query(..., ge=0, le=100000),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """Um corte de um plano (axial, sagital ou coronal), para o curador marcar
    a lesao no corte onde ela aparece melhor (pedido do Luciano, 23/11/2026)."""
    ref = _exame(db, ref_id, usuario)
    devolver_conexao(db)  # BUG-15: a imagem pode demorar; o banco nao espera
    g = _geometria(ref)
    try:
        img = fonte.imagem_do_plano(g, plano, indice)
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    saida = io.BytesIO()
    Image.fromarray(img).save(saida, format="PNG")
    return Response(
        content=saida.getvalue(),
        media_type="image/png",
        headers={
            "Content-Disposition": disposicao_de_arquivo(f"radix-imago-tomografia-{ref_id}-{plano}-{indice}.png"),
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/{ref_id}/axial.png")
def obter_axial(
    ref_id: int,
    altura_mm: float = Query(..., ge=0),
    espessura_mm: float = Query(10.0, ge=0, le=40),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    g = _geometria(_exame(db, ref_id, usuario))
    # 23/11/2026: com o volume pronto na memoria, o corte sai na hora (a roda
    # do mouse passa os cortes sem esperar o Orthanc); senao, o caminho lento
    # e o volume comeca a ser montado em segundo plano
    try:
        escala = fonte.axial_da_memoria(g, altura_mm, espessura_mm)
        if escala is None:
            fonte.preparar_volume(g)
            img = fonte.corte_axial_mip(g, altura_mm, espessura_mm)
            baixo, alto = np.percentile(img, [1, 99.7])
            escala = np.clip((img - baixo) / max(float(alto - baixo), 1.0) * 255, 0, 255).astype(np.uint8)
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    saida = io.BytesIO()
    Image.fromarray(escala).save(saida, format="PNG")
    return Response(
        content=saida.getvalue(),
        media_type="image/png",
        headers={
            "Content-Disposition": disposicao_de_arquivo(f"radix-imago-tomografia-{ref_id}-axial.png"),
            "Cache-Control": "private, max-age=300",
        },
    )


class PedidoReconstrucao(BaseModel):
    # pontos clicados no corte axial, em PIXELS (coluna, linha)
    pontos_px: list[tuple[float, float]] = Field(..., min_length=3, max_length=60)
    espessura_mm: float = Field(10.0, ge=ESPESSURA_MIN, le=ESPESSURA_MAX)
    intervalo_mm: float = Field(1.0, ge=INTERVALO_MIN, le=INTERVALO_MAX)
    largura_mm: float = Field(40.0, ge=LARGURA_MIN, le=LARGURA_MAX)
    # projecao da faixa da panoramica (em HU): media (padrao), mip ou minip
    modo: Literal["media", "mip", "minip"] = "media"


class ImagensPanoramica(NamedTuple):
    panoramica: np.ndarray
    cortes: list
    passo: float
    #: letras das pontas (esquerda e direita da imagem); None = nao da para dizer
    lados: tuple[str, str] | None = None


def calcular_panoramica(g: fonte.Geometria, pedido: PedidoReconstrucao) -> ImagensPanoramica:
    """a panoramica e os cortes transversais a partir dos pontos clicados no
    axial (em PIXELS da serie). Usada pela Curadoria e pela Estacao de
    trabalho (04/12/2026, pasta pessoal ou serie no estudo)."""
    dz, dy, dx = g.espacamento
    pontos = np.array(pedido.pontos_px, dtype=np.float64)
    if np.any(pontos[:, 0] < 0) or np.any(pontos[:, 0] > g.colunas - 1) or np.any(pontos[:, 1] < 0) or np.any(pontos[:, 1] > g.linhas - 1):
        raise HTTPException(status_code=422, detail="Há pontos fora do corte axial; marque a arcada dentro da imagem.")
    # recorte do volume: a regiao da curva + a faixa/largura + folga
    folga_mm = max(pedido.espessura_mm, pedido.largura_mm) / 2 + MARGEM_MM
    l0 = int(np.floor(pontos[:, 1].min() - folga_mm / dy))
    l1 = int(np.ceil(pontos[:, 1].max() + folga_mm / dy)) + 1
    c0 = int(np.floor(pontos[:, 0].min() - folga_mm / dx))
    c1 = int(np.ceil(pontos[:, 0].max() + folga_mm / dx)) + 1
    l0, c0 = max(0, l0), max(0, c0)
    try:
        volume = fonte.carregar_volume(g, (l0, l1, c0, c1))
        # pontos em mm a partir do canto do recorte
        pontos_mm = [((c - c0) * dx, (r - l0) * dy) for c, r in pontos]
        pano, passo = panoramica(volume, pontos_mm, espessura_mm=pedido.espessura_mm, modo=pedido.modo)
        cortes, _ = cortes_transversais(volume, pontos_mm, intervalo_mm=pedido.intervalo_mm,
                                        largura_mm=pedido.largura_mm, passo_mm=passo)
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    lados = lados_da_curva(pontos)
    return ImagensPanoramica(com_letras(pano, lados), cortes, passo, lados)


class PanoramicaGravada(NamedTuple):
    serie_panoramica_uid: str
    serie_cortes_uid: str
    instancias: list[str]
    bytes_gravados: int


def gravar_panoramica(g: fonte.Geometria, imagens: ImagensPanoramica, pedido: PedidoReconstrucao, numero_pano: int,
                      estudo_destino: str | None = None, prefixo: str = "RADIX") -> PanoramicaGravada:
    """grava a panoramica (serie numero_pano) e os cortes (numero_pano + 1) no
    Orthanc; com `estudo_destino`, no estudo privado da pasta pessoal"""
    uid_pano, uid_cortes = generate_uid(), generate_uid()
    derivacao = (
        f"Reconstrucao panoramica (Radix Imago) da serie {g.primeiro.SeriesInstanceUID}: curva por "
        f"{len(pedido.pontos_px)} pontos, faixa de {pedido.espessura_mm:g} mm (media), pixel {imagens.passo:g} mm."
    )
    enviados: list[str] = []
    total = 0
    try:
        conteudo = gerar_instancia(g.primeiro, imagens.panoramica, imagens.passo, uid_pano, numero_pano,
                                   f"{prefixo} - Panorâmica reconstruída (TC)", 1, derivacao, estudo_uid=estudo_destino,
                                   lados=imagens.lados)
        enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
        total += len(conteudo)
        for i, corte in enumerate(imagens.cortes, start=1):
            conteudo = gerar_instancia(
                g.primeiro, corte, imagens.passo, uid_cortes, numero_pano + 1, f"{prefixo} - Cortes transversais (TC)", i,
                f"Corte transversal a arcada (Radix Imago), da lingual (esquerda) para a vestibular (direita); "
                f"largura {pedido.largura_mm:g} mm, a cada {pedido.intervalo_mm:g} mm.",
                comentario=f"Corte {i}: {(i - 1) * pedido.intervalo_mm:g} mm ao longo da arcada (do 1º ponto marcado).",
                estudo_uid=estudo_destino,
            )
            enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
            total += len(conteudo)
    except Exception:
        # falhou no meio: o que ja foi para o Orthanc sai (nada pela metade)
        for ident in enviados:
            try:
                orthanc_client.excluir_instancia(ident)
            except Exception:  # noqa: BLE001, S110 - a limpeza e o melhor esforco
                pass
        raise
    return PanoramicaGravada(uid_pano, uid_cortes, enviados, total)


class RecorteGravado(NamedTuple):
    serie_uid: str          # SeriesInstanceUID da série nova (recorte)
    instancias: list[str]   # IDs internos (Orthanc) das instâncias gravadas
    bytes_gravados: int
    primeiro: int           # 1-based, inclusivo
    ultimo: int
    total_origem: int       # quantos cortes a série original tinha
    pixel_origem_mm: float  # RDX-071: tamanho do pixel com que a cópia foi gravada


def recortar_cortes(orthanc_id_exame: str, serie_uid: str, primeiro: int, ultimo: int,
                    nome: str, numero_serie: int, estudo_destino: str) -> RecorteGravado:
    """
    RECORTE DE CORTES (08/12/2026, item do plano da Estação): copia um
    intervalo contíguo [primeiro..ultimo] (1-based, inclusivo) dos cortes da
    série original para uma série NOVA no estudo PRIVADO da pasta pessoal.

    Diferente da reformatação/panorâmica, NÃO recalcula pixels: clona o DICOM
    original de cada corte e só troca os identificadores (novo SOP/Série,
    estudo privado) e a descrição, preservando pixels, espaçamento e janela -
    o recorte é fiel ao exame. Se o curador calibrou a série, a cópia leva a
    escala calibrada (RDX-069), senão as medidas nela voltariam a errar. A imagem já está anonimizada (curadoria), então
    copiar os cortes para o estudo privado do dono é seguro.

    `orthanc_id_exame`: a instância representativa do exame (ref.orthanc_id);
    dela chegamos à série (ParentSeries) e aos cortes em ordem espacial - o
    mesmo caminho que o carregamento do volume usa (fonte.geometria).
    """
    from pydicom import dcmread
    from pydicom.dataset import Dataset
    from pydicom.sequence import Sequence

    serie_interna = orthanc_client.obter_detalhes_instancia(orthanc_id_exame).get("ParentSeries")
    if not serie_interna:
        raise ValueError("Série não encontrada no Orthanc.")
    ordenados = orthanc_client.listar_cortes_ordenados(serie_interna)
    total = len(ordenados)
    if total == 0:
        raise ValueError("A série não tem cortes para recortar.")
    ordenados = fonte.de_baixo_para_cima(ordenados)[0]  # o numero e o que a tela mostra (N2-06)
    if not (1 <= primeiro <= ultimo <= total):
        raise ValueError(f"Intervalo inválido: cortes {primeiro} a {ultimo}; a série tem {total} cortes.")

    selecionados = ordenados[primeiro - 1:ultimo]
    nova_uid = generate_uid()
    descricao = (f"RADIX - Minha recorte {nome}".strip())[:64]
    derivacao = f"Recorte dos cortes {primeiro} a {ultimo} da série {serie_uid} (Radix Imago)."
    escala: fonte.Escala | None = None  # uma so para a serie inteira
    enviados: list[str] = []
    total_bytes = 0
    try:
        for i, oid in enumerate(selecionados, start=1):
            ds = dcmread(io.BytesIO(orthanc_client.obter_arquivo_instancia(oid)))
            if escala is None:
                escala = fonte.escala_da_serie(ds)
            _estudo_da_pasta(ds, estudo_destino)
            novo_sop = generate_uid()
            if ds.file_meta is not None:
                ds.file_meta.MediaStorageSOPInstanceUID = novo_sop
            ds.SOPInstanceUID = novo_sop
            ds.SeriesInstanceUID = nova_uid
            ds.SeriesNumber = numero_serie
            ds.InstanceNumber = i
            ds.SeriesDescription = descricao
            # marca como derivada (não é mais a aquisição original); mantém os
            # demais termos de ImageType, se houver, depois de DERIVED/SECONDARY
            tipos_extra = list(getattr(ds, "ImageType", []))[2:]
            ds.ImageType = ["DERIVED", "SECONDARY", *tipos_extra]
            ds.DerivationDescription = derivacao[:1024]
            fonte.gravar_na_escala(ds, escala)
            ref_orig = Dataset()
            ref_orig.SeriesInstanceUID = serie_uid
            ds.ReferencedSeriesSequence = Sequence([ref_orig])
            saida = io.BytesIO()
            ds.save_as(saida, enforce_file_format=True)
            conteudo = saida.getvalue()
            enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
            total_bytes += len(conteudo)
    except Exception:
        # falhou no meio: tira do Orthanc o que já subiu (nada pela metade)
        for ident in enviados:
            try:
                orthanc_client.excluir_instancia(ident)
            except Exception:  # noqa: BLE001, S110 - limpeza é melhor esforço
                pass
        raise
    pixel = fonte.pixel_do_arquivo(ds)
    return RecorteGravado(nova_uid, enviados, total_bytes, primeiro, ultimo, total, pixel[1] if pixel else 1.0)


# --------------------------------------------------------------------- subtração de estrutura (ensino/pesquisa)
AR_HU = -1000.0  # densidade do ar — o "fundo" da tomografia


def _valor_de_ar(ds) -> int:
    """Valor BRUTO de pixel que, pela calibração do corte (RescaleSlope/Intercept),
    corresponde a ar (-1000 HU), limitado à faixa do tipo de pixel do arquivo."""
    slope = float(getattr(ds, "RescaleSlope", 1) or 1)
    intercept = float(getattr(ds, "RescaleIntercept", 0) or 0)
    bruto = (AR_HU - intercept) / (slope if slope else 1.0)
    bits = int(getattr(ds, "BitsStored", 16) or 16)
    assinado = int(getattr(ds, "PixelRepresentation", 0) or 0) == 1
    if assinado:
        menor, maior = -(2 ** (bits - 1)), 2 ** (bits - 1) - 1
    else:
        menor, maior = 0, 2 ** bits - 1
    return int(max(menor, min(maior, round(bruto))))


class SerieDerivadaEstrutura(NamedTuple):
    serie_uid: str          # SeriesInstanceUID da série nova
    instancias: list[str]   # IDs internos (Orthanc) das instâncias gravadas
    bytes_gravados: int
    cortes_alterados: int   # em quantos cortes a estrutura apareceu
    total_cortes: int


def _gerar_serie_estrutura(g: fonte.Geometria, mascara: np.ndarray, numero_serie: int,
                           estudo_destino: str, serie_origem_uid: str, *, manter_dentro: bool,
                           descricao: str, derivacao: str) -> SerieDerivadaEstrutura:
    """
    Clona a tomografia corte a corte e vira para AR (-1000 HU) uma parte dos
    voxels, salvando como série NOVA (DERIVED/SECONDARY) no estudo privado da
    pasta pessoal. A máscara é o volume 0/1 (cortes × linhas × colunas) no MESMO
    grid de `g` (fonte.geometria), então máscara[k] casa com o corte g.ids[k].
    - manter_dentro=False (SUBTRAÇÃO): vira para ar só os voxels DA estrutura
      (o resto fica); cortes sem estrutura não mudam.
    - manter_dentro=True  (EXTRAÇÃO): vira para ar tudo FORA da estrutura,
      mantendo as HU reais dentro; todo corte é reescrito (os sem estrutura
      ficam só de ar).
    A tomografia original não muda. Série calibrada: a cópia leva a escala
    calibrada (g.escala, RDX-069).
    """
    from pydicom import dcmread
    from pydicom.dataset import Dataset
    from pydicom.sequence import Sequence

    if mascara.shape[0] != len(g.ids):
        raise ValueError("A máscara não corresponde à tomografia (número de cortes diferente).")
    nova_uid = generate_uid()
    descricao = descricao[:64]
    derivacao = derivacao[:1024]
    enviados: list[str] = []
    total_bytes = 0
    com_estrutura = 0
    try:
        for i, oid in enumerate(g.ids, start=1):
            ds = dcmread(io.BytesIO(orthanc_client.obter_arquivo_instancia(oid)))
            sintaxe = getattr(getattr(ds, "file_meta", None), "TransferSyntaxUID", None)
            if sintaxe is not None and sintaxe.is_compressed:
                ds.decompress()
            m = mascara[i - 1]
            tem = bool(m.any())
            if tem:
                com_estrutura += 1
            # extração reescreve todo corte (ar fora); subtração só onde há estrutura
            if manter_dentro or tem:
                arr = ds.pixel_array
                if m.shape != arr.shape:
                    redim = Image.fromarray(((m > 0).astype(np.uint8) * 255)).resize(
                        (arr.shape[1], arr.shape[0]), Image.NEAREST)
                    m = np.asarray(redim) > 127
                arr = arr.copy()
                onde_ar = (m <= 0) if manter_dentro else (m > 0)
                arr[onde_ar] = _valor_de_ar(ds)
                ds.PixelData = arr.tobytes()
            novo_sop = generate_uid()
            if ds.file_meta is not None:
                ds.file_meta.MediaStorageSOPInstanceUID = novo_sop
            ds.SOPInstanceUID = novo_sop
            ds.SeriesInstanceUID = nova_uid
            ds.SeriesNumber = numero_serie
            ds.InstanceNumber = i
            ds.SeriesDescription = descricao
            tipos_extra = list(getattr(ds, "ImageType", []))[2:]
            ds.ImageType = ["DERIVED", "SECONDARY", *tipos_extra]
            ds.DerivationDescription = derivacao
            fonte.gravar_na_escala(ds, g.escala)
            ref_orig = Dataset()
            ref_orig.SeriesInstanceUID = serie_origem_uid
            ds.ReferencedSeriesSequence = Sequence([ref_orig])
            _estudo_da_pasta(ds, estudo_destino)
            saida = io.BytesIO()
            ds.save_as(saida, enforce_file_format=True)
            conteudo = saida.getvalue()
            enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
            total_bytes += len(conteudo)
    except Exception:
        # falhou no meio: tira do Orthanc o que já subiu (nada pela metade)
        for ident in enviados:
            try:
                orthanc_client.excluir_instancia(ident)
            except Exception:  # noqa: BLE001, S110 - limpeza é melhor esforço
                pass
        raise
    return SerieDerivadaEstrutura(nova_uid, enviados, total_bytes, com_estrutura, len(g.ids))


def gerar_serie_subtraida(g: fonte.Geometria, mascara: np.ndarray, nome: str,
                          numero_serie: int, estudo_destino: str, serie_origem_uid: str) -> SerieDerivadaEstrutura:
    """SÉRIE SEM A ESTRUTURA (ensino/pesquisa, 20/12/2026): estrutura pintada
    virada para ar; o resto fica. Ver _gerar_serie_estrutura."""
    descricao = f"RADIX - Sem estrutura {nome}".strip()
    derivacao = (f"Estrutura pintada removida (voxels -> ar) da serie {serie_origem_uid} "
                 "(Radix Imago - ensino e pesquisa).")
    return _gerar_serie_estrutura(g, mascara, numero_serie, estudo_destino, serie_origem_uid,
                                  manter_dentro=False, descricao=descricao, derivacao=derivacao)


def gerar_serie_extraida(g: fonte.Geometria, mascara: np.ndarray, nome: str,
                         numero_serie: int, estudo_destino: str, serie_origem_uid: str) -> SerieDerivadaEstrutura:
    """SÉRIE SÓ DA ESTRUTURA (ensino/pesquisa, 20/12/2026): mantém as HU reais
    dentro da estrutura pintada e vira para ar tudo fora. Ver _gerar_serie_estrutura."""
    descricao = f"RADIX - So a estrutura {nome}".strip()
    derivacao = (f"So a estrutura pintada (resto -> ar, HU reais dentro) da serie {serie_origem_uid} "
                 "(Radix Imago - ensino e pesquisa).")
    return _gerar_serie_estrutura(g, mascara, numero_serie, estudo_destino, serie_origem_uid,
                                  manter_dentro=True, descricao=descricao, derivacao=derivacao)


def _publicar_panoramica(db: Session, ref: OrthancReference, pedido: PedidoReconstrucao, usuario: User) -> dict:
    """panoramica + cortes como series NOVAS no estudo da tomografia (curadoria)"""
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        g = _geometria(ref)
        imagens = calcular_panoramica(g, pedido)
        anteriores = db.query(ReconstrucaoTomografia).filter(ReconstrucaoTomografia.orthanc_reference_id == ref.id).count()
        numero_pano = SERIE_BASE + 2 * anteriores
        gravada = gravar_panoramica(g, imagens, pedido, numero_pano)
        parametros = {
            "pontos_px": [list(p) for p in pedido.pontos_px],
            "espessura_mm": pedido.espessura_mm,
            "intervalo_mm": pedido.intervalo_mm,
            "largura_mm": pedido.largura_mm,
            "tamanho_pixel_mm": imagens.passo,
            "pixel_origem_mm": g.espacamento[2],
        }
        rec = ReconstrucaoTomografia(
            orthanc_reference_id=ref.id, criado_por_id=usuario.id, parametros=parametros,
            serie_panoramica_uid=gravada.serie_panoramica_uid, serie_cortes_uid=gravada.serie_cortes_uid,
            total_cortes=len(imagens.cortes), tamanho_pixel_mm=imagens.passo, instancias_orthanc=gravada.instancias,
        )
        db.add(rec)
        db.add(AuditLog(
            usuario_id=usuario.id, acao="reconstrucao_panoramica", entidade="orthanc_reference", entidade_id=ref.id,
            resultado="sucesso",
            detalhes=(f"Panoramica + {len(imagens.cortes)} cortes transversais gerados (series {numero_pano} e {numero_pano + 1}); "
                      f"faixa {pedido.espessura_mm:g} mm, intervalo {pedido.intervalo_mm:g} mm, largura {pedido.largura_mm:g} mm."),
        ))
        db.commit()
        db.refresh(rec)
        return {
            "id": rec.id,
            # 05/12/2026: a Estacao usa para abrir "Marcar canal mandibular"
            "ref_id": ref.id,
            "serie_panoramica_uid": gravada.serie_panoramica_uid,
            "serie_cortes_uid": gravada.serie_cortes_uid,
            "total_cortes": len(imagens.cortes),
            "tamanho_pixel_mm": imagens.passo,
        }
    finally:
        TRAVA.release()


@router.post("/{ref_id}", status_code=201)
def gerar_reconstrucao(
    ref_id: int,
    pedido: PedidoReconstrucao,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    return _publicar_panoramica(db, _exame(db, ref_id, usuario), pedido, usuario)


@router.post("/serie/{serie_uid}/panoramica", status_code=201)
def gerar_panoramica_da_serie(
    pedido: PedidoReconstrucao,
    serie_uid: str = Path(..., max_length=64, pattern=r"^[0-9.]+$"),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """ESTACAO DE TRABALHO (04/12/2026): a mesma panoramica da Curadoria, com
    os pontos clicados no axial da Estacao, que conhece a serie (nao a ficha)"""
    # o banco guarda o ID interno do Orthanc; a Estacao manda o UID DICOM (BUG-03)
    refs = (db.query(OrthancReference)
            .filter(OrthancReference.series_instance_uid.in_(chaves_da_serie(serie_uid)), OrthancReference.ativo.is_(True))
            .order_by(OrthancReference.id).all())
    ref = next((r for r in refs if visivel_para(r, usuario.id, _perfil(usuario))), None)
    if not ref:
        raise HTTPException(status_code=404, detail="Série não encontrada (ou é uma série gerada: use a série original da tomografia).")
    return _publicar_panoramica(db, ref, pedido, usuario)


@router.get("/{ref_id}/lista")
def listar_reconstrucoes(ref_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)), db: Session = Depends(get_db)):
    ref = _exame(db, ref_id, usuario)
    linhas = (
        db.query(ReconstrucaoTomografia)
        .filter(ReconstrucaoTomografia.orthanc_reference_id == ref.id)
        .order_by(ReconstrucaoTomografia.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "criado_em": r.criado_em.isoformat() if r.criado_em else None,
            "serie_panoramica_uid": r.serie_panoramica_uid,
            "serie_cortes_uid": r.serie_cortes_uid,
            "total_cortes": r.total_cortes,
            "tamanho_pixel_mm": r.tamanho_pixel_mm,
            "parametros": r.parametros,
            "canal": ({"tracados": r.canal.get("tracados"), "criado_em": r.canal.get("criado_em")} if r.canal else None),
        }
        for r in linhas
    ]


# --------------------------------------------------------------------- canal mandibular
def _reconstrucao(db: Session, ref_id: int, rec_id: int, usuario: User) -> tuple[OrthancReference, ReconstrucaoTomografia]:
    ref = _exame(db, ref_id, usuario)
    rec = db.query(ReconstrucaoTomografia).filter(
        ReconstrucaoTomografia.id == rec_id, ReconstrucaoTomografia.orthanc_reference_id == ref.id
    ).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Reconstrução não encontrada.")
    return ref, rec


def _ler_derivada(orthanc_id: str):
    try:
        return fonte.ler_corte(orthanc_id)
    except Exception as erro:  # noqa: BLE001 - instancia apagada do Orthanc
        raise HTTPException(status_code=409, detail="As imagens desta reconstrução não estão mais no Orthanc; gere de novo.") from erro


@router.get("/{ref_id}/{rec_id}/panoramica")
def obter_panoramica(ref_id: int, rec_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
                     db: Session = Depends(get_db)):
    _, rec = _reconstrucao(db, ref_id, rec_id, usuario)
    pano = fonte.ler_corte(rec.instancias_orthanc[0], so_cabecalho=True)
    return {
        "largura": int(pano.Columns),
        "altura": int(pano.Rows),
        "tamanho_pixel_mm": rec.tamanho_pixel_mm,
        "canal": {"tracados": rec.canal.get("tracados")} if rec.canal else None,
    }


@router.get("/{ref_id}/{rec_id}/panoramica.png")
def obter_panoramica_png(ref_id: int, rec_id: int, usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
                         db: Session = Depends(get_db)):
    _, rec = _reconstrucao(db, ref_id, rec_id, usuario)
    cinza = desenho_canal.em_rgb(_ler_derivada(rec.instancias_orthanc[0]).pixel_array.astype(np.float32))[:, :, 0]
    saida = io.BytesIO()
    Image.fromarray(cinza).save(saida, format="PNG")
    return Response(
        content=saida.getvalue(),
        media_type="image/png",
        headers={
            "Content-Disposition": disposicao_de_arquivo(f"radix-imago-tomografia-{ref_id}-panoramica-{rec_id}.png"),
            "Cache-Control": "private, max-age=300",
        },
    )


class PedidoCanal(BaseModel):
    # ate 2 tracados (os dois lados); pontos em PIXELS da panoramica (coluna, linha)
    tracados: list[list[tuple[float, float]]] = Field(..., min_length=1, max_length=desenho_canal.MAX_TRACADOS)


@router.post("/{ref_id}/{rec_id}/canal", status_code=201)
def marcar_canal(
    ref_id: int,
    rec_id: int,
    pedido: PedidoCanal,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    ref, rec = _reconstrucao(db, ref_id, rec_id, usuario)
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        pano_ds = _ler_derivada(rec.instancias_orthanc[0])
        pano = pano_ds.pixel_array.astype(np.float32)
        altura, largura = pano.shape
        try:
            tracados = [desenho_canal.linha_do_canal(t, largura, altura) for t in pedido.tracados]
        except ValueError as erro:
            raise HTTPException(status_code=422, detail=str(erro)) from erro
        params = rec.parametros or {}
        passo = float(rec.tamanho_pixel_mm)
        intervalo = float(params.get("intervalo_mm", 1.0))
        meia_faixa = max(1, int(round(float(params.get("espessura_mm", 10.0)) / 2 / passo)))

        anteriores = [(r.canal or {}).get("numero_serie", 0) for r in db.query(ReconstrucaoTomografia).filter(
            ReconstrucaoTomografia.orthanc_reference_id == ref.id, ReconstrucaoTomografia.canal.isnot(None)).all()]
        numero = max([SERIE_BASE_CANAL - 2, *anteriores]) + 2
        uid_pano, uid_cortes = generate_uid(), generate_uid()
        n_tracados = len(pedido.tracados)
        derivacao = (
            f"Canal mandibular marcado por curador (Radix Imago) sobre a panoramica reconstruida "
            f"{rec.serie_panoramica_uid}: {n_tracados} tracado(s). Material de ensino, nao diagnostico."
        )
        enviados = [orthanc_client.enviar_instancia(gerar_instancia(
            pano_ds, desenho_canal.panoramica_com_canal(pano, pedido.tracados), passo, uid_pano, numero,
            "RADIX - Panorâmica com canal (TC)", 1, derivacao, lados=lados_da_curva(params.get("pontos_px") or []),
        ))["ID"]]
        for i, oid in enumerate(rec.instancias_orthanc[1:1 + rec.total_cortes], start=1):
            corte = _ler_derivada(oid)
            coluna = desenho_canal.coluna_do_corte(i, intervalo, passo, largura)
            marcas = desenho_canal.alturas_na_coluna(tracados, coluna)
            enviados.append(orthanc_client.enviar_instancia(gerar_instancia(
                corte, desenho_canal.corte_com_canal(corte.pixel_array.astype(np.float32), marcas, meia_faixa), passo,
                uid_cortes, numero + 1, "RADIX - Cortes com canal (TC)", i,
                "Corte transversal com a ALTURA do canal mandibular marcada sobre a faixa da panoramica "
                "(a panoramica nao define a posicao vestibulolingual do canal).",
                comentario=str(getattr(corte, "ImageComments", "")),
            ))["ID"])
        # marcar de novo cria outras series; as de antes continuam no exame (RDX-070)
        do_canal = rec.canal or {}
        anteriores_uid = [*do_canal.get("series_anteriores", []), *(do_canal[k] for k in ("serie_panoramica_uid", "serie_cortes_uid") if k in do_canal)]
        rec.canal = {
            "tracados": [[list(p) for p in t] for t in pedido.tracados],
            "serie_panoramica_uid": uid_pano,
            "serie_cortes_uid": uid_cortes,
            "series_anteriores": anteriores_uid,
            "numero_serie": numero,
            "criado_por_id": usuario.id,
            "criado_em": datetime.now(timezone.utc).isoformat(),
        }
        rec.instancias_orthanc = [*rec.instancias_orthanc, *enviados]
        db.add(AuditLog(
            usuario_id=usuario.id, acao="marcacao_canal_mandibular", entidade="orthanc_reference", entidade_id=ref.id,
            resultado="sucesso",
            detalhes=(f"Canal mandibular ({n_tracados} tracado(s)) desenhado na reconstrucao {rec.id}: "
                      f"series {numero} e {numero + 1} ({len(enviados) - 1} cortes)."),
        ))
        db.commit()
        return {
            "id": rec.id,
            "serie_panoramica_uid": uid_pano,
            "serie_cortes_uid": uid_cortes,
            "total_cortes": len(enviados) - 1,
        }
    finally:
        TRAVA.release()


def instancias_derivadas(db: Session) -> set[str]:
    """IDs (Orthanc) de todas as instancias geradas por reconstrucao - a
    sincronizacao com o Orthanc nao as importa como imagens novas."""
    ids: set[str] = set()
    for (lista,) in db.query(ReconstrucaoTomografia.instancias_orthanc).all():
        ids.update(lista or [])
    for (lista,) in db.query(ReconstrucaoMPR.instancias_orthanc).all():
        ids.update(lista or [])
    # 01/12/2026: o que cada pessoa gera na propria pasta (pasta.py)
    from app.modules.pasta import PastaItem

    for (lista,) in db.query(PastaItem.instancias_orthanc).all():
        ids.update(lista or [])
    return ids


# --------------------------------------------------------------------- exportacao
class AvisoExportacao(BaseModel):
    """quantas marcacoes e medidas foram no arquivo JSON"""
    marcacoes: int = Field(..., ge=0, le=10000)
    medidas: int = Field(..., ge=0, le=10000)


@router.post("/{ref_id}/exportacao", status_code=201)
def registrar_exportacao(
    ref_id: int,
    aviso: AvisoExportacao,
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    """EXPORTACAO NA AUDITORIA (pedido do Luciano, 24/11/2026: "registrar
    auditoria"): o arquivo JSON das marcacoes da tomografia e montado no
    navegador; antes de baixar, a tela avisa aqui e fica registrado quem
    exportou, de qual exame e quantas marcacoes e medidas. Sem o registro, a
    tela nao baixa o arquivo."""
    ref = _exame(db, ref_id, usuario)
    db.add(AuditLog(
        usuario_id=usuario.id, acao="exportacao_marcacoes_tc", entidade="orthanc_reference", entidade_id=ref.id,
        resultado="sucesso",
        detalhes=f"Exportação JSON das marcações da tomografia: {aviso.marcacoes} marcações e {aviso.medidas} medidas.",
    ))
    db.commit()
    return {"registrado": True}

# --------------------------------------------------------------------- registros de serie (MPR)
# 05/12/2026: a tela MPR antiga da Curadoria (frontend /curadoria/mpr) e as
# rotas dela (POST/GET /{ref}/mpr e /{ref}/mpr/{id}/imagem.png) foram
# REMOVIDAS - a Estacao de trabalho faz isso (serie por angulacao, abaixo).
# O registro (ReconstrucaoMPR) e as series ja gravadas continuam.
def _nome_autor(db: Session, usuario_id: int | None) -> str | None:
    if usuario_id is None:
        return None
    u = db.get(User, usuario_id)
    return u.nome if u else None


def _mpr_saida(db: Session, r: ReconstrucaoMPR) -> dict:
    return {
        "id": r.id,
        "plano": r.plano,
        "criado_em": r.criado_em.isoformat() if r.criado_em else None,
        "criado_por": _nome_autor(db, r.criado_por_id),
        "numero_serie": r.numero_serie,
        "serie_uid": r.serie_uid,
        "total_cortes": r.total_cortes,
        "tamanho_pixel_mm": r.tamanho_pixel_mm,
        "parametros": r.parametros,
    }


# --------------------------------------------------------------------- serie por angulacao
# ESTACAO DE TRABALHO, ETAPA 1b (30/11/2026; pedido do Luciano: "gerar series
# originadas do volume pela angulacao desejada, diferente da aquisicao
# original"). A Estacao manda o plano girado (normal, cima e um ponto do
# corte, em mm do paciente) e o trecho; o servidor gera os cortes paralelos
# na resolucao do menor voxel e grava uma SERIE NOVA DE TOMOGRAFIA
# (reformatada, com posicao e orientacao) no MESMO ESTUDO. A tomografia
# original nao muda; quem fez e quando ficam registrados (reconstrucoes_mpr,
# plano "obliquo") e na auditoria. Quem pode: curador e administrador.
UID_DICOM = r"^[0-9.]{1,64}$"
Vetor3 = Annotated[list[float], Field(min_length=3, max_length=3)]


class PedidoObliquo(BaseModel):
    normal: Vetor3
    cima: Vetor3
    centro: Vetor3
    inicio_mm: float = Field(-10.0, ge=-300, le=300)
    fim_mm: float = Field(10.0, ge=-300, le=300)
    intervalo_mm: float = Field(1.0, ge=INTERVALO_MIN, le=INTERVALO_MAX)
    espessura_mm: float = Field(0.0, ge=0, le=MPR_ESPESSURA_MAX)
    modo: Literal["media", "mip", "minip"] = "media"
    # nome curto da serie (ex.: "Longo eixo do 36"); so letras, numeros e pontuacao simples
    nome: str = Field("", max_length=40, pattern=r"^[\w\s.,()/+-]*$")


def _exame_da_serie(db: Session, serie_uid: str, usuario: User) -> OrthancReference:
    # o banco guarda o ID interno do Orthanc; a Estacao manda o UID DICOM (BUG-03)
    refs = (db.query(OrthancReference)
            .filter(OrthancReference.series_instance_uid.in_(chaves_da_serie(serie_uid)), OrthancReference.ativo.is_(True))
            .order_by(OrthancReference.id).all())
    perfil = _perfil(usuario)
    for ref in refs:
        if visivel_para(ref, usuario.id, perfil):
            return ref
    raise HTTPException(status_code=404, detail="Série não encontrada (ou é uma série gerada: use a série original da tomografia).")


class ResultadoObliqua(NamedTuple):
    plano: PlanoObliquo
    serie_uid: str
    instancias: list[str]
    faixa: str
    estudo_uid: str
    bytes_gravados: int
    pixel_origem_mm: float  # RDX-071: tamanho do pixel da tomografia na hora de gerar


def calcular_obliqua(ref: OrthancReference, pedido: PedidoObliquo, numero: int,
                     estudo_destino: str | None = None, prefixo: str = "RADIX - Angulada") -> ResultadoObliqua:
    """
    Calcula os cortes da serie por angulacao e grava no Orthanc. Sem
    `estudo_destino`, a serie entra no MESMO estudo da tomografia (publicar,
    so curadoria); com ele, num estudo PRIVADO da pasta do usuario
    (01/12/2026, pasta_router.py). Erros de parametro viram 422. Quem chama
    segura a TRAVA (uma reconstrucao por vez no servidor).
    """
    g = _geometria(ref)
    fator = g.escala.fator
    origem = [float(v) * fator for v in g.primeiro.ImagePositionPatient]  # calibrada (BUG-02)
    try:
        volume = fonte.carregar_volume(g, (0, g.linhas, 0, g.colunas))
        plano = plano_obliquo(volume, origem, pedido.normal, pedido.cima, pedido.centro, pedido.inicio_mm,
                              pedido.fim_mm, pedido.intervalo_mm, pedido.espessura_mm)
        fundo = float(volume.dados.min())
        meio = len(plano.posicoes_mm) // 2
        janela = janela_da_serie(corte_obliquo(volume, origem, plano, meio, pedido.espessura_mm, pedido.modo, fundo)[0])
        uid = generate_uid()
        orientacao = [*plano.direita.tolist(), *plano.baixo.tolist()]
        modo_txt = {"media": "média", "mip": "MIP", "minip": "MinIP"}[pedido.modo]
        faixa = f"faixa de {pedido.espessura_mm:g} mm ({modo_txt})" if pedido.espessura_mm > plano.pixel_mm else "corte fino"
        derivacao = (
            f"Serie por angulacao (Estacao de trabalho, Radix Imago) da serie {g.primeiro.SeriesInstanceUID}: "
            f"normal {', '.join(f'{v:.4f}' for v in plano.normal)}, de {plano.posicoes_mm[0]:g} a "
            f"{plano.posicoes_mm[-1]:g} mm, a cada {pedido.intervalo_mm:g} mm, {faixa}, pixel {plano.pixel_mm:g} mm, "
            f"interpolacao trilinear."
        )
        nome = pedido.nome.strip()
        descricao = f"{prefixo} {nome}".strip() if nome else ("RADIX - Serie angulada (TC)" if prefixo == "RADIX - Angulada" else prefixo)
        enviados: list[str] = []
        total_bytes = 0
        # a espessura gravada: a da faixa, ou a do proprio pixel no corte fino
        espessura_dicom = pedido.espessura_mm if pedido.espessura_mm > plano.pixel_mm else plano.pixel_mm
        for i in range(len(plano.posicoes_mm)):
            img, canto = corte_obliquo(volume, origem, plano, i, pedido.espessura_mm, pedido.modo, fundo)
            conteudo = gerar_instancia_reformatada(
                g.primeiro, img, canto.tolist(), orientacao, plano.pixel_mm, espessura_dicom, pedido.intervalo_mm,
                janela, uid, numero, descricao, i + 1, derivacao,
                comentario=f"Corte {i + 1}: {plano.posicoes_mm[i]:g} mm ao longo da normal.",
                estudo_uid=estudo_destino,
            )
            total_bytes += len(conteudo)
            enviados.append(orthanc_client.enviar_instancia(conteudo)["ID"])
    except ValueError as erro:
        raise HTTPException(status_code=422, detail=str(erro)) from erro
    del volume  # libera a memoria do volume
    return ResultadoObliqua(plano, uid, enviados, faixa, estudo_destino or str(g.primeiro.StudyInstanceUID), total_bytes,
                            g.espacamento[2])


@router.post("/serie/{serie_uid}/obliqua", status_code=201)
def gerar_serie_obliqua(
    pedido: PedidoObliquo,
    serie_uid: str = Path(..., max_length=64, pattern=UID_DICOM),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    ref = _exame_da_serie(db, serie_uid, usuario)
    if not TRAVA.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="Há outra reconstrução em andamento no servidor; tente de novo em instantes.")
    try:
        ultimo = db.query(ReconstrucaoMPR.numero_serie).filter(ReconstrucaoMPR.orthanc_reference_id == ref.id).order_by(
            ReconstrucaoMPR.numero_serie.desc()).first()
        numero = (ultimo[0] + 1) if ultimo else SERIE_BASE_MPR
        r = calcular_obliqua(ref, pedido, numero)
        plano, uid, enviados, faixa = r.plano, r.serie_uid, r.instancias, r.faixa
        rec = ReconstrucaoMPR(
            orthanc_reference_id=ref.id, criado_por_id=usuario.id, plano="obliquo",
            parametros={
                "normal": [round(v, 6) for v in plano.normal.tolist()],
                "cima": [round(-v, 6) for v in plano.baixo.tolist()],
                "centro": [round(float(v), 4) for v in pedido.centro],
                "inicio_mm": plano.posicoes_mm[0], "fim_mm": plano.posicoes_mm[-1],
                "intervalo_mm": pedido.intervalo_mm, "espessura_mm": pedido.espessura_mm, "modo": pedido.modo,
                "nome": pedido.nome.strip(), "linhas": plano.linhas, "colunas": plano.colunas,
                "posicoes_mm": [round(p, 4) for p in plano.posicoes_mm], "pixel_origem_mm": r.pixel_origem_mm,
            },
            serie_uid=uid, numero_serie=numero, total_cortes=len(enviados), tamanho_pixel_mm=plano.pixel_mm,
            instancias_orthanc=enviados,
        )
        db.add(rec)
        db.add(AuditLog(
            usuario_id=usuario.id, acao="reconstrucao_obliqua", entidade="orthanc_reference", entidade_id=ref.id,
            resultado="sucesso",
            detalhes=(f"Serie por angulacao: {len(enviados)} cortes gravados na serie {numero} do mesmo estudo; "
                      f"intervalo {pedido.intervalo_mm:g} mm, {faixa}."),
        ))
        db.commit()
        db.refresh(rec)
        return {**_mpr_saida(db, rec), "estudo_uid": r.estudo_uid}
    finally:
        TRAVA.release()


@router.get("/serie/{serie_uid}/obliqua")
def listar_series_obliquas(
    serie_uid: str = Path(..., max_length=64, pattern=UID_DICOM),
    usuario: User = Depends(exigir_perfis(*PERFIS_CURADORIA_ESCRITA)),
    db: Session = Depends(get_db),
):
    ref = _exame_da_serie(db, serie_uid, usuario)
    linhas = (db.query(ReconstrucaoMPR)
              .filter(ReconstrucaoMPR.orthanc_reference_id == ref.id, ReconstrucaoMPR.plano == "obliquo")
              .order_by(ReconstrucaoMPR.id.desc()).all())
    return [_mpr_saida(db, r) for r in linhas]
