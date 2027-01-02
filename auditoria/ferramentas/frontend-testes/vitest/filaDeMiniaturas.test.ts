// RDX-380: as miniaturas vao poucas por vez, e esperam a imagem que esta abrindo.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { baixarMiniatura, MINIATURAS_POR_VEZ, segurarMiniaturas } from '../../../../frontend/src/lib/filaDeMiniaturas'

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
