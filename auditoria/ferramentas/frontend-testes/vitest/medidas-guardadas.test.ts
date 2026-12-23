// @vitest-environment jsdom
// RDX-036 (R-02): o caderno de medidas nunca perde nem apaga por engano. O
// servidor aqui e de mentira, com a mesma regra do de verdade (409 se a versao mudou).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cadernoDaSerie, esquecerCadernos, juntar, mesmaMedida, type MedidaGuardada } from '../../../../frontend/src/lib/estacao/medidasGuardadas'

const m = (uid: string, x = 1, nome = ''): MedidaGuardada => ({
  uid, tipo: 'distancia', nome, plano: 'axial', corte: 5, pontos: [[x, 2, 4], [x + 3, 2, 4]], normal: [0, 0, -1], cima: [0, -1, 0], texto: '', rotulo: null, media: null,
})
const uids = (l: MedidaGuardada[]) => l.map((i) => i.uid)

const servidor = { itens: [] as MedidaGuardada[], versao: 0, autor_id: 7, falha: 0 as number | 'rede', puts: 0, gets: 0, corpos: [] as Record<string, unknown>[] }
const resposta = (status: number, corpo: unknown = {}) => new Response(JSON.stringify(corpo), { status })
const lista = () => ({ autor: 'Ana', autor_id: servidor.autor_id, itens: servidor.itens, versao: servidor.versao, salva_em: servidor.versao ? '2026-12-23T12:00:00Z' : null })
const saindo = () => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented }

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(servidor, { itens: [], versao: 0, autor_id: 7, falha: 0, puts: 0, gets: 0, corpos: [] })
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') servidor.puts += 1
    else servidor.gets += 1
    if (servidor.falha === 'rede') throw new TypeError('Failed to fetch')
    if (servidor.falha) return resposta(servidor.falha)
    if (init?.method !== 'PUT') return resposta(200, lista())
    const corpo = JSON.parse(String(init.body))
    servidor.corpos.push({ ...corpo, keepalive: init.keepalive })
    if (corpo.versao !== servidor.versao) return resposta(409)
    Object.assign(servidor, { itens: corpo.itens, versao: servidor.versao + 1 })
    return resposta(200, lista())
  }))
})
afterEach(() => { esquecerCadernos(); vi.useRealTimers(); vi.unstubAllGlobals() })
const passar = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

describe('juntar as duas listas', () => {
  it('fica o que cada lado acrescentou, mudou ou apagou', () => {
    const base = [m('a'), m('b'), m('c'), m('d')]
    const aqui = [m('a', 9), m('c'), m('d'), m('nova-aqui')] // mudou a, apagou b
    const la = [m('a'), m('b'), m('d', 5), m('nova-la')] // apagou c, mudou d
    const r = juntar(base, aqui, la)
    expect(uids(r).sort()).toEqual(['a', 'd', 'nova-aqui', 'nova-la'])
    expect(r.find((i) => i.uid === 'a')!.pontos[0][0]).toBe(9)
    expect(r.find((i) => i.uid === 'd')!.pontos[0][0]).toBe(5)
  })
  it('apagada de um lado e mexida do outro: fica', () => {
    expect(uids(juntar([m('a')], [], [m('a', 9)]))).toEqual(['a'])
    expect(uids(juntar([m('a')], [m('a', 9)], []))).toEqual(['a'])
  })
  it('o arredondamento nao conta como mudanca', () => {
    expect(mesmaMedida(m('a'), m('a', 1.0005))).toBe(true)
    expect(mesmaMedida(m('a'), m('a', 1.01))).toBe(false)
    expect(mesmaMedida(m('a'), { ...m('a'), rotulo: [1, 1, 1] })).toBe(false)
    expect(mesmaMedida({ ...m('a'), media: 800 }, { ...m('a'), media: 800.004 })).toBe(true)
  })
})

