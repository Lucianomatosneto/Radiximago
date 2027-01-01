// @vitest-environment jsdom
//
// CENA DA ESTACAO DE TRABALHO (30/11/2026, etapa 1a): frontend/src/lib/estacao/cena.ts
// A placa de video (WebGL) nao existe no navegador simulado; o motor
// (cornerstone3D) e trocado por um FALSO que anota cada pedido. Confere-se a
// LOGICA da cena: quadros e ferramentas criados, mouse de cada botao, troca de
// ferramenta, janela em HU convertida para a escala do exame, espessura e
// modo do corte espesso (sem reduzir nada no fino), 3D so osso (limiar
// automatico e manual), medidas em texto, cursor, foto e fechamento.
// O desenho de verdade foi conferido num Chrome com volume sintetico.
import { noCorte } from '../../../../frontend/src/lib/pinturaNoQuadro'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ------------------------------------------------------------ motor falso
const falso = vi.hoisted(() => {
  const B = { Primary: 1, Secondary: 2, Auxiliary: 4, Wheel: 524288 }
  const E = {
    IMAGE_VOLUME_MODIFIED: 'IMAGE_VOLUME_MODIFIED', IMAGE_VOLUME_LOADING_COMPLETED: 'IMAGE_VOLUME_LOADING_COMPLETED',
    CAMERA_MODIFIED: 'CAMERA_MODIFIED', VOI_MODIFIED: 'VOI_MODIFIED', VOLUME_NEW_IMAGE: 'VOLUME_NEW_IMAGE', WEBGL_CONTEXT_LOST: 'WEBGL_CONTEXT_LOST',
  }
  const EA = { ANNOTATION_COMPLETED: 'AC', ANNOTATION_MODIFIED: 'AM', ANNOTATION_REMOVED: 'AR', ANNOTATION_ADDED: 'AA' }
  const BM = { COMPOSITE: 'composite', MAXIMUM_INTENSITY_BLEND: 'mip', MINIMUM_INTENSITY_BLEND: 'minip', AVERAGE_INTENSITY_BLEND: 'media' }
  const estado = {
    eventTarget: new EventTarget(),
    viewports: {} as Record<string, ReturnType<typeof criarVp>>,
    grupos: {} as Record<string, ReturnType<typeof criarGrupo>>,
    anotacoes: [] as unknown[],
    volume: null as null | { dimensions: number[]; spacing: number[]; voxelManager: { getAtIndex: (i: number) => number }; isReduced?: () => boolean },
    motoresDestruidos: 0, motores: 0, devolvidos: [] as { volumeId?: string; terminar?: Promise<unknown> | null }[],
    renders: 0,
    resize: 0,
    criarVolume: vi.fn(),
    carregar: vi.fn(),
    resetCrosshairs: vi.fn(),
    direcao: undefined as number[] | undefined,
    falhaCanvas: false,
    falhaAtor: false,
    semDados3d: false,
    centroLinhas: [0, 0, 0] as number[],
    planos: {} as Record<string, { rowCosines: number[]; columnCosines: number[] } | undefined>,
    orientacoes: {} as Record<string, unknown>,
    // exame com Pixel Spacing (CT real): imagePlaneModule traz pixelSpacing.
    // false = exame sem escala (metrologia M2: a medida deve sair em "px").
    escalaFisica: true,
  }
  const obliqua = { viewUp: [0, -0.70710678, 0.70710678], viewPlaneNormal: [0, 0.70710678, 0.70710678], focalPoint: [10.1234567, 20, 30], position: [10.1234567, 20, 130] }
  const CAMERAS: Record<string, Record<string, number[]>> = {
    axial: { viewPlaneNormal: [0, 0, -1], viewUp: [0, -1, 0], focalPoint: [10, 20, 30], position: [10, 20, -70] },
    sagital: { viewPlaneNormal: [1, 0, 0], viewUp: [0, 0, 1], focalPoint: [10, 20, 30], position: [110, 20, 30] },
    coronal: obliqua,
    tresD: obliqua,
  }
  function criarVp(id: string, tipo: string) {
    const opac: number[][] = []
    const cor: number[][] = []
    const mapper = {
      blend: 0,
      planos: [] as { origem: number[]; normal: number[] }[],
      setBlendMode: (m: number) => { mapper.blend = m },
      removeAllClippingPlanes: () => { mapper.planos = [] },
      addClippingPlane: (p: { getOrigin: () => number[]; getNormal: () => number[] }) => {
        mapper.planos.push({ origem: Array.from(p.getOrigin()), normal: Array.from(p.getNormal()) })
      },
      getInputData: () => (estado.semDados3d ? null : {
        // 11 x 21 x 5 voxels; valores = indice (o menor, 0, faz o papel do ar)
        get: () => ({ voxelManager: { getCompleteScalarDataArray: () => Float32Array.from({ length: 11 * 21 * 5 }, (_, k) => k + 1) } }),
        getSpacing: () => [2, 2, 2],
        getOrigin: () => [0, 0, 0],
        getDimensions: () => [11, 21, 5],
        indexToWorld: (i: number[]) => i.map((v) => v * 2),
        getDirection: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
      }),
    }
    const vp = {
      id, tipo, mapper,
      element: document.createElement('div'),
      props: {} as Record<string, unknown>,
      blend: null as unknown,
      slab: 0,
      corte: 10,
      fatias: 128,
      zoom: 1.5,
      renders: 0,
      resets: [] as unknown[],
      opac, cor,
      render: () => { vp.renders += 1 },
      setProperties: (p: Record<string, unknown>) => Object.assign(vp.props, p),
      getProperties: () => vp.props,
      setBlendMode: (m: unknown) => { vp.blend = m },
      setSlabThickness: (mm: number) => { vp.slab = mm },
      resetSlabThickness: () => { vp.slab = 0 },
      getSliceIndex: () => { if (tipo === '3d') throw new Error('3D'); return vp.corte },
      getNumberOfSlices: () => vp.fatias,
      getZoom: () => vp.zoom,
      setZoom: (z: number) => { vp.zoom = z },
      resetCamera: (o: unknown) => vp.resets.push(o),
      visivel: true as boolean,
      extras: [] as { uid: string; actor: unknown }[],
      addActor: (a: { uid: string; actor: unknown }) => vp.extras.push(a),
      removeActors: (uids: string[]) => { vp.extras = vp.extras.filter((a) => !uids.includes(a.uid)) },
      getActors: () => {
        if (estado.falhaAtor) throw new Error('sem ator')
        return [{ actor: {
          setVisibility: (v: boolean) => { vp.visivel = v },
          getProperty: () => ({
            getScalarOpacity: () => ({ removeAllPoints: () => { opac.length = 0 }, addPointLong: (...a: number[]) => opac.push(a) }),
            getRGBTransferFunction: () => ({ removeAllPoints: () => { cor.length = 0 }, addRGBPointLong: (...a: number[]) => cor.push(a) }),
            setShade: (l: boolean) => { vp.sombra = l },
          }),
          getMapper: () => mapper,
        } }]
      },
      sombra: true as boolean,
      camera: null as null | Record<string, unknown>,
      amostragem: 1,
      setCamera: (c: Record<string, unknown>) => { vp.camera = c },
      setSampleDistanceMultiplier: (m: number) => { vp.amostragem = m },
      canvasToWorld: (p: [number, number]) => [p[0] / 10, p[1] / 10, 5] as [number, number, number],
      getIntensityFromWorld: (m: number[]) => (m[0] > 50 ? Number.NaN : 1040),
      getCamera: () => ({ ...CAMERAS[id], ...(vp.camera ?? {}) }),
      canvas: { width: 2048, height: 1536, toDataURL: () => { if (estado.falhaCanvas) throw new Error('tainted'); return 'data:image/png;base64,FOTO' } },
    }
    return vp
  }
  function criarGrupo(id: string) {
    const g = {
      id,
      viewports: [] as string[],
      ferramentas: [] as { nome: string; config?: Record<string, (x?: string) => unknown> }[],
      estado: {} as Record<string, { modo: string; bindings?: unknown[] }>,
      addViewport: (vp: string) => g.viewports.push(vp),
      addTool: (nome: string, config?: Record<string, (x?: string) => unknown>) => g.ferramentas.push({ nome, config }),
      // 06/12/2026 (BUG-01): como o MOTOR REAL - setToolActive SOMA os botoes
      // aos que a ferramenta ja tinha; setToolPassive tira so o botao esquerdo
      // (sem tecla) e a ferramenta segue ativa se sobrar algum botao
      setToolActive: (nome: string, o: { bindings: { mouseButton?: number; modifierKey?: number }[] }) => {
        const antes = (g.estado[nome]?.bindings ?? []) as { mouseButton?: number; modifierKey?: number }[]
        const todos = [...antes, ...o.bindings].filter((b, i, l) => l.findIndex((x) => x.mouseButton === b.mouseButton && x.modifierKey === b.modifierKey) === i)
        g.estado[nome] = { modo: 'ativa', bindings: todos }
      },
      setToolPassive: (nome: string) => {
        const resto = ((g.estado[nome]?.bindings ?? []) as { mouseButton?: number; modifierKey?: number }[]).filter((b) => !(b.mouseButton === 1 && b.modifierKey === undefined))
        g.estado[nome] = resto.length ? { modo: 'ativa', bindings: resto } : { modo: 'passiva', bindings: [] }
      },
      getToolOptions: (nome: string) => g.estado[nome],
      setToolDisabled: (nome: string) => { g.estado[nome] = { modo: 'desligada' } },
      setToolEnabled: (nome: string) => { g.estado[nome] = { modo: 'ligada' } },
      getToolInstance: () => ({ resetCrosshairs: estado.resetCrosshairs, toolCenter: estado.centroLinhas }),
    }
    return g
  }
  class RenderingEngine {
    constructor(public id: string) {}
    setViewports(lista: { viewportId: string; type: string; defaultOptions?: { orientation?: unknown } }[]) {
      estado.viewports = {}
      for (const v of lista) {
        estado.viewports[v.viewportId] = criarVp(v.viewportId, v.type)
        estado.orientacoes[v.viewportId] = v.defaultOptions?.orientation
      }
    }
    getViewport(id: string) { return estado.viewports[id] }
    render() { estado.renders += 1 }
    renderViewports() { estado.renders += 1 }
    resize() { estado.resize += 1; throw new Error('quadro escondido') }
    destroy() { estado.motoresDestruidos += 1 }
  }
  const FERRAMENTAS = {
    janela: 'WindowLevel', mover: 'Pan', zoom: 'Zoom', cortes: 'StackScroll', linhas: 'Crosshairs',
    distancia: 'Length', angulo: 'Angle', densidade: 'Probe', area: 'EllipticalROI', retangulo: 'RectangleROI',
    seta: 'ArrowAnnotate', girar3d: 'TrackballRotate', recorte3d: 'VolumeCropping', escala: 'ScaleOverlay', orientacao: 'OrientationMarker',
  }
  // historico falso (igual em espirito ao HistoryMemo do Cornerstone)
  type Memo = { restoreMemo: (desfazer?: boolean) => void }
  const historia = { pilha: [] as Memo[], pos: 0, grupo: null as Memo[] | null }
  const empilhar = (m: Memo) => { historia.pilha.splice(historia.pos); historia.pilha.push(m); historia.pos++; return m }
  const DefaultHistoryMemo = {
    get size() { return 50 },
    set size(_n: number) { historia.pilha = []; historia.pos = 0 },
    get canUndo() { return historia.pos > 0 },
    get canRedo() { return historia.pos < historia.pilha.length },
    undo() { if (historia.pos > 0) { historia.pos--; historia.pilha[historia.pos].restoreMemo(true) } },
    redo() { if (historia.pos < historia.pilha.length) { historia.pilha[historia.pos].restoreMemo(false); historia.pos++ } },
    push(m: Memo) { if (historia.grupo) { historia.grupo.push(m); return m } return empilhar(m) },
    get isRecordingGrouped() { return historia.grupo !== null },
    get ring() { return [historia.grupo ?? historia.pilha[historia.pos - 1]] },
    position: 0,
    rollbackUnusedGroupItem() { historia.pos--; historia.pilha.pop() },
    startGroupRecording() { historia.grupo = [] },
    endGroupRecording() { const g = historia.grupo; historia.grupo = null; if (g?.length) empilhar({ restoreMemo: (u) => [...g].reverse().forEach((x) => x.restoreMemo(u)) }) },
  }
  const core = {
    utilities: { HistoryMemo: { DefaultHistoryMemo }, /** a conta do motor para 10 <= v < 100: devolve TEXTO, com uma casa */ roundNumber: (v: number) => v.toFixed(1), scroll: (v: { corte: number }, o: { delta: number }) => { v.corte += o.delta } },
    eventTarget: estado.eventTarget,
    RenderingEngine,
    Enums: {
      OrientationAxis: { AXIAL: 'axial', SAGITTAL: 'sagittal', CORONAL: 'coronal', ACQUISITION: 'acquisition' },
      ViewportType: { ORTHOGRAPHIC: 'orto', VOLUME_3D: '3d' },
      Events: E,
      BlendModes: BM,
      ViewportStatus: { NEEDS_RENDER: 'needsRender' },
    },
    volumeLoader: {
      createAndCacheVolume: async (id: string, o: unknown) => { estado.criarVolume(id, o); return { load: estado.carregar, direction: estado.direcao } },
    },
    setVolumesForViewports: async () => undefined,
    cache: { getVolume: () => estado.volume },
    metaData: {
      get: (m: string, id: string) =>
        m === 'imagePlaneModule' && estado.escalaFisica
          ? { pixelSpacing: [0.3, 0.3], rowPixelSpacing: 0.3, columnPixelSpacing: 0.3, ...(estado.planos[id] ?? {}) }
          : estado.planos[id],
    },
  }
  const tools = {
    ToolGroupManager: {
      createToolGroup: (id: string) => (estado.grupos[id] = criarGrupo(id)),
      getToolGroup: (id: string) => estado.grupos[id],
      destroyToolGroup: (id: string) => {
        if (!estado.grupos[id]) throw new Error('nao existe')
        delete estado.grupos[id]
      },
    },
    Enums: { MouseBindings: B, KeyboardBindings: { Ctrl: 17 }, Events: EA },
    utilities: { triggerAnnotationRender: vi.fn() },
    annotation: {
      state: {
        getAllAnnotations: () => estado.anotacoes,
        removeAnnotation: (uid: string) => { estado.anotacoes = estado.anotacoes.filter((a) => (a as { annotationUID: string }).annotationUID !== uid) },
        addAnnotation: (a: unknown) => { estado.anotacoes = [...estado.anotacoes, a] },
        removeAllAnnotations: () => { estado.anotacoes = [] },
        getAnnotation: (uid: string) => estado.anotacoes.find((a) => (a as { annotationUID: string }).annotationUID === uid),
      },
    },
    AnnotationTool: {
      // memo de apagar: desfazer devolve a anotacao; refazer tira de novo
      createAnnotationMemo: (_el: unknown, a: { annotationUID: string }) => DefaultHistoryMemo.push({
        restoreMemo: (desfazer?: boolean) => {
          if (desfazer) estado.anotacoes = [...estado.anotacoes, a]
          else estado.anotacoes = estado.anotacoes.filter((x) => (x as { annotationUID: string }).annotationUID !== a.annotationUID)
        },
      }),
    },
  }
  return { estado, core, tools, FERRAMENTAS, B, E, EA, BM, iniciarMotor: vi.fn(async () => undefined) }
})

const semArea = vi.hoisted(() => ({ agora: false }))
/** quanto a placa leva por desenho, conforme as amostras por raio do momento */
const placa = vi.hoisted(() => ({ ms: (_amostragem: number): number | null => 0 }))
vi.mock('../../../../frontend/src/lib/estacao/motor', () => ({
  core: falso.core, tools: falso.tools, FERRAMENTAS: falso.FERRAMENTAS, iniciarMotor: falso.iniciarMotor,
  pedirMotor: () => { estado.motores += 1; return new falso.core.RenderingEngine(`motor-${estado.motores}`) },
  devolverMotor: (_m: object, _uso: string, o: { volumeId?: string; terminar?: Promise<unknown> | null }) => { estado.motoresDestruidos += 1; estado.devolvidos.push(o) },
  soltarImagem3d: () => undefined,
  conhecerPlaca: () => undefined,
  semAreaDeDesenho: () => semArea.agora,
  tempoDoDesenho: async (_m: object, q: { amostragem: number }) => placa.ms(q.amostragem),
}))
vi.mock('../../../../frontend/src/lib/estacao/dados', () => ({
  carregarSerie: vi.fn(async (_e: string, _s: string, _mm: number | null, aoArquivo?: (mm: number | null) => void) => {
    aoArquivo?.(falso.estado.escalaFisica ? 0.3 : null) // o tamanho do pixel que o arquivo informa
    return ['wadors:a', 'wadors:b']
  }),
}))
vi.mock('../../../../frontend/src/lib/estacao/calibracao', () => ({
  buscarEscala: vi.fn(async () => ({ calibracao: null, confirmada: null })),
}))

