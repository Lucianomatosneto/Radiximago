// @vitest-environment jsdom
//
// RDX-339: o que foi feito num quadro volta so por ele (frontend/src/lib/estacao/medidas2d.ts).
// SIMULADO: o estado das medidas do Cornerstone. Com o motor de verdade: estacao-real/desfazer-no-quadro.spec.ts.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

interface A { annotationUID: string; metadata: { toolName: string; referencedImageId: string }; data: { handles: { points: number[][]; textBox: { hasMoved: boolean; worldPosition: number[] | null } }; cachedStats: object } }
const m = vi.hoisted(() => ({ todas: [] as unknown[], escolhidas: new Set<string>() }))
vi.mock('../../../../frontend/src/lib/estacao/motor', () => ({
  tools: {
    Enums: { Events: { ANNOTATION_COMPLETED: 'feita' } },
    utilities: { triggerAnnotationRender: () => undefined },
    annotation: {
      state: {
        getAllAnnotations: () => m.todas,
        addAnnotation: (a: unknown) => { m.todas.push(a) },
        removeAnnotation: (uid: string) => { m.todas = m.todas.filter((a) => (a as A).annotationUID !== uid) },
      },
      selection: {
        setAnnotationSelected: (uid: string, sim = true) => { if (sim) { m.escolhidas.clear(); m.escolhidas.add(uid) } else m.escolhidas.delete(uid) },
        isAnnotationSelected: (uid: string) => m.escolhidas.has(uid),
      },
    },
  },
}))
const { ligarMedidas } = await import('../../../../frontend/src/lib/estacao/medidas2d')
type Passo = Parameters<ReturnType<typeof ligarMedidas>['aplicar']>[0]

const regua = (uid: string, imagem: string, ate: number): A => ({ annotationUID: uid, metadata: { toolName: 'Length', referencedImageId: imagem }, data: { handles: { points: [[0, 0, 0], [ate, 0, 0]], textBox: { hasMoved: false, worldPosition: null } }, cachedStats: { x: 1 } } })
/** a que ainda esta sendo desenhada, em cada quadro */
const metade: Record<string, string | null> = {}
const soltos: string[] = []
const abertos: { desligar: () => void }[] = []
function quadro(id: string, imageIds: string[]) {
  const elemento = document.body.appendChild(document.createElement('div'))
  const [passos, cortes] = [[] as Passo[], [] as number[]]
  const q = ligarMedidas({ viewportId: id, elemento, imageIds, nomes: ['Length', 'Angle'], emDesenho: () => metade[id] ?? null, cancelarDesenho: () => { metade[id] = null }, soltarAjuste: () => { soltos.push(id) }, naTela: (p) => p, irParaImagem: (i) => cortes.push(i) })
  q.assinar((p) => passos.push(...p))
  abertos.push(q)
  /** a pessoa mexe neste quadro; o motor avisa todos */
  const mexer = (f: () => void, outros: (typeof q)[] = [], dedo = false) => {
    elemento.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: dedo ? 'touch' : 'mouse' }))
    f()
    for (const x of [q, ...outros]) x.aoEvento()
    window.dispatchEvent(new Event('pointerup'))
    vi.runAllTimers()
  }
  return { q, passos, cortes, mexer, elemento }
}
const pontas = () => (m.todas as A[]).map((a) => [a.annotationUID, a.data.handles.points[1][0]])
const ate = (uid: string, x: number) => { (m.todas as A[]).find((a) => a.annotationUID === uid)!.data.handles.points[1][0] = x }

beforeEach(() => { vi.useFakeTimers(); m.todas = []; m.escolhidas.clear(); for (const k of Object.keys(metade)) delete metade[k] })
afterEach(() => { abertos.splice(0).forEach((q) => q.desligar()); vi.useRealTimers(); document.body.replaceChildren() })

