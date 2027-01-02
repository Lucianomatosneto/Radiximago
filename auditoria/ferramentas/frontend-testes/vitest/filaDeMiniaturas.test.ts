// RDX-380: as miniaturas vao poucas por vez, e esperam a imagem que esta abrindo.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { baixarJa, baixarMiniatura, ESPERA_MAXIMA_MS, MINIATURAS_POR_VEZ, segurarMiniaturas, VAGA_PRESA_MS } from '../../../../frontend/src/lib/filaDeMiniaturas'

let pedidos: { endereco: string; responder: (ok?: boolean) => void; falhar: () => void }[] = []
beforeEach(() => {
  pedidos = []
  vi.stubGlobal('fetch', vi.fn((endereco: string, { signal }: { signal: AbortSignal }) => new Promise((ok, erro) => {
    pedidos.push({ endereco, responder: (certo = true) => ok(new Response(endereco, { status: certo ? 200 : 502 })), falhar: () => erro(new Error('sem rede')) })
    signal.addEventListener('abort', () => erro(signal.reason))
  })))
})
afterEach(() => vi.unstubAllGlobals())
const passar = () => new Promise((ok) => setTimeout(ok, 0))
const pedir = (n: number, sinal = new AbortController().signal) => Array.from({ length: n }, (_, i) => baixarMiniatura(`/m${i}`, sinal))
const terminar = async () => { while (pedidos.length) { pedidos.splice(0).forEach((p) => p.responder()); await passar() } }

it('vao poucas por vez, na ordem, e a que falha tambem da a vez', async () => {
  const todas = pedir(MINIATURAS_POR_VEZ + 3)
  await passar()
  expect(pedidos.map((p) => p.endereco)).toEqual(['/m0', '/m1', '/m2', '/m3'])
  pedidos[0].responder()
  pedidos[1].responder(false)
  const semRede = expect(todas[2]).rejects.toThrow('sem rede')
  pedidos[2].falhar()
  await semRede
  await passar()
  expect(pedidos.map((p) => p.endereco).slice(4)).toEqual(['/m4', '/m5', '/m6'])
  expect(await (await todas[0])!.text()).toBe('/m0')
  expect(await todas[1]).toBeNull()
  pedidos.slice(3).forEach((p) => p.responder())
  await Promise.all([todas[3], ...todas.slice(4)])
})

it('com uma imagem abrindo, nenhuma nova e pedida; com duas, so depois da ultima; soltar duas vezes nao conta', async () => {
  const [soltarA, soltarB] = [segurarMiniaturas(), segurarMiniaturas()]
  const todas = pedir(2)
  await passar()
  expect(pedidos).toHaveLength(0)
  soltarA()
  soltarA()
  await passar()
  expect(pedidos).toHaveLength(0)
  soltarB()
  await passar()
  expect(pedidos).toHaveLength(2)
  await terminar()
  await Promise.all(todas)
})

it('desistir tira da fila, ou para o download, e a vez passa adiante', async () => {
  const some = new AbortController()
  const [indo, naFila] = [pedir(MINIATURAS_POR_VEZ, some.signal), pedir(1, some.signal)]
  const fica = baixarMiniatura('/fica', new AbortController().signal)
  const todos = Promise.allSettled([...indo, ...naFila])
  await passar()
  some.abort()
  expect((await todos).every((r) => r.status === 'rejected')).toBe(true)
  await passar()
  expect(pedidos.map((p) => p.endereco)).toEqual(['/m0', '/m1', '/m2', '/m3', '/fica'])
  pedidos[4].responder()
  expect(await fica).not.toBeNull()
  await expect(baixarMiniatura('/x', some.signal)).rejects.toThrow()
})

it('quatro pedidos sem resposta nao param a fila; se respondem depois, a vaga nao e devolvida duas vezes', async () => {
  vi.useFakeTimers()
  try {
    const todas = pedir(MINIATURAS_POR_VEZ * 2 + 1)
    await vi.advanceTimersByTimeAsync(VAGA_PRESA_MS - 1)
    expect(pedidos).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(1)
    expect(pedidos).toHaveLength(8)
    pedidos[0].responder() // atrasada: ja tinha devolvido a vaga
    await vi.advanceTimersByTimeAsync(1)
    expect(pedidos).toHaveLength(8)
    pedidos.slice(1).forEach((p) => p.responder())
    await vi.advanceTimersByTimeAsync(1)
    pedidos[8].responder()
    expect(await Promise.all(todas)).not.toContain(null)
  } finally {
    vi.useRealTimers()
  }
})

it('a que a pessoa pediu vai na hora, com a fila cheia ou parada', async () => {
  const soltar = segurarMiniaturas()
  const fila = pedir(MINIATURAS_POR_VEZ)
  const lupa = baixarJa('/lupa', new AbortController().signal)
  await passar()
  expect(pedidos.map((p) => p.endereco)).toEqual(['/lupa'])
  pedidos[0].responder()
  expect(await (await lupa)!.text()).toBe('/lupa')
  soltar()
  await passar()
  pedidos.slice(1).forEach((p) => p.responder())
  await Promise.all(fila)
})

it('imagem que nao acaba de abrir nao segura as miniaturas para sempre', async () => {
  vi.useFakeTimers()
  try {
    const soltar = segurarMiniaturas()
    const uma = pedir(1)
    await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA_MS - 1)
    expect(pedidos).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(pedidos).toHaveLength(1)
    soltar() // tarde: nao conta de novo
    const outra = pedir(1)
    await vi.advanceTimersByTimeAsync(1)
    pedidos.forEach((p) => p.responder())
    await Promise.all([...uma, ...outra])
  } finally {
    vi.useRealTimers()
  }
})