import { contaParaFrente } from '../../../../frontend/src/lib/estacao/contagem'
import { Cena, cortesInclinados, planosDosQuadros, girar, type Plano } from '../../../../frontend/src/lib/estacao/cena'
import { carregarSerie } from '../../../../frontend/src/lib/estacao/dados'
import { buscarEscala } from '../../../../frontend/src/lib/estacao/calibracao'

const { estado, B, E, EA, BM } = falso
const RenderingEngineDosTestes = falso.core.RenderingEngine
const grupo = (fim: string) => Object.values(estado.grupos).find((g) => g.id.endsWith(fim))

// volume "do aparelho" (0..4095): ar, partes moles ~1000, osso ~2600
function volumeSintetico(reduzido = false) {
  const valores: number[] = []
  for (let i = 0; i < 3000; i++) valores.push(i % 7)
  for (let i = 0; i < 5000; i++) valores.push(1000 + (i % 41) - 20)
  for (let i = 0; i < 2000; i++) valores.push(2600 + (i % 201) - 100)
  return {
    dimensions: [20, 20, 25], spacing: [0.3, 0.3, 0.4],
    voxelManager: { getAtIndex: (i: number) => valores[i % valores.length] },
    isReduced: () => reduzido,
  }
}

function elementos(): Record<Plano, HTMLDivElement> {
  return {
    axial: document.createElement('div'), sagital: document.createElement('div'),
    coronal: document.createElement('div'), tresD: document.createElement('div'),
  }
}

async function abrirCena(textos: { textoSemEscala?: string } = {}) {
  const ouvintes = { ...textos, aoQuadro: vi.fn(), aoVolume: vi.fn(), aoMedidas: vi.fn(), aoCursor: vi.fn(), aoPerderImagem: vi.fn(), ao3dDetalhe: vi.fn() }
  const cena = new Cena(ouvintes)
  const els = elementos()
  await cena.abrir('1.2.3', '1.2.3.1', els)
  return { cena, ouvintes, els }
}

// 05/12/2026 (item 4): o volume pronto agora espera o 3D receber o volume (assincrono)
async function volumeCompleto(id = 'cornerstoneStreamingImageVolume:radix-1.2.3.1') {
  estado.eventTarget.dispatchEvent(new CustomEvent(E.IMAGE_VOLUME_LOADING_COMPLETED, { detail: { volumeId: id } }))
  for (let i = 0; i < 40; i++) await Promise.resolve() // e o 3D vai do leve ao fino (RDX-111)
}