it('feita, movida e apagada: cada uma é um passo, que volta e refaz, no corte dela', () => {
  const a = quadro('a', ['i0', 'i1'])
  a.mexer(() => m.todas.push(regua('r', 'i1', 10)))
  a.mexer(() => ate('r', 25))
  expect(a.passos.map((p) => [p.antes?.points?.[1][0] ?? null, p.depois?.points?.[1][0] ?? null])).toEqual([[null, 10], [10, 25]])
  expect(a.q.escolhida()).toBe('r')
  expect(a.q.aplicar(a.passos[1], true)).toBe(true)
  expect(pontas()).toEqual([['r', 10]])
  expect((m.todas[0] as A).data.cachedStats).toEqual({}) // o valor antigo nao fica
  expect(a.q.aplicar(a.passos[0], true)).toBe(true)
  expect([pontas(), a.q.temMedidas(), a.q.escolhida()]).toEqual([[], false, null])
  expect(a.q.aplicar(a.passos[0], false)).toBe(true)
  const apagar = a.q.passoDeApagar('r')!
  expect(a.q.aplicar(apagar, false)).toBe(true)
  expect(a.q.aplicar(apagar, true)).toBe(true)
  expect(pontas()).toEqual([['r', 10]])
  expect(new Set(a.cortes)).toEqual(new Set([1]))
  vi.runAllTimers()
  expect(a.passos).toHaveLength(2) // desfazer nao vira passo novo
})

it('exames diferentes: um quadro não vê a medida do outro', () => {
  const [a, b] = [quadro('a', ['i0']), quadro('b', ['j0'])]
  a.mexer(() => m.todas.push(regua('r', 'i0', 10)), [b.q])
  expect([a.passos.length, b.passos.length, b.q.temMedidas(), b.q.passoDeApagar('r')]).toEqual([1, 0, false, null])
})

it('o mesmo exame em dois quadros: o passo é de quem mexeu; o que o outro mudou depois não é desfeito por engano', () => {
  const [a, b] = [quadro('a', ['i0']), quadro('b', ['i0'])]
  a.mexer(() => m.todas.push(regua('r', 'i0', 10)), [b.q])
  a.mexer(() => ate('r', 20), [b.q])
  expect([a.passos.length, b.passos.length, b.q.temMedidas()]).toEqual([2, 0, true])
  b.mexer(() => ate('r', 30), [a.q])
  expect([a.passos.length, b.passos.length]).toEqual([2, 1])
  expect(a.q.aplicar(a.passos[1], true)).toBe(false) // a posicao ja e outra
  expect(pontas()).toEqual([['r', 30]])
  // nem a criacao: tirar a regua daqui levaria junto o ajuste do outro quadro
  expect(a.q.aplicar(a.passos[0], true)).toBe(false)
  expect(b.q.aplicar(b.passos[0], true)).toBe(true)
  expect(pontas()).toEqual([['r', 20]])
  expect(a.q.aplicar(a.passos[1], true)).toBe(true) // agora vale de novo
})

it('a medida pela metade e o lugar do texto posto pelo motor não são passos', () => {
  const a = quadro('a', ['i0'])
  metade.a = 'r'
  a.mexer(() => m.todas.push(regua('r', 'i0', 10)))
  expect(a.passos).toEqual([])
  metade.a = null
  a.mexer(() => undefined)
  expect(a.passos).toHaveLength(1)
  a.mexer(() => { (m.todas[0] as A).data.handles.textBox.worldPosition = [3, 3, 3] })
  expect(a.passos).toHaveLength(1)
})

it('com uma medida pela metade, cancelar tira só ela', () => {
  const a = quadro('a', ['i0'])
  a.mexer(() => m.todas.push(regua('pronta', 'i0', 10)))
  expect(a.q.cancelarDesenho()).toBe(false)
  a.mexer(() => { metade.a = 'meia'; m.todas.push(regua('meia', 'i0', 0)) })
  expect([a.q.emDesenho(), a.q.cancelarDesenho(), a.q.emDesenho()]).toEqual([true, true, false])
  expect(pontas()).toEqual([['pronta', 10]])
  expect(a.passos).toHaveLength(1)
})

it('Ctrl+Z logo depois do gesto: `emDia` anota antes; Delete logo depois do clique espera a escolha', () => {
  const a = quadro('a', ['i0'])
  a.mexer(() => m.todas.push(regua('r', 'i0', 10)))
  ate('r', 40)
  a.q.aoEvento()
  expect(a.passos).toHaveLength(1)
  a.q.emDia()
  expect(a.passos).toHaveLength(2)
  expect(a.q.falta()).toBeGreaterThan(400)
  vi.advanceTimersByTime(500)
  expect(a.q.falta()).toBe(0)
})

