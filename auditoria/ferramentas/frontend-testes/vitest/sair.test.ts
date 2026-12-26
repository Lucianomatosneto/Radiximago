// @vitest-environment jsdom
// RDX-109 (25/12/2026): sair limpa tambem os cortes guardados no endereco das telas.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { LIMPAR_CACHE, sairDoSistema } from '../../../../frontend/src/lib/sair'

const irPara = vi.fn()
const original = window.location
let pedidos: string[]
function servidor(responde: (url: string) => Promise<unknown>) {
  pedidos = []
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    pedidos.push(`${init?.method ?? 'GET'} ${url.replace(/^.*(?=\/auth)/, '')}`)
    return responde(url)
  }))
}
beforeEach(() => {
  irPara.mockReset()
  Object.defineProperty(window, 'location', { configurable: true, value: { ...original, replace: irPara } })
})
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: original })
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('encerra a sessao, limpa o que o navegador guardou das telas e vai ao login', async () => {
  servidor(async () => new Response())
  await sairDoSistema()
  expect(pedidos).toEqual(['POST /auth/logout', `GET ${LIMPAR_CACHE}`])
  expect(irPara).toHaveBeenCalledWith('/login')
})

it('sem rede, vai ao login do mesmo jeito', async () => {
  servidor(async () => { throw new TypeError('sem rede') })
  await sairDoSistema()
  expect(irPara).toHaveBeenCalledWith('/login')
})

it('limpeza que demora nao prende a pessoa', async () => {
  vi.useFakeTimers()
  servidor((url) => (url === LIMPAR_CACHE ? new Promise(() => undefined) : Promise.resolve(new Response())))
  const fim = sairDoSistema()
  await vi.advanceTimersByTimeAsync(3900)
  expect(irPara).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(200)
  await fim
  expect(irPara).toHaveBeenCalledWith('/login')
})

it('o arquivo pedido existe e leva a ordem de limpar', () => {
  const telas = path.resolve(__dirname, '../../../../frontend')
  expect(existsSync(path.join(telas, 'public', LIMPAR_CACHE))).toBe(true)
  const config = readFileSync(path.join(telas, 'next.config.mjs'), 'utf8')
  expect(config).toContain(`{ source: '${LIMPAR_CACHE}', headers: [{ key: 'Clear-Site-Data', value: '"cache"' }] }`)
})