beforeEach(() => {
  vi.useFakeTimers()
  estado.volume = volumeSintetico()
  estado.anotacoes = []
  estado.grupos = {}
  estado.falhaCanvas = false
  estado.falhaAtor = false
  estado.semDados3d = false
  estado.escalaFisica = true
  estado.centroLinhas = [0, 0, 0]
  estado.criarVolume.mockClear()
  estado.carregar.mockClear()
  estado.resetCrosshairs.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('abrir', () => {
  it('cria 3 planos + 3D, interpolacao linear, ferramentas e comeca a carregar', async () => {
    const { cena } = await abrirCena()
    expect(falso.iniciarMotor).toHaveBeenCalled()
    expect(estado.criarVolume).toHaveBeenCalledWith('cornerstoneStreamingImageVolume:radix-1.2.3.1', { imageIds: ['wadors:a', 'wadors:b'] })
    expect(estado.carregar).toHaveBeenCalled()
    expect(Object.keys(estado.viewports)).toEqual(['axial', 'sagital', 'coronal', 'tresD'])
    for (const p of ['axial', 'sagital', 'coronal']) expect(estado.viewports[p].props.interpolationType).toBe(1)
    // 05/12/2026 (item 4): o 3D so recebe o volume (e a predefinicao) quando ele termina de chegar
    expect(estado.viewports.tresD.props.preset).toBeUndefined()
    await volumeCompleto()
    expect(estado.viewports.tresD.props.preset).toBe('CT-Bone')

    const planos = grupo('-planos')!
    expect(planos.viewports).toEqual(['axial', 'sagital', 'coronal'])
    // mouse: esquerdo = linhas; direito = janela; meio = mover; roda = cortes; Ctrl+roda = zoom
    expect(planos.estado.Crosshairs).toEqual({ modo: 'ativa', bindings: [{ mouseButton: B.Primary }] })
    expect(planos.estado.WindowLevel.bindings).toEqual([{ mouseButton: B.Secondary }])
    expect(planos.estado.Pan.bindings).toEqual([{ mouseButton: B.Auxiliary }])
    expect(planos.estado.StackScroll.bindings).toEqual([{ mouseButton: B.Wheel }])
    expect(planos.estado.Zoom.bindings).toEqual([{ mouseButton: B.Wheel, modifierKey: 17 }])
    expect(planos.estado.ScaleOverlay.modo).toBe('ligada')
    expect(planos.estado.Length.modo).toBe('passiva')
    // as linhas giram, cada plano com a sua cor; quadradinhos de espessura desligados
    const linhas = planos.ferramentas.find((f) => f.nome === 'Crosshairs')!.config!
    expect(linhas.getReferenceLineColor('sagital')).toBe('#facc15')
    expect(linhas.getReferenceLineColor('outro')).toBe('#94a3b8')
    expect(linhas.getReferenceLineDraggableRotatable()).toBe(true)
    expect(linhas.getReferenceLineControllable()).toBe(true)
    expect(linhas.getReferenceLineSlabThicknessControlsOn()).toBe(false)

    const tres = grupo('-3d')!
    expect(tres.estado.TrackballRotate.bindings).toEqual([{ mouseButton: B.Primary }])
    expect(cena.ferramentaAtual()).toBe('linhas')
  })

  it('progresso da carga e volume pronto com escala, limiar automatico e qualidade total', async () => {
    const { cena, ouvintes } = await abrirCena()
    const modificado = (volumeId: string, framesProcessed: number, numberOfFrames: number) =>
      estado.eventTarget.dispatchEvent(new CustomEvent(E.IMAGE_VOLUME_MODIFIED, { detail: { volumeId, framesProcessed, numberOfFrames } }))
    modificado('outro', 1, 2)
    expect(ouvintes.aoVolume).not.toHaveBeenCalled()
    modificado('cornerstoneStreamingImageVolume:radix-1.2.3.1', 32, 128)
    expect(ouvintes.aoVolume).toHaveBeenLastCalledWith(expect.objectContaining({ carregado: false, progresso: 25 }))
    // mesmo percentual: nao avisa de novo; 100% so quando o volume termina
    modificado('cornerstoneStreamingImageVolume:radix-1.2.3.1', 32, 128)
    modificado('cornerstoneStreamingImageVolume:radix-1.2.3.1', 128, 128)
    expect(ouvintes.aoVolume).toHaveBeenCalledTimes(2)
    expect(ouvintes.aoVolume).toHaveBeenLastCalledWith(expect.objectContaining({ carregado: false, progresso: 99 }))
    await volumeCompleto('outro')
    expect(ouvintes.aoVolume).toHaveBeenCalledTimes(2)
    await volumeCompleto()
    const est = ouvintes.aoVolume.mock.calls.at(-1)![0]
    expect(est).toMatchObject({ carregado: true, progresso: 100, dimensoes: [20, 20, 25], espacamento: [0.3, 0.3, 0.4], reduzido: false })
    expect(est.escala.emHu).toBe(false)
    const hu = cena.limiarAtualHu()!
    expect(hu).toBeGreaterThan(40)
    // 3D so osso: abaixo do limiar transparente (primeiros pontos com opacidade 0)
    const opac = estado.viewports.tresD.opac
    expect(opac).toHaveLength(4)
    expect(opac[0][1]).toBe(0)
    expect(opac[1][1]).toBe(0)
    expect(opac[3][1]).toBeGreaterThan(0.5)
  })

  // 05/12/2026 (item 4): reabrir o mesmo exame (volume ja na memoria): o motor avisa
  // pelo "load" na hora, sem o evento de fim; o aviso duplo (load + evento) conta uma vez so
  it('volume que ja estava na memoria fica pronto pelo aviso do load; aviso duplo conta uma vez', async () => {
    estado.carregar.mockImplementationOnce((aoTerminar?: () => void) => aoTerminar?.())
    const { ouvintes } = await abrirCena()
    for (let i = 0; i < 5; i++) await Promise.resolve()
    const prontos = () => ouvintes.aoVolume.mock.calls.filter((c: unknown[]) => (c[0] as { carregado: boolean }).carregado).length
    expect(prontos()).toBe(1)
    expect(estado.viewports.tresD.props.preset).toBe('CT-Bone')
    await volumeCompleto()
    expect(prontos()).toBe(1)
  })

  it('serie com cortes inclinados (gerada por angulacao): o 1o quadro mostra o plano da serie', async () => {
    const axial = await abrirCena()
    expect(estado.orientacoes.axial).toBe('axial')
    await volumeCompleto()
    expect(axial.ouvintes.aoVolume.mock.calls.at(-1)![0].nativo).toBe(false)
    estado.planos['wadors:a'] = { rowCosines: [1, 0, 0], columnCosines: [0, 0.5, -0.866] }
    const { ouvintes } = await abrirCena()
    expect(estado.orientacoes.axial).toBe('acquisition')
    expect(estado.orientacoes.sagital).toBe('sagittal')
    await volumeCompleto()
    expect(ouvintes.aoVolume.mock.calls.at(-1)![0].nativo).toBe(true)
    estado.planos = {}
  })

  // RDX-200: em serie gravada em coronal, dois quadros mostravam o coronal e nenhum o axial
  it.each([
    ['coronal', [1, 0, 0, 0, 0, -1, 0, 1, 0], { sagital: 'sagittal', coronal: 'axial' }],
    ['sagital', [0, 1, 0, 0, 0, -1, 1, 0, 0], { sagital: 'coronal', coronal: 'axial' }],
    ['axial inclinada', [1, 0, 0, 0, 0.8, 0.6, 0, -0.6, 0.8], { sagital: 'sagittal', coronal: 'coronal' }],
  ])('serie gravada em %s: os quadros mostram tres planos diferentes', async (_n, direcao, esperado) => {
    estado.planos['wadors:a'] = { rowCosines: direcao.slice(0, 3), columnCosines: direcao.slice(3, 6) }
    estado.direcao = direcao as never
    try {
      await abrirCena()
      expect(estado.orientacoes).toMatchObject({ axial: 'acquisition', ...esperado })
    } finally {
      estado.planos = {}
      estado.direcao = undefined
    }
  })

  it('RDX-200: medida ou marca guardada antes abre no quadro que hoje mostra o plano dela', async () => {
    estado.planos['wadors:a'] = { rowCosines: [1, 0, 0], columnCosines: [0, 0, -1] }
    estado.direcao = [1, 0, 0, 0, 0, -1, 0, 1, 0] as never
    try {
      const { cena } = await abrirCena()
      const interno = cena as unknown as { normaisIniciais: Record<string, number[]> }
      interno.normaisIniciais = { axial: [0, -1, 0], sagital: [1, 0, 0], coronal: [0, 0, -1] }
      expect(cena.quadroDoGuardado('coronal', [0, -1, 0])).toBe('axial') // feita quando ele mostrava o coronal
      expect(cena.quadroDoGuardado('coronal', [0, 0, 1])).toBe('coronal')
      expect(cena.quadroDoGuardado('sagital', [0.9, 0.1, 0])).toBe('sagital')
      expect(cena.quadroDoGuardado('sagital', null)).toBe('sagital')
    } finally {
      estado.planos = {}
      estado.direcao = undefined
    }
    const axial = await abrirCena()
    expect(axial.cena.quadroDoGuardado('coronal', [0, 0, 1])).toBe('coronal') // serie axial: nada muda
  })

  it('planosDosQuadros: imagem deitada ou direcao que repetiria um plano', () => {
    expect(planosDosQuadros([0, 0, -1], [1, 0, 0], [0, 1, 0])).toEqual({ axial: 'coronal', sagital: 'axial', coronal: 'sagital' })
    const r = Math.SQRT1_2 // 45 graus: linha e passo caem no mesmo plano
    expect(planosDosQuadros([r, r, 0], [0, 0, -1], [r, -r, 0])).toEqual({ axial: 'axial', sagital: 'sagital', coronal: 'coronal' })
  })

  it('cortesInclinados: axial reto ou sem metadados = nao', () => {
    estado.planos.x = { rowCosines: [1, 0, 0], columnCosines: [0, 1, 0] }
    estado.planos.y = { rowCosines: [0, 1, 0], columnCosines: [0, 0, -1] }
    expect(cortesInclinados('x')).toBe(false)
    expect(cortesInclinados('y')).toBe(true)
    expect(cortesInclinados('nada')).toBe(false)
    expect(cortesInclinados(undefined)).toBe(false)
    estado.planos = {}
  })

  it('volume reduzido pelo motor e avisado; volume ausente nao quebra', async () => {
    estado.volume = volumeSintetico(true)
    const { ouvintes } = await abrirCena()
    await volumeCompleto()
    expect(ouvintes.aoVolume.mock.calls.at(-1)![0].reduzido).toBe(true)
    estado.volume = null
    ouvintes.aoVolume.mockClear()
    await volumeCompleto()
    expect(ouvintes.aoVolume).not.toHaveBeenCalled()
  })
})

describe('ferramentas', () => {
  it('a anterior sai do botao esquerdo e volta ao seu botao proprio', async () => {
    const { cena } = await abrirCena()
    const g = grupo('-planos')!
    cena.escolherFerramenta('linhas') // a mesma: nada muda
    cena.escolherFerramenta('janela')
    expect(g.estado.Crosshairs.modo).toBe('passiva')
    expect(g.estado.WindowLevel.bindings).toEqual(expect.arrayContaining([{ mouseButton: B.Primary }, { mouseButton: B.Secondary }]))
    cena.escolherFerramenta('mover')
    expect(g.estado.WindowLevel.bindings).toEqual([{ mouseButton: B.Secondary }])
    expect(g.estado.Pan.bindings).toEqual(expect.arrayContaining([{ mouseButton: B.Primary }, { mouseButton: B.Auxiliary }]))
    cena.escolherFerramenta('zoom')
    expect(g.estado.Pan.bindings).toEqual([{ mouseButton: B.Auxiliary }])
    expect(g.estado.Zoom.bindings).toEqual(expect.arrayContaining([{ mouseButton: B.Primary }, { mouseButton: B.Wheel, modifierKey: 17 }]))
    cena.escolherFerramenta('distancia')
    expect(g.estado.Zoom.bindings).toEqual([{ mouseButton: B.Wheel, modifierKey: 17 }])
    expect(g.estado.Length).toEqual({ modo: 'ativa', bindings: [{ mouseButton: B.Primary }] })
    cena.escolherFerramenta('linhas')
    expect(g.estado.Length.modo).toBe('passiva')
    expect(cena.ferramentaAtual()).toBe('linhas')
  })

  // 06/12/2026 (relatorio de teste, BUG-01/05/06): depois de Janela, a Distancia
  // nao desenhava ("o arraste so muda o brilho") - a Janela ficava com o botao
  // esquerdo para sempre. Regra: SO UMA ferramenta tem o botao esquerdo.
  it('so a ferramenta escolhida fica com o botao esquerdo, em qualquer ordem', async () => {
    const { cena } = await abrirCena()
    const g = grupo('-planos')!
    const comEsquerdo = () => Object.entries(g.estado)
      .filter(([, e]) => ((e.bindings ?? []) as { mouseButton?: number; modifierKey?: number }[]).some((b) => b.mouseButton === B.Primary && b.modifierKey === undefined))
      .map(([n]) => n)
    for (const nome of ['janela', 'distancia', 'mover', 'janela', 'zoom', 'area', 'linhas', 'densidade', 'janela', 'seta'] as const) {
      cena.escolherFerramenta(nome)
      expect(comEsquerdo()).toHaveLength(1)
    }
    expect(comEsquerdo()).toEqual(['ArrowAnnotate'])
    // a janela continua no botao direito
    expect(g.estado.WindowLevel.bindings).toEqual([{ mouseButton: B.Secondary }])
  })

  // 06/12/2026 (BUG-07 e textos): rotulos sobre a imagem em portugues e com a
  // MESMA conversao do painel (exame na escala do aparelho -> ≈ HU)
  it('rotulos da area, do retangulo e da densidade: portugues e a mesma conversao do painel', async () => {
    const { cena } = await abrirCena()
    const g = grupo('-planos')!
    const config = (nome: string) => g.ferramentas.find((f) => f.nome === nome)?.config as unknown as { getTextLines: (d: unknown, alvo: string) => string[] | undefined }
    const dados = { cachedStats: { a: { area: 12.345, areaUnit: 'mm²', mean: 1373, max: 2000, min: 1000, stdDev: 50 } } }
    // exame em HU: valor direto
    ;(cena as unknown as { escala: unknown }).escala = { a: 1, b: 0, emHu: true }
    expect(config('EllipticalROI').getTextLines(dados, 'a')).toEqual(['Área: 12,3 mm²', 'Média: 1373 HU', 'Mín.: 1000 HU · Máx.: 2000 HU', 'Desvio-padrão: 50'])
    // escala do aparelho (valor = b + a*HU): estimativa com ≈, igual ao painel
    ;(cena as unknown as { escala: unknown }).escala = { a: 2, b: 1000, emHu: false }
    expect(config('RectangleROI').getTextLines(dados, 'a')).toEqual(['Área: 12,3 mm²', 'Média: ≈ 187 HU', 'Mín.: ≈ 0 HU · Máx.: ≈ 500 HU', 'Desvio-padrão: 25'])
    expect(config('RectangleROI').getTextLines({ cachedStats: { a: { area: 3, isEmptyArea: true } } }, 'a')).toEqual(['Área: não disponível em plano oblíquo'])
    expect(config('Probe').getTextLines({ cachedStats: { a: { value: 1400 } } }, 'a')).toEqual(['Densidade: ≈ 200 HU'])
    expect(config('Probe').getTextLines({ cachedStats: { a: {} } }, 'a')).toBeUndefined()
  })

  // 06/12/2026 (BUG-02): a calibracao do curador entra ANTES do volume
  it('calibracao do curador: buscada antes e passada para os metadados da serie', async () => {
    vi.mocked(buscarEscala).mockResolvedValueOnce({ confirmada: true, calibracao: { mm_por_pixel: 0.3, pixel_arquivo_mm: 1, metodo: 'valor', referencia_mm: null, estrutura: '', calibrado_por: 'C', calibrado_em: null } })
    const { cena } = await abrirCena()
    expect(buscarEscala).toHaveBeenCalledWith('1.2.3.1')
    expect(vi.mocked(carregarSerie).mock.lastCall?.slice(0, 3)).toEqual(['1.2.3', '1.2.3.1', 0.3])
    expect((cena as unknown as { estadoVolume: { calibracao: { mm_por_pixel: number } } }).estadoVolume.calibracao.mm_por_pixel).toBe(0.3)
  })

  it('sem grupo (cena fechada) escolher nao faz nada', () => {
    const cena = new Cena()
    cena.escolherFerramenta('zoom')
    expect(cena.ferramentaAtual()).toBe('linhas')
  })

  // RDX-203: so `mostrarLinhas` as traz de volta
  it('linhas ocultas: voltar ao estado neutro nao as mostra', async () => {
    const { cena } = await abrirCena()
    const planos = Object.values(estado.grupos).find((g) => g.viewports.includes('axial'))!
    cena.mostrarLinhas(false)
    cena.escolherFerramenta('distancia')
    cena.escolherFerramenta('linhas')
    expect(cena.ferramentaAtual()).toBe('linhas')
    expect(planos.estado.Crosshairs.modo).toBe('desligada')
    expect(planos.estado.Length.modo).toBe('passiva')
    cena.mostrarLinhas(true)
    expect(planos.estado.Crosshairs.modo).toBe('ativa')
  })

  // RDX-210: o restaurar do motor nao endireita o "plano da serie"
  it('restaurar angulos endireita os tres quadros como abriram', async () => {
    const { cena } = await abrirCena()
    const retos = (['axial', 'sagital', 'coronal'] as const).map((p) => { const { viewPlaneNormal, viewUp } = cena.vp(p)!.getCamera(); return { viewPlaneNormal, viewUp } })
    cena.girarLinhas('coronal', 20)
    expect(cena.vp('axial')!.getCamera().viewPlaneNormal).not.toEqual(retos[0].viewPlaneNormal)
    const endireitou: Record<string, unknown>[] = []
    for (const p of ['axial', 'sagital', 'coronal']) {
      const v = estado.viewports[p]
      const por = v.setCamera
      v.setCamera = (c: Record<string, unknown>) => { if (c.viewPlaneNormal) endireitou.push(c); por(c) }
    }
    cena.restaurarAngulos()
    expect(endireitou).toEqual(retos)
  })

  it('restaurar angulos e zoom', async () => {
    const { cena } = await abrirCena()
    cena.restaurarAngulos()
    expect(estado.resetCrosshairs).toHaveBeenCalled()
    expect(estado.viewports.axial.resets.at(-1)).toEqual({ resetPan: true, resetZoom: true, resetToCenter: true, resetRotation: true })
    expect(estado.viewports.tresD.resets).toHaveLength(0)
    cena.restaurarZoom()
    expect(estado.viewports.tresD.resets.at(-1)).toEqual({ resetPan: true, resetZoom: true })
    // redimensionar com quadro escondido nao quebra
    expect(() => cena.redimensionar()).not.toThrow()
  })

  // RDX-154: com o 3D junto, os cortes so apareciam no tamanho novo quando ele terminava
  it('redimensionar: os planos sao desenhados primeiro, e o 3D no quadro seguinte, com as marcas dele escondidas', async () => {
    vi.useFakeTimers()
    const Motor = RenderingEngineDosTestes.prototype as unknown as { resize: () => void; renderViewports: (ids: string[]) => void }
    const resize = vi.spyOn(Motor, 'resize').mockImplementation(() => undefined)
    const desenhar = vi.spyOn(Motor, 'renderViewports').mockImplementation(() => undefined)
    try {
      const { cena, els } = await abrirCena()
      const telas = (['axial', 'coronal', 'tresD'] as const).map((p) => {
        const tela = Object.assign(document.createElement('canvas'), { className: 'cornerstone-canvas', width: 100, height: 100 })
        // o coronal esta escondido neste layout: tamanho zero
        Object.defineProperties(tela, { clientWidth: { get: () => (p === 'coronal' ? 0 : 200) }, clientHeight: { get: () => (p === 'coronal' ? 0 : 100) } })
        els[p].append(tela)
        return tela
      })
      // como no motor de verdade: mudar de tamanho mexe na camera do 3D, e ela pede o desenho
      const tresD = estado.viewports.tresD as unknown as { render: () => void }
      const no3d = vi.fn()
      tresD.render = no3d
      resize.mockImplementation(() => tresD.render())
      desenhar.mockClear()
      cena.redimensionar()
      expect(desenhar.mock.calls).toEqual([[['axial']]])
      telas[0].width = 200 // o motor desenhou o axial
      vi.advanceTimersByTime(17)
      expect(no3d).not.toHaveBeenCalled()
      expect(els.axial.hasAttribute('data-ajustando')).toBe(false)
      expect(els.tresD.hasAttribute('data-ajustando')).toBe(true)
      vi.advanceTimersByTime(17)
      expect(no3d).toHaveBeenCalledTimes(1)
      telas[2].width = 200
      vi.advanceTimersByTime(17)
      expect(els.tresD.hasAttribute('data-ajustando')).toBe(false)
      tresD.render()
      expect(no3d).toHaveBeenCalledTimes(2) // solto de novo
      cena.fechar()
    } finally {
      resize.mockRestore()
      desenhar.mockRestore()
      vi.useRealTimers()
    }
  })

  // revisao do PR 736: o 3D seguro nao pode sair no tamanho errado, nem escapar da medicao da placa
  it('redimensionar: 3D desenhado no tamanho do meio pede outro ajuste (3 vezes, no maximo); 3D que cresceu e medido de novo', async () => {
    const Motor = RenderingEngineDosTestes.prototype as unknown as { resize: () => void }
    const resize = vi.spyOn(Motor, 'resize').mockImplementation(() => undefined)
    placa.ms = () => null // sem medida: o 3D fica leve
    try {
      const { cena, els } = await abrirCena()
      await volumeCompleto()
      expect(estado.viewports.tresD.amostragem).toBe(4)
      const tela = (p: 'axial' | 'tresD') => {
        const c = Object.assign(document.createElement('canvas'), { className: 'cornerstone-canvas', width: 100, height: 100 })
        Object.defineProperties(c, { clientWidth: { get: () => 200 }, clientHeight: { get: () => 100 } })
        els[p].append(c)
        return c
      }
      const [axial, tresD] = [tela('axial'), tela('tresD')]
      resize.mockClear()
      cena.redimensionar()
      axial.width = 200
      vi.runAllTimers() // o 3D nunca acerta: para de insistir
      expect(resize).toHaveBeenCalledTimes(4)
      expect(els.tresD.hasAttribute('data-ajustando')).toBe(false)
      // agora ele so ganha o tamanho novo quando e solto e desenhado
      placa.ms = () => 0
      axial.width = 100
      const vp = estado.viewports.tresD as unknown as { render: () => void; canvas: { width: number } }
      vp.render = () => { tresD.width = 200; vp.canvas.width = 4096 }
      resize.mockImplementation(() => vp.render())
      cena.redimensionar()
      expect(tresD.width).toBe(100)
      axial.width = 200
      vi.runAllTimers()
      expect(tresD.width).toBe(200)
      await volumeCompleto()
      expect(estado.viewports.tresD.amostragem).toBe(1)
      cena.fechar()
    } finally {
      resize.mockRestore()
      placa.ms = () => 0
    }
  })

  // RDX-066: com um desenho agendado o motor descarta o pedido, e os seguintes nao fazem mais nada
  it('redimensionar espera o motor sem limite de tempo, com as marcas escondidas, e pede uma vez so', async () => {
    vi.useFakeTimers()
    try {
      const { cena, els } = await abrirCena()
      const vp = estado.viewports.sagital as unknown as { viewportStatus?: string }
      const pedidos = () => estado.resize
      const tela = Object.assign(document.createElement('canvas'), { className: 'cornerstone-canvas', width: 100, height: 100 })
      let largura = 200 // o quadro cresceu; a imagem ainda tem 100
      Object.defineProperties(tela, { clientWidth: { get: () => largura }, clientHeight: { get: () => 100 } })
      els.axial.append(tela)
      vp.viewportStatus = 'needsRender'
      const antes = pedidos()
      cena.redimensionar()
      vi.advanceTimersByTime(20_000) // maquina lenta: bem mais que os 2 s de antes
      expect(pedidos()).toBe(antes)
      expect(els.axial.hasAttribute('data-ajustando')).toBe(true)
      expect(els.coronal.hasAttribute('data-ajustando')).toBe(false) // este nao mudou de tamanho
      vp.viewportStatus = 'rendered'
      vi.advanceTimersByTime(300)
      expect(pedidos()).toBe(antes + 1)
      expect(els.axial.hasAttribute('data-ajustando')).toBe(false)
      vi.advanceTimersByTime(5_000)
      expect(pedidos()).toBe(antes + 1)
      // motor livre: some do mesmo jeito, so ate o desenho
      cena.redimensionar()
      expect(els.axial.hasAttribute('data-ajustando')).toBe(true)
      vi.advanceTimersByTime(50)
      expect(els.axial.hasAttribute('data-ajustando')).toBe(false)
      // nada mudou de tamanho: nada pisca
      largura = 100
      cena.redimensionar()
      expect(els.axial.hasAttribute('data-ajustando')).toBe(false)
      vi.advanceTimersByTime(50)
      largura = 200
      const total = pedidos()
      // a placa de video parou no meio da espera: nao ha desenho a esperar, nada fica escondido
      const parada = await abrirCena()
      parada.els.axial.append(tela)
      const vpParada = estado.viewports.sagital as unknown as { viewportStatus?: string }
      vpParada.viewportStatus = 'needsRender'
      parada.cena.redimensionar()
      expect(parada.els.axial.hasAttribute('data-ajustando')).toBe(true)
      estado.eventTarget.dispatchEvent(new CustomEvent(E.WEBGL_CONTEXT_LOST, { detail: { renderingEngineId: (parada.cena as unknown as { motorId: string }).motorId } }))
      expect(parada.els.axial.hasAttribute('data-ajustando')).toBe(false)
      vi.advanceTimersByTime(3_000)
      expect(parada.els.axial.hasAttribute('data-ajustando')).toBe(false)
      parada.cena.fechar()
      els.axial.append(tela)
      // fechar no meio da espera: nada fica escondido, e nada e pedido depois
      vp.viewportStatus = 'needsRender'
      cena.redimensionar()
      cena.fechar()
      expect(els.axial.hasAttribute('data-ajustando')).toBe(false)
      vi.advanceTimersByTime(5_000)
      expect(pedidos()).toBe(total)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('janela, inverter, nitidez e espessura', () => {
  it('janela em HU vira faixa na escala do exame; "original" usa a faixa do volume', async () => {
    const { cena, ouvintes } = await abrirCena()
    // antes do volume: sem escala, nada muda
    cena.janela(3000, 900)
    expect(estado.viewports.axial.props.voiRange).toBeUndefined()
    await volumeCompleto()
    cena.janela(3000, 900)
    const voi = estado.viewports.axial.props.voiRange as { lower: number; upper: number }
    expect(voi.upper).toBeGreaterThan(voi.lower)
    cena.janela(null, null)
    const faixa = ouvintes.aoVolume.mock.calls.at(-1)![0].faixa
    expect(estado.viewports.coronal.props.voiRange).toEqual({ lower: faixa[0], upper: faixa[1] })
  })

  it('inverter e nitidez valem nos tres planos', async () => {
    const { cena } = await abrirCena()
    cena.inverter(true)
    cena.nitidez(0.4)
    for (const p of ['axial', 'sagital', 'coronal']) {
      expect(estado.viewports[p].props.invert).toBe(true)
      expect(estado.viewports[p].props.sharpening).toBe(0.4)
      // suavizar (13/12/2026): usa interpolationType (1 = linear/suave, 0 = nearest/cru)
      cena.suavizar(0.5)
      expect(estado.viewports[p].props.interpolationType).toBe(1)
      cena.suavizar(0)
      expect(estado.viewports[p].props.interpolationType).toBe(0)
    }
    expect(estado.viewports.tresD.props.invert).toBeUndefined()
  })

  it('espessura: fino = resolucao original; espesso no modo escolhido', async () => {
    const { cena } = await abrirCena()
    await volumeCompleto()
    cena.espessura(5, 'mip')
    expect(estado.viewports.axial).toMatchObject({ blend: BM.MAXIMUM_INTENSITY_BLEND, slab: 5 })
    cena.espessura(5, 'minip')
    expect(estado.viewports.sagital.blend).toBe(BM.MINIMUM_INTENSITY_BLEND)
    cena.espessura(2, 'media')
    expect(estado.viewports.coronal).toMatchObject({ blend: BM.AVERAGE_INTENSITY_BLEND, slab: 2 })
    // menor ou igual ao voxel (0,3 mm) = corte fino
    cena.espessura(0.3, 'mip')
    expect(estado.viewports.axial).toMatchObject({ blend: BM.COMPOSITE, slab: 0 })
    cena.espessura(0, 'mip')
    expect(estado.viewports.axial.blend).toBe(BM.COMPOSITE)
  })
})

describe('3D so osso', () => {
  it('limiar manual em HU, volta ao automatico; sem escala = sem limiar', async () => {
    const { cena } = await abrirCena()
    expect(cena.limiarAtualHu()).toBeNull()
    await volumeCompleto()
    const auto = cena.limiarAtualHu()
    cena.limiar3d(800)
    expect(cena.limiarAtualHu()).toBe(800)
    const primeiro = estado.viewports.tresD.opac[1][0]
    cena.limiar3d(1200)
    expect(estado.viewports.tresD.opac[1][0]).toBeGreaterThan(primeiro)
    cena.limiar3d(null)
    expect(cena.limiarAtualHu()).toBe(auto)
    // ator 3D ainda nao montado: nao quebra
    estado.falhaAtor = true
    expect(() => cena.limiar3d(500)).not.toThrow()
  })
})

describe('girar as linhas sem arrastar (01/12/2026)', () => {
  it('formula de Rodrigues: 90 graus em volta de z leva x em y', () => {
    const v = girar([1, 0, 0], [0, 0, 1], Math.PI / 2)
    expect(v[0]).toBeCloseTo(0)
    expect(v[1]).toBeCloseTo(1)
    expect(v[2]).toBeCloseTo(0)
  })

  it('gira os OUTROS planos em volta da perpendicular do plano ativo; a inclinacao acompanha', async () => {
    const { cena, ouvintes, els } = await abrirCena()
    expect(cena.inclinacao('axial')).toBe(0)
    estado.centroLinhas = [1, 2, 3] // RDX-203: o centro guardado pelo motor pode ser antigo; nao vale
    cena.girarLinhas('axial', 30)
    // o axial nao muda; sagital e coronal giram 30 graus em volta de (0,0,-1)
    expect(estado.viewports.axial.camera).toBeNull()
    const sag = estado.viewports.sagital.camera as Record<string, number[]>
    expect(sag.viewPlaneNormal[0]).toBeCloseTo(Math.cos(Math.PI / 6))
    expect(sag.viewPlaneNormal[1]).toBeCloseTo(-Math.sin(Math.PI / 6))
    sag.focalPoint.forEach((x, i) => expect(x).toBeCloseTo([10, 20, 30][i])) // o centro do giro e o cruzamento
    expect(sag.position[0]).toBeCloseTo(10 + 100 * Math.cos(Math.PI / 6))
    expect(estado.viewports.coronal.camera).not.toBeNull()
    expect(cena.inclinacao('axial')).toBe(30)
    cena.girarLinhas('axial', -12.5)
    expect(cena.inclinacao('axial')).toBe(17.5)
    // a camera de um plano mudou: os tres quadros recebem a inclinacao nova
    ouvintes.aoQuadro.mockClear()
    els.sagital.dispatchEvent(new Event(E.CAMERA_MODIFIED))
    expect(ouvintes.aoQuadro.mock.calls.map((c) => c[0]).sort()).toEqual(['axial', 'coronal', 'sagital'])
    expect(ouvintes.aoQuadro.mock.calls.find((c) => c[0] === 'axial')![1].inclinacao).toBe(17.5)
    // angulo invalido ou zero: nada
    estado.viewports.sagital.camera = null
    cena.girarLinhas('axial', 0)
    cena.girarLinhas('axial', Number.NaN)
    expect(estado.viewports.sagital.camera).toBeNull()
    cena.girarLinhas('coronal', 10)
    expect(estado.viewports.sagital.camera).not.toBeNull()
  })

  it('inclinacao sem referencia (plano paralelo, cena fechada) = null; 3D nao tem', async () => {
    const { cena, ouvintes } = await abrirCena()
    vi.runAllTimers()
    expect(ouvintes.aoQuadro.mock.calls.find((c) => c[0] === 'tresD')![1].inclinacao).toBeNull()
    // sagital com a mesma perpendicular do coronal: nao da para medir
    estado.viewports.sagital.camera = { viewPlaneNormal: [0, 0.70710678, 0.70710678] }
    expect(cena.inclinacao('coronal')).toBeNull()
    cena.fechar()
    expect(cena.inclinacao('axial')).toBeNull()
    expect(() => cena.girarLinhas('axial', 5)).not.toThrow()
  })
})

describe('controles no proprio quadro (01/12/2026)', () => {
  it('zoom em passos com limites', async () => {
    const { cena } = await abrirCena()
    cena.zoomPasso('axial', 2)
    expect(estado.viewports.axial.zoom).toBe(3)
    cena.zoomPasso('axial', 100)
    expect(estado.viewports.axial.zoom).toBe(40)
    cena.zoomPasso('axial', 0.0001)
    expect(estado.viewports.axial.zoom).toBe(0.1)
    cena.zoomPasso('axial', 0) // fator invalido: nada
    expect(estado.viewports.axial.zoom).toBe(0.1)
  })

  it('mover: a imagem acompanha o mouse (a camera anda ao contrario)', async () => {
    const { cena } = await abrirCena()
    cena.moverArrastando('axial', 20, -10) // canvasToWorld do falso: pixel / 10
    expect(estado.viewports.axial.camera).toEqual({ focalPoint: [8, 21, 30], position: [8, 21, -70] })
    estado.viewports.sagital.camera = null
    cena.moverArrastando('sagital', 0, 0)
    expect(estado.viewports.sagital.camera).toBeNull()
  })

  it('brilho e contraste arrastando: lados = largura, cima = mais claro; 3D e sem janela nao mudam', async () => {
    const { cena } = await abrirCena()
    cena.janelaArrastando('axial', 10, 0) // sem volume: sem faixa
    expect(estado.viewports.axial.props.voiRange).toBeUndefined()
    await volumeCompleto()
    cena.janela(null, null)
    const antes = { ...(estado.viewports.axial.props.voiRange as { lower: number; upper: number }) }
    cena.janelaArrastando('axial', 60, 0)
    const larga = estado.viewports.axial.props.voiRange as { lower: number; upper: number }
    expect(larga.upper - larga.lower).toBeGreaterThan(antes.upper - antes.lower)
    expect((larga.upper + larga.lower) / 2).toBeCloseTo((antes.upper + antes.lower) / 2)
    cena.janelaArrastando('axial', 0, -30) // para cima: o centro desce (imagem mais clara)
    const clara = estado.viewports.axial.props.voiRange as { lower: number; upper: number }
    expect((clara.upper + clara.lower) / 2).toBeLessThan((larga.upper + larga.lower) / 2)
    cena.janelaArrastando('axial', -1e9, 0) // nunca largura zero
    const minima = estado.viewports.axial.props.voiRange as { lower: number; upper: number }
    expect(minima.upper - minima.lower).toBe(1)
    cena.janelaArrastando('tresD', 50, 50)
    expect(estado.viewports.tresD.props.voiRange).toBeUndefined()
  })
})

describe('3D avancado (etapa 1c)', () => {
  it('predefinicoes: dentes acima do osso, pele, vias aereas e MIP (sem sombra, mapa de maxima intensidade)', async () => {
    const { cena } = await abrirCena()
    await volumeCompleto()
    const tres = estado.viewports.tresD
    const osso = cena.limiarAtualHu()!
    expect(cena.predefinicaoAtual()).toBe('osso')
    cena.predefinicao3d('dentes')
    expect(cena.limiarAtualHu()!).toBeGreaterThan(osso)
    cena.predefinicao3d('pele')
    expect(cena.limiarAtualHu()).toBe(-500)
    cena.predefinicao3d('viasAereas')
    expect(cena.limiarAtualHu()).toBe(-450)
    expect(tres.opac[0][1]).toBeGreaterThan(0) // o ar aparece
    expect(tres.mapper.blend).toBe(0)
    cena.predefinicao3d('mip')
    expect(tres.mapper.blend).toBe(1)
    expect(tres.sombra).toBe(false)
    cena.limiar3d(900)
    expect(cena.limiarAtualHu()).toBe(900)
    cena.predefinicao3d('osso') // trocar volta o limiar ao automatico
    expect(cena.limiarAtualHu()).toBe(osso)
    expect(tres.mapper.blend).toBe(0)
    expect(tres.sombra).toBe(true)
  })

  it('recorte: seis planos, reaplicados quando a camera do 3D gira; sem recorte = nenhum plano', async () => {
    const { cena, els } = await abrirCena()
    await volumeCompleto()
    const tres = estado.viewports.tresD
    expect(tres.mapper.planos).toEqual([])
    const r = cena.recorte3d({ x: [0.5, 0.2], y: [0, 1], z: [0, 1] })
    expect(r.x).toEqual([0.2, 0.5])
    expect(tres.mapper.planos).toHaveLength(6)
    expect(tres.mapper.planos[0]).toEqual({ origem: [4, 20, 4], normal: [1, 0, 0] })
    // o motor mexe nos planos ao girar a camera: a cena poe a caixa de novo
    tres.mapper.planos = []
    els.tresD.dispatchEvent(new Event(E.CAMERA_MODIFIED))
    expect(tres.mapper.planos).toHaveLength(6)
    cena.recorte3d({ x: [0, 1], y: [0, 1], z: [0, 1] })
    expect(tres.mapper.planos).toEqual([])
    els.tresD.dispatchEvent(new Event(E.CAMERA_MODIFIED))
    expect(tres.mapper.planos).toEqual([])
    expect(cena.eixos3d()).toEqual({ x: ['D', 'E'], y: ['A', 'P'], z: ['I', 'S'] })
    expect(cena.eixos3d('en')!.x).toEqual(['R', 'L'])
    estado.semDados3d = true
    expect(cena.eixos3d()).toBeNull()
    expect(() => cena.recorte3d({ x: [0.1, 0.9], y: [0, 1], z: [0, 1] })).not.toThrow()
  })

  it('3D so do trecho Inicio-Fim (05/12/2026): 2 planos, somados a caixa; lista vazia volta ao 3D inteiro', async () => {
    const { cena, els } = await abrirCena()
    await volumeCompleto()
    const tres = estado.viewports.tresD
    const trecho = [{ origem: [0, 0, 12], normal: [0, 0, -1] }, { origem: [0, 0, 9], normal: [0, 0, 1] }]
    expect(cena.faixa3d(trecho)).toBe(true)
    expect(tres.mapper.planos).toEqual(trecho)
    // com a caixa de recorte: os dois valem (2 + 6 planos), inclusive depois de girar a camera
    cena.recorte3d({ x: [0.2, 0.5], y: [0, 1], z: [0, 1] })
    expect(tres.mapper.planos).toHaveLength(8)
    tres.mapper.planos = []
    els.tresD.dispatchEvent(new Event(E.CAMERA_MODIFIED))
    expect(tres.mapper.planos).toHaveLength(8)
    cena.recorte3d({ x: [0, 1], y: [0, 1], z: [0, 1] })
    expect(tres.mapper.planos).toEqual(trecho)
    expect(cena.faixa3d([])).toBe(false)
    expect(tres.mapper.planos).toEqual([])
  })

  it('remover a caixa (Documento Mestre 4.6): copia so para o 3D com o interior apagado; manter volta ao normal', async () => {
    const { cena } = await abrirCena()
    await volumeCompleto()
    const tres = estado.viewports.tresD
    cena.recorte3d({ x: [0.2, 0.5], y: [0, 1], z: [0, 1] }, 'remover')
    expect(tres.visivel).toBe(false)
    expect(tres.mapper.planos).toEqual([])
    expect(tres.extras).toHaveLength(1)
    expect(tres.extras[0].uid).toMatch(/sem-caixa$/)
    const dados = (tres.extras[0].actor as { getMapper: () => { getInputData: () => { getPointData: () => { getScalars: () => { getData: () => Float32Array } }; getDimensions: () => number[] } } })
      .getMapper().getInputData()
    expect(dados.getDimensions()).toEqual([11, 21, 5])
    const v = dados.getPointData().getScalars().getData()
    // x de 2 a 5 (20% a 50% de 10) apagado com o menor valor (1); fora da caixa intacto
    expect(v[2]).toBe(1)
    expect(v[5]).toBe(1)
    expect(v[1]).toBe(2)
    expect(v[6]).toBe(7)
    // o volume original nao muda (a copia e so do 3D)
    expect(tres.mapper.getInputData()!.get().voxelManager.getCompleteScalarDataArray()[2]).toBe(3)
    // trocar para manter: some a copia, volta o principal com os seis planos
    cena.recorte3d({ x: [0.2, 0.5], y: [0, 1], z: [0, 1] }, 'manter')
    expect(tres.extras).toHaveLength(0)
    expect(tres.visivel).toBe(true)
    expect(tres.mapper.planos).toHaveLength(6)
    cena.recorte3d({ x: [0, 1], y: [0, 1], z: [0, 1] }, 'remover')
    expect(tres.extras).toHaveLength(0) // sem caixa: nada a remover
  })

  it('o 3D comeca leve e so fica fino ate onde a placa aguenta (RDX-111)', async () => {
    const usadas: number[] = []
    const comPlaca = async (msNaTotal: number) => {
      usadas.length = 0
      placa.ms = (a) => { usadas.push(a); return msNaTotal / a }
      const r = await abrirCena()
      await volumeCompleto()
      return r
    }
    try {
      const boa = await comPlaca(200)
      expect(usadas[0]).toBe(4) // o primeiro desenho nunca e o pesado
      expect(estado.viewports.tresD.amostragem).toBe(1)
      expect(boa.ouvintes.ao3dDetalhe.mock.calls.flat()).toEqual(['melhorando', 'total'])
      boa.cena.fechar()
      // a qualidade total levaria 4 s; o passo seguinte, 2 s: nem tenta
      const fraca = await comPlaca(4000)
      expect(estado.viewports.tresD.amostragem).toBe(4)
      expect(fraca.ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('simples')
      await fraca.cena.detalheDo3dPronto() // parar antes tambem libera a foto
      fraca.cena.qualidade3d(false) // a pessoa pediu a qualidade total
      expect(estado.viewports.tresD.amostragem).toBe(1)
      expect(fraca.ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('total')
      fraca.cena.fechar()
      // sem conseguir medir, fica leve e avisa
      placa.ms = () => null
      const cega = await abrirCena()
      await volumeCompleto()
      expect(estado.viewports.tresD.amostragem).toBe(4)
      expect(cega.ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('simples')
      // quadro bem maior: mede de novo; do mesmo tamanho, nao
      placa.ms = () => 0
      const resize = vi.spyOn(RenderingEngineDosTestes.prototype as unknown as { resize: () => void }, 'resize').mockImplementation(() => undefined)
      cega.cena.redimensionar()
      vi.runAllTimers()
      expect(estado.viewports.tresD.amostragem).toBe(4)
      estado.viewports.tresD.canvas.width *= 2
      cega.cena.redimensionar()
      vi.runAllTimers()
      await volumeCompleto()
      expect(estado.viewports.tresD.amostragem).toBe(1)
      resize.mockRestore()
      cega.cena.fechar()
    } finally {
      placa.ms = () => 0
    }
  })

  // revisao do PR 771: o detalhe ganho no quadro pequeno ia inteiro para o primeiro desenho no grande
  it.each([['e o motor mede o quadro que cresceu', false], ['e o quadro volta ao tamanho de antes no meio', true]])('RDX-125: placa fraca, 3D encolhe e cresce: o 1o desenho no tamanho maior e leve (%s)', async (_n, desiste) => {
    const Motor = RenderingEngineDosTestes.prototype as unknown as { resize: () => void }
    const resize = vi.spyOn(Motor, 'resize').mockImplementation(() => undefined)
    // 2 s na qualidade total com 400 pontos de largura; metade disso com 200
    placa.ms = (a) => (estado.viewports.tresD.canvas.width * 5) / a
    try {
      const { cena, els, ouvintes } = await abrirCena()
      const vp = estado.viewports.tresD as unknown as { render: () => void; amostragem: number; canvas: { width: number; height: number } }
      let largura = 400
      const tela = Object.assign(document.createElement('canvas'), { className: 'cornerstone-canvas', width: 400, height: 100 })
      Object.defineProperties(tela, { clientWidth: { get: () => largura }, clientHeight: { get: () => 100 } })
      Object.defineProperties(els.tresD, { clientWidth: { get: () => largura }, clientHeight: { get: () => 100 } })
      els.tresD.append(tela)
      Object.assign(vp.canvas, { width: 400, height: 100 })
      await volumeCompleto()
      expect(ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('simples')
      const desenhos: [number, number][] = []
      vp.render = () => { tela.width = largura; vp.canvas.width = largura; desenhos.push([largura, vp.amostragem]) }
      resize.mockImplementation(() => vp.render())
      const mudar = async (l: number) => { largura = l; cena.redimensionar(); vi.runAllTimers(); await volumeCompleto() }
      await mudar(200)
      expect([vp.amostragem, ouvintes.ao3dDetalhe.mock.calls.at(-1)![0]]).toEqual([1, 'total'])
      desenhos.length = 0
      if (desiste) {
        largura = 400
        cena.redimensionar()
        await mudar(200)
        expect(desenhos.filter(([l, a]) => l === 400 && a < 4)).toEqual([])
        // nao cresceu, afinal: o detalhe volta, em vez de ficar leve dizendo que esta total
        expect([vp.amostragem, ouvintes.ao3dDetalhe.mock.calls.at(-1)![0]]).toEqual([1, 'total'])
      } else {
        await mudar(400)
        expect(desenhos[0]).toEqual([400, 4])
        expect(ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('simples')
      }
      cena.fechar()
    } finally {
      resize.mockRestore()
      placa.ms = () => 0
    }
  })

  it('RDX-125: quadro 3D bem menor pesa menos: o que ficou simples ganha a qualidade total; a foto espera o detalhe que recomecou', async () => {
    const resize = vi.spyOn(RenderingEngineDosTestes.prototype as unknown as { resize: () => void }, 'resize').mockImplementation(() => undefined)
    try {
      placa.ms = (a) => 4000 / a
      const { cena, ouvintes } = await abrirCena()
      await volumeCompleto()
      const tres = estado.viewports.tresD
      expect(ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('simples')
      const largura = tres.canvas.width
      tres.canvas.width = 0 // escondido: nada a medir
      cena.redimensionar()
      vi.runAllTimers()
      await volumeCompleto()
      expect(ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('simples')
      placa.ms = () => 10
      tres.canvas.width = largura / 2
      cena.redimensionar()
      vi.runAllTimers()
      let naFoto: number | null = null
      void cena.detalheDo3dPronto().then(() => { naFoto = tres.amostragem })
      // o quadro cresce no meio da espera: o detalhe recomeca, e a foto espera de novo
      tres.canvas.width = largura * 2
      cena.redimensionar()
      vi.advanceTimersByTime(1000) // sem chegar aos 15 s em que a foto desiste de esperar
      await volumeCompleto()
      expect(naFoto).toBe(1) // e nao com o detalhe pela metade
      expect(tres.amostragem).toBe(1)
      expect(ouvintes.ao3dDetalhe).toHaveBeenLastCalledWith('total')
      cena.fechar()
    } finally {
      resize.mockRestore()
      placa.ms = () => 0
    }
  })

  it('vistas rapidas, 3D fino e sem 3D (cena fechada) nao quebra', async () => {
    const { cena } = await abrirCena()
    // 3D fino antes do volume chegar: fica guardado e vale quando o 3D recebe o volume
    cena.qualidade3d(true)
    expect(estado.viewports.tresD.amostragem).not.toBe(0.5)
    await volumeCompleto()
    expect(estado.viewports.tresD.amostragem).toBe(0.5)
    cena.qualidade3d(false)
    const tres = estado.viewports.tresD
    cena.vista3d('direita')
    expect(tres.camera).toMatchObject({ viewPlaneNormal: [-1, 0, 0], viewUp: [0, 0, 1], focalPoint: [10.1234567, 20, 30] })
    expect((tres.camera!.position as number[])[0]).toBeCloseTo(10.1234567 - 100)
    expect(tres.resets.at(-1)).toEqual({ resetPan: true, resetZoom: true, resetToCenter: true })
    cena.vista3d('cima')
    expect(tres.camera).toMatchObject({ viewPlaneNormal: [0, 0, 1], viewUp: [0, -1, 0] })
    cena.qualidade3d(true)
    expect(tres.amostragem).toBe(0.5)
    cena.qualidade3d(false)
    expect(tres.amostragem).toBe(1)
    cena.fechar()
    expect(() => { cena.vista3d('frente'); cena.qualidade3d(true); cena.predefinicao3d('dentes') }).not.toThrow()
    expect(cena.eixos3d()).toBeNull()
  })

  // 05/12/2026 (Documento Mestre 5.3): estrutura pintada dentro do 3D
  it('poe, troca e tira a superficie da estrutura pintada no 3D; cena fechada nao quebra', async () => {
    const { cena } = await abrirCena()
    const tres = estado.viewports.tresD
    const ator1 = { nome: 'superficie 1' }
    const ator2 = { nome: 'superficie 2' }
    expect(cena.mostrarAtor3d('estrutura-pintada-dente 11', ator1)).toBe(true)
    expect(tres.extras).toEqual([{ uid: 'estrutura-pintada-dente 11', actor: ator1 }])
    cena.mostrarAtor3d('estrutura-pintada-dente 11', ator2) // troca, nao duplica
    expect(tres.extras).toEqual([{ uid: 'estrutura-pintada-dente 11', actor: ator2 }])
    cena.tirarAtor3d('estrutura-pintada-dente 11')
    expect(tres.extras).toEqual([])
    cena.fechar()
    expect(cena.mostrarAtor3d('x', ator1)).toBe(false)
    expect(() => cena.tirarAtor3d('x')).not.toThrow()
  })
})

describe('panoramica: tracar a arcada no axial (04/12/2026)', () => {
  it('cada clique no axial vira ponto (coluna e linha da serie); o clique nao chega as ferramentas', async () => {
    const { cena, els } = await abrirCena()
    // indice = mundo * 2 (o falso: canvasToWorld = pixel / 10)
    estado.volume = { ...volumeSintetico(), imageData: { worldToIndex: (m: number[]) => [m[0] * 2, m[1] * 2, 3] } } as never
    vi.spyOn(els.axial, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0 } as DOMRect)
    const ferramentas = vi.fn()
    els.axial.addEventListener('mousedown', ferramentas)
    const pontos: unknown[] = []
    cena.tracarArcada((mundo, px) => pontos.push({ mundo, px }))
    els.axial.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 30, clientY: 40, bubbles: true }))
    expect(pontos).toEqual([{ mundo: [3, 4, 5], px: [6, 8] }])
    expect(ferramentas).not.toHaveBeenCalled()
    const pd = new Event('pointerdown', { bubbles: true }) as Event & { button: number }
    Object.defineProperty(pd, 'button', { value: 0 })
    const outro = vi.fn()
    els.axial.addEventListener('pointerdown', outro)
    els.axial.dispatchEvent(pd)
    expect(outro).not.toHaveBeenCalled()
    // botao direito (janela) e clique fora da imagem: nao viram ponto
    els.axial.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: 30, clientY: 40 }))
    els.axial.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 300, clientY: 40 }))
    expect(pontos).toHaveLength(1)
    // desligar: o clique volta para as ferramentas
    cena.tracarArcada(null)
    els.axial.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 30, clientY: 40 }))
    expect(pontos).toHaveLength(1)
    // as ferramentas so receberam o botao direito (janela) e o clique depois de desligar
    expect(ferramentas).toHaveBeenCalledTimes(2)
    // sem dados do volume: ignora
    cena.tracarArcada((m, px) => pontos.push(px))
    estado.volume = volumeSintetico()
    els.axial.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 30, clientY: 40 }))
    expect(pontos).toHaveLength(1)
    cena.fechar() // fechar tambem desliga
  })

  it('perfil de densidade (05/12/2026): amostra a distancia no quadro dela, em HU', async () => {
    const { cena } = await abrirCena()
    await volumeCompleto()
    const vp = estado.viewports.sagital as unknown as Record<string, unknown>
    vp.getIntensityFromWorld = (m: number[]) => (m[0] < 5 ? 1000 : 2000)
    estado.anotacoes = [
      { annotationUID: 'd', metadata: { toolName: 'Length', viewportId: 'sagital' }, data: { handles: { points: [[0, 0, 0], [10, 0, 0]] } } },
      { annotationUID: 'a', metadata: { toolName: 'Angle', viewportId: 'axial' }, data: {} },
    ]
    const perfil = cena.perfilDaMedida('d', 11)!
    expect(perfil.comprimentoMm).toBe(10)
    expect(perfil.pontos).toHaveLength(11)
    expect(perfil.pontos[0].mm).toBe(0)
    expect(perfil.pontos[10].mm).toBe(10)
    expect(perfil.pontos[0].hu).not.toBe(perfil.pontos[10].hu) // convertido pela escala do exame
    expect(cena.perfilDaMedida('a')).toBeNull() // so distancia
    expect(cena.perfilDaMedida('zzz')).toBeNull()
  })

  it('aula guiada (05/12/2026): cruzamento das linhas, ir para um ponto e clique que vira ponto', async () => {
    const { cena, els } = await abrirCena()
    // planos com focos diferentes: o cruzamento e o ponto comum aos tres
    const ax = estado.viewports.axial as unknown as { camera?: Record<string, unknown> }
    const sg = estado.viewports.sagital as unknown as { camera?: Record<string, unknown> }
    const co = estado.viewports.coronal as unknown as { camera?: Record<string, unknown> }
    ax.camera = { viewPlaneNormal: [0, 0, -1], focalPoint: [99, 99, 30], position: [99, 99, -70] }
    sg.camera = { viewPlaneNormal: [1, 0, 0], focalPoint: [10, 50, 50], position: [110, 50, 50] }
    co.camera = { viewPlaneNormal: [0, 1, 0], focalPoint: [0, 20, 0], position: [0, -80, 0] }
    const c = cena.centroDasLinhas()!
    expect(c.map((v) => Math.round(v * 1000) / 1000)).toEqual([10, 20, 30])
    // ir para: os 3 focos vao ao ponto e a camera anda junto
    cena.irPara([1, 2, 3])
    expect(ax.camera).toMatchObject({ focalPoint: [1, 2, 3], position: [1, 2, -97] })
    expect(sg.camera).toMatchObject({ focalPoint: [1, 2, 3], position: [101, 2, 3] })
    cena.irPara([Number.NaN, 0, 0]) // ponto invalido: nada muda
    expect(ax.camera).toMatchObject({ focalPoint: [1, 2, 3] })
    // clique nos quadros de plano vira ponto (antes das ferramentas)
    const ferramentas = vi.fn()
    els.sagital.addEventListener('mousedown', ferramentas)
    const pontos: unknown[] = []
    cena.capturarClique((mundo, plano) => pontos.push({ mundo, plano }))
    els.sagital.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 30, clientY: 40, bubbles: true }))
    expect(pontos).toEqual([{ mundo: [3, 4, 5], plano: 'sagital' }])
    expect(ferramentas).not.toHaveBeenCalled()
    cena.capturarClique(null)
    els.sagital.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 30, clientY: 40 }))
    expect(pontos).toHaveLength(1)
    expect(ferramentas).toHaveBeenCalledTimes(1)
  })

  it('onde um ponto aparece no quadro', async () => {
    const { cena } = await abrirCena()
    const vp = estado.viewports.axial as unknown as Record<string, unknown>
    expect(cena.naTela('axial', [1, 2, 3])).toBeNull() // falso sem worldToCanvas
    vp.worldToCanvas = (m: number[]) => [m[0] * 10, m[1] * 10]
    expect(cena.naTela('axial', [1, 2, 3])).toEqual([10, 20])
    vp.worldToCanvas = () => [Number.NaN, 1]
    expect(cena.naTela('axial', [1, 2, 3])).toBeNull()
    vp.worldToCanvas = () => { throw new Error('fora') }
    expect(cena.naTela('axial', [1, 2, 3])).toBeNull()
  })
})

