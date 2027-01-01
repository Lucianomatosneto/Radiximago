// @vitest-environment node
//
// MOTOR 2D (13/12/2026): monta uma serie numa pilha (StackViewport) do
// Cornerstone. Aqui o Cornerstone e SIMULADO (o motor de verdade precisa de
// canvas/WebGL): confere-se que a pilha e montada, que trocar a ferramenta
// ativa o botao esquerdo e que destruir desliga grupo e motor.
import { describe, it, expect, vi, beforeEach } from 'vitest'

// vi.mock e icado para o topo do arquivo; por isso os dublês do Cornerstone
// precisam nascer dentro de vi.hoisted (que roda antes), senao o mock nao os ve.
const h = vi.hoisted(() => {
  const chamadas = {
    enableElement: [] as { type: string }[],
    setStack: [] as { ids: string[]; i?: number }[],
    ativadas: [] as { nome: string; bind: unknown[] }[],
    passivas: [] as string[],
    grupoDestruido: [] as string[],
    motorDestruido: 0,
    semArea: false,
    paraNaCarga: false,
    nuncaChega: false,
    grupoViewport: [] as string[],
    pilhaFalha: false,
    rot: 0,
    rotacoes: [] as number[],
    eventos: [] as string[],
    temImagem: true,
    desenhada: {} as { origin?: number[]; spacing?: number[] },
    resizes: [] as (string | boolean)[][],
    roDesconectado: false,
    // janela de seguranca: tons da imagem, janela atual e janelas aplicadas
    tons: [0, 25, 50, 75, 100] as number[],
    voiAtual: { lower: 0, upper: 100 } as { lower: number; upper: number } | null,
    voiAplicada: [] as { lower: number; upper: number }[],
    // inversao de cores e reset (lote 4)
    invert: false,
    invertSets: [] as boolean[],
    resetCamera: 0,
    resetProperties: 0,
    // anotacoes (regua/angulo) por nome de ferramenta, para medidas()
    anotacoes: {} as Record<string, unknown[]>,
    configs: {} as Record<string, unknown>,
    // tamanho do pixel de cada imagem e todas as anotacoes da pagina
    pixel: {} as Record<string, number | undefined>,
    canto: {} as Record<string, readonly number[] | undefined>,
    todas: [] as unknown[],
  }
  const vpFake = {
    setStack: async (ids: string[], i?: number) => { if (chamadas.pilhaFalha) throw new Error('rede'); chamadas.setStack.push({ ids, i }); if (chamadas.paraNaCarga) chamadas.semArea = true; if (chamadas.nuncaChega) await new Promise(() => undefined) },
    render: () => {},
    getRotation: () => chamadas.rot,
    setRotation: (g: number) => { chamadas.rot = g; chamadas.rotacoes.push(g) },
    getCurrentImageId: () => (chamadas.temImagem ? 'img1' : undefined),
    getImageData: () => (chamadas.temImagem ? { dimensions: [100, 100, 1], scalarData: chamadas.tons, ...chamadas.desenhada } : undefined),
    getProperties: () => ({ voiRange: chamadas.voiAtual ?? undefined, invert: chamadas.invert }),
    setProperties: (p: { voiRange?: { lower: number; upper: number }; invert?: boolean }) => {
      if (p.voiRange) chamadas.voiAplicada.push(p.voiRange)
      if (typeof p.invert === 'boolean') { chamadas.invert = p.invert; chamadas.invertSets.push(p.invert) }
    },
    resetCamera: () => { chamadas.resetCamera += 1 },
    resetProperties: () => { chamadas.resetProperties += 1 },
    resetCameraForResize: () => { chamadas.resizes.push(['quadro']) },
    worldToCanvas: (w: number[]) => [w[0], w[1]] as [number, number],
    canvasToWorld: (c: number[]) => [c[0], c[1], 0],
  }
  const grupoFake = {
    addViewport: (_vp: string, motor: string) => { chamadas.grupoViewport.push(motor) },
    addTool: (nome: string, config?: unknown) => { chamadas.configs[nome] = config },
    setToolActive: (nome: string, opc: { bindings: unknown[] }) => chamadas.ativadas.push({ nome, bind: opc.bindings }),
    setToolPassive: (nome: string) => chamadas.passivas.push(nome),
  }
  class RenderingEngineFake {
    id = 'motor-do-visor'
    enableElement(opc: { type: string }) { chamadas.enableElement.push(opc) }
    getViewport() { return vpFake }
    resize(...como: boolean[]) { chamadas.resizes.push(['motor', ...como]) }
    destroy() { chamadas.motorDestruido += 1 }
  }
  return { chamadas, grupoFake, RenderingEngineFake, eventTarget: new EventTarget() }
})

