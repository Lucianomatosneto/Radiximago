'use client'

/**
 * CENA DA ESTACAO DE TRABALHO (30/11/2026, etapa 1a).
 *
 * Junta, num objeto so, tudo o que mexe no motor de imagens: os quatro
 * quadros (axial, sagital, coronal e 3D), as ferramentas, as linhas que giram
 * (MPR obliquo), janela, espessura, 3D so osso e as medidas. A tela
 * (EstacaoTrabalho.tsx) so chama estes metodos e mostra o que a cena avisa -
 * assim a tela fica simples e a cena pode ser testada sem o navegador.
 *
 * Mouse (padrao das workstations odontologicas):
 *  - botao ESQUERDO: a ferramenta escolhida na barra (linhas, medida...);
 *  - botao DIREITO: janela (brilho/contraste);
 *  - botao do MEIO: mover;
 *  - RODA: passa os cortes; Ctrl + roda: zoom.
 * No 3D: esquerdo gira, meio move, direito e roda dao zoom.
 */
import { anotarPasso } from './diagnosticoPlaca'
import { core, tools, conhecerPlaca, devolverMotor, iniciarMotor, pedirMotor, semAreaDeDesenho, soltarImagem3d, tempoDoDesenho, FERRAMENTAS, type NomeFerramenta } from './motor'
import { carregarSerie } from './dados'
import { buscarEscala, type Calibracao } from './calibracao'
import type { Cursor3d } from '../tomografia'
import type { Caixa3d, Tamanho3d } from '../sementes3d'
import vtkPlane from '@kitware/vtk.js/Common/DataModel/Plane'
import vtkVolume from '@kitware/vtk.js/Rendering/Core/Volume'
import vtkVolumeMapper from '@kitware/vtk.js/Rendering/Core/VolumeMapper'
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData'
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray'
import { amostrar, escalaDoExame, faixaDaJanela, limiarAcima, limiarOsso, paraExame, paraHu, type Escala } from './escala'
import { desenharCarimbos } from './carimbo'
import { comMarca, textoArea, textoDeEscalaExport, textoDistancia } from './escala_texto'
import { letraDoVetor } from './orientacao'
import { cameraDaTomada, tamanhoDaFoto, type Camera3d, type Tomada } from './rotacao'
import { pixelDoIndice } from './arcada'
import { Historico } from './historico'
import { PONTOS_POR_TIPO, juntar, type MedidaGuardada, type TipoMedida } from './medidasGuardadas'
import { apoioDoTexto, alturaDaBarra, encostarBarra, escalaCabe, tamanhoDaBarra } from './textoSobreImagem'
import { aplicarAngulos, capturarAngulos, type FotoAngulos } from './foto-angulos'
import { MARCA_DO_VIDEO, tamanhoDoVideo, type FormatoVideo } from './video'
import {
  CAMERA_DA_VISTA, SEM_RECORTE, caixaDaTela, limiarPadrao, normalizarRecorte, planosDoRecorte, semRecorte, transferencia,
  type ModoRecorte, type Predefinicao3d, type Recorte, type Vista3d,
} from './transferencia'

export type Plano = 'axial' | 'sagital' | 'coronal' | 'tresD'
export const PLANOS: Plano[] = ['axial', 'sagital', 'coronal', 'tresD']
export const COR_DO_PLANO: Record<Plano, string> = {
  axial: '#f87171',
  sagital: '#facc15',
  coronal: '#4ade80',
  tresD: '#38bdf8',
}
/** mesmos ajustes de raio do volume principal (amostragem, luz) nos pedacos */
const AJUSTES_MAPPER = [
  'SampleDistance', 'MaximumSamplesPerRay', 'AutoAdjustSampleDistances', 'ImageSampleDistance', 'InteractionSampleDistanceFactor',
  'ComputeNormalFromOpacity', 'VolumetricScatteringBlending', 'GlobalIlluminationReach', 'VolumeShadowSamplingDistFactor',
  'AnisotropyFactor', 'LocalAmbientOcclusion', 'LAOKernelSize', 'LAOKernelRadius', 'PreferSizeOverAccuracy',
]
function copiarAjustesDoMapper(de: unknown, para: unknown) {
  const a = de as Record<string, unknown>
  const b = para as Record<string, unknown>
  AJUSTES_MAPPER.forEach((nome) => {
    const ler = a[`get${nome}`]
    const gravar = b[`set${nome}`]
    if (typeof ler === 'function' && typeof gravar === 'function') {
      try { (gravar as (v: unknown) => void).call(para, (ler as () => unknown).call(de)) } catch { /* ajuste nao existe nesta versao */ }
    }
  })
}

/** o que o motor guarda de uma medida: os pontos (no espaco do exame, em mm) e os valores calculados */
type DadosDaMedida = { cachedStats?: Record<string, Record<string, unknown>>; handles?: { points?: ArrayLike<number>[] } }

export type ModoEspessura = 'mip' | 'media' | 'minip'

export interface InfoQuadro {
  corte: number
  total: number
  largura: number | null
  nivel: number | null
  zoom: number
  /** inclinacao das linhas neste plano, em graus (0 = como adquirido) */
  inclinacao: number | null
}

export interface Medida {
  uid: string
  tipo: string
  plano: Plano | null
  texto: string
  /** distancia em mm (na escala em uso) - para a calibracao pela linha */
  valorMm?: number
  /** o numero do corte em que ela esta; null com as linhas giradas */
  corte?: number | null
}

export interface EstadoVolume {
  carregado: boolean
  progresso: number
  dimensoes: [number, number, number] | null
  espacamento: [number, number, number] | null
  reduzido: boolean
  escala: Escala | null
  limiarAuto: number | null
  faixa: [number, number] | null
  /** cortes NAO axiais (ex.: serie gerada por angulacao): o 1o quadro mostra
   *  o plano da propria serie (etapa 1b) */
  nativo: boolean
  /** RDX-200: que plano do corpo cada quadro mostra. So muda em serie gravada em coronal ou sagital */
  mostra?: Record<Plano2d, Plano2d>
  /** 05/12/2026 (Documento Mestre 4.7): o DICOM NAO traz o tamanho do pixel
   *  (Pixel Spacing) - as medidas em mm nao tem escala fisica garantida */
  semEscalaFisica?: boolean
  /** 06/12/2026 (BUG-02): calibracao do curador em uso (null = escala do arquivo) */
  calibracao?: Calibracao | null
  /** N1-04: o curador confirmou a escala? null = nao se sabe */
  escalaConfirmada?: boolean | null
  /** tamanho do pixel (mm) que o ARQUIVO informa (null = nao informa) */
  pixelArquivoMm?: number | null
}

interface Ouvintes {
  /** N1-04: "não calibrado", no idioma da tela */
  textoNaoCalibrado?: string
  /** RDX-057: no lugar do valor de uma medida que nao da para fazer sem o tamanho do pixel */
  textoSemEscala?: string
  aoQuadro?: (plano: Plano, info: InfoQuadro) => void
  aoVolume?: (estado: EstadoVolume) => void
  aoMedidas?: (medidas: Medida[]) => void
  aoCursor?: (texto: string) => void
  /** a imagem sumiu dos quadros: so abrindo o exame de novo ela volta (N2-01) */
  aoPerderImagem?: (motivo: 'parou' | 'recusou') => void
  /** RDX-111: o 3D esta ganhando detalhe, parou antes para poupar a placa, ou esta completo */
  ao3dDetalhe?: (detalhe: Detalhe3d) => void
}

export type Detalhe3d = 'melhorando' | 'simples' | 'total'

/** RDX-111: o 3D comeca leve (4 vezes menos amostras por raio) e vai ficando fino */
export const AMOSTRAS_INICIAIS = 4
/** o Windows reinicia a placa de video que passa de 2 s num desenho so; ficamos abaixo */
export const TETO_DESENHO_MS = 1500
/** quadro 3D este tanto maior que o ja medido: mede de novo */
const CRESCEU = 1.25
/** foto e video do 3D esperam o detalhe chegar, mas nao para sempre (quadro escondido nao desenha) */
const ESPERA_DETALHE_MS = 15_000

type VolumeVp = {
  id: string
  element: HTMLDivElement
  render: () => void
  setProperties: (p: Record<string, unknown>) => void
  getProperties: () => { voiRange?: { lower: number; upper: number } }
  setBlendMode: (m: unknown) => void
  setSlabThickness: (mm: number) => void
  resetSlabThickness: () => void
  getSliceIndex: () => number
  getNumberOfSlices: () => number
  getZoom: () => number
  setZoom?: (zoom: number) => void
  viewportStatus?: string
  resetCamera: (o?: Record<string, boolean>) => void
  getActors: () => { actor: { getProperty: () => unknown } }[]
  canvasToWorld: (p: [number, number]) => [number, number, number]
  getIntensityFromWorld: (p: [number, number, number]) => number
  getCamera: () => { viewPlaneNormal: number[]; viewUp: number[]; focalPoint: number[]; position?: number[] }
  setCamera?: (c: Record<string, unknown>) => void
  canvas: HTMLCanvasElement
}

// cada Cena tem o SEU motor enquanto esta aberta (pedirMotor) e os seus grupos de
// ferramentas: trocar de serie (ou o React montar a tela duas vezes em
// desenvolvimento) nao deixa uma cena fechada apagar as ferramentas da cena nova
let contadorCenas = 0
const ORIENTACAO: Record<Exclude<Plano, 'tresD'>, string> = { axial: 'axial', sagital: 'sagittal', coronal: 'coronal' }

/** ferramentas de medida (as que viram linha na lista de medidas) */
const MEDIDAS: NomeFerramenta[] = ['distancia', 'angulo', 'densidade', 'area', 'retangulo', 'seta']

/** os cortes da serie NAO sao axiais (orientacao dos cortes longe de 1,0,0 / 0,1,0) */
export function cortesInclinados(imageId: string | undefined): boolean {
  if (!imageId) return false
  const plano = core.metaData.get('imagePlaneModule', imageId) as { rowCosines?: number[]; columnCosines?: number[] } | undefined
  const linha = plano?.rowCosines
  const coluna = plano?.columnCosines
  if (!linha || !coluna) return false
  const longe = (v: number[], ref: number[]) => Math.max(...v.map((x, i) => Math.abs(Number(x) - ref[i]))) > 0.05
  return longe(linha, [1, 0, 0]) || longe(coluna, [0, 1, 0])
}

/**
 * PARA QUE LADO OS CORTES SAO CONTADOS (RDX-075): de baixo para cima (z). Em serie
 * adquirida em coronal ou sagital a altura quase nao muda de um corte para o outro:
 * ai vale a direcao linha x coluna da propria imagem. `linha`, `coluna` e `passo`
 * apontam para a coluna, a linha e o corte seguintes. A mesma regra do servidor
 * (de_baixo_para_cima, em reconstrucao/fonte.py). true = na ordem em que estao guardados.
 */
export function contaParaFrente(linha: number[], coluna: number[], passo: number[]): boolean {
  if (Math.abs(passo[2]) > 0.05 * Math.hypot(...passo)) return passo[2] > 0
  const n = [linha[1] * coluna[2] - linha[2] * coluna[1], linha[2] * coluna[0] - linha[0] * coluna[2], linha[0] * coluna[1] - linha[1] * coluna[0]]
  return n[0] * passo[0] + n[1] * passo[1] + n[2] * passo[2] >= 0
}

export type Plano2d = 'axial' | 'sagital' | 'coronal'

/**
 * QUE PLANO DO CORPO CADA QUADRO MOSTRA (RDX-200). O 1o quadro mostra os cortes gravados; os
 * outros dois, os planos que atravessam as colunas e as linhas da imagem. Em serie axial isso e
 * axial, sagital e coronal. Em serie gravada em coronal, e coronal, sagital e axial: sem esta
 * conta, dois quadros mostravam o coronal e nenhum o axial.
 */
export function planosDosQuadros(linha: number[], coluna: number[], passo: number[]): Record<Plano2d, Plano2d> {
  const plano = (d: number[]): Plano2d => {
    const [x, y, z] = d.map(Math.abs)
    return z >= x && z >= y ? 'axial' : x >= y ? 'sagital' : 'coronal'
  }
  const mostra = { axial: plano(passo), sagital: plano(linha), coronal: plano(coluna) }
  // cortes empilhados na altura, retos ou inclinados, e casos em que a conta repetiria um plano: como sempre foi
  if (mostra.axial === 'axial' || new Set(Object.values(mostra)).size < 3) return { axial: 'axial', sagital: 'sagital', coronal: 'coronal' }
  return mostra
}
/** a imagem inteira de um corte, em pontos do quadro: o canto e os dois lados */
export interface Encaixe { origem: [number, number]; x: [number, number]; y: [number, number] }
/** foto das câmeras dos 3 planos (para desfazer/refazer a angulação) */
const PLANOS_2D: Plano2d[] = ['axial', 'sagital', 'coronal']
/** o redimensionar pergunta ao motor a cada quadro por cerca de 2 s; depois, de tempos em tempos */
const ESPERA_A_CADA_QUADRO = 120
const ESPERA_LENTA_MS = 250
/** em cada plano, a linha usada para medir a inclinacao */
const REFERENCIA_DA_INCLINACAO: Record<Plano2d, Plano2d> = { axial: 'sagital', sagital: 'coronal', coronal: 'sagital' }

const produtoEscalar = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const vetorial = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const somar = (a: number[], b: number[]) => a.map((x, i) => x + b[i])
const subtrair = (a: number[], b: number[]) => a.map((x, i) => x - b[i])
const escalar = (a: number[], k: number) => a.map((x) => x * k)
const normalizar = (a: number[]) => escalar(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1))
/** gira o vetor v em volta do eixo (unitario) pelo angulo (radianos) - formula de Rodrigues */
export function girar(v: number[], eixo: number[], rad: number): number[] {
  const c = Math.cos(rad)
  const sn = Math.sin(rad)
  return somar(somar(escalar(v, c), escalar(vetorial(eixo, v), sn)), escalar(eixo, produtoEscalar(eixo, v) * (1 - c)))
}

/** RDX-105: o volume que ficou na memoria foi montado com a escala de antes de calibrar (ou
 *  de desfazer)? Entao sai, e monta-se outro com os mesmos cortes, sem baixar de novo. */
function esquecerSeMudouDeEscala(volumeId: string, corte: string) {
  const guardado = (core.cache.getVolume(volumeId) as unknown as { spacing?: number[] } | undefined)?.spacing?.[0]
  const plano = core.metaData.get('imagePlaneModule', corte) as { columnPixelSpacing?: number | null } | undefined
  const agora = plano?.columnPixelSpacing || 1 // sem escala, o motor usa 1
  if (guardado === undefined || Math.abs(guardado - agora) < 1e-6) return
  soltarImagem3d(volumeId)
  try { core.cache.removeVolumeLoadObject(volumeId) } catch { /* ja saiu */ }
}

/** espera o navegador desenhar (o cornerstone desenha no proximo quadro) */
function doisQuadros(): Promise<void> {
  return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())))
}

/** copia o canvas (reduzido, se grande) para um PNG */
function fotoReduzida(origem: HTMLCanvasElement): Promise<Blob> {
  const [l, a] = tamanhoDaFoto(origem.width, origem.height)
  const destino = document.createElement('canvas')
  destino.width = l
  destino.height = a
  const ctx = destino.getContext('2d')
  if (!ctx) return Promise.reject(new Error('sem canvas 2D'))
  ctx.drawImage(origem, 0, 0, l, a)
  return new Promise((ok, falha) => destino.toBlob((b) => (b ? ok(b) : falha(new Error('foto vazia'))), 'image/png'))
}

/** o motor guarda o texto da seta em `label`; versoes anteriores, em `text` */
const textoDaSeta = (d?: { text?: string; label?: string }) => d?.label || d?.text || ''

export class Cena {
  private motor: InstanceType<typeof core.RenderingEngine> | null = null
  private volumeId = ''
  private escala: Escala | null = null
  private limiarAuto: number | null = null
  private faixa: [number, number] | null = null
  private limiarHu: number | null = null
  // etapa 1c: predefinicao do 3D, limiar dos dentes e recorte
  private predefinicao: Predefinicao3d = 'osso'
  private limiarDentes: number | null = null
  private recorte: Recorte = SEM_RECORTE
  private modoRecorte: ModoRecorte = 'manter'
  // TRECHO INICIO-FIM NO 3D (05/12/2026): 2 planos (normais para dentro)
  private trecho3d: { origem: number[]; normal: number[] }[] = []
  // "remover a caixa": volumes extras (um por pedaco de fora), mesmo dado e mesma cor
  private pedacos: string[] = []
  /** o quadro 3D ja recebeu o volume (so depois do volume inteiro chegar) */
  private tresDPronto = false
  private amostras3d = 1
  private vezRefino = 0
  private refino: Promise<void> = Promise.resolve()
  /** pontos do quadro 3D quando foi medido; null = a pessoa escolheu a qualidade, nao mexer */
  private areaMedida: number | null = 0
  private ferramenta: NomeFerramenta = 'linhas'
  private ouvintes: Ouvintes = {}
  private desligar: (() => void)[] = []
  private elementos: Partial<Record<Plano, HTMLDivElement>> = {}
  private pararArcada: (() => void) | null = null
  private pararClique: (() => void) | null = null
  private pararMarcar: (() => void) | null = null
  private pararAjuste: (() => void) | null = null
  private estadoVolume: EstadoVolume = {
    carregado: false, progresso: 0, dimensoes: null, espacamento: null, reduzido: false, escala: null, limiarAuto: null, faixa: null, nativo: false,
  }

