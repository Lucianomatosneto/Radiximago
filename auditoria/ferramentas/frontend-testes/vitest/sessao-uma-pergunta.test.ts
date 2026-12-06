// BUG-45 (06/12/2026): topo, menu e tela perguntavam a sessao ao mesmo tempo
// (3 pedidos iguais). Perguntas simultaneas dividem UM pedido; depois que a
// resposta chega, a proxima pergunta vai de novo ao servidor (nada guardado).
import { afterEach, expect, it, vi } from 'vitest'
import { obterSessaoAtual } from '../../../../frontend/src/lib/sessao'

afterEach(() => vi.unstubAllGlobals())

it('perguntas ao mesmo tempo fazem um pedido so; a seguinte pergunta de novo', async () => {
  const pedir = vi.fn(async () => new Response(JSON.stringify({ id: 1, perfil: 'curador', nome: 'A', email: 'a@x.test', foto_perfil_url: null }), { status: 200 }))
  vi.stubGlobal('fetch', pedir)
  const [a, b, c] = await Promise.all([obterSessaoAtual(), obterSessaoAtual(), obterSessaoAtual()])
  expect(pedir).toHaveBeenCalledTimes(1)
  expect(a).toEqual(b)
  expect(c.estado).toBe('valida')
  await obterSessaoAtual()
  expect(pedir).toHaveBeenCalledTimes(2)
})