it('RDX-345: fechar o quadro, ou medir em outro, desiste da medida pela metade; o outro não a vê', () => {
  const [a, b] = [quadro('a', ['i0']), quadro('b', ['i0'])]
  a.mexer(() => m.todas.push(regua('pronta', 'i0', 10)), [b.q])
  a.mexer(() => { metade.a = 'meia'; m.todas.push(regua('meia', 'i0', 0)) }, [b.q])
  expect(b.q.passoDeApagar('meia')).toBeNull()
  b.mexer(() => m.todas.push(regua('de b', 'i0', 20)), [a.q])
  expect(pontas()).toEqual([['pronta', 10], ['de b', 20]])
  expect([a.passos.length, b.passos.length]).toEqual([1, 1])
  a.mexer(() => { metade.a = 'outra'; m.todas.push(regua('outra', 'i0', 0)) })
  a.q.desligar()
  expect([pontas(), metade.a]).toEqual([[['pronta', 10], ['de b', 20]], null])
})

it('RDX-352: a medida quase nula que a pessoa terminou sai, sem virar passo; a pequena que já existia fica', () => {
  const a = quadro('a', ['i0'])
  const terminar = (uid: string) => a.q.aoEvento(new CustomEvent('feita', { detail: { annotation: { annotationUID: uid } } }))
  a.mexer(() => { m.todas.push(regua('treme', 'i0', 1)); terminar('treme') })
  expect(pontas()).toEqual([])
  expect(a.passos).toEqual([])
  expect(a.q.temMedidas()).toBe(false)
  a.mexer(() => m.todas.push(regua('guardada', 'i0', 2))) // posta pelo sistema, vista sem zoom
  a.mexer(() => { m.todas.push(regua('certa', 'i0', 30)); terminar('certa') })
  expect(pontas()).toEqual([['guardada', 2], ['certa', 30]])
})

it('RDX-352: no toque, a medida que só começou sai; com o mouse, espera o segundo clique', () => {
  const a = quadro('a', ['i0'])
  const comecar = () => { m.todas.push(regua('r', 'i0', 0)); metade.a = 'r' }
  a.mexer(comecar)
  expect(pontas()).toEqual([['r', 0]])
  a.q.cancelarDesenho()
  a.mexer(comecar, [], true)
  expect(pontas()).toEqual([])
  expect(metade.a).toBeNull()
})

it('RDX-352: fechar o quadro larga a medida que estava sendo arrastada', () => {
  const a = quadro('a', ['i0'])
  soltos.length = 0
  a.q.desligar()
  expect(soltos).toEqual(['a'])
})

it('RDX-347: o clique que só traz a pessoa ao quadro não começa medida; já nele, começa; arrastar mede na hora', () => {
  const [a, b] = [quadro('a', ['i0']), quadro('b', ['i9'])]
  const apertar = (q: typeof a, x: number) => q.elemento.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, bubbles: true }))
  const soltar = (x: number) => window.dispatchEvent(new MouseEvent('pointerup', { clientX: x }))
  /** um clique: o motor comeca a medida 0,4 s depois */
  const clicar = (q: typeof a, id: string, ate = 0) => {
    apertar(q, 0)
    soltar(ate)
    vi.advanceTimersByTime(400)
    m.todas.push(regua(`${id}1`, id === 'a' ? 'i0' : 'i9', 40)) // o mouse ja passeou
    metade[id] = `${id}1`
    vi.advanceTimersByTime(200)
  }
  clicar(a, 'a')
  a.q.cancelarDesenho()
  clicar(b, 'b') // veio do outro
  expect(pontas()).toEqual([])
  expect(metade.b).toBeNull()
  clicar(b, 'b') // ja estava aqui
  expect(pontas()).toEqual([['b1', 40]])
  b.q.cancelarDesenho()
  clicar(a, 'a', 30) // veio do outro, mas arrastou
  expect(pontas()).toEqual([['a1', 40]])
})