describe('aquisicao em rotacao do 3D (pasta pessoal)', () => {
  it('gira a camera a cada foto, reduz para 1024 px e volta para a frente', async () => {
    const { cena } = await abrirCena()
    // antes do volume chegar o 3D esta vazio: nao tira fotos
    await expect(cena.capturarRotacoes([{ direcao: 'frente', graus: 0 }])).rejects.toThrow('3D ainda não está pronto')
    await volumeCompleto()
    const tres = estado.viewports.tresD
    tres.camera = { focalPoint: [0, 0, 0], position: [0, 0, 100], viewUp: [0, 1, 0] }
    const cameras: Record<string, unknown>[] = []
    const setCamera = tres.setCamera
    tres.setCamera = (c: Record<string, unknown>) => { cameras.push(c); setCamera(c) }
    const tamanhos: number[][] = []
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      tamanhos.push([this.width, this.height])
      return { drawImage: vi.fn() } as never
    })
    const blob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback) => cb(new Blob(['png'], { type: 'image/png' })))
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => { f(0); return 0 })
    const progresso = vi.fn()
    const fotos = await cena.capturarRotacoes(
      [{ direcao: 'esquerda', graus: 90 }, { direcao: 'frente', graus: 0 }, { direcao: 'cima', graus: 90 }], progresso)
    expect(fotos).toHaveLength(3)
    expect(fotos[0].type).toBe('image/png')
    expect(progresso.mock.calls).toEqual([[1], [2], [3]])
    expect(tamanhos[0]).toEqual([1024, 768])
    const pos = (i: number) => (cameras[i].position as number[]).map((x) => Math.round(x))
    expect(pos(0)).toEqual([-100, 0, 0])
    expect(cameras[0].viewPlaneNormal).toEqual([-1, 0, expect.closeTo(0, 6)])
    expect(pos(1)).toEqual([0, 0, 100])
    expect(pos(2)).toEqual([0, 100, 0])
    // no fim, a camera volta para onde estava
    expect(cameras.at(-1)).toMatchObject({ position: [0, 0, 100], viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, 1] })

    // canvas sem 2D ou foto vazia: falha, e a camera volta mesmo assim
    ctx.mockReturnValue(null)
    await expect(cena.capturarRotacoes([{ direcao: 'frente', graus: 0 }])).rejects.toThrow('sem canvas 2D')
    ctx.mockReturnValue({ drawImage: vi.fn() } as never)
    blob.mockImplementation((cb: BlobCallback) => cb(null))
    await expect(cena.capturarRotacoes([{ direcao: 'direita', graus: 10 }])).rejects.toThrow('foto vazia')
    expect(cameras.at(-1)).toMatchObject({ position: [0, 0, 100] })
    ctx.mockRestore()
    blob.mockRestore()
    vi.unstubAllGlobals()
    cena.fechar()
    await expect(cena.capturarRotacoes([])).rejects.toThrow('3D ainda não está pronto')
  })
})

