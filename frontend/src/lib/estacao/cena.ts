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
import { core, tools, iniciarMotor, FERRAMENTAS, type NomeFerramenta } from './motor'
import { carregarSerie } from './dados'
import { amostrar, escalaDoExame, faixaDaJanela, limiarOsso, paraExame, paraHu, type Escala } from './escala'

export type Plano = 'axial' | 'sagital' | 'coronal' | 'tresD'
export const PLANOS: Plano[] = ['axial', 'sagital', 'coronal', 'tresD']
export const COR_DO_PLANO: Record<Plano, string> = {
  axial: '#f87171',
  sagital: '#facc15',
  coronal: '#4ade80',
  tresD: '#38bdf8',
}
export type ModoEspessura = 'mip' | 'media' | 'minip'

export interface InfoQuadro {
  corte: number
  total: number
  largura: number | null
  nivel: number | null
  zoom: number
}

export interface Medida {
  uid: string
  tipo: string
  plano: Plano | null
  texto: string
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
}

interface Ouvintes {
  aoQuadro?: (plano: Plano, info: InfoQuadro) => void
  aoVolume?: (estado: EstadoVolume) => void
  aoMedidas?: (medidas: Medida[]) => void
  aoCursor?: (texto: string) => void
}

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
  resetCamera: (o?: Record<string, boolean>) => void
  getActors: () => { actor: { getProperty: () => unknown } }[]
  canvasToWorld: (p: [number, number]) => [number, number, number]
  getIntensityFromWorld: (p: [number, number, number]) => number
  getCamera: () => { viewPlaneNormal: number[]; viewUp: number[]; focalPoint: number[] }
  canvas: HTMLCanvasElement
}

// cada Cena tem os SEUS nomes de motor e de grupos de ferramentas: trocar de
// serie (ou o React montar a tela duas vezes em desenvolvimento) nao deixa uma
// cena fechada apagar o motor ou as ferramentas da cena nova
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

export class Cena {
  private motor: InstanceType<typeof core.RenderingEngine> | null = null
  private volumeId = ''
  private escala: Escala | null = null
  private limiarAuto: number | null = null
  private faixa: [number, number] | null = null
  private limiarHu: number | null = null
  private ferramenta: NomeFerramenta = 'linhas'
  private ouvintes: Ouvintes = {}
  private desligar: (() => void)[] = []
  private elementos: Partial<Record<Plano, HTMLDivElement>> = {}
  private estadoVolume: EstadoVolume = {
    carregado: false, progresso: 0, dimensoes: null, espacamento: null, reduzido: false, escala: null, limiarAuto: null, faixa: null, nativo: false,
  }

  private fechada = false
  private readonly motorId: string
  private readonly grupoPlanos: string
  private readonly grupo3d: string

  constructor(ouvintes: Ouvintes = {}) {
    this.ouvintes = ouvintes
    contadorCenas += 1
    this.motorId = `radix-estacao-${contadorCenas}`
    this.grupoPlanos = `${this.motorId}-planos`
    this.grupo3d = `${this.motorId}-3d`
  }