vi.mock('../../../../frontend/src/lib/estacao/motor', () => ({
  iniciarMotor: async () => {},
  entrarNoMotor2d: () => new h.RenderingEngineFake(),
  sairDoMotor2d: (m: { destroy: () => void }) => m.destroy(),
  conhecerPlaca: () => undefined,
  semAreaDeDesenho: () => h.chamadas.semArea,
  core: {
    eventTarget: h.eventTarget,
    RenderingEngine: h.RenderingEngineFake,
    metaData: { get: (_m: string, id: string) => ({ columnPixelSpacing: h.chamadas.pixel[id], imagePositionPatient: h.chamadas.canto[id] }) },
    Enums: { ViewportType: { STACK: 'stack' }, Events: { CAMERA_MODIFIED: 'cam', IMAGE_RENDERED: 'rend', WEBGL_CONTEXT_LOST: 'perdeu' } },
  },
  tools: {
    Enums: { MouseBindings: { Primary: 1, Secondary: 2, Auxiliary: 4, Wheel: 'wheel' } },
    ToolGroupManager: {
      createToolGroup: () => h.grupoFake,
      destroyToolGroup: (id: string) => h.chamadas.grupoDestruido.push(id),
    },
    annotation: {
      state: {
        getAnnotations: (nome: string) => h.chamadas.anotacoes[nome] ?? [],
        getAllAnnotations: () => h.chamadas.todas,
      },
    },
  },
  FERRAMENTAS: { janela: 'WindowLevel', mover: 'Pan', zoom: 'Zoom', cortes: 'StackScroll', distancia: 'Length', angulo: 'Angle' },
}))

import { montarVisor2d, janelaDeSeguranca } from '../../../../frontend/src/lib/estacao/motor2d'

const c = h.chamadas
const elemento = {
  clientWidth: 200,
  clientHeight: 150,
  addEventListener: (n: string) => c.eventos.push(`add:${n}`),
  removeEventListener: (n: string) => c.eventos.push(`rm:${n}`),
} as unknown as HTMLDivElement

// ResizeObserver nao existe no ambiente node; simula para o observador de
// tamanho do motor2d (observe dispara o callback na hora)
class ResizeObserverStub {
  cb: () => void
  constructor(cb: () => void) { this.cb = cb }
  observe() { this.cb() }
  disconnect() { c.roDesconectado = true }
}
;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub

