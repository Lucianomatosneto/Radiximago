// MOTOR DA ESTACAO (30/11/2026, etapa 1a): frontend/src/lib/estacao/motor.ts
// Confere a REGRA DE QUALIDADE pedida pelo Luciano ("sem perder qualidade no
// MPR"): o motor e ligado com a reducao do volume (lossy downsampling)
// DESLIGADA em todas as fases. Tambem: liga uma vez so por pagina e registra
// as ferramentas. O cornerstone3D e trocado por um falso.
import { expect, it, vi } from 'vitest'

const falso = vi.hoisted(() => {
  const ferramenta = (nome: string) => Object.assign(function Ferramenta() {}, { toolName: nome })
  return {
    initCore: vi.fn(async () => undefined),
    initTools: vi.fn(async () => undefined),
    addTool: vi.fn((c: { toolName: string }) => { if (c.toolName === 'Pan') throw new Error('ja registrada') }),
    initLoader: vi.fn(),
    providers: vi.fn(),
    registerUnknown: vi.fn(),
    registerLoader: vi.fn(),
    limite: vi.fn(),
    limparTexturas: vi.fn(),
    bloqueado: false,
    volumes: { aberto: { textureSets: [{}] }, semImagem: { textureSets: [] } } as Record<string, unknown>,
    ferramenta,
  }
})

vi.mock('@cornerstonejs/core', () => ({
  init: falso.initCore,
  volumeLoader: { registerUnknownVolumeLoader: falso.registerUnknown, registerVolumeLoader: falso.registerLoader },
  cornerstoneStreamingImageVolumeLoader: () => undefined,
  Enums: { RequestType: { Interaction: 'interaction', Thumbnail: 'thumbnail', Prefetch: 'prefetch' } },
  cache: { getVolume: (id: string) => falso.volumes[id] },
  ImageVolume: { clearTextureSets: falso.limparTexturas },
  isWebGLBlocked: () => falso.bloqueado,
  imageLoadPoolManager: { setMaxSimultaneousRequests: falso.limite },
}))
vi.mock('@cornerstonejs/tools', () => {
  const f = falso.ferramenta
  return {
    init: falso.initTools,
    addTool: falso.addTool,
    WindowLevelTool: f('WindowLevel'), PanTool: f('Pan'), ZoomTool: f('Zoom'), StackScrollTool: f('StackScroll'),
    CrosshairsTool: f('Crosshairs'), LengthTool: f('Length'), AngleTool: f('Angle'), ProbeTool: f('Probe'),
    EllipticalROITool: f('EllipticalROI'), RectangleROITool: f('RectangleROI'), ArrowAnnotateTool: f('ArrowAnnotate'),
    TrackballRotateTool: f('TrackballRotate'), VolumeCroppingTool: f('VolumeCropping'), ScaleOverlayTool: f('ScaleOverlay'),
    OrientationMarkerTool: f('OrientationMarker'),
  }
})
vi.mock('@cornerstonejs/dicom-image-loader', () => ({ default: { init: falso.initLoader } }))
vi.mock('@cornerstonejs/metadata', () => ({ registerDefaultProviders: falso.providers }))

import { criarComAviso, pintorAberto, salvarPintura } from '../../../../frontend/src/lib/pinturaPendente'
import { FERRAMENTAS, PEDIDOS_SIMULTANEOS, destruirMotor, navegadorDesenha, semAreaDeDesenho, iniciarMotor } from '../../../../frontend/src/lib/estacao/motor'

it('liga o motor uma vez, sem reduzir o volume, e registra as ferramentas', async () => {
  const a = iniciarMotor()
  const b = iniciarMotor()
  expect(a).toBe(b)
  await a
  expect(falso.initCore).toHaveBeenCalledTimes(1)
  expect(falso.initCore).toHaveBeenCalledWith({
    rendering: {
      preferSizeOverAccuracy: false,
      webGlContextCount: 1, // N2-01: o navegador so aceita 16 na pagina toda
      lossyDownsampling: { final: false, interactive: false, interleavedLoading: false },
    },
  })
  expect(falso.providers).toHaveBeenCalled()
  // leitores em paralelo: metade dos nucleos, entre 1 e 4
  const { maxWebWorkers } = falso.initLoader.mock.calls[0][0] as { maxWebWorkers: number }
  expect(maxWebWorkers).toBeGreaterThanOrEqual(1)
  expect(maxWebWorkers).toBeLessThanOrEqual(4)
  expect(falso.registerLoader).toHaveBeenCalledWith('cornerstoneStreamingImageVolume', expect.any(Function))
  // 05/12/2026 (item 4): o volume e pedido EM FILA (nunca todos os cortes de uma vez)
  expect(PEDIDOS_SIMULTANEOS).toBe(16)
  expect(falso.limite).toHaveBeenCalledWith('prefetch', 16)
  expect(falso.limite).toHaveBeenCalledWith('thumbnail', 16)
  expect(falso.initTools).toHaveBeenCalled()
  // cada ferramenta tentada uma vez; a ja registrada nao derruba as outras
  expect(falso.addTool).toHaveBeenCalledTimes(Object.keys(FERRAMENTAS).length)
  expect(FERRAMENTAS.linhas).toBe('Crosshairs')
})