  /** liga o motor, cria os quadros e comeca a carregar o volume da serie */
  async abrir(estudo: string, serie: string, elementos: Record<Plano, HTMLDivElement>) {
    await iniciarMotor()
    if (this.fechada) return
    this.desmontar()
    this.elementos = elementos
    const ids = await carregarSerie(estudo, serie)
    if (this.fechada) return
    // serie com cortes inclinados (gerada por angulacao, ou adquirida assim):
    // o 1o quadro mostra os cortes como foram gravados ("plano da serie")
    const nativo = cortesInclinados(ids[0])
    this.estadoVolume = { ...this.estadoVolume, nativo }
    this.volumeId = `cornerstoneStreamingImageVolume:radix-${serie}`
    const volume = await core.volumeLoader.createAndCacheVolume(this.volumeId, { imageIds: ids })
    if (this.fechada) return
    const motor = new core.RenderingEngine(this.motorId)
    this.motor = motor
    const O = core.Enums.OrientationAxis as unknown as Record<string, string>
    const preto: [number, number, number] = [0, 0, 0]
    motor.setViewports([
      ...(['axial', 'sagital', 'coronal'] as const).map((p) => ({
        viewportId: p,
        type: core.Enums.ViewportType.ORTHOGRAPHIC,
        element: elementos[p],
        defaultOptions: { orientation: p === 'axial' && nativo ? O.ACQUISITION : O[ORIENTACAO[p].toUpperCase()], background: preto },
      })),
      {
        viewportId: 'tresD',
        type: core.Enums.ViewportType.VOLUME_3D,
        element: elementos.tresD,
        defaultOptions: { orientation: O.CORONAL, background: [0.01, 0.02, 0.04] as [number, number, number] },
      },
    ] as never)
    this.ouvirVolume()
    ;(volume as unknown as { load: () => void }).load()
    await core.setVolumesForViewports(motor, [{ volumeId: this.volumeId }], ['axial', 'sagital', 'coronal'])
    if (this.fechada) return
    await core.setVolumesForViewports(motor, [{ volumeId: this.volumeId }], ['tresD'])
    if (this.fechada) return
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => {
      // qualidade: interpolacao linear entre os voxels (sem "escadinha")
      this.vp(p)?.setProperties({ interpolationType: 1 })
    })
    this.vp('tresD')?.setProperties({ preset: 'CT-Bone' })
    this.montarFerramentas()
    this.ouvirQuadros()
    this.ouvirMedidas()
    motor.render()
  }

  /** fecha de vez: o que ainda estiver carregando para no meio */
  fechar() {
    this.fechada = true
    this.desmontar()
  }

  private desmontar() {
    this.desligar.forEach((f) => f())
    this.desligar = []
    try { tools.ToolGroupManager.destroyToolGroup(this.grupoPlanos) } catch { /* nao havia */ }
    try { tools.ToolGroupManager.destroyToolGroup(this.grupo3d) } catch { /* nao havia */ }
    if (this.motor) {
      try { this.motor.destroy() } catch { /* ja destruido */ }
      this.motor = null
    }
  }

  vp(plano: Plano): VolumeVp | null {
    try {
      return (this.motor?.getViewport(plano) as unknown as VolumeVp) ?? null
    } catch {
      return null
    }
  }

  /** depois de mudar o layout (tamanho dos quadros) */
  redimensionar() {
    try { this.motor?.resize(true, true) } catch { /* quadro escondido */ }
  }

  // ---------------------------------------------------------------- ferramentas
  private montarFerramentas() {
    const T = tools
    const B = T.Enums.MouseBindings
    const planos = T.ToolGroupManager.createToolGroup(this.grupoPlanos)!
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => planos.addViewport(p, this.motorId))
    planos.addTool(FERRAMENTAS.linhas, {
      getReferenceLineColor: (id: string) => COR_DO_PLANO[id as Plano] ?? '#94a3b8',
      getReferenceLineControllable: () => true,
      getReferenceLineDraggableRotatable: () => true,
      // a espessura e a do painel (os quadradinhos da ferramenta ficam desligados)
      getReferenceLineSlabThicknessControlsOn: () => false,
    })
    ;(['janela', 'mover', 'zoom', 'cortes', 'escala', ...MEDIDAS] as NomeFerramenta[]).forEach((n) => planos.addTool(FERRAMENTAS[n]))
    planos.setToolActive(FERRAMENTAS.janela, { bindings: [{ mouseButton: B.Secondary }] })
    planos.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Auxiliary }] })
    planos.setToolActive(FERRAMENTAS.cortes, { bindings: [{ mouseButton: B.Wheel }] })
    planos.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Wheel, modifierKey: T.Enums.KeyboardBindings.Ctrl }] })
    planos.setToolEnabled(FERRAMENTAS.escala)
    MEDIDAS.forEach((n) => planos.setToolPassive(FERRAMENTAS[n]))
    planos.setToolActive(FERRAMENTAS.linhas, { bindings: [{ mouseButton: B.Primary }] })

    const tres = T.ToolGroupManager.createToolGroup(this.grupo3d)!
    tres.addViewport('tresD', this.motorId)
    ;(['girar3d', 'mover', 'zoom'] as NomeFerramenta[]).forEach((n) => tres.addTool(FERRAMENTAS[n]))
    tres.setToolActive(FERRAMENTAS.girar3d, { bindings: [{ mouseButton: B.Primary }] })
    tres.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Auxiliary }] })
    tres.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Secondary }, { mouseButton: B.Wheel }] })
  }

  /** ferramenta do botao esquerdo nos planos */
  escolherFerramenta(nome: NomeFerramenta) {
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos)
    if (!g) return
    const B = tools.Enums.MouseBindings
    const atual = this.ferramenta
    if (atual === nome) return
    // a ferramenta anterior sai do botao esquerdo (as linhas continuam na tela)
    if (atual === 'janela') g.setToolActive(FERRAMENTAS.janela, { bindings: [{ mouseButton: B.Secondary }] })
    else if (atual === 'mover') g.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Auxiliary }] })
    else if (atual === 'zoom') g.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Wheel, modifierKey: tools.Enums.KeyboardBindings.Ctrl }] })
    else g.setToolPassive(FERRAMENTAS[atual])
    if (nome === 'janela') g.setToolActive(FERRAMENTAS.janela, { bindings: [{ mouseButton: B.Primary }, { mouseButton: B.Secondary }] })
    else if (nome === 'mover') g.setToolActive(FERRAMENTAS.mover, { bindings: [{ mouseButton: B.Primary }, { mouseButton: B.Auxiliary }] })
    else if (nome === 'zoom') g.setToolActive(FERRAMENTAS.zoom, { bindings: [{ mouseButton: B.Primary }, { mouseButton: B.Wheel, modifierKey: tools.Enums.KeyboardBindings.Ctrl }] })
    else g.setToolActive(FERRAMENTAS[nome], { bindings: [{ mouseButton: B.Primary }] })
    this.ferramenta = nome
  }

  ferramentaAtual() {
    return this.ferramenta
  }

  /** "Restaurar ângulos": planos retos de novo, centro no meio do volume */
  restaurarAngulos() {
    const g = tools.ToolGroupManager.getToolGroup(this.grupoPlanos)
    const inst = g?.getToolInstance(FERRAMENTAS.linhas) as { resetCrosshairs?: () => void } | undefined
    try { inst?.resetCrosshairs?.() } catch { /* segue */ }
    ;(['axial', 'sagital', 'coronal'] as const).forEach((p) => this.vp(p)?.resetCamera({ resetPan: true, resetZoom: true, resetToCenter: true, resetRotation: true }))
    this.motor?.render()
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
  /** limiar do osso em HU (null = automatico do exame) */
  limiar3d(hu: number | null) {
    this.limiarHu = hu
    this.aplicarOsso()
  }

  limiarAtualHu(): number | null {
    if (!this.escala) return null
    if (this.limiarHu !== null) return this.limiarHu
    return this.limiarAuto !== null ? Math.round(paraHu(this.escala, this.limiarAuto)) : null
  }

  private aplicarOsso() {
    const v = this.vp('tresD')
    if (!v || !this.escala || this.limiarAuto === null || !this.faixa) return
    try {
      const prop = v.getActors()[0].actor.getProperty() as {
        getScalarOpacity: (i: number) => { removeAllPoints: () => void; addPointLong: (...a: number[]) => void }
        getRGBTransferFunction: (i: number) => { removeAllPoints: () => void; addRGBPointLong: (...a: number[]) => void }
      }
      const limiar = this.limiarHu !== null ? paraExame(this.escala, this.limiarHu) : this.limiarAuto
      const topo = this.faixa[1]
      const faixa = Math.max(1, (topo - limiar) * 0.15)
      const fim = Math.max(topo, limiar + 2 * faixa)
      const opac = prop.getScalarOpacity(0)
      opac.removeAllPoints()
      opac.addPointLong(Math.min(this.faixa[0], limiar) - 1, 0, 0.5, 0)
      opac.addPointLong(limiar, 0, 0.5, 0)
      opac.addPointLong(limiar + faixa, 0.6, 0.5, 0)
      opac.addPointLong(fim, 0.9, 0.5, 0)
      const cor = prop.getRGBTransferFunction(0)
      cor.removeAllPoints()
      cor.addRGBPointLong(limiar, 0.75, 0.62, 0.48, 0.5, 0)
      cor.addRGBPointLong(limiar + faixa, 0.93, 0.87, 0.76, 0.5, 0)
      cor.addRGBPointLong(fim, 1, 1, 0.97, 0.5, 0)
      v.render()
    } catch {
      // volume 3D ainda montando: aplica quando o volume terminar
    }
  }

  // ---------------------------------------------------------------- medidas
  apagarMedida(uid: string) {
    tools.annotation.state.removeAnnotation(uid)
    this.motor?.render()
    this.avisarMedidas()
  }

  apagarMedidas() {
    tools.annotation.state.removeAllAnnotations()
    this.motor?.render()
    this.avisarMedidas()
  }

  /**
   * PLANO DO QUADRO (etapa 1b, serie por angulacao): a direcao perpendicular
   * (normal), o "para cima" e um ponto do corte atual, em mm do paciente.
   * Com as linhas giradas, e o plano obliquo que esta na tela.
   */
  planoAtual(plano: Plano): { normal: number[]; cima: number[]; centro: number[] } | null {
    if (plano === 'tresD') return null
    const cam = this.vp(plano)?.getCamera()
    if (!cam?.viewPlaneNormal || !cam.viewUp || !cam.focalPoint) return null
    const r = (v: number[]) => v.map((x) => Math.round(x * 1e6) / 1e6)
    return { normal: r(cam.viewPlaneNormal), cima: r(cam.viewUp), centro: r(cam.focalPoint) }
  }

  /** foto do quadro (PNG) - so o que esta na tela */
  foto(plano: Plano): string | null {
    try {
      return this.vp(plano)?.canvas.toDataURL('image/png') ?? null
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
      this.volumePronto()
    }
    core.eventTarget.addEventListener(E.IMAGE_VOLUME_MODIFIED, aoProgresso)
    core.eventTarget.addEventListener(E.IMAGE_VOLUME_LOADING_COMPLETED, aoCompleto)
    this.desligar.push(() => {
      core.eventTarget.removeEventListener(E.IMAGE_VOLUME_MODIFIED, aoProgresso)
      core.eventTarget.removeEventListener(E.IMAGE_VOLUME_LOADING_COMPLETED, aoCompleto)
    })
  }

  private volumePronto() {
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
    if (this.escala) this.limiarAuto = limiarOsso(ordenada, this.escala)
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
    this.aplicarOsso()
    this.ouvintes.aoVolume?.(this.estadoVolume)
  }

  private infoDo(plano: Plano): InfoQuadro | null {
    const v = this.vp(plano)
    if (!v) return null
    let corte = 0
    let total = 0
    try {
      corte = v.getSliceIndex() + 1
      total = v.getNumberOfSlices()
    } catch { /* 3D */ }
    const voi = v.getProperties?.().voiRange
    let largura: number | null = null
    let nivel: number | null = null
    if (voi && this.escala) {
      largura = Math.round((voi.upper - voi.lower) / (this.escala.a || 1))
      nivel = Math.round(paraHu(this.escala, (voi.upper + voi.lower) / 2))
    }
    let zoom = 1
    try { zoom = v.getZoom() } catch { /* sem zoom */ }
    return { corte, total, largura, nivel, zoom }
  }

  private ouvirQuadros() {
    const E = core.Enums.Events as unknown as Record<string, string>
    PLANOS.forEach((p) => {
      const el = this.elementos[p]
      if (!el) return
      const avisar = () => {
        const info = this.infoDo(p)
        if (info) this.ouvintes.aoQuadro?.(p, info)
      }
      el.addEventListener(E.CAMERA_MODIFIED, avisar)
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
          this.ouvintes.aoCursor?.(
            `${mundo.map((c) => c.toFixed(1)).join(' · ')} mm  |  ${Math.round(valor)}${hu !== null ? (this.escala?.emHu ? ' HU' : ` (≈ ${hu} HU)`) : ''}`,
          )
        } catch { /* fora do volume */ }
      }
      el.addEventListener('mousemove', aoMover)
      this.desligar.push(() => {
        el.removeEventListener(E.CAMERA_MODIFIED, avisar)
        el.removeEventListener(E.VOI_MODIFIED, avisar)
        el.removeEventListener(E.VOLUME_NEW_IMAGE, avisar)
        el.removeEventListener('mousemove', aoMover)
      })
      setTimeout(avisar, 0)
    })
  }

  private avisarMedidas() {
    const todas = tools.annotation.state.getAllAnnotations() as unknown as {
      annotationUID: string
      metadata: { toolName: string; viewportId?: string }
      data: { cachedStats?: Record<string, Record<string, number | string | undefined>>; text?: string }
    }[]
    const nomes = Object.fromEntries(Object.entries(FERRAMENTAS).map(([k, v]) => [v, k]))
    const medidas: Medida[] = todas
      .filter((a) => MEDIDAS.includes(nomes[a.metadata.toolName] as NomeFerramenta))
      .map((a) => {
        const stats = Object.values(a.data.cachedStats ?? {})[0] ?? {}
        const tipo = nomes[a.metadata.toolName] as string
        let texto = ''
        const num = (v: unknown, casas = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(casas).replace('.', ',') : '—')
        if (tipo === 'distancia') texto = `${num(stats.length, 2)} mm`
        else if (tipo === 'angulo') texto = `${num(stats.angle, 1)}°`
        else if (tipo === 'densidade') {
          const v = stats.value as number
          texto = this.escala && typeof v === 'number' ? (this.escala.emHu ? `${Math.round(v)} HU` : `${Math.round(v)} (≈ ${Math.round(paraHu(this.escala, v))} HU)`) : num(v, 0)
        } else if (tipo === 'area' || tipo === 'retangulo') {
          const media = stats.mean as number
          const mediaTexto = this.escala && typeof media === 'number'
            ? (this.escala.emHu ? `${Math.round(media)} HU` : `≈ ${Math.round(paraHu(this.escala, media))} HU`)
            : '—'
          texto = `${num(stats.area, 1)} mm² · média ${mediaTexto}`
        } else if (tipo === 'seta') texto = a.data.text ?? ''
        const plano = (a.metadata.viewportId as Plano) ?? null
        return { uid: a.annotationUID, tipo, plano: PLANOS.includes(plano as Plano) ? plano : null, texto }
      })
    this.ouvintes.aoMedidas?.(medidas)
  }

  private ouvirMedidas() {
    const E = tools.Enums.Events as unknown as Record<string, string>
    const avisar = () => this.avisarMedidas()
    ;[E.ANNOTATION_COMPLETED, E.ANNOTATION_MODIFIED, E.ANNOTATION_REMOVED].forEach((nome) => core.eventTarget.addEventListener(nome, avisar))
    this.desligar.push(() => [E.ANNOTATION_COMPLETED, E.ANNOTATION_MODIFIED, E.ANNOTATION_REMOVED].forEach((nome) => core.eventTarget.removeEventListener(nome, avisar)))
  }
}
