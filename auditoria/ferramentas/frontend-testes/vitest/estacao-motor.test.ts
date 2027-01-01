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
    acordarFila: vi.fn(),
    limparTexturas: vi.fn(),
    bloqueado: false,
    volumes: { aberto: { textureSets: [{}] }, semImagem: { textureSets: [] } } as Record<string, unknown>,
    ferramenta,
    Motor: class {
      quadros = ['axial', 'tresD']
      perdida = false
      destruido = false
      derrubada = 0
      constructor(public id: string) {}
      tela = new EventTarget()
      /** a placa cai e, 1 s depois, o navegador devolve a area: isContextLost() volta a dizer que esta tudo bem */
      cairEVoltar() { this.perdida = true; this.tela.dispatchEvent(new Event('webglcontextlost')); this.perdida = false }
      gl = { canvas: this.tela, isContextLost: () => this.perdida, getExtension: () => ({ loseContext: () => { this.derrubada += 1 } }) }
      _implementation = { contextPool: { getAllContexts: () => [{ getOpenGLRenderWindow: () => ({ getCanvas: () => Object.assign(this.tela, { getContext: () => this.gl }) }) }] } }
      getViewports() { return this.quadros.map((id) => ({ id })) }
      disableElement(id: string) { this.quadros = this.quadros.filter((q) => q !== id) }
      destroy() { this.destruido = true }
    },
  }
})

