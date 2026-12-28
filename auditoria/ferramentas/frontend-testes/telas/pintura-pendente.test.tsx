// @vitest-environment jsdom
//
// O TRACO NAO SE PERDE AO SAIR (RDX-059, 22/12/2026). No teste pelo navegador,
// sair da pagina antes do "✓" apagou um traco de 7.726 pixels, sem aviso: o
// navegador cancela o envio quando a pagina fecha.
// Aqui, com o PintorSegmentacao de verdade: o traco fica guardado no navegador
// ate o servidor confirmar, o navegador avisa antes de fechar, e ao reabrir o
// exame o que faltou e reenviado. Imagem e canvas simulados (1 traco = pixels=N).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PintorSegmentacao from '../../../../frontend/src/components/segmentacao/PintorSegmentacao'
import { conferirPendentes, criacaoFalhando, criandoEstrutura, criarComTraco, desistirDaPintura, esquecerPendentesDaMemoria, pinturasComFalha, reenviarGuardada, salvarPintura, segurarSaida, tentarDeNovo } from '../../../../frontend/src/lib/pinturaPendente'
import { apagarSegmentacaoPessoal, publicarSegmentacaoPessoal } from '../../../../frontend/src/lib/segmentacoes'
import MarcadorTomografia from '../../../../frontend/src/components/curadoria/MarcadorTomografia'
import AvisoPinturaPendente from '../../../../frontend/src/components/AvisoPinturaPendente'
import { comIdioma, montarTela, servidorFalso, type Rota } from './apoio/montar'

const L = 40
const A = 20
// mascara simulada: "data:image/png;<indices pintados separados por ponto>"
const pixelsDe = (fonte: string) => new Set((fonte.split(';')[1] ?? '').split('.').filter(Boolean).map(Number))
const folhas = new WeakMap<HTMLCanvasElement, { pixels: Set<number>; fonte: string }>()
const folha = (c: HTMLCanvasElement) => { if (!folhas.has(c)) folhas.set(c, { pixels: new Set(), fonte: '' }); return folhas.get(c)! }
function contexto(this: HTMLCanvasElement) {
  const c = this
  return {
    drawImage: (img: { src: string }) => { folha(c).fonte = img.src },
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4)
      const f = folha(c).fonte
      if (f.startsWith('blob:')) data.fill(120)
      else pixelsDe(f).forEach((i) => { data[i * 4 + 3] = 255 })
      return { data, width: w, height: h }
    },
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { data: Uint8ClampedArray; width: number }, x0: number, y0: number) => {
      for (let i = 0; i < img.data.length / 4; i++) {
        const k = (y0 + Math.floor(i / img.width)) * c.width + x0 + (i % img.width)
        if (img.data[i * 4 + 3]) folha(c).pixels.add(k)
        else folha(c).pixels.delete(k)
      }
    },
  }
}
class ImagemFalsa {
  naturalWidth = L
  naturalHeight = A
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  #src = ''
  get src() { return this.#src }
  set src(v: string) { this.#src = v; setTimeout(() => (v === 'quebrada' ? this.onerror?.() : this.onload?.())) }
}

const SESSAO = { id: 3, nome: 'Teste', email: 't@teste.example', perfil: 'curador', plano: 'workstation', foto_perfil_url: null }
const VAZIA = 'data:image/png;'
let noServidor: { mascara: string; versao: number }
let travar: ((r: 'chega' | 'cai') => void)[] // envios presos na rede
let lenta: boolean
let falhar: number // codigo HTTP que o envio recebe (0 = normal)
let listas: (() => void)[] | null // listas presas na rede (null = normal)
const agir = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const soltarEnvios = async (fim: 'chega' | 'cai' = 'chega') => { await act(async () => { travar.splice(0).forEach((f) => f(fim)) }); await agir() }

function ligarServidor(extras: Record<string, Rota> = {}, sessao: object = SESSAO, caminho = 'segmentacoes') {
  const saida = () => ({ id: 7, curation_id: 1, nome: 'Osso', dente: null, cor: '#56b4e9', largura: L, altura: A, plano: null, corte: null, mascara: noServidor.mascara, atualizado_em: `v${noServidor.versao}` })
  const s = servidorFalso({
    'GET /auth/me': { corpo: sessao },
    'GET /curation/55/preview': { corpo: {} },
    [`GET /${caminho}/ficha/1`]: () => ({ corpo: { itens: [saida()] } }),
    [`PATCH /${caminho}/7`]: (p) => {
      if (falhar) return { status: falhar, corpo: { detail: 'Falha.' } }
      const c = p.corpo as { mascara: string; versao_esperada?: string }
      if (c.versao_esperada && c.versao_esperada !== `v${noServidor.versao}`) return { status: 409, corpo: { detail: 'Mudou.' } }
      noServidor = { mascara: c.mascara, versao: noServidor.versao + 1 }
      return { corpo: saida() }
    },
    [`DELETE /${caminho}/7`]: { status: 204 },
    ...extras,
  })
  const direto = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH' && lenta) {
      const fim = await new Promise<'chega' | 'cai'>((r) => travar.push(r))
      if (fim === 'cai') throw new TypeError('Failed to fetch')
    }
    const resposta = await direto(url, init) // o servidor responde agora...
    if (listas && String(url).includes('/ficha/1')) await new Promise<void>((r) => listas!.push(r)) // ...mas a lista demora
    return resposta
  })
  return s
}
async function abrir(pessoal = false) {
  montar(pessoal)
  return pronto()
}
const montar = (pessoal = false) => montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} pessoal={pessoal} />)
async function pronto() {
  await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
  await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
  const camada = document.querySelector('[data-pintura]') as HTMLElement
  fireEvent.pointerEnter(camada)
  fireEvent.keyDown(window, { key: 'b' })
  return camada
}
const pincelada = (camada: HTMLElement, x: number, y: number) => {
  const onde = { clientX: x * 10 + 5, clientY: y * 10 + 5, pointerId: 1 }
  fireEvent.pointerDown(camada, { button: 0, ...onde })
  fireEvent.pointerUp(camada, onde)
}
const pintou = (x: number, y: number, mascara = noServidor.mascara) => pixelsDe(mascara).has(y * L + x)
/** a pagina fecha: os envios no ar sao cancelados e a memoria da pagina some */
async function fecharPagina() {
  cleanup()
  await act(async () => { travar.splice(0).forEach((f) => f('cai')) })
  esquecerPendentesDaMemoria()
}
const avisaAoSair = () => {
  const ev = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(ev)
  return ev.defaultPrevented
}