// N2-06 (RDX-024): o mesmo numero mostra a mesma imagem na Estacao e no servidor
// (com a imagem desenhada: estacao-real/numeracao.spec.ts)
describe('número do corte', () => {
  afterEach(() => { estado.direcao = undefined })
  const contador = ({ ouvintes, els }: Awaited<ReturnType<typeof abrirCena>>) => (plano: 'axial' | 'sagital') => {
    els[plano].dispatchEvent(new Event(E.CAMERA_MODIFIED))
    return ouvintes.aoQuadro.mock.calls.filter(([p]) => p === plano).at(-1)![1].corte
  }

  it('o motor olha o axial de cima: o número cresce de baixo para cima; no sagital segue o motor', async () => {
    const aberta = await abrirCena()
    const { cena } = aberta
    const numero = contador(aberta)
    vi.runAllTimers()
    const { axial, sagital } = estado.viewports
    axial.corte = 0
    expect(numero('axial')).toBe(128)
    cena.irParaCorte('axial', 1)
    expect([axial.corte, numero('axial')]).toEqual([127, 1])
    cena.irParaCorte('axial', 500) // fora do exame: para no ultimo
    expect([axial.corte, numero('axial')]).toEqual([0, 128])
    cena.irParaCorte('sagital', 41)
    expect([sagital.corte, numero('sagital')]).toEqual([40, 41])
  })

  it('exame gravado com as colunas ao contrário: segue as colunas, como o servidor', async () => {
    estado.direcao = [-1, 0, 0, 0, -1, 0, 0, 0, 1]
    const aberta = await abrirCena()
    const { cena } = aberta
    const numero = contador(aberta)
    vi.runAllTimers()
    cena.irParaCorte('sagital', 41)
    expect([estado.viewports.sagital.corte, numero('sagital')]).toEqual([87, 41])
  })

  it('passagem automática e corte do meio usam o número', async () => {
    const aberta = await abrirCena()
    const { cena } = aberta
    const numero = contador(aberta)
    vi.runAllTimers()
    cena.irParaCorte('axial', 127)
    const vistos = [1, 2, 3].map(() => { cena.avancarCineCorte('axial'); return numero('axial') })
    expect(vistos).toEqual([128, 1, 2])
    cena.irParaCorteCentral('axial')
    expect(numero('axial')).toBe(65)
  })
})

