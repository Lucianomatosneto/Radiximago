// @vitest-environment jsdom
//
// O TRACO NAO SE PERDE AO SAIR (RDX-059, 22/12/2026). No teste pelo navegador,
// sair da pagina antes do "✓" apagou um traco de 7.726 pixels, sem aviso: o
// navegador cancela o envio quando a pagina fecha.
// Aqui, com o PintorSegmentacao de verdade: o traco fica guardado no navegador
// ate o servidor confirmar, o navegador avisa antes de fechar, e ao reabrir o
// exame o que faltou e reenviado. Imagem e canvas simulados (1 traco = pixels=N).
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PintorSegmentacao from '../../../../frontend/src/components/segmentacao/PintorSegmentacao'
import { esquecerPendentesDaMemoria } from '../../../../frontend/src/lib/pinturaPendente'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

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
  set src(v: string) { this.#src = v; setTimeout(() => this.onload?.()) }
}

const SESSAO = { id: 3, nome: 'Teste', email: 't@teste.example', perfil: 'curador', plano: 'workstation', foto_perfil_url: null }
const VAZIA = 'data:image/png;'
let noServidor: { mascara: string; versao: number }
let travar: ((r: 'chega' | 'cai') => void)[] // envios presos na rede
let lenta: boolean

function ligarServidor(extras: Record<string, Rota> = {}, sessao: object = SESSAO, caminho = 'segmentacoes') {
  const saida = () => ({ id: 7, curation_id: 1, nome: 'Osso', dente: null, cor: '#56b4e9', largura: L, altura: A, plano: null, corte: null, mascara: noServidor.mascara, atualizado_em: `v${noServidor.versao}` })
  const s = servidorFalso({
    'GET /auth/me': { corpo: sessao },
    'GET /curation/55/preview': { corpo: {} },
    [`GET /${caminho}/ficha/1`]: () => ({ corpo: { itens: [saida()] } }),
    [`PATCH /${caminho}/7`]: (p) => {
      noServidor = { mascara: (p.corpo as { mascara: string }).mascara, versao: noServidor.versao + 1 }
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
    return direto(url, init)
  })
  return s
}
async function abrir(pessoal = false) {
  montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} pessoal={pessoal} />)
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
    expect(screen.queryByText(/mudou depois/)).toBeNull()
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
