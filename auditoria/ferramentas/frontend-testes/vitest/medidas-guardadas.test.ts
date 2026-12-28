// @vitest-environment jsdom
// RDX-036 (R-02): o caderno de medidas nunca perde nem apaga por engano. O
// servidor aqui e de mentira, com a mesma regra do de verdade (409 se a versao mudou).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { esquecerSessao, obterSessaoAtual, ultimaPessoaConfirmada } from '../../../../frontend/src/lib/sessao'
import { cadernoDaSerie, esquecerCadernos, haMedidasSoNestaPagina, juntar, mesmaMedida, type MedidaGuardada } from '../../../../frontend/src/lib/estacao/medidasGuardadas'

const m = (uid: string, x = 1, nome = ''): MedidaGuardada => ({
  uid, tipo: 'distancia', nome, plano: 'axial', corte: 5, pontos: [[x, 2, 4], [x + 3, 2, 4]], normal: [0, 0, -1], cima: [0, -1, 0], texto: '', rotulo: null, media: null,
})
const uids = (l: MedidaGuardada[]) => l.map((i) => i.uid)

const servidor = { itens: [] as MedidaGuardada[], versao: 0, autor_id: 7, falha: 0 as number | 'rede' | 'nunca', puts: 0, gets: 0, corpos: [] as Record<string, unknown>[] }
const resposta = (status: number, corpo: unknown = {}) => new Response(JSON.stringify(corpo), { status })
const lista = () => ({ autor: 'Ana', autor_id: servidor.autor_id, itens: servidor.itens, versao: servidor.versao, salva_em: servidor.versao ? '2026-12-23T12:00:00Z' : null })
const saindo = () => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented }

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(servidor, { itens: [], versao: 0, autor_id: 7, falha: 0, puts: 0, gets: 0, corpos: [] })
  esquecerSessao()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/auth/me')) return servidor.falha === 'rede' ? Promise.reject(new TypeError('Failed to fetch')) : resposta(200, { id: servidor.autor_id, nome: 'Ana', perfil: 'curador' })
    if (init?.method === 'PUT') servidor.puts += 1
    else servidor.gets += 1
    if (servidor.falha === 'nunca') return new Promise((_ok, falha) => init?.signal?.addEventListener('abort', () => falha(new DOMException('', 'AbortError'))))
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
    await passar()
    // sem servidor nao se sabe quem esta com a sessao: a medida espera, sem sumir
    expect(aoReabrir).not.toHaveBeenCalled()
    expect([c.estado, c.pendente]).toEqual(['semLista', true])
    servidor.falha = 0
    window.dispatchEvent(new Event('online'))
    await passar()
    expect(uids(aoReabrir.mock.calls[0][0])).toEqual(['a'])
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
    await passar()
    expect(uids(aoReabrir.mock.calls[0][0])).toEqual(['a'])
    expect(c.estado).toBe('soNaPagina')
    // e tambem aqui nada passa para outra pessoa
    servidor.autor_id = 8
    esquecerSessao()
    const aoTrocarDePessoa = vi.fn()
    c.abrir(aoTrocarDePessoa)
    await passar()
    expect(aoTrocarDePessoa.mock.calls.flatMap((x) => x[0])).toEqual([])
    expect(c.estado).toBe('soNaPagina')
  })

  it.each([500, 401, 'rede'] as const)('RDX-135: serie so na pagina, reaberta com o servidor falhando (%s): as medidas sumiriam, e isso e dito', async (falha) => {
    servidor.falha = 404
    const c = cadernoDaSerie('9.9')
    c.abrir(vi.fn())
    await passar()
    expect(haMedidasSoNestaPagina()).toBe(false) // nenhuma medida ainda
    c.mudar([m('a')])
    expect(haMedidasSoNestaPagina()).toBe(true)
    servidor.falha = falha
    c.abrir(vi.fn())
    expect(haMedidasSoNestaPagina()).toBe(true) // ainda perguntando
    await passar(1000)
    expect(haMedidasSoNestaPagina()).toBe(true)
    expect(saindo()).toBe(true)
  })
  it('RDX-135: gravadas no servidor: nada sumiria, nem reabrindo com o servidor falhando', async () => {
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())
    await passar()
    c.mudar([m('a')])
    expect(haMedidasSoNestaPagina()).toBe(true)
    await passar(1000)
    expect(haMedidasSoNestaPagina()).toBe(false)
    servidor.falha = 500
    c.abrir(vi.fn())
    await passar(1000)
    expect(haMedidasSoNestaPagina()).toBe(false)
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

  // 'pendente' = a rede caiu antes de a Ana sair; 'lista' = o que a outra pessoa ja tinha
  it.each([[false, []], [false, [m('do-beto')]], [true, []], [true, [m('do-beto')]]])('outra pessoa abre na mesma pagina (pendente=%s): nada da Ana aparece nem vai para a conta dela', async (pendente, lista) => {
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    await passar()
    if (pendente) servidor.falha = 'rede'
    c.mudar([m('da-ana', 1, 'segredo')])
    await passar(700)
    fechar()
    await passar()
    Object.assign(servidor, { itens: lista, versao: lista.length, autor_id: 8, falha: 0, corpos: [] })
    esquecerSessao()
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    c.mudar([m('nova-do-beto')]) // mediu antes de a lista chegar
    await passar(1000)
    const esperado = [...uids(lista), 'nova-do-beto']
    expect(aoTrocar.mock.calls.flatMap((x) => uids(x[0]))).not.toContain('da-ana')
    expect(uids(servidor.itens)).toEqual(esperado)
    expect(JSON.stringify(servidor.corpos)).not.toContain('segredo')
  })

  // RDX-092: a lista e a sessao falham na primeira abertura; o que a Ana mediu nao vai para o Beto
  it.each([true, false])('a rede cai antes da primeira lista (pessoa ja confirmada na pagina=%s): a medida nunca vai para outra conta', async (confirmada) => {
    if (confirmada) await obterSessaoAtual()
    await passar(3000) // a resposta da sessao ja nao e reaproveitada
    servidor.falha = 'rede'
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    await passar()
    c.mudar([m('da-ana', 1, 'segredo')])
    fechar()
    await passar()
    expect(c.pendente).toBe(true)
    Object.assign(servidor, { autor_id: 8, falha: 0 })
    esquecerSessao()
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    c.mudar([m('do-beto')])
    await passar(1000)
    expect(aoTrocar.mock.calls.flatMap((x) => uids(x[0]))).not.toContain('da-ana')
    expect(uids(servidor.itens)).toEqual(['do-beto'])
    expect(JSON.stringify(servidor.corpos)).not.toContain('segredo')
  })

  // RDX-192: a conta mudou em outra aba, e esta pagina so soube pela lista de medidas
  it('a lista diz quem esta com a sessao: o que for medido em seguida, com a lista falhando, e dela', async () => {
    esquecerSessao()
    servidor.falha = 0
    servidor.autor_id = 7
    await obterSessaoAtual()
    await passar(3000)
    servidor.autor_id = 8 // outra aba
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())()
    await passar()
    expect(ultimaPessoaConfirmada()).toBe(8)
    servidor.falha = 'rede'
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    await passar()
    c.mudar([m('do-beto')])
    servidor.falha = 0
    await passar(6000)
    expect(uids(servidor.itens)).toEqual(['do-beto'])
    expect(aoTrocar.mock.calls.flatMap((x) => [x[0]]).some((l) => l.length === 0)).toBe(false) // nao saiu da tela
    expect(c.descartadas).toBe(0)
  })

  it('entraram com outra conta nesta pagina enquanto a lista vinha: a resposta velha nao diz quem e', async () => {
    esquecerSessao()
    servidor.falha = 0
    servidor.autor_id = 7
    cadernoDaSerie('1.2').abrir(vi.fn())
    esquecerSessao()
    await passar()
    expect(ultimaPessoaConfirmada()).toBeNull()
  })

  // revisao do PR 782: a lista atrasada trazia de volta a pessoa de antes, e a medida ia para ela
  it.each([['a lista saiu antes', true, 8], ['a lista saiu depois', false, 7]])('respostas fora de ordem, %s: vale o pedido que saiu por ultimo', async (_c, listaAntes, fica) => {
    esquecerSessao()
    const soltar: Record<string, () => void> = {}
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const r = await direto(url, init)
      await new Promise<void>((ok) => { soltar[String(url).endsWith('/auth/me') ? 'sessao' : 'lista'] = ok })
      return r
    }))
    const pedirLista = () => { servidor.autor_id = 7; cadernoDaSerie('1.2').abrir(vi.fn()) }
    const pedirSessao = () => { servidor.autor_id = 8; void obterSessaoAtual() }
    for (const f of listaAntes ? [pedirLista, pedirSessao] : [pedirSessao, pedirLista]) { f(); await passar() }
    for (const f of listaAntes ? ['sessao', 'lista'] : ['lista', 'sessao']) { soltar[f](); await passar() } // o mais novo responde primeiro
    expect(ultimaPessoaConfirmada()).toBe(fica)
  })

  it('a lista diz que a conta mudou: a resposta de "quem esta logado" de antes nao e reaproveitada', async () => {
    esquecerSessao()
    servidor.autor_id = 7
    await obterSessaoAtual()
    servidor.autor_id = 8
    cadernoDaSerie('1.2').abrir(vi.fn())
    await passar()
    expect(await obterSessaoAtual()).toMatchObject({ sessao: { id: 8 } })
  })

  it('mediu e fechou antes de a primeira lista chegar, sem ninguem confirmado: tambem conta', async () => {
    esquecerSessao()
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    c.mudar([m('a')])
    fechar()
    await passar()
    expect([c.descartadas, uids(servidor.itens)]).toEqual([1, []])
  })

  it('a conta mudou em outra aba, e o que se mediu antes da lista sai da tela aberta: a tela diz', async () => {
    esquecerSessao()
    await obterSessaoAtual() // 7
    await passar(3000)
    servidor.autor_id = 8
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())
    c.mudar([m('a')])
    await passar()
    expect([c.descartadas, uids(servidor.itens)]).toEqual([1, []])
  })

  it('medida de outra pessoa conhecida, de antes, sai em silencio', async () => {
    await entrar(7)
    const c = cadernoDaSerie('1.2')
    servidor.falha = 'rede'
    const fechar = c.abrir(vi.fn())
    await passar()
    c.mudar([m('da-ana')])
    fechar()
    await passar()
    await entrar(8)
    c.abrir(vi.fn())
    await passar(6000)
    expect([c.descartadas, uids(servidor.itens)]).toEqual([0, []])
  })

  it('medida de quando nao se sabia quem era sai, e o caderno conta quantas, ate a pessoa ler', async () => {
    esquecerSessao()
    servidor.falha = 'rede'
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    await passar()
    c.mudar([m('a'), m('b')])
    fechar()
    await passar()
    servidor.falha = 0
    const avisar = vi.fn()
    c.ouvir(avisar)
    c.abrir(vi.fn())
    await passar(6000)
    expect(c.descartadas).toBe(2)
    expect(JSON.stringify(servidor.corpos)).not.toContain('"a"')
    avisar.mockClear()
    c.esquecerDescartadas()
    expect([c.descartadas, avisar.mock.calls.length]).toEqual([0, 1])
  })

  /** a pessoa entrou nesta pagina: o servidor confirmou quem e */
  async function entrar(id: number) {
    esquecerSessao()
    Object.assign(servidor, { autor_id: id, falha: 0 })
    await obterSessaoAtual()
    await passar(3000)
  }
  // a Ana ja tinha aberto esta serie; o Beto mede com a lista falhando
  it.each(['rede', 500] as const)('com a serie ja aberta por outra pessoa e a lista falhando (%s): cada medida fica com quem mediu', async (falha) => {
    const c = cadernoDaSerie('1.2')
    await entrar(7)
    c.abrir(vi.fn())()
    await passar()
    await entrar(8)
    servidor.falha = falha
    const fechar = c.abrir(vi.fn())
    await passar()
    c.mudar([m('do-beto')])
    fechar()
    await passar()
    // o Beto fecha, reabre, e o servidor volta: a medida dele continua dele
    const reabriu = c.abrir(vi.fn())
    await entrar(8)
    window.dispatchEvent(new Event('online'))
    await passar(1000)
    expect(uids(servidor.itens)).toEqual(['do-beto'])
    reabriu()
    // e a que ele fizer com a lista falhando nao vai para a Ana, que volta depois
    servidor.falha = falha
    const outra = c.abrir(vi.fn())
    await passar()
    c.mudar([m('segunda-do-beto')])
    outra()
    await passar()
    Object.assign(servidor, { itens: [], versao: 0 })
    await entrar(7)
    const daAna = vi.fn()
    c.abrir(daAna)
    await passar(10_000)
    expect(servidor.itens).toEqual([])
    expect(daAna.mock.calls.flatMap((x) => uids(x[0]))).toEqual([])
  })

  it('a rede cai antes da primeira lista e volta com a mesma pessoa: nada se perde, tambem reabrindo', async () => {
    await obterSessaoAtual()
    await passar(3000)
    servidor.falha = 'rede'
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    await passar()
    c.mudar([m('da-ana')])
    fechar()
    await passar()
    servidor.falha = 0
    c.abrir(vi.fn())
    await passar(1000)
    expect([uids(servidor.itens), c.estado]).toEqual([['da-ana'], 'salvo'])
  })

  it('resposta atrasada da pessoa anterior, com a serie ja reaberta por outra: nao aparece', async () => {
    const normal = fetch
    let soltar = (_r: Response) => {}
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((ok) => { soltar = ok })))
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())()
    vi.stubGlobal('fetch', normal)
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    soltar(resposta(200, { autor: 'Ana', autor_id: 7, itens: [m('da-ana')], versao: 1, salva_em: null }))
    Object.assign(servidor, { autor_id: 8 })
    await passar()
    expect(aoTrocar.mock.calls.flatMap((x) => uids(x[0]))).toEqual([])
    expect(c.estado).toBe('salvo')
  })

  it('a sessao trocou de pessoa com o exame aberto: a lista na tela e trocada, mesmo que a nova nao tenha nada', async () => {
    const c = cadernoDaSerie('1.2')
    const aoTrocar = vi.fn()
    c.abrir(aoTrocar)
    await passar()
    c.mudar([m('da-ana')])
    await passar(700)
    servidor.versao = 9 // outra janela gravou: a proxima gravacao busca de novo
    const original = servidor.autor_id
    c.mudar([m('da-ana'), m('b')])
    Object.assign(servidor, { itens: [], autor_id: original + 1 })
    await passar(700)
    expect(aoTrocar.mock.calls.at(-1)![0]).toEqual([])
    expect(servidor.itens).toEqual([])
  })

  it('fechar a serie grava na hora o que esperava', async () => {
    const c = cadernoDaSerie('1.2')
    const fechar = c.abrir(vi.fn())
    await passar()
    c.mudar([m('a')])
    fechar()
    await passar(1)
    expect(uids(servidor.itens)).toEqual(['a'])
  })

  it('servidor que nunca responde vira falha, e a proxima tentativa grava', async () => {
    const c = cadernoDaSerie('1.2')
    c.abrir(vi.fn())
    await passar()
    servidor.falha = 'nunca'
    c.mudar([m('a')])
    await passar(31_000)
    expect(c.estado).toBe('insistindo')
    servidor.falha = 0
    await passar(6000)
    expect([c.estado, uids(servidor.itens)]).toEqual(['salvo', ['a']])
  })

  it('sessao caida ao reabrir, sem nada pendente: diz que nao buscou, e tentar de novo busca', async () => {
    const c = cadernoDaSerie('1.2')
    servidor.falha = 401
    c.abrir(vi.fn())
    await passar()
    expect([c.estado, c.pendente]).toEqual(['semLista', false])
    servidor.falha = 0
    await c.gravarJa()
    expect(c.estado).toBe('salvo')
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