// N2-07 (RDX-031): o ponto do exame, na contagem do servidor, para a Pintura
// (com o motor real: estacao-real/posicao.spec.ts)
describe('posição no exame', () => {
  const volumeAntes = estado.volume
  afterEach(() => { estado.volume = volumeAntes })
  /** voxel de 0,5 mm; o ultimo corte guardado e o mais alto (sobe = 1) ou o mais baixo (-1) */
  const volume = (sobe: 1 | -1) => ({
    dimensions: [100, 100, 80],
    imageData: {
      worldToIndex: (p: number[]) => [p[0] / 0.5, p[1] / 0.5, (p[2] / 0.5) * sobe],
      indexToWorld: (i: number[]) => [i[0] * 0.5, i[1] * 0.5, i[2] * 0.5 * sobe],
    },
  })
  const camera = (plano: string, viewPlaneNormal: number[], focalPoint: number[]) => {
    (estado.viewports[plano] as unknown as { camera: unknown }).camera = { viewPlaneNormal, focalPoint, position: focalPoint }
  }
  const foco = (plano: string) => (estado.viewports[plano] as unknown as { camera: { focalPoint: number[] } }).camera.focalPoint

  it('linhas retas: os mesmos números dos quadros, menos 1', async () => {
    const { cena } = await abrirCena()
    vi.runAllTimers()
    estado.volume = volume(1) as never
    camera('axial', [0, 0, -1], [10, 15, 30])
    camera('sagital', [1, 0, 0], [10, 15, 30])
    camera('coronal', [0, 1, 0], [10, 15, 30])
    cena.irParaCorte('axial', 21)
    cena.irParaCorte('sagital', 34)
    cena.irParaCorte('coronal', 92)
    expect(cena.posicaoNoExame()).toEqual({ coluna: 33, linha: 91, corte: 20 })
  })

  // RDX-075: a mesma regra de _conta_para_frente, no servidor (reconstrucao/fonte.py)
  it.each([
    ['axial', [1, 0, 0], [0, 1, 0], [0, 0, 0.5], true],
    ['axial guardado de cima para baixo', [1, 0, 0], [0, 1, 0], [0, 0, -0.5], false],
    ['inclinado 2 graus', [1, 0, 0], [0, 0.9994, 0.0349], [0, -0.0175, 0.4997], true],
    ['coronal, alto em cima', [1, 0, 0], [0, 0, -1], [0, 0.5, 0], true],
    ['coronal, alto em cima, de tras para a frente', [1, 0, 0], [0, 0, -1], [0, -0.5, 0], false],
    ['coronal, um fio de altura', [1, 0, 0], [0, 0, -1], [0, 0.5, -0.001], true],
  ])('para que lado contar: %s', (_n, linha, coluna, passo, esperado) => {
    expect(contaParaFrente(linha as number[], coluna as number[], passo as number[])).toBe(esperado)
  })

  it.each([[1, 61], [-1, 20]] as const)('corte gravado: o do arquivo quando o quadro segue o exame; nenhum quando o plano e calculado (sentido %i)', async (sobe, esperado) => {
    const { cena } = await abrirCena()
    vi.runAllTimers()
    estado.volume = { ...volume(sobe), direction: [1, 0, 0, 0, 1, 0, 0, 0, sobe] } as never
    const ponto = [10, 15, 60 * 0.5 * sobe]
    camera('axial', [0, 0, -1], ponto)
    expect(cena.corteGravado('axial')).toBe(esperado)
    const g = (2 * Math.PI) / 180 // exame ou linhas inclinados 2 graus
    camera('axial', [0, Math.sin(g), -Math.cos(g)], ponto)
    expect(cena.corteGravado('axial')).toBeNull()
    camera('sagital', [1, 0, 0], ponto)
    expect(cena.corteGravado('sagital')).toBeNull()
    camera('axial', [0, 0, -1], [10, 15, 999]) // fora do exame
    expect(cena.corteGravado('axial')).toBeNull()
  })

  it.each([[1, 60], [-1, 20]] as const)('linhas giradas: o cruzamento vira corte; ida e volta batem (sentido %i)', async (sobe, k) => {
    const { cena } = await abrirCena()
    vi.runAllTimers()
    estado.volume = volume(sobe) as never
    const r = Math.SQRT1_2
    const ponto = [10, 15, k * 0.5 * sobe]
    camera('axial', [0, r, -r], ponto)
    camera('sagital', [1, 0, 0], ponto)
    camera('coronal', [0, r, r], ponto)
    // de baixo para cima: no exame gravado ao contrario, o corte guardado 20 e o 59
    const esperado = { coluna: 20, linha: 30, corte: sobe === 1 ? 60 : 59 }
    expect(cena.posicaoNoExame()).toEqual(esperado)
    cena.irParaPosicao({ coluna: 1, linha: 2, corte: 3 })
    cena.irParaPosicao(esperado)
    for (const p of ['axial', 'sagital', 'coronal']) expect(foco(p)).toEqual(ponto)
  })

  // RDX-040: a imagem do corte no quadro. Voxel nao cubico (0,5 x 0,4 x 1,25 mm) e
  // imagem do servidor: colunas x linhas, com o alto do paciente em cima
  it.each([1, -1] as const)('encaixe do corte: cada voxel cai no lugar dele na imagem do servidor (sentido %i)', async (sobe) => {
    const { cena } = await abrirCena()
    vi.runAllTimers()
    const mundo = (i: number[]) => [i[0] * 0.5 - 7, i[1] * 0.4 + 3, i[2] * 1.25 * sobe + 11]
    estado.volume = { dimensions: [100, 90, 80], imageData: { worldToIndex: (p: number[]) => p, indexToWorld: mundo } } as never
    const planos = {
      axial: { normal: [0, 0, -1], tela: (m: number[]) => [m[0] * 3 + 40, m[1] * 3 - 5] },
      sagital: { normal: [1, 0, 0], tela: (m: number[]) => [m[1] * 2 + 9, 300 - m[2] * 2] },
      coronal: { normal: [0, 1, 0], tela: (m: number[]) => [-m[0] * 2 + 400, 300 - m[2] * 2] }, // espelhado
    }
    const [coluna, linha, guardado] = [12, 70, 9]
    const corte = sobe === 1 ? guardado : 79 - guardado // de baixo para cima
    const naImagem = {
      axial: [(coluna + 0.5) / 100, (linha + 0.5) / 90],
      sagital: [(linha + 0.5) / 90, 1 - (corte + 0.5) / 80],
      coronal: [(coluna + 0.5) / 100, 1 - (corte + 0.5) / 80],
    }
    for (const p of ['axial', 'sagital', 'coronal'] as const) {
      camera(p, planos[p].normal, [0, 0, 0])
      ;(estado.viewports[p] as unknown as { worldToCanvas: unknown }).worldToCanvas = planos[p].tela
      const [x, y] = planos[p].tela(mundo([coluna, linha, guardado]))
      const ponto = noCorte(cena.encaixeDoCorte(p)!, x, y)!
      expect(ponto.x, p).toBeCloseTo(naImagem[p][0], 9)
      expect(ponto.y, p).toBeCloseTo(naImagem[p][1], 9)
    }
    // linhas giradas 2 graus: o quadro nao mostra mais um corte gravado
    camera('sagital', [Math.cos(0.035), Math.sin(0.035), 0], [0, 0, 0])
    expect(cena.encaixeDoCorte('sagital')).toBeNull()
    expect(cena.encaixeDoCorte('axial')).not.toBeNull()
  })

  // RDX-042: a semente em 3D conta os cortes de baixo para cima, como o servidor
  it.each([1, -1] as const)('lerCaixa: cada voxel sai no lugar dele, com o exame gravado nos dois sentidos (%i)', async (sobe) => {
    const { cena } = await abrirCena()
    await volumeCompleto()
    const [colunas, linhas, cortes] = [10, 8, 6]
    // o valor guardado diz de onde o voxel veio: corte (de baixo para cima), linha e coluna
    const guardado = (i: number) => {
      const k = Math.floor(i / 80)
      return (sobe === 1 ? k : cortes - 1 - k) * 10000 + (Math.floor(i / 10) % 8) * 100 + (i % 10)
    }
    estado.volume = {
      dimensions: [colunas, linhas, cortes], spacing: [0.2, 0.3, 0.4], voxelManager: { getAtIndex: guardado },
      imageData: { worldToIndex: (p: number[]) => p, indexToWorld: (i: number[]) => [i[0], i[1], i[2] * sobe] },
    } as never
    expect(cena.tamanhoDoExame()).toEqual({ exame: { colunas, linhas, cortes }, espacamento: [0.2, 0.3, 0.4] })
    const v = cena.lerCaixa({ coluna: 7, linha: 2, corte: 4, colunas: 2, linhas: 1, cortes: 2 })
    expect(Array.from(v!)).toEqual([40207, 40208, 50207, 50208])
  })

  it('sem o exame carregado, não há posição', async () => {
    const { cena } = await abrirCena()
    estado.volume = undefined as never
    expect(cena.posicaoNoExame()).toBeNull()
    expect(() => cena.irParaPosicao({ coluna: 1, linha: 1, corte: 1 })).not.toThrow()
  })
})