beforeEach(() => {
  localStorage.clear()
  esquecerPendentesDaMemoria()
  noServidor = { mascara: VAZIA, versao: 1 }
  travar = []
  lenta = false
  falhar = 0
  listas = null
  vi.stubGlobal('Image', ImagemFalsa)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(contexto as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    return `data:image/png;${[...folha(this).pixels].sort((a, b) => a - b).join('.')}`
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
  HTMLElement.prototype.setPointerCapture = vi.fn()
  URL.createObjectURL = vi.fn(() => 'blob:radiografia')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe.each([['Curadoria', false, 'segmentacoes'], ['Estação', true, 'segmentacoes-pessoais']] as const)('sair durante o salvamento: %s', (_tela, pessoal, caminho) => {
  it('10 saídas com a rede lenta: nenhum traço se perde', async () => {
    for (let vez = 0; vez < 10; vez++) {
      ligarServidor({}, SESSAO, caminho)
      lenta = true
      const camada = await abrir(pessoal)
      pincelada(camada, 2 + vez * 3, 5)
      expect(screen.getByText('…')).toBeTruthy()
      expect(avisaAoSair()).toBe(true)
      await fecharPagina()
      expect(pintou(2 + vez * 3, 5)).toBe(false) // o servidor nao recebeu

      lenta = false
      ligarServidor({}, SESSAO, caminho)
      await abrir(pessoal)
      await waitFor(() => expect(pintou(2 + vez * 3, 5)).toBe(true))
      expect(screen.getByText(/pintura que não tinha sido salva foi recuperada/)).toBeTruthy()
      await waitFor(() => expect(localStorage.length).toBe(0))
      await fecharPagina()
    }
    for (let vez = 0; vez < 10; vez++) expect(pintou(2 + vez * 3, 5)).toBe(true)
  }, 60_000)
})

describe('traço guardado até o servidor confirmar', () => {
  it('com tudo salvo, não avisa ao sair e não sobra nada no navegador', async () => {
    ligarServidor()
    pincelada(await abrir(), 5, 5)
    expect(await screen.findByText('✓')).toBeTruthy()
    expect(avisaAoSair()).toBe(false)
    expect(localStorage.length).toBe(0)
  })

  it.each([['um traço salvo', false], ['uma recuperação', true]])('depois de %s na mesma página, o traço seguinte também é recuperado sem pergunta', async (_antes, recuperou) => {
    ligarServidor()
    lenta = recuperou
    pincelada(await abrir(), 5, 5)
    if (recuperou) {
      await fecharPagina()
      lenta = false
      ligarServidor()
      await abrir()
    }
    await screen.findByText('✓')
    lenta = true
    pincelada(document.querySelector('[data-pintura]')!, 20, 5)
    await fecharPagina()
    lenta = false
    ligarServidor()
    await abrir()
    await waitFor(() => expect(pintou(20, 5)).toBe(true))
    expect(pintou(5, 5)).toBe(true)
    expect(screen.queryByText(/mudou depois/)).toBeNull()
  })

  it('o envio chegou, mas a resposta não: ao reabrir não pergunta nem repete', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    const guardada = JSON.parse(localStorage.getItem(localStorage.key(0)!)!).mascara as string
    await fecharPagina()
    noServidor = { mascara: guardada, versao: 2 }
    lenta = false
    const s = ligarServidor()
    await abrir()
    await waitFor(() => expect(localStorage.length).toBe(0))
    expect(s.alteracoes()).toEqual([])
    expect(screen.queryByText(/recuperada/)).toBeNull()
  })

  it('dois traços, só o primeiro chegou: o segundo é recuperado', async () => {
    ligarServidor()
    lenta = true
    const camada = await abrir()
    pincelada(camada, 5, 5)
    const primeiro = JSON.parse(localStorage.getItem(localStorage.key(0)!)!).mascara as string
    pincelada(camada, 30, 12)
    await fecharPagina()
    noServidor = { mascara: primeiro, versao: 2 }
    lenta = false
    ligarServidor()
    await abrir()
    await waitFor(() => expect(pintou(30, 12)).toBe(true))
    expect(pintou(5, 5)).toBe(true)
  })

  it('a pintura mudou em outro lugar: não passa por cima, pergunta', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    await fecharPagina()
    const outra = `data:image/png;${15 * L + 35}`
    noServidor = { mascara: outra, versao: 9 }
    lenta = false
    const s = ligarServidor()
    await abrir()
    expect(await screen.findByText(/Osso.*mudou depois/)).toBeTruthy()
    expect(noServidor.mascara).toBe(outra)
    expect(s.alteracoes()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Usar a pintura guardada' }))
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    await waitFor(() => expect(localStorage.length).toBe(0))
    await waitFor(() => expect(screen.queryByText(/mudou depois/)).toBeNull())
  })

  it('descartar a pintura guardada mantém a do servidor', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    await fecharPagina()
    noServidor = { mascara: `data:image/png;${15 * L + 35}`, versao: 9 }
    lenta = false
    ligarServidor()
    await abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    expect(localStorage.length).toBe(0)
    expect(pintou(5, 5)).toBe(false)
  })

  it('outra pessoa no mesmo navegador não recebe nem envia o traço', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    await fecharPagina()
    lenta = false
    const s = ligarServidor({}, { ...SESSAO, id: 4 })
    await abrir()
    expect(s.alteracoes()).toEqual([])
    expect(localStorage.length).toBe(1) // continua guardado para o dono
  })

  /** ha uma pintura guardada (5,5) e o servidor tem outra (35,15) */
  async function comConflito() {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    await fecharPagina()
    noServidor = { mascara: `data:image/png;${15 * L + 35}`, versao: 9 }
    lenta = false
    ligarServidor()
    const camada = await abrir()
    await screen.findByText(/mudou depois/)
    return camada
  }
  const naTela = (x: number, y: number) => {
    const c = document.querySelector('canvas')!
    return folha(c).pixels.has(y * L + x)
  }

  it('com a pergunta aberta não dá para pintar; ela volta ao reabrir', async () => {
    const camada = await comConflito()
    pincelada(camada, 20, 5)
    fireEvent.click(screen.getByRole('button', { name: /buracos/i }))
    await agir()
    expect(screen.getByText('Responda primeiro qual versão da pintura vale.')).toBeTruthy()
    expect([pintou(20, 5), naTela(20, 5)]).toEqual([false, false])
    await fecharPagina()
    ligarServidor()
    await abrir()
    expect(await screen.findByText(/mudou depois/)).toBeTruthy()
  })

  it.each([['Usar a pintura guardada', true], ['Descartar', false]] as const)('%s: não deixa pintar durante a troca, e a tela fica igual ao servidor', async (botao, usou) => {
    const camada = await comConflito()
    lenta = true
    fireEvent.click(screen.getByRole('button', { name: botao }))
    pincelada(camada, 20, 5)
    lenta = false
    await soltarEnvios()
    await agir()
    expect([naTela(5, 5), naTela(35, 15), naTela(20, 5)]).toEqual([usou, !usou, false])
    expect([pintou(5, 5), pintou(35, 15), pintou(20, 5)]).toEqual([usou, !usou, false])
    expect(localStorage.length).toBe(0)
    pincelada(camada, 20, 5) // e volta a aceitar pintura
    await waitFor(() => expect(pintou(20, 5)).toBe(true))
  })

  it('duas abas: a outra aba não apaga um traço já confirmado', async () => {
    // aba A pinta com a rede lenta e continua aberta
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    const daAbaA = { ...localStorage }
    await fecharPagina()
    Object.entries(daAbaA).forEach(([k, v]) => localStorage.setItem(k, v))
    // aba B abre o mesmo exame e reenvia o que achou guardado (preso na rede)
    ligarServidor()
    await abrir()
    expect(travar.length).toBe(1)
    // enquanto isso, a aba A confirma o 1o e o 2o traco
    noServidor = { mascara: `data:image/png;${5 * L + 5}.${5 * L + 20}`, versao: 3 }
    Object.keys(daAbaA).forEach((k) => localStorage.removeItem(k))
    lenta = false
    await soltarEnvios()
    await agir()
    expect([pintou(5, 5), pintou(20, 5)]).toEqual([true, true])
    expect(naTela(20, 5)).toBe(true) // e a aba B passa a mostrar a versao nova
    expect(screen.queryByText(/mudou depois/)).toBeNull()
  })

  it('lista antiga que chega depois da confirmação não apaga o traço', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    cleanup() // troca de corte...
    listas = []
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} />) // ...e volta
    await agir()
    expect(listas.length).toBe(1)
    await soltarEnvios() // confirmado antes de a lista (velha) chegar
    lenta = false
    const presas = listas
    listas = null
    await act(async () => presas.forEach((f) => f()))
    await agir()
    expect(naTela(5, 5)).toBe(true)
  })

  it('estrutura recém-criada: o primeiro traço é recuperado sem pergunta', async () => {
    let existe = false
    const saida = () => ({ id: 7, curation_id: 1, nome: 'Dente', dente: null, cor: '#56b4e9', largura: L, altura: A, plano: null, corte: null, mascara: noServidor.mascara, atualizado_em: `v${noServidor.versao}` })
    const rotas: Record<string, Rota> = {
      'GET /segmentacoes/ficha/1': () => ({ corpo: { itens: existe ? [saida()] : [] } }),
      'POST /segmentacoes/ficha/1': () => { existe = true; return { corpo: saida() } },
    }
    ligarServidor(rotas)
    const camada = await abrir()
    fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ }))
    await agir()
    noServidor.versao += 1 // ex.: a cor mudou depois
    lenta = true
    pincelada(camada, 5, 5)
    await fecharPagina()
    lenta = false
    ligarServidor(rotas)
    await abrir()
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    expect(screen.queryByText(/mudou depois/)).toBeNull()
  })

  it('a falha chega depois de sair da pintura: qualquer tela avisa e tenta de novo', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    cleanup()
    montarTela(<AvisoPinturaPendente />) // a peca que fica em todas as telas
    expect(screen.queryByRole('alert')).toBeNull()
    await soltarEnvios('cai')
    expect(screen.getByRole('alert').textContent).toContain('Uma pintura não foi salva.')
    lenta = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('o reenvio falha, a pessoa pinta por cima e salva: os dois traços ficam e não sobra pergunta', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    await fecharPagina()
    lenta = false
    falhar = 500
    ligarServidor()
    const camada = await abrir()
    await screen.findByText('!')
    falhar = 0
    pincelada(camada, 20, 5)
    await screen.findByText('✓')
    expect([pintou(5, 5), pintou(20, 5), localStorage.length]).toEqual([true, true, 0])
    expect(screen.queryByText(/mudou depois/)).toBeNull()
  })

  it('estrutura apagada em outro lugar: explica e para de avisar ao sair', async () => {
    ligarServidor()
    const camada = await abrir()
    pincelada(camada, 2, 5)
    await waitFor(() => expect(pintou(2, 5)).toBe(true)) // ja houve um salvamento antes
    falhar = 404
    pincelada(camada, 5, 5)
    await screen.findByRole('alert')
    await agir(150)
    expect(screen.getByRole('alert').textContent).toBe('Falha.') // o traco se perdeu: a explicacao fica
    expect(avisaAoSair()).toBe(false)
    expect(localStorage.length).toBe(0)
  })

  it('com o traço ainda em andamento (botão apertado) o navegador também avisa', async () => {
    ligarServidor()
    const camada = await abrir()
    fireEvent.pointerDown(camada, { button: 0, pointerId: 1, clientX: 55, clientY: 55 })
    expect(avisaAoSair()).toBe(true)
    fireEvent.pointerUp(camada, { pointerId: 1 })
    await screen.findByText('✓')
    expect(avisaAoSair()).toBe(false)
  })

  it('rascunho com mais de 30 dias sai do navegador', async () => {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    const chave = localStorage.key(0)!
    await fecharPagina()
    localStorage.setItem(chave, JSON.stringify({ ...JSON.parse(localStorage.getItem(chave)!), quando: Date.now() - 31 * 24 * 3600 * 1000 }))
    lenta = false
    const s = ligarServidor()
    await abrir()
    await agir()
    expect(localStorage.length).toBe(0)
    expect(s.alteracoes()).toEqual([])
  })

  it('salvamento falhou: o traço fica guardado e o navegador avisa ao sair', async () => {
    ligarServidor({ 'PATCH /segmentacoes/7': { status: 500, corpo: { detail: 'Falha.' } } })
    pincelada(await abrir(), 5, 5)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(localStorage.length).toBe(1)
    expect(avisaAoSair()).toBe(true)
  })

  it('sair e voltar sem fechar a página: o envio antigo não passa por cima do novo', async () => {
    ligarServidor()
    lenta = true
    const camada = await abrir()
    pincelada(camada, 5, 5)
    pincelada(camada, 12, 5) // fica na fila atras do primeiro
    cleanup() // ex.: trocou de corte e voltou; a pagina continua aberta
    const de_novo = await abrir()
    pincelada(de_novo, 30, 12)
    lenta = false
    await act(async () => { travar.splice(0).forEach((f) => f('chega')) })
    expect(await screen.findByText('✓')).toBeTruthy()
    expect([pintou(5, 5), pintou(12, 5), pintou(30, 12)]).toEqual([true, true, true])
    expect(localStorage.length).toBe(0)
  })

  it('apagar a estrutura apaga também o traço guardado', async () => {
    ligarServidor({ 'PATCH /segmentacoes/7': { status: 500, corpo: {} } })
    pincelada(await abrir(), 5, 5)
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: /Apagar.*Osso|Apagar estrutura/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Apagar\?/ }))
    await waitFor(() => expect(localStorage.length).toBe(0))
    expect(avisaAoSair()).toBe(false)
  })

  it('navegador sem armazenamento: continua salvando e avisando', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('cheio') })
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    expect(avisaAoSair()).toBe(true)
    lenta = false
    await act(async () => { travar.splice(0).forEach((f) => f('chega')) })
    expect(await screen.findByText('✓')).toBeTruthy()
    expect(pintou(5, 5)).toBe(true)
  })
})

