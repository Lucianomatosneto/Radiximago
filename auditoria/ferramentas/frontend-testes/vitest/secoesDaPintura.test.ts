// RDX-180: a secao dos cortes ao lado ja veio; qualquer mudanca na pintura esvazia a memoria.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { criarSecoesGuardadas, VIZINHOS } from '../../../../frontend/src/lib/secoesDaPintura'

const pedidos: string[] = []
let responder: (url: URL) => Response | Promise<Response>
const daTomografia = (url: URL) => {
  const [nome, corte] = [url.searchParams.get('nome'), Number(url.searchParams.get('corte'))]
  const n = Number(url.searchParams.get('vizinhos'))
  return Response.json({ cortes: Array.from({ length: 2 * n + 1 }, (_, i) => ({ corte: corte - n + i, png: `${nome}${corte - n + i}` })).filter((c) => c.corte >= 0) })
}
const dente = { ficha: 1, nome: ' Dente 11 ', plano: 'axial', corte: 10, versao: 0 }
beforeEach(() => {
  pedidos.length = 0
  responder = daTomografia
  vi.stubGlobal('fetch', async (u: string) => { pedidos.push(u); return responder(new URL(u, 'http://x')) })
})

describe('secoes guardadas', () => {
  it('um pedido traz o corte e os dos lados, por estrutura, plano e ficha', async () => {
    const s = criarSecoesGuardadas()
    expect(await s.pedir(dente)).toBe('data:image/png;base64, Dente 11 10')
    await s.pedir({ ...dente, nome: 'Canal' })
    expect(pedidos).toHaveLength(2)
    expect(s.noCorte(1, 'axial', 10 + VIZINHOS)).toEqual({ 'dente 11': 'data:image/png;base64, Dente 11 14', canal: 'data:image/png;base64,Canal14' })
    expect(s.noCorte(1, 'axial', 10 + VIZINHOS + 1)).toEqual({})
    expect(s.noCorte(1, 'sagital', 10)).toEqual({})
    expect(s.noCorte(2, 'axial', 10)).toEqual({})
  })

  it('a pintura mudou: nada do que estava guardado aparece, nem o que ainda vinha', async () => {
    const s = criarSecoesGuardadas()
    await s.pedir(dente)
    s.esquecer()
    expect(s.noCorte(1, 'axial', 11)).toEqual({})
    let soltar = () => {}
    responder = (u) => new Promise((ok) => { soltar = () => ok(daTomografia(u)) })
    const vindo = s.pedir(dente)
    s.esquecer()
    soltar()
    expect(await vindo).toContain('Dente 11 10') // quem pediu recebe, como antes
    expect(s.noCorte(1, 'axial', 11)).toEqual({})
  })

  it('servidor de antes, que so manda a imagem; e recusa', async () => {
    const s = criarSecoesGuardadas()
    URL.createObjectURL = () => 'blob:1'
    responder = () => new Response('png', { headers: { 'content-type': 'image/png' } })
    expect(await s.pedir(dente)).toBe('blob:1')
    responder = () => new Response('', { status: 404 })
    expect(await s.pedir(dente)).toBeNull()
    expect(s.noCorte(1, 'axial', 10)).toEqual({})
  })
})