describe('quadros, cursor, medidas, foto e fechar', () => {
  it('cada quadro avisa corte, total, zoom e janela em HU', async () => {
    const { ouvintes, els } = await abrirCena()
    vi.runAllTimers()
    expect(ouvintes.aoQuadro).toHaveBeenCalledWith('axial', { corte: 118, total: 128, largura: null, nivel: null, zoom: 1.5, inclinacao: 0 })
    expect(ouvintes.aoQuadro).toHaveBeenCalledWith('tresD', expect.objectContaining({ corte: 0 }))
    await volumeCompleto()
    estado.viewports.axial.props.voiRange = { lower: 0, upper: 0 }
    const escala = ouvintes.aoVolume.mock.calls.at(-1)![0].escala
    // janela de 1000 HU de largura e nivel 40 HU na escala do exame
    estado.viewports.axial.props.voiRange = { lower: escala.b + escala.a * -460, upper: escala.b + escala.a * 540 }
    els.axial.dispatchEvent(new Event(E.VOI_MODIFIED))
    expect(ouvintes.aoQuadro).toHaveBeenLastCalledWith('axial', expect.objectContaining({ largura: 1000, nivel: 40 }))
  })

  it('cursor mostra coordenada e densidade (so com volume carregado, fora do 3D)', async () => {
    const { ouvintes, els } = await abrirCena()
    const mover = (el: HTMLElement, x: number) => el.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: 20 }))
    mover(els.axial, 100)
    expect(ouvintes.aoCursor).not.toHaveBeenCalled()
    await volumeCompleto()
    mover(els.axial, 100)
    expect(ouvintes.aoCursor.mock.calls.at(-1)![0]).toMatch(/^10\.0 · 2\.0 · 5\.0 mm {2}\| {2}1040 \(≈ -?\d+ HU\)$/)
    ouvintes.aoCursor.mockClear()
    mover(els.axial, 900) // fora do volume (NaN)
    mover(els.tresD, 100)
    expect(ouvintes.aoCursor).not.toHaveBeenCalled()
  })

  // revisao do PR 773: o corte do cursor tem de ser o do quadro, nas duas ordens de gravacao
  it.each([['de baixo para cima', 1, 4], ['de cima para baixo', -1, 77]])('RDX-148: sem tamanho de pixel, o cursor diz os cortes que os quadros mostram, e nao mm (gravado %s)', async (_n, sobe, axial) => {
    estado.escalaFisica = false
    estado.volume = { ...volumeSintetico(), dimensions: [100, 90, 80], imageData: { worldToIndex: (m: number[]) => [m[0] * 2, m[1] * 2, 3], indexToWorld: (i: number[]) => [i[0], i[1], i[2] * sobe] } } as never
    const { ouvintes, els } = await abrirCena()
    await volumeCompleto()
    els.axial.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 20 }))
    expect(ouvintes.aoCursor.mock.calls.at(-1)![0]).toMatch(new RegExp(`^21 · 5 px · ${axial}/80 {2}\\| {2}1040`))
  })

  it.each([[false, ' (não calibrado)'], [true, ''], [null, '']])('N1-04: com a escala confirmada=%s, os mm sobre a imagem, na lista e no cursor', async (confirmada, marca) => {
    vi.mocked(buscarEscala).mockResolvedValueOnce({ calibracao: null, confirmada })
    const { cena, ouvintes, els } = await abrirCena()
    ;(cena as unknown as { ouvintes: { textoNaoCalibrado: string } }).ouvintes.textoNaoCalibrado = 'não calibrado'
    await volumeCompleto()
    const g = grupo('-planos')!
    const linhas = (nome: string, d: object) => (g.ferramentas.find((f) => f.nome === nome)?.config as unknown as { getTextLines: (d: unknown, a: string) => string[] | undefined }).getTextLines({ cachedStats: { x: d } }, 'x')
    expect(linhas('Length', { length: 31.336 })).toEqual([`31,34 mm${marca}`])
    expect(linhas('Length', {})).toBeUndefined()
    expect(linhas('EllipticalROI', { area: 12.34, areaUnit: 'mm²' })).toEqual([`Área: 12,3 mm²${marca}`])
    estado.anotacoes = [{ annotationUID: 'd', metadata: { toolName: 'Length', viewportId: 'axial' }, data: { cachedStats: { x: { length: 31.336 } } } }]
    estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0][0].texto).toBe(`31,34 mm${marca}`)
    els.axial.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 20 }))
    expect(ouvintes.aoCursor.mock.calls.at(-1)![0]).toContain(` mm${marca}  |`)
  })

  it('medidas viram texto (mm, graus, HU, area) e podem ser apagadas', async () => {
    const { cena, ouvintes } = await abrirCena()
    await volumeCompleto()
    estado.anotacoes = [
      { annotationUID: 'd', metadata: { toolName: 'Length', viewportId: 'axial' }, data: { cachedStats: { x: { length: 31.336 } } } },
      { annotationUID: 'a', metadata: { toolName: 'Angle', viewportId: 'coronal' }, data: { cachedStats: { x: { angle: 92 } } } },
      { annotationUID: 'h', metadata: { toolName: 'Probe', viewportId: 'sagital' }, data: { cachedStats: { x: { value: 1040 } } } },
      { annotationUID: 'r', metadata: { toolName: 'EllipticalROI' }, data: { cachedStats: { x: { area: 12.34, mean: 2600 } } } },
      { annotationUID: 'q', metadata: { toolName: 'RectangleROI', viewportId: 'axial' }, data: {} },
      { annotationUID: 's', metadata: { toolName: 'ArrowAnnotate', viewportId: 'axial' }, data: { text: 'canal' } },
      { annotationUID: 'x', metadata: { toolName: 'Crosshairs', viewportId: 'axial' }, data: {} },
    ]
    estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
    const lista = ouvintes.aoMedidas.mock.calls.at(-1)![0]
    expect(lista.map((m: { uid: string }) => m.uid)).toEqual(['d', 'a', 'h', 'r', 'q', 's'])
    expect(lista[0]).toEqual({ uid: 'd', tipo: 'distancia', plano: 'axial', texto: '31,34 mm', valorMm: expect.closeTo(31.34, 2) })
    expect(lista[1].texto).toBe('92,0°')
    expect(lista[2].texto).toMatch(/^1040 \(≈ -?\d+ HU\)$/)
    expect(lista[3]).toMatchObject({ plano: null })
    expect(lista[3].texto).toMatch(/^12,3 mm² · média ≈ \d+ HU$/)
    expect(lista[4].texto).toBe('— mm² · média —')
    expect(lista[5].texto).toBe('canal')

    cena.apagarMedida('d')
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0]).toHaveLength(5)
    // DESFAZER / REFAZER (05/12/2026): apagar entra no historico
    expect(cena.desfazer()).toEqual({ desfazer: false, refazer: true })
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0]).toHaveLength(6)
    expect(cena.refazer()).toEqual({ desfazer: true, refazer: false })
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0]).toHaveLength(5)
    cena.apagarMedidas()
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0]).toEqual([])
    // N2-10 (RDX-032): as linhas de referencia (Crosshairs) ficam
    const uids = () => estado.anotacoes.map((a) => (a as { annotationUID: string }).annotationUID)
    expect(uids()).toEqual(['x'])
    // apagar todas e UM passo no historico
    cena.desfazer()
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0]).toHaveLength(5)
    // a medida de outro exame aberto na mesma pagina tambem fica
    ;(estado.viewports.axial as unknown as Record<string, unknown>).getFrameOfReferenceUID = () => 'este'
    estado.anotacoes = [...estado.anotacoes, { annotationUID: 'outro', metadata: { toolName: 'Length', viewportId: 'axial', FrameOfReferenceUID: 'outro' }, data: {} }]
    cena.apagarMedidas()
    expect(uids().sort()).toEqual(['outro', 'x'])
  })

  it('medidas num exame ja em HU e sem escala', async () => {
    estado.volume = {
      dimensions: [10, 10, 10], spacing: [0.2, 0.2, 0.2],
      voxelManager: { getAtIndex: (i: number) => [-1000, -1000, 40, 40, 40, 1200][i % 6] },
    }
    const { cena, ouvintes } = await abrirCena()
    estado.anotacoes = [{ annotationUID: 'h', metadata: { toolName: 'Probe' }, data: { cachedStats: { x: { value: 333 } } } }]
    cena.apagarMedida('zzz') // sem escala ainda: numero cru
    expect(ouvintes.aoMedidas.mock.calls.at(-1)![0][0].texto).toBe('333')
    await volumeCompleto()
    estado.anotacoes = [
      { annotationUID: 'h', metadata: { toolName: 'Probe' }, data: { cachedStats: { x: { value: 333 } } } },
      { annotationUID: 'r', metadata: { toolName: 'RectangleROI' }, data: { cachedStats: { x: { area: 4, mean: 700 } } } },
    ]
    estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_MODIFIED))
    const lista = ouvintes.aoMedidas.mock.calls.at(-1)![0]
    expect(lista[0].texto).toBe('333 HU')
    expect(lista[1].texto).toBe('4,0 mm² · média 700 HU')
  })

  // RDX-057: a distancia entre cortes vem em mm; a do pixel, nao. Juntas, nao dao medida nenhuma
  it.each([[false, 5, '50,00 px'], [false, 9, 'sem escala'], [true, 9, '50,00 mm']])('com o tamanho do pixel no arquivo=%s, do corte a 5 mm até o de %d mm: %s', async (escalaFisica, ate, texto) => {
    estado.escalaFisica = escalaFisica
    try {
      const { ouvintes } = await abrirCena({ textoSemEscala: 'sem escala' })
      await volumeCompleto()
      const handles = { points: [[0, 0, 5], [10, 0, ate]] }
      estado.anotacoes = [
        { annotationUID: 'd', metadata: { toolName: 'Length', viewportId: 'coronal' }, data: { handles, cachedStats: { x: { length: 50 } } } },
        { annotationUID: 'g', metadata: { toolName: 'Angle', viewportId: 'coronal' }, data: { handles, cachedStats: { x: { angle: 45 } } } },
      ]
      estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
      const [distancia, angulo] = ouvintes.aoMedidas.mock.calls.at(-1)![0]
      expect(distancia.texto).toBe(texto)
      expect(distancia.valorMm).toBe(texto === 'sem escala' ? undefined : 50) // so uma medida boa serve para calibrar
      expect(angulo.texto).toBe(texto === 'sem escala' ? texto : '45,0°')
    } finally {
      estado.escalaFisica = true
    }
  })

  // RDX-057: o texto SOBRE A IMAGEM. O motor entrega areaUnit "mm²" porque recebeu 1 mm por pixel provisorio
  describe('RDX-057: rotulos sobre a imagem, com e sem o tamanho do pixel', () => {
    const rotulo = (nome: string, pontos: number[][], valores: object) =>
      (grupo('-planos')!.ferramentas.find((f) => f.nome === nome)?.config as unknown as { getTextLines: (d: unknown, a: string) => string[] | undefined })
        .getTextLines({ handles: { points: pontos }, cachedStats: { x: valores } }, 'x')
    const plana = [[0, 0, 5], [10, 0, 5]]
    const subindo = [[0, 0, 5], [10, 0, 9]]
    const deUmaAltura = (p: number[][]) => [rotulo('Length', p, { length: 50 })?.[0], rotulo('EllipticalROI', p, { area: 12.3, areaUnit: 'mm²' })?.[0], rotulo('Angle', p, { angle: 90 })?.[0]]
    afterEach(() => { estado.escalaFisica = true; delete (estado.volume as { direction?: number[] }).direction })

    it.each([
      ['com o tamanho do pixel, na mesma altura', true, plana, ['50,00 mm', 'Área: 12,3 mm²', '90.0 °']],
      ['com o tamanho do pixel, subindo', true, subindo, ['50,00 mm', 'Área: 12,3 mm²', '90.0 °']],
      ['sem o tamanho, na mesma altura', false, plana, ['50,00 px', 'Área: 12,3 px²', '90.0 °']],
      ['sem o tamanho, subindo', false, subindo, ['sem escala', 'sem escala', 'sem escala']],
    ])('%s', async (_nome, escalaFisica, pontos, textos) => {
      estado.escalaFisica = escalaFisica
      const { ouvintes } = await abrirCena({ textoSemEscala: 'sem escala' })
      await volumeCompleto()
      expect(deUmaAltura(pontos)).toEqual(textos)
      // o que a tela ainda disser em mm leva a marca "nao calibrado"
      expect(ouvintes.aoVolume.mock.calls.at(-1)![0].escalaConfirmada).toBe(escalaFisica ? null : false)
    })

    it('calibrado pelo curador: volta a medir em mm, em qualquer direcao', async () => {
      estado.escalaFisica = false
      vi.mocked(buscarEscala).mockResolvedValueOnce({ calibracao: { mm_por_pixel: 0.25 } as never, confirmada: true })
      await abrirCena({ textoSemEscala: 'sem escala' })
      await volumeCompleto()
      expect(deUmaAltura(subindo)).toEqual(['50,00 mm', 'Área: 12,3 mm²', '90.0 °'])
    })

    it('cortes empilhados em outra direcao: a altura e contada nela', async () => {
      estado.escalaFisica = false
      Object.assign(estado.volume, { direction: [0, 1, 0, 0, 0, 1, 1, 0, 0] }) // empilhados no eixo x
      await abrirCena({ textoSemEscala: 'sem escala' })
      await volumeCompleto()
      expect(rotulo('Length', [[3, 0, 5], [3, 0, 9]], { length: 50 })).toEqual(['50,00 px'])
      expect(rotulo('Length', plana, { length: 50 })).toEqual(['sem escala'])
    })

    it('perfil de densidade de uma linha que sobe de corte: indisponivel, porque o eixo dele e em mm', async () => {
      estado.escalaFisica = false
      const { cena } = await abrirCena()
      await volumeCompleto()
      ;(estado.viewports.sagital as unknown as Record<string, unknown>).getIntensityFromWorld = () => 1000
      const linha = (uid: string, points: number[][]) => ({ annotationUID: uid, metadata: { toolName: 'Length', viewportId: 'sagital' }, data: { handles: { points } } })
      estado.anotacoes = [linha('s', subindo), linha('p', plana)]
      expect(cena.perfilDaMedida('s')).toBeNull()
      expect(cena.perfilDaMedida('p')).not.toBeNull()
    })
  })

  it('metrologia M2: exame SEM Pixel Spacing mede em px, nunca mostra mm', async () => {
    estado.escalaFisica = false // o exame nao traz o tamanho do pixel
    const { ouvintes } = await abrirCena()
    await volumeCompleto()
    estado.anotacoes = [
      { annotationUID: 'd', metadata: { toolName: 'Length', viewportId: 'axial' }, data: { cachedStats: { x: { length: 50 } } } },
      { annotationUID: 'r', metadata: { toolName: 'EllipticalROI', viewportId: 'axial' }, data: { cachedStats: { x: { area: 12.3, mean: 400 } } } },
    ]
    estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
    const lista = ouvintes.aoMedidas.mock.calls.at(-1)![0]
    expect(lista[0].texto).toBe('50,00 px')
    expect(lista[0].texto).not.toContain('mm')
    expect(lista[1].texto).toMatch(/^12,3 px² · média/)
    expect(lista[1].texto).not.toContain('mm')
  })

  it('plano do quadro (serie por angulacao): normal, cima e centro arredondados; o 3D nao tem plano', async () => {
    const { cena } = await abrirCena()
    expect(cena.planoAtual('coronal')).toEqual({ normal: [0, 0.707107, 0.707107], cima: [0, -0.707107, 0.707107], centro: [10.123457, 20, 30] })
    expect(cena.planoAtual('tresD')).toBeNull()
    cena.fechar()
    expect(cena.planoAtual('axial')).toBeNull()
  })

  // N2-02 (no motor de verdade: estacao-real/reabrir.spec.ts)
  it.each([['seta', true], ['distancia', false]] as const)('desfazer com a medida pela metade (%s) tira so ela e fecha o grupo do historico', async (tipo, comGrupo) => {
    const { cena } = await abrirCena()
    await volumeCompleto()
    const nome = falso.FERRAMENTAS[tipo]
    const h = falso.core.utilities.HistoryMemo.DefaultHistoryMemo
    const pronta = { annotationUID: 'pronta', metadata: { toolName: 'Length', viewportId: 'axial' }, data: {} }
    const meia = { annotationUID: 'meia', metadata: { toolName: nome, viewportId: 'axial' }, data: {} }
    estado.anotacoes = [pronta, meia]
    const doneEditMemo = vi.fn()
    const instancia = { isDrawing: true, editData: { annotation: meia, newAnnotation: true } as unknown, doneEditMemo, cancel: vi.fn(() => { instancia.isDrawing = false; instancia.editData = null }) }
    const grupo = Object.values(estado.grupos).find((g) => g.viewports.includes('axial')) as unknown as { getToolInstance: (n: string) => unknown }
    grupo.getToolInstance = (n) => (n === nome ? instancia : undefined)
    h.push({ restoreMemo: () => { estado.anotacoes = estado.anotacoes.filter((a) => a !== pronta) } })
    if (comGrupo) h.startGroupRecording()
    h.push({ id: 'meia', restoreMemo: () => undefined } as never)

    cena.desfazer()
    expect(estado.anotacoes).toEqual([pronta])
    expect(doneEditMemo).toHaveBeenCalled()
    expect(h.isRecordingGrouped).toBe(false)
    cena.desfazer() // agora sim, a pronta
    expect(estado.anotacoes).toEqual([])
  })

  it('placa de video parou: avisa so a cena dona da imagem, e nunca depois de fechada', async () => {
    const aoPerderImagem = vi.fn()
    const cena = new Cena({ aoPerderImagem })
    await cena.abrir('1.2.3', '1.2.3.1', elementos())
    const perder = (id: string) => estado.eventTarget.dispatchEvent(new CustomEvent(E.WEBGL_CONTEXT_LOST, { detail: { renderingEngineId: id } }))
    const meu = (cena as unknown as { motorId: string }).motorId
    perder('outro-motor')
    expect(aoPerderImagem).not.toHaveBeenCalled()
    perder(meu)
    expect(aoPerderImagem).toHaveBeenCalledTimes(1)
    cena.fechar()
    perder(meu)
    expect(aoPerderImagem).toHaveBeenCalledTimes(1)
  })

  it('RDX-131: fechar com o volume ainda sendo posto nos quadros avisa o motor para esperar; depois, nao', async () => {
    let pronto!: () => void
    const pondo = vi.spyOn(falso.core, 'setVolumesForViewports').mockImplementationOnce(() => new Promise<undefined>((ok) => { pronto = () => ok(undefined) }))
    const respirar = async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }
    const cena = new Cena()
    const abrindo = cena.abrir('1.2.3', '1.2.3.1', elementos())
    await respirar()
    expect(pondo).toHaveBeenCalled()
    cena.fechar()
    let livre = false
    void estado.devolvidos.at(-1)!.terminar!.then(() => { livre = true })
    await respirar()
    expect(livre).toBe(false)
    pronto()
    await abrindo
    await respirar()
    expect(livre).toBe(true)
    pondo.mockRestore()

    const { cena: outra } = await abrirCena()
    await respirar()
    outra.fechar()
    expect(estado.devolvidos.at(-1)!.terminar).toBeNull()
  })

  it('RDX-132: ao fechar, Linhas e girar o 3D sao desligadas antes de o grupo sumir (senao continuam escutando os quadros)', async () => {
    const { cena } = await abrirCena()
    const [planos, tres] = [grupo('-planos')!, grupo('-3d')!]
    cena.fechar()
    expect(planos.estado.Crosshairs).toEqual({ modo: 'desligada' })
    expect(tres.estado.TrackballRotate).toEqual({ modo: 'desligada' })
    expect(estado.grupos).toEqual({})
  })

  it('RDX-103: o navegador nao deu area de desenho: avisa ao abrir, em vez de deixar os quadros pretos', async () => {
    const aoPerderImagem = vi.fn()
    semArea.agora = true
    try {
      await new Cena({ aoPerderImagem }).abrir('1.2.3', '1.2.3.1', elementos())
      expect(aoPerderImagem).toHaveBeenCalledTimes(1)
    } finally {
      semArea.agora = false
    }
  })

  it('RDX-103: o bloqueio comecou durante a carga (ate por outra aba): avisa quando ela termina', async () => {
    const { ouvintes } = await abrirCena()
    expect(ouvintes.aoPerderImagem).not.toHaveBeenCalled()
    semArea.agora = true
    try {
      await volumeCompleto()
      expect(ouvintes.aoPerderImagem).toHaveBeenCalledWith('recusou')
    } finally {
      semArea.agora = false
    }
  })

  it('RDX-103: a placa parou durante a carga: no fim dela o motivo continua "parou" (a tela nao reabre sozinha)', async () => {
    const { cena, ouvintes } = await abrirCena()
    const meu = (cena as unknown as { motorId: string }).motorId
    estado.eventTarget.dispatchEvent(new CustomEvent(E.WEBGL_CONTEXT_LOST, { detail: { renderingEngineId: meu } }))
    semArea.agora = true
    try {
      await volumeCompleto()
      expect(ouvintes.aoPerderImagem.mock.calls).toEqual([['parou']])
    } finally {
      semArea.agora = false
    }
  })

  it('ao abrir, as medidas deixadas na memoria do motor saem (quem manda e o caderno); as de outro exame ficam', async () => {
    const deste = () => (estado.anotacoes as { annotationUID: string }[]).map((a) => a.annotationUID)
    const { cena } = await abrirCena()
    const criar = RenderingEngineDosTestes.prototype.setViewports
    RenderingEngineDosTestes.prototype.setViewports = function (l) {
      criar.call(this, l)
      ;(estado.viewports.axial as unknown as { getFrameOfReferenceUID: () => string }).getFrameOfReferenceUID = () => 'este'
    }
    try {
      cena.fechar()
      estado.anotacoes = ['este', 'outro'].map((f) => ({ annotationUID: f, metadata: { toolName: 'Length', viewportId: 'axial', FrameOfReferenceUID: f }, data: {} }))
      await abrirCena()
      expect(deste()).toEqual(['outro'])
    } finally {
      RenderingEngineDosTestes.prototype.setViewports = criar
    }
  })

  describe('RDX-036: medidas guardadas em posicao da imagem', () => {
    // pixel de 0,5 x 0,5 mm e cortes de 2 mm, com a origem fora do zero
    const comEscala = (fator: number) => ({
      ...volumeSintetico(), dimensions: [100, 80, 25],
      imageData: {
        worldToIndex: (p: number[]) => [(p[0] / fator - 10) / 0.5, (p[1] / fator + 5) / 0.5, (p[2] / fator - 100) / 2],
        indexToWorld: (i: number[]) => [(i[0] * 0.5 + 10) * fator, (i[1] * 0.5 - 5) * fator, (i[2] * 2 + 100) * fator],
      },
    })
    const anotar = (uid: string, toolName: string, viewportId: string, normal: number[], points: number[][], data = {}) => ({
      annotationUID: uid, metadata: { toolName, viewportId, viewPlaneNormal: normal, viewUp: [0, -1, 0] }, data: { handles: { points }, ...data },
    })
    const ultima = (o: { aoMedidas: ReturnType<typeof vi.fn> }) => o.aoMedidas.mock.calls.at(-1)![0] as { uid: string; texto: string; corte: number; valorMm?: number }[]

    it('ida: coluna, linha e corte; o que esta sendo desenhado e o que nao e medida ficam de fora', async () => {
      const { cena, ouvintes } = await abrirCena()
      expect(cena.medidasParaGuardar()).toBeNull() // o volume falso ainda nao tem geometria
      estado.volume = comEscala(1) as never
      await volumeCompleto()
      const [ponto] = [[20, 15, 120]]
      estado.anotacoes = [
        anotar('d', 'Length', 'axial', [0, 0, -1], [ponto, [30, 15, 120]], { handles: { points: [ponto, [30, 15, 120]], textBox: { hasMoved: true, worldPosition: [31, 16, 120] } } }),
        anotar('s', 'ArrowAnnotate', 'sagital', [1, 0, 0], [ponto, [20, 16, 130]], { label: 'canal' }),
        anotar('r', 'RectangleROI', 'coronal', [0, 1, 0], [ponto, ponto, ponto, ponto], { cachedStats: { x: { area: 3, mean: 812.456 } } }),
        anotar('i', 'Length', 'axial', [0, 0.6, 0.8], [ponto, [30, 15, 120]]),
        anotar('meia', 'Angle', 'axial', [0, 0, -1], [ponto, ponto]),
        anotar('agora', 'Probe', 'axial', [0, 0, -1], [ponto]),
        anotar('x', 'Crosshairs', 'axial', [0, 0, -1], [ponto]),
      ]
      const g = grupo('-planos') as unknown as { getToolInstance: (n: string) => unknown }
      const original = g.getToolInstance
      // o motor avisa "pronta" antes de encerrar o desenho: o aviso que vale vem logo depois
      let desenhando = true
      const naLista = () => ultima(ouvintes).find((m) => m.uid === 'agora')?.corte
      g.getToolInstance = (n: string) => (n === 'Probe' && desenhando ? { editData: { newAnnotation: true, annotation: { annotationUID: 'agora' } } } : original(n))
      const itens = cena.medidasParaGuardar()!
      expect(itens.map((m) => m.uid)).toEqual(['d', 's', 'r', 'i'])
      estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
      expect(naLista()).toBeUndefined()
      desenhando = false
      await Promise.resolve()
      expect(naLista()).toBe(11)
      expect(itens[0]).toEqual({
        uid: 'd', tipo: 'distancia', nome: '', plano: 'axial', corte: 11, pontos: [[20, 40, 10], [40, 40, 10]],
        normal: [0, 0, -1], cima: [0, -1, 0], texto: '', rotulo: [42, 42, 10], media: null,
      })
      expect(itens[1]).toMatchObject({ corte: 21, texto: 'canal', rotulo: null })
      expect(itens[2]).toMatchObject({ corte: 41, media: 812.46 })
      // o motor de verdade nao diz o quadro: sai da direcao do corte
      ;(estado.anotacoes as { metadata: { viewportId?: string } }[]).forEach((a) => { delete a.metadata.viewportId })
      expect(cena.medidasParaGuardar()!.map((m) => m.plano)).toEqual(['axial', 'sagital', 'coronal', 'axial', 'axial'])
      expect(itens[3].corte).toBeNull() // com as linhas giradas nao ha numero de corte
    })

    it('volta: o valor sai da escala em uso, e nao do que valia ao medir', async () => {
      const P = (...pontos: number[][]) => ({ nome: '', plano: 'axial' as const, corte: 11, pontos, normal: [0, 0, -1], cima: [0, -1, 0], texto: '', rotulo: null, media: null })
      const itens = [
        { ...P([20, 40, 10], [40, 40, 10]), uid: 'd', tipo: 'distancia' as const },
        { ...P([20, 40, 10], [20, 20, 10], [40, 20, 10]), uid: 'a', tipo: 'angulo' as const },
        { ...P([20, 40, 10], [40, 40, 10], [20, 60, 10], [40, 60, 10]), uid: 'r', tipo: 'retangulo' as const, media: 1040 },
        { ...P([30, 40, 10], [30, 60, 10], [20, 50, 10], [40, 50, 10]), uid: 'e', tipo: 'area' as const, media: 1040 },
        { ...P([20, 40, 10], [40, 40, 10]), uid: 's', tipo: 'seta' as const, texto: 'canal' },
        { ...P([20, 40, 10]), uid: 'h', tipo: 'densidade' as const },
      ]
      for (const [fator, distancia, area, elipse] of [[1, '10,00', '100,0', '78,5'], [0.4, '4,00', '16,0', '12,6']] as const) {
        const { cena, ouvintes } = await abrirCena()
        estado.volume = comEscala(fator) as never
        cena.porMedidas(itens) // chegou antes do volume: espera, e nada e dado como apagado
        expect(estado.anotacoes).toEqual([])
        // esperando: ja contam como desta serie, para o caderno nao achar que sumiram
        expect(cena.medidasParaGuardar()!.map((m) => m.uid)).toEqual(itens.map((m) => m.uid))
        // feita enquanto carregava: continua, e ja vai para o caderno
        estado.anotacoes = [anotar('nova', 'Length', 'axial', [0, 0, -1], [[1, 1, 100], [2, 1, 100]])]
        expect(cena.medidasParaGuardar()!.map((m) => m.uid)).toEqual([...itens.map((m) => m.uid), 'nova'])
        await volumeCompleto()
        const lista = Object.fromEntries(ultima(ouvintes).map((m) => [m.uid, m]))
        expect(Object.keys(lista).sort()).toEqual(['a', 'd', 'e', 'h', 'nova', 'r', 's'])
        expect(lista.d.texto).toBe(`${distancia} mm`)
        expect(lista.d.corte).toBe(11)
        expect(lista.a.texto).toBe('90,0°')
        expect(lista.r.texto).toMatch(new RegExp(`^${area} mm² · média`))
        expect(lista.e.texto).toMatch(new RegExp(`^${elipse} mm² · média`))
        expect(lista.s.texto).toBe('canal')
        expect(lista.h.texto).toMatch(/^1040/)
        // ida e volta nao mexe em nada
        expect(cena.medidasParaGuardar()!.filter((m) => m.uid !== 'nova')).toEqual(itens.map((m) => expect.objectContaining({ uid: m.uid, pontos: m.pontos })))
        // trocar a lista inteira (outra janela, ou uma versao anterior)
        cena.porMedidas([itens[0]])
        expect(ultima(ouvintes).map((m) => m.uid)).toEqual(['d'])
        cena.fechar()
        expect(cena.medidasParaGuardar()).toBeNull()
        estado.anotacoes = []
      }
    })

    // RDX-145: o motor avisa "medida nova" antes de anotar que ela esta em desenho
    it('medida que acabou de comecar nao aparece como pronta', async () => {
      const { cena, ouvintes } = await abrirCena()
      estado.volume = comEscala(1) as never
      await volumeCompleto()
      const prontas: string[][] = []
      ouvintes.aoMedidas.mockImplementation(() => { prontas.push(cena.medidasParaGuardar()?.map((m) => m.uid) ?? []) })
      const g = grupo('-planos') as unknown as { getToolInstance: (n: string) => unknown }
      const original = g.getToolInstance
      let desenhando = false
      g.getToolInstance = (n: string) => (n === 'Length' && desenhando ? { editData: { newAnnotation: true, annotation: { annotationUID: 'meia' } } } : original(n))
      estado.anotacoes = [anotar('meia', 'Length', 'axial', [0, 0, -1], [[20, 15, 120], [20, 15, 120]])]
      estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_ADDED))
      desenhando = true
      await Promise.resolve()
      expect(prontas).toEqual([[]])
      desenhando = false
      estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
      await Promise.resolve()
      expect(prontas.at(-1)).toEqual(['meia'])
    })

    it('lista nova no meio de um desenho espera o desenho terminar, e o desfazer nao traz medida em dobro', async () => {
      const { cena, ouvintes } = await abrirCena()
      estado.volume = comEscala(1) as never
      await volumeCompleto()
      const d = (uid: string, x: number) => anotar(uid, 'Length', 'axial', [0, 0, -1], [[x, 15, 120], [30, 15, 120]])
      estado.anotacoes = [d('a', 20), d('b', 21)]
      const [guardadaA, guardadaB] = cena.medidasParaGuardar()!
      cena.apagarMedida('b')
      expect(cena.estadoHistorico().desfazer).toBe(true)
      estado.anotacoes = [...estado.anotacoes, d('meia', 22)]
      let desenhando = true
      const g = grupo('-planos') as unknown as { getToolInstance: (n: string) => unknown }
      const original = g.getToolInstance
      g.getToolInstance = (n: string) => (n === 'Length' && desenhando ? { editData: { newAnnotation: true, annotation: { annotationUID: 'meia' } } } : original(n))
      cena.porMedidas([guardadaA, guardadaB])
      expect(estado.anotacoes).toHaveLength(2) // o desenho continua na tela
      expect(cena.medidasParaGuardar()!.map((m) => m.uid)).toEqual(['a', 'b'])
      estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_COMPLETED))
      desenhando = false
      await Promise.resolve()
      expect(ultima(ouvintes).map((m) => m.uid).sort()).toEqual(['a', 'b', 'meia'])
      // "desfazer apagar b" ficou para tras: b ja voltou
      cena.desfazer()
      expect(ultima(ouvintes)).toHaveLength(3)
    })

    it('com o campo do texto da seta aberto a troca espera, e a seta so vale depois do texto', async () => {
      const { cena } = await abrirCena()
      estado.volume = comEscala(1) as never
      await volumeCompleto()
      let responder = (_t: string) => {}
      cena.aoPedirTexto = (_inicial, pronto) => { responder = pronto }
      const nova = anotar('nova', 'ArrowAnnotate', 'axial', [0, 0, -1], [[20, 15, 120], [30, 15, 120]], { label: '' })
      estado.anotacoes = [nova]
      const g = grupo('-planos')!
      const original = g.getToolInstance
      let desenhando = true
      ;(g as unknown as { getToolInstance: (n: string) => unknown }).getToolInstance = (n) => (n === 'ArrowAnnotate' && desenhando ? { editData: { newAnnotation: true, annotation: { annotationUID: 'nova' } } } : (original as (n: string) => unknown)(n))
      const pedir = g.ferramentas.find((f) => f.nome === 'ArrowAnnotate')!.config!.getTextCallback as unknown as (p: (t: string) => void) => void
      pedir((texto) => { (nova.data as unknown as { label: string }).label = texto })
      desenhando = false // o motor encerra o desenho assim que abre o campo
      expect(cena.medidasParaGuardar()).toEqual([])
      cena.porMedidas([])
      expect(estado.anotacoes).toEqual([nova])
      responder('canal')
      expect(cena.medidasParaGuardar()).toMatchObject([{ uid: 'nova', texto: 'canal' }])
    })

    it('RDX-092: diz a tela quando o texto e de uma seta nova e quando e uma edicao', async () => {
      const { cena } = await abrirCena()
      const pedidos: unknown[][] = []
      cena.aoPedirTexto = (inicial, _pronto, editando) => { pedidos.push([inicial, editando]) }
      const seta = grupo('-planos')!.ferramentas.find((f) => f.nome === 'ArrowAnnotate')!.config as unknown as { getTextCallback: (p: () => void) => void; changeTextCallback: (d: object, e: unknown, p: () => void) => void }
      seta.getTextCallback(() => {})
      seta.changeTextCallback({ data: { label: 'antigo' } }, null, () => {})
      expect(pedidos).toEqual([['', false], ['antigo', true]])
    })

    it('leva os 3 planos ao ponto da medida', async () => {
      const { cena } = await abrirCena()
      estado.volume = comEscala(1) as never
      await volumeCompleto()
      estado.anotacoes = [anotar('d', 'Length', 'axial', [0, 0, -1], [[20, 15, 120], [30, 25, 120]])]
      cena.irParaMedida('nao-existe')
      expect(estado.viewports.axial.camera).toBeNull()
      cena.irParaMedida('d')
      for (const p of ['axial', 'sagital', 'coronal']) expect(estado.viewports[p].camera!.focalPoint).toEqual([25, 20, 120])
    })
  })

  it('foto do quadro; falha do canvas devolve null', async () => {
    const { cena } = await abrirCena()
    expect(cena.foto('axial')).toBe('data:image/png;base64,FOTO')
    estado.falhaCanvas = true
    expect(cena.foto('axial')).toBeNull()
  })

  function espiarCarimbo() {
    const textos: string[] = []
    const ctxFake = {
      drawImage: vi.fn(), fillText: (t: string) => textos.push(t),
      font: '', textAlign: '', textBaseline: '', fillStyle: '',
    }
    const getCtx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctxFake as never)
    const toURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,X')
    return { textos, restaurar: () => { getCtx.mockRestore(); toURL.mockRestore() } }
  }

  it('metrologia M2: a foto exportada carimba a escala e bate com o Pixel Spacing', async () => {
    const { cena, ouvintes } = await abrirCena()
    await volumeCompleto()
    const { textos, restaurar } = espiarCarimbo()
    const url = cena.foto('axial')
    restaurar()
    expect(url).toContain('data:image/png')
    const esp = ouvintes.aoVolume.mock.calls.at(-1)![0].espacamento as number[] | null
    expect(esp && esp[1] > 0 && esp[2] > 0).toBeTruthy()
    const fmt = (v: number) => v.toFixed(2).replace('.', ',')
    // o valor declarado na imagem bate com o espacamento do volume (dx x dy)
    expect(textos).toContain(`voxel do exame: ${fmt(esp![2])} × ${fmt(esp![1])} × ${fmt(esp![0])} mm (não é a escala desta imagem)`)
  })

  it('N1-04: o rodapé da foto e do vídeo leva a marca', async () => {
    vi.mocked(buscarEscala).mockResolvedValueOnce({ calibracao: null, confirmada: false })
    const { cena } = await abrirCena()
    ;(cena as unknown as { ouvintes: { textoNaoCalibrado: string } }).ouvintes.textoNaoCalibrado = 'não calibrado'
    await volumeCompleto()
    const { textos, restaurar } = espiarCarimbo()
    cena.foto('axial')
    restaurar()
    expect(textos.some((x) => /^voxel do exame: .* mm \(não calibrado\)/.test(x))).toBe(true)
  })

  it('metrologia M2: sem Pixel Spacing a foto diz "escala desconhecida", nunca mm', async () => {
    estado.escalaFisica = false
    const { cena } = await abrirCena()
    await volumeCompleto()
    const { textos, restaurar } = espiarCarimbo()
    cena.foto('axial')
    restaurar()
    expect(textos).toContain('escala desconhecida')
    expect(textos.some((t) => t.includes('mm'))).toBe(false) // nunca inventa mm
  })

  it('fechar no meio da carga: a cena para e nao cria motor nem ferramentas', async () => {
    const ouvintes = { aoQuadro: vi.fn(), aoVolume: vi.fn(), aoMedidas: vi.fn(), aoCursor: vi.fn() }
    const antes = Object.keys(estado.viewports).length
    estado.viewports = {}
    const cena = new Cena(ouvintes)
    const carga = cena.abrir('1.2.3', '1.2.3.1', elementos())
    cena.fechar() // fechou antes de os dados chegarem
    await carga
    expect(Object.keys(estado.viewports)).toHaveLength(0)
    expect(grupo('-planos')).toBeUndefined()
    expect(antes).toBeGreaterThanOrEqual(0)
    // e cada cena tem os seus nomes: duas cenas nao dividem grupos
    const a = await abrirCena()
    const idA = grupo('-planos')!.id
    a.cena.fechar()
    await abrirCena()
    expect(grupo('-planos')!.id).not.toBe(idA)
  })

  it('fechar desliga os avisos, apaga os grupos e o motor (e pode repetir)', async () => {
    const { cena, ouvintes, els } = await abrirCena()
    const antes = estado.motoresDestruidos
    cena.fechar()
    expect(estado.motoresDestruidos).toBe(antes + 1)
    expect(grupo('-planos')).toBeUndefined()
    expect(cena.vp('axial')).toBeNull()
    ouvintes.aoQuadro.mockClear()
    els.axial.dispatchEvent(new Event(E.CAMERA_MODIFIED))
    estado.eventTarget.dispatchEvent(new Event(EA.ANNOTATION_REMOVED))
    expect(ouvintes.aoQuadro).not.toHaveBeenCalled()
    expect(() => cena.fechar()).not.toThrow()
  })
})