// Caminhos achados pela revisao separada do PR 662.
describe('a versão da tela deixou de valer no meio do trabalho', () => {
  const OUTRA = `data:image/png;${15 * L + 35}` // o que outra pessoa pintou
  const naTela = (x: number, y: number) => folha(document.querySelector('canvas')!).pixels.has(y * L + x)
  const guardados = () => Object.values({ ...localStorage }).map((v) => JSON.parse(v as string).mascara as string)
  const outroGrava = () => { noServidor = { mascara: OUTRA, versao: noServidor.versao + 1 } }
  const apertar = (camada: HTMLElement, x: number, y: number) => fireEvent.pointerDown(camada, { button: 0, pointerId: 1, clientX: x * 10 + 5, clientY: y * 10 + 5 })
  /** o traco (5,5) de outra vez esta sendo reenviado, preso na rede */
  async function reenvioNoAr() {
    ligarServidor()
    lenta = true
    pincelada(await abrir(), 5, 5)
    await fecharPagina()
    ligarServidor()
    const camada = await abrir()
    expect(travar.length).toBe(1)
    return camada
  }
  async function descartarTudo() {
    for (let b = screen.queryAllByRole('button', { name: 'Descartar' })[0]; b; b = screen.queryAllByRole('button', { name: 'Descartar' })[0]) {
      fireEvent.click(b)
      await agir(150)
    }
  }

  it.each([['depois de a lista chegar', false], ['com a lista ainda vindo', true]])('traço começado antes da recusa, solto %s: não passa por cima e fica guardado', async (_quando, listaLenta) => {
    const camada = await reenvioNoAr()
    apertar(camada, 20, 5)
    outroGrava()
    lenta = false
    if (listaLenta) listas = []
    await soltarEnvios()
    fireEvent.pointerUp(camada, { pointerId: 1 })
    await agir()
    if (listaLenta) {
      const presas = listas!
      listas = null
      await act(async () => presas.forEach((f) => f()))
      await agir()
    }
    expect(noServidor.mascara).toBe(OUTRA)
    expect(guardados().some((m) => pintou(20, 5, m) && pintou(5, 5, m))).toBe(true)
    expect(screen.queryAllByText(/mudou depois/).length).toBeGreaterThan(0)
    expect(naTela(35, 15)).toBe(true)
  })

  it('pontos, varinha e desfazer não trazem de volta a versão antiga', async () => {
    const camada = await reenvioNoAr()
    fireEvent.keyDown(window, { key: 'p' })
    for (const [x, y] of [[10, 3], [16, 3], [13, 8]]) pincelada(camada, x, y)
    fireEvent.keyDown(window, { key: 'Enter' })
    await agir(20)
    outroGrava()
    lenta = false
    await soltarEnvios()
    await descartarTudo()
    expect(naTela(35, 15)).toBe(true)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    pincelada(camada, 20, 12) // seria o 4o ponto do preenchimento antigo
    await agir()
    expect(noServidor.mascara).toBe(OUTRA)
  })

  it('descartar no aviso geral pede confirmação e a tela aberta volta ao que está no servidor', async () => {
    ligarServidor()
    montarTela(<AvisoPinturaPendente />)
    const camada = await abrir()
    falhar = 500
    pincelada(camada, 5, 5)
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    expect(screen.getByText('Descartar a pintura que não foi salva?')).toBeTruthy()
    expect(localStorage.length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    await agir(150)
    falhar = 0
    expect([naTela(5, 5), localStorage.length, avisaAoSair()]).toEqual([false, 0, false])
    pincelada(camada, 20, 5)
    await waitFor(() => expect(pintou(20, 5)).toBe(true))
    expect(pintou(5, 5)).toBe(false)
  })

  it.each([['ficha', false, 'segmentacoes'], ['pessoal', true, 'segmentacoes-pessoais']] as const)('sessão vencida e outra pessoa entra na mesma página (%s): ela não vê, não envia e não apaga', async (_camada, pessoal, caminho) => {
    ligarServidor({}, SESSAO, caminho)
    const camada = await abrir(pessoal)
    falhar = 401
    pincelada(camada, 5, 5)
    await agir()
    expect(screen.getByText('!')).toBeTruthy() // nao fica com o sinal de salvo
    expect(avisaAoSair()).toBe(true)
    cleanup() // vai ao login sem recarregar a pagina
    falhar = 0
    const s = ligarServidor({}, { ...SESSAO, id: 4 }, caminho)
    montarTela(<AvisoPinturaPendente />)
    await agir()
    expect(screen.queryByRole('alert')).toBeNull()
    await tentarDeNovo()
    expect(s.alteracoes()).toEqual([])
    cleanup()
    // o dono volta e recupera
    ligarServidor({}, SESSAO, caminho)
    await abrir(pessoal)
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
  })

  it('falha por outro motivo e outra pessoa entra: o aviso é só do dono', async () => {
    ligarServidor()
    falhar = 500
    pincelada(await abrir(), 5, 5)
    await agir()
    cleanup()
    falhar = 0
    const s = ligarServidor({}, { ...SESSAO, id: 4 })
    montarTela(<AvisoPinturaPendente />)
    await agir()
    expect(screen.queryByRole('alert')).toBeNull()
    await tentarDeNovo()
    expect(s.alteracoes()).toEqual([])
    expect(localStorage.length).toBe(1)
  })

  it('sem confirmar quem é a pessoa, não abre para pintar; abre sozinho quando a conexão volta, com o traço pendente', async () => {
    ligarServidor()
    falhar = 500
    pincelada(await abrir(), 5, 5)
    await agir()
    cleanup()
    falhar = 0
    ligarServidor({ 'GET /auth/me': { status: 503, corpo: {} } })
    montar()
    expect(await screen.findByText(/Não foi possível confirmar o seu acesso/)).toBeTruthy()
    pincelada(document.querySelector('[data-pintura]')!, 20, 5)
    expect(noServidor.mascara).toBe(VAZIA)
    ligarServidor()
    await waitFor(() => expect(screen.queryByText(/Não foi possível confirmar/)).toBeNull(), { timeout: 5000 })
    await waitFor(() => expect(pintou(5, 5)).toBe(true)) // o que tinha falhado e reenviado
    expect(naTela(5, 5)).toBe(true)
  })

  it('a lista falha depois da recusa: insiste e volta a aceitar pintura', async () => {
    const camada = await reenvioNoAr()
    outroGrava()
    lenta = false
    ligarServidor({ 'GET /segmentacoes/ficha/1': { status: 500, corpo: { detail: 'Fora do ar.' } } })
    await soltarEnvios()
    expect(await screen.findByText('Fora do ar.')).toBeTruthy()
    ligarServidor()
    await screen.findByText(/mudou depois/, {}, { timeout: 5000 })
    expect(screen.queryByText('Fora do ar.')).toBeNull()
    await descartarTudo()
    pincelada(camada, 20, 5)
    await waitFor(() => expect(pintou(20, 5)).toBe(true))
    expect(pintou(35, 15)).toBe(true)
  })

  it('sessão vencida depois de um traço salvo: o sinal deixa de ser ✓ e o navegador avisa ao sair', async () => {
    ligarServidor()
    const camada = await abrir()
    pincelada(camada, 5, 5)
    await screen.findByText('✓')
    falhar = 401
    pincelada(camada, 20, 5)
    expect(await screen.findByText('!')).toBeTruthy()
    expect(screen.queryByText('✓')).toBeNull()
    expect(avisaAoSair()).toBe(true)
  })

  it('o servidor gravou, a resposta se perdeu e a pessoa pintou de novo: sem pergunta falsa', async () => {
    ligarServidor()
    const camada = await abrir()
    lenta = true
    pincelada(camada, 5, 5)
    noServidor = { mascara: guardados()[0], versao: 2 } // chegou...
    await soltarEnvios('cai') // ...mas a resposta nao voltou
    lenta = false
    pincelada(camada, 20, 5)
    await waitFor(() => expect([pintou(5, 5), pintou(20, 5)]).toEqual([true, true]))
    await agir()
    expect(screen.queryByText(/mudou depois/)).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('depois de "Tentar de novo" no aviso geral, o traço seguinte é recuperado sem pergunta', async () => {
    ligarServidor()
    const camada = await abrir()
    falhar = 500
    pincelada(camada, 5, 5)
    await agir()
    falhar = 0
    await act(async () => tentarDeNovo())
    await screen.findByText('✓')
    lenta = true
    pincelada(camada, 20, 5)
    await fecharPagina()
    lenta = false
    ligarServidor()
    await abrir()
    await waitFor(() => expect(pintou(20, 5)).toBe(true))
    expect(screen.queryByText(/mudou depois/)).toBeNull()
  })

  it('tentar de novo não passa por cima do que outra pessoa gravou nesse meio tempo', async () => {
    ligarServidor()
    const camada = await abrir()
    falhar = 500
    pincelada(camada, 5, 5)
    await agir()
    falhar = 0
    outroGrava()
    await act(async () => tentarDeNovo())
    expect(await screen.findByText(/mudou depois/)).toBeTruthy()
    expect(noServidor.mascara).toBe(OUTRA)
  })
})

// A fila, sem a tela.
describe('regras da fila', () => {
  const D = { usuario: 3, ficha: 1, camada: 'ficha' as const, id: 7 }
  const NADA = { confirmada: VAZIA, versao: 'v1' }
  const presa = () => new Promise<never>(() => undefined)
  const noExame = (mascara: string) => [{ id: 7, mascara, atualizado_em: 'v1' }] as never
  const mesma = async (a: string, b: string) => a === b

  it('cada aba guarda na própria chave', () => {
    void salvarPintura(D, 'A', NADA, presa)
    esquecerPendentesDaMemoria() // outra aba
    void salvarPintura(D, 'B', NADA, presa)
    expect(Object.values({ ...localStorage }).map((v) => JSON.parse(v as string).mascara).sort()).toEqual(['A', 'B'])
  })

  it('o reenvio só apaga o rascunho que leu: a outra aba pode ter guardado um mais novo', async () => {
    void salvarPintura(D, 'A', NADA, presa)
    const chave = localStorage.key(0)!
    esquecerPendentesDaMemoria()
    const { recuperar } = await conferirPendentes(D, noExame(VAZIA), mesma, Date.now())
    localStorage.setItem(chave, JSON.stringify({ ...JSON.parse(localStorage.getItem(chave)!), mascara: 'A2' }))
    await reenviarGuardada(recuperar[0], async () => ({ id: 7, mascara: 'A', atualizado_em: 'v2' }) as never)
    expect(JSON.parse(localStorage.getItem(chave)!).mascara).toBe('A2')
  })

  it('estrutura fora de uma lista pedida antes do traço: o rascunho fica; numa lista posterior, sai', async () => {
    void salvarPintura(D, 'A', NADA, presa)
    esquecerPendentesDaMemoria()
    await conferirPendentes(D, [], mesma, Date.now() - 1000)
    expect(localStorage.length).toBe(1)
    await conferirPendentes(D, [], mesma, Date.now() + 1000)
    expect(localStorage.length).toBe(0)
  })

  it('vai para o navegador só o que foi autorizado, mesmo que o rascunho traga mais campos', async () => {
    void salvarPintura({ ...D, nome: 'texto digitado' } as never, 'A', NADA, presa)
    const campos = ['camada', 'confirmada', 'enviada', 'ficha', 'id', 'mascara', 'quando', 'usuario']
    expect(Object.keys(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).sort()).toEqual(campos)
    esquecerPendentesDaMemoria()
    const { recuperar } = await conferirPendentes(D, noExame(VAZIA), mesma, Date.now())
    reenviarGuardada({ ...recuperar[0], nome: 'texto digitado' } as never, presa)
    void salvarPintura(D, 'B', NADA, presa)
    for (const v of Object.values({ ...localStorage })) expect(Object.keys(JSON.parse(v as string)).sort()).toEqual(campos)
  })

  it('abrir qualquer tela tira os rascunhos com mais de 30 dias, de qualquer pessoa', () => {
    const guardado = (dias: number) => JSON.stringify({ ...D, usuario: 99, mascara: 'A', enviada: null, confirmada: null, quando: Date.now() - dias * 24 * 3600 * 1000 })
    localStorage.setItem('radix-pintura-pendente:99:ficha:1:7:x', guardado(40))
    localStorage.setItem('radix-pintura-pendente:99:ficha:1:8:x', guardado(29))
    localStorage.setItem('tema', 'dark')
    montarTela(<AvisoPinturaPendente />)
    expect(Object.keys({ ...localStorage }).sort()).toEqual(['radix-pintura-pendente:99:ficha:1:8:x', 'tema'])
  })

  it('segurar a saída (criar, propagar, traço em andamento) vale até soltar', () => {
    const soltar = segurarSaida()
    expect(avisaAoSair()).toBe(true)
    soltar()
    soltar()
    expect(avisaAoSair()).toBe(false)
  })
})

// RDX-061 e RDX-062 (22/12/2026), itens 3 e 4 do teste pelo navegador.
describe('estrutura sendo criada e estado do salvamento', () => {
  const estrutura = (id: number, nome: string, mascara = VAZIA, extra: object = {}) => ({ id, curation_id: 1, nome, dente: null, cor: '#56b4e9', largura: L, altura: A, plano: null, corte: null, mascara, atualizado_em: 'v1', ...extra })

  it.each([['sem nenhuma estrutura', false], ['com outra estrutura selecionada', true]])('criação lenta, %s: avisa, não aceita traço, e depois pinta na nova', async (_caso, jaTem) => {
    let criar = () => {}
    const gravadas: Record<number, string> = {}
    ligarServidor({
      'GET /segmentacoes/ficha/1': { corpo: { itens: jaTem ? [estrutura(7, 'Osso')] : [] } },
      'POST /segmentacoes/ficha/1': { corpo: estrutura(8, 'Dente') },
      ...Object.fromEntries([7, 8].map((id) => [`PATCH /segmentacoes/${id}`, (p: { corpo: unknown }) => { gravadas[id] = (p.corpo as { mascara: string }).mascara; return { corpo: estrutura(id, 'x', gravadas[id]) } }])),
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') await new Promise<void>((r) => { criar = r })
      return direto(url, init)
    })
    const camada = await abrir()
    fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ }))
    expect(screen.getByText('Criando a estrutura… Aguarde para pintar.')).toBeTruthy()
    pincelada(camada, 5, 5)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await agir()
    expect(gravadas).toEqual({})
    await act(async () => criar())
    await agir()
    expect(screen.queryByText(/Criando a estrutura/)).toBeNull()
    pincelada(camada, 20, 5)
    await waitFor(() => expect(gravadas[8]).toBeTruthy())
    expect(pintou(20, 5, gravadas[8])).toBe(true)
    expect(pintou(5, 5, gravadas[8])).toBe(false)
    expect(gravadas[7]).toBeUndefined()
  })

  it('perto da imagem: Salvando…, Salvo, e na falha o botão que tenta de novo', async () => {
    ligarServidor()
    const camada = await abrir()
    const estado = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? null
    expect(estado()).toBeNull()
    lenta = true
    pincelada(camada, 5, 5)
    expect(estado()).toBe('Salvando…')
    // fica na area da imagem, e nao no painel que rola
    expect(screen.getByRole('group', { name: 'Estado do salvamento' }).parentElement).toBe(camada.parentElement)
    lenta = false
    await soltarEnvios()
    expect(estado()).toMatch(/^Salvo às \d{2}:\d{2}$/)
    falhar = 500
    pincelada(camada, 20, 5)
    await waitFor(() => expect(estado()).toBe('Não foi salvo. Tentando de novo…Tentar de novo'))
    falhar = 0
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(estado()).toMatch(/^Salvo às/))
    expect(pintou(20, 5)).toBe(true)
  })

  it('troca de corte: continua na mesma estrutura; sem ela no corte, pede para escolher em vez de mandar criar', async () => {
    const tc = (id: number, nome: string, corte: number) => estrutura(id, nome, VAZIA, { plano: 'axial', corte })
    ligarServidor({
      'GET /corte': { corpo: {} },
      'GET /segmentacoes/ficha/1': { corpo: { itens: [tc(1, 'Osso', 10), tc(2, 'Dente', 10), tc(3, 'Osso', 11), tc(4, 'Dente', 11), tc(5, 'Dente', 12)] } },
    })
    const noCorte = async (corte: number, ativoId: number) => {
      cleanup()
      montarTela(<PintorSegmentacao curationId={1} dentesFicha={[]} urlImagem="http://api.teste/corte" corteTc={{ plano: 'axial', corte }} sessaoVista={{ zoom: 1, desloc: { x: 0, y: 0 }, ferramenta: 'pincel', ativoId }} />)
      await pronto()
    }
    const contagem = () => screen.queryByText(/pixels pintados/)?.textContent ?? null
    await noCorte(11, 1) // vinha do "Osso" do corte 10
    await waitFor(() => expect(contagem()).toMatch(/^Osso/))
    await noCorte(12, 1) // no corte 12 nao ha "Osso"
    await waitFor(() => expect(screen.getByText('Escolha ao lado a estrutura que você quer pintar.')).toBeTruthy())
    expect(contagem()).toBeNull()
    expect(screen.queryByText(/Crie uma estrutura/)).toBeNull()
  })

  const gravacoes = (ids: number[], g: number[]) => Object.fromEntries(ids.map((id) => [`PATCH /segmentacoes/${id}`, (p: { corpo: unknown }) => { g.push(id); return { corpo: estrutura(id, 'x', (p.corpo as { mascara: string }).mascara) } }]))

  it('nomes repetidos: recarregar o exame mantém a estrutura selecionada', async () => {
    const g: number[] = []
    let cai = true
    ligarServidor({
      'GET /segmentacoes/ficha/1': () => ({ corpo: { itens: [estrutura(1, 'Lesão'), estrutura(2, 'Lesão')] } }),
      ...gravacoes([1], g),
      'PATCH /segmentacoes/2': (p) => { if (cai) return { status: 500, corpo: {} }; g.push(2); return { corpo: estrutura(2, 'x', (p.corpo as { mascara: string }).mascara) } },
    })
    montarTela(<AvisoPinturaPendente />)
    const camada = await abrir()
    pincelada(camada, 5, 5)
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    await agir(150)
    cai = false
    pincelada(camada, 20, 5)
    await waitFor(() => expect(g).toEqual([2]))
  })

  /** tomografia com "Osso" nos cortes 10 e 11; o POST fica preso ate responder() */
  function tomografia(g: number[], falha = false) {
    const tc = (id: number, nome: string, corte: number) => estrutura(id, nome, VAZIA, { plano: 'axial', corte })
    let criada = false
    let liberar = () => {}
    ligarServidor({
      'GET /corte': { corpo: {} },
      'GET /segmentacoes/ficha/1': () => ({ corpo: { itens: [...(criada ? [tc(8, 'Dente', 10)] : []), tc(1, 'Osso', 10), tc(3, 'Osso', 11)] } }),
      'POST /segmentacoes/ficha/1': () => { if (falha) return { status: 500, corpo: { detail: 'Quebrou.' } }; criada = true; return { corpo: tc(8, 'Dente', 10) } },
      ...gravacoes([1, 3, 8], g),
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      if (i?.method === 'POST') await new Promise<void>((r) => { liberar = r })
      return direto(u, i)
    })
    let sessao = { zoom: 1, desloc: { x: 0, y: 0 }, ferramenta: 'pincel' as const, ativoId: 1 as number | null }
    return {
      ir: async (corte: number) => {
        cleanup()
        montarTela(<PintorSegmentacao curationId={1} dentesFicha={[]} urlImagem="http://api.teste/corte" corteTc={{ plano: 'axial', corte }} sessaoVista={sessao} aoMudarSessao={(s) => { sessao = s as typeof sessao }} />)
        return pronto()
      },
      responder: async () => { await act(async () => liberar()); await agir(100) },
    }
  }
  const clicarCriar = async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ })); await agir() }

  it('trocar de corte e voltar durante a criação: continua esperando, e depois pinta na nova', async () => {
    const g: number[] = []
    const { ir, responder } = tomografia(g)
    await ir(10)
    await clicarCriar()
    await ir(11)
    expect(screen.queryByText(/Criando a estrutura/)).toBeNull() // no corte 11 pode pintar
    const camada = await ir(10)
    expect(screen.getByText(/Criando a estrutura/)).toBeTruthy()
    pincelada(camada, 5, 5)
    await agir()
    expect(g).toEqual([])
    await responder()
    expect(screen.queryByText(/Criando a estrutura/)).toBeNull()
    pincelada(camada, 20, 5)
    await waitFor(() => expect(g).toEqual([8]))
  })

  it('a criação termina com a pessoa em outro corte: ao voltar, a nova está selecionada', async () => {
    const g: number[] = []
    const { ir, responder } = tomografia(g)
    await ir(10)
    await clicarCriar()
    await ir(11)
    await responder()
    pincelada(await ir(10), 5, 5)
    await waitFor(() => expect(g).toEqual([8]))
  })

  it.each(['depois', 'antes'])('a criação falha %s de voltar ao corte: a tela diz que não criou', async (quando) => {
    const { ir, responder } = tomografia([], true)
    await ir(10)
    await clicarCriar()
    await ir(11)
    if (quando === 'antes') await responder()
    await ir(10)
    if (quando === 'depois') await responder()
    expect((await screen.findByRole('alert')).textContent).toBe('Quebrou.')
  })

  it('com a lista de estruturas ainda carregando, não cria nem pinta', async () => {
    const g: number[] = []
    ligarServidor({ 'GET /segmentacoes/ficha/1': { corpo: { itens: [estrutura(1, 'Osso')] } }, ...gravacoes([1], g) })
    listas = []
    montar()
    await waitFor(() => expect(listas).toHaveLength(1))
    await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
    expect((screen.getByRole('button', { name: /^\+ Criar/ }) as HTMLButtonElement).disabled).toBe(true)
    const presas = listas
    listas = null
    await act(async () => presas.forEach((f) => f()))
    const camada = await pronto()
    expect((screen.getByRole('button', { name: /^\+ Criar/ }) as HTMLButtonElement).disabled).toBe(false)
    // recarrega (outra pessoa mudou) com a lista presa: o traco de agora sumiria quando ela chegasse
    listas = []
    await act(async () => desistirDaPintura({ usuario: 3, ficha: 1, camada: 'ficha', id: 99 }))
    await waitFor(() => expect(listas).toHaveLength(1))
    pincelada(camada, 5, 5)
    await agir()
    expect(g).toEqual([])
    const outras = listas
    listas = null
    await act(async () => outras.forEach((f) => f()))
    await agir(100)
    pincelada(camada, 5, 5)
    await waitFor(() => expect(g).toEqual([1]))
  })

  it.each(['antes', 'depois'])('a lista recarrega durante a criação e chega %s da resposta: a nova aparece uma vez e fica selecionada', async (quando) => {
    const g: number[] = []
    let criada = false
    let responder = () => {}
    ligarServidor({
      'GET /segmentacoes/ficha/1': () => ({ corpo: { itens: [...(criada ? [estrutura(8, 'Dente')] : []), estrutura(1, 'Osso')] } }),
      'POST /segmentacoes/ficha/1': () => { criada = true; return { corpo: estrutura(8, 'Dente') } },
      ...gravacoes([1, 8], g),
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      if (i?.method !== 'POST') return direto(u, i)
      const r = quando === 'antes' ? await direto(u, i) : null // o servidor criou, a resposta demora
      await new Promise<void>((ok) => { responder = ok })
      return r ?? direto(u, i)
    })
    const camada = await abrir()
    fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ }))
    await agir()
    if (quando === 'depois') listas = []
    await act(async () => desistirDaPintura({ usuario: 3, ficha: 1, camada: 'ficha', id: 99 }))
    await agir(100)
    await act(async () => responder())
    await agir(100)
    const presas = listas ?? []
    listas = null
    await act(async () => presas.forEach((f) => f()))
    await agir(150)
    expect(screen.getAllByTitle('Pintar esta estrutura')).toHaveLength(2)
    pincelada(camada, 5, 5)
    await waitFor(() => expect(g).toEqual([8]))
  })

  it('a estrutura selecionada foi apagada em outro lugar: não passa a pintar em outra', async () => {
    const g: number[] = []
    let apagada = false
    ligarServidor({
      'GET /segmentacoes/ficha/1': () => ({ corpo: { itens: [estrutura(1, 'Osso'), ...(apagada ? [] : [estrutura(2, 'Lesão')])] } }),
      ...gravacoes([1], g),
      'PATCH /segmentacoes/2': () => { apagada = true; return { status: 409, corpo: { detail: 'Mudou.' } } },
    })
    const camada = await abrir()
    pincelada(camada, 5, 5)
    await screen.findByText(/Escolha ao lado/)
    // outra recarga antes da escolha tambem nao escolhe por ela
    await act(async () => desistirDaPintura({ usuario: 3, ficha: 1, camada: 'ficha', id: 99 }))
    await agir(150)
    pincelada(camada, 20, 5)
    await agir(150)
    expect(g).toEqual([])
  })

  it('fechar a página durante a criação pede confirmação', async () => {
    const { ir, responder } = tomografia([])
    await ir(10)
    expect(avisaAoSair()).toBe(false)
    await clicarCriar()
    expect(avisaAoSair()).toBe(true)
    await responder()
    expect(avisaAoSair()).toBe(false)
  })

  it('a criação falha: explica e volta a aceitar pintura na estrutura selecionada', async () => {
    const g: number[] = []
    ligarServidor({
      'GET /segmentacoes/ficha/1': { corpo: { itens: [estrutura(7, 'Osso')] } },
      'POST /segmentacoes/ficha/1': { status: 500, corpo: { detail: 'Quebrou.' } },
      ...gravacoes([7], g),
    })
    const camada = await abrir()
    fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('Quebrou.')
    pincelada(camada, 5, 5)
    await waitFor(() => expect(g).toEqual([7]))
  })
})