  private fechada = false
  private normaisIniciais: Partial<Record<Plano2d, number[]>> = {}
  private cimaInicial: Partial<Record<Plano2d, number[]>> = {}
  /** para onde o numero do corte cresce em cada plano (ver quadroDosCortes) */
  private eixos: Record<Plano2d, number[]> = { axial: [0, 0, 1], sagital: [1, 0, 0], coronal: [0, 1, 0] }
  private motorId = ''
  private placaParou = false
  private pondoVolume: Promise<unknown> | null = null
  private readonly grupoPlanos: string
  private readonly grupo3d: string

  constructor(ouvintes: Ouvintes = {}) {
    this.ouvintes = ouvintes
    contadorCenas += 1
    this.grupoPlanos = `radix-cena-${contadorCenas}-planos`
    this.grupo3d = `radix-cena-${contadorCenas}-3d`
  }

  /** liga o motor, cria os quadros e comeca a carregar o volume da serie */
  async abrir(estudo: string, serie: string, elementos: Record<Plano, HTMLDivElement>) {
    await iniciarMotor()
    if (this.fechada) return
    this.desmontar()
    this.elementos = elementos
    // calibracao do curador (06/12/2026, BUG-02): aplicada nos metadados
    // ANTES de o motor montar o volume - as medidas ja saem na escala certa
    const { calibracao, confirmada } = await buscarEscala(serie)
    if (this.fechada) return
    let pixelArquivoMm: number | null = null
    const ids = await carregarSerie(estudo, serie, calibracao?.mm_por_pixel ?? null, (mm) => { pixelArquivoMm = mm }, true)
    if (this.fechada) return
    // serie com cortes inclinados (gerada por angulacao, ou adquirida assim):
    // o 1o quadro mostra os cortes como foram gravados ("plano da serie")
    const nativo = cortesInclinados(ids[0])
    // RDX-057: sem o tamanho do pixel, o que a tela ainda disser em mm leva a marca "nao calibrado"
    const semEscalaFisica = pixelArquivoMm === null && !calibracao
    this.estadoVolume = { ...this.estadoVolume, nativo, semEscalaFisica, calibracao, escalaConfirmada: semEscalaFisica ? false : confirmada, pixelArquivoMm }
    anotarPasso(`Estacao aberta, ${ids.length} cortes`)
    this.volumeId = `cornerstoneStreamingImageVolume:radix-${serie}`
    esquecerSeMudouDeEscala(this.volumeId, ids[0])
    const volume = await core.volumeLoader.createAndCacheVolume(this.volumeId, { imageIds: ids })
    if (this.fechada) return
    // as linhas e as colunas da imagem, no espaco do exame (ver quadroDosCortes)
    const d = Array.from((volume as unknown as { direction?: ArrayLike<number> }).direction ?? [])
    let mostra: Record<Plano2d, Plano2d> = { axial: 'axial', sagital: 'sagital', coronal: 'coronal' }
    if (d.length === 9) {
      const [linha, coluna, passo] = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)]
      this.eixos = { ...this.eixos, sagital: linha, coronal: coluna }
      // o 1o quadro mostra os cortes como foram gravados: conta na direcao deles (RDX-075)
      if (nativo) {
        this.eixos.axial = contaParaFrente(linha, coluna, passo) ? passo : passo.map((x) => -x)
        mostra = planosDosQuadros(linha, coluna, passo)
      }
    }
    this.estadoVolume = { ...this.estadoVolume, mostra }
    soltarImagem3d(this.volumeId)
    const motor = pedirMotor('estacao')
    this.motor = motor
    this.motorId = motor.id
    const O = core.Enums.OrientationAxis as unknown as Record<string, string>
    const preto: [number, number, number] = [0, 0, 0]
    motor.setViewports([
      ...(['axial', 'sagital', 'coronal'] as const).map((p) => ({
        viewportId: p,
        type: core.Enums.ViewportType.ORTHOGRAPHIC,
        element: elementos[p],
        defaultOptions: { orientation: p === 'axial' && nativo ? O.ACQUISITION : O[ORIENTACAO[mostra[p]].toUpperCase()], background: preto },
      })),
      {
        viewportId: 'tresD',
        type: core.Enums.ViewportType.VOLUME_3D,
        element: elementos.tresD,
        defaultOptions: { orientation: O.CORONAL, background: [0.01, 0.02, 0.04] as [number, number, number] },
      },
    ] as never)
    this.ouvirVolume()
    this.ouvirPlacaDeVideo()
    // 05/12/2026 (item 4, abrir mais rapido): o volume vai para os 3 planos ja
    // (os cortes aparecem enquanto chegam), mas o 3D SO RECEBE O VOLUME QUANDO
    // ELE TERMINA DE CHEGAR (volumePronto). Antes o 3D era redesenhado a cada
    // corte que chegava, e isso deixava a abertura ate 9x mais lenta (medido:
    // 92 s -> 10 s na tomografia de teste). O "load" com aviso tambem cobre o
    // volume que ja estava na memoria (reabrir o mesmo exame): ai ele avisa na hora.
    ;(volume as unknown as { load: (aoTerminar?: () => void) => void }).load(() => { void this.volumePronto() })
    await this.porVolume(['axial', 'sagital', 'coronal'])
    if (this.fechada) return
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      // qualidade: interpolacao linear entre os voxels (sem "escadinha")
      this.vp(p)?.setProperties({ interpolationType: 1 })
    })
    // como os planos comecam (para medir a inclinacao das linhas depois)
    PLANOS_2D.forEach((p) => {
      const cam = this.vp(p)?.getCamera()
      if (cam?.viewPlaneNormal) this.normaisIniciais[p] = [...cam.viewPlaneNormal]
      if (cam?.viewUp) this.cimaInicial[p] = [...cam.viewUp]
    })
    if (nativo) this.anotarFaixasAoAbrir()
    this.montarFerramentas()
    this.ouvirQuadros()
    this.esquecerMedidas()
    this.ouvirMedidas()
    this.vigiarTamanho()
    motor.render()
    this.conferirArea()
  }

  private async porVolume(quadros: Plano[]) {
    const pondo = core.setVolumesForViewports(this.motor!, [{ volumeId: this.volumeId }], quadros)
    const anterior = this.pondoVolume
    const fim = Promise.allSettled([anterior, pondo])
    this.pondoVolume = fim
    void fim.then(() => { if (this.pondoVolume === fim) this.pondoVolume = null })
    await pondo
  }

  /** fecha de vez: o que ainda estiver carregando para no meio */
  fechar() {
    if (this.motor) anotarPasso('Estacao fechada')
    this.fechada = true
    this.desmontar()
  }

  private desmontar() {
    // o historico e um so para a pagina inteira: nada pode ficar pela metade
    this.responderSeta?.('')
    this.cancelarMedidaPendente()
    this.pararAjuste?.()
    this.pararArcada?.()
    this.pararArcada = null
    this.pararClique?.()
    this.pararClique = null
    this.pararMarcar?.()
    this.pararMarcar = null
    this.desligar.forEach((f) => f())
    this.desligar = []
    // RDX-132: destruir o grupo nao desliga as ferramentas. A Linhas continuava escutando os
    // quadros, e o volume posto neles ao reabrir dava erro (viewportsInfo)
    for (const [grupo, ferramenta] of [[this.grupoPlanos, 'linhas'], [this.grupo3d, 'girar3d']] as const) {
      try { tools.ToolGroupManager.getToolGroup(grupo)?.setToolDisabled(FERRAMENTAS[ferramenta]) } catch { /* ja desligada */ }
    }
    try { tools.ToolGroupManager.destroyToolGroup(this.grupoPlanos) } catch { /* nao havia */ }
    try { tools.ToolGroupManager.destroyToolGroup(this.grupo3d) } catch { /* nao havia */ }
    const volume = core.cache.getVolume(this.volumeId) as unknown as { cancelLoading?: () => void; loadStatus?: { loading?: boolean } } | undefined
    const pelaMetade = !!volume?.loadStatus?.loading
    // RDX-104: sair no meio da carga tira da fila os cortes que faltam
    if (pelaMetade) volume?.cancelLoading?.()
    if (this.motor) {
      devolverMotor(this.motor, 'estacao', { volumeId: this.volumeId, terminar: this.pondoVolume })
      this.motor = null
    }
    // o motor nao retoma uma carga cancelada: o volume sai, e reabrir monta outro com os
    // cortes que ja chegaram, que continuam na memoria
    if (pelaMetade) try { core.cache.removeVolumeLoadObject(this.volumeId) } catch { /* ja saiu */ }
  }

  vp(plano: Plano): VolumeVp | null {
    try {
      return (this.motor?.getViewport(plano) as unknown as VolumeVp) ?? null
    } catch {
      return null
    }
  }

  /**
   * Ajusta o motor ao tamanho atual dos quadros (N1-02, 22/12/2026).
   *
   * O motor DESCARTA em silencio o pedido de redimensionar quando ja ha um
   * desenho agendado (resize em ContextPoolRenderingEngine). Era o que
   * acontecia ao abrir a Panoramica: o navegador esticava a imagem antiga no
   * quadro novo, com aparencia normal. Por isso o pedido espera a vez, sem
   * limite (RDX-066): pedir assim mesmo faz o motor anotar o tamanho novo sem
   * ajustar a camera, e os pedidos seguintes nao fazem mais nada. Enquanto espera,
   * a imagem antiga fica inteira e sem esticar, e as marcas por cima dela, que
   * estariam fora do lugar, somem ([data-ajustando], em globals.css).
   *
   * O zoom e guardado em relacao ao quadro: 100% continua sendo "a imagem
   * inteira no quadro" em qualquer layout.
   */
  redimensionar() {
    this.pararAjuste?.()
    let quadro = 0
    let relogio: ReturnType<typeof setTimeout> | undefined
    let restam = ESPERA_A_CADA_QUADRO
    this.pararAjuste = () => { cancelAnimationFrame(quadro); clearTimeout(relogio); this.esconderMarcas(false); this.pararAjuste = null }
    const tentar = () => {
      const motor = this.motor
      if (!motor) return
      if (PLANOS.some((p) => this.vp(p)?.viewportStatus === core.Enums.ViewportStatus?.NEEDS_RENDER)) {
        this.esconderMarcas(true)
        if (restam > 0) quadro = requestAnimationFrame(tentar)
        else relogio = setTimeout(tentar, ESPERA_LENTA_MS)
        restam -= 1
        return
      }
      // mesmo com o motor livre, o desenho novo so sai no proximo quadro (e pode demorar)
      this.esconderMarcas(true)
      try {
        const mudaram = PLANOS.filter((p) => this.tamanhoAntigo(this.elementos[p]))
        const zooms = PLANOS_2D.map((p) => this.vp(p)?.getZoom())
        // Os planos primeiro, e o 3D no quadro seguinte (RDX-154): juntos, os cortes so
        // apareciam no tamanho novo quando o 3D, bem mais demorado, terminava
        const planos = mudaram.filter((p) => p !== 'tresD')
        if (mudaram.length > 0) this.segurar3d()
        if (mudaram.includes('tresD')) this.aliviarSeVaiCrescer()
        motor.resize(false, true)
        if (planos.length > 0) motor.renderViewports(planos)
        quadro = requestAnimationFrame(() => {
          this.esconderMarcas(!!this.soltar3d) // os planos ja estao desenhados
          if (!this.soltar3d) return
          quadro = requestAnimationFrame(() => {
            this.soltar3d?.()
            quadro = requestAnimationFrame(() => {
              this.esconderMarcas(false)
              // o quadro mudou e voltou com o 3D seguro: o motor guardou o tamanho do meio, e o desenhou nele
              if (!this.placaParou && this.voltas3d < 3 && this.tamanhoAntigo(this.elementos.tresD)) {
                this.voltas3d += 1 // no maximo 3 seguidas: se nao acertou, insistir so gastaria a placa
                this.redimensionar()
                return
              }
              this.voltas3d = 0
              this.medirSeCresceu() // so agora ele tem o tamanho novo
            })
          })
        })
        PLANOS_2D.forEach((p, i) => {
          const v = this.vp(p)
          const antes = zooms[i]
          if (!v || !antes || Math.abs(v.getZoom() - antes) < 1e-6) return
          v.setZoom?.(antes)
          v.render()
        })
        if (!this.soltar3d) this.medirSeCresceu()
      } catch { // quadro escondido
        this.soltar3d?.()
        quadro = requestAnimationFrame(() => this.esconderMarcas(false))
      }
    }
    tentar()
  }

  /** RDX-111: 3D bem maior pesa mais: mede a placa de novo antes de dar o detalhe todo.
   *  RDX-125: bem menor pesa menos: o que ficou simples pode chegar a qualidade total */
  private medirSeCresceu() {
    if (!this.tresDPronto || this.areaMedida === null) return
    const pontos = this.pontosDo3d()
    const encolheu = this.parouSimples && pontos > 0 && pontos * CRESCEU < this.areaMedida
    if (this.aliviado || encolheu || pontos > this.areaMedida * CRESCEU) this.refinar3d()
  }
  /**
   * RDX-125: o detalhe que a placa aguenta no quadro pequeno pode ser demais no grande. Volta ao
   * leve ANTES do primeiro desenho no tamanho novo; depois dele, `medirSeCresceu` mede de novo.
   */
  private aliviarSeVaiCrescer() {
    if (!this.tresDPronto || this.areaMedida === null) return
    const { clientWidth, clientHeight } = this.elementos.tresD ?? { clientWidth: 0, clientHeight: 0 }
    if (clientWidth * clientHeight * (window.devicePixelRatio || 1) ** 2 <= this.areaMedida * CRESCEU) return
    this.vezRefino++ // a medicao em andamento era do tamanho de antes
    this.aliviado = true
    this.amostrar3d(Math.max(this.amostras3d, AMOSTRAS_INICIAIS))
  }
  private aliviado = false

  /**
   * O motor e o cubo de orientacao pedem o desenho do 3D assim que ele muda de tamanho.
   * Seguro, o pedido espera os planos; `soltar3d` o faz, se houve algum. Um ajuste novo no meio do
   * anterior continua segurando: quem solta e o que chegar ao fim.
   */
  private soltar3d: (() => void) | null = null
  private voltas3d = 0
  private segurar3d() {
    const v = this.vp('tresD')
    if (!v || this.soltar3d) return
    const desenhar = v.render
    let pedido = false
    v.render = () => { pedido = true }
    this.soltar3d = () => {
      this.soltar3d = null
      v.render = desenhar
      if (pedido) v.render()
    }
  }

  /**
   * Some com o que e desenhado por cima da imagem, so nos quadros cuja imagem ainda
   * tem o tamanho antigo: sem mudanca de tamanho, nada pisca. Com a placa de video
   * parada nao ha desenho novo a esperar, e nada fica escondido.
   */
  private esconderMarcas(ajustando: boolean) {
    Object.values(this.elementos).forEach((el) => {
      el.toggleAttribute('data-ajustando', ajustando && this.tamanhoAntigo(el) && !this.placaParou)
    })
  }
  /** a imagem do quadro ainda e a de antes de ele mudar de tamanho */
  private tamanhoAntigo(el: HTMLElement | undefined) {
    const dpr = window.devicePixelRatio || 1
    const tela = el?.querySelector<HTMLCanvasElement>('canvas.cornerstone-canvas')
    return !!tela && tela.clientWidth > 0 && (tela.width !== Math.round(tela.clientWidth * dpr) || tela.height !== Math.round(tela.clientHeight * dpr))
  }

  /** qualquer mudanca de tamanho dos quadros (layout, painel, janela, tela cheia) */
  private vigiarTamanho() {
    if (typeof ResizeObserver === 'undefined') return
    const vigia = new ResizeObserver(() => this.redimensionar())
    Object.values(this.elementos).forEach((el) => vigia.observe(el))
    this.desligar.push(() => vigia.disconnect())
  }

  // ---------------------------------------------------------------- ferramentas
  private montarFerramentas() {
    const T = tools
    const B = T.Enums.MouseBindings
    const planos = T.ToolGroupManager.createToolGroup(this.grupoPlanos)!
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => planos.addViewport(p, this.motorId))
    planos.addTool(FERRAMENTAS.linhas, {
      // a cor e do plano que o quadro mostra, e nao do lugar dele (RDX-210)
      getReferenceLineColor: (id: string) => COR_DO_PLANO[this.estadoVolume.mostra?.[id as Plano2d] ?? (id as Plano)] ?? '#94a3b8',
      getReferenceLineControllable: () => true,
      getReferenceLineDraggableRotatable: () => true,
      // a espessura e a do painel (os quadradinhos da ferramenta ficam desligados)
      getReferenceLineSlabThicknessControlsOn: () => false,
    })
    // BUG-07 e textos (relatorio de 06/12/2026): os rotulos SOBRE A IMAGEM em
    // portugues e com a MESMA conversao do painel - o motor escrevia o valor
    // cru do aparelho com a etiqueta "HU" (ex.: "Mean: 1373 HU") enquanto o
    // painel mostrava a estimativa em HU ("≈ 357 HU")
    const textoArea = (data: DadosDaMedida, alvo: string) => this.rotulosDaArea(data, alvo)
    const textoPonto = (data: DadosDaMedida, alvo: string) => this.rotulosDoPonto(data, alvo)
    ;(['janela', 'mover', 'zoom', 'cortes', 'escala', ...MEDIDAS] as NomeFerramenta[]).forEach((n) => {
      if (n === 'area' || n === 'retangulo') planos.addTool(FERRAMENTAS[n], { getTextLines: textoArea })
      else if (n === 'distancia') planos.addTool(FERRAMENTAS[n], { getTextLines: (d: DadosDaMedida, alvo: string) => this.rotulosDaDistancia(d, alvo) })
      else if (n === 'angulo') planos.addTool(FERRAMENTAS[n], {
        getTextLines: (d: DadosDaMedida, alvo: string) => {
          const v = d.cachedStats?.[alvo]?.angle
          return this.semComoMedir(d) ? [this.textoSemComoMedir] : typeof v === 'number' && Number.isFinite(v) ? [`${core.utilities.roundNumber(v)} °`] : undefined
        },
      })
      else if (n === 'densidade') planos.addTool(FERRAMENTAS[n], { getTextLines: textoPonto })
      // BUG-14: o texto da seta e pedido num campo DENTRO da Estacao (o motor
      // usava window.prompt, que trava a pagina)
      else if (n === 'seta') planos.addTool(FERRAMENTAS[n], {
        getTextCallback: (pronto: (texto: string) => void) => {
          const responder = (texto: string) => {
            if (this.responderSeta !== responder) return // ja respondido, ou a cena fechou
            this.responderSeta = null
            pronto(texto)
            if (!texto) this.esquecerNoHistorico('') // o motor tira a seta, mas deixava o grupo dela aberto
            this.terminarTexto()
          }
          this.responderSeta = responder
          this.textoAberto = { seta: this.uidEmDesenho() }
          this.pedirTextoDaSeta('', responder, false)
        },
        changeTextCallback: (dados: { data?: { text?: string; label?: string } }, _evento: unknown, pronto: (texto: string) => void) => {
          this.textoAberto = {}
          this.pedirTextoDaSeta(textoDaSeta(dados?.data), (texto) => { pronto(texto); this.terminarTexto() }, true)
        },
      })
      else planos.addTool(FERRAMENTAS[n])
    })
    planos.setToolActive(FERRAMENTAS.janela, { bindings: [{ mouseButton: B.Secondary }] })
    planos.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Auxiliary }] })
    planos.setToolActive(FERRAMENTAS.cortes, { bindings: [{ mouseButton: B.Wheel }] })
    planos.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Wheel, modifierKey: T.Enums.KeyboardBindings.Ctrl }] })
    this.marcarBarraDeEscala()
    this.afastarTextos()
    planos.setToolEnabled(FERRAMENTAS.escala)
    MEDIDAS.forEach((n) => planos.setToolPassive(FERRAMENTAS[n]))
    planos.setToolActive(FERRAMENTAS.linhas, { bindings: [{ mouseButton: B.Primary }] })

    const tres = T.ToolGroupManager.createToolGroup(this.grupo3d)!
    tres.addViewport('tresD', this.motorId)
    ;(['girar3d', 'mover', 'zoom'] as NomeFerramenta[]).forEach((n) => tres.addTool(FERRAMENTAS[n]))
    tres.setToolActive(FERRAMENTAS.girar3d, { bindings: [{ mouseButton: B.Primary }] })
    tres.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Auxiliary }] })
    tres.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Secondary }, { mouseButton: B.Wheel }] })
    this.protegerFerramentas3d()
  }

  /**
   * BUG-01 (relatorio de 06/12/2026): enquanto o 3D ainda nao foi montado (o
   * volume nao terminou de chegar), girar ou recortar o 3D procura o "actor"
   * do quadro, que nao existe: o motor dava erro ("reading 'actor'") NO MEIO
   * do clique e o controle do mouse ficava travado - as medidas dos outros
   * quadros paravam de desenhar (na Curadoria, onde o volume demorava mais).
   * Aqui: sem 3D montado, o clique no 3D e simplesmente ignorado.
   */
  private protegerFerramentas3d() {
    const g = tools.ToolGroupManager.getToolGroup(this.grupo3d) as unknown as {
      getToolInstance?: (nome: string) => { preMouseDownCallback?: (evt: { detail: { element: HTMLDivElement } }) => unknown } | undefined
    } | undefined
    // so girar entra neste grupo: perguntar pela de recorte escrevia um aviso no console (RDX-138)
    const inst = g?.getToolInstance?.(FERRAMENTAS.girar3d)
    const original = inst?.preMouseDownCallback
    if (!inst || typeof original !== 'function') return
    inst.preMouseDownCallback = (evt) => {
      try {
        const vp = core.getEnabledElement(evt.detail.element)?.viewport as unknown as { getDefaultActor?: () => { actor?: unknown } | undefined } | undefined
        if (!vp?.getDefaultActor?.()?.actor) return true
        return original.call(inst, evt)
      } catch {
        return true
      }
    }
  }

  /**
   * N1-04: a barra de escala do motor ("25 mm") nao tem configuracao de texto;
   * a marca vai na linha de baixo, para nao sair do quadro.
   */
  private marcarBarraDeEscala() {
    type Ponto = [number, number]
    type Barra = {
      _getTextLines?: (mm: number) => string[]
      computeScaleSize?: (largura: number, altura: number, lugar: string) => number
      computeCanvasScaleCoordinates?: (tela: { width: number; height?: number }, ...a: unknown[]) => Ponto[]
      renderAnnotation?: (quadro: { viewport: { element: HTMLElement; canvasToWorld: (p: Ponto) => number[] } }, ...a: unknown[]) => unknown
    }
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos) as unknown as { getToolInstance?: (nome: string) => Barra | undefined } | undefined
    const barra = g?.getToolInstance?.(FERRAMENTAS.escala)
    const [texto, lugar, tamanho, desenhar] = [barra?._getTextLines, barra?.computeCanvasScaleCoordinates, barra?.computeScaleSize, barra?.renderAnnotation]
    if (!barra || typeof texto !== 'function' || typeof lugar !== 'function') return
    const comMarca = () => !!this.marca()
    barra._getTextLines = (mm) => [...texto.call(barra, mm), ...(comMarca() ? [this.marca()] : [])]
    // altura (RDX-146) e lugar para o texto na largura (RDX-120)
    barra.computeCanvasScaleCoordinates = (tela, ...a) =>
      encostarBarra(lugar.call(barra, tela, ...a), tela?.width ?? Infinity, comMarca()).map(([x, y]) => [x, alturaDaBarra(y, tela?.height ?? Infinity, comMarca())] as Ponto)
    if (typeof tamanho !== 'function' || typeof desenhar !== 'function') return
    let [larguraPx, mm] = [0, 0]
    barra.renderAnnotation = (quadro, ...a) => {
      const { element, canvasToWorld } = quadro.viewport
      larguraPx = element.clientWidth
      if (!escalaCabe(larguraPx, comMarca())) return false
      const [p, q] = [canvasToWorld([0, 0]), canvasToWorld([larguraPx, 0])]
      mm = Math.hypot(...p.map((x, i) => x - q[i]))
      return desenhar.call(barra, quadro, ...a)
    }
    barra.computeScaleSize = (...a) => tamanhoDaBarra(tamanho.apply(barra, a), mm, larguraPx, comMarca())
  }

  /** RDX-034: o texto da medida nao fica por cima do desenho quando falta lugar dos lados */
  private afastarTextos() {
    type Pedido = { enabledElement: { viewport: { element: HTMLElement } }; textLines?: string[]; canvasCoordinates: [number, number][]; placementPoints?: [number, number][] }
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos) as unknown as { getToolInstance?: (nome: string) => { renderLinkedTextBoxAnnotation?: (p: Pedido) => boolean } | undefined } | undefined
    for (const nome of ['area', 'retangulo', 'distancia', 'angulo'] as const) {
      const medida = g?.getToolInstance?.(FERRAMENTAS[nome])
      const desenhar = medida?.renderLinkedTextBoxAnnotation
      if (!medida || typeof desenhar !== 'function') continue
      medida.renderLinkedTextBoxAnnotation = (p) => {
        const { clientWidth: largura, clientHeight: altura } = p.enabledElement.viewport.element
        const apoio = apoioDoTexto(p.placementPoints ?? p.canvasCoordinates, { largura, altura }, p.textLines ?? [])
        return desenhar.call(medida, apoio ? { ...p, placementPoints: apoio } : p)
      }
    }
  }

  /** quem mostra o campo do texto da seta (a tela da Estacao); sem ele, seta sem texto */
  aoPedirTexto: ((inicial: string, pronto: (texto: string) => void, editando: boolean) => void) | null = null
  /** o campo do texto da seta esta aberto: responde uma vez so ('' = sem a seta) */
  private responderSeta: ((texto: string) => void) | null = null
  /** o campo do texto esta aberto. O motor ja encerrou o desenho, mas a seta nova
   *  (`seta`) so vale com o texto, e o historico dela so fecha depois da resposta */
  private textoAberto: { seta?: string } | null = null
  private terminarTexto() {
    this.textoAberto = null
    if (!this.fechada && !this.trocarMedidas()) this.avisarMedidas()
  }
  private pedirTextoDaSeta(inicial: string, pronto: (texto: string) => void, editando: boolean) {
    if (this.aoPedirTexto) this.aoPedirTexto(inicial, pronto, editando)
    else pronto(inicial)
  }

  /** valor de densidade como texto: HU de verdade, ou a estimativa (≈) quando o exame vem na escala do aparelho */
  private textoHu(v: unknown): string | null {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null
    if (!this.escala || this.escala.emHu) return `${Math.round(v)} HU`
    return `≈ ${Math.round(paraHu(this.escala, v))} HU`
  }

  /** N1-04: a marca que acompanha os mm; vazia quando calibrado ou nao se sabe */
  private marca(): string {
    return this.estadoVolume.escalaConfirmada === false ? this.ouvintes.textoNaoCalibrado ?? '' : ''
  }

  /** o rodape da foto e do video exportados */
  private escalaNoRodape(): string {
    return textoDeEscalaExport(this.estadoVolume.espacamento, this.estadoVolume.semEscalaFisica, this.marca())
  }

  /**
   * RDX-057: sem o tamanho do pixel, a distancia entre os cortes continua em mm. Uma
   * medida que sobe ou desce de corte mistura as duas coisas: nao e nem px, nem mm, e o
   * angulo sai torto. So o que fica na mesma altura pode ser contado em px.
   */
  private semComoMedir(data: DadosDaMedida | undefined): boolean {
    if (!this.estadoVolume.semEscalaFisica) return false
    // a altura e contada na direcao em que os cortes se empilham, que pode estar inclinada
    const d = this.volumeAberto()?.direction
    const eixo = d && d.length >= 9 ? [d[6], d[7], d[8]] : [0, 0, 1]
    const alturas = (data?.handles?.points ?? []).map((p) => p[0] * eixo[0] + p[1] * eixo[1] + p[2] * eixo[2])
    return alturas.length > 0 && Math.max(...alturas) - Math.min(...alturas) > 0.01
  }
  private get textoSemComoMedir() { return this.ouvintes.textoSemEscala ?? '—' }

  private rotulosDaDistancia(data: DadosDaMedida, alvo: string): string[] | undefined {
    if (this.semComoMedir(data)) return [this.textoSemComoMedir]
    const v = data.cachedStats?.[alvo]?.length
    return typeof v === 'number' && Number.isFinite(v) ? [textoDistancia(v, this.estadoVolume.semEscalaFisica, this.marca())] : undefined
  }

  private rotulosDaArea(data: DadosDaMedida, alvo: string): string[] {
    const st = data.cachedStats?.[alvo] ?? {}
    const linhas: string[] = []
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
    const area = n(st.area)
    if (this.semComoMedir(data)) linhas.push(this.textoSemComoMedir)
    else if (area !== null) {
      linhas.push(st.isEmptyArea ? 'Área: não disponível em plano oblíquo' : comMarca(`Área: ${area.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${this.estadoVolume.semEscalaFisica ? 'px²' : String(st.areaUnit ?? 'mm²')}`, this.estadoVolume.semEscalaFisica ? '' : this.marca()))
    }
    const media = this.textoHu(st.mean)
    if (media) linhas.push(`Média: ${media}`)
    const max = this.textoHu(st.max)
    const min = this.textoHu(st.min)
    if (max && min) linhas.push(`Mín.: ${min} · Máx.: ${max}`)
    const dp = n(st.stdDev)
    if (dp !== null) linhas.push(`Desvio-padrão: ${Math.round(this.escala && !this.escala.emHu ? dp / (this.escala.a || 1) : dp)}`)
    return linhas
  }

  private rotulosDoPonto(data: DadosDaMedida, alvo: string): string[] | undefined {
    const st = data.cachedStats?.[alvo] ?? {}
    const valor = Array.isArray(st.value) ? st.value[0] : st.value
    const texto = this.textoHu(valor)
    return texto ? [`Densidade: ${texto}`] : undefined
  }

  /** passa `delta` cortes no quadro (setas do teclado; BUG-11 do relatorio de 06/12/2026) */
  passarCorte(plano: Plano, delta: number) {
    const v = this.vp(plano)
    if (!v || plano === 'tresD' || !Number.isFinite(delta) || delta === 0) return
    try { core.utilities.scroll(v as never, { delta }) } catch { /* fim do volume */ }
  }

  /**
   * NUMERO DO CORTE (N2-06, RDX-024). O motor conta os cortes no sentido em que
   * a camera olha; no axial e no coronal isso e o contrario do servidor (Pintura,
   * lesoes, recorte de cortes). Vale a contagem do servidor, para o mesmo numero
   * mostrar a mesma imagem em todas as telas: axial de baixo para cima, sagital
   * pelas colunas e coronal pelas linhas da imagem.
   * E lido da camera e do exame, e nao fixo por plano, porque depende de como o
   * exame foi gravado. Serve nos dois sentidos: indice do motor <-> numero.
   */
  private quadroDosCortes(plano: Plano) {
    const v = this.vp(plano) as unknown as { getSliceIndex?: () => number; getNumberOfSlices?: () => number; getCamera?: () => { viewPlaneNormal?: number[] } } | null
    if (!v || plano === 'tresD') return null
    const total = v.getNumberOfSlices?.() ?? 0
    if (total <= 0) return null
    const normal = v.getCamera?.()?.viewPlaneNormal ?? this.eixos[plano]
    const invertido = normal.reduce((s, x, i) => s + x * this.eixos[plano][i], 0) < 0
    const indice = v.getSliceIndex?.() ?? 0
    return { total, indice, numero: invertido ? total - indice : indice + 1, indiceDe: (n: number) => (invertido ? total - n : n - 1) }
  }

  /** o numero do corte que o motor esta mostrando agora, sem esperar a tela saber (RDX-231) */
  corteNaImagem(plano: Plano): number | null {
    return this.quadroDosCortes(plano)?.numero ?? null
  }

  /** vai DIRETO para o corte `alvo` (o numero mostrado na tela, InfoQuadro.corte) -
   *  usado pela barra de rolagem dos cortes (14/12/2026). Usa o indice VIVO do
   *  viewport (nao o estado do React), para a barra nao "brigar" com a roda do
   *  mouse/as setas. */
  irParaCorte(plano: Plano, alvo: number) {
    const q = this.quadroDosCortes(plano)
    if (!q || !Number.isFinite(alvo)) return
    const delta = q.indiceDe(Math.max(1, Math.min(q.total, Math.round(alvo)))) - q.indice
    if (delta) try { core.utilities.scroll(this.vp(plano) as never, { delta }) } catch { /* fim do volume */ }
  }

  /** vai para o corte do MEIO do volume no quadro (20/12/2026): a Panoramica
   *  abre no axial, num corte central do bloco de imagens. */
  irParaCorteCentral(plano: Plano) {
    const q = this.quadroDosCortes(plano)
    if (q) this.irParaCorte(plano, Math.floor(q.total / 2) + 1)
  }

  /** MODO CINE (16/12/2026): avanca 1 corte no plano; ao passar do ultimo,
   *  volta ao primeiro (loop), para "passar os cortes" automaticamente. */
  avancarCineCorte(plano: Plano) {
    const q = this.quadroDosCortes(plano)
    if (q && q.total > 1) this.irParaCorte(plano, q.numero >= q.total ? 1 : q.numero + 1)
  }

  /** ferramenta do botao esquerdo nos planos */
  escolherFerramenta(nome: NomeFerramenta) {
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos)
    if (!g) return
    const B = tools.Enums.MouseBindings
    const atual = this.ferramenta
    if (atual === nome) return
    // BUG-01/05/06 (relatorio de 06/12/2026): no motor, setToolActive SOMA os
    // botoes aos que a ferramenta ja tinha (nao troca). A janela, por exemplo,
    // ficava com o botao esquerdo para sempre depois de escolhida uma vez, e
    // brigava com a Distancia ("o arraste so muda o brilho"). Agora o botao
    // esquerdo sai de TODAS as outras ferramentas dos planos; setToolPassive
    // tira so o esquerdo e mantem direito/meio/roda (que seguem ativos).
    const opcoes = g as unknown as { getToolOptions?: (n: string) => { bindings?: { mouseButton?: number; modifierKey?: number }[] } | undefined }
    for (const n of Object.keys(FERRAMENTAS) as NomeFerramenta[]) {
      if (n === nome) continue
      const ligacoes = opcoes.getToolOptions?.(FERRAMENTAS[n])?.bindings ?? []
      if (ligacoes.some((l) => l.mouseButton === B.Primary && l.modifierKey === undefined)) {
        try { this.semMoverOsPlanos(() => g.setToolPassive(FERRAMENTAS[n])) } catch { /* ferramenta fora deste grupo */ }
      }
    }
    if (nome === 'janela') g.setToolActive(FERRAMENTAS.janela, { bindings: [{ mouseButton: B.Primary }, { mouseButton: B.Secondary }] })
    else if (nome === 'mover') g.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Primary }, { mouseButton: B.Auxiliary }] })
    else if (nome === 'zoom') g.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Primary }, { mouseButton: B.Wheel, modifierKey: tools.Enums.KeyboardBindings.Ctrl }] })
    // com as linhas ocultas, voltar ao estado neutro nao as traz de volta (RDX-203): so `mostrarLinhas`
    else if (nome !== 'linhas' || !this.linhasOcultas) this.semMoverOsPlanos(() => g.setToolActive(FERRAMENTAS[nome], { bindings: [{ mouseButton: B.Primary }] }))
    this.ferramenta = nome
  }

  ferramentaAtual() {
    return this.ferramenta
  }

  /**
   * Mostra/oculta as LINHAS DE REFERENCIA (crosshair) dos planos 2D (pedido do
   * Luciano, 08/12/2026). Oculto = setToolDisabled (some do desenho e para de
   * reagir). Visivel = ferramenta ativa quando as linhas sao a escolhida; senao
   * so renderizadas (passiva). Conferencia no Cornerstone real: homologacao.
   */
  private linhasOcultas = false
  mostrarLinhas(visivel: boolean) {
    this.linhasOcultas = !visivel
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos)
    if (!g) return
    this.semMoverOsPlanos(() => {
      try {
        if (!visivel) g.setToolDisabled(FERRAMENTAS.linhas)
        else if (this.ferramenta === 'linhas') g.setToolActive(FERRAMENTAS.linhas, { bindings: [{ mouseButton: tools.Enums.MouseBindings.Primary }] })
        else g.setToolPassive(FERRAMENTAS.linhas)
      } catch { /* grupo ainda nao montado */ }
    })
  }

  /**
   * RDX-197: ao ser ligada, solta ou mostrada, a ferramenta das linhas leva os tres planos ao
   * ponto em que eles se cruzam. Em serie gravada em coronal ou sagital, o plano da serie e o
   * quadro de mesma direcao sao paralelos e nao se cruzam: um era levado ao corte do outro.
   * A imagem fica onde a pessoa deixou.
   */
  private semMoverOsPlanos(fazer: () => void) {
    const antes = PLANOS_2D.map((p) => this.vp(p)?.getCamera())
    fazer()
    PLANOS_2D.forEach((p, i) => {
      const [v, cam] = [this.vp(p), antes[i]]
      if (!v?.setCamera || !cam?.focalPoint || !cam.position) return
      if (Math.hypot(...subtrair(v.getCamera().focalPoint, cam.focalPoint)) < 1e-3) return
      v.setCamera({ focalPoint: [...cam.focalPoint], position: [...cam.position] })
      v.render()
    })
  }

  /** "Restaurar ângulos": planos retos de novo, cada um no corte em que estava (RDX-121) */
  restaurarAngulos() {
    this.antesDeAngular()
    const antes = this.centroDasLinhas()
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos)
    const inst = g?.getToolInstance(FERRAMENTAS.linhas) as { resetCrosshairs?: () => void } | undefined
    this.endireitar()
    try { inst?.resetCrosshairs?.() } catch { /* segue */ }
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => this.vp(p)?.resetCamera({ resetPan: true, resetZoom: true, resetToCenter: true, resetRotation: true }))
    this.voltarAosCortes(antes)
    this.motor?.render()
    this.depoisDeAngular()
  }

  /**
   * RDX-210: o "restaurar" do motor so conhece axial, sagital e coronal. O quadro que mostra os
   * cortes como foram gravados ("plano da serie") continuava girado, e o corte dele mudava.
   */
  private endireitar() {
    PLANOS_2D.forEach((p) => {
      const [viewPlaneNormal, viewUp] = [this.normaisIniciais[p], this.cimaInicial[p]]
      if (viewPlaneNormal && viewUp) this.vp(p)?.setCamera?.({ viewPlaneNormal: [...viewPlaneNormal], viewUp: [...viewUp] })
    })
  }

  /** com os planos ja retos: cada um anda so na propria direcao ate passar pelo ponto */
  private voltarAosCortes(ponto: number[] | null) {
    if (!ponto) return
    PLANOS_2D.forEach((p) => {
      const v = this.vp(p)
      const cam = v?.getCamera()
      if (!v?.setCamera || !cam?.focalPoint || !cam.position || !cam.viewPlaneNormal) return
      const n = cam.viewPlaneNormal
      const falta = n.reduce((s, x, i) => s + x * (ponto[i] - cam.focalPoint[i]), 0)
      const somar = (q: number[]) => q.map((x, i) => x + n[i] * falta)
      v.setCamera({ focalPoint: somar(cam.focalPoint), position: somar(cam.position) })
    })
  }

  // --------------------------------------------------- desfazer/refazer ANGULO
  // 11/12/2026 (pedido do Luciano): desfazer/refazer a ultima angulacao do
  // Reformatar. Guarda "fotos" das cameras dos 3 planos antes/depois de cada
  // acao (girar ou restaurar) e volta/avanca nelas. Separado do Ctrl+Z das
  // medidas (que mexe no historico do Cornerstone).
  // a lógica de pilha (desfazer/refazer) fica num módulo PURO e testável
  // (historico.ts); aqui só o que depende do Cornerstone: tirar/aplicar a foto.
  private histAng = new Historico<FotoAngulos>()

  private fotoAngulos(): FotoAngulos {
    return capturarAngulos((p) => this.vp(p as Plano2d)?.getCamera())
  }

  private porFoto(foto: FotoAngulos | null) {
    aplicarAngulos(foto, (p, cam) => {
      const v = this.vp(p as Plano2d) as unknown as { setCamera?: (c: Record<string, unknown>) => void } | null
      v?.setCamera?.({ ...cam })
    })
    this.motor?.render()
  }

  private antesDeAngular() { this.histAng.iniciar(this.fotoAngulos()) }
  private depoisDeAngular() { this.histAng.registrar(this.fotoAngulos()) }

  estadoAngulos() { return this.histAng.estado }
  desfazerAngulo() { this.porFoto(this.histAng.desfazer()); return this.histAng.estado }
  refazerAngulo() { this.porFoto(this.histAng.refazer()); return this.histAng.estado }

  /**
   * GIRAR AS LINHAS SEM ARRASTAR (01/12/2026): gira as linhas que aparecem no
   * plano `plano` em `graus` (positivo = anti-horario na tela), em volta do
   * cruzamento das linhas. Os outros dois planos giram em volta da
   * perpendicular deste - o mesmo que arrastar a bolinha, so que exato.
   */
  girarLinhas(plano: Plano2d, graus: number) {
    const ativo = this.vp(plano)?.getCamera()
    if (!ativo?.viewPlaneNormal || !Number.isFinite(graus) || graus === 0) return
    this.antesDeAngular()
    const eixo = normalizar(ativo.viewPlaneNormal)
    // onde os planos se cruzam AGORA: o centro guardado pelo motor para no tempo com as linhas ocultas (RDX-203)
    const centro = this.centroDasLinhas() ?? ativo.focalPoint
    const rad = (graus * Math.PI) / 180
    PLANOS_2D.filter((p) => p !== plano).forEach((p) => {
      const v = this.vp(p) as unknown as {
        getCamera: () => { viewPlaneNormal: number[]; viewUp: number[]; focalPoint: number[]; position: number[] }
        setCamera: (c: Record<string, unknown>) => void
      } | null
      const cam = v?.getCamera()
      if (!v || !cam) return
      const girarPonto = (pt: number[]) => somar(centro, girar(subtrair(pt, centro), eixo, rad))
      v.setCamera({
        viewPlaneNormal: girar(cam.viewPlaneNormal, eixo, rad),
        viewUp: girar(cam.viewUp, eixo, rad),
        focalPoint: girarPonto(cam.focalPoint),
        position: girarPonto(cam.position),
      })
    })
    this.motor?.render()
    this.depoisDeAngular()
  }

  /**
   * Inclinacao das linhas no plano (graus, anti-horario positivo): o angulo,
   * visto neste plano, entre a linha de referencia agora e no comeco.
   */
  inclinacao(plano: Plano2d): number | null {
    const ref = REFERENCIA_DA_INCLINACAO[plano]
    const n = this.vp(plano)?.getCamera()?.viewPlaneNormal
    const atual = this.vp(ref)?.getCamera()?.viewPlaneNormal
    const inicial = this.normaisIniciais[ref]
    if (!n || !atual || !inicial) return null
    const eixo = normalizar(n)
    const proj = (v: number[]) => subtrair(v, escalar(eixo, produtoEscalar(v, eixo)))
    const a = proj(inicial)
    const b = proj(atual)
    if (Math.hypot(...a) < 1e-3 || Math.hypot(...b) < 1e-3) return null
    const ang = (Math.atan2(produtoEscalar(eixo, vetorial(a, b)), produtoEscalar(a, b)) * 180) / Math.PI
    const r = Math.round(ang * 10) / 10
    return Object.is(r, -0) ? 0 : r
  }

  // ------------------------------------------------------------ mouse facil
  // CONTROLES NO PROPRIO QUADRO (01/12/2026; pedido: zoom, deslocamento e
  // janela acessiveis pelo mouse, sem decorar botoes/teclas). A tela chama
  // estes metodos a partir de botoes e "alcas de arrastar" em cada quadro.

  /** zoom em passos (fator > 1 aproxima) */
  zoomPasso(plano: Plano, fator: number) {
    const v = this.vp(plano) as unknown as { getZoom?: () => number; setZoom?: (z: number) => void; render: () => void } | null
    if (!v?.getZoom || !v.setZoom || !(fator > 0)) return
    v.setZoom(Math.min(40, Math.max(0.1, v.getZoom() * fator)))
    v.render()
  }

  /** desloca a imagem junto com o mouse (dx, dy em pixels da tela) */
  moverArrastando(plano: Plano, dx: number, dy: number) {
    const v = this.vp(plano) as unknown as {
      getCamera: () => { focalPoint: number[]; position: number[] }
      setCamera: (c: Record<string, unknown>) => void
      canvasToWorld: (p: [number, number]) => number[]
      render: () => void
    } | null
    if (!v || (!dx && !dy)) return
    const a = v.canvasToWorld([0, 0])
    const b = v.canvasToWorld([dx, dy])
    const d = subtrair(b, a)
    const cam = v.getCamera()
    v.setCamera({ focalPoint: subtrair(cam.focalPoint, d), position: subtrair(cam.position, d) })
    v.render()
  }

  /**
   * brilho e contraste arrastando: para os lados muda o contraste (largura da
   * janela), para cima clareia e para baixo escurece (nivel)
   */
  janelaArrastando(plano: Plano, dx: number, dy: number) {
    if (plano === 'tresD' || !this.faixa) return
    const v = this.vp(plano)
    const voi = v?.getProperties?.()?.voiRange
    if (!v || !voi) return
    const passo = Math.max(0.5, (this.faixa[1] - this.faixa[0]) / 600)
    const largura = Math.max(1, voi.upper - voi.lower + dx * passo)
    const centro = (voi.upper + voi.lower) / 2 + dy * passo
    v.setProperties({ voiRange: { lower: centro - largura / 2, upper: centro + largura / 2 } })
    v.render()
  }

  restaurarZoom() {
    PLANOS.forEach((p) => this.vp(p)?.resetCamera({ resetPan: true, resetZoom: true }))
    this.motor?.render()
  }

  // ---------------------------------------------------------------- janela
  /** janela em HU (convertida para a escala do exame); null = a do aparelho */
  janela(largura: number | null, nivel: number | null) {
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      const v = this.vp(p)
      if (!v) return
      if (largura === null || nivel === null || !this.escala) {
        const dims = this.estadoVolume.faixa
        if (dims) v.setProperties({ voiRange: { lower: dims[0], upper: dims[1] } })
      } else {
        v.setProperties({ voiRange: faixaDaJanela(this.escala, largura, nivel) })
      }
      v.render()
    })
  }

  inverter(ligado: boolean) {
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      this.vp(p)?.setProperties({ invert: ligado })
      this.vp(p)?.render()
    })
  }

  /** nitidez (0 a 1) - filtro do proprio motor, so na tela (o DICOM nao muda) */
  /**
   * SUAVIZAR (05/12/2026, Onda 1; corrigido 13/12/2026): o Cornerstone3D NAO
   * tem propriedade de "denoise"; a antiga `smoothing` era ignorada (no-op). O
   * controle suportado e a INTERPOLACAO entre os voxels: LINEAR (1) suaviza o
   * granulado; NEAREST (0) mostra os pixels reais (mais "duro"). valor > 0 ->
   * suave (linear); valor 0 -> cru (nearest). So na tela, o DICOM nao muda.
   */
  suavizar(valor: number) {
    const tipo = valor > 0 ? 1 : 0 // 1 = LINEAR, 0 = NEAREST
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      this.vp(p)?.setProperties({ interpolationType: tipo })
      this.vp(p)?.render()
    })
  }

  nitidez(valor: number) {
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      this.vp(p)?.setProperties({ sharpening: valor })
      this.vp(p)?.render()
    })
  }

  // ---------------------------------------------------------------- espessura
  /** espessura do corte em mm (<= espacamento = corte fino) e o modo da projecao */
  espessura(mm: number, modo: ModoEspessura) {
    const BM = core.Enums.BlendModes as unknown as Record<string, unknown>
    const fino = !mm || (this.estadoVolume.espacamento && mm <= Math.min(...this.estadoVolume.espacamento))
    const mistura = fino ? BM.COMPOSITE : modo === 'mip' ? BM.MAXIMUM_INTENSITY_BLEND : modo === 'minip' ? BM.MINIMUM_INTENSITY_BLEND : BM.AVERAGE_INTENSITY_BLEND
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      const v = this.vp(p)
      if (!v) return
      v.setBlendMode(mistura)
      if (fino) v.resetSlabThickness()
      else v.setSlabThickness(mm)
      v.render()
    })
  }

  // ---------------------------------------------------------------- 3D
  /** limiar da predefinicao atual em HU (null = automatico do exame) */
  limiar3d(hu: number | null) {
    this.limiarHu = hu
    this.aplicar3d()
  }

  /** etapa 1c: osso, dentes, pele, vias aereas ou MIP 3D (o limiar volta ao automatico) */
  predefinicao3d(p: Predefinicao3d) {
    this.predefinicao = p
    this.limiarHu = null
    this.aplicar3d()
  }

  predefinicaoAtual() {
    return this.predefinicao
  }

  private limiarAutoDaPredefinicao(): number | null {
    if (!this.escala || this.limiarAuto === null) return null
    return limiarPadrao(this.predefinicao, this.escala, this.limiarAuto, this.limiarDentes)
  }

  limiarAtualHu(): number | null {
    if (!this.escala) return null
    if (this.limiarHu !== null) return this.limiarHu
    const auto = this.limiarAutoDaPredefinicao()
    return auto !== null ? Math.round(paraHu(this.escala, auto)) : null
  }

  private aplicar3d() {
    const v = this.vp('tresD')
    const auto = this.limiarAutoDaPredefinicao()
    if (!v || !this.escala || auto === null || !this.faixa) return
    try {
      const actor = v.getActors()[0].actor as unknown as {
        getProperty: () => {
          getScalarOpacity: (i: number) => { removeAllPoints: () => void; addPointLong: (...a: number[]) => void }
          getRGBTransferFunction: (i: number) => { removeAllPoints: () => void; addRGBPointLong: (...a: number[]) => void }
          setShade?: (ligado: boolean) => void
        }
        getMapper: () => { setBlendMode?: (m: number) => void }
      }
      const prop = actor.getProperty()
      const limiar = this.limiarHu !== null ? paraExame(this.escala, this.limiarHu) : auto
      const tf = transferencia(this.predefinicao, limiar, this.faixa)
      const opac = prop.getScalarOpacity(0)
      opac.removeAllPoints()
      tf.opacidade.forEach(([x, y]) => opac.addPointLong(x, y, 0.5, 0))
      const cor = prop.getRGBTransferFunction(0)
      cor.removeAllPoints()
      tf.cor.forEach(([x, r, g, b]) => cor.addRGBPointLong(x, r, g, b, 0.5, 0))
      // MIP 3D: 1 = maxima intensidade; 0 = volume com luz e sombra
      actor.getMapper().setBlendMode?.(tf.mip ? 1 : 0)
      prop.setShade?.(!tf.mip)
      // pedacos do "remover a caixa" usam a mesma propriedade; o modo do raio e por mapper
      ;(v.getActors?.() ?? []).slice(1).forEach((a) => (a.actor as unknown as { getMapper: () => { setBlendMode?: (m: number) => void } }).getMapper().setBlendMode?.(tf.mip ? 1 : 0))
      v.render()
    } catch {
      // volume 3D ainda montando: aplica quando o volume terminar
    }
  }

  /** RECORTE 3D (etapa 1c): so o que esta dentro da caixa aparece no 3D */
  recorte3d(r: Recorte, modo: ModoRecorte = this.modoRecorte) {
    this.recorte = normalizarRecorte(r)
    this.modoRecorte = modo
    this.aplicarRecorte()
    this.vp('tresD')?.render()
    return this.recorte
  }

  /**
   * CAIXA ARRASTADA (Fase 2, 09/12/2026): o usuario desenha um retangulo num
   * quadro 2D (coordenadas de tela, x0,y0 -> x1,y1) e isso vira a caixa de
   * recorte do 3D. Converte cada canto: tela -> mundo (canvasToWorld do quadro)
   * -> indice do volume (worldToIndex), e caixaParaRecorte monta o recorte,
   * mexendo so nos dois eixos do plano (o eixo perpendicular mantem o atual).
   * O 3D ja atualiza (recorte3d). Devolve o recorte aplicado, ou null se nao
   * deu para converter.
   */
  recorteDaCaixa(plano: Plano, x0: number, y0: number, x1: number, y1: number): Recorte | null {
    if (plano === 'tresD') return null
    const v = this.vp(plano) as unknown as { canvasToWorld?: (p: [number, number]) => number[] } | null
    const volume = core.cache.getVolume(this.volumeId) as unknown as {
      dimensions: [number, number, number]
      imageData: { worldToIndex: (p: number[]) => number[] }
    } | undefined
    const novo = caixaDaTela(v, volume, x0, y0, x1, y1, this.recorte)
    return novo ? this.recorte3d(novo) : null
  }

  /** 3D SO DO TRECHO marcado com Inicio e Fim (05/12/2026): recebe os 2
   *  planos (lib/estacao/inicioFim.ts planosDaFaixa); lista vazia = 3D inteiro.
   *  Soma com a caixa de recorte (as duas valem ao mesmo tempo). */
  faixa3d(planos: { origem: number[]; normal: number[] }[]) {
    this.trecho3d = planos.slice(0, 2)
    this.aplicarRecorte()
    this.vp('tresD')?.render()
    return this.trecho3d.length > 0
  }

  private planosDaFaixaVtk() {
    return this.trecho3d.map(({ origem, normal }) => vtkPlane.newInstance({
      origin: origem.slice(0, 3) as [number, number, number],
      normal: normal.slice(0, 3) as [number, number, number],
    }))
  }

  private mapper3d() {
    try {
      const actor = this.vp('tresD')?.getActors()[0]?.actor as unknown as {
        getMapper: () => {
          removeAllClippingPlanes: () => void
          addClippingPlane: (p: unknown) => void
          getInputData: () => {
            getDimensions: () => [number, number, number]
            indexToWorld: (i: number[]) => number[]
            getDirection: () => number[]
          } | null
        }
      } | undefined
      return actor?.getMapper() ?? null
    } catch {
      return null
    }
  }

  /** ESTRUTURA PINTADA DENTRO DO 3D (05/12/2026, Documento Mestre 5.3):
   *  poe (ou troca) uma superficie vtk.js no quadro 3D, por cima do volume.
   *  O ator ja vem na posicao do paciente (components/segmentacao/cena3dEstrutura). */
  mostrarAtor3d(uid: string, ator: unknown) {
    const v = this.vp('tresD') as unknown as {
      addActor: (a: { uid: string; actor: unknown }) => void
      removeActors: (uids: string[]) => void
      render: () => void
    } | null
    if (!v) return false
    try { v.removeActors([uid]) } catch { /* ainda nao estava */ }
    v.addActor({ uid, actor: ator })
    v.render()
    return true
  }

  tirarAtor3d(uid: string) {
    const v = this.vp('tresD') as unknown as { removeActors: (uids: string[]) => void; render: () => void } | null
    if (!v) return
    try { v.removeActors([uid]) } catch { /* ja removido */ }
    v.render()
  }

  private aplicarRecorte() {
    const mapper = this.mapper3d()
    const dados = mapper?.getInputData()
    const v = this.vp('tresD') as unknown as {
      getActors: () => { uid: string; actor: unknown }[]
      addActor: (a: { uid: string; actor: unknown }) => void
      removeActors: (uids: string[]) => void
    } | null
    if (!mapper || !dados || !v) return
    const principal = v.getActors?.()?.[0]?.actor as {
      setVisibility?: (s: boolean) => void
      getProperty?: () => unknown
    } | undefined
    if (this.pedacos.length) {
      try { v.removeActors?.(this.pedacos) } catch { /* ja removidos */ }
      this.pedacos = []
    }
    mapper.removeAllClippingPlanes()
    principal?.setVisibility?.(true)
    this.planosDaFaixaVtk().forEach((p) => mapper.addClippingPlane(p))
    if (semRecorte(this.recorte)) return
    const d = Array.from(dados.getDirection())
    const planos = (caixa: Recorte) => planosDoRecorte(caixa, dados.getDimensions(), (i) => Array.from(dados.indexToWorld(i)), {
      x: d.slice(0, 3), y: d.slice(3, 6), z: d.slice(6, 9),
    }).map(({ origem, normal }) => vtkPlane.newInstance({ origin: origem as [number, number, number], normal: normal as [number, number, number] }))
    if (this.modoRecorte === 'manter') {
      planos(this.recorte).forEach((p) => mapper.addClippingPlane(p))
      return
    }
    // REMOVER A CAIXA: um volume de trabalho SO PARA O 3D, copia dos voxels
    // com o interior da caixa apagado (valor do ar). O volume principal fica
    // escondido; os planos (axial, sagital, coronal) e o exame original nao
    // mudam. (Varios volumes recortados - um por pedaco de fora - deixavam o
    // 3D apagado no vtk.js; uma copia so e o caminho estavel.)
    const ator = this.volumeSemCaixa(dados, mapper, principal?.getProperty?.())
    if (!ator) return
    principal?.setVisibility?.(false)
    try {
      const m = (ator as { getMapper?: () => { addClippingPlane: (p: unknown) => void } }).getMapper?.()
      this.planosDaFaixaVtk().forEach((p) => m?.addClippingPlane(p))
    } catch { /* sem mapper: o trecho vale so no volume principal */ }
    const uid = `${this.grupo3d}-sem-caixa`
    v.addActor({ uid, actor: ator })
    this.pedacos.push(uid)
  }

  private volumeSemCaixa(dados: unknown, mapper: unknown, propriedade: unknown) {
    try {
      const im = dados as {
        get: (k: string) => { voxelManager?: { getCompleteScalarDataArray: () => ArrayLike<number> & { constructor: new (n: number) => Float32Array } } }
        getDimensions: () => [number, number, number]
        getSpacing: () => number[]
        getOrigin: () => number[]
        getDirection: () => number[]
      }
      const original = im.get('voxelManager').voxelManager?.getCompleteScalarDataArray()
      if (!original) return null
      const copia = new (original.constructor as new (n: number) => Float32Array)(original.length)
      copia.set(original as unknown as Float32Array)
      let ar = Infinity
      for (let k = 0; k < copia.length; k += 97) if (copia[k] < ar) ar = copia[k]
      const [nx, ny, nz] = im.getDimensions()
      const faixa = (f: [number, number], n: number) => [Math.max(0, Math.floor(f[0] * (n - 1))), Math.min(n - 1, Math.ceil(f[1] * (n - 1)))]
      const [x0, x1] = faixa(this.recorte.x, nx)
      const [y0, y1] = faixa(this.recorte.y, ny)
      const [z0, z1] = faixa(this.recorte.z, nz)
      for (let z = z0; z <= z1; z++) {
        for (let y = y0; y <= y1; y++) {
          const base = z * nx * ny + y * nx
          copia.fill(ar, base + x0, base + x1 + 1)
        }
      }
      const nova = vtkImageData.newInstance()
      nova.setDimensions(nx, ny, nz)
      nova.setSpacing(im.getSpacing() as [number, number, number])
      nova.setOrigin(im.getOrigin() as [number, number, number])
      nova.setDirection(im.getDirection() as never)
      nova.getPointData().setScalars(vtkDataArray.newInstance({ name: 'Pixels', values: copia, numberOfComponents: 1 }))
      const m = vtkVolumeMapper.newInstance()
      m.setInputData(nova)
      copiarAjustesDoMapper(mapper, m)
      m.setBlendMode((mapper as { getBlendMode?: () => number }).getBlendMode?.() ?? 0)
      const ator = vtkVolume.newInstance()
      ator.setMapper(m)
      if (propriedade) ator.setProperty(propriedade as never)
      return ator
    } catch {
      return null
    }
  }

  /** letras dos lados de cada eixo do volume (ex.: D -> E), para o painel do recorte */
  eixos3d(idioma: 'pt' | 'en' = 'pt'): { x: [string, string]; y: [string, string]; z: [string, string] } | null {
    const dados = this.mapper3d()?.getInputData()
    if (!dados) return null
    const d = Array.from(dados.getDirection())
    const par = (v: number[]): [string, string] => [letraDoVetor(v.map((a) => -a), idioma), letraDoVetor(v, idioma)]
    return { x: par(d.slice(0, 3)), y: par(d.slice(3, 6)), z: par(d.slice(6, 9)) }
  }

  /** VISTAS RAPIDAS do 3D: frente, tras, direita, esquerda, cima, baixo */
  vista3d(vista: Vista3d) {
    const v = this.vp('tresD') as unknown as {
      getCamera: () => { focalPoint: number[]; position: number[] }
      setCamera: (c: Record<string, unknown>) => void
      resetCamera: (o?: Record<string, boolean>) => void
      render: () => void
    } | null
    if (!v) return
    const { normal, cima } = CAMERA_DA_VISTA[vista]
    const cam = v.getCamera()
    const distancia = Math.hypot(...cam.position.map((x, i) => x - cam.focalPoint[i])) || 500
    v.setCamera({
      viewPlaneNormal: normal,
      viewUp: cima,
      focalPoint: cam.focalPoint,
      position: cam.focalPoint.map((x, i) => x + normal[i] * distancia),
    })
    v.resetCamera({ resetPan: true, resetZoom: true, resetToCenter: true })
    this.aplicarRecorte()
    v.render()
  }

  /** 3D mais fino (mais amostras por raio): mais nitido, um pouco mais lento */
  qualidade3d(fina: boolean) {
    this.amostras3d = fina ? 0.5 : 1
    if (!this.tresDPronto) return
    this.vezRefino++ // a escolha da pessoa vale na hora, sem os passos do inicio
    this.aliviado = false
    this.areaMedida = null
    this.amostrar3d(this.amostras3d)
    this.ouvintes.ao3dDetalhe?.('total')
  }

  private amostrar3d(multiplicador: number) {
    const v = this.vp('tresD') as unknown as { setSampleDistanceMultiplier?: (m: number) => void } | null
    v?.setSampleDistanceMultiplier?.(multiplicador)
    this.aplicarRecorte()
  }

  /** a placa nao aguentou a qualidade total no tamanho medido */
  private parouSimples = false
  private pontosDo3d() {
    const tela = (this.vp('tresD') as unknown as { canvas?: HTMLCanvasElement } | null)?.canvas
    return (tela?.width ?? 0) * (tela?.height ?? 0)
  }

  /** RDX-111: recomeca do 3D leve (ao abrir, e quando o quadro cresce: mais pontos pesam mais) */
  private refinar3d() {
    this.parouSimples = this.aliviado = false
    this.areaMedida = this.pontosDo3d()
    this.ouvintes.ao3dDetalhe?.('melhorando')
    this.amostrar3d(Math.max(this.amostras3d, AMOSTRAS_INICIAIS))
    this.refino = this.subirDetalhe(++this.vezRefino)
  }

  /**
   * Do 3D leve ate a qualidade total, medindo a placa a cada passo. Se o passo seguinte
   * for passar do teto, ou se nao der para medir, para ali e avisa.
   */
  private async subirDetalhe(vez: number) {
    const quadro = this.vp('tresD')
    const parou = () => !this.motor || this.fechada || this.placaParou || vez !== this.vezRefino
    if (!quadro || parou()) return
    const medir = async () => (parou() ? Infinity : (await tempoDoDesenho(this.motor!, quadro)) ?? Infinity)
    let atual = Math.max(this.amostras3d, AMOSTRAS_INICIAIS)
    let anterior: number | null = null
    await medir() // o 1o desenho inclui preparar a placa: nao serve de medida
    while (!parou() && atual > this.amostras3d) {
      let ms = await medir()
      // o dobro de amostras custa no maximo o dobro; com 2 medidas, sabe-se quanto cresce
      const previsto = () => (anterior === null || ms === Infinity ? ms * 2 : ms + 2 * Math.max(0, ms - anterior))
      if (previsto() > TETO_DESENHO_MS) ms = Math.min(ms, await medir()) // confere antes de desistir
      if (parou()) return
      if (previsto() > TETO_DESENHO_MS) { this.parouSimples = true; this.ouvintes.ao3dDetalhe?.('simples'); return }
      anterior = ms
      atual = Math.max(this.amostras3d, atual / 2)
      this.amostrar3d(atual)
    }
    if (!parou()) this.ouvintes.ao3dDetalhe?.('total')
  }

  /** para a foto e o video do 3D nao sairem com o detalhe pela metade */
  detalheDo3dPronto(): Promise<void> {
    // se o quadro mudar de tamanho durante a espera, o detalhe recomeca: espera o novo tambem (RDX-125)
    const esperar = async () => {
      let visto: Promise<void> | null = null
      while (visto !== this.refino) { visto = this.refino; await visto }
    }
    return Promise.race([esperar(), new Promise<void>((ok) => { setTimeout(ok, ESPERA_DETALHE_MS) })])
  }

  /**
   * AQUISICAO EM ROTACAO (pasta pessoal): gira a camera do 3D a partir da vista
   * atual (a "frente"), tira uma foto PNG a cada passo e VOLTA a camera para
   * onde estava. Cada foto e reduzida para no maximo 1024 px no lado maior.
   */
  async capturarRotacoes(tomadas: Tomada[], aoProgresso?: (feitas: number) => void): Promise<Blob[]> {
    const v = this.vp('tresD') as unknown as {
      getCamera: () => Camera3d
      setCamera: (c: Record<string, unknown>) => void
      render: () => void
      canvas: HTMLCanvasElement
    } | null
    if (!v || !this.tresDPronto) throw new Error('3D ainda não está pronto')
    await this.detalheDo3dPronto()
    const original = v.getCamera()
    const frente: Camera3d = { focalPoint: [...original.focalPoint], position: [...original.position], viewUp: [...original.viewUp] }
    const fotos: Blob[] = []
    try {
      for (const [i, tomada] of tomadas.entries()) {
        const cam = cameraDaTomada(frente, tomada)
        const normal = cam.position.map((x, k) => x - cam.focalPoint[k])
        const n = Math.hypot(normal[0], normal[1], normal[2]) || 1
        v.setCamera({ ...cam, viewPlaneNormal: normal.map((x) => x / n) })
        this.aplicarRecorte()
        v.render()
        await doisQuadros()
        fotos.push(await fotoReduzida(v.canvas))
        aoProgresso?.(i + 1)
      }
    } finally {
      const n0 = frente.position.map((x, k) => x - frente.focalPoint[k])
      const n = Math.hypot(n0[0], n0[1], n0[2]) || 1
      v.setCamera({ ...frente, viewPlaneNormal: n0.map((x) => x / n) })
      this.aplicarRecorte()
      v.render()
    }
    return fotos
  }

  /**
   * VIDEO (05/12/2026, item 13): grava a rolagem dos `cortes` (indices) de um
   * plano 2D, ou a volta do 3D pelos `angulos` (graus para a direita), num
   * video no proprio navegador. O gravador fica PAUSADO enquanto cada quadro
   * e desenhado e so grava 1/fps segundo de cada um: assim a velocidade do
   * video e a escolhida, mesmo num computador lento. No fim a vista VOLTA
   * para onde estava. `parar()` (devolvida em
   * `aoComecar`) encerra antes e entrega o que ja foi gravado.
   */
  async gravarVideo(
    pedido: { plano: Plano; cortes?: number[]; angulos?: number[]; fps: number; formato: FormatoVideo },
    aoProgresso?: (feitos: number, total: number) => void,
    aoComecar?: (parar: () => void) => void,
  ): Promise<Blob> {
    const v = this.vp(pedido.plano) as unknown as {
      getCamera: () => Record<string, unknown> & Camera3d
      setCamera: (c: Record<string, unknown>) => void
      render: () => void
      canvas: HTMLCanvasElement
    } | null
    const rotacao = pedido.plano === 'tresD'
    if (!v || (rotacao && !this.tresDPronto)) throw new Error('quadro indisponivel')
    const passos = rotacao ? pedido.angulos ?? [] : pedido.cortes ?? []
    if (!passos.length) throw new Error('nada para gravar')
    if (typeof MediaRecorder === 'undefined') throw new Error('gravador indisponivel')
    if (rotacao) await this.detalheDo3dPronto()

    const [largura, altura] = tamanhoDoVideo(v.canvas.width, v.canvas.height)
    const tela = document.createElement('canvas')
    tela.width = largura
    tela.height = altura
    const ctx = tela.getContext('2d')
    if (!ctx) throw new Error('gravador indisponivel')
    const fluxo = (tela as HTMLCanvasElement & { captureStream: (fps?: number) => MediaStream }).captureStream(0)
    const trilha = fluxo.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void }
    const gravador = new MediaRecorder(fluxo, { mimeType: pedido.formato.mime, videoBitsPerSecond: 6_000_000 })
    const pedacos: Blob[] = []
    gravador.ondataavailable = (e) => { if (e.data.size) pedacos.push(e.data) }
    const terminou = new Promise<void>((ok) => { gravador.onstop = () => ok() })

    const original = v.getCamera()
    const frente: Camera3d = { focalPoint: [...original.focalPoint], position: [...(original.position ?? [])], viewUp: [...original.viewUp] }
    let parado = false
    aoComecar?.(() => { parado = true })
    const intervalo = 1000 / pedido.fps
    const escalaVideo = this.escalaNoRodape()

    gravador.start()
    gravador.pause()
    try {
      for (const [i, passo] of passos.entries()) {
        if (parado) break
        if (rotacao) {
          const cam = cameraDaTomada(frente, { direcao: 'direita', graus: passo })
          const n0 = cam.position.map((x, k) => x - cam.focalPoint[k])
          const n = Math.hypot(n0[0], n0[1], n0[2]) || 1
          v.setCamera({ ...cam, viewPlaneNormal: n0.map((x) => x / n) })
          this.aplicarRecorte()
        } else {
          this.irParaCorte(pedido.plano, passo + 1) // `cortes` conta a partir de 0
        }
        v.render()
        await doisQuadros()
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, largura, altura)
        ctx.drawImage(v.canvas, 0, 0, largura, altura)
        desenharCarimbos(ctx, largura, altura, escalaVideo, MARCA_DO_VIDEO)
        gravador.resume()
        trilha.requestFrame?.()
        await new Promise((ok) => setTimeout(ok, intervalo))
        gravador.pause()
        aoProgresso?.(i + 1, passos.length)
      }
    } finally {
      gravador.stop()
      fluxo.getTracks().forEach((tr) => tr.stop())
      if (rotacao) {
        const n0 = frente.position.map((x, k) => x - frente.focalPoint[k])
        const n = Math.hypot(n0[0], n0[1], n0[2]) || 1
        v.setCamera({ ...frente, viewPlaneNormal: n0.map((x) => x / n) })
        this.aplicarRecorte()
      } else {
        v.setCamera(original)
      }
      v.render()
    }
    await terminou
    return new Blob(pedacos, { type: pedido.formato.mime.split(';')[0] })
  }

  /**
   * PANORAMICA (04/12/2026): com `aoPonto`, cada clique no AXIAL vira um ponto
   * da arcada (o clique nao chega as outras ferramentas; a roda continua
   * passando os cortes). Com null, volta ao normal.
   */
  tracarArcada(aoPonto: ((mundo: number[], px: [number, number]) => void) | null) {
    this.pararArcada?.()
    this.pararArcada = null
    const el = this.elementos.axial
    if (!aoPonto || !el) return
    const aoClicar = (ev: MouseEvent) => {
      if (ev.button !== 0) return
      ev.stopImmediatePropagation()
      ev.preventDefault()
      const v = this.vp('axial')
      const volume = core.cache.getVolume(this.volumeId) as unknown as {
        dimensions: [number, number, number]
        imageData: { worldToIndex: (p: number[]) => number[] }
      } | undefined
      if (!v || !volume?.imageData) return
      const r = el.getBoundingClientRect()
      try {
        const mundo = v.canvasToWorld([ev.clientX - r.left, ev.clientY - r.top])
        const px = pixelDoIndice(volume.imageData.worldToIndex(mundo), volume.dimensions[0], volume.dimensions[1])
        if (px) aoPonto([...mundo], px)
      } catch { /* fora do volume */ }
    }
    // em captura e antes das ferramentas do motor (que ouvem o mesmo elemento)
    el.addEventListener('mousedown', aoClicar, true)
    el.addEventListener('pointerdown', parar, true)
    function parar(ev: PointerEvent) {
      if (ev.button === 0) ev.stopImmediatePropagation()
    }
    this.pararArcada = () => {
      el.removeEventListener('mousedown', aoClicar, true)
      el.removeEventListener('pointerdown', parar, true)
    }
  }

  /**
   * MARCAR A LESAO (Fase B, 08/12/2026): um ARRASTO num quadro de plano vira
   * uma geometria para o exercicio "ache a lesao". `aoArrasto` recebe o inicio
   * e o fim do arrasto (mm) e o plano; `terminou` indica o soltar do botao.
   * null volta ao normal. O componente interpreta por forma e le planoAtual().
   */
  marcarLesao(aoArrasto: ((d: { plano: Plano2d; inicio: number[]; fim: number[]; terminou: boolean }) => void) | null) {
    this.pararMarcar?.()
    this.pararMarcar = null
    if (!aoArrasto) return
    const desligar: (() => void)[] = []
    PLANOS_2D.forEach((p) => {
      const el = this.elementos[p]
      if (!el) return
      let inicio: number[] | null = null
      const mundoDe = (ev: MouseEvent): number[] | null => {
        const v = this.vp(p)
        if (!v) return null
        const r = el.getBoundingClientRect()
        try { return [...v.canvasToWorld([ev.clientX - r.left, ev.clientY - r.top])] } catch { return null }
      }
      const onDown = (ev: MouseEvent) => {
        if (ev.button !== 0) return
        ev.stopImmediatePropagation(); ev.preventDefault()
        inicio = mundoDe(ev)
      }
      const onMove = (ev: MouseEvent) => {
        if (!inicio) return
        const fim = mundoDe(ev)
        if (fim) aoArrasto({ plano: p, inicio, fim, terminou: false })
      }
      const onUp = (ev: MouseEvent) => {
        if (!inicio) return
        const fim = mundoDe(ev) ?? inicio
        aoArrasto({ plano: p, inicio, fim, terminou: true })
        inicio = null
      }
      const parar = (ev: PointerEvent) => { if (ev.button === 0) ev.stopImmediatePropagation() }
      el.addEventListener('mousedown', onDown, true)
      el.addEventListener('mousemove', onMove, true)
      window.addEventListener('mouseup', onUp, true)
      el.addEventListener('pointerdown', parar, true)
      desligar.push(() => {
        el.removeEventListener('mousedown', onDown, true)
        el.removeEventListener('mousemove', onMove, true)
        window.removeEventListener('mouseup', onUp, true)
        el.removeEventListener('pointerdown', parar, true)
      })
    })
    this.pararMarcar = () => desligar.forEach((f) => f())
  }

  /** onde um ponto do mundo aparece num quadro (pixels do quadro) */
  naTela(plano: Plano, mundo: number[]): [number, number] | null {
    const v = this.vp(plano) as unknown as { worldToCanvas?: (p: number[]) => number[] } | null
    if (!v?.worldToCanvas) return null
    try {
      const [x, y] = v.worldToCanvas(mundo)
      return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null
    } catch {
      return null
    }
  }

  // ---------------------------------------------------------------- medidas
  /**
   * Redesenha o layer (SVG) das medidas nos 3 planos. 13/12/2026 (bug "o 'x'
   * nao apaga"): removeAnnotation tira a medida da memoria, mas o motor.render()
   * so redesenha o volume; o traco da medida fica na tela ate o layer das
   * anotacoes ser redesenhado. triggerAnnotationRender forca esse redesenho.
   */
  private redesenharMedidas() {
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      const el = (this.vp(p) as unknown as { element?: HTMLDivElement } | null)?.element
      if (el) {
        try { tools.utilities.triggerAnnotationRender(el) } catch { /* layer ainda nao pronto */ }
      }
    })
  }

  /** apagar fica no historico: Ctrl+Z traz a medida de volta (05/12/2026) */
  apagarMedida(uid: string) {
    this.memoDeApagar(uid)
    tools.annotation.state.removeAnnotation(uid)
    this.motor?.render()
    this.redesenharMedidas()
    this.avisarMedidas()
  }

  /**
   * MEDIDA EMBAIXO DO MOUSE (05/12/2026, pedido do Luciano: "colocar o mouse em
   * cima e aparecer um minimo icone nela ... para apagar"). Devolve a medida
   * visivel neste quadro a ate `perto` pixels do ponto (x, y do quadro) e onde
   * por o botaozinho de apagar: logo acima e a direita do ponto mais alto dela,
   * fora do traco (para nao cobrir a imagem medida).
   */
  medidaPerto(plano: Plano, x: number, y: number, perto = 8): { uid: string; botao: [number, number] } | null {
    if (plano === 'tresD') return null
    const v = this.vp(plano) as unknown as { element?: HTMLDivElement; worldToCanvas?: (p: number[]) => number[] } | null
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos) as unknown as {
      getToolInstance?: (nome: string) => {
        isPointNearTool?: (el: HTMLDivElement, a: unknown, p: number[], d: number, tipo: string) => boolean
        filterInteractableAnnotationsForElement?: (el: HTMLDivElement, a: unknown[]) => unknown[] | undefined
      } | undefined
    } | undefined
    if (!v?.element || !v.worldToCanvas || !g?.getToolInstance) return null
    // so as MEDIDAS (nao as linhas de referencia, que cruzam tudo)
    const nomes = [FERRAMENTAS.distancia, FERRAMENTAS.angulo, FERRAMENTAS.densidade, FERRAMENTAS.area, FERRAMENTAS.retangulo, FERRAMENTAS.seta]
    for (const nome of nomes) {
      const ferramenta = g.getToolInstance(nome)
      if (!ferramenta?.isPointNearTool) continue
      let lista: unknown[] = []
      try {
        const todas = (tools.annotation.state.getAnnotations(nome, v.element) ?? []) as unknown[]
        // so as que aparecem NESTE corte deste quadro
        lista = ferramenta.filterInteractableAnnotationsForElement?.(v.element, todas) ?? todas
      } catch { continue }
      for (const a of lista as { annotationUID?: string; data?: { handles?: { points?: number[][] } } }[]) {
        let perto1 = false
        try { perto1 = !!ferramenta.isPointNearTool(v.element, a, [x, y], perto, 'mouse') } catch { perto1 = false }
        const pontos = a.data?.handles?.points
        if (!perto1 || !a.annotationUID || !pontos?.length) continue
        let alto: [number, number] | null = null
        for (const p of pontos) {
          try {
            const [cx, cy] = v.worldToCanvas(p)
            if (Number.isFinite(cx) && Number.isFinite(cy) && (!alto || cy < alto[1])) alto = [cx, cy]
          } catch { /* ponto fora */ }
        }
        if (alto) return { uid: a.annotationUID, botao: [alto[0] + 10, alto[1] - 10] }
      }
    }
    return null
  }

  /** "Apagar todas": so as medidas deste exame. As linhas de referencia e a barra
   *  de escala moram na mesma memoria do motor e continuam (N2-10 / RDX-032). */
  apagarMedidas() {
    this.cancelarMedidaPendente() // pela metade, ela entraria no historico: o 1o desfazer nao mudaria nada (RDX-088)
    const h = this.historico()
    const uids = this.medidasDoExame().map((a) => a.annotationUID)
    h?.startGroupRecording()
    uids.forEach((uid) => this.memoDeApagar(uid))
    h?.endGroupRecording()
    uids.forEach((uid) => tools.annotation.state.removeAnnotation(uid))
    this.motor?.render()
    this.redesenharMedidas()
    this.avisarMedidas()
  }

  // ---------------------------------------------------------------- perfil
  /** PERFIL DE DENSIDADE (05/12/2026, Onda 3, item 6): os valores (em HU, se o
   *  exame tiver escala) ao longo de uma medida de DISTANCIA - mostra onde
   *  estao as corticais e o osso medular do rebordo. Uso educacional. */
  perfilDaMedida(uid: string, amostras = 120): { comprimentoMm: number; pontos: { mm: number; hu: number }[] } | null {
    const a = tools.annotation.state.getAnnotation(uid) as unknown as {
      metadata?: { toolName?: string; viewportId?: string }
      data?: { handles?: { points?: number[][] } }
    } | undefined
    const pts = a?.data?.handles?.points
    if (!a || a.metadata?.toolName !== FERRAMENTAS.distancia || !pts || pts.length < 2) return null
    if (this.semComoMedir(a.data)) return null // RDX-057: o eixo do grafico e em mm, e aqui nao ha mm
    const plano = (PLANOS_2D as string[]).includes(a.metadata?.viewportId ?? '') ? a.metadata!.viewportId as Plano2d : 'axial'
    const v = this.vp(plano)
    if (!v) return null
    const [p0, p1] = pts
    const comprimento = Math.hypot(...p1.map((x, i) => x - p0[i]))
    if (!(comprimento > 0)) return null
    const n = Math.max(2, Math.min(400, Math.round(amostras)))
    const pontos: { mm: number; hu: number }[] = []
    for (let k = 0; k < n; k++) {
      const f = k / (n - 1)
      const mundo = p0.map((x, i) => x + (p1[i] - x) * f) as [number, number, number]
      let valor: number
      try { valor = v.getIntensityFromWorld(mundo) } catch { continue }
      if (!Number.isFinite(valor)) continue
      pontos.push({ mm: Math.round(f * comprimento * 100) / 100, hu: Math.round(this.escala ? paraHu(this.escala, valor) : valor) })
    }
    return pontos.length >= 2 ? { comprimentoMm: Math.round(comprimento * 100) / 100, pontos } : null
  }

  // ---------------------------------------------------------------- desfazer
  /** DESFAZER / REFAZER (05/12/2026, Onda 1): o historico do Cornerstone guarda
   *  criar, mover e apagar medidas. Devolve se ainda ha o que desfazer/refazer. */
  desfazer() { return this.andarNoHistorico('desfazer') }
  refazer() { return this.andarNoHistorico('refazer') }

  estadoHistorico() {
    const h = this.historico()
    return { desfazer: Boolean(h?.canUndo), refazer: Boolean(h?.canRedo) }
  }

  private historico() {
    const u = (core.utilities ?? {}) as unknown as { HistoryMemo?: { DefaultHistoryMemo?: {
      canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void
      startGroupRecording: () => void; endGroupRecording: () => void; rollbackUnusedGroupItem: () => void
      isRecordingGrouped?: boolean; ring?: unknown[]; position?: number
    } } }
    return u.HistoryMemo?.DefaultHistoryMemo ?? null
  }

  /**
   * MEDIDA PELA METADE (N2-02, 23/12/2026): a seta abre um grupo no historico no
   * 1o clique e so o fecha depois do texto. Desfazer nesse meio tempo apagava
   * OUTRA medida e deixava o grupo quebrado: nenhuma medida nova funcionava. Aqui
   * a que esta sendo desenhada (qualquer tipo) e tirada, sem tocar nas prontas.
   */
  private cancelarMedidaPendente(): boolean {
    const grupo = tools.ToolGroupManager.getToolGroup(this.grupoPlanos) as unknown as {
      getToolInstance?: (nome: string) => { isDrawing?: boolean; editData?: { annotation?: { annotationUID: string; metadata?: { viewportId?: string } }; newAnnotation?: boolean } | null
        cancel?: (el: HTMLDivElement) => unknown; doneEditMemo?: () => void } | undefined
    } | undefined
    for (const nome of MEDIDAS) {
      const f = grupo?.getToolInstance?.(FERRAMENTAS[nome])
      const emAndamento = f?.editData
      const uid = emAndamento?.annotation?.annotationUID
      if (!f?.isDrawing || !uid || !emAndamento?.newAnnotation) continue
      const plano = PLANOS_2D.find((p) => p === emAndamento.annotation?.metadata?.viewportId) ?? 'axial'
      const el = this.elementos[plano]
      try { if (el) f.cancel?.(el) } catch { /* o quadro ja fechou */ }
      f.doneEditMemo?.() // senao a proxima medida herda o registro desta
      this.esquecerNoHistorico(uid)
      tools.annotation.state.removeAnnotation(uid)
      this.redesenharMedidas()
      return true
    }
    return false
  }

  /** tira do historico o registro de uma medida que nao chegou a ficar pronta */
  private esquecerNoHistorico(uid: string) {
    const h = this.historico()
    if (!h) return
    const ultimo = h.ring?.[h.position ?? -1]
    const daMedida = (Array.isArray(ultimo) ? ultimo : [ultimo]) as ({ id?: string } | undefined)[]
    if (h.isRecordingGrouped) {
      if (Array.isArray(ultimo)) ultimo.length = 0
      h.endGroupRecording() // grupo vazio: ele mesmo se retira
    } else if (daMedida[0]?.id === uid) h.rollbackUnusedGroupItem()
  }

  private andarNoHistorico(sentido: 'desfazer' | 'refazer') {
    if (this.cancelarMedidaPendente() && sentido === 'desfazer') {
      this.motor?.render()
      this.avisarMedidas()
      return this.estadoHistorico()
    }
    const h = this.historico()
    try {
      if (sentido === 'desfazer' && h?.canUndo) h.undo()
      if (sentido === 'refazer' && h?.canRedo) h.redo()
    } catch {
      // medida de uma serie ja fechada: ignora
    }
    this.motor?.render()
    this.avisarMedidas()
    return this.estadoHistorico()
  }

  private memoDeApagar(uid: string) {
    try {
      const a = tools.annotation.state.getAnnotation(uid) as unknown as { metadata?: { viewportId?: string; toolName?: string } } | undefined
      // so as medidas (as linhas que cruzam os planos nao entram no historico)
      if (!a || !MEDIDAS.some((m) => FERRAMENTAS[m] === a.metadata?.toolName)) return
      const el = this.motor?.getViewport(a.metadata?.viewportId ?? '')?.element
      const at = tools.AnnotationTool as unknown as { createAnnotationMemo?: (e: unknown, an: unknown, o: { deleting: boolean }) => unknown }
      at.createAnnotationMemo?.(el, a, { deleting: true })
    } catch {
      // sem historico: apaga do mesmo jeito
    }
  }


  /**
   * PLANO DO QUADRO (etapa 1b, serie por angulacao): a direcao perpendicular
   * (normal), o "para cima" e um ponto do corte atual, em mm do paciente.
   * Com as linhas giradas, e o plano obliquo que esta na tela.
   */
  // ---------------------------------------------------------------- aula guiada
  /** AULA GUIADA (05/12/2026): o CRUZAMENTO das linhas, em mm = o ponto comum
   *  aos 3 planos (resolve n_i . x = n_i . f_i). Vale tambem com linhas giradas. */
  centroDasLinhas(): number[] | null {
    const cams = PLANOS_2D.map((p) => this.vp(p)?.getCamera()).filter(Boolean) as { viewPlaneNormal: number[]; focalPoint: number[] }[]
    if (cams.length < 3) return null
    const n = cams.map((c) => c.viewPlaneNormal)
    const d = cams.map((c) => c.viewPlaneNormal.reduce((s, v, i) => s + v * c.focalPoint[i], 0))
    const det = (m: number[][]) =>
      m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    const D = det(n)
    if (Math.abs(D) < 1e-9) return [...cams[0].focalPoint]
    return [0, 1, 2].map((col) => det(n.map((linha, i) => linha.map((v, j) => (j === col ? d[i] : v)))) / D)
  }

  /** leva os 3 planos para passarem pelo ponto (e o centraliza nos quadros) */
  irPara(centro: number[]) {
    if (centro.length !== 3 || !centro.every(Number.isFinite)) return
    PLANOS_2D.forEach((p) => {
      const v = this.vp(p)
      const cam = v?.getCamera()
      if (!v?.setCamera || !cam?.focalPoint || !cam.position) return
      const pos = cam.position
      const delta = centro.map((c, i) => c - cam.focalPoint[i])
      v.setCamera({ focalPoint: [...centro], position: pos.map((x, i) => x + delta[i]) })
      v.render()
    })
  }

  private volumeAberto() {
    return core.cache.getVolume(this.volumeId) as unknown as {
      dimensions: number[]
      spacing: number[]
      direction?: ArrayLike<number>
      imageData?: { worldToIndex: (p: number[]) => number[]; indexToWorld: (i: number[]) => number[] }
      voxelManager?: { getAtIndex: (i: number) => number }
    } | undefined
  }

  /**
   * MESMA POSICAO NA PINTURA (N2-07 / RDX-031): os cortes que passam pelo
   * cruzamento das linhas, na contagem do servidor (a partir de 0). Com as
   * linhas retas sao os numeros mostrados nos quadros; giradas, sai do ponto.
   */
  posicaoNoExame(): Cursor3d | null {
    const v = this.volumeAberto()
    const centro = this.centroDasLinhas()
    if (!v?.imageData || !centro) return null
    const reto = PLANOS_2D.every((p) => {
      const n = this.vp(p)?.getCamera()?.viewPlaneNormal
      return !!n && Math.abs(n.reduce((s, x, i) => s + x * this.eixos[p][i], 0)) > 0.9999
    })
    const [axial, sagital, coronal] = PLANOS_2D.map((p) => this.quadroDosCortes(p)?.numero)
    if (reto && axial && sagital && coronal) return { coluna: sagital - 1, linha: coronal - 1, corte: axial - 1 }
    const dentro = v.imageData.worldToIndex(centro).map((x, i) => Math.max(0, Math.min(v.dimensions[i] - 1, Math.round(x))))
    if (!dentro.every(Number.isFinite)) return null
    return { coluna: dentro[0], linha: dentro[1], corte: this.cortesParaCima() ? dentro[2] : v.dimensions[2] - 1 - dentro[2] }
  }

  /** o contrario: os 3 planos passam pelo ponto */
  irParaPosicao(c: Cursor3d) {
    const v = this.volumeAberto()
    if (!v?.imageData) return
    this.irPara(Array.from(v.imageData.indexToWorld([c.coluna, c.linha, this.cortesParaCima() ? c.corte : v.dimensions[2] - 1 - c.corte])))
  }

  /** SEMENTE EM 3D (RDX-042): o tamanho do exame e o espacamento em mm, na contagem do servidor */
  tamanhoDoExame(): { exame: Tamanho3d; espacamento: [number, number, number] } | null {
    const v = this.volumeAberto()
    if (!v || !this.estadoVolume.carregado) return null
    const [colunas, linhas, cortes] = v.dimensions
    return { exame: { colunas, linhas, cortes }, espacamento: [v.spacing[0], v.spacing[1], v.spacing[2]] }
  }

  /** a densidade de cada voxel de um pedaco do exame, com os cortes de baixo para cima */
  lerCaixa(c: Caixa3d): Float32Array | null {
    const v = this.volumeAberto()
    if (!v?.voxelManager) return null
    const [colunas, linhas, cortes] = v.dimensions
    const sobe = this.cortesParaCima()
    const valores = new Float32Array(c.colunas * c.linhas * c.cortes)
    let i = 0
    for (let k = c.corte; k < c.corte + c.cortes; k++) {
      for (let j = c.linha; j < c.linha + c.linhas; j++) {
        const inicio = colunas * (j + linhas * (sobe ? k : cortes - 1 - k)) + c.coluna
        for (let x = 0; x < c.colunas; x++) valores[i++] = v.voxelManager.getAtIndex(inicio + x)
      }
    }
    return valores
  }

  /** o ultimo corte guardado no volume e o mais alto do paciente? */
  private cortesParaCima() {
    const dados = this.volumeAberto()?.imageData
    if (!dados) return true
    const o = dados.indexToWorld([0, 0, 0])
    const [linha, coluna, passo] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((i) => dados.indexToWorld(i).map((x, e) => x - o[e]))
    return contaParaFrente(linha, coluna, passo)
  }

  /**
   * O corte ORIGINAL que esta no quadro, na contagem do servidor (RDX-075). null se o
   * quadro mostra um plano calculado: linhas giradas, ou exame inclinado ou adquirido em
   * outra direcao. Ai o numero mostrado nao e o de nenhum arquivo do exame.
   */
  corteGravado(plano: Plano): number | null {
    const v = this.volumeAberto()
    const cam = this.vp(plano)?.getCamera()
    if (!v?.imageData || !v.direction || !cam?.viewPlaneNormal || !cam.focalPoint) return null
    if (Math.abs(produtoEscalar(cam.viewPlaneNormal, Array.from(v.direction).slice(6, 9))) < 0.9999) return null
    const n = v.dimensions[2]
    const k = Math.round(v.imageData.worldToIndex([...cam.focalPoint])[2])
    if (!Number.isFinite(k) || k < 0 || k >= n) return null
    return this.cortesParaCima() ? k + 1 : n - k
  }

  /**
   * PINTAR NO QUADRO (RDX-040): onde a imagem inteira do corte cai no quadro, com
   * o zoom, a posicao e o tamanho deste momento. E a imagem que o servidor monta
   * para a pintura: axial = colunas x linhas; sagital = linhas x cortes; coronal =
   * colunas x cortes, com o alto do paciente em cima. A borda fica meio ponto
   * antes do centro do primeiro voxel. null = o quadro nao mostra os cortes do
   * exame como foram gravados (linhas giradas, serie inclinada): pintar ali
   * poria a marca no lugar errado.
   */
  encaixeDoCorte(plano: Plano2d): Encaixe | null {
    const v = this.volumeAberto()
    const normal = this.vp(plano)?.getCamera()?.viewPlaneNormal
    if (!v?.imageData || !normal) return null
    const mundo = (i: number[]) => Array.from(v.imageData!.indexToWorld(i))
    const zero = mundo([0, 0, 0])
    const eixo = (i: number[]) => normalizar(subtrair(mundo(i), zero))
    // a ordem dos cortes do servidor e de baixo para cima: a pilha tem de subir
    if (Math.abs(eixo([0, 0, 1])[2]) < 0.7) return null
    const atravessa = eixo(plano === 'axial' ? [0, 0, 1] : plano === 'sagital' ? [1, 0, 0] : [0, 1, 0])
    if (Math.abs(produtoEscalar(normal, atravessa)) < 0.9999) return null
    const [colunas, linhas, cortes] = v.dimensions
    const sobe = this.cortesParaCima()
    const canto = (x: number, y: number) => {
      const altura = sobe ? (1 - y) * cortes - 0.5 : y * cortes - 0.5
      if (plano === 'axial') return this.naTela(plano, mundo([x * colunas - 0.5, y * linhas - 0.5, 0]))
      if (plano === 'sagital') return this.naTela(plano, mundo([0, x * linhas - 0.5, altura]))
      return this.naTela(plano, mundo([x * colunas - 0.5, 0, altura]))
    }
    const [origem, direita, baixo] = [canto(0, 0), canto(1, 0), canto(0, 1)]
    if (!origem || !direita || !baixo) return null
    return { origem, x: [direita[0] - origem[0], direita[1] - origem[1]], y: [baixo[0] - origem[0], baixo[1] - origem[1]] }
  }

  /** um clique num quadro de plano vira um ponto em mm (para responder a
   *  pergunta da aula); null para de ouvir */
  capturarClique(aoPonto: ((mundo: number[], plano: Plano2d) => void) | null) {
    this.pararClique?.()
    this.pararClique = null
    if (!aoPonto) return
    const desligar: (() => void)[] = []
    PLANOS_2D.forEach((p) => {
      const el = this.elementos[p]
      if (!el) return
      const aoClicar = (ev: MouseEvent) => {
        if (ev.button !== 0) return
        ev.stopImmediatePropagation()
        ev.preventDefault()
        const v = this.vp(p)
        if (!v) return
        const r = el.getBoundingClientRect()
        try {
          aoPonto([...v.canvasToWorld([ev.clientX - r.left, ev.clientY - r.top])], p)
        } catch { /* fora do volume */ }
      }
      const parar = (ev: PointerEvent) => { if (ev.button === 0) ev.stopImmediatePropagation() }
      el.addEventListener('mousedown', aoClicar, true)
      el.addEventListener('pointerdown', parar, true)
      desligar.push(() => {
        el.removeEventListener('mousedown', aoClicar, true)
        el.removeEventListener('pointerdown', parar, true)
      })
    })
    this.pararClique = () => desligar.forEach((f) => f())
  }

  planoAtual(plano: Plano): { normal: number[]; cima: number[]; centro: number[] } | null {
    if (plano === 'tresD') return null
    const cam = this.vp(plano)?.getCamera()
    if (!cam?.viewPlaneNormal || !cam.viewUp || !cam.focalPoint) return null
    const r = (v: number[]) => v.map((x) => Math.round(x * 1e6) / 1e6)
    return { normal: r(cam.viewPlaneNormal), cima: r(cam.viewUp), centro: r(cam.focalPoint) }
  }

  /** foto do quadro (PNG) - so o que esta na tela */
  /** foto PNG do quadro, com a marca "uso educacional" no canto (P2 do relatorio de 06/12/2026) */
  foto(plano: Plano): string | null {
    try {
      const origem = this.vp(plano)?.canvas
      if (!origem) return null
      const tela = document.createElement('canvas')
      tela.width = origem.width
      tela.height = origem.height
      const ctx = tela.getContext('2d')
      if (!ctx) return origem.toDataURL('image/png')
      ctx.drawImage(origem, 0, 0)
      // marca d'agua + escala do exame no rodape (metrologia M2): a imagem
      // exportada leva a escala; sem Pixel Spacing diz "escala desconhecida".
      const escala = this.escalaNoRodape()
      desenharCarimbos(ctx, tela.width, tela.height, escala, MARCA_DO_VIDEO)
      return tela.toDataURL('image/png')
    } catch {
      return null
    }
  }

  // ---------------------------------------------------------------- avisos
  private ouvirVolume() {
    const E = core.Enums.Events as unknown as Record<string, string>
    const aoProgresso = (ev: Event) => {
      // a cada corte que chega o motor avisa IMAGE_VOLUME_MODIFIED (cortes prontos / total)
      const d = (ev as CustomEvent).detail as { volumeId?: string; framesProcessed?: number; numberOfFrames?: number }
      if (d?.volumeId !== this.volumeId || !d.numberOfFrames || this.estadoVolume.carregado) return
      const progresso = Math.min(99, Math.round(((d.framesProcessed ?? 0) / d.numberOfFrames) * 100))
      if (progresso === this.estadoVolume.progresso) return
      this.estadoVolume = { ...this.estadoVolume, progresso }
      this.ouvintes.aoVolume?.(this.estadoVolume)
    }
    const aoCompleto = (ev: Event) => {
      const d = (ev as CustomEvent).detail as { volumeId?: string }
      if (d?.volumeId !== this.volumeId) return
      void this.volumePronto()
    }
    core.eventTarget.addEventListener(E.IMAGE_VOLUME_MODIFIED, aoProgresso)
    core.eventTarget.addEventListener(E.IMAGE_VOLUME_LOADING_COMPLETED, aoCompleto)
    this.desligar.push(() => {
      core.eventTarget.removeEventListener(E.IMAGE_VOLUME_MODIFIED, aoProgresso)
      core.eventTarget.removeEventListener(E.IMAGE_VOLUME_LOADING_COMPLETED, aoCompleto)
    })
  }

  /** a placa de video parou (acabou a memoria, o computador hibernou, muitas
   *  abas): o navegador nao devolve a imagem sozinho, e o quadro ficaria preto */
  private ouvirPlacaDeVideo() {
    const nome = core.Enums.Events.WEBGL_CONTEXT_LOST as unknown as string
    const aoPerder = (ev: Event) => {
      if ((ev as CustomEvent<{ renderingEngineId?: string }>).detail?.renderingEngineId === this.motorId && !this.fechada) { this.placaParou = true; this.esconderMarcas(false); this.ouvintes.aoPerderImagem?.('parou') }
    }
    core.eventTarget.addEventListener(nome, aoPerder)
    this.desligar.push(() => core.eventTarget.removeEventListener(nome, aoPerder))
  }

  /** RDX-103: o navegador nao esta deixando desenhar, e ninguem avisa: os quadros ficariam pretos */
  private conferirArea() {
    // a placa parou durante a carga: ja foi avisado, e nao e o caso de reabrir sozinha
    if (!this.motor || this.fechada || this.placaParou) return
    if (semAreaDeDesenho(this.motor)) { anotarPasso('o navegador recusou a area de desenho'); this.ouvintes.aoPerderImagem?.('recusou') }
    else conhecerPlaca(this.motor)
  }

  private async volumePronto() {
    if (this.estadoVolume.carregado || this.fechada) return
    const volume = core.cache.getVolume(this.volumeId) as unknown as {
      dimensions: [number, number, number]
      spacing: [number, number, number]
      voxelManager: { getAtIndex: (i: number) => number }
    }
    if (!volume) return
    const total = volume.dimensions[0] * volume.dimensions[1] * volume.dimensions[2]
    const passo = Math.max(1, Math.floor(total / 200000))
    const valores: number[] = []
    for (let i = 0; i < total; i += passo) valores.push(volume.voxelManager.getAtIndex(i))
    const ordenada = amostrar(valores, valores.length)
    this.escala = escalaDoExame(ordenada)
    if (this.escala) {
      this.limiarAuto = limiarOsso(ordenada, this.escala)
      this.limiarDentes = limiarAcima(ordenada, this.limiarAuto)
    }
    this.faixa = ordenada.length ? [ordenada[0], ordenada[ordenada.length - 1]] : null
    // o motor avisa quando teve de reduzir o volume (nao deveria: desligado no motor)
    const reduzido = Boolean((volume as unknown as { isReduced?: () => boolean }).isReduced?.())
    this.estadoVolume = {
      ...this.estadoVolume,
      carregado: true,
      progresso: 100,
      dimensoes: volume.dimensions,
      espacamento: volume.spacing,
      reduzido,
      escala: this.escala,
      limiarAuto: this.limiarAuto,
      faixa: this.faixa,
    }
    await this.ligar3d()
    if (this.fechada) return
    this.conferirArea() // o bloqueio pode ter comecado durante a carga, ate por outra aba
    this.ouvintes.aoVolume?.(this.estadoVolume)
    if (!this.trocarMedidas()) this.avisarMedidas()
  }

  /** entrega o volume (ja completo) ao quadro 3D e aplica o que a pessoa ja escolheu */
  private async ligar3d() {
    if (!this.motor || this.tresDPronto) return
    try {
      await this.porVolume(['tresD'])
    } catch {
      return
    }
    if (this.fechada) return
    this.tresDPronto = true
    anotarPasso('volume completo, 3D montado')
    this.vp('tresD')?.setProperties({ preset: 'CT-Bone' })
    this.aplicar3d()
    this.refinar3d()
    this.vp('tresD')?.render()
  }

  private infoDo(plano: Plano): InfoQuadro | null {
    const v = this.vp(plano)
    if (!v) return null
    let corte = 0
    let total = 0
    try {
      const q = this.quadroDosCortes(plano)
      corte = q?.numero ?? 0
      total = q?.total ?? 0
    } catch { /* 3D */ }
    const voi = v.getProperties?.()?.voiRange
    let largura: number | null = null
    let nivel: number | null = null
    if (voi && this.escala) {
      largura = Math.round((voi.upper - voi.lower) / (this.escala.a || 1))
      nivel = Math.round(paraHu(this.escala, (voi.upper + voi.lower) / 2))
    }
    let zoom = 1
    try { zoom = v.getZoom() } catch { /* sem zoom */ }
    return { corte, total, largura, nivel, zoom, inclinacao: plano === 'tresD' ? null : this.inclinacao(plano) }
  }

  private ouvirQuadros() {
    const E = core.Enums.Events as unknown as Record<string, string>
    PLANOS.forEach((p) => {
      const el = this.elementos[p]
      if (!el) return
      const avisar = () => {
        // o motor mexe nos planos de corte do 3D quando a camera gira: o
        // recorte da caixa (1c) e posto de novo
        if (p === 'tresD' && !semRecorte(this.recorte)) this.aplicarRecorte()
        const info = this.infoDo(p)
        if (info) this.ouvintes.aoQuadro?.(p, info)
      }
      // girar um plano muda a INCLINACAO lida nos outros: avisa os tres
      const aoMudarCamera = () => {
        avisar()
        if (p === 'tresD') return
        PLANOS_2D.filter((q) => q !== p).forEach((q) => {
          const info = this.infoDo(q)
          if (info) this.ouvintes.aoQuadro?.(q, info)
        })
      }
      el.addEventListener(E.CAMERA_MODIFIED, aoMudarCamera)
      el.addEventListener(E.VOI_MODIFIED, avisar)
      el.addEventListener(E.VOLUME_NEW_IMAGE, avisar)
      // valor (densidade) sob o cursor - barra de status
      const aoMover = (ev: MouseEvent) => {
        if (p === 'tresD') return
        const v = this.vp(p)
        if (!v || !this.estadoVolume.carregado) return
        const r = el.getBoundingClientRect()
        try {
          const mundo = v.canvasToWorld([ev.clientX - r.left, ev.clientY - r.top])
          const valor = v.getIntensityFromWorld(mundo)
          if (typeof valor !== 'number' || Number.isNaN(valor)) return
          const hu = this.escala ? Math.round(paraHu(this.escala, valor)) : null
          // sem o tamanho do pixel nao ha posicao em mm (RDX-148)
          const onde = this.estadoVolume.semEscalaFisica
            ? this.posicaoEmCortes([...mundo])
            : comMarca(`${mundo.map((c) => c.toFixed(1)).join(' · ')} mm`, this.marca())
          this.ouvintes.aoCursor?.(
            `${onde}  |  ${Math.round(valor)}${hu !== null ? (this.escala?.emHu ? ' HU' : ` (≈ ${hu} HU)`) : ''}`,
          )
        } catch { /* fora do volume */ }
      }
      el.addEventListener('mousemove', aoMover)
      this.desligar.push(() => {
        el.removeEventListener(E.CAMERA_MODIFIED, aoMudarCamera)
        el.removeEventListener(E.VOI_MODIFIED, avisar)
        el.removeEventListener(E.VOLUME_NEW_IMAGE, avisar)
        el.removeEventListener('mousemove', aoMover)
      })
      setTimeout(avisar, 0)
    })
  }

  // ---------------------------------------------------------------- medidas guardadas (RDX-036)
  /** lista que chegou do servidor e ainda nao pode ir para a tela (volume chegando,
   *  ou um desenho no meio), com o que estava na tela naquela hora */
  private medidasEmEspera: { itens: MedidaGuardada[]; antes: MedidaGuardada[] } | null = null
  private trocandoMedidas = false
  private novaTentativa: ReturnType<typeof setTimeout> | null = null

  /** ao abrir: o motor ainda lembra as medidas da ultima vez, na escala de entao.
   *  Quem manda agora e o caderno da serie, e o desfazer comeca do zero. */
  private esquecerMedidas() {
    this.medidasDoExame().forEach((a) => tools.annotation.state.removeAnnotation(a.annotationUID))
    this.esvaziarHistorico()
  }

  /** o historico lembra medidas que nao estao mais na tela: desfazer as traria em dobro */
  private esvaziarHistorico() {
    const h = this.historico() as { size?: number } | null
    const tamanho = h?.size
    if (h && tamanho) h.size = tamanho // gravar o tamanho, mesmo igual, esvazia
  }

  /** a medida que esta sendo desenhada agora (ainda nao vale) */
  private uidEmDesenho(): string | undefined {
    if (this.textoAberto?.seta) return this.textoAberto.seta
    return this.emUso(true)
  }

  /** a medida que o mouse esta desenhando ou, sem `soNova`, tambem a que esta arrastando */
  private emUso(soNova: boolean): string | undefined {
    const grupo = tools.ToolGroupManager.getToolGroup(this.grupoPlanos) as unknown as {
      getToolInstance?: (nome: string) => { editData?: { annotation?: { annotationUID: string }; newAnnotation?: boolean } | null } | undefined
    } | undefined
    for (const nome of MEDIDAS) {
      const e = grupo?.getToolInstance?.(FERRAMENTAS[nome])?.editData
      if (e?.annotation && (e.newAnnotation || !soNova)) return e.annotation.annotationUID
    }
    return undefined
  }

  /** o motor nem sempre diz em que quadro a medida foi feita: vale o plano mais proximo da direcao do corte */
  private planoDaMedida(m: { viewportId?: string; viewPlaneNormal?: ArrayLike<number> }): Plano2d | null {
    const dito = PLANOS_2D.find((p) => p === m.viewportId)
    const normal = m.viewPlaneNormal && Array.from(m.viewPlaneNormal)
    if (dito || !normal) return dito ?? null
    return this.quadroDaDirecao(normal)
  }
  private quadroDaDirecao(normal: number[]): Plano2d {
    const alinhado = (p: Plano2d) => Math.abs(produtoEscalar(normal, this.direcaoDoQuadro(p)))
    return PLANOS_2D.reduce((melhor, p) => (alinhado(p) > alinhado(melhor) ? p : melhor), PLANOS_2D[0])
  }
  /**
   * RDX-200: o quadro que mostra hoje uma marca ou medida guardada. Antes, em serie gravada em
   * coronal ou sagital, o mesmo quadro mostrava outro plano; vale a direcao em que ela foi feita.
   */
  quadroDoGuardado(dito: Plano2d, normal: number[] | null | undefined): Plano2d {
    const trocou = this.estadoVolume.mostra && this.estadoVolume.mostra.axial !== 'axial'
    return !trocou || !normal || Math.abs(produtoEscalar(normal, this.direcaoDoQuadro(dito))) > 0.7 ? dito : this.quadroDaDirecao(normal)
  }

  /** o numero do corte (o mostrado no quadro) de um ponto; null se a medida foi feita com as linhas giradas */
  /** "60 · 59 px · 5/80": o ponto nos mesmos numeros que o sagital, o coronal e o axial mostram */
  private posicaoEmCortes(mundo: number[]): string {
    const v = this.volumeAberto()
    const indice = v?.imageData?.worldToIndex(mundo)
    const n = (p: Plano2d) => (indice && this.corteDoPonto(p, indice, mundo, this.direcaoDoQuadro(p))) || '—'
    const total = this.estadoVolume.nativo ? this.faixasAoAbrir.axial?.total : v?.dimensions[2] // o do quadro muda com as linhas giradas
    return `${n('sagital')} · ${n('coronal')} px · ${n('axial')}/${total ?? '—'}`
  }
  private corteDoPonto(plano: Plano2d, indice: number[], mundo: number[], normal: number[]): number | null {
    const v = this.volumeAberto()
    const reta = this.direcaoDoQuadro(plano)
    if (!v || Math.abs(produtoEscalar(normal, reta)) < 0.9999) return null
    let n: number
    if (this.estadoVolume.nativo) {
      // serie inclinada: os planos nao seguem as linhas e colunas da imagem. A
      // mesma conta do motor (getImageSliceDataForVolumeViewport), para dar o
      // numero que o quadro mostra
      const f = this.faixasAoAbrir[plano]
      if (!f) return null
      const i = Math.max(0, Math.min(f.total - 1, Math.floor(((produtoEscalar(mundo, reta) - f.min) / (f.max - f.min)) * f.total)))
      n = produtoEscalar(reta, this.eixos[plano]) < 0 ? f.total - i : i + 1
    } else {
      const [i, j, k] = indice.map(Math.round)
      n = plano === 'sagital' ? i + 1 : plano === 'coronal' ? j + 1 : this.cortesParaCima() ? k + 1 : v.dimensions[2] - k
    }
    return Number.isFinite(n) && n >= 1 ? n : null
  }
  /** a direcao dos cortes de um quadro com as linhas retas; na serie inclinada, a de quando ele abriu */
  private direcaoDoQuadro(p: Plano2d): number[] {
    return (this.estadoVolume.nativo && this.normaisIniciais[p]) || this.eixos[p]
  }
  private faixasAoAbrir: Partial<Record<Plano2d, { min: number; max: number; total: number }>> = {}
  private anotarFaixasAoAbrir() {
    PLANOS_2D.forEach((p) => {
      const total = this.quadroDosCortes(p)?.total
      const faixa = core.utilities.getVolumeSliceRangeInfo?.(this.vp(p) as never, this.volumeId)?.sliceRange
      if (total && faixa && faixa.max > faixa.min) this.faixasAoAbrir[p] = { min: faixa.min, max: faixa.max, total }
    })
  }

  /** as medidas prontas deste exame, em posicao da imagem; null = ainda nao se sabe.
   *  Conta tambem as que chegaram do servidor e esperam para ir a tela. */
  medidasParaGuardar(): MedidaGuardada[] | null {
    const naTela = this.trocandoMedidas ? null : this.medidasNaTela()
    const espera = this.medidasEmEspera
    return naTela && espera ? juntar(espera.antes, naTela, espera.itens) : naTela
  }

  private medidasNaTela(): MedidaGuardada[] | null {
    const dados = this.volumeAberto()?.imageData
    if (this.fechada || !dados) return null
    const vistas = new Set<string>()
    const nomes = Object.fromEntries(MEDIDAS.map((m) => [FERRAMENTAS[m], m])) as Record<string, TipoMedida>
    const emDesenho = this.uidEmDesenho()
    const arredondar = (v: ArrayLike<number>, casas: number) => Array.from(v, (x) => Math.round(x * 10 ** casas) / 10 ** casas + 0)
    const naImagem = (p: number[]) => arredondar(dados.worldToIndex(p), 4)
    return this.medidasDoExame().flatMap((a) => {
      const tipo = nomes[a.metadata.toolName]
      const plano = this.planoDaMedida(a.metadata)
      const { points, textBox } = a.data.handles ?? {}
      const { viewPlaneNormal: normal, viewUp: cima } = a.metadata
      if (vistas.has(a.annotationUID) || a.annotationUID === emDesenho || !plano || !normal || !cima || !points || points.length !== PONTOS_POR_TIPO[tipo]) return []
      const pontos = points.map(naImagem)
      if (!pontos.flat().every(Number.isFinite)) return []
      vistas.add(a.annotationUID)
      const media = Object.values(a.data.cachedStats ?? {})[0]?.mean
      return [{
        uid: a.annotationUID, tipo, nome: '', plano, corte: this.corteDoPonto(plano, pontos[0], points[0], Array.from(normal)), pontos,
        normal: arredondar(normal, 6), cima: arredondar(cima, 6), texto: tipo === 'seta' ? textoDaSeta(a.data).slice(0, 80) : '',
        rotulo: textBox?.hasMoved && textBox.worldPosition ? naImagem(textBox.worldPosition) : null,
        media: (tipo === 'area' || tipo === 'retangulo') && typeof media === 'number' && Number.isFinite(media) ? Math.round(media * 100) / 100 : null,
      }]
    })
  }

  /**
   * Poe na tela as medidas guardadas. O valor de cada uma e calculado aqui, da
   * posicao e da escala em uso; o motor confere de novo quando o corte aparece.
   * Com o volume chegando, ou um desenho no meio, espera; o que a pessoa fizer
   * nesse intervalo e somado.
   */
  porMedidas(itens: MedidaGuardada[]) {
    this.medidasEmEspera = { itens, antes: this.medidasNaTela() ?? [] }
    this.trocarMedidas()
  }

  private trocarMedidas(): boolean {
    const dados = this.volumeAberto()?.imageData
    const el = this.elementos.axial
    if (this.fechada || !this.medidasEmEspera || !this.estadoVolume.carregado || !dados || !el) return false
    if (this.textoAberto || this.emUso(false)) {
      // trocar agora apagaria o que esta na mao da pessoa: tenta de novo logo
      this.novaTentativa ??= setTimeout(() => { this.novaTentativa = null; this.trocarMedidas() }, 300)
      return false
    }
    const itens = this.medidasParaGuardar() ?? this.medidasEmEspera.itens
    this.medidasEmEspera = null
    const FrameOfReferenceUID = (this.vp('axial') as unknown as { getFrameOfReferenceUID?: () => string } | null)?.getFrameOfReferenceUID?.()
    this.trocandoMedidas = true
    try {
      this.medidasDoExame().forEach((a) => tools.annotation.state.removeAnnotation(a.annotationUID))
      this.esvaziarHistorico()
      const zero = () => [0, 0, 0]
      itens.forEach((m) => {
        const pontos = m.pontos.map((p) => Array.from(dados.indexToWorld(p)))
        tools.annotation.state.addAnnotation({
          annotationUID: m.uid, highlighted: false, isLocked: false, isVisible: true,
          invalidated: true, // o motor recalcula ao desenhar
          metadata: {
            toolName: FERRAMENTAS[m.tipo], viewportId: this.quadroDoGuardado(m.plano, m.normal), FrameOfReferenceUID,
            viewPlaneNormal: m.normal, viewUp: m.cima, cameraFocalPoint: pontos[0],
          },
          data: {
            text: '', label: m.texto,
            handles: {
              points: pontos, activeHandleIndex: null, arrowFirst: true,
              textBox: {
                hasMoved: m.rotulo !== null, worldPosition: m.rotulo ? Array.from(dados.indexToWorld(m.rotulo)) : zero(),
                worldBoundingBox: { topLeft: zero(), topRight: zero(), bottomLeft: zero(), bottomRight: zero() },
              },
            },
            cachedStats: { [`volumeId:${this.volumeId}`]: this.valoresDaMedida(m, pontos) },
          },
        } as never, el)
      })
    } finally {
      this.trocandoMedidas = false
    }
    this.motor?.render()
    this.redesenharMedidas()
    this.avisarMedidas()
    return true
  }

  private valoresDaMedida(m: MedidaGuardada, p: number[][]): Record<string, number | null> {
    const d = (a: number, b: number) => Math.hypot(...subtrair(p[a], p[b]))
    if (m.tipo === 'distancia') return { length: d(0, 1) }
    if (m.tipo === 'angulo') {
      const cos = produtoEscalar(normalizar(subtrair(p[0], p[1])), normalizar(subtrair(p[2], p[1])))
      return { angle: (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI }
    }
    if (m.tipo === 'area') return { area: (Math.PI / 4) * d(0, 1) * d(2, 3), mean: m.media }
    if (m.tipo === 'retangulo') return { area: d(0, 1) * d(0, 2), mean: m.media }
    if (m.tipo === 'densidade') {
      try { return { value: this.vp(m.plano)?.getIntensityFromWorld(p[0] as [number, number, number]) ?? null } } catch { return { value: null } }
    }
    return {}
  }

  /** leva os 3 planos ao corte da medida */
  irParaMedida(uid: string) {
    const p = this.medidasDoExame().find((a) => a.annotationUID === uid)?.data.handles?.points
    if (p?.length) this.irPara([0, 1, 2].map((i) => p.reduce((s, x) => s + x[i], 0) / p.length))
  }

  private medidasDoExame() {
    const todas = tools.annotation.state.getAllAnnotations() as unknown as {
      annotationUID: string
      metadata: { toolName: string; viewportId?: string; FrameOfReferenceUID?: string; viewPlaneNormal?: ArrayLike<number>; viewUp?: ArrayLike<number> }
      data: {
        cachedStats?: Record<string, Record<string, number | string | undefined>>; text?: string; label?: string
        handles?: { points?: number[][]; textBox?: { hasMoved?: boolean; worldPosition?: number[] } }
      }
    }[]
    const nomes = MEDIDAS.map((m) => FERRAMENTAS[m] as string)
    // a memoria do motor guarda as medidas de todo exame aberto nesta pagina
    const esteExame = (this.vp('axial') as unknown as { getFrameOfReferenceUID?: () => string } | null)?.getFrameOfReferenceUID?.()
    return todas
      .filter((a) => !esteExame || !a.metadata.FrameOfReferenceUID || a.metadata.FrameOfReferenceUID === esteExame)
      .filter((a) => nomes.includes(a.metadata.toolName))
  }

  private avisarMedidas() {
    if (this.trocandoMedidas) return
    const cortes = new Map(this.medidasParaGuardar()?.map((m) => [m.uid, m.corte]))
    const nomes = Object.fromEntries(Object.entries(FERRAMENTAS).map(([k, v]) => [v, k]))
    const medidas: Medida[] = this.medidasDoExame()
      .map((a) => {
        const stats = Object.values(a.data.cachedStats ?? {})[0] ?? {}
        const tipo = nomes[a.metadata.toolName] as string
        let texto = ''
        // sem Pixel Spacing, o motor usa 1 mm/pixel: a medida NAO esta em mm de
        // verdade (metrologia M2) - mostramos "px", nunca "mm" inventado.
        const sem = this.estadoVolume.semEscalaFisica
        const torta = this.semComoMedir(a.data)
        const num = (v: unknown, casas = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(casas).replace('.', ',') : '—')
        if (torta && (tipo === 'distancia' || tipo === 'angulo')) texto = this.textoSemComoMedir
        else if (tipo === 'distancia') texto = textoDistancia(stats.length as number | undefined, sem, this.marca())
        else if (tipo === 'angulo') texto = `${num(stats.angle, 1)}°`
        else if (tipo === 'densidade') {
          const v = stats.value as number
          texto = this.escala && typeof v === 'number' ? (this.escala.emHu ? `${Math.round(v)} HU` : `${Math.round(v)} (≈ ${Math.round(paraHu(this.escala, v))} HU)`) : num(v, 0)
        } else if (tipo === 'area' || tipo === 'retangulo') {
          const media = stats.mean as number
          const mediaTexto = this.escala && typeof media === 'number'
            ? (this.escala.emHu ? `${Math.round(media)} HU` : `≈ ${Math.round(paraHu(this.escala, media))} HU`)
            : '—'
          texto = torta ? `${this.textoSemComoMedir} · média ${mediaTexto}` : textoArea(stats.area as number | undefined, mediaTexto, sem, this.marca())
        } else if (tipo === 'seta') texto = textoDaSeta(a.data)
        const valorMm = !torta && tipo === 'distancia' && typeof stats.length === 'number' && Number.isFinite(stats.length) ? stats.length : undefined
        return { uid: a.annotationUID, tipo, plano: this.planoDaMedida(a.metadata), texto, valorMm, ...(cortes.has(a.annotationUID) && { corte: cortes.get(a.annotationUID) }) }
      })
    this.ouvintes.aoMedidas?.(medidas)
  }

  private ouvirMedidas() {
    const E = tools.Enums.Events as unknown as Record<string, string>
    // o motor avisa "pronta" ANTES de encerrar o desenho: a medida so conta como
    // pronta (e so vai para o caderno) depois que ele termina
    const avisar = (ev: Event) => {
      if (this.trocandoMedidas) return
      this.avisarMedidas()
      if (ev.type !== E.ANNOTATION_COMPLETED && !this.medidasEmEspera) return
      queueMicrotask(() => { if (!this.fechada && !this.trocarMedidas()) this.avisarMedidas() })
    }
    // ADDED: o "desfazer" de um apagar devolve a medida sem COMPLETED
    // Ele tambem avisa ANTES de anotar que a medida nova esta sendo desenhada: na hora, ela
    // parecia pronta, com os dois pontos no mesmo lugar, e ia assim para o caderno (RDX-145)
    const depois = (ev: Event) => queueMicrotask(() => { if (!this.fechada) avisar(ev) })
    const nomes = [E.ANNOTATION_COMPLETED, E.ANNOTATION_MODIFIED, E.ANNOTATION_REMOVED]
    nomes.forEach((nome) => core.eventTarget.addEventListener(nome, avisar))
    core.eventTarget.addEventListener(E.ANNOTATION_ADDED, depois)
    this.desligar.push(() => {
      nomes.forEach((nome) => core.eventTarget.removeEventListener(nome, avisar))
      core.eventTarget.removeEventListener(E.ANNOTATION_ADDED, depois)
    })
  }
}