// N2-01 (com a placa de verdade: estacao-real/reabrir.spec.ts)
it('fechar o motor solta a imagem 3D guardada e a área de desenho, mesmo se o motor já tiver caído', () => {
  const ordem: string[] = []
  const loseContext = vi.fn(() => { ordem.push('area') })
  falso.limparTexturas.mockImplementation(() => { ordem.push('textura') })
  const area = { getOpenGLRenderWindow: () => ({ getCanvas: () => ({ getContext: () => ({ canvas: new EventTarget(), isContextLost: () => false, getExtension: () => ({ loseContext }) }) }) }) }
  const motor = { destroy: () => { ordem.push('motor'); throw new Error('ja destruido') }, _implementation: { contextPool: { getAllContexts: () => [area] } } }
  destruirMotor(motor, 'aberto')
  expect(ordem).toEqual(['motor', 'textura', 'area']) // a textura sai enquanto a area dela existe
  destruirMotor({ destroy: () => undefined }, 'semImagem')
  destruirMotor({ destroy: () => undefined })
  expect(falso.limparTexturas).toHaveBeenCalledTimes(1)
})

// RDX-103 (com o motor de verdade: estacao-real/reabrir.spec.ts)
it('sem área de desenho: recusada pelo navegador, tomada de volta ou no prazo da biblioteca', () => {
  const motor = (gl: unknown) => ({ _implementation: { contextPool: { getAllContexts: () => [{ getOpenGLRenderWindow: () => ({ getCanvas: () => ({ getContext: () => gl }) }) }] } } })
  const boa = { isContextLost: () => false }
  expect(semAreaDeDesenho(motor(boa))).toBe(false)
  expect(semAreaDeDesenho(motor(null))).toBe(true)
  expect(semAreaDeDesenho(motor({ isContextLost: () => true }))).toBe(true)
  falso.bloqueado = true
  expect(semAreaDeDesenho(motor(boa))).toBe(true)
  falso.bloqueado = false
})

it('conferir se o navegador voltou a desenhar não deixa área presa', () => {
  const loseContext = vi.fn()
  let gl: unknown = { canvas: new EventTarget(), isContextLost: () => false, getExtension: () => ({ loseContext }) }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) })
  try {
    expect(navegadorDesenha()).toBe(true)
    expect(loseContext).toHaveBeenCalledTimes(1)
    falso.bloqueado = true
    expect(navegadorDesenha()).toBe(false) // no prazo, nem pede
    falso.bloqueado = false
    gl = null
    expect(navegadorDesenha()).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('RDX-065: com a pintura aberta os cortes cedem a internet, e mais ainda durante o salvamento', async () => {
  await iniciarMotor()
  vi.useFakeTimers()
  vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined })
  try {
    const limite = () => falso.limite.mock.calls.filter(([tipo]) => tipo === 'prefetch').at(-1)![1]
    const antes = falso.limite.mock.calls.length
    const fechar = pintorAberto()
    expect(limite()).toBe(4)
    // trocar de corte remonta o pintor: nao pode soltar 12 pedidos no meio
    fechar()
    const fecharDois = pintorAberto()
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(4)
    expect(falso.limite.mock.calls.slice(antes)).not.toContainEqual(['prefetch', 16])

    // o salvamento: menos na hora, e so volta depois da resposta
    let responder!: (s: never) => void
    const d = { usuario: 1, ficha: 2, camada: 'pessoal' as const, id: 3 }
    const salvo = salvarPintura(d, 'm', { confirmada: null, versao: null }, () => new Promise((ok) => { responder = ok }))
    expect(limite()).toBe(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(limite()).toBe(1) // nunca zero: a carga nao para
    responder({ id: 3 } as never)
    await salvo
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(4)

    // criar a estrutura tambem passa na frente, e a falha devolve a vez
    let falhar!: (e: Error) => void
    const criada = criarComAviso({ ficha: 2, camada: 'pessoal' }, () => new Promise((_, nao) => { falhar = nao })).catch(() => 'falhou')
    expect(limite()).toBe(1)
    falhar(new Error('rede'))
    expect(await criada).toBe('falhou')
    fecharDois()
    fecharDois() // repetir nao conta duas vezes
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(16)
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