describe('duas áreas de pintura: a pessoal e a da ficha (RDX-060)', () => {
  const comAreas = (pessoal: number, ficha: number) => ({
    'GET /segmentacoes/areas/1': { corpo: { curation_id: 1, pessoal, ficha } },
    'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [] } },
  })
  const gravacoes = (s: ReturnType<typeof ligarServidor>) => s.pedidos.filter((p) => p.metodo !== 'GET')

  it('na ficha: diz o número dela, onde grava e quantas há na área pessoal', async () => {
    const s = ligarServidor(comAreas(3, 1))
    await abrir()
    const area = screen.getByRole('region', { name: 'Área de pintura' })
    expect((await screen.findByRole('note')).textContent).toBe('Você também tem 3 estruturas na sua área pessoal deste exame. Elas não aparecem aqui.')
    expect(area.textContent).toContain('Ficha nº 1. Você está pintando na ficha do exame.')
    expect(gravacoes(s)).toEqual([]) // nada copiado nem publicado sozinho
  })

  it('na área pessoal: avisa das estruturas da ficha', async () => {
    const s = ligarServidor(comAreas(3, 1))
    await abrir(true)
    expect((await screen.findByRole('note')).textContent).toBe('A ficha deste exame também tem 1 estrutura pintada na Curadoria. Ela não aparece aqui.')
    expect(screen.getByText(/sua área pessoal, que só você vê/)).toBeTruthy()
    expect(gravacoes(s)).toEqual([])
  })

  it('sem pintura na outra área, ou sem resposta do servidor: não avisa', async () => {
    ligarServidor(comAreas(0, 5))
    await abrir()
    await agir()
    expect(screen.queryByRole('note')).toBeNull()
    cleanup()
    ligarServidor({ 'GET /segmentacoes/areas/1': { status: 500, corpo: {} } })
    await abrir()
    await agir()
    expect(screen.queryByRole('note')).toBeNull()
  })

  /** as duas telas montadas juntas, como na Curadoria; o servidor conta o que recebeu */
  function duasTelas() {
    const total = { pessoal: 0, ficha: 0 }
    const nova = (id: number, nome = 'Dente') => ({ id, curation_id: 1, nome, dente: null, cor: '#56b4e9', largura: L, altura: A, plano: null, corte: null, mascara: VAZIA, atualizado_em: 'v1' })
    const s = ligarServidor({
      ...comAreas(0, 0),
      'GET /segmentacoes/areas/1': () => ({ corpo: { curation_id: 1, ...total } }),
      'GET /segmentacoes/ficha/1': { corpo: { itens: [] } },
      'POST /segmentacoes-pessoais/ficha/1': () => { total.pessoal += 1; return { status: 201, corpo: nova(8) } },
      'POST /segmentacoes-pessoais/ficha/1/publicar': () => { total.ficha += 1; return { status: 201, corpo: { nome: 'Dente', publicadas: 1 } } },
      'DELETE /segmentacoes-pessoais/8': () => { total.pessoal -= 1; return { corpo: { ok: true } } },
    })
    montarTela(<>
      <div data-testid="ficha"><PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} /></div>
      <div data-testid="pessoal"><PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} pessoal podePublicar /></div>
    </>)
    return { total, s, na: (q: string) => within(screen.getByTestId(q)) }
  }

  it('telas montadas juntas: criar, apagar e publicar numa atualiza o aviso da outra', async () => {
    const { na } = duasTelas()
    const criar = () => na('pessoal').getByRole('button', { name: /^\+ Criar/ }) as HTMLButtonElement
    await waitFor(() => expect(criar().disabled).toBe(false))
    expect(na('ficha').queryByRole('note')).toBeNull()
    fireEvent.click(criar())
    expect((await na('ficha').findByRole('note')).textContent).toContain('1 estrutura na sua área pessoal')
    await act(async () => { await publicarSegmentacaoPessoal(1, 'Dente') })
    expect((await na('pessoal').findByRole('note')).textContent).toContain('1 estrutura pintada na Curadoria')
    await act(async () => { await apagarSegmentacaoPessoal(8) })
    await waitFor(() => expect(na('ficha').queryByRole('note')).toBeNull())
  })

  it('pintou em outra aba: ao voltar para esta, o total é lido de novo', async () => {
    const { total, na } = duasTelas()
    await agir(100)
    total.pessoal = 2
    fireEvent.focus(window)
    expect((await na('ficha').findByRole('note')).textContent).toContain('2 estruturas')
  })

  it('o total guardado entre cortes é só daquele exame, e some quando a pintura fecha', async () => {
    const presa = () => vi.stubGlobal('fetch', async () => new Promise(() => {}))
    const pintor = (ficha: number) => <PintorSegmentacao curationId={ficha} orthancReferenceId={55} dentesFicha={[]} />
    ligarServidor(comAreas(3, 0))
    const { rerender } = render(comIdioma(<div key="a">{pintor(1)}</div>))
    await screen.findByRole('note')
    presa() // daqui em diante o servidor nao responde
    rerender(comIdioma(<div key="b">{pintor(1)}</div>)) // outro corte: continua na tela
    expect(screen.getByRole('note')).toBeTruthy()
    rerender(comIdioma(<div key="c">{pintor(2)}</div>)) // outro exame: nao
    expect(screen.queryByRole('note')).toBeNull()
    rerender(comIdioma(<div key="d">{pintor(1)}</div>))
    expect(screen.getByRole('note')).toBeTruthy()
    rerender(comIdioma(<p>login</p>))
    await agir()
    rerender(comIdioma(<div key="e">{pintor(1)}</div>)) // fechou e reabriu: pode ser outra pessoa
    expect(screen.queryByRole('note')).toBeNull()
  })
})