vi.mock('@cornerstonejs/core', () => ({
  RenderingEngine: falso.Motor,
  init: falso.initCore,
  volumeLoader: { registerUnknownVolumeLoader: falso.registerUnknown, registerVolumeLoader: falso.registerLoader },
  cornerstoneStreamingImageVolumeLoader: () => undefined,
  Enums: { RequestType: { Interaction: 'interaction', Thumbnail: 'thumbnail', Prefetch: 'prefetch' } },
  cache: { getVolume: (id: string) => falso.volumes[id] },
  ImageVolume: { clearTextureSets: falso.limparTexturas },
  isWebGLBlocked: () => falso.bloqueado,
  imageLoadPoolManager: { setMaxSimultaneousRequests: falso.limite, startGrabbing: falso.acordarFila },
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

import { criarComAviso, criarComTraco, pintorAberto, salvarPintura } from '../../../../frontend/src/lib/pinturaPendente'
import { FERRAMENTAS, PEDIDOS_SIMULTANEOS, MAXIMO_DE_GUARDADOS, destruirMotor, devolverMotor, entrarNoMotor2d, navegadorDesenha, pedirMotor, porQueNaoDesenha, sairDoMotor2d, semAreaDeDesenho, iniciarMotor } from '../../../../frontend/src/lib/estacao/motor'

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

// RDX-131 (com o motor de verdade: estacao-real/motor-reaproveitado.spec.ts)
type Falso = InstanceType<typeof falso.Motor>
const pedir = (uso: 'estacao' | 'visor2d' = 'estacao') => pedirMotor(uso) as unknown as Falso
const devolver = (m: Falso, o?: Parameters<typeof devolverMotor>[2], uso: 'estacao' | 'visor2d' = 'estacao') => devolverMotor(m as never, uso, o)
it('RDX-131: o motor devolvido sai vazio, não derruba a área e serve à próxima tela do mesmo uso', () => {
  falso.limparTexturas.mockClear()
  const a = pedir()
  devolver(a, { volumeId: 'aberto' })
  expect([a.quadros, a.destruido, a.derrubada]).toEqual([[], false, 0])
  expect(falso.limparTexturas).toHaveBeenCalledTimes(1) // a imagem 3D sai da placa
  const visor = pedir('visor2d')
  expect(visor).not.toBe(a) // cada uso com o seu
  expect(pedir()).toBe(a)
  expect(pedir()).not.toBe(a) // um motor, uma tela de cada vez
  devolver(visor, undefined, 'visor2d')
  expect(pedir('visor2d')).toBe(visor)
})
it('RDX-131: motor cuja placa parou não volta: nem devolvido, nem esperando', () => {
  const [a, b] = [pedir(), pedir()]
  a.perdida = true
  devolver(a)
  expect(a.destruido).toBe(true)
  devolver(b)
  b.perdida = true
  const novo = pedir()
  expect(novo).not.toBe(b)
  expect(b.destruido).toBe(true)
  expect(a.derrubada + b.derrubada).toBe(0) // ja estavam perdidas
})
it('RDX-131: a placa caiu e o navegador devolveu a área: o motor não serve mais, esteja em uso ou guardado', () => {
  const [a, b] = [pedir(), pedir()]
  a.cairEVoltar()
  expect(semAreaDeDesenho(a)).toBe(true)
  devolver(a)
  expect(a.destruido).toBe(true)
  devolver(b)
  b.cairEVoltar()
  const novo = pedir()
  expect(novo).not.toBe(b)
  expect(b.destruido).toBe(true)
  expect([a.derrubada, b.derrubada]).toEqual([1, 1]) // a area devolvida nao fica presa
})
// RDX-311 (com o motor de verdade: estacao-real/mosaico-de-10.spec.ts)
it('RDX-311: as imagens 2D abertas dividem um motor; fechar uma tira só o quadro dela, e a última o guarda', () => {
  const entrar = (q: string) => entrarNoMotor2d(q) as unknown as Falso
  const sair = (m: Falso, q: string) => sairDoMotor2d(m as never, q)
  const m = entrar('a')
  m.quadros = ['a', 'b', 'c']
  expect([entrar('b'), entrar('c')]).toEqual([m, m])
  sair(m, 'b')
  sair(m, 'b') // de novo: nada
  expect(m.quadros).toEqual(['a', 'c'])
  sair(m, 'a')
  sair(m, 'c')
  expect([m.quadros, m.destruido, m.derrubada]).toEqual([[], false, 0])
  expect(entrar('d')).toBe(m) // guardado, e reaproveitado

  // a placa parou: quem tenta de novo ganha outro, e o velho so fecha com o ultimo que ficou nele
  entrar('e')
  m.quadros = ['d', 'e']
  m.cairEVoltar()
  const novo = entrar('d2')
  expect(novo).not.toBe(m)
  expect(entrar('e2')).toBe(novo)
  sair(m, 'd')
  expect(m.destruido).toBe(false)
  sair(m, 'e')
  expect([m.destruido, novo.destruido]).toEqual([true, false])
  sair(novo, 'd2')
  sair(novo, 'e2')
})

it('RDX-131: devolver duas vezes não entrega o mesmo motor a duas telas', () => {
  const a = pedir()
  devolver(a)
  devolver(a)
  expect(pedir()).toBe(a)
  expect(pedir()).not.toBe(a)
})
it('RDX-131: com um volume ainda sendo posto nos quadros, o motor só volta a ser usado depois', async () => {
  const a = pedir()
  let terminou!: () => void
  devolver(a, { terminar: new Promise<void>((ok) => { terminou = ok }) })
  expect(a.quadros).toEqual([]) // esvaziado na hora: os elementos da tela ja sao de outra cena
  const b = pedir()
  expect(b).not.toBe(a)
  terminou()
  await Promise.resolve()
  await Promise.resolve()
  expect(pedir()).toBe(a)
})
it('RDX-131: guarda poucos: depois de uma grade com muitas imagens, os que sobram são fechados de vez', () => {
  const todos = Array.from({ length: MAXIMO_DE_GUARDADOS + 3 }, () => pedir('visor2d'))
  todos.forEach((m) => devolver(m, undefined, 'visor2d'))
  expect(todos.map((m) => m.destruido)).toEqual(todos.map((_, i) => i < 3))
  expect(todos.map((m) => m.derrubada)).toEqual(todos.map((_, i) => (i < 3 ? 1 : 0)))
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
    loseContext.mockClear()
    expect(porQueNaoDesenha()).toBeNull()
    expect(loseContext).toHaveBeenCalledTimes(1)
    falso.bloqueado = true
    expect(navegadorDesenha()).toBe(false) // no prazo, nem pede
    expect(porQueNaoDesenha()).toBe('recusou') // tem prazo para voltar
    falso.bloqueado = false
    gl = null
    expect(navegadorDesenha()).toBe(false)
    expect(porQueNaoDesenha()).toBe('semWebgl')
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
    await vi.advanceTimersByTimeAsync(10_000)
    expect(limite()).toBe(1) // nunca zero: a carga nao para
    falso.acordarFila.mockClear()
    responder({ id: 3 } as never)
    await salvo
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(4)
    // RDX-130: o corte que estava a caminho pode ter travado, e so ele acordaria a fila
    expect(falso.acordarFila).toHaveBeenCalledTimes(1)
    expect(falso.acordarFila.mock.invocationCallOrder[0]).toBeGreaterThan(falso.limite.mock.invocationCallOrder.at(-1)!)

    // criar a estrutura tambem passa na frente, e a falha devolve a vez
    let falhar!: (e: Error) => void
    const criada = criarComAviso({ ficha: 2, camada: 'pessoal' }, () => new Promise((_, nao) => { falhar = nao })).catch(() => 'falhou')
    expect(limite()).toBe(1)
    falhar(new Error('rede'))
    expect(await criada).toBe('falhou')
    fecharDois()
    fecharDois() // repetir nao conta duas vezes
    falso.acordarFila.mockClear()
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(16)
    expect(falso.acordarFila).toHaveBeenCalledTimes(1) // e a fila sabe que pode pedir os 16
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('RDX-130: salvamento sem resposta, ou esperando para tentar de novo, nao segura a carga', async () => {
  await iniciarMotor()
  vi.useFakeTimers()
  vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined })
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 1, nome: 'Teste', email: 't@teste.example', perfil: 'curador', plano: 'workstation', foto_perfil_url: null }), { status: 200, headers: { 'content-type': 'application/json' } }))
  const limite = () => falso.limite.mock.calls.filter(([tipo]) => tipo === 'prefetch').at(-1)![1]
  const fechar = pintorAberto()
  try {
    // o servidor nunca responde: depois do prazo a carga volta ao ritmo da pintura aberta
    let responder!: (s: never) => void
    const d = { usuario: 1, ficha: 2, camada: 'pessoal' as const, id: 9 }
    const salvo = salvarPintura(d, 'm', { confirmada: null, versao: null }, () => new Promise((ok) => { responder = ok }))
    await vi.advanceTimersByTimeAsync(14_000)
    pintorAberto()() // trocar de corte remonta o pintor: o prazo nao recomeca
    expect(limite()).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(limite()).toBe(4)
    // um traco novo atras do travado passa na frente quando sai
    void salvarPintura(d, 'n', { confirmada: null, versao: null }, vi.fn())
    expect(limite()).toBe(4)
    responder({ id: 9 } as never)
    await vi.advanceTimersByTimeAsync(0)
    expect(limite()).toBe(1)
    responder({ id: 9 } as never)
    await salvo
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(4)

    // a criacao que falhou: entre uma tentativa e outra nao ha nada a caminho
    let tentativa!: { falhar: (e: Error) => void; certo: (s: never) => void }
    const criar = () => new Promise<never>((certo, falhar) => { tentativa = { certo, falhar } })
    const nasce = criarComTraco({ ficha: 2, camada: 'pessoal' }, { usuario: 1, nome: 'Dente', mascara: () => 'm', criar, procurar: async () => undefined })
    expect(limite()).toBe(1)
    tentativa.falhar(Object.assign(new Error('fora'), { status: 503 }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(4)
    await vi.advanceTimersByTimeAsync(4500) // 5 s: tenta de novo, e volta a passar na frente
    expect(limite()).toBe(1)
    tentativa.certo({ id: 10 } as never)
    await nasce
    await vi.advanceTimersByTimeAsync(1000)
    expect(limite()).toBe(4)
  } finally {
    fechar()
    await vi.advanceTimersByTimeAsync(1000)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