describe('montarVisor2d', () => {
  // RDX-103: cada motor pede uma area de desenho da placa; nenhuma pode ficar presa
  it('a tela fechou enquanto o motor ligava: nem pede a área de desenho', async () => {
    await expect(montarVisor2d(elemento, ['a'], 0, '', { sinal: AbortSignal.abort() })).rejects.toThrow()
    expect(c.enableElement).toHaveLength(0)
  })
  it('a placa parou com a imagem aberta: avisa, só pela própria imagem e nunca depois de fechar', async () => {
    const aoPerderImagem = vi.fn()
    const visor = await montarVisor2d(elemento, ['a'], 0, '', { aoPerderImagem })
    const meu = c.grupoViewport.at(-1)
    const perder = (id?: string) => h.eventTarget.dispatchEvent(new CustomEvent('perdeu', { detail: { renderingEngineId: id } }))
    perder('radix-estacao-1')
    expect(aoPerderImagem).not.toHaveBeenCalled()
    perder(meu)
    expect(aoPerderImagem).toHaveBeenCalledTimes(1)
    visor.destruir()
    perder(meu)
    expect(aoPerderImagem).toHaveBeenCalledTimes(1)
  })
  it('a tela fechou com a primeira imagem ainda na fila: solta a área na hora, sem esperar por ela', async () => {
    c.nuncaChega = true
    const saida = new AbortController()
    try {
      const montando = montarVisor2d(elemento, ['a'], 0, '', { sinal: saida.signal })
      const fim = expect(montando).rejects.toThrow()
      await vi.waitFor(() => expect(c.setStack).toHaveLength(1))
      expect(c.motorDestruido).toBe(0)
      saida.abort()
      await fim
      expect(c.motorDestruido).toBe(1)
    } finally {
      c.nuncaChega = false
    }
  })
  it('a placa parou enquanto a primeira imagem baixava: solta o motor e avisa quem chamou', async () => {
    c.paraNaCarga = true
    try {
      await expect(montarVisor2d(elemento, ['a'])).rejects.toThrow('a placa parou')
      expect(c.motorDestruido).toBe(1)
    } finally {
      c.paraNaCarga = c.semArea = false
    }
  })
  it.each(['semArea', 'pilhaFalha'] as const)('não deu para desenhar (%s): solta o motor e avisa quem chamou', async (motivo) => {
    c[motivo] = true
    try {
      await expect(montarVisor2d(elemento, ['a'])).rejects.toThrow()
      expect(c.motorDestruido).toBe(1)
    } finally {
      c[motivo] = false
    }
  })

  beforeEach(() => {
    c.enableElement.length = 0
    c.setStack.length = 0
    c.ativadas.length = 0
    c.passivas.length = 0
    c.grupoDestruido.length = 0
    c.motorDestruido = 0
    c.rot = 0
    c.rotacoes.length = 0
    c.eventos.length = 0
    c.temImagem = true
    c.resizes = []
    c.roDesconectado = false
    c.tons = [0, 25, 50, 75, 100]
    c.voiAtual = { lower: 0, upper: 100 }
    c.voiAplicada.length = 0
    c.anotacoes = {}
  })

  it.each([['mm', 'não calibrado', '138,20 mm (não calibrado)'], ['mm', '', '138,20 mm'], ['px', 'não calibrado', '138,20 px']])('N1-04: régua em %s com marca "%s"', async (unit, marca, texto) => {
    await montarVisor2d(elemento, ['a'], 0, marca)
    const { getTextLines } = c.configs.Length as { getTextLines: (d: unknown, alvo: string) => string[] | undefined }
    expect(getTextLines({ cachedStats: { x: { length: 138.2, unit } } }, 'x')).toEqual([texto])
    expect(getTextLines({ cachedStats: {} }, 'x')).toBeUndefined() // ainda desenhando
  })

  it('RDX-037: escala trocada sem recarregar: a regua volta ao mesmo ponto da imagem e perde o valor antigo', async () => {
    const regua = (toolName: string, referencedImageId: string) => ({
      metadata: { toolName, referencedImageId }, invalidated: false,
      data: { cachedStats: { x: { length: 17 } }, handles: { points: [[10, 20, 0], [27, 20, 0]], textBox: { worldPosition: [30, 20, 0] } } },
    })
    const [minha, outraImagem, outraFerramenta] = [regua('Length', 'foto'), regua('Length', 'outra'), regua('EllipticalROI', 'foto')]
    c.pixel = { foto: undefined, outra: 0.5 }
    c.todas = [minha, outraImagem, outraFerramenta]
    await montarVisor2d(elemento, ['foto']) // o arquivo nao informa: 1 por pixel
    expect(minha.data.cachedStats).toEqual({ x: { length: 17 } }) // mesma escala: nada muda
    c.pixel.foto = 0.3
    await montarVisor2d(elemento, ['foto'])
    expect(minha.data.handles.points).toEqual([[3, 6, 0], [expect.closeTo(8.1, 6), 6, 0]])
    expect(minha.data.handles.textBox.worldPosition).toEqual([9, 6, 0])
    expect([minha.data.cachedStats, minha.invalidated]).toEqual([{}, true])
    for (const a of [outraImagem, outraFerramenta]) expect(a.data.cachedStats).toEqual({ x: { length: 17 } })
    await montarVisor2d(elemento, ['foto']) // de novo, na mesma escala: nao aplica duas vezes
    expect(minha.data.handles.points[0]).toEqual([3, 6, 0])
  })

  // RDX-150: com o tamanho do pixel no arquivo, o canto da imagem muda junto; sem ele, fica
  it.each([['com', 0.5, 1, [-6, 8, 0], [-12, 16, 0]], ['sem', undefined, 0.3, [-6, 8, 0], [-6, 8, 0]]] as const)(
    'escala trocada em imagem que nao comeca no zero, %s tamanho de pixel no arquivo: a regua fica no mesmo pixel', async (nome, antes, depois, canto, cantoNovo) => {
      const id = `canto-${nome}`
      const naImagem = (p: number[], c0: readonly number[], pixel: number) => [(p[0] - c0[0]) / pixel, (p[1] - c0[1]) / pixel]
      const regua = { metadata: { toolName: 'Length', referencedImageId: id }, invalidated: false, data: { cachedStats: {}, handles: { points: [[canto[0] + 30 * (antes ?? 1), canto[1] + 20 * (antes ?? 1), 0]] } } }
      c.pixel = { [id]: antes }
      c.canto = { [id]: canto }
      c.todas = [regua]
      await montarVisor2d(elemento, [id])
      c.pixel[id] = depois
      c.canto = { [id]: cantoNovo }
      await montarVisor2d(elemento, [id])
      const [coluna, linha] = naImagem(regua.data.handles.points[0], cantoNovo, depois)
      expect([coluna, linha]).toEqual([expect.closeTo(30, 6), expect.closeTo(20, 6)])
    })

  it('monta a pilha e deixa a janela (brilho/contraste) no botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a', 'b'])
    expect(c.enableElement[0].type).toBe('stack')
    expect(c.setStack[0]).toEqual({ ids: ['a', 'b'], i: 0 })
    const janela = c.ativadas.find((a) => a.nome === 'WindowLevel')
    expect(janela?.bind).toEqual([{ mouseButton: 1 }])
    const cortes = c.ativadas.find((a) => a.nome === 'StackScroll')
    expect(cortes?.bind).toEqual([{ mouseButton: 'wheel' }])
    visor.destruir()
  })

  it('espera o quadro ter tamanho antes de ligar (1a celula do mosaico nao abre preta)', async () => {
    // erro #2: a 1a celula do mosaico montava num quadro 0x0 e abria preta.
    // Aqui o quadro comeca 0x0 e so ganha tamanho na 2a leitura (como quando a
    // grade se dimensiona); o motor2d so deve ligar o Cornerstone DEPOIS disso.
    let leituras = 0
    const semTamanho = {
      get clientWidth() {
        leituras++
        return leituras <= 1 ? 0 : 200
      },
      get clientHeight() {
        return leituras <= 1 ? 0 : 150
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as HTMLDivElement
    const visor = await montarVisor2d(semTamanho, ['a'])
    // chegou a ligar (nao ficou preso no quadro 0x0) e so uma vez
    expect(c.enableElement.length).toBe(1)
    expect(c.setStack.at(-1)).toEqual({ ids: ['a'], i: 0 })
    visor.destruir()
  })

  it('corte inicial: abre no indice pedido (previa do corte do meio) e limita ao intervalo valido', async () => {
    const v1 = await montarVisor2d(elemento, ['a', 'b', 'c', 'd', 'e'], 2)
    expect(c.setStack.at(-1)).toEqual({ ids: ['a', 'b', 'c', 'd', 'e'], i: 2 })
    v1.destruir()
    // acima do fim -> ultimo corte; abaixo de 0 -> primeiro corte
    const v2 = await montarVisor2d(elemento, ['a', 'b'], 99)
    expect(c.setStack.at(-1)).toEqual({ ids: ['a', 'b'], i: 1 })
    v2.destruir()
    const v3 = await montarVisor2d(elemento, ['a', 'b'], -5)
    expect(c.setStack.at(-1)).toEqual({ ids: ['a', 'b'], i: 0 })
    v3.destruir()
  })

  it('janela de seguranca: re-janela quando a imagem abriria preta', async () => {
    c.tons = [0, 500, 1000, 1500, 2000]
    c.voiAtual = { lower: 3000, upper: 4000 } // toda ACIMA dos dados -> tela preta
    const visor = await montarVisor2d(elemento, ['a'])
    expect(c.voiAplicada.at(-1)).toEqual({ lower: 0, upper: 2000 })
    visor.destruir()
  })

  it('janela de seguranca: mantem a janela quando ela ja mostra a imagem', async () => {
    c.tons = [0, 500, 1000, 1500, 2000]
    c.voiAtual = { lower: 200, upper: 1800 } // cruza os dados -> serve, nao mexe
    const visor = await montarVisor2d(elemento, ['a'])
    expect(c.voiAplicada).toHaveLength(0)
    visor.destruir()
  })

  it('medidas() le a regua (Length) e o angulo (Angle) do visor', async () => {
    c.anotacoes = {
      Length: [{ annotationUID: 'd1', data: { cachedStats: { img1: { length: 12.5, unit: 'mm' } } } }],
      Angle: [{ annotationUID: 'a1', data: { cachedStats: { img1: { angle: 90 } } } }],
    }
    const visor = await montarVisor2d(elemento, ['a'])
    expect(visor.medidas()).toEqual([
      { uid: 'd1', tipo: 'distancia', valor: 12.5, unidade: 'mm' },
      { uid: 'a1', tipo: 'angulo', valor: 90, unidade: '°' },
    ])
    visor.destruir()
  })

  it('medidas() marca px quando a serie nao tem escala fisica', async () => {
    c.anotacoes = {
      Length: [{ annotationUID: 'd2', data: { cachedStats: { img1: { length: 443, unit: 'px' } } } }],
    }
    const visor = await montarVisor2d(elemento, ['a'])
    expect(visor.medidas()).toEqual([{ uid: 'd2', tipo: 'distancia', valor: 443, unidade: 'px' }])
    visor.destruir()
  })

  it('medidas() devolve lista vazia quando nao ha anotacoes', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    expect(visor.medidas()).toEqual([])
    visor.destruir()
  })

  it('aplicarFerramenta(zoom) poe o zoom no botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.ativadas.length = 0
    visor.aplicarFerramenta('zoom')
    const zoom = c.ativadas.find((a) => a.nome === 'Zoom')
    expect(zoom?.bind).toEqual([{ mouseButton: 1 }])
    visor.destruir()
  })

  it('aplicarFerramenta(cortes) mantem a roda e ganha o botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.ativadas.length = 0
    visor.aplicarFerramenta('cortes')
    const cortes = c.ativadas.find((a) => a.nome === 'StackScroll')
    expect(cortes?.bind).toEqual([{ mouseButton: 1 }, { mouseButton: 'wheel' }])
    visor.destruir()
  })

  it('regua e angulo viram as ferramentas Length/Angle no botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.ativadas.length = 0
    visor.aplicarFerramenta('regua')
    expect(c.ativadas.find((a) => a.nome === 'Length')?.bind).toEqual([{ mouseButton: 1 }])
    c.ativadas.length = 0
    visor.aplicarFerramenta('angulo')
    expect(c.ativadas.find((a) => a.nome === 'Angle')?.bind).toEqual([{ mouseButton: 1 }])
    visor.destruir()
  })

  it('girar soma ao giro atual e aplica no viewport', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.rotacoes.length = 0
    visor.girar(90)
    expect(c.rotacoes.at(-1)).toBe(90)
    visor.girar(90)
    expect(c.rotacoes.at(-1)).toBe(180)
    visor.girar(270) // (180 + 270) % 360 = 90
    expect(c.rotacoes.at(-1)).toBe(90)
    visor.destruir()
  })

  it('inverter liga e desliga a inversao de cores (lote 4)', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.invertSets.length = 0
    visor.inverter()
    expect(c.invertSets.at(-1)).toBe(true)
    visor.inverter()
    expect(c.invertSets.at(-1)).toBe(false)
    visor.destruir()
  })

  it('restaurar reseta camera e propriedades e zera o giro (lote 4)', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.resetCamera = 0
    c.resetProperties = 0
    c.rotacoes.length = 0
    visor.restaurar()
    expect(c.resetProperties).toBe(1)
    expect(c.resetCamera).toBe(1)
    expect(c.rotacoes.at(-1)).toBe(0)
    visor.destruir()
  })

  it('vista projeta coord. da imagem (0-1) para pixel de tela, acompanhando a camera', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    const v = visor.vista()
    expect(v).not.toBeNull()
    expect(v!.largura).toBe(200)
    expect(v!.altura).toBe(150)
    // o meio de 100 x 100 pixels: o ponto zero do motor e o MEIO do primeiro pixel
    expect(v!.paraTela(0.5, 0.5)).toEqual([49.5, 49.5])
    // RDX-353: pixel de 1,0 mm entre colunas e 0,5 entre linhas, e o canto fora do zero
    c.desenhada = { origin: [10, 20, 0], spacing: [1, 0.5, 1] }
    const w = visor.vista()!
    expect(w.paraTela(1, 1)).toEqual([109.5, 69.75])
    expect(w.telaParaImagem(109.5, 69.75)).toEqual([1, 1])
    c.desenhada = {}
    visor.destruir()
  })

  it('telaParaImagem converte pixel de tela em coord. relativa (inverso de paraTela)', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    const v = visor.vista()!
    // canvasToWorld([50,50]) -> [50,50,0]; worldToImageCoords -> [50,50]; /100 -> [0.5,0.5]
    expect(v.telaParaImagem(49.5, 49.5)).toEqual([0.5, 0.5])
    visor.destruir()
  })

  it('vista devolve null quando nao ha imagem', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.temImagem = false
    expect(visor.vista()).toBeNull()
    visor.destruir()
  })

  it('assinarVista escuta camera/render e o cancelador remove os ouvintes', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.eventos.length = 0
    const cancelar = visor.assinarVista(() => {})
    expect(c.eventos).toContain('add:cam')
    expect(c.eventos).toContain('add:rend')
    cancelar()
    expect(c.eventos).toContain('rm:cam')
    expect(c.eventos).toContain('rm:rend')
    visor.destruir()
  })

  it('redimensiona e reenquadra o Cornerstone quando o quadro muda de tamanho', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    // observe() disparou o resize. RDX-311: o motor e de todas as imagens abertas, entao ele
    // mantem a camera de todas (true) e so a deste quadro e reajustada
    expect(c.resizes).toEqual([['motor', true, true], ['quadro']])
    expect(c.rotacoes).toEqual([]) // imagem sem giro: nada a refazer
    visor.destruir()
    // reajustar a camera desfaz o giro na biblioteca: ele volta em seguida
    c.rot = 90
    const girado = await montarVisor2d(elemento, ['a'])
    expect(c.rotacoes).toEqual([90])
    girado.destruir()
    visor.destruir()
    expect(c.roDesconectado).toBe(true)
  })

  it('destruir desliga o grupo de ferramentas e o motor', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    visor.destruir()
    expect(c.grupoDestruido).toHaveLength(1)
    expect(c.motorDestruido).toBe(1)
  })
})