// RDX-035 (R-01, 23/12/2026)
describe('tentar de novo sozinho', () => {
  const D = { usuario: 3, ficha: 1, camada: 'ficha' as const, id: 7 }
  const resposta = (mascara: string) => ({ mascara, atualizado_em: 'v2' }) as never
  beforeEach(() => { vi.useFakeTimers(); ligarServidor() })
  afterEach(() => vi.useRealTimers())
  const falha = (status?: number) => Object.assign(new Error('caiu'), { status })

  it('salvou sozinho: o alerta vermelho da falha some', async () => {
    vi.useRealTimers()
    const camada = await abrir()
    falhar = 503
    pincelada(camada, 5, 5)
    expect(await screen.findByRole('alert')).toBeTruthy()
    falhar = 0
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('salvou sozinho na Estação: a pintura nos outros planos também se atualiza', async () => {
    vi.useRealTimers()
    const estrutura = () => ({ id: 7, curation_id: 1, nome: 'Osso', dente: null, cor: '#56b4e9', largura: L, altura: A, plano: 'axial', corte: 3, mascara: noServidor.mascara, atualizado_em: `v${noServidor.versao}` })
    ligarServidor({ 'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: [estrutura()] } }), 'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {} } }, SESSAO, 'segmentacoes-pessoais')
    const direto = globalThis.fetch
    let buscas = 0
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { if (String(url).includes('estrutura-reslice')) buscas += 1; return direto(url, init) })
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} pessoal mostrarReslice corteTc={{ plano: 'axial', corte: 3 }} />)
    const camada = await pronto()
    await agir()
    falhar = 503
    pincelada(camada, 5, 5)
    await screen.findByRole('alert')
    await agir()
    const antes = buscas
    falhar = 0
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    await waitFor(() => expect(buscas).toBe(antes + 1))
  })

  it('a rede cai no meio da pintura: insiste cada vez mais devagar até salvar, e para', async () => {
    const alterar = vi.fn().mockRejectedValue(falha())
    void salvarPintura(D, 'a', { confirmada: null, versao: 'v1' }, alterar).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(4900)
    expect(alterar).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(alterar).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(9000)
    expect(alterar).toHaveBeenCalledTimes(2)
    alterar.mockImplementation(async (_id, dados) => resposta(dados.mascara))
    await vi.advanceTimersByTimeAsync(1500)
    expect(alterar).toHaveBeenCalledTimes(3)
    expect(alterar.mock.calls[2][1]).toEqual({ mascara: 'a', versao_esperada: 'v1' }) // reenvio nunca passa por cima
    expect(localStorage.length).toBe(0)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(alterar).toHaveBeenCalledTimes(3)
  })

  it('a internet volta: tenta na hora', async () => {
    const alterar = vi.fn().mockRejectedValueOnce(falha()).mockImplementation(async (_id, dados) => resposta(dados.mascara))
    void salvarPintura(D, 'a', { confirmada: null, versao: 'v1' }, alterar).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(100)
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(100)
    expect(alterar).toHaveBeenCalledTimes(2)
  })

  it('recusa do servidor não é falha da rede: não insiste sozinho', async () => {
    const alterar = vi.fn().mockRejectedValue(falha(403))
    void salvarPintura(D, 'a', { confirmada: null, versao: 'v1' }, alterar).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(alterar).toHaveBeenCalledTimes(1)
  })
})

