// LINHAS DOS PLANOS MAIS FACEIS DE PEGAR (01/12/2026): frontend/src/lib/estacao/linhas.ts
// A classe do Radix amplia a area de clique (16 px nas bolinhas, 10 px nas
// linhas) e desenha as bolinhas de girar SEMPRE, maiores e na cor do plano.
// A ferramenta do motor e trocada por uma base falsa que anota o que recebe.
import { expect, it, vi } from 'vitest'
import { ALVO_BOLINHA, ALVO_LINHA, RAIO_BOLINHA, criarLinhasRadix, simboloGiro } from '../../../../frontend/src/lib/estacao/linhas'

function montar(anotacoes: unknown[] | undefined, falhaDesenho = false) {
  const recebido = { linha: [] as number[], bolinha: [] as number[], desenhos: [] as unknown[][] }
  class Base {
    static toolName = 'Crosshairs'
    configuration = { getReferenceLineColor: (id: string) => (id === 'sagital' ? '#facc15' : '#4ade80') }
    _pointNearTool = (_el: unknown, _an: unknown, _c: unknown, p: number) => { recebido.linha.push(p); return true }
    renderAnnotation = () => 'desenhado'
    getHandleNearImagePoint(_el: unknown, _an: unknown, _c: unknown, p: number) { recebido.bolinha.push(p); return 'bolinha' }
    getToolName() { return 'Crosshairs' }
  }
  const drawHandles = vi.fn((...a: unknown[]) => { if (falhaDesenho) throw new Error('svg'); recebido.desenhos.push(a) })
  const drawPath = vi.fn()
  const Classe = criarLinhasRadix({
    CrosshairsTool: Base as never,
    drawing: { drawHandles, drawPath },
    annotation: { state: { getAnnotations: () => anotacoes as never } },
  })
  return { Classe, recebido, drawHandles, drawPath }
}

const elemento = {
  viewport: { id: 'axial', element: {} as HTMLDivElement, worldToCanvas: (p: number[]) => [p[0] * 2, p[1] * 2] },
}

it('mesmo nome da ferramenta do motor e alvos maiores', () => {
  const { Classe, recebido } = montar([])
  expect(Classe.toolName).toBe('Crosshairs')
  const f = new Classe()
  expect(f.getHandleNearImagePoint(null, null, null, 6)).toBe('bolinha')
  expect(f._pointNearTool(null, null, null, 6)).toBe(true)
  f._pointNearTool(null, null, null, 30) // alvo ja maior: mantem
  expect(recebido.bolinha).toEqual([ALVO_BOLINHA])
  expect(recebido.linha).toEqual([ALVO_LINHA, 30])
})

it('desenha as bolinhas sempre, na cor da linha, so as deste quadro', () => {
  const anotacoes = [
    { annotationUID: 'a1', data: { viewportId: 'axial', handles: { rotationPoints: [[[1, 2, 0], { id: 'sagital' }], [[3, 4, 0], { id: 'coronal' }]] } } },
    { annotationUID: 'a2', data: { viewportId: 'sagital', handles: { rotationPoints: [[[9, 9, 9], { id: 'axial' }]] } } },
    { data: {} },
  ]
  const { Classe, drawHandles, drawPath } = montar(anotacoes)
  const f = new Classe()
  expect(f.renderAnnotation(elemento as never, 'svg')).toBe('desenhado')
  expect(drawHandles).toHaveBeenCalledTimes(2)
  expect(drawHandles.mock.calls[0]).toEqual(['svg', 'a1', 'radix-bolinha-0', [[2, 4]], expect.objectContaining({ fill: '#facc15', handleRadius: RAIO_BOLINHA, type: 'circle' })])
  expect(drawHandles.mock.calls[1][4]).toMatchObject({ fill: '#4ade80' })
  // o simbolo de girar dentro de cada bolinha
  expect(drawPath).toHaveBeenCalledTimes(2)
  expect(drawPath.mock.calls[0].slice(0, 3)).toEqual(['svg', 'a1', 'radix-giro-0'])
})

it('RDX-154: na miniatura do quadro ampliado, sem as bolinhas, que cobriam a letra do lado', () => {
  const { Classe, drawHandles, drawPath } = montar([{ annotationUID: 'a1', data: { viewportId: 'axial', handles: { rotationPoints: [[[1, 2, 0], { id: 'sagital' }]] } } }])
  const com = (clientWidth: number) => ({ viewport: { ...elemento.viewport, element: { clientWidth } as HTMLDivElement } })
  expect(new Classe().renderAnnotation(com(114) as never, 'svg')).toBe('desenhado')
  expect(drawHandles).not.toHaveBeenCalled()
  expect(drawPath).not.toHaveBeenCalled()
  new Classe().renderAnnotation(com(280) as never, 'svg')
  expect(drawHandles).toHaveBeenCalledTimes(1)
})

it('simbolo de girar: arco em volta do centro e ponta de seta no fim', () => {
  const [arco, ponta] = simboloGiro(100, 50, 4)
  expect(arco).toHaveLength(15)
  for (const [x, y] of arco) expect(Math.hypot(x - 100, y - 50)).toBeCloseTo(4)
  expect(ponta).toHaveLength(3)
  expect(ponta[1]).toEqual(arco[arco.length - 1])
  // o arco deixa uma abertura (nao e um circulo fechado)
  expect(Math.hypot(arco[0][0] - arco[14][0], arco[0][1] - arco[14][1])).toBeGreaterThan(2)
})

it('sem anotacoes ou com erro no desenho a tela segue', () => {
  expect(new (montar(undefined).Classe)().renderAnnotation(elemento as never, 'svg')).toBe('desenhado')
  const { Classe } = montar([{ annotationUID: 'x', data: { handles: { rotationPoints: [[[1, 1, 1], { id: 'outro' }]] } } }], true)
  expect(new Classe().renderAnnotation(elemento as never, 'svg')).toBe('desenhado')
})

it('04/12/2026: os metodos originais do motor recebem o "this" (leem this.configuration)', () => {
  // no motor real, _pointNearTool e um METODO da classe que le this.configuration;
  // copiado sem o this, cada movimento do mouse perto de uma linha dava erro
  class BaseReal {
    static toolName = 'Crosshairs'
    configuration = { proximidade: 'ok', getReferenceLineColor: () => '#fff' }
    _pointNearTool(_el: unknown, _an: unknown, _c: unknown, p: number) { return `${this.configuration.proximidade}:${p}` }
    renderAnnotation(_e: unknown, _svg: unknown) { return `desenhado:${this.configuration.proximidade}` }
    getHandleNearImagePoint() { return null }
    getToolName() { return 'Crosshairs' }
  }
  const Classe = criarLinhasRadix({
    CrosshairsTool: BaseReal as never,
    drawing: { drawHandles: vi.fn(), drawPath: vi.fn() },
    annotation: { state: { getAnnotations: () => [] as never } },
  })
  const f = new Classe() as unknown as { _pointNearTool: (...a: unknown[]) => unknown; renderAnnotation: (...a: unknown[]) => unknown }
  expect(f._pointNearTool(null, null, null, 2)).toBe(`ok:${ALVO_LINHA}`)
  expect(f.renderAnnotation(elemento, {})).toBe('desenhado:ok')
})