// Funcao pura: decide se precisa re-janela (e qual) a partir dos tons da imagem
// e da janela atual. Garante que nenhuma imagem 2D abra preta.
describe('janelaDeSeguranca', () => {
  it('janela ausente (null) -> devolve [min, max] dos tons', () => {
    expect(janelaDeSeguranca([0, 10, 50], null)).toEqual({ lower: 0, upper: 50 })
  })

  it('janela toda ACIMA dos dados (tela preta) -> re-janela para [min, max]', () => {
    expect(janelaDeSeguranca([0, 10, 50], { lower: 100, upper: 200 })).toEqual({ lower: 0, upper: 50 })
  })

  it('janela toda ABAIXO dos dados (tela branca) -> re-janela para [min, max]', () => {
    expect(janelaDeSeguranca([100, 150, 200], { lower: 0, upper: 50 })).toEqual({ lower: 100, upper: 200 })
  })

  it('janela degenerada (lower == upper) -> re-janela para [min, max]', () => {
    expect(janelaDeSeguranca([0, 10, 50], { lower: 20, upper: 20 })).toEqual({ lower: 0, upper: 50 })
  })

  it('janela boa que CRUZA os dados -> mantem (devolve null)', () => {
    expect(janelaDeSeguranca([0, 10, 50], { lower: 5, upper: 40 })).toBeNull()
  })

  it('imagem plana (sem contraste) -> nao da para ajudar (null)', () => {
    expect(janelaDeSeguranca([7, 7, 7], null)).toBeNull()
  })

  it('amostra vazia -> null', () => {
    expect(janelaDeSeguranca([], { lower: 0, upper: 1 })).toBeNull()
  })

  it('ignora valores nao finitos ao achar min/max', () => {
    expect(janelaDeSeguranca([NaN, 0, Infinity, 80, -Infinity], null)).toEqual({ lower: 0, upper: 80 })
  })
})