it('desistir do que falhou, no aviso geral, tira o alerta da falha', async () => {
  ligarServidor()
  const camada = await abrir()
  falhar = 403
  pincelada(camada, 5, 5)
  await screen.findByRole('alert')
  act(() => desistirDaPintura({ usuario: 3, ficha: 1, camada: 'ficha', id: 7 }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

describe.each([['Curadoria', false, 'segmentacoes'], ['Estação', true, 'segmentacoes-pessoais']] as const)('versões anteriores: %s', (_tela, pessoal, caminho) => {
  const versao = { id: 1, salva_em: '2026-12-22T13:42:00Z', pixels: 3, mascara: `data:image/png;${[5 * L + 30, 5 * L + 31, 5 * L + 32].join('.')}` }

  it('escolher uma versão troca o desenho e salva; Ctrl+Z desfaz a troca', async () => {
    ligarServidor({ [`GET /${caminho}/7/versoes`]: { corpo: { itens: [versao] } } }, SESSAO, caminho)
    const camada = await abrir(pessoal)
    pincelada(camada, 5, 5)
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Versões anteriores' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Voltar à versão de 22\/12/ }))
    await waitFor(() => expect(pintou(31, 5)).toBe(true))
    expect(pintou(5, 5)).toBe(false)
    expect(screen.getByText('A pintura voltou à versão escolhida. Ctrl+Z desfaz.')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    expect(pintou(31, 5)).toBe(false)
  })

  it('a imagem da versão não abre: avisa e não apaga a pintura', async () => {
    ligarServidor({ [`GET /${caminho}/7/versoes`]: { corpo: { itens: [{ ...versao, mascara: 'quebrada' }] } } }, SESSAO, caminho)
    const camada = await abrir(pessoal)
    pincelada(camada, 5, 5)
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Versões anteriores' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Voltar à versão/ }))
    expect(await screen.findByText(/Não foi possível abrir esta versão/)).toBeTruthy()
    await agir()
    expect(pintou(5, 5)).toBe(true)
  })

  it('sem versão, e com falha ao buscar: diz o que houve', async () => {
    let status = 500
    ligarServidor({ [`GET /${caminho}/7/versoes`]: () => (status === 500 ? { status, corpo: {} } : { corpo: { itens: [] } }) }, SESSAO, caminho)
    await abrir(pessoal)
    fireEvent.click(screen.getByRole('button', { name: 'Versões anteriores' }))
    expect(await screen.findByText('Não foi possível carregar as versões anteriores.')).toBeTruthy()
    status = 200
    fireEvent.click(screen.getByRole('button', { name: 'Fechar versões anteriores' }))
    fireEvent.click(screen.getByRole('button', { name: 'Versões anteriores' }))
    expect(await screen.findByText(/Ainda não há versão anterior/)).toBeTruthy()
  })
})

// N2-03 (RDX-025): Regua, Angulo, +, - e Ajustar mexiam na imagem escondida da aba Formas
describe('barra de cima da Pintura', () => {
  const GEO = { cortes: 10, linhas: 100, colunas: 100, espacamento_mm: [1, 1, 1], altura_mm: 9, limites: {}, calibrado: true }
  const abrirBarra = async () => {
    ligarServidor({
      'GET /reconstrucao/55/geometria': { corpo: GEO },
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: [{ id: 7, curation_id: 1, nome: 'Osso', dente: null, cor: '#56b4e9', largura: L, altura: A, plano: 'axial', corte: 5, mascara: noServidor.mascara, atualizado_em: 'v1' }] } }),
      'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {} },
    }, SESSAO, 'segmentacoes-pessoais')
    montarTela(<MarcadorTomografia orthancReferenceId={55} curationId={1} pessoal />)
    return pronto()
  }
  const imagem = () => screen.getByRole('img', { name: 'Radiografia para pintar estruturas' }).parentElement!.style.transform
  const clicar = (nome: string) => fireEvent.click(screen.getByRole('button', { name: nome }))

  it('+, − e Ajustar mexem na imagem que está na tela, com um só indicador de zoom', async () => {
    await abrirBarra()
    expect(screen.getAllByText('100%')).toHaveLength(1)
    clicar('Aproximar')
    expect(imagem()).toMatch(/scale\(1\.25\)/)
    expect(screen.getAllByText('125%')).toHaveLength(1)
    fireEvent.wheel(document.querySelector('[data-pintura]')!, { deltaY: -100 }) // a roda e o botao contam no mesmo lugar
    expect(screen.getAllByText('150%')).toHaveLength(1)
    clicar('Afastar')
    expect(imagem()).toMatch(/scale\(1\.2\)/)
    clicar('Ajustar')
    expect(imagem()).toMatch(/scale\(1\)/)
  })

  it('Régua e Ângulo medem sobre a pintura, sem pintar; escolher um pincel volta a pintar', async () => {
    const camada = await abrirBarra()
    clicar('Régua')
    const medir = (x: number, y: number) => fireEvent.click(screen.getByTestId('camada-medida'), { clientX: x, clientY: y })
    medir(100, 100)
    medir(300, 100)
    expect(screen.getAllByText('50,0 mm').length).toBeGreaterThan(0) // metade de 100 mm
    clicar('Ângulo')
    medir(100, 100)
    medir(200, 100)
    medir(200, 50)
    expect(screen.getAllByText('90,0°').length).toBeGreaterThan(0)
    await agir()
    expect(noServidor.mascara).toBe(VAZIA)
    fireEvent.click(screen.getByRole('button', { name: /^Pincel\s*B/ })) // ja era a ferramenta de pintar
    expect(screen.queryByTestId('camada-medida')).toBeNull()
    pincelada(camada, 5, 5)
    await waitFor(() => expect(pintou(5, 5)).toBe(true))
  })

  it('medindo, o botão direito e Espaço continuam arrastando, e os atalhos continuam valendo', async () => {
    await abrirBarra()
    clicar('Aproximar')
    clicar('Régua')
    const medida = screen.getByTestId('camada-medida')
    const arrastar = (button: number, x: number) => {
      fireEvent.pointerDown(medida, { button, clientX: 100, clientY: 100, pointerId: 1 })
      fireEvent.pointerMove(medida, { clientX: 100 + x, clientY: 100, pointerId: 1 })
      fireEvent.pointerUp(medida, { button, clientX: 100 + x, clientY: 100, pointerId: 1 })
      fireEvent.click(medida, { clientX: 100 + x, clientY: 100 })
    }
    const x0 = Number(/translate\((-?[\d.]+)px/.exec(imagem())![1])
    fireEvent.pointerDown(medida, { button: 2, clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(medida, { clientX: 130, clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(medida, { button: 2, clientX: 130, clientY: 100, pointerId: 1 })
    expect(imagem()).toContain(`translate(${x0 + 30}px`)
    fireEvent.keyDown(window, { key: ' ' })
    arrastar(0, 10)
    arrastar(0, 10)
    fireEvent.keyUp(window, { key: ' ' })
    expect(imagem()).toContain(`translate(${x0 + 50}px`)
    expect(screen.queryByText(/mm$/)).toBeNull() // arrastar com Espaco nao marca ponto
    fireEvent.keyDown(window, { key: '0' })
    expect(imagem()).toMatch(/scale\(1\)/)
    fireEvent.keyDown(window, { key: 'b' })
    expect(screen.queryByTestId('camada-medida')).toBeNull()
  })

  it('Esc sai da régua sem apagar os pontos ainda não preenchidos', async () => {
    const camada = await abrirBarra()
    fireEvent.keyDown(window, { key: 'p' })
    for (const x of [5, 12]) pincelada(camada, x, 5)
    expect(screen.getByText(/^2 pontos/)).toBeTruthy()
    clicar('Régua')
    fireEvent.keyDown(window, { key: 'Backspace' })
    fireEvent.keyDown(window, { key: 'Enter' })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('camada-medida')).toBeNull()
    expect(screen.getByText(/^2 pontos/)).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' }) // sem a regua, Esc e dos pontos
    expect(screen.queryByText(/^2 pontos/)).toBeNull()
  })

  it('a dica diz o que a roda faz na Pintura', async () => {
    await abrirBarra()
    expect(screen.getByText(/A roda do mouse aproxima/)).toBeTruthy()
    expect(screen.queryByText(/Roda do mouse ou setas/)).toBeNull()
  })
})

// RDX-040: nos quadros da Estacao a estrutura nasce com o 1o traco
describe('criar já com a pintura', () => {
  const lugar = { ficha: 1, camada: 'pessoal' as const, corte: 'axial:5' }
  const nova = { id: 9, nome: 'Dente' } as never
  const falha = (status?: number) => Object.assign(new Error('falhou'), status ? { status } : {})
  const sessao = (id: number) => servidorFalso({ 'GET /auth/me': { corpo: { ...SESSAO, id } } })
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('a resposta se perdeu no caminho: acha a que já foi criada, e não cria outra', async () => {
    sessao(3)
    const criar = vi.fn().mockRejectedValue(falha())
    const fim = criarComTraco(lugar, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar: criar, procurar: async () => nova, apagar: vi.fn() })
    await vi.advanceTimersByTimeAsync(0)
    expect(criacaoFalhando(lugar)).toBe('insistindo')
    expect(criandoEstrutura(lugar)).toBe(true) // continua, mesmo que o corte seja fechado
    const saida = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(saida)
    expect(saida.defaultPrevented).toBe(true) // fechar a pagina pede confirmacao
    await vi.advanceTimersByTimeAsync(5000)
    await expect(fim).resolves.toBe(nova)
    expect(criar).toHaveBeenCalledTimes(1)
    expect(criacaoFalhando(lugar)).toBeNull()
  })

  it('sessão vencida: espera a mesma pessoa voltar; com outra pessoa, não grava', async () => {
    sessao(3)
    const criar = vi.fn().mockRejectedValueOnce(falha(401)).mockResolvedValue(nova)
    const fim = criarComTraco(lugar, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar: criar, procurar: async () => undefined, apagar: vi.fn() })
    await vi.advanceTimersByTimeAsync(5000)
    await expect(fim).resolves.toBe(nova)
    const deOutra = vi.fn().mockRejectedValue(falha(503))
    const outra = expect(criarComTraco(lugar, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar: deOutra, procurar: async () => undefined, apagar: vi.fn() })).rejects.toThrow('outra pessoa')
    await vi.advanceTimersByTimeAsync(0)
    sessao(4)
    await vi.advanceTimersByTimeAsync(5000)
    await outra
    expect(deOutra).toHaveBeenCalledTimes(1)
  })

  // RDX-097
  const recusado = () => pinturasComFalha().map((f) => f.porCriar)
  it('dois recusados: descartar o segundo enquanto o primeiro é reenviado não o cria', async () => {
    sessao(3)
    const tracar = (corte: string, criar: () => Promise<never>) =>
      criarComTraco({ ...lugar, corte }, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar, procurar: async () => undefined, apagar: vi.fn() }).catch(() => undefined)
    let chegar = (_n: never) => {}
    const primeiro = vi.fn().mockRejectedValueOnce(falha(422)).mockImplementation(() => new Promise((ok) => { chegar = ok }))
    const segundo = vi.fn().mockRejectedValueOnce(falha(422)).mockResolvedValue(nova)
    await tracar('axial:5', primeiro)
    await tracar('axial:6', segundo)
    expect(recusado()).toHaveLength(2)
    const tentando = tentarDeNovo(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(primeiro).toHaveBeenCalledTimes(2)
    desistirDaPintura(pinturasComFalha()[0])
    chegar(nova)
    await tentando
    expect(segundo).toHaveBeenCalledTimes(1)
    expect(recusado()).toEqual([])
  })

  it('dois recusados e a rede cai no primeiro: outro clique tenta o segundo, uma vez só', async () => {
    sessao(3)
    const tracar = (corte: string, criar: () => Promise<never>) =>
      criarComTraco({ ...lugar, corte }, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar, procurar: async () => undefined, apagar: vi.fn() }).catch(() => undefined)
    const primeiro = vi.fn().mockRejectedValueOnce(falha(422)).mockRejectedValueOnce(falha()).mockRejectedValueOnce(falha()).mockResolvedValue(nova)
    const segundo = vi.fn().mockRejectedValueOnce(falha(422)).mockResolvedValue(nova)
    await tracar('axial:5', primeiro)
    await tracar('axial:6', segundo)
    void tentarDeNovo(true)
    await vi.advanceTimersByTimeAsync(0)
    void tentarDeNovo(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(segundo).toHaveBeenCalledTimes(2) // a recusada e uma nova: duas novas criariam duas estruturas
    expect(recusado()).toEqual([])
  })

  it.each(['o pedido já a caminho', 'a resposta perdida antes'])('desistir com %s: a estrutura que nasceu mesmo assim é apagada', async (caso) => {
    sessao(3)
    let chegar = (_n: never) => {}
    const criar = vi.fn().mockRejectedValueOnce(falha()).mockImplementation(() => new Promise((ok) => { chegar = ok }))
    const apagar = vi.fn().mockResolvedValue(undefined)
    const perdida = caso === 'a resposta perdida antes'
    const fim = expect(criarComTraco(lugar, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar, procurar: async () => (perdida ? nova : undefined), apagar })).rejects.toThrow('desistiu')
    await vi.advanceTimersByTimeAsync(0)
    const [aviso] = pinturasComFalha()
    if (!perdida) await vi.advanceTimersByTimeAsync(5000)
    desistirDaPintura(aviso)
    chegar(nova)
    await fim
    expect(apagar.mock.calls).toEqual([[9, perdida]])
    expect(criar).toHaveBeenCalledTimes(perdida ? 1 : 2)
    expect(recusado()).toEqual([])
  })

  it('recusa do servidor não é repetida', async () => {
    const criar = vi.fn().mockRejectedValue(falha(422))
    await expect(criarComTraco(lugar, { usuario: 3, nome: 'Dente', mascara: () => VAZIA, criar: criar, procurar: async () => undefined, apagar: vi.fn() })).rejects.toThrow('falhou')
    expect(criar).toHaveBeenCalledTimes(1)
  })
})