describe('caderno', () => {
  it('traz o que estava guardado e grava o que muda, uma vez so', async () => {
    Object.assign(servidor, { itens: [m('a')], versao: 3 })
    const c = cadernoDaSerie('1.2')
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    expect(c.estado).toBe('abrindo')
    await passar()
    expect(uids(aoTrocar.mock.calls.at(-1)![0])).toEqual(['a'])
    expect([c.estado, c.autor, c.pendente]).toEqual(['salvo', 'Ana', false])
    c.mudar([m('a', 1.0004)]) // foi a tela e voltou
    await passar(5000)
    expect(servidor.puts).toBe(0)
    for (let x = 2; x < 8; x++) c.mudar([m('a', x)]) // arrastando
    expect([c.estado, saindo()]).toEqual(['salvando', true])
    await passar(700)
    expect([servidor.puts, c.estado, saindo()]).toEqual([1, 'salvo', false])
    expect(servidor.itens[0].pontos[0][0]).toBe(7)
    expect(servidor.corpos[0]).toMatchObject({ versao: 3, autor_id: 7, keepalive: true })
  })

  it('sem a lista do servidor nada e gravado; quando ela chega, soma', async () => {
    Object.assign(servidor, { itens: [m('a')], versao: 1, falha: 'rede' })
    const c = cadernoDaSerie('1.2')
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    await passar()
    c.mudar([m('nova')])
    await passar(1000)
    expect([c.estado, servidor.puts, saindo()]).toEqual(['semLista', 0, true])
    servidor.falha = 0
    await passar(5000)
    expect(uids(servidor.itens).sort()).toEqual(['a', 'nova'])
    expect(uids(aoTrocar.mock.calls.at(-1)![0]).sort()).toEqual(['a', 'nova'])
    expect(c.estado).toBe('salvo')
  })

  it('a rede cai: insiste sozinho, e fechar e reabrir o exame nao perde', async () => {
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    await passar()
    servidor.falha = 503
    c.mudar([m('a')])
    await passar(700)
    expect([c.estado, c.pendente]).toEqual(['insistindo', true])
    fechar()
    const aoReabrir = vi.fn()
    expect(cadernoDaSerie('1.2')).toBe(c)
    c.abrir(aoReabrir)
    expect(uids(aoReabrir.mock.calls[0][0])).toEqual(['a'])
    await passar()
    servidor.falha = 0
    window.dispatchEvent(new Event('online'))
    await passar()
    expect([uids(servidor.itens), c.estado]).toEqual([['a'], 'salvo'])
  })

  it('outra janela gravou antes: junta e mostra', async () => {
    Object.assign(servidor, { itens: [m('a')], versao: 1 })
    const c = cadernoDaSerie('1.2')
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    await passar()
    Object.assign(servidor, { itens: [m('a'), m('outra')], versao: 2 })
    c.mudar([m('a'), m('minha')])
    await passar(700)
    expect(uids(servidor.itens).sort()).toEqual(['a', 'minha', 'outra'])
    expect(uids(aoTrocar.mock.calls.at(-1)![0]).sort()).toEqual(['a', 'minha', 'outra'])
    expect(c.estado).toBe('salvo')
  })

  it('serie que o servidor nao conhece: vale so na pagina, sem pedir confirmacao', async () => {
    servidor.falha = 404
    const c = cadernoDaSerie('9.9')
    c.abrir(vi.fn())
    await passar()
    c.mudar([m('a')])
    await passar(60_000)
    expect([c.estado, servidor.puts, servidor.gets, saindo()]).toEqual(['soNaPagina', 0, 1, false])
    const aoReabrir = vi.fn()
    c.abrir(aoReabrir)
    expect(uids(aoReabrir.mock.calls[0][0])).toEqual(['a'])
    await passar()
    expect(c.estado).toBe('soNaPagina')
  })

  it('recusa que nao e da rede espera a pessoa; "Tentar de novo" grava', async () => {
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())
    await passar()
    servidor.falha = 401
    c.mudar([m('a')])
    await passar(120_000)
    expect([c.estado, servidor.puts]).toEqual(['erro', 1])
    servidor.falha = 0
    await c.gravarJa()
    expect([c.estado, uids(servidor.itens)]).toEqual(['salvo', ['a']])
  })

  it('outra pessoa entrou na mesma pagina: nada da anterior vai para a conta dela', async () => {
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())
    await passar()
    c.mudar([m('da-ana')])
    await passar(700)
    Object.assign(servidor, { itens: [m('do-beto')], versao: 1, autor_id: 8 })
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    await passar()
    expect(uids(aoTrocar.mock.calls.at(-1)![0])).toEqual(['do-beto'])
    expect(uids(servidor.itens)).toEqual(['do-beto'])
  })

  it('mais de 200: avisa e nao envia', async () => {
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())
    await passar()
    c.mudar(Array.from({ length: 201 }, (_, i) => m(`m${i}`)))
    await passar(5000)
    expect([c.estado, servidor.puts, saindo()]).toEqual(['cheio', 0, true])
  })

  it('voltar a uma versao pede para guardar a de agora', async () => {
    Object.assign(servidor, { itens: [m('a'), m('b')], versao: 1 })
    const c = cadernoDaSerie('1.2')
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    await passar()
    c.usarVersao([m('a')])
    expect(uids(aoTrocar.mock.calls.at(-1)![0])).toEqual(['a'])
    await passar(700)
    expect(servidor.corpos[0].guardar_anterior).toBe(true)
    c.mudar([m('a', 4)])
    await passar(700)
    expect(servidor.corpos[1].guardar_anterior).toBe(false)
  })
})
