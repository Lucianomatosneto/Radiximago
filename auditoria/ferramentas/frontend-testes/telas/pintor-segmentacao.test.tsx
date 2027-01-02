// @vitest-environment jsdom
//
// COMPONENTE "Pintura de estruturas" da Curadoria (Fase 2, 13/11/2026):
// frontend/src/components/segmentacao/PintorSegmentacao.tsx - pintar dentes,
// canais, lesoes... sobre a radiografia (mascaras para IA). Confere: criar,
// listar, apagar e trocar a cor das estruturas; as ferramentas (pontos,
// pincel, pincel inteligente, varinha, laco, apagar); preencher buracos e
// suavizar; desfazer/refazer; zoom e arrastar a imagem; atalhos de teclado;
// e o que vai para o servidor em cada acao.
//
// SIMULADO (o navegador de teste nao desenha):
// - a "radiografia" tem 100 x 50 px: fundo claro (230), um "dente" escuro
//   (60) de 20 x 20 px em x 20..39, y 10..29, e em volta dele uma aureola
//   cinza (120) ate 30 x 30 px. Ela aparece num quadro de 400 x 200 px:
//   4 px na tela = 1 px da imagem;
// - o canvas guarda os pixels numa memoria simples; a mascara enviada ao
//   servidor vira "data:image/png;pixels=N" (N = pixels pintados), para o
//   teste conferir o conteudo sem um PNG de verdade;
// - os algoritmos de pintura (lib/pinturaAlgoritmos.ts) sao os REAIS.
// FICA DE FORA (Playwright/a mao): a aparencia da pintura na tela, o PNG
// real e o desempenho com radiografias grandes.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PintorSegmentacao from '../../../../frontend/src/components/segmentacao/PintorSegmentacao'
import { contar, contornoDosPontos, growCut, preencherPoligono, type SementeGrowCut } from '../../../../frontend/src/lib/pinturaAlgoritmos'
import { avisarLoteGravado, conferirExameDeNovo, esquecerPendentesDaMemoria, segurarSaida } from '../../../../frontend/src/lib/pinturaPendente'
import { useSementes3d } from '../../../../frontend/src/components/estacao/useSementes3d'
import { type DenteRapido, useComumDaPintura } from '../../../../frontend/src/lib/pinturaNoQuadro'
import type { Caixa3d, Pedido3d } from '../../../../frontend/src/lib/sementes3d'
import type { Cena, Encaixe, Plano2d } from '../../../../frontend/src/lib/estacao/cena'
import { useState } from 'react'
import AvisoPinturaPendente from '../../../../frontend/src/components/AvisoPinturaPendente'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

// a janela 3D (vtk.js/WebGL) tem teste proprio (estrutura-3d.test.tsx)
/** o que a janela 3D manda fazer com a pintura parada (RDX-364), e como terminou */
const noServidor = vi.hoisted(() => ({ tirar: vi.fn(async () => undefined), fim: vi.fn() }))
vi.mock('../../../../frontend/src/components/segmentacao/Estrutura3d', () => ({
  default: ({ nome, onFechar, mudarTinta }: { nome: string; onFechar: () => void; mudarTinta?: <T>(pedir: () => Promise<T>) => Promise<T> }) => (
    <div role="dialog" aria-label={`3D de ${nome}`}>
      <button type="button" onClick={onFechar}>fechar 3D</button>
      <button type="button" onClick={() => { mudarTinta!(noServidor.tirar).then(() => noServidor.fim('certo'), (e: Error) => noServidor.fim(e.message)) }}>tirar pelo 3D</button>
    </div>
  ),
}))

// ---------- radiografia e canvas simulados ----------
const L = 100
const A = 50
const noDente = (x: number, y: number) => x >= 20 && x < 40 && y >= 10 && y < 30
const naAureola = (x: number, y: number) => x >= 15 && x < 45 && y >= 5 && y < 35 // em volta do dente
interface Folha {
  pixels: Uint8ClampedArray
  fonte: string
}
const folhas = new WeakMap<HTMLCanvasElement, Folha>()
function folha(c: HTMLCanvasElement): Folha {
  let f = folhas.get(c)
  if (!f || f.pixels.length !== c.width * c.height * 4) {
    f = { pixels: new Uint8ClampedArray(c.width * c.height * 4), fonte: f?.fonte ?? '' }
    folhas.set(c, f)
  }
  return f
}
/** o ultimo desenho com cada endereco (pixels=N), para abri-lo de novo */
const desenhos = new Map<string, Uint8ClampedArray>()
const pintados = (c: HTMLCanvasElement) => {
  const p = folha(c).pixels
  let n = 0
  for (let i = 3; i < p.length; i += 4) if (p[i] > 0) n++
  return n
}
function contexto(this: HTMLCanvasElement) {
  const c = this
  return {
    drawImage: (img: { src: string }) => {
      folha(c).fonte = img.src
    },
    fillRect: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const d = new Uint8ClampedArray(w * h * 4)
      const fonte = folha(c).fonte
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4
          if (fonte.startsWith('blob:')) {
            const g = noDente(x, y) ? 60 : naAureola(x, y) ? 120 : 230
            d[o] = d[o + 1] = d[o + 2] = g
            d[o + 3] = 255
          } else if (fonte === 'data:mascara;bloco' && x < 10 && y < 10) {
            d[o + 3] = 255 // estrutura salva: um quadrado de 10 x 10 no canto
          } else if (desenhos.get(fonte)?.[o + 3]) d[o + 3] = 255
        }
      return { data: d, width: w, height: h }
    },
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { width: number; height: number; data: Uint8ClampedArray }, x0: number, y0: number) => {
      const f = folha(c)
      for (let y = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++) {
          const de = (y * img.width + x) * 4
          const para = ((y0 + y) * c.width + (x0 + x)) * 4
          f.pixels.set(img.data.subarray(de, de + 4), para)
        }
    },
  }
}
class ImagemFalsa extends EventTarget {
  naturalWidth = L
  naturalHeight = A
  complete = false
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  private _src = ''
  get src() {
    return this._src
  }
  set src(v: string) {
    this._src = v
    setTimeout(() => {
      this.complete = true
      if (v.includes('quebrada')) this.onerror?.()
      else { this.onload?.(); this.dispatchEvent(new Event('load')) }
    })
  }
}

// ---------- servidor ----------
const SEG = { id: 7, curation_id: 1, nome: 'Dente 36', dente: 36, cor: '#56b4e9', largura: L, altura: A, mascara: 'data:mascara;bloco', atualizado_em: null }
function servidor(itens: unknown[] = [], extras: Record<string, Rota> = {}) {
  return servidorFalso({
    'GET /auth/me': { corpo: { id: 3, nome: 'Teste', email: 't@teste.example', perfil: 'curador', foto_perfil_url: null } },
    'GET /curation/55/preview': { corpo: {} },
    'GET /segmentacoes/ficha/1': { corpo: { itens } },
    'POST /segmentacoes/ficha/1': (p) => ({ corpo: { ...SEG, id: 8, ...(p.corpo as object), mascara: 'data:vazia' } }),
    'PATCH /segmentacoes/*': { corpo: {} },
    'DELETE /segmentacoes/*': { status: 204 },
    ...extras,
  })
}
async function montar(itens: unknown[] = [SEG], extras: Record<string, Rota> = {}, dentesFicha = [36, 37]) {
  const s = servidor(itens, extras)
  const tela = montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={dentesFicha} />)
  await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
  await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
  const camada = document.querySelector('[data-pintura]') as HTMLElement
  fireEvent.pointerEnter(camada) // atalhos so valem com o mouse sobre a imagem
  return { s, tela, camada }
}
/** ponto da IMAGEM (0..100, 0..50) -> posicao na tela */
const tela = (x: number, y: number) => ({ clientX: x * 4 + 2, clientY: y * 4 + 2 })
function arrastar(camada: HTMLElement, pontos: [number, number][], botao = 0) {
  fireEvent.pointerDown(camada, { button: botao, pointerId: 1, ...tela(...pontos[0]) })
  for (const p of pontos.slice(1)) fireEvent.pointerMove(camada, { pointerId: 1, ...tela(...p) })
  fireEvent.pointerUp(camada, { pointerId: 1 })
}
const clicar = (camada: HTMLElement, x: number, y: number) => arrastar(camada, [[x, y]])
const tecla = (key: string, extra: object = {}) => fireEvent.keyDown(window, { key, ...extra })
const contagem = () => screen.getByText(/pixels pintados/).textContent
const ultimaMascara = (s: ReturnType<typeof servidor>) =>
  (s.alteracoes().filter((p) => p.metodo === 'PATCH' && (p.corpo as { mascara?: string }).mascara).at(-1)?.corpo as { mascara: string }).mascara
const ferramenta = (nome: string) => screen.getByRole('button', { name: new RegExp(`^${nome}\\s*[A-Z]$`) })
/** espera a gravacao anterior terminar (a contagem na tela so se atualiza quando o estado muda) */
const gravou = () =>
  waitFor(() => {
    expect(screen.queryByText('…')).toBeNull()
    expect(screen.getByText('✓')).toBeTruthy()
  })

beforeEach(() => {
  // cada teste e uma pagina nova: sem pintura pendente do anterior
  esquecerPendentesDaMemoria()
  localStorage.clear()
  vi.stubGlobal('Image', ImagemFalsa)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(contexto as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
    const endereco = `data:image/png;pixels=${pintados(this)}`
    desenhos.set(endereco, new Uint8ClampedArray(folha(this).pixels))
    return endereco
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
  HTMLElement.prototype.setPointerCapture = vi.fn()
  URL.createObjectURL = vi.fn(() => 'blob:radiografia')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('carregar a imagem e as estruturas', () => {
  it('radiografia nao encontrada: avisa', async () => {
    servidorFalso({ 'GET /curation/55/preview': { status: 404 }, 'GET /segmentacoes/ficha/1': { corpo: { itens: [] } } })
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} />)
    expect(await screen.findByText('Não foi possível carregar a imagem.')).toBeTruthy()
  })

  it('arquivo da radiografia corrompido: avisa', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:quebrada')
    servidor()
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} />)
    expect(await screen.findByText('Não foi possível carregar a imagem.')).toBeTruthy()
  })

  it('sem estruturas: convida a criar; a lista diz "Nenhuma"', async () => {
    await montar([])
    expect(screen.getByText('Crie uma estrutura ao lado para começar a pintar.')).toBeTruthy()
    expect(screen.getByText('Nenhuma estrutura ainda.')).toBeTruthy()
    expect(screen.getByText('Estruturas pintadas (0)')).toBeTruthy()
  })

  it('estrutura salva: aparece na lista, ja selecionada, com os pixels da mascara; mascara ilegivel vira vazia', async () => {
    await montar([SEG, { ...SEG, id: 9, nome: 'Canal radicular', mascara: 'data:quebrada' }])
    expect(screen.getByText('Estruturas pintadas (2)')).toBeTruthy()
    expect(contagem()).toBe('Canal radicular: 0 pixels pintados') // a ultima fica ativa
    tecla('1') // tecla 1 escolhe a primeira
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
  })

  it('erro ao listar: mostra o motivo do servidor', async () => {
    servidor([], { 'GET /segmentacoes/ficha/1': { status: 500, corpo: { detail: 'Banco indisponível.' } } })
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} />)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Banco indisponível.')
  })

  // RDX-067: ficava parada ate trocar de corte ou reabrir, sem dizer isso
  it('lista recusada (429) ao recarregar: explica, segura a pintura e "Tentar de novo" libera', async () => {
    let recusar = false
    const { s, camada } = await montar([SEG], {
      'GET /segmentacoes/ficha/1': () => (recusar ? { status: 429, corpo: { detail: 'Muitos pedidos. Aguarde.' } } : { corpo: { itens: [SEG] } }),
    })
    recusar = true
    await act(async () => { conferirExameDeNovo() })
    const caixa = await screen.findByRole('alert')
    expect(caixa.textContent).toContain('Muitos pedidos. Aguarde.')
    const PARADA = 'A lista de estruturas não chegou, e por isso a pintura está parada. Use “Tentar de novo”.'
    expect(within(caixa).getByText(PARADA)).toBeTruthy()
    // tentar pintar diz por que nao pinta
    tecla('w')
    clicar(camada, 25, 15)
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
    expect(screen.getByRole('status').textContent).toBe(PARADA)
    expect((screen.getByRole('button', { name: /^\+ Criar/ }) as HTMLButtonElement).disabled).toBe(true)
    // continua recusando: o botao continua la
    const pedidas = () => s.pedidos.filter((p) => p.caminho === '/segmentacoes/ficha/1').length
    const antes = pedidas()
    const tentar = () => fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    tentar()
    await waitFor(() => expect(pedidas()).toBe(antes + 1))
    await waitFor(() => expect((screen.getByRole('button', { name: 'Tentar de novo' }) as HTMLButtonElement).disabled).toBe(false))
    recusar = false
    tentar()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.queryByText(PARADA)).toBeNull()
    clicar(camada, 25, 15)
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
  })

  it('recusada e, na nova tentativa, fora do ar: o aviso não manda usar um botão que já saiu', async () => {
    let status = 200
    const { camada } = await montar([SEG], {
      'GET /segmentacoes/ficha/1': () => (status === 200 ? { corpo: { itens: [SEG] } } : { status, corpo: { detail: `Falha ${status}.` } }),
    })
    status = 429
    await act(async () => { conferirExameDeNovo() })
    await screen.findByText('Falha 429.')
    tecla('w')
    clicar(camada, 25, 15)
    expect(screen.getByRole('status').textContent).toContain('Tentar de novo')
    status = 503
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Falha 503.')).toBeTruthy()
    expect(screen.queryByText(/Use “Tentar de novo”/)).toBeNull()
  })

  it('lista recusada (403) já ao abrir: não diz "Nenhuma", nem deixa criar, até carregar', async () => {
    let recusar = true
    servidor([], { 'GET /segmentacoes/ficha/1': () => (recusar ? { status: 403, corpo: { detail: 'Sem permissão.' } } : { corpo: { itens: [SEG] } }) })
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Sem permissão.')
    expect((screen.getByRole('button', { name: /^\+ Criar/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText('Nenhuma estrutura ainda.')).toBeNull()
    expect(screen.getAllByText('As estruturas deste exame não carregaram. Use “Tentar de novo” antes de criar.').length).toBeGreaterThan(0)
    recusar = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Estruturas pintadas (1)')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('brilho/contraste do fundo (21/12): sliders chamam aoMudarFundo; "Restaurar" desabilitado no normal', async () => {
    // só aparecem quando o pai passa aoMudarFundo (modo Pintura da Estação)
    const aoMudar = vi.fn()
    servidor([SEG])
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]} fundoBrilho={1} fundoContraste={1} aoMudarFundo={aoMudar} />)
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    fireEvent.change(screen.getByRole('slider', { name: /Brilho da imagem/ }), { target: { value: '150' } })
    expect(aoMudar).toHaveBeenCalledWith('brilho', 1.5)
    fireEvent.change(screen.getByRole('slider', { name: /Contraste da imagem/ }), { target: { value: '80' } })
    expect(aoMudar).toHaveBeenCalledWith('contraste', 0.8)
    // com brilho e contraste em 1 (normal), "Restaurar imagem" fica desabilitado
    expect((screen.getByRole('button', { name: 'Restaurar imagem' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('sem aoMudarFundo: não mostra os controles de brilho/contraste do fundo', async () => {
    servidor([SEG])
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]} />)
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    expect(screen.queryByRole('slider', { name: /Brilho da imagem/ })).toBeNull()
  })
})

describe('criar, trocar a cor e apagar estruturas', () => {
  it('dentes da ficha vem primeiro; criar manda nome, dente, proxima cor livre e mascara vazia', async () => {
    const usuario = userEvent.setup()
    const { s } = await montar()
    const dente = screen.getByRole('combobox', { name: 'Dente (FDI)' }) as HTMLSelectElement
    expect([...dente.options].slice(0, 3).map((o) => o.textContent)).toEqual(['—', '36', '37'])
    await usuario.click(screen.getByRole('button', { name: '+ Criar "Dente 36"' }))
    await waitFor(() => expect(contagem()).toBe('Dente 36: 0 pixels pintados'))
    expect(s.alteracoes()[0]).toEqual({
      metodo: 'POST',
      caminho: '/segmentacoes/ficha/1',
      corpo: { nome: 'Dente 36', dente: 36, cor: '#e69f00', mascara: 'data:image/png;pixels=0' },
    })
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), 'lesao')
    await usuario.selectOptions(dente, '')
    await usuario.click(screen.getByRole('button', { name: '+ Criar "Lesão"' }))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
    expect(s.alteracoes()[1].corpo).toMatchObject({ nome: 'Lesão', dente: null })
  })

  // RDX-086: so havia tipos prontos e o numero do dente
  it('nome livre: cria com o que a pessoa escreveu, avisa sobre dado de paciente e esvazia o campo', async () => {
    const usuario = userEvent.setup()
    const { s } = await montar([])
    const campo = screen.getByRole('textbox', { name: 'Nome (opcional)' })
    await usuario.type(campo, '  Teste 194 ')
    expect(screen.getByText('Não escreva nome nem outro dado de paciente.')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: '+ Criar "Teste 194"' }))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    expect(s.alteracoes()[0].corpo).toMatchObject({ nome: 'Teste 194' })
    await waitFor(() => expect((campo as HTMLInputElement).value).toBe(''))
    expect((campo as HTMLInputElement).maxLength).toBe(60)
  })

  it('trocar o nome na radiografia: grava, mostra o novo; Esc desiste; a recusa aparece e o campo continua', async () => {
    const usuario = userEvent.setup()
    let recusar = true
    const { s } = await montar([SEG], { 'PATCH /segmentacoes/*': () => (recusar ? { status: 403, corpo: { detail: 'Sem permissão.' } } : { corpo: {} }) })
    const abrir = () => usuario.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    await abrir()
    await usuario.type(screen.getByRole('textbox', { name: 'Novo nome de Dente 36' }), ' x{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Novo nome de Dente 36' })).toBeNull()
    expect(s.alteracoes()).toHaveLength(0)
    await abrir()
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    await usuario.clear(campo)
    await usuario.type(campo, 'Raiz mesial{Enter}')
    expect(await screen.findByText('Sem permissão.')).toBeTruthy()
    expect((campo as HTMLInputElement).value).toBe('Raiz mesial')
    recusar = false
    await usuario.click(screen.getByRole('button', { name: 'Salvar nome' }))
    expect(await screen.findByRole('button', { name: 'Trocar o nome de Raiz mesial' })).toBeTruthy()
    expect(s.alteracoes().at(-1)).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes/7', corpo: { nome: 'Raiz mesial' } })
  })

  it('criar falha: explica; servidor fora do ar: "Sem conexão"', async () => {
    const usuario = userEvent.setup()
    await montar([], { 'POST /segmentacoes/ficha/1': { status: 403, corpo: { detail: 'Só o curador pinta.' } } }, [])
    await usuario.click(screen.getByRole('button', { name: '+ Criar "Dente"' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Só o curador pinta.')
    servidorFalso({ 'POST /segmentacoes/ficha/1': 'SEM_CONEXAO' })
    await usuario.click(screen.getByRole('button', { name: '+ Criar "Dente"' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Sem conexão com o servidor. Tente de novo.'))
  })

  it('cor: muda na hora e grava ao sair do campo; erro ao gravar aparece', async () => {
    const { s } = await montar([SEG], { 'PATCH /segmentacoes/7': { status: 500 } })
    const cor = screen.getByLabelText('Cor da estrutura') as HTMLInputElement
    fireEvent.change(cor, { target: { value: '#ff0000' } })
    expect(cor.value).toBe('#ff0000')
    fireEvent.blur(cor)
    await waitFor(() => expect(s.alteracoes()).toEqual([{ metodo: 'PATCH', caminho: '/segmentacoes/7', corpo: { cor: '#ff0000' } }]))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Não foi possível salvar a pintura.')
  })

  it('apagar pede confirmacao ("Apagar?"); erro mantem a estrutura', async () => {
    const usuario = userEvent.setup()
    let resposta: Rota = { status: 500, corpo: { detail: 'Não deu.' } }
    const { s } = await montar([SEG], { 'DELETE /segmentacoes/7': () => resposta as never })
    await usuario.click(screen.getByRole('button', { name: 'Apagar estrutura' }))
    await usuario.click(screen.getByRole('button', { name: 'Apagar?' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Não deu.')
    expect(screen.getByText('Estruturas pintadas (1)')).toBeTruthy()
    resposta = { status: 204 }
    await usuario.click(screen.getByRole('button', { name: 'Apagar estrutura' }))
    await usuario.click(screen.getByRole('button', { name: 'Apagar?' }))
    await waitFor(() => expect(screen.getByText('Estruturas pintadas (0)')).toBeTruthy())
    expect(s.alteracoes().filter((p) => p.metodo === 'DELETE')).toHaveLength(2)
    expect(screen.queryByText(/pixels pintados/)).toBeNull()
  })

  it('esconder e mostrar a pintura; opacidade e contorno mudam o desenho', async () => {
    const usuario = userEvent.setup()
    await montar()
    const folhaCor = document.querySelector('canvas') as HTMLCanvasElement
    const tinta = document.querySelector('[data-tinta-de]') as HTMLElement // a transparencia e do conjunto (RDX-174)
    expect(tinta.style.opacity).toBe('0.45')
    expect(pintados(folhaCor)).toBe(100) // quadrado 10 x 10 cheio
    fireEvent.change(screen.getByRole('slider'), { target: { value: '70' } })
    expect(tinta.style.opacity).toBe('0.7')
    expect(screen.getByText('Opacidade da pintura: 70%')).toBeTruthy()
    tecla('c') // contorno: so a borda do quadrado
    await waitFor(() => expect(tinta.style.opacity).toBe('1'))
    expect(pintados(folhaCor)).toBe(36)
    expect(screen.getByRole('button', { name: /Contorno/ }).className).toContain('border-brand')
    await usuario.click(screen.getByRole('button', { name: 'Preenchido' }))
    await usuario.click(screen.getByRole('button', { name: /^Contorno/ }))
    await usuario.click(screen.getByRole('button', { name: 'Esconder' }))
    expect(folhaCor.style.opacity).toBe('0')
    await usuario.click(screen.getByRole('button', { name: 'Mostrar' }))
    expect(folhaCor.style.opacity).toBe('1')
  })

  it('RDX-174: a opacidade vai de 0 a 100; com 0% fica só a borda; o último valor é lembrado', async () => {
    await montar()
    const controle = () => screen.getByRole('slider') as HTMLInputElement
    const [folhaCor, tinta] = [document.querySelector('canvas') as HTMLCanvasElement, document.querySelector('[data-tinta-de]') as HTMLElement]
    expect([controle().min, controle().max]).toEqual(['0', '100'])
    fireEvent.change(controle(), { target: { value: '100' } })
    expect([tinta.style.opacity, pintados(folhaCor)]).toEqual(['1', 100])
    fireEvent.change(controle(), { target: { value: '0' } })
    await waitFor(() => expect(pintados(folhaCor)).toBe(36)) // a borda do quadrado, inteira
    expect(tinta.style.opacity).toBe('1')
    fireEvent.change(controle(), { target: { value: '10' } })
    await waitFor(() => expect(pintados(folhaCor)).toBe(100))
    expect(tinta.style.opacity).toBe('0.1')
    cleanup()
    await montar()
    expect(controle().value).toBe('10')
    expect((document.querySelector('[data-tinta-de]') as HTMLElement).style.opacity).toBe('0.1')
    cleanup()
    for (const estragado of ['xis', '', '900']) {
      localStorage.setItem('radix-pintura-opacidade', estragado)
      await montar()
      expect(controle().value).toBe('45')
      cleanup()
    }
  })

  it('RDX-174: a pintura some enquanto H está apertado, e volta ao soltar ou ao sair da janela', async () => {
    await montar()
    const tinta = document.querySelector('[data-tinta]') as HTMLElement
    tecla('h')
    expect(tinta.style.visibility).toBe('hidden')
    fireEvent.keyUp(window, { key: 'h' })
    expect(tinta.style.visibility).toBe('')
    tecla('H')
    expect(tinta.style.visibility).toBe('hidden')
    fireEvent.blur(window)
    expect(tinta.style.visibility).toBe('')
  })
})

it('RDX-183: H no meio de um traço não esconde o que está sendo pintado; depois de soltar, esconde', async () => {
  const { camada } = await montar([SEG])
  const tinta = document.querySelector('[data-tinta]') as HTMLElement
  fireEvent.click(ferramenta('Pincel'))
  fireEvent.pointerDown(camada, { button: 0, pointerId: 1, clientX: 50, clientY: 20 })
  tecla('h')
  expect(tinta.style.visibility).toBe('')
  fireEvent.keyUp(window, { key: 'h' })
  fireEvent.pointerUp(camada, { button: 0, pointerId: 1, clientX: 50, clientY: 20 })
  tecla('h')
  expect(tinta.style.visibility).toBe('hidden')
  fireEvent.keyUp(window, { key: 'h' })
})

// revisao do PR 779: com H, soltar o ponto nao refazia a area, e a tela nao dizia
it('RDX-183: H ao arrastar um ponto já preenchido não esconde, e a área é refeita', async () => {
  const { camada } = await montar([SEG])
  fireEvent.click(ferramenta('Pontos'))
  for (const [x, y] of [[30, 10], [50, 10], [50, 30], [30, 30]]) clicar(camada, x, y)
  fireEvent.click(screen.getByRole('button', { name: /^Preencher Enter/ }))
  const total = () => Number(/([\d.]+) pixels/.exec(document.body.textContent!)![1].replace('.', ''))
  await waitFor(() => expect(total()).toBeGreaterThan(100))
  const antes = total()
  fireEvent.pointerDown(camada, { button: 0, pointerId: 1, clientX: 50, clientY: 10 })
  tecla('h')
  expect((document.querySelector('[data-tinta]') as HTMLElement).style.visibility).toBe('')
  fireEvent.pointerMove(camada, { pointerId: 1, clientX: 75, clientY: 10 })
  fireEvent.pointerUp(camada, { button: 0, pointerId: 1, clientX: 75, clientY: 10 })
  await waitFor(() => expect(total()).toBeGreaterThan(antes + 50))
  fireEvent.keyUp(window, { key: 'h' })
})

describe('ferramentas de pintura', () => {
  it('sementes (G): marca ponto dentro, cresce a estrutura e grava; "Limpar" tira as sementes', async () => {
    const usuario = userEvent.setup()
    const { s, camada } = await montar([SEG])
    tecla('g')
    expect(ferramenta('Sementes').getAttribute('aria-pressed')).toBe('true')
    clicar(camada, 30, 20) // semente DENTRO (verde, padrão)
    expect(screen.getByText('1 semente(s)')).toBeTruthy()
    expect(document.querySelector('circle[fill="#22c55e"]')).toBeTruthy() // ponto verde
    // P2-05 (22/12/2026): crescer exige ao menos uma semente FORA (barreira)
    await usuario.click(screen.getByRole('button', { name: /Fora/ }))
    clicar(camada, 5, 5) // semente FORA (vermelha)
    expect(screen.getByText('2 semente(s)')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: /Crescer/ }))
    // cresceu e gravou (PATCH com máscara); as sementes somem
    await waitFor(() => expect(ultimaMascara(s)).toMatch(/^data:image\/png;pixels=/))
    expect(screen.getByText('0 semente(s)')).toBeTruthy()
    // "Limpar" zera depois de marcar de novo
    clicar(camada, 40, 25)
    expect(screen.getByText('1 semente(s)')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(screen.getByText('0 semente(s)')).toBeTruthy()
  })

  // RDX-029 (23/12/2026): a conta das sementes sai da tela (Web Worker). Aqui o
  // ajudante e falso e so responde quando o teste manda.
  describe('sementes em segundo plano', () => {
    interface Pedido { cinza: Uint8Array; w: number; h: number; sementes: SementeGrowCut[] }
    const ajudantes: AjudanteFalso[] = []
    class AjudanteFalso {
      onmessage: ((ev: { data: Uint8Array }) => void) | null = null
      onerror: ((ev: { preventDefault: () => void }) => void) | null = null
      pedido!: Pedido
      parado = false
      constructor() { ajudantes.push(this) }
      postMessage(p: Pedido) { this.pedido = p }
      terminate() { this.parado = true }
      responder() { this.onmessage?.({ data: growCut(this.pedido.cinza, this.pedido.w, this.pedido.h, this.pedido.sementes) }) }
    }
    const AVISO = 'Processando… A pintura espera terminar.'
    const gravadas = (s: ReturnType<typeof servidor>) => s.alteracoes().filter((p) => p.metodo === 'PATCH').length
    async function mandarCrescer() {
      ajudantes.length = 0
      const usuario = userEvent.setup()
      const m = await montar([SEG])
      tecla('g')
      clicar(m.camada, 30, 20)
      await usuario.click(screen.getByRole('button', { name: /Fora/ }))
      clicar(m.camada, 5, 5)
      await usuario.click(screen.getByRole('button', { name: /Crescer/ }))
      return { ...m, usuario }
    }
    beforeEach(() => vi.stubGlobal('Worker', AjudanteFalso))

    it('avisa enquanto processa, nao pinta no meio, e grava o mesmo resultado da conta na tela', async () => {
      const { s, camada } = await mandarCrescer()
      expect(screen.getByText(AVISO)).toBeTruthy()
      clicar(camada, 50, 40) // marcar outra semente no meio da conta nao vale
      expect(screen.getByText('2 semente(s)')).toBeTruthy()
      expect(gravadas(s)).toBe(0)
      await act(async () => ajudantes[0].responder())
      await waitFor(() => expect(gravadas(s)).toBe(1))
      const comAjudante = ultimaMascara(s)
      expect(screen.queryByText(AVISO)).toBeNull()
      expect(ajudantes[0].parado).toBe(true)
      cleanup()
      vi.stubGlobal('Worker', undefined) // navegador sem o recurso: faz a conta na tela
      const outra = await mandarCrescer()
      await waitFor(() => expect(gravadas(outra.s)).toBe(1))
      expect(ultimaMascara(outra.s)).toBe(comAjudante)
    })

    it('durante a conta, na tomografia, "Propagar" fica desligado (usaria a pintura de antes)', async () => {
      ajudantes.length = 0
      const usuario = userEvent.setup()
      servidor([{ ...SEG, plano: 'axial', corte: 10 }])
      montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]} corteTc={{ plano: 'axial', corte: 10 }} podeVolumetria />)
      await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
      await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
      const camada = document.querySelector('[data-pintura]') as HTMLElement
      fireEvent.pointerEnter(camada)
      tecla('g')
      const propagar = () => (screen.getByRole('button', { name: /Propagar/ }) as HTMLButtonElement).disabled
      clicar(camada, 30, 20)
      await usuario.click(screen.getByRole('button', { name: /Fora/ }))
      clicar(camada, 5, 5)
      expect(propagar()).toBe(false)
      await usuario.click(screen.getByRole('button', { name: /Crescer/ }))
      expect(propagar()).toBe(true)
      await act(async () => ajudantes[0].responder())
      await waitFor(() => expect(propagar()).toBe(false))
    })

    it('desfazer espera a conta: nao tira o ponto da ferramenta Pontos no meio', async () => {
      ajudantes.length = 0
      const usuario = userEvent.setup()
      const { camada } = await montar([SEG])
      tecla('p')
      clicar(camada, 25, 15)
      tecla('g')
      clicar(camada, 30, 20)
      await usuario.click(screen.getByRole('button', { name: /Fora/ }))
      clicar(camada, 5, 5)
      await usuario.click(screen.getByRole('button', { name: /Crescer/ }))
      fireEvent.pointerEnter(camada)
      tecla('p')
      expect(screen.getByText(AVISO)).toBeTruthy()
      const marcados = () => document.querySelectorAll('circle').length
      const durante = marcados()
      tecla('z', { ctrlKey: true })
      expect(marcados()).toBe(durante)
      await act(async () => ajudantes[0].responder())
      await waitFor(() => expect(screen.queryByText(AVISO)).toBeNull())
      const depois = marcados()
      tecla('z', { ctrlKey: true }) // terminada a conta, volta a desfazer
      expect(marcados()).toBe(depois - 1)
    })

    it('Cancelar para a conta, nao grava e mantem as sementes; da para crescer de novo', async () => {
      const { s, usuario } = await mandarCrescer()
      await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(screen.queryByText(AVISO)).toBeNull())
      expect(ajudantes[0].parado).toBe(true)
      expect(gravadas(s)).toBe(0)
      expect(screen.getByText('2 semente(s)')).toBeTruthy()
      await usuario.click(screen.getByRole('button', { name: /Crescer/ }))
      await act(async () => ajudantes[1].responder())
      await waitFor(() => expect(gravadas(s)).toBe(1))
    })

    it('o ajudante nao carregou: a conta e feita na tela e grava', async () => {
      const { s } = await mandarCrescer()
      await act(async () => ajudantes[0].onerror?.({ preventDefault: () => undefined }))
      await waitFor(() => expect(gravadas(s)).toBe(1))
      expect(screen.queryByText(AVISO)).toBeNull()
    })

    it('fechar a pintura no meio: para o ajudante e nao grava', async () => {
      const { s } = await mandarCrescer()
      cleanup()
      await waitFor(() => expect(ajudantes[0].parado).toBe(true))
      expect(gravadas(s)).toBe(0)
    })
  })

  // P2-05 (22/12/2026): só com sementes DENTRO (sem FORA) o GrowCut não tem
  // barreira e vira um quadrado. Agora "Crescer" avisa e não cresce.
  it('sementes: só "Dentro" (sem "Fora") avisa e não cresce', async () => {
    const usuario = userEvent.setup()
    const { s, camada } = await montar([SEG])
    tecla('g')
    clicar(camada, 30, 20) // só DENTRO
    const antes = s.alteracoes().length
    await usuario.click(screen.getByRole('button', { name: /Crescer/ }))
    // avisa sobre a semente FORA e NÃO grava nada
    expect(screen.getByText(/ponto FORA \(vermelho\)/)).toBeTruthy()
    expect(s.alteracoes().length).toBe(antes)
    expect(screen.getByText('1 semente(s)')).toBeTruthy() // as sementes continuam lá
  })

  // N2-05 (22/12/2026): em TC, clicar em "Propagar" sem nenhuma estrutura
  // ativa antes não dava retorno nenhum (saída silenciosa + botão apagado).
  // Agora o botão é clicável e o clique explica o que falta.
  it('propagar sem estrutura ativa avisa para selecionar uma (N2-05)', async () => {
    const usuario = userEvent.setup()
    servidor([]) // nenhuma estrutura neste corte de TC
    montarTela(
      <PintorSegmentacao
        curationId={1}
        orthancReferenceId={55}
        dentesFicha={[36]}
        corteTc={{ plano: 'axial', corte: 10 }}
        podeVolumetria
      />,
    )
    await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    const camada = document.querySelector('[data-pintura]') as HTMLElement
    fireEvent.pointerEnter(camada)
    // RDX-087: o botao aparecia so com a ferramenta Sementes
    for (const f of ['Pontos', 'Inteligente', 'Pincel', 'Varinha', 'Laço', 'Sementes']) {
      await usuario.click(ferramenta(f))
      expect(screen.getAllByRole('button', { name: /Propagar/ }), f).toHaveLength(1)
    }
    await usuario.click(screen.getByRole('button', { name: /Propagar/ }))
    // na tela separada o aviso fica no alto; nos quadros, embaixo, por causa das letras (RDX-138)
    expect(screen.getByText(/Selecione a estrutura que você quer propagar/).className).toMatch(/\btop-3\b/)
  })

  it('sementes: ponto "Fora" fica vermelho; sem plano Workstation a ferramenta não aparece', async () => {
    const usuario = userEvent.setup()
    const { camada } = await montar([SEG])
    tecla('g')
    await usuario.click(screen.getByRole('button', { name: /Fora/ }))
    clicar(camada, 30, 20)
    expect(document.querySelector('circle[fill="#ef4444"]')).toBeTruthy() // ponto vermelho
    cleanup()
    // sem Workstation (podeVolumetria=false): a ferramenta Sementes não existe
    servidor([SEG])
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]} podeVolumetria={false} />)
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    expect(screen.queryByRole('button', { name: /^Sementes\s*G$/ })).toBeNull()
  })

  it('varinha (W): um clique pinta o dente inteiro (400 px) e grava; no fundo, avisa que ficou grande demais', async () => {
    const { s, camada } = await montar([SEG])
    tecla('w')
    expect(ferramenta('Varinha').getAttribute('aria-pressed')).toBe('true')
    clicar(camada, 30, 20)
    expect(contagem()).toBe('Dente 36: 500 pixels pintados') // 100 que ja tinha + 400 do dente
    await waitFor(() => expect(ultimaMascara(s)).toBe('data:image/png;pixels=500'))
    await waitFor(() => expect(screen.getByText('✓')).toBeTruthy())
    clicar(camada, 80, 40)
    expect(screen.getByRole('status').textContent).toMatch(/A região ficou grande demais/)
    expect(contagem()).toBe('Dente 36: 500 pixels pintados')
  })

  it('varinha: mexer na tolerancia depois do clique refaz a regiao (pega a aureola) e grava de novo', async () => {
    const { s, camada } = await montar([SEG])
    tecla('w')
    clicar(camada, 30, 20)
    await gravou()
    const tolerancia = () => screen.getByText(/Tolerância de densidade/).querySelector('input') as HTMLInputElement
    fireEvent.change(tolerancia(), { target: { value: '70' } }) // 60 -> 120 cabe: entra a aureola
    expect(screen.getByText('Tolerância de densidade: 70')).toBeTruthy()
    // guardado na hora, sem espera em que sair perderia a mudanca (RDX-059)
    expect(screen.getByText('…')).toBeTruthy()
    await waitFor(() => expect(ultimaMascara(s)).toBe('data:image/png;pixels=1000'), { timeout: 2000 }) // 100 + 30 x 30
    expect(contagem()).toBe('Dente 36: 1.000 pixels pintados') // numero no formato brasileiro
    fireEvent.change(tolerancia(), { target: { value: '20' } }) // volta a so o dente
    await waitFor(() => expect(ultimaMascara(s)).toBe('data:image/png;pixels=500'), { timeout: 2000 })
  })

  it('apagar (E) com a varinha tira o que estava pintado; Ctrl+Z desfaz e Ctrl+Shift+Z refaz', async () => {
    const { s, camada } = await montar([SEG])
    tecla('w')
    clicar(camada, 30, 20)
    await gravou()
    tecla('e')
    expect(screen.getByRole('button', { name: /Apagando/ }).getAttribute('aria-pressed')).toBe('true')
    clicar(camada, 30, 20)
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
    await gravou()
    tecla('z', { ctrlKey: true })
    expect(contagem()).toBe('Dente 36: 500 pixels pintados')
    await gravou()
    tecla('Z', { ctrlKey: true, shiftKey: true })
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
    await gravou()
    tecla('z', { metaKey: true }) // Cmd+Z no Mac
    await gravou()
    tecla('y', { ctrlKey: true })
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
    await gravou()
    // desfazer e depois pintar outra coisa: o "refazer" antigo se perde
    tecla('z', { ctrlKey: true })
    await gravou()
    tecla('e')
    tecla('b')
    arrastar(camada, [[80, 40], [85, 40]])
    await gravou()
    const aposNovaPincelada = contagem()
    tecla('y', { ctrlKey: true })
    expect(contagem()).toBe(aposNovaPincelada)
    expect(ultimaMascara(s)).toBe(`data:image/png;pixels=${aposNovaPincelada?.match(/: (\d+)/)?.[1]}`)
  })

  it('pincel (B): pinta por onde passa e mostra o contorno do pincel; botoes ↶ ↷', async () => {
    const usuario = userEvent.setup()
    const { s, camada } = await montar([SEG])
    tecla('b')
    expect(screen.getByText(/Tamanho do pincel: 22 px/)).toBeTruthy()
    tecla(']')
    tecla('[')
    tecla('[')
    expect(screen.getByText(/Tamanho do pincel: 18 px/)).toBeTruthy()
    fireEvent.pointerMove(camada, tela(60, 40))
    expect(document.querySelector('.rounded-full.pointer-events-none[style*="18px"]')).not.toBeNull() // contorno do pincel
    arrastar(camada, [[60, 40], [70, 40], [80, 40]])
    const depois = Number(contagem()?.match(/: (\d+)/)?.[1])
    expect(depois).toBeGreaterThan(100)
    await waitFor(() => expect(ultimaMascara(s)).toBe(`data:image/png;pixels=${depois}`))
    await usuario.click(screen.getByRole('button', { name: 'Desfazer a última pincelada (Ctrl+Z)' }))
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
    await usuario.click(screen.getByRole('button', { name: 'Refazer (Ctrl+Shift+Z)' }))
    expect(contagem()).toBe(`Dente 36: ${depois} pixels pintados`)
    fireEvent.pointerLeave(camada)
    expect(document.querySelector('.rounded-full.pointer-events-none[style*="18px"]')).toBeNull()
  })

  it('pincel inteligente (S): mesmo passando pelo fundo, so pinta o que e parecido com o dente', async () => {
    const { camada } = await montar([{ ...SEG, mascara: 'data:vazia' }])
    tecla('s')
    expect(document.querySelector('.rounded-full .bg-white')).toBeNull() // ainda sem cursor
    for (let i = 0; i < 8; i++) tecla(']') // pincel bem grande: 54 px na tela
    arrastar(camada, [[30, 20], [45, 20], [60, 20], [90, 20]])
    const n = Number(contagem()?.match(/: (\d+)/)?.[1])
    expect(n).toBeGreaterThan(50)
    expect(n).toBeLessThanOrEqual(400) // nao passou do dente
    // o mesmo traco com o pincel comum invade o fundo
    tecla('z', { ctrlKey: true })
    tecla('b')
    arrastar(camada, [[30, 20], [45, 20], [60, 20], [90, 20]])
    expect(Number(contagem()?.match(/: (\d+)/)?.[1])).toBeGreaterThan(n)
  })

  it('laco (L): contorna e preenche o interior; com 2 pontos so nao pinta', async () => {
    const { s, camada } = await montar([{ ...SEG, mascara: 'data:vazia' }])
    tecla('l')
    arrastar(camada, [[50, 5], [60, 5]])
    expect(contagem()).toBe('Dente 36: 0 pixels pintados')
    arrastar(camada, [[50, 5], [50.1, 5], [70, 5], [70, 25], [50, 25]])
    const n = Number(contagem()?.match(/: (\d+)/)?.[1])
    expect(n).toBeGreaterThan(300) // ~20 x 20
    expect(n).toBeLessThan(500)
    await waitFor(() => expect(ultimaMascara(s)).toBe(`data:image/png;pixels=${n}`))
  })

  it('pontos (P): marca, avisa com menos de 3, preenche, arrasta um ponto e refaz, Backspace e Esc', async () => {
    const usuario = userEvent.setup()
    const { s, camada } = await montar([{ ...SEG, mascara: 'data:vazia' }])
    tecla('p')
    expect(screen.getByText('Clique na borda da estrutura para marcar os pontos')).toBeTruthy()
    clicar(camada, 20, 10)
    clicar(camada, 39, 10)
    expect(screen.getByText('2 pontos')).toBeTruthy()
    tecla('Enter')
    expect(screen.getByRole('status').textContent).toBe('Marque pelo menos 3 pontos na borda da estrutura.')
    clicar(camada, 39, 29)
    clicar(camada, 20, 29)
    expect(screen.getByText('4 pontos')).toBeTruthy()
    expect(document.querySelectorAll('svg circle')).toHaveLength(4)
    expect(document.querySelector('svg polygon')).not.toBeNull()
    await usuario.click(screen.getByRole('button', { name: /^Preencher Enter/ }))
    const n = Number(contagem()?.match(/: (\d+)/)?.[1])
    expect(n).toBeGreaterThan(200)
    expect(screen.getByRole('button', { name: /Preencher de novo/ })).toBeTruthy()
    // arrastar o ultimo ponto para fora (perto de um ponto existente: pega ele)
    arrastar(camada, [[20, 29], [10, 45]])
    const m = Number(contagem()?.match(/: (\d+)/)?.[1])
    expect(m).not.toBe(n)
    // sem "ajustar a densidade", a pintura segue so a curva dos pontos
    await usuario.click(screen.getByRole('checkbox', { name: /Ajustar à densidade/ }))
    await waitFor(() => expect(ultimaMascara(s)).toBe(`data:image/png;pixels=${Number(contagem()?.match(/: (\d+)/)?.[1])}`))
    tecla('Backspace')
    expect(screen.getByText('3 pontos')).toBeTruthy()
    tecla('Escape')
    expect(screen.getByText('Clique na borda da estrutura para marcar os pontos')).toBeTruthy()
    expect(contagem()).not.toBe('Dente 36: 0 pixels pintados') // a pintura fica
    clicar(camada, 20, 10)
    await usuario.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(screen.getByText('Clique na borda da estrutura para marcar os pontos')).toBeTruthy()
  })

  // RDX-175: contorno com curva para dentro deixava sobras, e o ajuste a densidade tambem
  it('pontos: apagar com curva para dentro tira só o que está no contorno, de uma vez', async () => {
    const { s, camada } = await montar([{ ...SEG, mascara: 'data:vazia' }])
    const quantos = () => Number(contagem()!.match(/: ([\d.]+)/)![1].replace('.', ''))
    tecla('p')
    for (const [x, y] of [[4, 4], [70, 4], [70, 45], [4, 45]]) clicar(camada, x, y)
    fireEvent.click(screen.getByRole('checkbox', { name: /Ajustar à densidade/ }))
    tecla('Enter')
    tecla('Escape')
    fireEvent.click(screen.getByRole('checkbox', { name: /Ajustar à densidade/ })) // ligado de novo, como vem
    const cheio = quantos()
    tecla('e')
    expect(screen.queryByRole('checkbox', { name: /Ajustar à densidade/ })).toBeNull()
    // um "C" sobre o dente escuro e o fundo claro: sai tudo o que a linha tracejada cerca
    const C = [[10, 8], [50, 8], [50, 16], [22, 18], [22, 30], [50, 32], [50, 40], [10, 40]]
    for (const [x, y] of C) clicar(camada, x, y)
    const cercado = contar(preencherPoligono(L, A, contornoDosPontos(C.map(([x, y]) => ({ x, y })))))
    tecla('Enter')
    const tirados = cheio - quantos()
    expect(Math.abs(tirados - cercado)).toBeLessThan(cercado * 0.02)
    await waitFor(() => expect(ultimaMascara(s)).toBe(`data:image/png;pixels=${cheio - tirados}`))
    // ponto a mais corrige um trecho; voltar tira esse ponto, e nao o ultimo do contorno
    clicar(camada, 30, 5)
    expect(screen.getByText('9 pontos')).toBeTruthy()
    tecla('Backspace')
    expect(screen.getByText('8 pontos')).toBeTruthy()
    expect(cheio - quantos()).toBe(tirados)
  })

  it('pontos: preencher e ligar Apagar sem concluir começa outro contorno; a área pronta fica', async () => {
    const { camada } = await montar([{ ...SEG, mascara: 'data:vazia' }])
    const quantos = () => Number(contagem()!.match(/: ([\d.]+)/)![1].replace('.', ''))
    tecla('p')
    fireEvent.click(screen.getByRole('checkbox', { name: /Ajustar à densidade/ }))
    for (const [x, y] of [[4, 4], [70, 4], [70, 45], [4, 45]]) clicar(camada, x, y)
    tecla('Enter')
    const cheio = quantos()
    tecla('e')
    expect(screen.getByText('Clique na borda da estrutura para marcar os pontos')).toBeTruthy()
    expect(quantos()).toBe(cheio)
    for (const [x, y] of [[20, 15], [40, 15], [40, 30], [20, 30]]) clicar(camada, x, y)
    // marcado, mas ainda nao preenchido: trocar para pintar e voltar nao perde os pontos
    tecla('e')
    tecla('e')
    expect(screen.getByText('4 pontos')).toBeTruthy()
    tecla('Enter')
    expect(cheio - quantos()).toBeGreaterThan(280)
    expect(cheio - quantos()).toBeLessThan(480)
  })

  // 22/12/2026: na ferramenta Pontos, "voltar" (Ctrl+Z e o botão de desfazer)
  // remove o ÚLTIMO ponto, uma ação por vez — antes só o Backspace fazia isso.
  it('pontos: Ctrl+Z e o botão de voltar removem o último ponto (um por vez)', async () => {
    const usuario = userEvent.setup()
    const { camada } = await montar([{ ...SEG, mascara: 'data:vazia' }])
    tecla('p')
    clicar(camada, 20, 10)
    clicar(camada, 39, 10)
    clicar(camada, 39, 29)
    clicar(camada, 20, 29)
    expect(screen.getByText('4 pontos')).toBeTruthy()
    tecla('z', { ctrlKey: true }) // Ctrl+Z tira um ponto
    expect(screen.getByText('3 pontos')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Desfazer a última pincelada (Ctrl+Z)' }))
    expect(screen.getByText('2 pontos')).toBeTruthy()
  })

  it('preencher buracos e suavizar bordas: cada um grava e pode ser desfeito', async () => {
    const usuario = userEvent.setup()
    const { s } = await montar([SEG])
    await usuario.click(screen.getByRole('button', { name: 'Preencher buracos' }))
    await waitFor(() => expect(ultimaMascara(s)).toBe('data:image/png;pixels=100')) // quadrado cheio: nada muda
    await usuario.click(screen.getByRole('button', { name: 'Suavizar bordas' }))
    await waitFor(() => expect(s.alteracoes().filter((p) => p.metodo === 'PATCH')).toHaveLength(2))
    const suavizado = Number(contagem()?.match(/: (\d+)/)?.[1])
    expect(suavizado).toBeLessThan(100) // os cantos do quadrado arredondam
    tecla('z', { ctrlKey: true })
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
  })

  it('sem estrutura escolhida, clicar na imagem nao pinta nada; ferramentas pelos botoes', async () => {
    const usuario = userEvent.setup()
    const { s, camada } = await montar([])
    for (const nome of ['Inteligente', 'Pincel', 'Varinha', 'Laço', 'Pontos']) {
      await usuario.click(ferramenta(nome))
      expect(ferramenta(nome).getAttribute('aria-pressed')).toBe('true')
    }
    clicar(camada, 30, 20)
    expect(s.alteracoes()).toHaveLength(0)
    expect((screen.getByRole('button', { name: 'Preencher buracos' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('gravar falha: marca "!" na estrutura e mostra o motivo', async () => {
    const { camada } = await montar([SEG], { 'PATCH /segmentacoes/7': { status: 500, corpo: { detail: 'Disco cheio.' } } })
    tecla('w')
    clicar(camada, 30, 20)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Disco cheio.')
    expect(screen.getByText('!')).toBeTruthy()
  })

  it('duas acoes enquanto a primeira ainda grava: grava de novo no fim, com a versao mais nova', async () => {
    let liberar: () => void = () => {}
    const gravacoes: string[] = []
    const { camada } = await montar([SEG], {
      'PATCH /segmentacoes/7': (p) => {
        gravacoes.push((p.corpo as { mascara: string }).mascara)
        return { corpo: {} }
      },
    })
    const fetchFalso = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH' && gravacoes.length === 0) await new Promise<void>((r) => (liberar = r))
      return fetchFalso(url, init)
    })
    tecla('w')
    clicar(camada, 30, 20) // primeira gravacao fica presa
    await waitFor(() => expect(screen.getByText('…')).toBeTruthy())
    tecla('e')
    clicar(camada, 30, 20) // segunda acao: espera a primeira
    liberar()
    await waitFor(() => expect(gravacoes).toEqual(['data:image/png;pixels=500', 'data:image/png;pixels=100']))
  })
})

describe('zoom, mover a imagem e atalhos', () => {
  const caixa = () => screen.getByRole('img', { name: 'Radiografia para pintar estruturas' }).parentElement as HTMLElement

  it('botoes + e −, teclas + - = e 0; roda do mouse aproxima no ponto do cursor', async () => {
    const usuario = userEvent.setup()
    const { camada } = await montar()
    await usuario.click(screen.getByRole('button', { name: 'Aumentar zoom' }))
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('125%')
    tecla('+')
    tecla('=')
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('195%')
    tecla('-')
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('156%')
    await usuario.click(screen.getByRole('button', { name: 'Diminuir zoom' }))
    await usuario.click(screen.getByRole('button', { name: 'Diminuir zoom' })) // nao passa de 100%
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('100%')
    expect(caixa().style.transform).toBe('translate(0px, 0px) scale(1)')
    fireEvent.wheel(camada.parentElement as HTMLElement, { deltaY: -100, clientX: 0, clientY: 0 })
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('120%')
    expect(caixa().style.transform).toBe('translate(0px, 0px) scale(1.2)') // aproximou no canto: nada se desloca
    for (let i = 0; i < 15; i++) fireEvent.wheel(camada.parentElement as HTMLElement, { deltaY: -100, clientX: 200, clientY: 100 })
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('800%') // maximo
    expect(screen.getByRole('img', { name: 'Radiografia para pintar estruturas' }).style.imageRendering).toBe('pixelated') // pixels nitidos de perto
    tecla('0')
    expect(screen.getByTitle('Voltar a ver a imagem inteira (0)').textContent).toBe('100%')
    tecla('+')
    await usuario.click(screen.getByTitle('Voltar a ver a imagem inteira (0)'))
    expect(caixa().style.transform).toBe('translate(0px, 0px) scale(1)')
  })

  it('arrastar com o botao direito ou segurando Espaco move a imagem (sem pintar)', async () => {
    const { s, camada } = await montar([SEG])
    tecla('b')
    arrastar(camada, [[10, 10], [20, 15]], 2)
    expect(caixa().style.transform).toBe('translate(40px, 20px) scale(1)')
    tecla(' ')
    arrastar(camada, [[20, 15], [10, 15]])
    fireEvent.keyUp(window, { key: ' ' })
    expect(caixa().style.transform).toBe('translate(0px, 20px) scale(1)')
    expect(contagem()).toBe('Dente 36: 100 pixels pintados')
    expect(s.alteracoes()).toHaveLength(0)
  })

  it('atalhos nao valem com o mouse fora da imagem, digitando num campo, ou com Alt/Ctrl', async () => {
    const { camada } = await montar([SEG])
    tecla('b', { altKey: true })
    tecla('b', { ctrlKey: true })
    expect(ferramenta('Pontos').getAttribute('aria-pressed')).toBe('true')
    within(document.body).getByRole('combobox', { name: 'Tipo de estrutura' }).focus()
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), { key: 'b' })
    expect(ferramenta('Pontos').getAttribute('aria-pressed')).toBe('true')
    fireEvent.pointerLeave(camada)
    tecla('b')
    expect(ferramenta('Pontos').getAttribute('aria-pressed')).toBe('true')
    fireEvent.pointerEnter(camada)
    tecla('9') // nao ha estrutura 9
    tecla('x') // tecla sem acao
    tecla('b')
    expect(ferramenta('Pincel').getAttribute('aria-pressed')).toBe('true')
  })
})

// PINTAR A LESAO NOS CORTES DA TOMOGRAFIA (24/11/2026, pedido do Luciano,
// recurso 8): o mesmo pintor, sobre a imagem de um CORTE (urlImagem) e com
// corteTc = { plano, corte }: so as estruturas daquele corte aparecem, e as
// novas levam o plano e o corte para o servidor.
describe('no corte da tomografia', () => {
  const NO_CORTE = { ...SEG, id: 11, nome: 'Lesão', dente: null, plano: 'sagital', corte: 35 }
  const OUTRO_CORTE = { ...SEG, id: 12, nome: 'Lesão', dente: null, plano: 'sagital', corte: 36 }
  const RX = { ...SEG, id: 13, plano: null, corte: null }

  async function montarNoCorte() {
    const s = servidor([NO_CORTE, OUTRO_CORTE, RX], { 'GET /reconstrucao/55/plano.png?*': { corpo: {} } })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35" corteTc={{ plano: 'sagital', corte: 35 }} />,
    )
    await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    return s
  }

  it('usa a imagem do corte e so mostra as estruturas dele', async () => {
    const s = await montarNoCorte()
    expect(s.pedidos.some((p) => p.caminho.startsWith('/reconstrucao/55/plano.png'))).toBe(true)
    expect(s.pedidos.map((p) => p.caminho)).not.toContain('/curation/55/preview')
    expect(screen.getByText('Estruturas pintadas (1)')).toBeTruthy()
  })

  it('estrutura nova leva o plano e o corte', async () => {
    const usuario = userEvent.setup()
    const s = await montarNoCorte()
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), 'osso')
    await usuario.click(screen.getByRole('button', { name: '+ Criar "Osso"' }))
    await waitFor(() => expect(s.alteracoes().length).toBeGreaterThan(0))
    expect(s.alteracoes()[0].corpo).toMatchObject({ nome: 'Osso', plano: 'sagital', corte: 35 })
  })

  // RDX-156: antes, criava uma segunda "Lesão" no mesmo corte, sem dizer nada
  it('nome que já existe neste corte: diz em quantos cortes está pintada e continua nela', async () => {
    const usuario = userEvent.setup()
    const s = await montarNoCorte()
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), 'lesao')
    expect(screen.getByText(/"Lesão" já existe neste exame, pintada em 2 cortes/)).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Continuar "Lesão"' }))
    expect(contagem()).toMatch(/^Lesão/)
    expect(s.alteracoes()).toHaveLength(0)
  })

  // P2-08 (22/12/2026): propagar a estrutura ativa aos cortes vizinhos. O botão
  // só aparece em tomografia, na ferramenta Sementes, com estrutura ativa.
  it('P2-08: botão "Propagar" aparece em tomografia na ferramenta Sementes', async () => {
    const usuario = userEvent.setup()
    await montarNoCorte() // sagital 35, estrutura "Lesão" (id 11) fica ativa
    await usuario.click(ferramenta('Sementes'))
    const botao = screen.getByRole('button', { name: /Propagar/ })
    expect(botao).toBeTruthy()
    expect((botao as HTMLButtonElement).disabled).toBe(false)
  })

  it('lista recusada: "Propagar" explica e não grava nos vizinhos (RDX-067)', async () => {
    let recusar = false
    const s = servidor([], {
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes/ficha/1': () => (recusar ? { status: 429, corpo: { detail: 'Muitos pedidos.' } } : { corpo: { itens: [NO_CORTE] } }),
    })
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35" corteTc={{ plano: 'sagital', corte: 35 }} />)
    await screen.findByText('Estruturas pintadas (1)')
    fireEvent.click(ferramenta('Sementes'))
    recusar = true
    await act(async () => { conferirExameDeNovo() })
    await screen.findByText('Muitos pedidos.')
    fireEvent.click(screen.getByRole('button', { name: /Propagar/ }))
    expect(screen.getByRole('status').textContent).toMatch(/a pintura está parada/)
    await new Promise((ok) => setTimeout(ok, 100))
    expect(s.alteracoes()).toHaveLength(0)
  })

  it('P2-08: propaga a estrutura ativa, cria nos vizinhos e pula o corte que já a tem', async () => {
    const usuario = userEvent.setup()
    const s = await montarNoCorte() // "Lesão" em 35 (ativa) e em 36 (OUTRO_CORTE)
    const camada = document.querySelector('[data-pintura]') as HTMLElement
    fireEvent.pointerEnter(camada)
    // pinta a estrutura ativa (corte 35) para ter máscara não vazia
    await usuario.click(ferramenta('Pincel'))
    arrastar(camada, [[25, 15], [30, 20], [35, 25]])
    // entra em Sementes e propaga ±2
    await usuario.click(ferramenta('Sementes'))
    const antes = s.alteracoes().length
    fireEvent.click(screen.getByRole('button', { name: /Propagar/ }))
    // no meio da propagação, sair pede confirmação (RDX-059)
    const sair = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(sair)
    expect(sair.defaultPrevented).toBe(true)
    // espera a propagação TERMINAR (mensagem final) — evita async pendente
    await screen.findByText(/propagada para/i, {}, { timeout: 4000 })
    const criados = s
      .alteracoes()
      .slice(antes)
      .map((a) => (a.corpo as { corte?: number; nome?: string }).corte)
    // criou em vizinhos, mas nunca no próprio corte (35) nem no 36 (já tem "Lesão")
    expect(criados.length).toBeGreaterThan(0)
    expect(criados).not.toContain(35)
    expect(criados).not.toContain(36)
  })

  it('RDX-146: propagar conta no selo: "Salvando…" e, no fim, a hora dela', async () => {
    const usuario = userEvent.setup()
    await montarNoCorte()
    const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
    const camada = document.querySelector('[data-pintura]') as HTMLElement
    fireEvent.pointerEnter(camada)
    await usuario.click(ferramenta('Pincel'))
    arrastar(camada, [[25, 15], [30, 20], [35, 25]])
    await waitFor(() => expect(selo()).toMatch(/^Salvo às/), { timeout: 4000 })
    const agora = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2040, 0, 2, 0, 30)) // 21:30 em Brasilia
    try {
      fireEvent.click(screen.getByRole('button', { name: /Propagar/ }))
      expect(selo()).toMatch(/^Salvando/)
      await screen.findByText(/propagada para/i, {}, { timeout: 4000 })
      await waitFor(() => expect(selo()).toMatch(/^Salvo às 21:30$/))
    } finally {
      agora.mockRestore()
    }
  })

  it('RDX-146: um traço que falhou passa na frente do "Salvando…" de propagar', async () => {
    const usuario = userEvent.setup()
    await montarNoCorte()
    const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (init?.method === 'PATCH' ? new Response('{}', { status: 503 }) : direto(url, init)))
    const camada = document.querySelector('[data-pintura]') as HTMLElement
    fireEvent.pointerEnter(camada)
    await usuario.click(ferramenta('Pincel'))
    arrastar(camada, [[25, 15], [30, 20], [35, 25]])
    await waitFor(() => expect(selo()).toMatch(/^Não foi salvo/), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: /Propagar/ }))
    expect((screen.getByRole('button', { name: /Propagando/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(selo()).toMatch(/^Não foi salvo/)
    await screen.findByText(/propagada para/i, {}, { timeout: 4000 })
  })

  it('RDX-027: a imagem de um vizinho falha no meio: diz o que falhou e quantos cortes já foram feitos', async () => {
    const usuario = userEvent.setup()
    const s = await montarNoCorte()
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      /indice=3[37]/.test(String(url)) ? new Response('{}', { status: 503 }) : direto(url, init))
    const camada = document.querySelector('[data-pintura]') as HTMLElement
    fireEvent.pointerEnter(camada)
    await usuario.click(ferramenta('Pincel'))
    arrastar(camada, [[25, 15], [30, 20], [35, 25]])
    await usuario.click(ferramenta('Sementes'))
    fireEvent.click(screen.getByRole('button', { name: /Propagar/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível abrir a imagem de um corte vizinho. Tente de novo. Antes da falha, a estrutura foi levada a 1 corte(s).')
    expect(s.alteracoes().map((a) => (a.corpo as { corte?: number }).corte).filter(Boolean)).toEqual([34])
  })

  // RECONSTRUCAO 3D (Documento Mestre 5, 05/12/2026): as estruturas de TODOS
  // os cortes, agrupadas pelo nome; continuar a estrutura no corte aberto
  // (mesmo nome e cor) e abrir o 3D
  it('lista as estruturas da tomografia, continua no corte e abre o 3D', async () => {
    const usuario = userEvent.setup()
    const DENTE_OUTRO = { ...SEG, id: 14, nome: 'Dente 36', dente: 36, cor: '#e69f00', plano: 'axial', corte: 20 }
    const s = servidor([NO_CORTE, OUTRO_CORTE, RX, DENTE_OUTRO], { 'GET /reconstrucao/55/plano.png?*': { corpo: {} } })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35" corteTc={{ plano: 'sagital', corte: 35 }} />,
    )
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    const lista = screen.getByRole('region', { name: 'Estruturas desta tomografia' })
    expect(within(lista).getByText('Dente 36')).toBeTruthy()
    expect(within(lista).getByText('2 cortes')).toBeTruthy() // Lesão: 35 e 36
    // a Lesão ja esta neste corte: so o Dente 36 oferece "Continuar aqui"
    expect(within(lista).getAllByRole('button', { name: /^Continuar a estrutura/ })).toHaveLength(1)
    await usuario.click(within(lista).getByRole('button', { name: 'Continuar a estrutura Dente 36 neste corte (mesmo nome e cor)' }))
    await waitFor(() => expect(s.alteracoes().length).toBe(1))
    expect(s.alteracoes()[0].corpo).toMatchObject({ nome: 'Dente 36', dente: 36, cor: '#e69f00', plano: 'sagital', corte: 35 })
    await waitFor(() => expect(within(lista).queryAllByRole('button', { name: /^Continuar a estrutura/ })).toHaveLength(0))
    expect(within(lista).getAllByText('2 cortes')).toHaveLength(2) // agora o Dente 36 tambem
    await usuario.click(within(lista).getByRole('button', { name: 'Ver Lesão em 3D' }))
    expect(screen.getByRole('dialog', { name: '3D de Lesão' })).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'fechar 3D' }))
    expect(screen.queryByRole('dialog', { name: '3D de Lesão' })).toBeNull()
  })

  it('a janela 3D tira um pedaco: espera o traco a caminho, e a tela rele a pintura, tambem quando falha (RDX-364)', async () => {
    const usuario = userEvent.setup()
    const s = servidor([NO_CORTE, OUTRO_CORTE], { 'GET /reconstrucao/55/plano.png?*': { corpo: {} } })
    montarTela(<PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]} urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35" corteTc={{ plano: 'sagital', corte: 35 }} />)
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    await usuario.click(within(screen.getByRole('region', { name: 'Estruturas desta tomografia' })).getByRole('button', { name: 'Ver Lesão em 3D' }))
    const leituras = () => s.pedidos.filter((p) => p.metodo === 'GET' && p.caminho === '/segmentacoes/ficha/1').length
    const soltar = segurarSaida() // um traco a caminho do servidor
    noServidor.tirar.mockClear()
    noServidor.fim.mockClear()
    let antes = leituras()
    await usuario.click(screen.getByRole('button', { name: 'tirar pelo 3D' }))
    await new Promise((ok) => setTimeout(ok, 400))
    expect(noServidor.tirar).not.toHaveBeenCalled()
    soltar()
    await waitFor(() => expect(noServidor.fim).toHaveBeenLastCalledWith('certo'))
    await waitFor(() => expect(leituras()).toBeGreaterThan(antes))
    antes = leituras()
    noServidor.tirar.mockRejectedValueOnce(new Error('Sem conexão.'))
    await usuario.click(screen.getByRole('button', { name: 'tirar pelo 3D' }))
    await waitFor(() => expect(noServidor.fim).toHaveBeenLastCalledWith('Sem conexão.'))
    await waitFor(() => expect(leituras()).toBeGreaterThan(antes))
    // e a seguinte nao fica presa
    await usuario.click(screen.getByRole('button', { name: 'tirar pelo 3D' }))
    await waitFor(() => expect(noServidor.fim).toHaveBeenLastCalledWith('certo'))
  })

  it('estrutura nova com o nome de uma que ja existe em outro corte usa a mesma cor', async () => {
    const usuario = userEvent.setup()
    const OUTRA = { ...SEG, id: 15, nome: 'Dente 36', dente: 36, cor: '#cc79a7', plano: 'axial', corte: 3 }
    const s = servidor([OUTRA], { 'GET /reconstrucao/55/plano.png?*': { corpo: {} } })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]} urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35" corteTc={{ plano: 'sagital', corte: 35 }} />,
    )
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Dente (FDI)' }), '36')
    await usuario.click(screen.getByRole('button', { name: 'Continuar "Dente 36"' }))
    await waitFor(() => expect(s.alteracoes().length).toBe(1))
    expect(s.alteracoes()[0].corpo).toMatchObject({ nome: 'Dente 36', cor: '#cc79a7' })
  })

  it('densidade (HU): aplica a faixa em todos os cortes da estrutura e mostra o volume; "Sem filtro" limpa', async () => {
    // 21/12/2026 (opção A): a faixa de HU grava limiar_min/max em TODAS as linhas
    // da estrutura (todos os cortes) e o volume é recalculado no servidor.
    const usuario = userEvent.setup()
    const s = servidor([NO_CORTE, OUTRO_CORTE, RX], {
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'PUT /segmentacoes/ficha/1/estrutura-limiar': { corpo: { itens: [{ id: 11, atualizado_em: 'v2' }, { id: 12, atualizado_em: 'v2' }], volume: { volume_mm3: 1234.5, volume_cm3: 1.234, uso: 'ensino_pesquisa', calibrado: false } } },
    })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]}
        urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35"
        corteTc={{ plano: 'sagital', corte: 35 }} podeVolumetria />,
    )
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    const painel = screen.getByRole('region', { name: 'Densidade (HU)' })
    // preset "Osso" preenche 300..3071
    await usuario.click(within(painel).getByRole('button', { name: 'Osso' }))
    await usuario.click(within(painel).getByRole('button', { name: 'Aplicar ao volume' }))
    // RDX-084: um pedido so, com a estrutura inteira; era um por corte, e cada um esperava a internet
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    expect(s.alteracoes()[0]).toMatchObject({ metodo: 'PUT', corpo: { nome: 'Lesão', pessoal: false, limiar_min: 300, limiar_max: 3071 } })
    // o volume recalculado aparece
    // P3-01 (22/12/2026): o volume no painel é formatado pelo idioma (pt usa
    // vírgula decimal): 1,234 cm³ — não o número cru "1.234" (que em pt lê 1234).
    await waitFor(() => expect(within(painel).getByText('1,234 cm³ (não calibrado)')).toBeTruthy())
    // "Sem filtro" limpa a estrutura inteira, tambem num pedido so
    await usuario.click(within(painel).getByRole('button', { name: 'Sem filtro' }))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
    expect(s.alteracoes()[1].corpo).toEqual({ nome: 'Lesão', pessoal: false, sem_limiar: true })
  })

  it.each([
    ['volume que não deu para calcular', { corpo: { itens: [{ id: 11, atualizado_em: 'v2' }], volume: null } }, null],
    ['faixa recusada', { status: 403, corpo: { detail: 'Seu plano não inclui este recurso.' } }, 'Seu plano não inclui este recurso.'],
  ])('densidade (HU): %s', async (_nome, resposta, erro) => {
    const usuario = userEvent.setup()
    servidor([NO_CORTE, OUTRO_CORTE, RX], { 'GET /reconstrucao/55/plano.png?*': { corpo: {} }, 'PUT /segmentacoes/ficha/1/estrutura-limiar': resposta })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[]}
        urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=sagital&indice=35"
        corteTc={{ plano: 'sagital', corte: 35 }} podeVolumetria />,
    )
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    const painel = screen.getByRole('region', { name: 'Densidade (HU)' })
    await usuario.click(within(painel).getByRole('button', { name: 'Osso' }))
    await usuario.click(within(painel).getByRole('button', { name: 'Aplicar ao volume' }))
    if (erro) expect(await screen.findByText(erro)).toBeTruthy()
    await waitFor(() => expect(within(painel).getByText('—')).toBeTruthy())
    expect((within(painel).getByRole('button', { name: 'Aplicar ao volume' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('modo paint da Estação: desenha a estrutura reprojetada (reslice) por baixo da pintura', async () => {
    // 21/12/2026: com mostrarReslice (camada pessoal), busca a secção da estrutura
    // no corte atual e sobrepõe por baixo da pintura — assim pintar num plano
    // aparece nos outros.
    servidorFalso({
      'GET /auth/me': { corpo: { id: 3, nome: 'Teste', email: 't@teste.example', perfil: 'curador', foto_perfil_url: null } },
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [{ ...SEG, pessoal: true }] } },
      'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } },
    })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]}
        urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=axial&indice=3"
        corteTc={{ plano: 'axial', corte: 3 }} pessoal mostrarReslice />,
    )
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    // o overlay do reslice (img aria-hidden) aparece por baixo da pintura
    await waitFor(() => expect(document.querySelectorAll('img[aria-hidden="true"]').length).toBeGreaterThan(0))
  })

  // achado da revisao do PR 721: o endereco da imagem era descartado antes de a nova chegar.
  // Para tirar o traco e preciso abri-la de novo: ela sumia inteira, com a pintura dos outros planos
  it('fora dos quadros: Ctrl+Z tira só o traço da seção, e a imagem antiga vale até a nova chegar', async () => {
    let n = 0
    const descartadas = new Set<string>()
    URL.createObjectURL = vi.fn(() => `blob:secao-${++n}`)
    URL.revokeObjectURL = vi.fn((u: string) => { descartadas.add(u) })
    const s = servidorFalso({
      'GET /auth/me': { corpo: { id: 3, nome: 'Teste', email: 't@teste.example', perfil: 'curador', foto_perfil_url: null } },
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [{ ...SEG, pessoal: true, plano: 'axial', corte: 3 }] } },
      'PATCH /segmentacoes-pessoais/*': { corpo: {} },
      'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } },
    })
    montarTela(
      <PintorSegmentacao curationId={1} orthancReferenceId={55} dentesFicha={[36]} pessoal mostrarReslice
        urlImagem="http://api.teste/reconstrucao/55/plano.png?plano=axial&indice=3" corteTc={{ plano: 'axial', corte: 3 }} />,
    )
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    const secao = () => document.querySelector('[data-secao]') as HTMLElement
    await waitFor(() => expect(secao()).toBeTruthy())
    const direto = globalThis.fetch
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    fireEvent.pointerEnter(document.querySelector('[data-pintura]')!)
    fireEvent.click(ferramenta('Varinha'))
    const no = { button: 0, pointerId: 1, clientX: 100, clientY: 60 } // x 25, y 15: o dente
    fireEvent.pointerDown(document.querySelector('[data-pintura]')!, no)
    fireEvent.pointerUp(document.querySelector('[data-pintura]')!, no)
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('estrutura-reslice')) await espera
      return direto(url, init)
    }))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 100)) })
    const endereco = secao().getAttribute('src')!
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(secao().tagName).toBe('CANVAS'))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 100)) })
    expect(descartadas.has(endereco)).toBe(false)
    const pixels = folha(secao() as HTMLCanvasElement).pixels
    expect(pixels[(15 * L + 25) * 4 + 3]).toBe(0)
    expect(pixels[(45 * L + 90) * 4 + 3]).toBe(255)
    await act(async () => { soltar() })
    await waitFor(() => expect(secao().tagName).toBe('IMG'))
    await waitFor(() => expect(descartadas.has(endereco)).toBe(true), { timeout: 2000 })
  })
})

// P2-07 (22/12/2026): ao trocar de corte o pintor é remontado (key={chaveCorte}),
// o que antes zerava zoom/pan/ferramenta/estrutura ativa. Agora o pai guarda a
// "vista" e a repassa em `sessaoVista`; o pintor a restaura ao montar e avisa
// mudanças por `aoMudarSessao`. Assim o usuário não perde o enquadramento nem a
// ferramenta ao avançar o corte (base para pintar o dente inteiro rápido).
describe('P2-07: vista sobrevive à troca de corte', () => {
  it('restaura a ferramenta ativa vinda do pai (sessaoVista)', async () => {
    servidor([SEG])
    montarTela(
      <PintorSegmentacao
        curationId={1}
        orthancReferenceId={55}
        dentesFicha={[36]}
        sessaoVista={{ zoom: 1, desloc: { x: 0, y: 0 }, ferramenta: 'varinha', ativoId: null }}
      />,
    )
    await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    // a Varinha já aparece pressionada, sem o usuário clicar nela
    expect(ferramenta('Varinha').getAttribute('aria-pressed')).toBe('true')
  })

  it('avisa o pai (aoMudarSessao) ao trocar de ferramenta', async () => {
    const usuario = userEvent.setup()
    const avisos: Array<{ ferramenta: string }> = []
    servidor([SEG])
    const { camada } = await (async () => {
      montarTela(
        <PintorSegmentacao
          curationId={1}
          orthancReferenceId={55}
          dentesFicha={[36]}
          aoMudarSessao={(s) => avisos.push({ ferramenta: s.ferramenta })}
        />,
      )
      await screen.findByRole('img', { name: 'Radiografia para pintar estruturas' })
      await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
      const c = document.querySelector('[data-pintura]') as HTMLElement
      fireEvent.pointerEnter(c)
      return { camada: c }
    })()
    void camada
    await usuario.click(ferramenta('Varinha'))
    // o pai recebeu a vista com a ferramenta nova
    await waitFor(() => expect(avisos.some((a) => a.ferramenta === 'varinha')).toBe(true))
  })
})

// RDX-040: o pintor por cima dos quadros da Estacao. A imagem e a do motor; aqui
// ela esta espelhada na horizontal e com o dobro do tamanho em cada ponto.
describe('nos quadros da Estação', () => {
  /** ponto (x, y) da mascara -> tela: x anda para a esquerda a partir de 300; y desce a partir de 20 */
  const ESPELHADA: Encaixe = { origem: [300, 20], x: [-L * 2, 0], y: [0, A * 2] }
  const nela = (x: number, y: number) => ({ clientX: 300 - x * 2, clientY: 20 + y * 2 })
  const zoom = vi.fn()
  const mover = vi.fn()
  const ocupado = { current: false }
  const pegarPincel = vi.fn()

  // RDX-042: o volume tem 20 cortes; o "dente" vai do corte 6 ao 15 (a partir de 0: 5 a 14)
  const cenaFalsa = {
    tamanhoDoExame: () => ({ exame: { colunas: L, linhas: A, cortes: 20 }, espacamento: [1, 1, 1] }),
    lerCaixa: (c: Caixa3d) => Float32Array.from({ length: c.colunas * c.linhas * c.cortes }, (_, i) => {
      const [x, y, z] = [c.coluna + (i % c.colunas), c.linha + (Math.floor(i / c.colunas) % c.linhas), c.corte + Math.floor(i / (c.colunas * c.linhas))]
      return noDente(x, y) && z >= 5 && z < 15 ? 60 : 230
    }),
  } as unknown as Cena

  function DoisQuadros({ encaixe = ESPELHADA, pincel = true, reslice = false, volume = false, mostra, dente, trocando }: { dente?: DenteRapido; trocando?: boolean; encaixe?: Encaixe | null; pincel?: boolean; reslice?: boolean; volume?: boolean; mostra?: Record<Plano2d, Plano2d> }) {
    const comum = useComumDaPintura()
    const sementes3d = useSementes3d({ cena: () => cenaFalsa, curationId: 1, comum })
    const [painel, setPainel] = useState<HTMLElement | null>(null)
    const [noComando, setNoComando] = useState<'axial' | 'sagital'>('axial')
    const [corte, setCorte] = useState(volume ? 10 : 35)
    return (
      <>
        <div data-testid="painel" ref={setPainel} data-recuperada={comum.valores.recuperada?.chave} />
        <AvisoPinturaPendente />
        <button type="button" onClick={() => setNoComando('sagital')}>usar o sagital</button>
        <button type="button" onClick={() => setCorte((c) => (c % 5 === 0 ? c + 1 : c - 1))}>outro corte</button>
        {(['axial', 'sagital'] as const).map((plano) => (
          <PintorSegmentacao key={`${plano}:${corte}`} mostrarReslice={reslice} pessoal curationId={1} dentesFicha={[]} urlImagem={`http://api.teste/reconstrucao/55/plano.png?plano=${plano}&indice=${corte}`} corteTc={{ plano, corte }}
            medindo={!pincel} aoEscolherFerramenta={pegarPincel}
            quadro={{ encaixe, painel: noComando === plano ? painel : null, comum, sementes3d: volume ? sementes3d : undefined, dente, trocando, mostra, temTeclado: () => true, ocupado, mover, zoom }} />
        ))}
      </>
    )
  }
  const camadaDo = (plano: string) => document.querySelector(`[data-pintura="${plano}"]`) as HTMLElement
  let proximo = 20
  async function montarQuadros(itens: unknown[] = [], extras: Record<string, Rota> = {}, props = {}) {
    const s = servidor([], {
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens } },
      'POST /segmentacoes-pessoais/ficha/1': (p) => ({ corpo: { ...SEG, id: proximo++, ...(p.corpo as object) } }),
      'PATCH /segmentacoes-pessoais/*': { corpo: {} },
      ...extras,
    })
    const montada = montarTela(<DoisQuadros {...props} />)
    await waitFor(() => { expect(camadaDo('axial')).toBeTruthy(); expect(camadaDo('sagital')).toBeTruthy() })
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    return { s, montada }
  }
  const criar = () => fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ }))
  function tracar(plano: string, pontos: [number, number][]) {
    const c = camadaDo(plano)
    fireEvent.pointerDown(c, { button: 0, pointerId: 1, ...nela(...pontos[0]) })
    for (const p of pontos.slice(1)) fireEvent.pointerMove(c, { pointerId: 1, ...nela(...p) })
    fireEvent.pointerUp(c, { pointerId: 1 })
  }

  it('RDX-180: desfeito e ainda não salvo, o traço não volta ao sair do corte e retornar; seção que o servidor não confirma sai', async () => {
    const daTela = () => [...document.querySelectorAll('[data-camada-pintura="axial"] [data-secao]')].map((e) => e.getAttribute('src'))
    const { s } = await montarQuadros([{ ...SEG, id: 9, nome: 'Dente', plano: 'axial', corte: 35 }], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': (p) => {
      const [c, n] = ['corte', 'vizinhos'].map((x) => Number(new URL(p.caminho, 'http://x').searchParams.get(x)))
      return { corpo: { cortes: Array.from({ length: 2 * n + 1 }, (_, i) => ({ corte: c - n + i, png: `c${c - n + i}` })) } }
    } }, { reslice: true })
    const pausa = (ms: number) => act(async () => { await new Promise((ok) => setTimeout(ok, ms)) })
    const outroCorte = () => fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    fireEvent.click(screen.getByRole('button', { name: /^Continuar/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Varinha/ }))
    tracar('axial', [[25, 15]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    await pausa(900)
    expect(daTela()).toEqual(['data:image/png;base64,c35'])
    const comRede = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('estrutura-reslice') || init?.method === 'PATCH') throw new TypeError('sem rede')
      return comRede(url, init)
    }))
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await pausa(200)
    outroCorte()
    expect(daTela()).toEqual([])
    await pausa(200)
    outroCorte()
    expect(daTela()).toEqual([]) // a guardada ainda tem o traço
    await pausa(600)
    expect(daTela()).toEqual([])
  })

  // RDX-209, teste do Luciano na v212: pular para um corte distante mostrava a imagem sem tinta por 0,7 a 3 s
  const previa = () => document.querySelector('[data-camada-pintura="axial"] [data-previa-da-tinta]') as HTMLCanvasElement | null
  /** o servidor so responde quando mandarem */
  async function comServidorPreso(itens: unknown[], quais = /segmentacoes/) {
    await montarQuadros(itens, {}, { reslice: true })
    const direto = globalThis.fetch
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (quais.test(String(url))) await espera; return direto(url, init) }))
    return { soltar: () => act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 50)) }) }
  }
  it('RDX-209: o corte já pintado neste plano abre com a tinta, antes de o servidor responder', async () => {
    const s = await comServidorPreso([{ ...SEG, id: 9, nome: 'Dente', plano: 'axial', corte: 36, cor: '#56b4e9' }])
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(previa()).toBeTruthy())
    await waitFor(() => expect(folha(previa()!).fonte).toBe(SEG.mascara))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 400)) })
    // com tinta a vista no axial, o aviso e so do sagital
    expect(camadaDo('axial').parentElement!.querySelector('[data-carregando-tinta]')).toBeNull()
    await s.soltar()
    await waitFor(() => expect(previa()).toBeNull()) // agora e o desenho de verdade
    expect(document.querySelector('[data-camada-pintura="axial"] canvas')).toBeTruthy()
  })
  // Revisao do PR 791
  const avisoDo = (plano: string) => camadaDo(plano).parentElement!.querySelector('[data-carregando-tinta]')
  const PERTO = { ...SEG, id: 9, nome: 'Dente', plano: 'axial', corte: 36 }
  it('RDX-209: no Contorno não há prévia, e por isso avisa', async () => {
    await comServidorPreso([PERTO])
    fireEvent.keyDown(document.body, { key: 'c' })
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(avisoDo('axial')).toBeTruthy())
    expect(previa()).toBeNull()
  })
  it('RDX-209: com a tinta do corte já na tela, não diz que está carregando, mesmo com a seção a caminho', async () => {
    await comServidorPreso([PERTO], /estrutura-reslice/)
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(document.querySelector('[data-camada-pintura="axial"] canvas')).toBeTruthy())
    await waitFor(() => expect(avisoDo('sagital')).toBeTruthy()) // nele nao ha tinta
    expect(avisoDo('axial')).toBeNull()
  })
  it('RDX-231: a seção de outra estrutura não esconde o aviso da que ainda falta', async () => {
    const vazia = (p: { caminho: string }) => { const c = Number(new URL(p.caminho, 'http://x').searchParams.get('corte')); return { corpo: { cortes: [{ corte: c, png: `c${c}` }] } } }
    await montarQuadros([{ ...SEG, id: 8, nome: 'Antiga', plano: 'coronal', corte: 3 }, { ...SEG, id: 9, nome: 'Dente', plano: 'coronal', corte: 3 }], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': vazia }, { reslice: true })
    const direto = globalThis.fetch
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (String(url).includes('nome=Dente')) await espera; return direto(url, init) }))
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(document.querySelector('[data-camada-pintura="axial"] [data-secao="antiga"]')).toBeTruthy())
    await waitFor(() => expect(avisoDo('axial')).toBeTruthy())
    await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 50)) })
    await waitFor(() => expect(avisoDo('axial')).toBeNull())
  })
  it('RDX-231: a prévia que o navegador ainda não abriu não conta como tinta: avisa, e o aviso sai quando ela abre', async () => {
    const presas: ImagemFalsa[] = []
    class ImagemPresa extends ImagemFalsa {
      get src() { return super.src }
      set src(v: string) { if (v === 'data:mascara;lenta') { this.naturalWidth = 0; presas.push(this) } else super.src = v }
    }
    await comServidorPreso([{ ...PERTO, mascara: 'data:mascara;lenta' }])
    vi.stubGlobal('Image', ImagemPresa)
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(previa()).toBeTruthy())
    await waitFor(() => expect(avisoDo('axial')).toBeTruthy())
    act(() => presas.forEach((i) => { i.naturalWidth = L; i.complete = true; i.dispatchEvent(new Event('load')) }))
    expect(avisoDo('axial')).toBeNull()
  })
  it('RDX-209: gravação em lote depois da lista: não mostra a tinta de antes', async () => {
    await comServidorPreso([PERTO])
    act(() => { avisarLoteGravado({ ficha: 1, camada: 'pessoal' }, true, 'dente') })
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(avisoDo('axial')).toBeTruthy())
    expect(previa()).toBeNull()
  })
  it('RDX-209: estrutura escondida não faz a tela avisar', async () => {
    await comServidorPreso([PERTO, { ...PERTO, id: 10, corte: 35 }])
    fireEvent.click(screen.getByRole('button', { name: 'Esconder' }))
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 500)) })
    expect([avisoDo('axial'), avisoDo('sagital'), previa()]).toEqual([null, null, null])
  })
  it('RDX-209: sem a tinta em mãos, avisa que está carregando; quando chega, o aviso sai', async () => {
    const s = await comServidorPreso([{ ...SEG, id: 9, nome: 'Dente', plano: 'coronal', corte: 3 }])
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    expect(document.querySelector('[data-carregando-tinta]')).toBeNull() // espera curta nao avisa
    await waitFor(() => expect(screen.getAllByText('Carregando a pintura…').length).toBeGreaterThan(0))
    expect(previa()).toBeNull()
    await s.soltar()
  })

  it('RDX-180: a seção guardada que o servidor não confirma sai da tela', async () => {
    let recusar = false
    const daTela = () => [...document.querySelectorAll('[data-camada-pintura="axial"] [data-secao]')].length
    await montarQuadros([{ ...SEG, id: 9, nome: 'Dente', plano: 'axial', corte: 35 }], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': (p) => {
      const corte = Number(new URL(p.caminho, 'http://x').searchParams.get('corte'))
      return recusar ? { status: 404, corpo: {} } : { corpo: { cortes: [corte, corte + 1].map((c) => ({ corte: c, png: `c${c}` })) } }
    } }, { reslice: true })
    await waitFor(() => expect(daTela()).toBe(1))
    recusar = true
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    expect(daTela()).toBe(1)
    await waitFor(() => expect(daTela()).toBe(0))
  })

  it('RDX-180: o corte ao lado já abre com a seção; depois de um traço novo, a de antes não volta', async () => {
    const vizinhos = (p: { caminho: string }) => {
      const [c, n] = ['corte', 'vizinhos'].map((x) => Number(new URL(p.caminho, 'http://x').searchParams.get(x)))
      return { corpo: { cortes: Array.from({ length: 2 * n + 1 }, (_, i) => ({ corte: c - n + i, png: `c${c - n + i}` })) } }
    }
    const daTela = () => [...document.querySelectorAll('[data-camada-pintura="axial"] [data-secao]')].map((e) => e.getAttribute('src'))
    const { s } = await montarQuadros([{ ...SEG, id: 9, nome: 'Dente', plano: 'axial', corte: 35 }], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': vizinhos }, { reslice: true })
    await waitFor(() => expect(daTela()).toEqual(['data:image/png;base64,c35']))
    const antes = s.pedidos.length
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    expect(daTela()).toEqual(['data:image/png;base64,c36']) // na hora: nem a imagem do corte chegou
    await waitFor(() => expect(s.pedidos.slice(antes).filter((p) => p.caminho.includes('plano=axial&corte=36'))).toHaveLength(1)) // e pedida de todo jeito
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: /^Continuar/ }))
    tracar('axial', [[25, 15], [30, 15]])
    await waitFor(() => expect(s.alteracoes().length).toBeGreaterThan(0))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    expect(daTela()).toEqual([])
  })

  it('escolher a estrutura não cria nada; o 1º traço de cada plano cria, já com a pintura, no lugar certo da imagem', async () => {
    const { s } = await montarQuadros()
    criar()
    expect(screen.getByText('Pintando: Dente')).toBeTruthy()
    // varinha no dente (x 20..39, y 10..29): so acerta se a tela espelhada for desfeita
    fireEvent.click(screen.getByRole('button', { name: /^Varinha/ }))
    expect(s.alteracoes()).toHaveLength(0)
    tracar('axial', [[25, 15]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    expect(s.alteracoes()[0]).toMatchObject({ metodo: 'POST', corpo: { nome: 'Dente', plano: 'axial', corte: 35, mascara: 'data:image/png;pixels=400' } })
    tracar('sagital', [[25, 15]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'POST', corpo: { nome: 'Dente', plano: 'sagital', cor: (s.alteracoes()[0].corpo as { cor: string }).cor, mascara: 'data:image/png;pixels=400' } })
  })

  it('o que é pintado enquanto a estrutura nasce não se perde', async () => {
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1': (p) => ({ corpo: { ...SEG, id: 90, ...(p.corpo as object) } }) })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const r = await direto(url, init)
      if (init?.method === 'POST') await espera
      return r
    }))
    criar()
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    tracar('axial', [[80, 40], [90, 40]])
    expect(s.alteracoes()).toHaveLength(1)
    await act(async () => { soltar() })
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
    const pixels = (i: number) => Number((s.alteracoes()[i].corpo as { mascara: string }).mascara.split('pixels=')[1])
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes-pessoais/90' })
    expect(pixels(1)).toBeGreaterThan(pixels(0) * 1.5)
  })

  it('falha do servidor ao criar: avisa e tenta de novo até conseguir, sem duplicar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let vezes = 0
      const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1': (p) => (++vezes === 1 ? { status: 503, corpo: {} } : { corpo: { ...SEG, id: 91, ...(p.corpo as object) } }) })
      criar()
      tracar('axial', [[50, 20], [55, 20]])
      expect(await screen.findByText('Não foi salvo. Tentando de novo…')).toBeTruthy()
      expect(vezes).toBe(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(5100) })
      await waitFor(() => expect(vezes).toBe(2))
      await waitFor(() => expect(screen.queryByText('Não foi salvo. Tentando de novo…')).toBeNull())
      expect(new Set(s.alteracoes().map((a) => (a.corpo as { mascara: string }).mascara)).size).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Ctrl+Z é do quadro em uso e não chega à Estação; zoom e Espaço + arrastar vão para ela', async () => {
    const naEstacao = vi.fn()
    window.addEventListener('keydown', naEstacao)
    try {
      const { s } = await montarQuadros()
      criar()
      tracar('axial', [[50, 20], [55, 20]])
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      await waitFor(() => expect(screen.getByText('Pintadas neste corte (1)')).toBeTruthy())
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
      await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
      expect((s.alteracoes()[1].corpo as { mascara: string }).mascara).toBe('data:image/png;pixels=0')
      expect(naEstacao).not.toHaveBeenCalled()
      fireEvent.keyDown(document.body, { key: 'ArrowUp' }) // os cortes sao da Estacao
      expect(naEstacao).toHaveBeenCalledTimes(1)
      fireEvent.keyDown(document.body, { key: '+' })
      expect(zoom).toHaveBeenCalledWith(1.25)
      fireEvent.pointerEnter(camadaDo('axial'))
      fireEvent.keyDown(document.body, { key: ' ' })
      fireEvent.pointerDown(camadaDo('axial'), { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
      fireEvent.pointerMove(camadaDo('axial'), { pointerId: 1, clientX: 17, clientY: 12 })
      fireEvent.pointerUp(camadaDo('axial'), { pointerId: 1 })
      expect(mover).toHaveBeenCalledWith(7, 2)
      expect(s.alteracoes()).toHaveLength(2)
    } finally {
      window.removeEventListener('keydown', naEstacao)
    }
  })

  it('no meio do traço o corte fica preso, e as teclas não fazem nada', async () => {
    await montarQuadros()
    criar()
    fireEvent.pointerDown(camadaDo('axial'), { button: 0, pointerId: 1, ...nela(50, 20) })
    expect(ocupado.current).toBe(true)
    const tecla = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })
    document.body.dispatchEvent(tecla)
    expect(tecla.defaultPrevented).toBe(true)
    fireEvent.pointerUp(camadaDo('axial'), { pointerId: 1 })
    expect(ocupado.current).toBe(false)
  })

  it('estrutura já pintada em outro corte: "Pintar" a escolhe nos dois planos; esconder vale para os dois', async () => {
    const { s } = await montarQuadros([{ ...SEG, plano: 'axial', corte: 35 }, { ...SEG, id: 8, plano: 'sagital', corte: 35 }])
    fireEvent.click(await screen.findByRole('button', { name: 'Pintar Dente 36' }))
    expect(pegarPincel).toHaveBeenCalled()
    expect(screen.getByText('Pintando: Dente 36')).toBeTruthy()
    tracar('sagital', [[50, 20], [55, 20]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    expect(s.alteracoes()[0]).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes-pessoais/8' })
    fireEvent.click(screen.getByRole('button', { name: 'Esconder' }))
    const opacidades = ['axial', 'sagital'].map((p) => (document.querySelector(`[data-camada-pintura="${p}"] canvas`) as HTMLElement).style.opacity)
    expect(opacidades).toEqual(['0', '0'])
  })

  // RDX-086: o nome junta os cortes. Se um traco nascesse com o nome antigo, a estrutura viraria duas
  it('trocar o nome vale nos dois quadros: a pintura continua na mesma estrutura, e a nova nasce com o nome novo', async () => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }]
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const { s } = await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': (p) => { itens = itens.map((i) => ({ ...i, nome: (p.corpo as { novo_nome: string }).novo_nome })); return { corpo: { nome: itens[0].nome, cortes: 1 } } },
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const r = await direto(url, init)
      if (init?.method === 'PUT') await espera
      return r
    }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pintar Dente 36' }))
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Teste 194' } })
    fireEvent.submit(campo)
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    expect(s.alteracoes()[0]).toMatchObject({ metodo: 'PUT', corpo: { nome: 'Dente 36', novo_nome: 'Teste 194' } })
    tracar('sagital', [[50, 20], [55, 20]]) // no meio da troca: nao pode criar "Dente 36" de novo
    expect(s.alteracoes()).toHaveLength(1)
    await act(async () => { soltar() })
    expect(await screen.findByText('Pintando: Teste 194')).toBeTruthy()
    await waitFor(() => { tracar('axial', [[50, 20], [55, 20]]); expect(s.alteracoes().length).toBeGreaterThan(1) })
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes-pessoais/7' })
    const antes = s.alteracoes().length
    await waitFor(() => { tracar('sagital', [[50, 20], [55, 20]]); expect(s.alteracoes().length).toBeGreaterThan(antes) })
    expect(s.alteracoes().find((a) => a.metodo === 'POST')).toMatchObject({ corpo: { nome: 'Teste 194', plano: 'sagital' } })
  })

  it('o outro quadro, já pintado, também muda de nome: o traço seguinte entra na mesma pintura, sem criar outra', async () => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }, { ...SEG, id: 8, plano: 'sagital', corte: 35 }]
    const { s } = await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { itens = itens.map((i) => ({ ...i, nome: 'Raiz' })); return { corpo: { nome: 'Raiz', cortes: 2 } } },
    })
    fireEvent.click(screen.getAllByTitle('Pintar esta estrutura')[0])
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Raiz' } })
    fireEvent.submit(campo)
    expect(await screen.findByText('Pintando: Raiz')).toBeTruthy()
    for (let i = 0; i < 40 && s.alteracoes().length < 2; i++) {
      tracar('sagital', [[50, 20], [55, 20]])
      await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    }
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes-pessoais/8' })
  })

  // 4a revisao do PR 718: os botoes somem enquanto o exame e relido, mas a tecla escolhia a do nome antigo
  it.each([['aceita', undefined], ['sem resposta, mas valeu', { status: 502, corpo: {} }], ['já mudou em outra aba', { status: 404, corpo: {} }]] as [string, Rota | undefined][])('troca %s: a tecla 1 durante a releitura não traz o nome antigo de volta', async (_caso, resposta) => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }, { ...SEG, id: 8, plano: 'sagital', corte: 35 }]
    const { s } = await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { itens = itens.map((i) => ({ ...i, nome: 'Raiz' })); return (resposta as object) ?? { corpo: { nome: 'Raiz', cortes: 2 } } },
    })
    let soltarLista = () => {}
    const espera = new Promise<void>((ok) => { soltarLista = ok })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/segmentacoes-pessoais/ficha/1')) await espera
      return direto(url, init)
    }))
    fireEvent.click(screen.getAllByTitle('Pintar esta estrutura')[0])
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Raiz' } })
    fireEvent.submit(campo)
    fireEvent.click(screen.getByText('usar o sagital'))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 100)) })
    fireEvent.keyDown(document.body, { key: '1' })
    expect(screen.queryByText('Pintando: Dente 36')).toBeNull()
    expect(screen.getByText('Carregando este corte. Aguarde um instante para pintar.')).toBeTruthy() // RDX-164: era em silencio
    await act(async () => { soltarLista() })
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    expect(screen.queryByText('Carregando este corte. Aguarde um instante para pintar.')).toBeNull()
    // RDX-164: sem a linha do nome antigo, o aviso da resposta perdida sumia
    if (resposta) {
      expect(screen.getByText(_caso.startsWith('sem resposta') ? 'A resposta se perdeu no caminho, mas a troca valeu: “Dente 36” agora se chama “Raiz”.' : /^“Dente 36” não está mais neste exame/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Fechar o aviso' }))
    }
    expect(screen.queryByText(/a troca valeu|não está mais/)).toBeNull()
    for (let i = 0; i < 40 && s.alteracoes().length < 2; i++) {
      fireEvent.keyDown(document.body, { key: '1' })
      tracar('sagital', [[50, 20], [55, 20]])
      await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    }
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes-pessoais/8' })
  })

  it('com um traço a caminho, a troca de nome espera ele chegar', async () => {
    const { s } = await montarQuadros([], { 'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': { corpo: { nome: 'Raiz', cortes: 1 } }, 'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [{ ...SEG, plano: 'axial', corte: 35 }] } } })
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const r = direto(url, init)
      if (init?.method === 'POST') await espera
      return r
    }))
    fireEvent.click(screen.getAllByTitle('Pintar esta estrutura')[0])
    tracar('sagital', [[50, 20], [55, 20]]) // nasce la com o nome antigo
    await waitFor(() => expect(s.alteracoes().map((a) => a.metodo)).toEqual(['POST']))
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Raiz' } })
    fireEvent.submit(campo)
    await act(async () => { await new Promise((ok) => setTimeout(ok, 500)) })
    expect(s.alteracoes().map((a) => a.metodo)).toEqual(['POST'])
    await act(async () => { soltar() })
    await waitFor(() => expect(s.alteracoes().map((a) => a.metodo)).toEqual(['POST', 'PUT']))
  })

  /** "Dente 36" vira "Teste 194", e a resposta so chega com `soltar` */
  async function trocaLenta(resposta?: Rota) {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }, { ...SEG, id: 9, nome: 'Osso', plano: 'axial', corte: 35 }]
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const { s } = await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': resposta ?? (() => { itens = itens.map((i) => (i.id === 7 ? { ...i, nome: 'Teste 194' } : i)); return { corpo: { nome: 'Teste 194', cortes: 1 } } }),
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const r = await direto(url, init)
      if (init?.method === 'PUT') await espera
      return r
    }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pintar Dente 36' }))
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Teste 194' } })
    fireEvent.submit(campo)
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    return { s, soltar: () => act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 100)) }) }
  }

  // achados da revisao do PR 718: um traco no meio da troca nascia com o nome antigo (a
  // estrutura virava duas), ou se perdia quando a resposta trocava a estrutura escolhida
  it.each([['aceita', undefined, 'Teste 194'], ['recusa', { status: 409, corpo: { detail: 'Já existe.' } }, 'Dente 36']] as [string, Rota | undefined, string][])('durante a troca (%s) nada é pintado, nem com outra escolha; depois, volta ao normal', async (_caso, resposta, nome) => {
    const { s, soltar } = await trocaLenta(resposta)
    const antiga = screen.getAllByTitle('Pintar esta estrutura').find((b) => b.textContent!.includes('Dente 36'))!
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome (opcional)' }), { target: { value: 'Dente 36' } })
    expect((screen.getByRole('button', { name: 'Continuar "Dente 36"' }) as HTMLButtonElement).disabled).toBe(true)
    for (const escolher of [() => fireEvent.click(antiga), () => fireEvent.keyDown(document.body, { key: '1' })]) {
      escolher()
      tracar('axial', [[50, 20], [55, 20]])
      tracar('sagital', [[50, 20], [55, 20]])
      expect(screen.getAllByText('Trocando o nome da estrutura. Aguarde um instante.').length).toBeGreaterThan(0)
    }
    expect((screen.getByRole('button', { name: 'Trocar o nome de Osso' }) as HTMLButtonElement).disabled).toBe(true)
    await soltar()
    expect(s.alteracoes()).toHaveLength(1)
    expect(screen.queryByText('Trocando o nome da estrutura. Aguarde um instante.')).toBeNull()
    expect(screen.getByText(`Pintando: ${nome}`)).toBeTruthy()
    const osso = screen.getByRole('button', { name: 'Pintar Osso' }) as HTMLButtonElement
    await waitFor(() => expect(osso.disabled).toBe(false)) // o exame esta recarregando
    fireEvent.click(osso)
    // com pausa: um traco por mudanca na tela nao deixaria o exame terminar de recarregar
    for (let i = 0; i < 40 && s.alteracoes().length < 2; i++) {
      tracar('axial', [[50, 20], [55, 20]])
      await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    }
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'PATCH', caminho: '/segmentacoes-pessoais/9' })
  })

  // era o achado grave da 1a revisao: a resposta trocava de volta a estrutura escolhida
  it('outra estrutura escolhida durante a troca continua escolhida, e o texto da troca que falhou fica', async () => {
    const { soltar } = await trocaLenta({ status: 409, corpo: { detail: 'Já existe.' } })
    const osso = () => screen.getAllByTitle('Pintar esta estrutura').find((b) => b.textContent!.includes('Osso'))!
    fireEvent.click(osso())
    await soltar()
    expect(screen.getByText('Pintando: Osso')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome (opcional)' }), { target: { value: 'Dente 36' } })
    fireEvent.click(osso())
    expect((screen.getByRole('textbox', { name: 'Novo nome de Dente 36' }) as HTMLInputElement).value).toBe('Teste 194')
  })

  it('a resposta se perdeu: nenhuma estrutura fica escolhida, para não nascer outra com o nome antigo', async () => {
    const { s, soltar } = await trocaLenta({ status: 502, corpo: { detail: 'Sem resposta.' } })
    await soltar()
    await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
    expect(screen.queryByText(/^Pintando:/)).toBeNull()
    tracar('sagital', [[50, 20], [55, 20]])
    expect(s.alteracoes()).toHaveLength(1)
    expect(screen.getByText('Sem resposta.')).toBeTruthy()
  })

  /** a Pintura em tela separada: um pintor so, refeito a cada corte e a cada plano */
  function TelaSeparada({ reslice = false }: { reslice?: boolean }) {
    const comum = useComumDaPintura()
    const [onde, setOnde] = useState<{ plano: 'axial' | 'sagital'; corte: number }>({ plano: 'axial', corte: 35 })
    return (
      <>
        <button type="button" onClick={() => setOnde({ plano: 'axial', corte: 36 })}>corte 36</button>
        <button type="button" onClick={() => setOnde({ plano: 'sagital', corte: 35 })}>plano sagital</button>
        <PintorSegmentacao key={`${onde.plano}:${onde.corte}`} comumDoExame={comum} mostrarReslice={reslice} pessoal curationId={1} orthancReferenceId={55} dentesFicha={[]}
          urlImagem={`http://api.teste/reconstrucao/55/plano.png?plano=${onde.plano}&indice=${onde.corte}`} corteTc={onde} />
      </>
    )
  }
  it('RDX-164: tela separada: quem trocou o nome foi o pintor de outro corte, e a seção é pedida de novo com o nome novo; a tecla 1 avisa enquanto a lista vem', async () => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }]
    const secoes: string[] = []
    let [soltar, soltarLista] = [() => {}, () => {}]
    const espera = new Promise<void>((ok) => { soltar = ok })
    let lista: Promise<void> | null = null
    servidor([], {
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'GET /segmentacoes/ficha/1/estrutura-reslice?*': (p) => { secoes.push(new URL(p.caminho, 'http://x').searchParams.get('nome') ?? ''); return { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } } },
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { itens = itens.map((i) => ({ ...i, nome: 'Raiz' })); return { corpo: { nome: 'Raiz', cortes: 1 } } },
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') await espera
      if (String(url).endsWith('/segmentacoes-pessoais/ficha/1') && lista) await lista
      return direto(url, init)
    }))
    montarTela(<TelaSeparada reslice />)
    const pronta = () => waitFor(() => { expect(document.querySelector('[data-pintura]')).toBeTruthy(); expect(screen.queryByText('Carregando…')).toBeNull() })
    await pronta()
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Raiz' } })
    fireEvent.submit(campo)
    fireEvent.click(screen.getByRole('button', { name: 'plano sagital' }))
    await pronta()
    await waitFor(() => expect(secoes).toContain('Dente 36')) // a troca ainda nao valeu
    expect(secoes).not.toContain('Raiz')
    lista = new Promise<void>((ok) => { soltarLista = ok })
    await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 100)) })
    fireEvent.pointerEnter(document.querySelector('[data-pintura]') as HTMLElement)
    fireEvent.keyDown(document.body, { key: '1' })
    expect(screen.getByText('Carregando este corte. Aguarde um instante para pintar.')).toBeTruthy()
    await act(async () => { soltarLista() })
    await waitFor(() => expect(secoes).toContain('Raiz'))
  })

  // o que reprovou a 3a versao do PR 718: ao passar o corte no meio da troca, a tela escolhia
  // sozinha uma estrutura e liberava o pincel
  it.each(['corte 36', 'plano sagital'])('tela separada, %s no meio da troca: não pinta; depois, pinta na estrutura com o nome novo', async (mudar) => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }, { ...SEG, id: 9, nome: 'Osso', plano: 'axial', corte: 36 }, { ...SEG, id: 10, nome: 'Osso', plano: 'sagital', corte: 35 }]
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const s = servidor([], {
      'GET /reconstrucao/55/plano.png?*': { corpo: {} },
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'POST /segmentacoes-pessoais/ficha/1': (p) => ({ corpo: { ...SEG, id: proximo++, ...(p.corpo as object) } }),
      'PATCH /segmentacoes-pessoais/*': { corpo: {} },
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { itens = itens.map((i) => (i.id === 7 ? { ...i, nome: 'Teste 194' } : i)); return { corpo: { nome: 'Teste 194', cortes: 1 } } },
    })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') await espera // so muda no servidor quando soltar
      return direto(url, init)
    }))
    montarTela(<TelaSeparada />)
    const pronta = () => waitFor(() => { expect(document.querySelector('[data-pintura]')).toBeTruthy(); expect(screen.queryByText('Carregando…')).toBeNull() })
    const pintar = () => { fireEvent.click(ferramenta('Pincel')); arrastar(document.querySelector('[data-pintura]') as HTMLElement, [[50, 20], [55, 20]]) }
    await pronta()
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Teste 194' } })
    fireEvent.submit(campo)
    fireEvent.click(screen.getByRole('button', { name: mudar }))
    await pronta()
    pintar()
    await act(async () => { await new Promise((ok) => setTimeout(ok, 100)) })
    expect(s.alteracoes()).toHaveLength(0)
    expect(screen.getAllByText('Trocando o nome da estrutura. Aguarde um instante.').length).toBeGreaterThan(0)
    await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 100)) })
    await pronta()
    for (let i = 0; i < 40 && s.alteracoes().length < 2; i++) {
      pintar()
      await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    }
    expect(s.alteracoes().map((a) => [a.metodo, (a.corpo as { nome?: string }).nome])).toEqual([['PUT', 'Dente 36'], ['POST', 'Teste 194']])
  })

  it('RDX-164: a estrutura sumiu do exame durante a troca (outra aba): a tela diz, e o aviso fica', async () => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }]
    await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { itens = []; return { status: 404, corpo: { detail: 'Estrutura não encontrada.' } } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Raiz' } })
    fireEvent.submit(campo)
    expect(await screen.findByText(/^“Dente 36” não está mais neste exame/)).toBeTruthy()
  })

  // revisao do PR 777: "Raiz" ja existia, e a tela dizia que a troca tinha valido
  it.each([['404: outra aba apagou', 404, true], ['sem resposta: outra aba apagou', 502, true], ['recusada (409), e depois ela sai do exame', 409, false]])('RDX-164: já havia outra com o nome novo, %s: não diz que a troca valeu', async (_c, status, avisa) => {
    let itens = [{ ...SEG, plano: 'axial', corte: 35 }, { ...SEG, id: 8, nome: 'Raiz', plano: 'axial', corte: 35 }]
    await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { if (avisa) itens = itens.slice(1); return { status, corpo: { detail: 'Não deu.' } } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Raiz' } })
    fireEvent.submit(campo)
    if (!avisa) {
      expect(await screen.findByText('Não deu.')).toBeTruthy()
      itens = itens.slice(1)
      await act(async () => { conferirExameDeNovo() })
    }
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Novo nome de Dente 36' })).toBeNull())
    expect(screen.queryByText(/a troca valeu/)).toBeNull()
    expect(screen.queryAllByText(/não está mais neste exame/)).toHaveLength(avisa ? 1 : 0)
  })

  it('RDX-164: propagar durante a troca explica, e não grava nos vizinhos com o nome antigo', async () => {
    const { s, soltar } = await trocaLenta()
    fireEvent.click(screen.getByRole('button', { name: /Propagar/ }))
    expect(screen.getAllByText('Trocando o nome da estrutura. Aguarde um instante.').length).toBeGreaterThan(1) // no painel e na imagem
    await soltar()
    await act(async () => { await new Promise((ok) => setTimeout(ok, 200)) })
    expect(s.alteracoes().filter((a) => a.metodo === 'POST')).toHaveLength(0)
  })

  it('usar outro quadro durante a troca: o campo, o texto e a recusa continuam à vista', async () => {
    const { soltar } = await trocaLenta({ status: 409, corpo: { detail: 'Já existe.' } })
    fireEvent.click(screen.getByText('usar o sagital'))
    const campo = () => screen.getByRole('textbox', { name: 'Novo nome de Dente 36' }) as HTMLInputElement
    expect(campo().value).toBe('Teste 194')
    expect(campo().readOnly).toBe(true)
    await soltar()
    expect(screen.getByText('Já existe.')).toBeTruthy()
    expect(campo().readOnly).toBe(false)
    expect(screen.getByText('Pintando: Dente 36')).toBeTruthy()
  })

  it('nome de outra estrutura: o servidor recusa, a tela explica e a escolhida continua a mesma', async () => {
    await montarQuadros([{ ...SEG, plano: 'axial', corte: 35 }], { 'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': { status: 409, corpo: { detail: 'Já existe uma estrutura com esse nome neste exame. Escolha outro.' } } })
    fireEvent.click(await screen.findByRole('button', { name: 'Pintar Dente 36' }))
    fireEvent.click(screen.getByRole('button', { name: 'Trocar o nome de Dente 36' }))
    const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente 36' })
    fireEvent.change(campo, { target: { value: 'Osso' } })
    fireEvent.submit(campo)
    expect(await screen.findByText(/Já existe uma estrutura com esse nome/)).toBeTruthy()
    expect(screen.getByText('Pintando: Dente 36')).toBeTruthy()
    expect((campo as HTMLInputElement).value).toBe('Osso')
  })

  it('quadro inclinado (sem encaixe) não aceita pintura; sem o pincel, o clique passa direto', async () => {
    const { s, montada } = await montarQuadros([], {}, { encaixe: null })
    criar()
    tracar('axial', [[50, 20], [55, 20]])
    expect(s.alteracoes()).toHaveLength(0)
    expect(document.querySelector('[data-camada-pintura]')).toBeNull()
    montada.unmount()
    cleanup()
    await montarQuadros([], {}, { pincel: false })
    expect((camadaDo('axial').parentElement as HTMLElement).className).toContain('pointer-events-none')
  })

  it.each([[true, 'trocandoCorte'], [false, 'quadroInclinado']])('RDX-233: Dente rápido, clique sem imagem no quadro (trocando de corte: %s): avisa o motivo "%s", e não marca', async (trocando, motivo) => {
    const dente = { pressionar: vi.fn(), recusar: vi.fn(), arrastar: vi.fn(), soltar: vi.fn(), voltar: () => false, camada: () => null, gravando: false, controles: null, resultado: null, janela: null, recusa: null }
    await montarQuadros([], {}, { encaixe: null, trocando, dente })
    fireEvent.keyDown(document.body, { key: 'n' })
    tracar('axial', [[50, 20]])
    expect(dente.recusar.mock.calls).toEqual([['axial', motivo]])
    expect(dente.pressionar).not.toHaveBeenCalled()
  })

  /** a resposta da criacao so chega quando `soltar` for chamada */
  function segurarCriacao() {
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const r = await direto(url, init)
      if (init?.method === 'POST') await espera
      return r
    }))
    return () => act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 50)) })
  }
  const avisaAoSair = () => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented }

  it('outra estrutura escolhida enquanto a primeira nasce: o traço não vai para a primeira', async () => {
    const { s } = await montarQuadros()
    const soltar = segurarCriacao()
    criar() // Dente
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    fireEvent.click(screen.getByText('usar o sagital'))
    fireEvent.change(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), { target: { value: 'lesao' } })
    criar()
    expect(screen.getByText('Pintando: Lesão')).toBeTruthy()
    tracar('axial', [[80, 40], [90, 40]])
    expect(screen.getByText(/Aguarde um instante para pintar/)).toBeTruthy()
    await soltar()
    expect(s.alteracoes()).toHaveLength(1)
    await waitFor(() => { tracar('axial', [[80, 40], [90, 40]]); expect(s.alteracoes()).toHaveLength(2) })
    expect(s.alteracoes()[1]).toMatchObject({ metodo: 'POST', corpo: { nome: 'Lesão', plano: 'axial' } })
  })

  it('conflito respondido no painel de outro quadro: a pintura recuperada aparece e não é apagada', async () => {
    let atual = { ...SEG, plano: 'axial', corte: 35, mascara: 'data:outra', atualizado_em: '2026-12-24T01:00:00' }
    localStorage.setItem('radix-pintura-pendente:3:pessoal:1:7:abc', JSON.stringify({ usuario: 3, ficha: 1, camada: 'pessoal', id: 7, mascara: 'data:mascara;bloco', enviada: null, confirmada: 'data:mascara;bloco', quando: Date.now() - 1000 }))
    const { s } = await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: [atual] } }),
      'PATCH /segmentacoes-pessoais/*': (p) => { atual = { ...atual, ...(p.corpo as object), atualizado_em: '2026-12-24T02:00:00' }; return { corpo: atual } },
    })
    fireEvent.click(screen.getByText('usar o sagital'))
    fireEvent.click(await screen.findByRole('button', { name: 'Usar a pintura guardada' }))
    await waitFor(() => expect(pintados(document.querySelector('[data-camada-pintura="axial"] canvas') as HTMLCanvasElement)).toBe(100))
    fireEvent.click(await screen.findByRole('button', { name: 'Pintar Dente 36' }))
    fireEvent.click(screen.getByRole('button', { name: /^Varinha/ }))
    await waitFor(() => { tracar('axial', [[25, 15]]); expect(s.alteracoes().length).toBeGreaterThan(1) })
    expect((s.alteracoes().at(-1)!.corpo as { mascara: string }).mascara).toBe('data:image/png;pixels=500') // 100 recuperados + 400 do dente
  })

  it('1º traço recusado pelo servidor: avisa em qualquer quadro ou corte, guarda o desenho e dá para tentar de novo', async () => {
    let recusar = true
    const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1': (p) => (recusar ? { status: 422, corpo: { detail: 'Limite de 400 cortes.' } } : { corpo: { ...SEG, id: 95, ...(p.corpo as object) } }) })
    const soltar = segurarCriacao()
    criar()
    fireEvent.click(screen.getByText('usar o sagital'))
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    fireEvent.click(screen.getByText('outro corte')) // a recusa chega com o corte fechado
    await soltar()
    expect((await screen.findByRole('alert', { name: 'Pintura não salva' })).textContent).toContain('Limite de 400 cortes.')
    expect(avisaAoSair()).toBe(true)
    // de volta ao corte, o desenho esta la
    fireEvent.click(screen.getByText('outro corte'))
    const enviados = Number((s.alteracoes()[0].corpo as { mascara: string }).mascara.split('pixels=')[1])
    await waitFor(() => expect(pintados(document.querySelector('[data-camada-pintura="axial"] canvas') as HTMLCanvasElement)).toBe(enviados))
    recusar = false
    fireEvent.click(within(screen.getByRole('alert', { name: 'Pintura não salva' })).getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
    expect(s.alteracoes()[1].corpo).toEqual(s.alteracoes()[0].corpo)
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Pintura não salva' })).toBeNull())
    expect(avisaAoSair()).toBe(false)
  })

  it('recusado e a pessoa desiste: o aviso sai e o desenho também', async () => {
    const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1': { status: 422, corpo: { detail: 'Limite.' } } })
    criar()
    tracar('axial', [[50, 20], [55, 20]])
    const aviso = await screen.findByRole('alert', { name: 'Pintura não salva' })
    expect(s.alteracoes()).toHaveLength(1)
    fireEvent.click(within(aviso).getByRole('button', { name: 'Descartar' }))
    fireEvent.click(within(aviso).getAllByRole('button', { name: 'Descartar' })[0])
    await waitFor(() => expect(screen.queryByRole('alert', { name: 'Pintura não salva' })).toBeNull())
    await waitFor(() => expect(pintados(document.querySelector('[data-camada-pintura="axial"] canvas') as HTMLCanvasElement)).toBe(0))
    expect(avisaAoSair()).toBe(false)
  })

  describe('semente em 3D (RDX-042)', () => {
    const previa = (plano: string) => document.querySelector(`[data-previa-3d="${plano}"]`) as HTMLCanvasElement | null
    const clicarEm = (nome: string | RegExp) => fireEvent.click(screen.getByRole('button', { name: nome }))
    /** o servidor de verdade tem teste proprio (test_pintura_em_lote.py) */
    const aceita: Rota = (p) => ({ corpo: { itens: (p.corpo as { cortes: unknown[] }).cortes.map((_, i) => ({ id: 100 + i, versao: 'v1', anterior: null })) } })
    /** a tela mostra as horas no fuso de Brasilia nos testes; o computador que os roda pode estar em outro */
    const asHoras = (h: number, m: number, ano = 2030) => Date.UTC(ano, 0, 1, h + 3, m)
    async function marcarESementes(extras: Record<string, Rota> = {}, props = {}, botao: RegExp = /^\+ Criar/) {
      const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1/lote': aceita, ...extras }, { volume: true, ...props })
      clicarEm(botao)
      clicarEm(/^Sementes/)
      tracar('axial', [[30, 20]]) // dentro
      clicarEm(/Fora \(0\)/)
      tracar('axial', [[5, 5]])
      clicarEm('outro corte') // os pontos nao dependem do corte aberto
      await waitFor(() => expect(camadaDo('axial')).toBeTruthy())
      await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
      tracar('axial', [[70, 40]])
      return s
    }

    it('os pontos valem nos dois quadros e ao trocar de corte; a prévia não grava nada; Aceitar grava todos os cortes de uma vez', async () => {
      const s = await marcarESementes()
      expect(screen.getByRole('button', { name: /Dentro \(1\)/ })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Fora \(2\)/ })).toBeTruthy()
      // os 3 pontos estao a ate 1 corte do corte aberto
      expect(document.querySelectorAll('[data-ponto-3d]').length).toBeGreaterThanOrEqual(3)
      // RDX-087: propagar e de um corte so; com a semente no volume, nao se mistura
      expect(screen.queryByRole('button', { name: /Propagar/ })).toBeNull()
      clicarEm('Só neste corte')
      expect(screen.getAllByRole('button', { name: /Propagar/ })).toHaveLength(1)
      clicarEm('No volume (3D)')
      clicarEm('Crescer em 3D')
      expect(await screen.findByText(/^Prévia de “Dente” em 10 cortes/)).toBeTruthy()
      // a previa e pintada logo depois do texto
      await waitFor(() => expect(pintados(previa('axial')!)).toBeGreaterThan(0))
      const naTela = pintados(previa('axial')!)
      expect(naTela).toBeGreaterThan(395) // o dente tem 400 pontos; a conta arredonda os cantos
      expect(naTela).toBeLessThanOrEqual(400)
      expect(s.alteracoes()).toHaveLength(0)

      clicarEm('Aceitar')
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      const { caminho, corpo } = s.alteracoes()[0]
      expect(caminho).toBe('/segmentacoes-pessoais/ficha/1/lote')
      expect(corpo).toMatchObject({ nome: 'Dente', dente: null })
      const { cortes } = corpo as { cortes: { plano: string; corte: number; mascara: string }[] }
      expect(cortes.map((c) => [c.plano, c.corte])).toEqual(Array.from({ length: 10 }, (_, i) => ['axial', 5 + i]))
      expect(cortes[6].mascara).toBe(`data:image/png;pixels=${naTela}`) // o corte 12 (11 a partir de 0) e o que esta na tela
      expect(await screen.findByText(/^“Dente” gravada em 10 cortes/)).toBeTruthy()
      expect(previa('axial')).toBeNull()
      expect(screen.getByRole('button', { name: /Dentro \(0\)/ })).toBeTruthy()
    })

    // RDX-137: o selo ficava na hora do ultimo traco de pincel
    it('o selo mostra a falha da semente e, depois, a hora em que ela gravou', async () => {
      const respostas = { lote: 200 }
      await marcarESementes({
        'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (respostas.lote === 200 ? (aceita as (q: typeof p) => object)(p) : { status: respostas.lote, corpo: { detail: 'Limite.' } }) as never,
      })
      const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
      const agora = vi.spyOn(Date, 'now')
      const as = (h: number, m: number) => agora.mockReturnValue(asHoras(h, m, 2030))
      try {
        expect(selo()).toBe('')
        as(20, 0)
        clicarEm('Crescer em 3D')
        await screen.findByText(/^Prévia de/)
        respostas.lote = 422
        clicarEm('Aceitar')
        await waitFor(() => expect(selo()).toBe('Não foi salvo.')) // sem "Tentar de novo": a semente tem os proprios botoes
        respostas.lote = 200
        as(20, 5)
        await waitFor(() => expect((screen.getByRole('button', { name: 'Aceitar' }) as HTMLButtonElement).disabled).toBe(false))
        clicarEm('Aceitar')
        await waitFor(() => expect(selo()).toMatch(/20:05$/))
      } finally {
        agora.mockRestore()
      }
    })

    it.each([['e nada tinha sido gravado', false], ['depois de outra que gravou', true]])('RDX-146: a semente falha, %s, e a pessoa cancela: o selo não continua dizendo "Não foi salvo"', async (_o, jaGravou) => {
      const respostas = { lote: 200 }
      await marcarESementes({
        'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (respostas.lote === 200 ? (aceita as (q: typeof p) => object)(p) : { status: respostas.lote, corpo: { detail: 'Limite.' } }) as never,
      })
      const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
      let antes = ''
      if (jaGravou) {
        clicarEm('Crescer em 3D')
        await screen.findByText(/^Prévia de/)
        clicarEm('Aceitar')
        await waitFor(() => expect(selo()).toMatch(/^Salvo às/))
        antes = selo()
        tracar('axial', [[5, 5]])
        clicarEm(/Dentro \(0\)/)
        tracar('axial', [[30, 20]])
      }
      respostas.lote = 422
      clicarEm('Crescer em 3D')
      const aberta = await screen.findByRole('group', { name: 'Prévia da estrutura em 3D' })
      clicarEm('Aceitar')
      await waitFor(() => expect(selo()).toBe('Não foi salvo.'))
      await waitFor(() => expect((within(aberta).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(false))
      fireEvent.click(within(aberta).getByRole('button', { name: 'Cancelar' }))
      await waitFor(() => expect(selo()).toBe(antes))
    })

    it('RDX-146: a semente falhou e espera; um traço que grava depois não esconde isso', async () => {
      const s = await marcarESementes({ 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Limite.' } } })
      const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
      clicarEm('Crescer em 3D')
      const aberta = await screen.findByRole('group', { name: 'Prévia da estrutura em 3D' })
      clicarEm('Aceitar')
      await waitFor(() => expect(selo()).toBe('Não foi salvo.'))
      await waitFor(() => expect((within(aberta).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm(/^Pincel/)
      tracar('axial', [[50, 20], [55, 20]])
      tracar('axial', [[50, 24], [55, 24]])
      await waitFor(() => expect(s.alteracoes().at(-1)!.metodo).toBe('PATCH'))
      await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
      expect(selo()).toBe('Não foi salvo.')
      clicarEm(/^Sementes/)
      clicarEm('Cancelar')
      await waitFor(() => expect(selo()).toMatch(/^Salvo às/))
    })

    it('RDX-187: trocar o nome da estrutura leva junto o "Desfazer" da semente', async () => {
      let nome = 'Dente'
      let gravou = false
      await marcarESementes({
        'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: gravou ? [{ ...SEG, id: 100, nome, dente: null, plano: 'axial', corte: 10 }] : [] } }),
        'POST /segmentacoes-pessoais/ficha/1/lote': (p) => { gravou = true; return (aceita as (q: typeof p) => { corpo: unknown })(p) },
        'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { nome = 'Raiz'; return { corpo: { nome, cortes: 1 } } },
      })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      expect(await screen.findByRole('button', { name: /^Desfazer “Dente”/ })).toBeTruthy()
      await waitFor(() => expect((screen.getByRole('button', { name: 'Trocar o nome de Dente' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm('Trocar o nome de Dente')
      const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente' })
      fireEvent.change(campo, { target: { value: 'Raiz' } })
      fireEvent.submit(campo)
      expect(await screen.findByRole('button', { name: /^Desfazer “Raiz”/ })).toBeTruthy()
    })

    it('RDX-146: "Desfazer" que desiste antes de enviar não muda o selo', async () => {
      const s = await marcarESementes({ 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': { corpo: {} } })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      const desfazer = await screen.findByRole('button', { name: /^Desfazer “Dente”/ })
      const selo = () => screen.getByRole('group', { name: 'Estado do salvamento' }).textContent
      const antes = selo()
      const soltar = segurarSaida() // ha um traco a caminho, e ele nao termina
      fireEvent.click(desfazer)
      const agora = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000) // passou o prazo de espera
      try {
        expect(await screen.findByText(/^Há pintura que ainda não foi salva/)).toBeTruthy()
      } finally {
        agora.mockRestore()
        soltar()
      }
      expect(selo()).toBe(antes)
      expect(s.alteracoes().filter((p) => p.caminho.endsWith('/desfazer'))).toHaveLength(0)
      expect(screen.getByRole('button', { name: /^Desfazer “Dente”/ })).toBeTruthy()
    })

    it('traço às 19:55 e semente às 20:00: vale a semente (o caso do relatório de 24/12)', async () => {
      const agora = vi.spyOn(Date, 'now').mockReturnValue(asHoras(19, 55, 2030))
      const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
      try {
        const gravadas: object[] = [] // a lista relida depois do lote ainda traz a estrutura do traco
        const { s } = await montarQuadros([], {
          'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: [...gravadas] } }),
          'POST /segmentacoes-pessoais/ficha/1': (p) => { const nova = { ...SEG, id: proximo++, ...(p.corpo as object) }; gravadas.push(nova); return { corpo: nova } },
          'POST /segmentacoes-pessoais/ficha/1/lote': aceita,
        }, { volume: true })
        criar()
        tracar('axial', [[50, 20], [55, 20]]) // cria a estrutura
        await waitFor(() => expect(selo()).toMatch(/19:55$/))
        tracar('axial', [[50, 24], [55, 24]]) // este passa pela fila
        await waitFor(() => expect(s.alteracoes().at(-1)!.metodo).toBe('PATCH'))
        await waitFor(() => expect(selo()).toMatch(/19:55$/))
        clicarEm(/^Sementes/)
        tracar('axial', [[30, 20]])
        clicarEm(/Fora \(0\)/)
        tracar('axial', [[5, 5]])
        agora.mockReturnValue(asHoras(20, 0, 2030))
        clicarEm('Crescer em 3D')
        await screen.findByText(/^Prévia de/)
        clicarEm('Aceitar')
        await waitFor(() => expect(selo()).toMatch(/20:00$/))
      } finally {
        agora.mockRestore()
      }
    })

    it('a semente falha antes de enviar (sem internet) e, depois, um traço grava: o selo mostra a falha e, então, a hora do traço', async () => {
      await marcarESementes()
      const original = globalThis.fetch
      let semRede = true
      vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (semRede && (init?.method ?? 'GET') === 'GET' && /segmentacoes-pessoais/.test(url)
        ? Promise.resolve(new Response(JSON.stringify({ detail: 'Sem acesso.' }), { status: 403 })) : original(url, init))))
      const selo = () => screen.queryByRole('group', { name: 'Estado do salvamento' })?.textContent ?? ''
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      await waitFor(() => expect(selo()).toBe('Não foi salvo.'))
      semRede = false
      const agora = vi.spyOn(Date, 'now').mockReturnValue(asHoras(20, 30, 2040))
      try {
        fireEvent.click(within(screen.getByRole('group', { name: 'Prévia da estrutura em 3D' })).getByRole('button', { name: 'Cancelar' }))
        clicarEm(/^Pincel/)
        tracar('axial', [[50, 20], [55, 20]]) // o 1o traco do corte cria a estrutura ja com a pintura
        await waitFor(() => expect(selo()).toMatch(/20:30$/))
        // e o traco seguinte, que passa pela fila, leva o selo a hora dele
        agora.mockReturnValue(asHoras(20, 45, 2040))
        tracar('axial', [[50, 24], [55, 24]])
        await waitFor(() => expect(selo()).toMatch(/20:45$/))
      } finally {
        agora.mockRestore()
      }
    })

    it.each([['dá certo: o selo vai para a hora dele', { corpo: {} }, /21:30$/], ['é recusado: a pintura continua lá, e o selo não muda', { status: 409, corpo: { detail: 'Mudou.' } }, /^Salvo às (?!21:30)/]] as [string, Rota, RegExp][])('"Desfazer" %s', async (_o, resposta, esperado) => {
      await marcarESementes({ 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': resposta })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      const desfazer = await screen.findByRole('button', { name: /^Desfazer “Dente”/ })
      const agora = vi.spyOn(Date, 'now').mockReturnValue(asHoras(21, 30, 2040))
      try {
        fireEvent.click(desfazer)
        await waitFor(() => expect(screen.queryByRole('button', { name: /^Desfazer “Dente”/ })).toBeNull())
        await waitFor(() => expect(screen.getByRole('group', { name: 'Estado do salvamento' }).textContent).toMatch(esperado))
      } finally {
        agora.mockRestore()
      }
    })

    // RDX-136: a conta fica em segundo plano; aqui ela devolve o aviso que se quer ver
    it.each([['dente', '45', true, 'vazou', /^A prévia se espalhou para os lados/], ['dente', '46', false, null, null], ['lesao', '45', false, 'cortada', /pode estar cortada/]] as const)('%s %s: a conta sabe se é dente de uma raiz (%s), e o aviso certo aparece (%s)', async (tipo, numero, umaRaiz, aviso, texto) => {
      await montarQuadros([], {}, { volume: true })
      fireEvent.change(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), { target: { value: tipo } })
      fireEvent.change(screen.getByRole('combobox', { name: 'Dente (FDI)' }), { target: { value: numero } })
      criar()
      clicarEm(/^Sementes/)
      tracar('axial', [[30, 20]])
      clicarEm(/Fora \(0\)/)
      tracar('axial', [[5, 5]])
      let pedido: Pedido3d | undefined
      vi.stubGlobal('Worker', class {
        onmessage?: (ev: { data: unknown }) => void
        postMessage(p: Pedido3d) { pedido = p; this.onmessage?.({ data: { caixa: p.caixa, mascara: new Uint8Array(p.valores.length), voxels: 0, aviso } }) }
        terminate() { /* nada a encerrar */ }
      })
      clicarEm('Crescer em 3D')
      const previaAberta = await screen.findByRole('group', { name: 'Prévia da estrutura em 3D' })
      expect(pedido!.umaRaiz).toBe(umaRaiz)
      expect(within(previaAberta).queryByRole('note')?.textContent ?? '').toMatch(texto ?? /^$/)
    })

    it('desfazer devolve ao servidor o que ele disse que havia; se mudou depois, avisa e não insiste', async () => {
      let vezes = 0
      const s = await marcarESementes({ 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': () => (++vezes ? { status: 409, corpo: { detail: 'A pintura mudou depois. Nada foi desfeito.' } } : { corpo: {} }) })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      fireEvent.click(await screen.findByRole('button', { name: 'Desfazer “Dente” (10 cortes)' }))
      expect(await screen.findByText('A pintura mudou depois. Nada foi desfeito.')).toBeTruthy()
      expect((s.alteracoes().at(-1)!.corpo as { itens: unknown[] }).itens).toHaveLength(10)
      expect((s.alteracoes().at(-1)!.corpo as { itens: unknown[] }).itens[0]).toEqual({ id: 100, versao: 'v1', anterior: null })
      expect(screen.queryByRole('button', { name: /^Desfazer “Dente”/ })).toBeNull()
    })

    /** servidor que guarda o que recebe, como o de verdade */
    function banco(falhas: ('antes' | 'depois' | 'recusa')[]) {
      const linhas: (typeof SEG & { plano?: string; corte?: number })[] = []
      const uniao = (a: string, b: string) => {
        const [x, y] = [desenhos.get(a), desenhos.get(b)!]
        const soma = y.map((v, i) => Math.max(v, x?.[i] ?? 0))
        const endereco = `data:image/png;pixels=${soma.filter((v, i) => i % 4 === 3 && v > 0).length};soma`
        desenhos.set(endereco, soma)
        return endereco
      }
      const rotas: Record<string, Rota> = {
        'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: linhas.map((l) => ({ ...l })) } }),
        'POST /segmentacoes-pessoais/ficha/1/lote': (p) => {
          const falha = falhas.shift()
          if (falha === 'antes') return 'SEM_CONEXAO'
          if (falha === 'recusa') return { status: 429, corpo: { detail: 'Espere um pouco.' } }
          const { cortes, ...e } = p.corpo as { cortes: { plano: string; corte: number; mascara: string }[]; nome: string }
          const itens = cortes.flatMap((c) => {
            const ja = linhas.find((l) => l.plano === c.plano && l.corte === c.corte && l.nome === e.nome)
            if (ja) {
              const soma = uniao(ja.mascara, c.mascara)
              if (soma === ja.mascara || soma === `${ja.mascara};soma`) return []
              const anterior = ja.mascara
              Object.assign(ja, { mascara: soma })
              return [{ id: ja.id, versao: 'v2', anterior }]
            }
            linhas.push({ ...SEG, ...e, ...c, id: 100 + linhas.length, atualizado_em: 'v1' as never })
            return [{ id: 99 + linhas.length, versao: 'v1', anterior: null }]
          })
          return falha === 'depois' ? 'SEM_CONEXAO' : { corpo: { itens } }
        },
      }
      return { linhas, rotas }
    }
    const pixelsDe = (m: string) => Number(m.split('pixels=')[1].split(';')[0])

    it('depois de gravar, os quadros releem: o traço seguinte soma ao que entrou, sem criar outra estrutura', async () => {
      const { linhas, rotas } = banco([])
      const s = await marcarESementes(rotas)
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      await screen.findByText(/^“Dente” gravada em 10 cortes/)
      await waitFor(() => expect(screen.getByText('Pintadas neste corte (1)')).toBeTruthy())
      await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
      clicarEm(/^Pincel\s*B$/)
      tracar('axial', [[80, 40], [85, 40]])
      await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
      const doCorte = linhas.find((l) => l.corte === 11)!
      expect(s.alteracoes()[1]).toMatchObject({ metodo: 'PATCH', caminho: `/segmentacoes-pessoais/${doCorte.id}` })
      expect(pixelsDe((s.alteracoes()[1].corpo as { mascara: string }).mascara)).toBeGreaterThan(pixelsDe(doCorte.mascara))
    })

    it('a resposta se perdeu depois de gravar: repete sozinho, não duplica, e "Desfazer" continua', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { linhas, rotas } = banco(['depois'])
      const s = await marcarESementes(rotas)
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      expect(await screen.findByRole('button', { name: 'Desfazer “Dente” (10 cortes)' })).toBeTruthy()
      expect(linhas).toHaveLength(10)
      expect(s.alteracoes()).toHaveLength(2)
    })

    it('a rede não volta: diz que não deu para confirmar, mantém a prévia e relê o exame', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { rotas } = banco(['depois', 'antes', 'antes'])
      const s = await marcarESementes(rotas)
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      await act(async () => { await vi.advanceTimersByTimeAsync(4500) })
      expect(await screen.findByText(/Não deu para confirmar se a pintura entrou/)).toBeTruthy()
      expect(s.alteracoes()).toHaveLength(3)
      expect(previa('axial')).not.toBeNull()
      await waitFor(() => expect(screen.getByText('Pintadas neste corte (1)')).toBeTruthy()) // o que entrou aparece
    })

    /** as 3 tentativas falham; a primeira tinha gravado */
    async function aceitarSemResposta(falhas: ('antes' | 'depois' | 'recusa')[] = ['depois', 'antes', 'antes']) {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { linhas, rotas } = banco(falhas)
      const s = await marcarESementes({ ...rotas, 'POST /segmentacoes-pessoais/ficha/1': (p) => {
        const nova = { ...SEG, ...(p.corpo as object), id: 900, atualizado_em: 'v1' as never } as (typeof linhas)[number]
        linhas.push(nova)
        return { corpo: nova }
      }, 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': { corpo: { desfeitos: 1 } }, 'PATCH /segmentacoes-pessoais/*': (p) => {
        const l = linhas.find((x) => p.caminho.endsWith(`/${x.id}`))!
        return { corpo: Object.assign(l, p.corpo, { atualizado_em: 'v9' }) }
      } })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      await act(async () => { await vi.advanceTimersByTimeAsync(4500) })
      await screen.findByText(/Não deu para confirmar/)
      if (linhas.length > 0) await waitFor(() => expect(screen.getByText('Pintadas neste corte (1)')).toBeTruthy())
      await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
      return { s, linhas }
    }

    it('sem resposta nas 3 tentativas: Aceitar de novo confirma e ainda oferece Desfazer', async () => {
      const { linhas } = await aceitarSemResposta()
      clicarEm('Aceitar')
      expect(await screen.findByRole('button', { name: 'Desfazer “Dente” (10 cortes)' })).toBeTruthy()
      expect(linhas).toHaveLength(10)
    })

    it('se a pessoa pintou num corte entre as duas vezes, Desfazer deixa esse corte em paz', async () => {
      const { s } = await aceitarSemResposta()
      clicarEm(/^Pincel\s*B$/)
      tracar('axial', [[80, 40], [85, 40]])
      await waitFor(() => expect(s.alteracoes().some((a) => a.metodo === 'PATCH')).toBe(true))
      clicarEm('Aceitar')
      expect(await screen.findByRole('button', { name: 'Desfazer “Dente” (9 cortes)' })).toBeTruthy()
    })

    it('traço feito dentro da prévia, quando o primeiro lote não tinha entrado: Desfazer volta a ele, e não o apaga', async () => {
      const { s, linhas } = await aceitarSemResposta(['antes', 'antes', 'antes'])
      expect(linhas).toHaveLength(0)
      clicarEm(/^Pincel\s*B$/)
      fireEvent.change(screen.getByRole('slider', { name: /Tamanho do pincel/ }), { target: { value: '4' } })
      tracar('axial', [[28, 18], [32, 20]])
      await waitFor(() => expect(linhas).toHaveLength(1))
      const doTraco = linhas[0].mascara
      clicarEm('Aceitar')
      fireEvent.click(await screen.findByRole('button', { name: 'Desfazer “Dente” (10 cortes)' }))
      await waitFor(() => expect(s.alteracoes().at(-1)?.caminho).toMatch(/desfazer$/))
      const { itens } = s.alteracoes().at(-1)!.corpo as { itens: { id: number; anterior: string | null }[] }
      expect(itens.find((i) => i.id === 900)?.anterior).toBe(doTraco)
    })

    it('recusa no segundo clique não faz esquecer o que havia antes do primeiro', async () => {
      const { linhas } = await aceitarSemResposta(['depois', 'antes', 'antes', 'recusa'])
      clicarEm('Aceitar')
      expect(await screen.findByText('Espere um pouco.')).toBeTruthy()
      clicarEm('Aceitar')
      expect(await screen.findByRole('button', { name: 'Desfazer “Dente” (10 cortes)' })).toBeTruthy()
      expect(linhas).toHaveLength(10)
    })

    it('a dica de marcar pontos some com outra ferramenta', async () => {
      await montarQuadros([], {}, { volume: true })
      criar()
      clicarEm(/^Sementes/)
      tracar('axial', [[30, 20]])
      clicarEm('Crescer em 3D')
      expect(screen.getByText(/^Marque ao menos um ponto FORA/)).toBeTruthy()
      clicarEm(/^Pincel\s*B$/)
      expect(screen.queryByText(/^Marque ao menos um ponto FORA/)).toBeNull()
    })

    it('Desfazer valeu e a resposta se perdeu: não diz que nada foi desfeito', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const { linhas, rotas } = banco([])
      let vezes = 0
      const s = await marcarESementes({ ...rotas, 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': () => {
        linhas.length = 0
        // as 3 primeiras sem resposta; a 4a e recusada por outro motivo; depois, porque ja desfez
        return ++vezes <= 3 ? 'SEM_CONEXAO' : vezes === 4 ? { status: 429, corpo: { detail: 'Espere um pouco.' } } : { status: 409, corpo: { detail: 'A pintura mudou depois. Nada foi desfeito.' } }
      } })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      fireEvent.click(await screen.findByRole('button', { name: /^Desfazer “Dente”/ }))
      await waitFor(() => expect(vezes).toBe(1))
      await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      await act(async () => { await vi.advanceTimersByTimeAsync(4500) })
      await screen.findByText(/Não deu para confirmar/)
      fireEvent.click(screen.getByRole('button', { name: /^Desfazer “Dente”/ }))
      expect(await screen.findByText('Espere um pouco.')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: /^Desfazer “Dente”/ }))
      expect(await screen.findByText('“Dente” voltou ao que era antes.')).toBeTruthy()
      expect(screen.queryByText(/Nada foi desfeito/)).toBeNull()
      expect(s.alteracoes()).toHaveLength(6)
    })

    it('gravar e desfazer têm prazo: a rede travada não prende os quadros para sempre', async () => {
      const prazo = vi.spyOn(AbortSignal, 'timeout')
      await marcarESementes()
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      const direto = globalThis.fetch
      const semPrazo: string[] = []
      vi.stubGlobal('fetch', vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
        if (/\/lote/.test(String(url)) && !init?.signal) semPrazo.push(String(url))
        return direto(url, init)
      }))
      clicarEm('Aceitar')
      await screen.findByText(/^“Dente” gravada/)
      expect(semPrazo).toEqual([])
      expect(prazo.mock.calls.length).toBeGreaterThanOrEqual(2) // a lista de antes e o lote
    })

    it('desfazer com outra estrutura escolhida pede de novo a seção da que foi desfeita', async () => {
      const { linhas, rotas } = banco([])
      const pedidas: string[] = []
      await marcarESementes({ ...rotas,
        'GET /segmentacoes/ficha/1/estrutura-reslice?*': (p) => { pedidas.push(new URL(p.caminho, 'http://x').searchParams.get('nome') ?? ''); return { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } } },
        'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': () => { linhas.splice(1); return { corpo: { desfeitos: 9 } } },
      }, { reslice: true })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      const desfazer = await screen.findByRole('button', { name: /^Desfazer “Dente”/ })
      await waitFor(() => expect(document.querySelectorAll('[data-secao="dente"]')).toHaveLength(2))
      fireEvent.change(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), { target: { value: 'lesao' } })
      criar()
      await act(async () => { await new Promise((ok) => setTimeout(ok, 500)) })
      pedidas.length = 0
      fireEvent.click(desfazer)
      await waitFor(() => expect(pedidas.filter((n) => n === 'Dente').length).toBeGreaterThanOrEqual(2))
    })

    it('com a conta de "Só neste corte" em andamento, ela conta como pintura a caminho', async () => {
      let responder: ((m: Uint8Array) => void) | null = null
      const s = await marcarESementes()
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      // so a partir daqui ha segundo plano: a conta do corte fica parada ate o teste responder
      vi.stubGlobal('Worker', class {
        onmessage: ((ev: { data: Uint8Array }) => void) | null = null
        postMessage() { responder = (data) => this.onmessage?.({ data }) }
        terminate() {}
      })
      clicarEm('Cancelar')
      clicarEm('Só neste corte')
      clicarEm(/^● Dentro/)
      tracar('axial', [[30, 20]])
      clicarEm(/^● Fora/)
      tracar('axial', [[5, 5]])
      clicarEm(/^Crescer\s*G$/)
      await waitFor(() => expect(responder).not.toBeNull())
      const { temPinturaACaminho } = await import('../../../../frontend/src/lib/pinturaPendente')
      expect(temPinturaACaminho({ ficha: 1, camada: 'pessoal' })).toBe(true)
      await act(async () => { responder!(new Uint8Array(L * A).fill(1, 0, 50)) })
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      await waitFor(() => expect(temPinturaACaminho({ ficha: 1, camada: 'pessoal' })).toBe(false))
    })

    it('recusa do servidor (limite de cortes): mostra o motivo, sem insistir', async () => {
      const s = await marcarESementes({ 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Não coube: esta pintura precisa de 10 cortes novos.' } } })
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Aceitar')
      expect(await screen.findByText('Não coube: esta pintura precisa de 10 cortes novos.')).toBeTruthy()
      expect(previa('axial')).not.toBeNull()
      expect(s.alteracoes()).toHaveLength(1)
    })

    it('com o botão ainda apertado num quadro, Aceitar espera o traço terminar e chegar', async () => {
      const s = await marcarESementes()
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm(/^Pincel\s*B$/)
      fireEvent.pointerDown(camadaDo('axial'), { button: 0, pointerId: 1, ...nela(80, 40) })
      clicarEm('Aceitar')
      await act(async () => { await new Promise((ok) => setTimeout(ok, 500)) })
      expect(s.alteracoes()).toHaveLength(0)
      fireEvent.pointerUp(camadaDo('axial'), { pointerId: 1 })
      await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
      expect(s.alteracoes().map((a) => a.caminho)).toEqual(['/segmentacoes-pessoais/ficha/1', '/segmentacoes-pessoais/ficha/1/lote'])
    })

    it('Aceitar no meio da troca de nome: explica e não grava com o nome antigo', async () => {
      let soltar = () => {}
      const espera = new Promise<void>((ok) => { soltar = ok })
      const s = await marcarESementes({
        'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [{ ...SEG, nome: 'Dente', plano: 'axial', corte: 3 }] } },
        'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': { corpo: { nome: 'Raiz', cortes: 1 } },
      }, {}, /^Continuar/)
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de “Dente”/)
      const direto = globalThis.fetch
      vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') await espera
        return direto(url, init)
      }))
      clicarEm('Trocar o nome de Dente')
      const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente' })
      fireEvent.change(campo, { target: { value: 'Raiz' } })
      fireEvent.submit(campo)
      clicarEm('Aceitar')
      expect(screen.getAllByText('Trocando o nome da estrutura. Aguarde um instante.').length).toBeGreaterThan(0)
      await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 300)) })
      expect(s.alteracoes().map((a) => a.metodo)).toEqual(['PUT'])
    })

    it('Corrigir: ponto novo pede outra conta antes de aceitar; Cancelar tira só a prévia', async () => {
      const s = await marcarESementes()
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      clicarEm('Corrigir')
      expect(screen.getByText(/^Marque pontos onde a prévia errou/)).toBeTruthy()
      expect((screen.getByRole('button', { name: 'Aceitar' }) as HTMLButtonElement).disabled).toBe(true)
      // um ponto fora, no meio do dente: a estrutura encolhe
      tracar('axial', [[24, 14]])
      clicarEm('Crescer de novo')
      await screen.findByText(/^Prévia de/)
      expect(pintados(previa('axial')!)).toBeLessThan(400)
      clicarEm('Cancelar')
      expect(previa('axial')).toBeNull()
      expect(screen.getByRole('button', { name: /Fora \(3\)/ })).toBeTruthy()
      tecla('z', { ctrlKey: true }) // desfaz o ultimo ponto, e nao uma pintura
      expect(screen.getByRole('button', { name: /Fora \(2\)/ })).toBeTruthy()
      expect(s.alteracoes()).toHaveLength(0)
    })

    it('trocar de estrutura tira a prévia: ela não pode ir para a outra', async () => {
      const s = await marcarESementes()
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      fireEvent.change(screen.getByRole('combobox', { name: 'Dente (FDI)' }), { target: { value: '36' } })
      criar()
      expect(screen.getByText('Pintando: Dente 36')).toBeTruthy()
      expect(previa('axial')).toBeNull()
      expect(s.alteracoes()).toHaveLength(0)
    })

    it('com um traço a caminho, Aceitar espera ele chegar; durante a gravação não se pinta', async () => {
      let soltar = () => {}
      const espera = new Promise<void>((ok) => { soltar = ok })
      const s = await marcarESementes()
      clicarEm('Crescer em 3D')
      await screen.findByText(/^Prévia de/)
      const direto = globalThis.fetch
      vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const r = await direto(url, init)
        if (init?.method === 'POST' && String(url).endsWith('/ficha/1')) await espera
        return r
      }))
      clicarEm(/^Pincel\s*B$/)
      tracar('axial', [[80, 40], [85, 40]])
      await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
      clicarEm('Aceitar') // a previa continua no painel, com qualquer ferramenta
      await act(async () => { await new Promise((ok) => setTimeout(ok, 300)) })
      expect(s.alteracoes()).toHaveLength(1)
      tracar('axial', [[60, 40], [65, 40]])
      expect(screen.getAllByText('Carregando este corte. Aguarde um instante para pintar.').length).toBeGreaterThan(0)
      await act(async () => { soltar() })
      await waitFor(() => expect(s.alteracoes().at(-1)?.caminho).toBe('/segmentacoes-pessoais/ficha/1/lote'))
      expect(s.alteracoes()).toHaveLength(2)
    })

    it('sem ponto fora, explica; "Só neste corte" volta às sementes de um corte', async () => {
      const { s } = await montarQuadros([], {}, { volume: true })
      criar()
      clicarEm(/^Sementes/)
      tracar('axial', [[30, 20]])
      clicarEm('Crescer em 3D')
      expect(screen.getByText(/^Marque ao menos um ponto FORA/)).toBeTruthy()
      clicarEm('Só neste corte')
      expect(screen.getByText('0 semente(s)')).toBeTruthy()
      expect(document.querySelector('[data-ponto-3d]')).toBeNull()
      expect(s.alteracoes()).toHaveLength(0)
    })
  })

  // RDX-178: o 3D do dente rapido abre sozinho. A lista de atalhos da Estacao deixa pintar com ela aberta
  it.each([['true', 'Pincel'], [null, 'Varinha']])('com uma janela aberta por cima (aria-modal: %s), a tecla W deixa a ferramenta em %s', async (modal, fica) => {
    await montarQuadros()
    const janela = document.body.appendChild(document.createElement('div'))
    janela.setAttribute('role', 'dialog')
    if (modal) janela.setAttribute('aria-modal', modal)
    fireEvent.click(screen.getByRole('button', { name: /^Pincel\s*B$/ }))
    fireEvent.keyDown(document.body, { key: 'w' })
    expect(screen.getByRole('button', { name: new RegExp(`^${fica}\\s*[BW]$`) }).getAttribute('aria-pressed')).toBe('true')
    janela.remove()
  })

  // RDX-107: a secao do servidor fica por baixo da pintura, com o traco dentro. Ctrl+Z tirava
  // o traco da pintura, e ele continuava na tela ate a secao nova chegar
  it('Ctrl+Z tira o traço também da seção que veio do servidor, na hora; a seção nova volta inteira', async () => {
    let segurar = false
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    const { s } = await montarQuadros([], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } } }, { reslice: true })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (segurar && String(url).includes('estrutura-reslice')) await espera
      return direto(url, init)
    }))
    criar()
    fireEvent.click(screen.getByRole('button', { name: /^Varinha/ }))
    tracar('axial', [[25, 15]]) // o dente: x 20..39, y 10..29
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    const noAxial = () => document.querySelector('[data-camada-pintura="axial"] [data-secao]') as HTMLElement
    await waitFor(() => expect(noAxial()).toBeTruthy(), { timeout: 3000 })
    await waitFor(() => expect(document.querySelector('[data-secao-tirados]')).toBeNull())
    segurar = true
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(noAxial().tagName).toBe('CANVAS'), { timeout: 500 })
    const alfa = (x: number, y: number) => folha(noAxial() as HTMLCanvasElement).pixels[(y * L + x) * 4 + 3]
    await waitFor(() => expect(alfa(25, 15)).toBe(0), { timeout: 500 })
    expect(alfa(39, 29)).toBe(0)
    expect(alfa(41, 15)).toBe(255) // o que nao era do traco fica
    await act(async () => { soltar() })
    await waitFor(() => expect(document.querySelector('[data-secao-tirados]')).toBeNull(), { timeout: 3000 })
    expect(noAxial().tagName).toBe('IMG')
  })

  // achado da revisao do PR 721: so a escolhida era pedida de novo, e o buraco da outra ficava
  it('Ctrl+Z e outra estrutura escolhida logo depois: a seção da primeira é pedida de novo, e volta inteira', async () => {
    const pedidas: string[] = []
    const { s } = await montarQuadros([{ ...SEG, id: 9, nome: 'Osso', plano: 'axial', corte: 35 }], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': (p) => { pedidas.push(new URL(p.caminho, 'http://x').searchParams.get('nome') ?? ''); return { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } } } }, { reslice: true })
    criar()
    fireEvent.click(screen.getByRole('button', { name: /^Varinha/ }))
    tracar('axial', [[25, 15]])
    await waitFor(() => expect(document.querySelectorAll('[data-secao="dente"]')).toHaveLength(2), { timeout: 3000 })
    await act(async () => { await new Promise((ok) => setTimeout(ok, 400)) })
    pedidas.length = 0
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(document.querySelector('[data-secao-tirados]')).toBeTruthy(), { timeout: 500 })
    fireEvent.click(screen.getByRole('button', { name: 'Pintar Osso' }))
    await waitFor(() => expect(pedidas).toContain('Dente'), { timeout: 3000 })
    await waitFor(() => expect(document.querySelector('[data-secao-tirados]')).toBeNull(), { timeout: 3000 })
    expect(s.alteracoes().at(-1)).toMatchObject({ metodo: 'PATCH' })
  })

  it('a seção chega no meio da borrachada: ao soltar, some o traço inteiro, e não só o fim dele', async () => {
    let segurar = false
    let soltar: (() => void)[] = []
    const { s } = await montarQuadros([], { 'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } } }, { reslice: true })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (segurar && String(url).includes('estrutura-reslice')) await new Promise<void>((ok) => soltar.push(ok))
      return direto(url, init)
    }))
    criar()
    fireEvent.click(screen.getByRole('button', { name: /^Varinha/ }))
    segurar = true
    tracar('axial', [[25, 15]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    await waitFor(() => expect(soltar.length).toBeGreaterThan(0), { timeout: 2000 })
    fireEvent.click(screen.getByRole('button', { name: /^Pincel/ }))
    fireEvent.keyDown(document.body, { key: 'e' })
    const c = camadaDo('axial')
    fireEvent.pointerDown(c, { button: 0, pointerId: 1, ...nela(21, 20) })
    fireEvent.pointerMove(c, { pointerId: 1, ...nela(23, 20) })
    await act(async () => { soltar.forEach((f) => f()); soltar = []; await new Promise((ok) => setTimeout(ok, 50)) })
    fireEvent.pointerMove(c, { pointerId: 1, ...nela(38, 20) })
    fireEvent.pointerUp(c, { pointerId: 1 })
    const secao = () => document.querySelector('[data-camada-pintura="axial"] [data-secao]') as HTMLCanvasElement
    await waitFor(() => expect(secao().tagName).toBe('CANVAS'))
    const alfa = (x: number) => folha(secao()).pixels[(20 * L + x) * 4 + 3]
    await waitFor(() => expect(alfa(37)).toBe(0))
    expect(alfa(21)).toBe(0)
  })

  it('apagar a estrutura tira a seção dela dos dois quadros', async () => {
    let itens: unknown[] = [{ ...SEG, plano: 'axial', corte: 35 }]
    await montarQuadros([], { 'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }), 'GET /segmentacoes/ficha/1/estrutura-reslice?*': { corpo: {}, cabecalhos: { 'Content-Type': 'image/png' } }, 'DELETE /segmentacoes-pessoais/*': () => { itens = []; return { status: 204 } } }, { reslice: true })
    await waitFor(() => expect(document.querySelectorAll('[data-secao]')).toHaveLength(2), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: 'Apagar só deste corte' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar do corte?' }))
    await waitFor(() => expect(document.querySelectorAll('[data-secao]')).toHaveLength(0))
  })

  // RDX-156, teste do Luciano de 25/12: a lista demorou, e "+ Criar" pintou no Dente 45 antigo sem avisar
  const DO_EXAME = [35, 36, 37].map((corte, i) => ({ ...SEG, id: 60 + i, nome: 'Dente', dente: null, plano: 'axial', corte, pixels: 100 }))
  it('RDX-174: H esconde nos dois quadros, sem deixar pintar, e volta mesmo se o corte mudar com a tecla apertada', async () => {
    const { s } = await montarQuadros()
    criar()
    const escondidas = () => [...document.querySelectorAll<HTMLElement>('[data-tinta]')].map((e) => e.style.visibility)
    tecla('h')
    expect(escondidas()).toEqual(['hidden', 'hidden'])
    tracar('axial', [[25, 15]])
    await new Promise((ok) => setTimeout(ok, 50))
    expect(s.alteracoes()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
    await waitFor(() => expect(escondidas()).toEqual(['hidden', 'hidden']))
    fireEvent.keyUp(window, { key: 'h' })
    await waitFor(() => expect(escondidas()).toEqual(['', '']))
  })

  it('enquanto a lista não chega, "+ Criar" espera e diz por quê; depois, avisa que a estrutura já existe', async () => {
    let soltar = () => {}
    const espera = new Promise<void>((ok) => { soltar = ok })
    servidor([], { 'GET /reconstrucao/55/plano.png?*': { corpo: {} }, 'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: DO_EXAME } } })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/segmentacoes-pessoais/ficha/1')) await espera
      return direto(url, init)
    }))
    montarTela(<DoisQuadros />)
    const botao = await screen.findByRole('button', { name: /^\+ Criar/ })
    expect((botao as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Carregando as estruturas deste exame…')).toBeTruthy()
    await act(async () => { soltar() })
    expect(await screen.findByText(/"Dente" já existe neste exame, pintada em 3 cortes/)).toBeTruthy()
    const continuar = screen.getByRole('button', { name: 'Continuar "Dente"' }) as HTMLButtonElement
    await waitFor(() => expect(continuar.disabled).toBe(false))
    expect(screen.queryByText('Carregando as estruturas deste exame…')).toBeNull()
  })

  it('lista recusada nos quadros: "Tentar de novo" pede a dos dois, e o 1º traço volta a valer', async () => {
    let recusar = true
    const { s } = await montarQuadros([], { 'GET /segmentacoes-pessoais/ficha/1': () => (recusar ? { status: 429, corpo: { detail: 'Muitos pedidos.' } } : { corpo: { itens: [] } }) })
    expect((await screen.findByRole('alert')).textContent).toContain('Muitos pedidos.')
    recusar = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    criar()
    tracar('axial', [[25, 15]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'usar o sagital' }))
    expect(screen.queryByRole('alert')).toBeNull()
    tracar('sagital', [[25, 15]])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
  })

  it('apagar a estrutura inteira: um pedido só, dizendo quantos cortes; e dá para recuperar', async () => {
    let itens: unknown[] = DO_EXAME
    let apagadas: unknown[] = []
    const { s } = await montarQuadros([], {
      'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens } }),
      'DELETE /segmentacoes-pessoais/ficha/1/estrutura?*': () => {
        itens = []
        apagadas = [{ lote: 'abc', nome: 'Dente', cor: '#56b4e9', cortes: 3, apagada_em: '2026-12-25T12:00:00Z', guardada_ate: '2027-01-24T12:00:00Z' }]
        return { corpo: { nome: 'Dente', cortes: 3 } }
      },
      'GET /segmentacoes-pessoais/ficha/1/apagadas': () => ({ corpo: { itens: apagadas } }),
      'POST /segmentacoes-pessoais/ficha/1/apagadas/abc/recuperar': () => { itens = DO_EXAME; apagadas = []; return { corpo: { nome: 'Dente', cortes: 3 } } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continuar "Dente"' }))
    expect(screen.getByText('Pintando: Dente')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Apagar Dente de todos os cortes' }))
    expect(screen.getByText(/sai dos 3 cortes, nos três planos\. Dá para recuperar por até 30 dias/)).toBeTruthy()
    expect(s.alteracoes()).toHaveLength(0) // ainda falta confirmar
    fireEvent.click(screen.getByRole('button', { name: 'Apagar 3 cortes' }))
    expect(await screen.findByText('"Dente" apagada de 3 cortes.')).toBeTruthy()
    expect(s.alteracoes().map((a) => [a.metodo, a.caminho])).toEqual([['DELETE', '/segmentacoes-pessoais/ficha/1/estrutura?nome=Dente']])
    await waitFor(() => expect(screen.queryByText('3 cortes')).toBeNull())
    expect(screen.queryByText('Pintando: Dente')).toBeNull() // o proximo traco nao a cria de novo
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar Dente: 3 cortes' }))
    expect(await screen.findByText('"Dente" recuperada em 3 cortes.')).toBeTruthy()
    expect(await screen.findByText('3 cortes')).toBeTruthy()
    expect(screen.getByText('Nenhuma estrutura apagada para recuperar.')).toBeTruthy()
    expect(screen.getByTestId('painel').getAttribute('data-recuperada')).toBe('dente') // o Dente rapido rele os pontos (RDX-211)
  })

  it('RDX-211: a resposta de Recuperar se perdeu: o Dente rápido relê os pontos assim mesmo', async () => {
    const apagadas = [{ lote: 'abc', nome: 'Raiz', cor: '#56b4e9', cortes: 3, apagada_em: '2026-12-25T12:00:00Z', guardada_ate: '2027-01-24T12:00:00Z' }]
    await montarQuadros(DO_EXAME, { 'GET /segmentacoes-pessoais/ficha/1/apagadas': { corpo: { itens: apagadas } }, 'POST /segmentacoes-pessoais/ficha/1/apagadas/abc/recuperar': { status: 504, corpo: {} } })
    fireEvent.click(screen.getByRole('button', { name: /^Estruturas apagadas/ }))
    // RDX-235: com ate 200 na lista, a hora separa as de mesmo nome
    expect((await screen.findByText(/apagada em/)).textContent).toMatch(/^· 3 cortes, apagada em 25\/12\/(20)?26, \d{2}:00, e guardada até 24\/01\/(20)?27$/)
    fireEvent.click(await screen.findByRole('button', { name: 'Recuperar Raiz: 3 cortes' }))
    await waitFor(() => expect(screen.getByTestId('painel').getAttribute('data-recuperada')).toBe('raiz'))
  })

  // revisao do PR 734: o traco a caminho leva o desenho de antes, e apagaria o que foi recuperado
  it('recuperar com um traço a caminho: espera ele chegar, e ninguém pinta até o exame ser relido', async () => {
    const REFEITA = { ...DO_EXAME[0], id: 80 }
    const { s } = await montarQuadros([REFEITA], {
      'GET /segmentacoes-pessoais/ficha/1/apagadas': { corpo: { itens: [{ lote: 'abc', nome: 'Dente', cor: '#56b4e9', cortes: 3, apagada_em: '2026-12-25T12:00:00Z', guardada_ate: '2027-01-24T12:00:00Z' }] } },
      'PATCH /segmentacoes-pessoais/80': (p) => ({ corpo: { ...REFEITA, ...(p.corpo as object) } }),
      'POST /segmentacoes-pessoais/ficha/1/apagadas/abc/recuperar': { corpo: { nome: 'Dente', cortes: 3 } },
    })
    const presos = { PATCH: () => {}, recuperar: () => {} }
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const qual = init?.method === 'PATCH' ? 'PATCH' : String(url).endsWith('/recuperar') ? 'recuperar' : null
      const r = direto(url, init)
      if (qual) await new Promise<void>((ok) => { presos[qual] = ok })
      return r
    }))
    const feitos = () => s.alteracoes().map((a) => a.metodo)
    fireEvent.click(screen.getByRole('button', { name: 'Continuar "Dente"' }))
    fireEvent.click(screen.getByRole('button', { name: 'Estruturas apagadas' }))
    const recuperar = await screen.findByRole('button', { name: 'Recuperar Dente: 3 cortes' })
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(feitos()).toEqual(['PATCH']))
    fireEvent.click(recuperar)
    await pausa(400)
    expect(feitos()).toEqual(['PATCH']) // ainda espera
    await act(async () => { presos.PATCH() })
    await waitFor(() => expect(feitos()).toEqual(['PATCH', 'POST']))
    tracar('axial', [[60, 30], [70, 30]])
    tracar('sagital', [[60, 30], [70, 30]])
    expect(screen.getAllByText(/Aguarde: a estrutura está sendo apagada ou recuperada/).length).toBeGreaterThan(0)
    await act(async () => { presos.recuperar() })
    expect(await screen.findByText('"Dente" recuperada em 3 cortes.')).toBeTruthy()
    await pausa(400)
    expect(feitos()).toEqual(['PATCH', 'POST']) // o traco recusado nao foi depois
  })

  it('apagar a estrutura inteira falhou: diz o motivo, e ela continua', async () => {
    await montarQuadros(DO_EXAME, { 'DELETE /segmentacoes-pessoais/ficha/1/estrutura?*': { status: 500, corpo: { detail: 'Não deu.' } } })
    fireEvent.click(screen.getByRole('button', { name: 'Apagar Dente de todos os cortes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apagar 3 cortes' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Não deu.')
    await pausa()
    expect(screen.getByText('3 cortes')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Apagar 3 cortes' })).toBeTruthy() // da para tentar de novo
  })

  const folhaDoAxial = () => document.querySelector('[data-camada-pintura="axial"] canvas') as HTMLCanvasElement
  const avisoGeral = () => screen.queryByRole('alert', { name: 'Pintura não salva' })
  const escolherTipo = (tipo: string) => { fireEvent.change(screen.getByRole('combobox', { name: 'Tipo de estrutura' }), { target: { value: tipo } }); criar() }
  const pausa = (ms = 100) => act(async () => { await new Promise((ok) => setTimeout(ok, ms)) })
  const enviadas = (s: ReturnType<typeof servidor>) => s.alteracoes().map((a) => [(a.corpo as { nome?: string }).nome, (a.corpo as { mascara: string }).mascara])

  it.each([false, true])('recusada, e outra estrutura escolhida (pintada: %s): "Tentar de novo" manda o desenho guardado', async (pintaOutra) => {
    let recusar = true
    const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1': (p) => (recusar ? { status: 422, corpo: { detail: 'Limite.' } } : { corpo: { ...SEG, id: proximo++, ...(p.corpo as object) } }) })
    criar()
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(avisoGeral()).toBeTruthy())
    const dente = enviadas(s)[0]
    escolherTipo('lesao')
    await pausa()
    // ainda recusada: o desenho guardado nao pode ser trocado pelo da outra
    fireEvent.click(within(avisoGeral()!).getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(enviadas(s)).toEqual([dente, dente]))
    await waitFor(() => expect(avisoGeral()).toBeTruthy())
    recusar = false
    if (pintaOutra) {
      await pausa()
      tracar('axial', [[80, 40], [90, 40]])
      await waitFor(() => expect(enviadas(s)).toHaveLength(3))
      expect(enviadas(s)[2][0]).toBe('Lesão')
      await pausa()
    }
    fireEvent.click(within(avisoGeral()!).getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(enviadas(s).at(-1)).toEqual(dente))
    await waitFor(() => expect(avisoGeral()).toBeNull())
    expect(enviadas(s)).toHaveLength(pintaOutra ? 4 : 3)
  })

  it('recusada: voltar para ela traz o desenho; desfazer tira o aviso, e nada vazio é criado', async () => {
    const { s } = await montarQuadros([], { 'POST /segmentacoes-pessoais/ficha/1': { status: 422, corpo: { detail: 'Limite.' } } })
    criar()
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(avisoGeral()).toBeTruthy())
    const n = pintados(folhaDoAxial())
    escolherTipo('lesao')
    await waitFor(() => expect(pintados(folhaDoAxial())).toBe(0))
    escolherTipo('dente')
    await waitFor(() => expect(pintados(folhaDoAxial())).toBe(n))
    tracar('axial', [[80, 40], [90, 40]]) // de novo, com tudo
    await waitFor(() => expect(s.alteracoes()).toHaveLength(2))
    await waitFor(() => expect(avisoGeral()).toBeTruthy())
    fireEvent.click(within(avisoGeral()!).getByRole('button', { name: 'Descartar' }))
    fireEvent.click(within(avisoGeral()!).getAllByRole('button', { name: 'Descartar' })[0])
    await waitFor(() => expect(avisoGeral()).toBeNull())
    await pausa()
    tracar('axial', [[50, 20], [55, 20]])
    await waitFor(() => expect(avisoGeral()).toBeTruthy())
    await pausa()
    const antes = s.alteracoes().length
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(avisoGeral()).toBeNull())
    expect(s.alteracoes()).toHaveLength(antes)
  })

  it('trocar de estrutura para a conta das sementes: o resultado não vai para a outra', async () => {
    const contas: { responder?: (e: unknown) => void }[] = []
    vi.stubGlobal('Worker', class {
      responder?: (e: unknown) => void
      constructor() { contas.push(this) }
      set onmessage(f: (e: unknown) => void) { this.responder = f }
      postMessage() {}
      terminate() {}
      addEventListener(_t: string, f: (e: unknown) => void) { this.responder = f }
    })
    const { s } = await montarQuadros()
    criar()
    fireEvent.click(screen.getByRole('button', { name: /^Sementes/ }))
    tracar('axial', [[30, 20]])
    fireEvent.click(screen.getByRole('button', { name: /Fora/ }))
    tracar('axial', [[60, 40]])
    fireEvent.click(screen.getByRole('button', { name: /^Crescer/ }))
    expect(contas).toHaveLength(1)
    escolherTipo('lesao')
    await pausa()
    await act(async () => { contas[0].responder?.({ data: new Uint8Array(L * A).fill(1, 0, 77) }) })
    await pausa()
    expect(s.alteracoes()).toHaveLength(0)
    expect(screen.queryByText('Processando…')).toBeNull()
    expect(document.querySelectorAll('[data-camada-pintura="axial"] circle')).toHaveLength(2) // os pontos continuam
  })

  // ------------------------------------------------------------------ RDX-157
  describe('linha escudo', () => {
    interface Linha { nome: string; pontos: [number, number][]; sagital?: [number, number][] | null; coronal?: [number, number][] | null; corte_inicial: number; corte_final: number; ligada: boolean; cortes: number; linhas: number; colunas: number; atualizado_em: null }
    /** colunas 20 a 29 da imagem, de cima a baixo: metade do "dente" */
    const METADE: [number, number][] = [[0.2, 0], [0.3, 0], [0.3, 1], [0.2, 1]]
    const linha = (mais: Partial<Linha> = {}): Linha => ({ nome: 'Dente', pontos: METADE, corte_inicial: 0, corte_final: 39, ligada: true, cortes: 40, linhas: A, colunas: L, atualizado_em: null, ...mais })
    const clicarEm = (nome: string | RegExp) => fireEvent.click(screen.getByRole('button', { name: nome }))
    const BASE = '/segmentacoes/ficha/1'
    /** servidor das linhas (o de verdade tem teste proprio: test_linha_escudo.py) */
    function comLinhas(linhas: Linha[], extras: Record<string, Rota> = {}): Record<string, Rota> {
      return {
        [`GET ${BASE}/escudos?pessoal=true`]: () => ({ corpo: { itens: [...linhas] } }),
        [`PUT ${BASE}/escudo`]: (p) => {
          // como o servidor: o que nao veio fica como esta (RDX-211)
          const { pessoal: _p, ...dados } = p.corpo as Linha & { pessoal: boolean }
          const nova = linha({ ...(linhas.find((l) => l.nome === dados.nome) ?? { pontos: [[0, 0], [1, 0], [1, 1], [0, 1]] }), ...dados })
          linhas.splice(0, linhas.length, ...linhas.filter((l) => l.nome !== nova.nome), nova)
          return { corpo: nova }
        },
        ...Object.fromEntries(['Dente', 'Raiz'].map((nome) => [`DELETE ${BASE}/escudo?nome=${nome}&pessoal=true`, () => { linhas.splice(0); return { corpo: { nome } } }])),
        [`GET ${BASE}/escudo/fora?*`]: { corpo: { cortes: 0, pixels: 0 } },
        ...extras,
      }
    }
    const abrir = async (linhas: Linha[] = [], itens: unknown[] = [], extras: Record<string, Rota> = {}, props = {}) => {
      const { s } = await montarQuadros(itens, comLinhas(linhas, extras), props)
      if (itens.length === 0) criar()
      else clicarEm('Pintar Dente')
      return s
    }
    const doMetodo = (s: ReturnType<typeof servidor>, metodo: string) => s.alteracoes().filter((p) => p.metodo === metodo)
    const mascaras = (s: ReturnType<typeof servidor>) => s.alteracoes().map((p) => (p.corpo as { mascara?: string } | undefined)?.mascara).filter((m): m is string => !!m)
    /** as colunas pintadas na ultima mascara enviada */
    function colunas(mascara: string): number[] {
      const px = desenhos.get(mascara)!
      return [...new Set(Array.from({ length: L * A }, (_, i) => i).filter((i) => px[i * 4 + 3] > 0).map((i) => i % L))].sort((a, b) => a - b)
    }
    const JA_PINTADA = { ...SEG, id: 31, nome: 'Dente', dente: null, plano: 'axial', corte: 35 } // 10 x 10 no canto: fora da linha

    it('desenhar no axial grava a linha em frações da imagem, até o último corte, e a mostra', async () => {
      const s = await abrir()
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10]]) // so um clique
      expect(screen.getByText(/A linha ficou pequena demais/)).toBeTruthy()
      expect(s.alteracoes()).toHaveLength(0)
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
      expect(doMetodo(s, 'PUT')[0]).toMatchObject({ caminho: `${BASE}/escudo`, corpo: { nome: 'Dente', pessoal: true, pontos: [[0.2, 0.2], [0.4, 0.2], [0.4, 0.6], [0.2, 0.6]], ligada: true } })
      expect(await screen.findByText('Linha escudo salva.')).toBeTruthy()
      expect(document.querySelector('[data-linha-escudo="axial"] polygon')?.getAttribute('points')).toBe('20,10 40,10 40,30 20,30')
      expect(document.querySelectorAll('[data-linha-escudo="sagital"] rect').length).toBeGreaterThan(0)
      expect(doMetodo(s, 'POST')).toHaveLength(0) // desenhar a linha nao pinta
    })

    // RDX-205, pedido do Luciano: marcar a linha nos tres planos que estao na tela
    it('dá para começar pelo sagital e juntar o axial; o limite que vale aparece nos quadros, e o pincel obedece às duas', async () => {
      const s = await abrir()
      const planos = () => [...document.querySelectorAll('[data-escudo-plano]')].map((e) => e.getAttribute('data-desenhada'))
      clicarEm('Desenhar a linha')
      tracar('sagital', [[10, 5], [70, 5], [70, 25], [10, 25]])
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
      const [primeira] = doMetodo(s, 'PUT').map((p) => p.corpo as Linha)
      expect(primeira.sagital).toHaveLength(4)
      expect(Object.keys(primeira).sort()).toEqual(['ligada', 'nome', 'pessoal', 'sagital']) // so o plano desenhado
      await waitFor(() => expect(planos()).toEqual(['false', 'true', 'false']))
      expect(screen.queryByRole('button', { name: /^Apagar a linha do/ })).toBeNull() // e a unica: "Apagar a linha"
      for (const plano of ['axial', 'sagital']) expect(document.querySelectorAll(`[data-linha-escudo="${plano}"] path`).length, plano).toBeGreaterThan(0)

      clicarEm('Desenhar ou refazer uma linha')
      tracar('axial', [[20, 10], [40, 10], [40, 45], [20, 45]])
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(2))
      const segunda = doMetodo(s, 'PUT')[1].corpo as Linha
      expect([segunda.pontos.length, segunda.sagital]).toEqual([4, undefined])
      await waitFor(() => expect(planos()).toEqual(['true', 'true', 'false']))

      fireEvent.click(ferramenta('Pincel'))
      tracar('axial', [[30, 15], [80, 15]])
      await waitFor(() => expect(mascaras(s)).toHaveLength(1))
      const cs = colunas(mascaras(s)[0])
      expect([cs[0] >= 20, cs.at(-1)! <= 39, cs.length > 5]).toEqual([true, true, true])

      // tirar a do axial deixa a do sagital; tirar a ultima apaga o limite
      clicarEm('Apagar a linha do axial')
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(3))
      expect(doMetodo(s, 'PUT')[2].corpo).toEqual({ nome: 'Dente', pessoal: true, pontos: [[0, 0], [1, 0], [1, 1], [0, 1]] })
      await waitFor(() => expect(planos()).toEqual(['false', 'true', 'false']))
    })

    it('a linha do sagital que não foi salva fica no sagital, em laranja, e tentar de novo a grava sem mexer na do axial', async () => {
      let falhas = 1
      const linhas = [linha()]
      const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => { if (falhas-- > 0) return { status: 500, corpo: { detail: 'erro' } }; const { pessoal: _p, ...dados } = p.corpo as Linha & { pessoal: boolean }; const nova = linha({ ...linhas[0], ...dados }); linhas.splice(0, 1, nova); return { corpo: nova } } })
      clicarEm('Desenhar ou refazer uma linha')
      tracar('sagital', [[10, 5], [40, 5], [40, 25], [10, 25]])
      await waitFor(() => expect(document.querySelector('[data-linha-escudo="sagital"] [data-linha-nao-salva]')).toBeTruthy())
      expect(document.querySelector('[data-linha-escudo="axial"] [data-linha-nao-salva]')).toBeNull()
      await waitFor(() => expect((screen.getByRole('button', { name: 'Tentar de novo' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm('Tentar de novo')
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(2))
      expect(doMetodo(s, 'PUT')[1].corpo).toEqual(doMetodo(s, 'PUT')[0].corpo)
      expect(linhas[0].pontos).toEqual(METADE)
      await waitFor(() => expect(document.querySelector('[data-linha-nao-salva]')).toBeNull())
    })

    // RDX-211: a janela mandava os tres planos, e desfazia a linha desenhada noutra janela
    it('a linha desenhada noutra janela, noutro plano, continua ao desenhar nesta', async () => {
      const linhas = [linha()]
      await abrir(linhas)
      const outra: [number, number][] = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]]
      linhas.splice(0, 1, linha({ coronal: outra, corte_final: 35 })) // esta janela ainda nao sabe
      clicarEm('Desenhar ou refazer uma linha')
      tracar('sagital', [[10, 5], [70, 5], [70, 25], [10, 25]])
      await waitFor(() => expect(linhas[0].sagital).toHaveLength(4))
      expect(linhas[0]).toMatchObject({ pontos: METADE, coronal: outra, corte_final: 35 })
      await waitFor(() => expect(document.querySelector('[data-escudo-plano="coronal"]')?.getAttribute('data-desenhada')).toBe('true'))
    })

    it('série gravada em coronal: a lista e os botões usam o nome que o quadro mostra', async () => {
      await abrir([linha({ sagital: METADE })], [], {}, { mostra: { axial: 'coronal', sagital: 'sagital', coronal: 'axial' } })
      await waitFor(() => expect(document.querySelector('[data-escudo-plano="axial"]')?.textContent).toContain('coronal: desenhada'))
      expect(document.querySelector('[data-escudo-plano="coronal"]')?.textContent).toContain('axial: sem linha')
      expect(screen.getByRole('button', { name: 'Apagar a linha do coronal' })).toBeTruthy()
      expect(screen.getByRole('spinbutton', { name: 'Do corte coronal' })).toBeTruthy()
    })

    it('Esc e escolher uma ferramenta largam o desenho da linha', async () => {
      await abrir()
      for (const largar of [() => tecla('Escape'), () => fireEvent.click(ferramenta('Pincel'))]) {
        clicarEm('Desenhar a linha')
        expect(screen.getByText(/dê a volta na estrutura/)).toBeTruthy()
        largar()
        expect(screen.queryByText(/dê a volta na estrutura/)).toBeNull()
      }
    })

    const FERRAMENTAS: [string, () => void][] = [
      ['pincel', () => { fireEvent.click(ferramenta('Pincel')); tracar('axial', [[25, 20], [60, 20]]) }],
      ['pincel inteligente', () => { fireEvent.click(ferramenta('Inteligente')); tracar('axial', [[25, 20], [45, 20]]) }],
      ['varinha', () => { clicarEm(/^Varinha/); tracar('axial', [[25, 15]]) }],
      ['laço', () => { clicarEm(/^Laço/); tracar('axial', [[22, 5], [70, 5], [70, 40], [22, 40]]) }],
      ['pontos', () => { clicarEm(/^Pontos/); for (const p of [[22, 5], [70, 5], [70, 40], [22, 40]] as [number, number][]) tracar('axial', [p]); clicarEm(/^Preencher Enter/) }],
      ['sementes', () => { clicarEm(/^Sementes/); tracar('axial', [[25, 15]]); clicarEm(/Fora/); tracar('axial', [[5, 5]]); tracar('axial', [[90, 45]]); clicarEm(/^Crescer/) }],
    ]
    it.each(FERRAMENTAS)('%s não passa da linha', async (_, pintar) => {
      const s = await abrir([linha()])
      pintar()
      await waitFor(() => expect(mascaras(s).length).toBeGreaterThan(0))
      const cs = colunas(mascaras(s).at(-1)!)
      expect(cs.length).toBeGreaterThan(3)
      expect([cs[0] >= 20, cs.at(-1)! <= 29]).toEqual([true, true])
      cleanup()
      esquecerPendentesDaMemoria()
      // a mesma acao com a linha desligada passa: o que segurou foi a linha
      const livre = await abrir([linha({ ligada: false })])
      pintar()
      await waitFor(() => expect(mascaras(livre).length).toBeGreaterThan(0))
      expect(colunas(mascaras(livre).at(-1)!).at(-1)).toBeGreaterThan(29)
    })

    it('fora dos cortes da linha, e fora dela, nada é pintado, e a tela diz por quê', async () => {
      const s = await abrir([linha({ corte_final: 10 })]) // o corte aberto e o 36
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      expect(screen.getByText(/A linha escudo não vale neste corte/)).toBeTruthy()
      cleanup()
      const outro = await abrir([linha()])
      clicarEm(/^Varinha/)
      tracar('axial', [[42, 20]])
      expect(screen.getByText(/Aqui é fora da linha escudo/)).toBeTruthy()
      await new Promise((ok) => setTimeout(ok, 50))
      expect(mascaras(s).concat(mascaras(outro)).filter((m) => !m.endsWith('pixels=0') && colunas(m).some((c) => c < 20 || c > 29))).toEqual([])
    })

    it('o que já estava fora fica; a borracha o tira, e desfazer não o traz de volta', async () => {
      const s = await abrir([linha()], [JA_PINTADA])
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(mascaras(s)).toHaveLength(1))
      expect(colunas(mascaras(s)[0])).toEqual([...Array.from({ length: 10 }, (_, i) => i), ...Array.from({ length: 10 }, (_, i) => 20 + i)])
      await gravou()
      clicarEm(/Pintando/) // passa a apagar
      clicarEm(/^Laço/)
      tracar('axial', [[0, 0], [15, 0], [15, 15], [0, 15]])
      await waitFor(() => expect(mascaras(s)).toHaveLength(2))
      const depois = colunas(mascaras(s)[1])
      await gravou()
      tecla('z', { ctrlKey: true })
      expect(await screen.findByText('A linha escudo segurou o que passou dela.')).toBeTruthy()
      await waitFor(() => expect(mascaras(s)).toHaveLength(3))
      expect(colunas(mascaras(s)[2])).toEqual(depois)
    })

    it('propagar respeita a linha nos cortes vizinhos', async () => {
      const dente = Uint8ClampedArray.from({ length: L * A * 4 }, (_, i) => (i % 4 === 3 && noDente(((i - 3) / 4) % L, Math.floor((i - 3) / 4 / L)) ? 255 : 0))
      desenhos.set('data:dente', dente)
      const s = await abrir([linha()], [{ ...JA_PINTADA, mascara: 'data:dente' }])
      clicarEm(/Propagar/)
      await waitFor(() => expect(doMetodo(s, 'POST').length).toBeGreaterThanOrEqual(2))
      await screen.findByText(/Estrutura propagada/)
      for (const p of doMetodo(s, 'POST')) expect(colunas((p.corpo as { mascara: string }).mascara).every((c) => c >= 20 && c <= 29)).toBe(true)
    })

    it('semente em 3D: a prévia e o que é gravado param na linha e nos cortes dela', async () => {
      const s = await abrir([linha({ corte_inicial: 7, corte_final: 11, cortes: 20 })], [], { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => ({ corpo: { itens: (p.corpo as { cortes: unknown[] }).cortes.map((_, i) => ({ id: 100 + i, versao: 'v1', anterior: null })) } }) }, { volume: true })
      clicarEm(/^Sementes/)
      tracar('axial', [[25, 20]])
      clicarEm(/Fora \(0\)/)
      tracar('axial', [[5, 5]])
      tracar('axial', [[70, 40]])
      clicarEm('Crescer em 3D')
      expect(await screen.findByText(/^Prévia de “Dente” em 5 cortes/)).toBeTruthy()
      expect(screen.getByText(/A linha escudo segurou parte do crescimento/)).toBeTruthy()
      clicarEm('Aceitar')
      await waitFor(() => expect(doMetodo(s, 'POST')).toHaveLength(1))
      const { cortes } = doMetodo(s, 'POST')[0].corpo as { cortes: { corte: number; mascara: string }[] }
      expect(cortes.map((c) => c.corte)).toEqual([7, 8, 9, 10, 11])
      for (const c of cortes) expect(colunas(c.mascara).every((x) => x >= 20 && x <= 29)).toBe(true)
    })

    it('ao gravar, se já havia pintura fora, pergunta; só apaga com a confirmação, e relê o exame', async () => {
      const s = await abrir([], [JA_PINTADA], {
        [`GET ${BASE}/escudo/fora?*`]: { corpo: { cortes: 3, pixels: 120 } },
        [`POST ${BASE}/escudo/apagar-fora`]: { corpo: { cortes: 3, pixels: 120 } },
      })
      clicarEm('Contornar a pintura') // sem mouse: em volta do que esta pintado neste corte
      expect(await screen.findByText(/Já havia pintura fora da linha em 3 cortes \(120 pontos\)/)).toBeTruthy()
      const pontos = (doMetodo(s, 'PUT')[0].corpo as Linha).pontos
      expect([Math.max(...pontos.map((p) => p[0])) > 0.1, Math.max(...pontos.map((p) => p[1])) > 0.2]).toEqual([true, true]) // com folga
      expect(doMetodo(s, 'POST')).toHaveLength(0)
      const listas = () => s.pedidos.filter((p) => p.caminho === '/segmentacoes-pessoais/ficha/1' && p.metodo === 'GET').length
      const antes = listas()
      clicarEm('Apagar o que está fora')
      expect(await screen.findByText('Apagado o que estava fora em 3 cortes.')).toBeTruthy()
      expect(doMetodo(s, 'POST')).toMatchObject([{ caminho: `${BASE}/escudo/apagar-fora`, corpo: { nome: 'Dente', pessoal: true } }])
      await waitFor(() => expect(listas()).toBeGreaterThan(antes))
    })

    // RDX-236, pedido do Luciano: "o escudo deve ser ajustado arrastando os cantos". A imagem do teste e espelhada
    describe('ajustar arrastando', () => {
      const QUADRADO: [number, number][] = [[0.2, 0.2], [0.6, 0.2], [0.6, 0.9], [0.2, 0.9]]
      const alca = (plano: string, qual: string) => camadaDo(plano).parentElement!.querySelector(`[data-alca-do-escudo="${qual}"]`) as HTMLElement
      const naTela = (plano: string) => document.querySelector(`[data-linha-escudo="${plano}"] g:last-of-type`)?.firstElementChild
      const puxar = (el: HTMLElement, de: [number, number], ate: [number, number]) => {
        fireEvent.pointerDown(el, { button: 0, pointerId: 1, ...nela(...de) })
        fireEvent.pointerMove(el, { pointerId: 1, ...nela(...ate) })
      }

      it('o canto acompanha o mouse, e só grava ao soltar; o lado oposto não anda', async () => {
        const s = await abrir([linha({ pontos: QUADRADO })])
        await waitFor(() => expect(camadaDo('axial').parentElement!.querySelectorAll('[data-alca-do-escudo]')).toHaveLength(8))
        // espelhada: o canto da direita na tela e o do comeco da imagem
        expect(alca('axial', 'cimaDireita').getAttribute('aria-label')).toBe('Ajustar a linha escudo: canto de cima, à direita')
        puxar(alca('axial', 'cimaDireita'), [18, 8], [8, 3])
        expect(naTela('axial')?.getAttribute('points')).toBe('10,5 60,5 60,45 10,45')
        expect(ocupado.current).toBe(true) // o corte nao muda no meio
        expect(s.alteracoes()).toHaveLength(0)
        fireEvent.pointerUp(alca('axial', 'cimaDireita'), { pointerId: 1 })
        await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
        expect(doMetodo(s, 'PUT')[0].corpo).toEqual({ nome: 'Dente', pessoal: true, ligada: true, pontos: [[0.1, 0.1], [0.6, 0.1], [0.6, 0.9], [0.1, 0.9]] })
        expect(await screen.findByText('Linha escudo salva.')).toBeTruthy()
        expect(naTela('axial')?.getAttribute('points')).toBe('10,5 60,5 60,45 10,45')
        expect(ocupado.current).toBe(false)
      })

      it('no sagital, os lados de cima e de baixo mudam os cortes', async () => {
        const s = await abrir([linha({ pontos: QUADRADO, corte_inicial: 10, corte_final: 29 })])
        await waitFor(() => expect(alca('sagital', 'cima')).toBeTruthy())
        puxar(alca('sagital', 'cima'), [40, 10], [40, 5])
        fireEvent.pointerUp(alca('sagital', 'cima'), { pointerId: 1 })
        await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
        expect(doMetodo(s, 'PUT')[0].corpo).toEqual({ nome: 'Dente', pessoal: true, corte_final: 33 })
      })

      it('Esc no meio do arrasto, clique parado e toque interrompido não gravam nada', async () => {
        const s = await abrir([linha({ pontos: QUADRADO })])
        await waitFor(() => expect(alca('axial', 'cimaDireita')).toBeTruthy())
        const antes = naTela('axial')?.getAttribute('points')
        puxar(alca('axial', 'cimaDireita'), [18, 8], [8, 3])
        fireEvent.keyDown(document.body, { key: 'Escape' })
        expect(naTela('axial')?.getAttribute('points')).toBe(antes)
        expect(ocupado.current).toBe(false)
        fireEvent.pointerUp(alca('axial', 'cimaDireita'), { pointerId: 1 })
        puxar(alca('axial', 'direita'), [18, 20], [18, 20])
        fireEvent.pointerUp(alca('axial', 'direita'), { pointerId: 1 })
        puxar(alca('axial', 'direita'), [18, 20], [8, 20])
        fireEvent.pointerCancel(alca('axial', 'direita'), { pointerId: 1 })
        expect(naTela('axial')?.getAttribute('points')).toBe(antes)
        await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
        expect(s.alteracoes()).toHaveLength(0)
      })

      it('pelo teclado: as setas movem na direção da tela, Enter salva e Esc desiste', async () => {
        const s = await abrir([linha({ pontos: QUADRADO })])
        await waitFor(() => expect(alca('axial', 'direita')).toBeTruthy())
        const el = alca('axial', 'direita')
        act(() => el.focus())
        fireEvent.keyDown(el, { key: 'ArrowRight' })
        expect(naTela('axial')?.getAttribute('points')).toBe('19,10 60,10 60,45 19,45')
        fireEvent.keyDown(el, { key: 'Escape' })
        expect(naTela('axial')?.getAttribute('points')).toBe('20,10 60,10 60,45 20,45')
        fireEvent.keyDown(el, { key: 'ArrowRight', shiftKey: true })
        fireEvent.keyDown(el, { key: 'ArrowUp' }) // o lado nao anda para cima
        expect(s.alteracoes()).toHaveLength(0)
        fireEvent.keyDown(el, { key: 'Enter' })
        await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
        expect((doMetodo(s, 'PUT')[0].corpo as Linha).pontos).toEqual([[0.1, 0.2], [0.6, 0.2], [0.6, 0.9], [0.1, 0.9]])
      })

      it('com zoom, o lado levado para fora do quadro continua na mão, grava ao soltar e não prende o quadro', async () => {
        // a imagem 4 vezes maior que o quadro: o lado esquerdo do limite na tela 80, e o direito fora
        const grande = { origem: [-240, -40] as [number, number], x: [1600, 0] as [number, number], y: [0, 400] as [number, number] }
        const s = await abrir([linha({ pontos: QUADRADO })], [], {}, { encaixe: grande })
        await waitFor(() => expect(alca('axial', 'esquerda')).toBeTruthy())
        expect(alca('axial', 'direita')).toBeNull()
        fireEvent.pointerDown(alca('axial', 'esquerda'), { button: 0, pointerId: 1, clientX: 80, clientY: 100 })
        fireEvent.pointerMove(alca('axial', 'esquerda'), { pointerId: 1, clientX: -80, clientY: 100 })
        expect(alca('axial', 'esquerda')).toBeTruthy()
        fireEvent.pointerMove(alca('axial', 'esquerda'), { pointerId: 2, clientX: 200, clientY: 100 }) // outro dedo
        fireEvent.pointerUp(alca('axial', 'esquerda'), { pointerId: 1 })
        await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
        expect((doMetodo(s, 'PUT')[0].corpo as Linha).pontos[0]).toEqual([0.1, 0.2])
        expect(ocupado.current).toBe(false)
      })

      it.each([[24, 100, 8], [20, 100, 6], [24, -6, 6]])('RDX-241: limite com %i pontos de largura, e a imagem a %i da borda do quadro: %i quadradinhos, e nenhum cobre outro', async (pontos, borda, quantos) => {
        const x = pontos / 0.4 // a linha ocupa 0,4 da largura da imagem
        await abrir([linha({ pontos: QUADRADO })], [], {}, { encaixe: { origem: [borda, 20], x: [x, 0], y: [0, 160] } })
        const todas = () => Array.from(camadaDo('axial').parentElement!.querySelectorAll<HTMLElement>('[data-alca-do-escudo]'))
        await waitFor(() => expect(todas()).toHaveLength(quantos))
        const caixas = todas().map((a) => [parseFloat(a.style.left), parseFloat(a.style.top)])
        for (const [i, [ax, ay]] of caixas.entries()) for (const [bx, by] of caixas.slice(i + 1)) expect(Math.abs(ax - bx) >= 24 || Math.abs(ay - by) >= 24).toBe(true)
      })

      it('Esc desiste só do ajuste: os pontos já marcados na ferramenta Pontos ficam', async () => {
        await abrir([linha({ pontos: QUADRADO })])
        await waitFor(() => expect(alca('axial', 'cimaDireita')).toBeTruthy())
        fireEvent.click(ferramenta('Pontos'))
        for (const p of [[30, 15], [50, 15], [40, 30]] as [number, number][]) tracar('axial', [p])
        const marcados = () => document.querySelectorAll('[data-camada-pintura="axial"] circle').length
        expect(marcados()).toBe(3)
        puxar(alca('axial', 'cimaDireita'), [18, 8], [8, 3])
        fireEvent.keyDown(document.body, { key: 'Escape' })
        expect(marcados()).toBe(3)
        expect(ocupado.current).toBe(false)
      })

      it('movido pelas setas e trocado o corte antes de gravar: grava, e na mesma estrutura', async () => {
        const s = await abrir([linha({ pontos: QUADRADO })])
        await waitFor(() => expect(alca('axial', 'direita')).toBeTruthy())
        fireEvent.keyDown(alca('axial', 'direita'), { key: 'ArrowRight', shiftKey: true })
        expect(alca('axial', 'direita').parentElement!.textContent).toContain('Limite: 50 por 35 pontos da imagem')
        clicarEm('outro corte')
        await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
        expect(doMetodo(s, 'PUT')[0].corpo).toMatchObject({ nome: 'Dente', pontos: [[0.1, 0.2], [0.6, 0.2], [0.6, 0.9], [0.1, 0.9]] })
        expect(ocupado.current).toBe(false)
      })

      it('depois das setas, Tab sai do quadradinho, e o traço que começa mantém o corte preso', async () => {
        const s = await abrir([linha({ pontos: QUADRADO })])
        await waitFor(() => expect(alca('axial', 'direita')).toBeTruthy())
        fireEvent.click(ferramenta('Pincel'))
        const el = alca('axial', 'direita')
        act(() => el.focus())
        fireEvent.keyDown(el, { key: 'ArrowRight' })
        expect(fireEvent.keyDown(el, { key: 'Tab' })).toBe(true) // nao foi cancelado
        fireEvent.pointerDown(camadaDo('axial'), { button: 0, pointerId: 1, ...nela(40, 20) })
        act(() => el.blur())
        expect(ocupado.current).toBe(true)
        fireEvent.pointerUp(camadaDo('axial'), { pointerId: 1 })
        expect(ocupado.current).toBe(false)
        await waitFor(() => expect(doMetodo(s, 'PUT').length).toBe(1))
        await waitFor(() => expect(mascaras(s)).toHaveLength(1))
      })

      it('sem linha ligada, desenhando ou medindo não há cantos; a falha deixa a mudança para tentar de novo', async () => {
        const todas = () => document.querySelectorAll('[data-alca-do-escudo]').length
        let cair = true
        const linhas = [linha({ pontos: QUADRADO })]
        const base = comLinhas(linhas)
        const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => (cair ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : (base[`PUT ${BASE}/escudo`] as (q: typeof p) => { corpo: unknown })(p)) })
        await waitFor(() => expect(todas()).toBeGreaterThan(8))
        clicarEm('Desenhar ou refazer uma linha')
        expect(todas()).toBe(0)
        clicarEm('Cancelar o desenho')
        puxar(alca('axial', 'cimaDireita'), [18, 8], [8, 3])
        fireEvent.pointerUp(alca('axial', 'cimaDireita'), { pointerId: 1 })
        expect(await screen.findByText(/A linha desenhada não foi salva/)).toBeTruthy()
        cair = false
        await waitFor(() => expect((screen.getByRole('group', { name: 'Linha escudo não salva' }).querySelector('button') as HTMLButtonElement).disabled).toBe(false))
        fireEvent.click(screen.getByRole('group', { name: 'Linha escudo não salva' }).querySelector('button')!)
        await waitFor(() => expect(naTela('axial')?.getAttribute('points')).toBe('10,5 60,5 60,45 10,45'))
        await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Linha ligada' }) as HTMLInputElement).disabled).toBe(false))
        fireEvent.click(screen.getByRole('checkbox', { name: 'Linha ligada' }))
        await waitFor(() => expect(todas()).toBe(0))
        expect(doMetodo(s, 'PUT')).toHaveLength(3)
      })
    })

    it('cortes, ligar e desligar, e apagar a linha, só com o teclado', async () => {
      const usuario = userEvent.setup()
      const s = await abrir([linha()])
      clicarEm('Começa neste corte')
      await waitFor(() => expect(doMetodo(s, 'PUT').at(-1)?.corpo).toEqual({ nome: 'Dente', pessoal: true, corte_inicial: 35 })) // so o que mudou
      const ate = await screen.findByRole('spinbutton', { name: 'Até o corte (de 40)' })
      await waitFor(() => expect((ate as HTMLInputElement).disabled).toBe(false))
      await usuario.clear(ate)
      await usuario.type(ate, '38{Enter}')
      await waitFor(() => expect(doMetodo(s, 'PUT').at(-1)?.corpo).toEqual({ nome: 'Dente', pessoal: true, corte_final: 37 }))
      expect(doMetodo(s, 'PUT')).toHaveLength(2)
      await usuario.click(await screen.findByRole('checkbox', { name: 'Linha ligada' }))
      expect(await screen.findByText('Linha desligada: a pintura não tem limite.')).toBeTruthy()
      expect(document.querySelector('[data-linha-escudo="axial"] polygon')).toBeNull()
      clicarEm('Apagar a linha')
      expect(doMetodo(s, 'DELETE')).toHaveLength(0)
      clicarEm('Confirmar: apagar a linha')
      expect(await screen.findByText('Linha apagada. A pintura não mudou.')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Desenhar a linha' })).toBeTruthy()
    })

    it('o servidor recusou a linha: diz por quê, nada muda e a pintura volta a valer', async () => {
      const s = await abrir([], [], { [`PUT ${BASE}/escudo`]: { status: 422, corpo: { detail: 'Limite de 60 linhas escudo por tomografia.' } } })
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      expect((await screen.findByRole('alert')).textContent).toBe('Limite de 60 linhas escudo por tomografia.')
      expect(document.querySelector('[data-linha-escudo] polygon:not([data-linha-nao-salva])')).toBeNull()
      await waitFor(() => expect((screen.getByRole('button', { name: 'Desenhar a linha' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(mascaras(s)).toEqual(['data:image/png;pixels=400']))
    })

    // RDX-167: o desenho feito a mao se perdia, e o campo do corte ficava com o numero que nao valeu
    it('a linha não foi salva: o desenho fica na imagem, o exame é relido, e "Tentar de novo" manda o mesmo', async () => {
      let cair = true
      const linhas: Linha[] = []
      const base = comLinhas(linhas)
      const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => (cair ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : (base[`PUT ${BASE}/escudo`] as (q: typeof p) => { corpo: unknown })(p)) })
      const listas = () => s.pedidos.filter((p) => p.metodo === 'GET' && p.caminho === '/segmentacoes-pessoais/ficha/1').length
      const antes = listas()
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      expect(await screen.findByText(/^A linha desenhada não foi salva/)).toBeTruthy()
      await waitFor(() => expect(listas()).toBeGreaterThan(antes)) // a resposta pode ter se perdido depois de valer
      const espera = () => document.querySelector('[data-linha-escudo="axial"] [data-linha-nao-salva]')?.getAttribute('points')
      expect(espera()).toBe('20,10 40,10 40,30 20,30')
      expect(document.querySelector('[data-linha-escudo="sagital"] [data-linha-nao-salva]')).toBeNull()
      cair = false
      await waitFor(() => expect((screen.getByRole('button', { name: 'Tentar de novo' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm('Tentar de novo')
      expect(await screen.findByText('Linha escudo salva.')).toBeTruthy()
      expect(doMetodo(s, 'PUT')[1].corpo).toEqual(doMetodo(s, 'PUT')[0].corpo)
      expect(espera()).toBeUndefined()
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    })

    it('desistir do desenho que não foi salvo o tira da imagem', async () => {
      await abrir([], [], { [`PUT ${BASE}/escudo`]: { status: 503, corpo: { detail: 'Servidor ocupado.' } } })
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect((screen.getByRole('button', { name: 'Desistir' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm('Desistir')
      expect(document.querySelector('[data-linha-nao-salva]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Desistir' })).toBeNull()
    })

    // revisao do PR 778: o desenho saia com qualquer outro botao do painel, e a linha que vale sumia da imagem
    it('o desenho que não foi salvo espera, com a linha que vale à vista, enquanto a pessoa usa o resto do painel', async () => {
      const linhas = [linha()]
      const base = comLinhas(linhas)
      const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => ((p.corpo as Partial<Linha>).pontos?.[0][0] === 0.4 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : (base[`PUT ${BASE}/escudo`] as (q: typeof p) => { corpo: unknown })(p)) })
      clicarEm('Desenhar ou refazer uma linha')
      tracar('axial', [[40, 10], [60, 10], [60, 30], [40, 30]])
      await screen.findByText(/^A linha desenhada não foi salva/)
      const esperando = () => [!!document.querySelector('[data-linha-nao-salva]'), !!screen.queryByRole('button', { name: 'Tentar de novo' })]
      const livre = () => waitFor(() => expect((screen.getByRole('button', { name: 'Ver o que está fora' }) as HTMLButtonElement).disabled).toBe(false))
      await livre()
      expect(document.querySelector('[data-linha-escudo="axial"] polygon:not([data-linha-nao-salva])')).toBeTruthy()
      clicarEm('Ver o que está fora')
      await screen.findByText('Nenhuma pintura fora da linha.')
      expect(esperando()).toEqual([true, true])
      fireEvent.click(screen.getByRole('checkbox', { name: 'Linha ligada' }))
      await screen.findByText('Linha desligada: a pintura não tem limite.')
      expect(esperando()).toEqual([true, true])
      await livre()
      clicarEm('Apagar a linha')
      clicarEm('Confirmar: apagar a linha')
      await screen.findByText('Linha apagada. A pintura não mudou.')
      expect(esperando()).toEqual([false, false])
      expect(doMetodo(s, 'PUT')).toHaveLength(2)
    })

    it('a resposta se perdeu, mas a linha foi gravada: a lista relida resolve, sem pedir de novo', async () => {
      const linhas: Linha[] = []
      const base = comLinhas(linhas)
      const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => { (base[`PUT ${BASE}/escudo`] as (q: typeof p) => unknown)(p); return { status: 504, corpo: {} } } })
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect(document.querySelector('[data-linha-escudo="axial"] polygon:not([data-linha-nao-salva])')).toBeTruthy())
      await waitFor(() => expect(document.querySelector('[data-linha-nao-salva]')).toBeNull())
      expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
      expect(doMetodo(s, 'PUT')).toHaveLength(1)
    })

    it('o corte final não foi salvo: o campo volta ao que vale, e "Tentar de novo" manda o pedido', async () => {
      let cair = true
      const linhas = [linha()]
      const base = comLinhas(linhas)
      const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => (cair ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : (base[`PUT ${BASE}/escudo`] as (q: typeof p) => { corpo: unknown })(p)) })
      const ate = () => screen.getByRole('spinbutton', { name: 'Até o corte (de 40)' }) as HTMLInputElement
      fireEvent.change(ate(), { target: { value: '38' } })
      fireEvent.blur(ate())
      expect(await screen.findByText(/^A mudança na linha não foi salva/)).toBeTruthy()
      expect(ate().value).toBe('40')
      cair = false
      await waitFor(() => expect((screen.getByRole('button', { name: 'Tentar de novo' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm('Tentar de novo')
      await waitFor(() => expect(ate().value).toBe('38'))
      expect(doMetodo(s, 'PUT').at(-1)?.corpo).toMatchObject({ corte_final: 37 })
    })

    // 2a revisao do PR 778: "Tentar de novo" do desenho voltava o corte que ja tinha sido trocado
    it('duas falhas seguidas voltam o campo; e o desenho que espera não desfaz o corte salvo depois', async () => {
      let cair = true
      const linhas = [linha()]
      const base = comLinhas(linhas)
      const s = await abrir(linhas, [], { [`PUT ${BASE}/escudo`]: (p) => (cair ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : (base[`PUT ${BASE}/escudo`] as (q: typeof p) => { corpo: unknown })(p)) })
      const ate = () => screen.getByRole('spinbutton', { name: 'Até o corte (de 40)' }) as HTMLInputElement
      const livre = () => waitFor(() => expect(ate().disabled).toBe(false))
      const pedir = async (n: string) => { const antes = doMetodo(s, 'PUT').length; fireEvent.change(ate(), { target: { value: n } }); fireEvent.blur(ate()); await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(antes + 1)); await livre() }
      clicarEm('Desenhar ou refazer uma linha')
      tracar('axial', [[40, 10], [60, 10], [60, 30], [40, 30]])
      await screen.findByText(/^A linha desenhada não foi salva/)
      await livre()
      for (const n of ['38', '37']) { await pedir(n); expect(ate().value).toBe('40') }
      cair = false
      await pedir('35')
      await waitFor(() => expect(ate().value).toBe('35'))
      expect(document.querySelector('[data-linha-nao-salva]')).toBeTruthy()
      clicarEm('Tentar de novo')
      await waitFor(() => expect(document.querySelector('[data-linha-nao-salva]')).toBeNull())
      expect(linhas[0]).toMatchObject({ corte_final: 34, pontos: [[0.4, 0.2], [0.6, 0.2], [0.6, 0.6], [0.4, 0.6]] })
    })

    it('trocar o nome leva o desenho que não foi salvo', async () => {
      await abrir([], [JA_PINTADA], { [`PUT ${BASE}/escudo`]: { status: 503, corpo: { detail: 'Servidor ocupado.' } }, 'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': { corpo: { nome: 'Raiz', cortes: 1 } } })
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect((screen.getByRole('button', { name: 'Tentar de novo' }) as HTMLButtonElement).disabled).toBe(false))
      clicarEm('Trocar o nome de Dente')
      const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente' })
      fireEvent.change(campo, { target: { value: 'Raiz' } })
      fireEvent.submit(campo)
      expect(await screen.findByText('Pintando: Raiz')).toBeTruthy()
      expect(document.querySelector('[data-linha-nao-salva]')).toBeTruthy()
    })

    // ---- achados da revisao do PR 744
    const fora = (m: string) => (desenhos.has(m) ? colunas(m).filter((c) => c < 20 || c > 29) : [])
    /** como o servidor de verdade: recusa ponto novo fora da linha; `havia` = colunas ja pintadas fora */
    const conferente = (linhas: Linha[], havia: number[] = []): Rota => (p) => {
      const m = (p.corpo as { mascara?: string }).mascara
      if (m && linhas.some((l) => l.ligada) && fora(m).some((c) => !havia.includes(c))) return { status: 422, corpo: { detail: 'Nada foi gravado: a pintura passa da linha escudo.' } }
      return { corpo: { ...SEG, id: p.metodo === 'POST' ? proximo++ : 31, nome: 'Dente', dente: null, plano: 'axial', corte: 35, ...(p.corpo as object) } }
    }
    const CANTO = Array.from({ length: 10 }, (_, i) => i) // o que JA_PINTADA ocupa
    const poligono = () => document.querySelector('[data-linha-escudo="axial"] polygon')

    it('a lista de linhas pedida antes de gravar, e que chega depois, não apaga a linha da tela', async () => {
      const s = await abrir()
      const direto = globalThis.fetch
      const [solta, abertos] = [{ put: () => {}, lista: () => {} }, { listas: 0 }]
      const put = new Promise<void>((ok) => { solta.put = ok })
      const lista = new Promise<void>((ok) => { solta.lista = ok })
      vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') await put
        const r = await direto(url, init)
        // a do 2o quadro, a ultima a terminar, espera: a resposta das linhas (vazia) ja veio
        if (/segmentacoes-pessoais\/ficha\/1$/.test(String(url)) && (abertos.listas += 1) === 2) await lista
        return r
      }))
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 0], [30, 0], [30, 49], [20, 49]])
      clicarEm('outro corte') // os quadros abrem outro corte enquanto a linha grava
      await waitFor(() => expect(abertos.listas).toBe(2))
      await act(async () => solta.put())
      await waitFor(() => expect(poligono()).toBeTruthy())
      await act(async () => solta.lista())
      await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull())
      await new Promise((ok) => setTimeout(ok, 100))
      expect(poligono()).toBeTruthy()
      expect(doMetodo(s, 'PUT')).toHaveLength(1)
    })

    it('linha desenhada em outra aba: o traço recusado volta sem o que passou dela, e a pintura segue', async () => {
      const linhas: Linha[] = []
      const s = await abrir(linhas, [JA_PINTADA], { 'PATCH /segmentacoes-pessoais/*': conferente(linhas, CANTO) })
      linhas.push(linha()) // a outra aba
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(mascaras(s).length).toBeGreaterThanOrEqual(2))
      expect(fora(mascaras(s)[0])).not.toEqual(CANTO) // o 1o passou, e foi recusado
      expect(fora(mascaras(s)[1])).toEqual(CANTO) // o que ja estava la continua
      expect(await screen.findByText('A linha escudo segurou o que passou dela.')).toBeTruthy()
      expect(poligono()).toBeTruthy()
      await gravou()
      const n = mascaras(s).length
      fireEvent.click(ferramenta('Pincel'))
      tracar('axial', [[25, 40], [26, 40]])
      await waitFor(() => expect(mascaras(s).length).toBeGreaterThan(n))
      await gravou()
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('o mesmo com o 1º traço do corte, que ainda ia criar a estrutura', async () => {
      const linhas: Linha[] = []
      const s = await abrir(linhas, [], { 'POST /segmentacoes-pessoais/ficha/1': conferente(linhas) })
      linhas.push(linha())
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(doMetodo(s, 'POST')).toHaveLength(2))
      expect([fora(mascaras(s)[0]).length > 0, fora(mascaras(s)[1])]).toEqual([true, []])
      expect(await screen.findByText('A linha escudo segurou o que passou dela.')).toBeTruthy()
    })

    it('página recarregada com um traço que a linha não aceita: volta sem o que passou, e não fica preso', async () => {
      const linhas = [linha()]
      const extras = { 'PATCH /segmentacoes-pessoais/*': conferente(linhas, CANTO) }
      const antes = await abrir([], [JA_PINTADA], extras) // sem a lista de linhas
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(mascaras(antes).length).toBeGreaterThan(0))
      await new Promise((ok) => setTimeout(ok, 50))
      expect(Object.keys(localStorage).filter((c) => c.includes('pintura')).length).toBe(1)
      cleanup()
      esquecerPendentesDaMemoria()
      const s = await abrir(linhas, [JA_PINTADA], extras)
      await waitFor(() => expect(mascaras(s)).toHaveLength(1))
      expect(fora(mascaras(s)[0])).toEqual(CANTO)
      await gravou()
      await waitFor(() => expect(Object.keys(localStorage).filter((c) => c.includes('pintura'))).toEqual([])) // nem pergunta depois
      fireEvent.click(await screen.findByRole('checkbox', { name: 'Linha ligada' }))
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
    })

    it.each([['Esc', () => tecla('Escape')], ['toque interrompido', () => fireEvent.pointerCancel(camadaDo('axial'), { pointerId: 1 })]])('%s com o botão apertado: a linha de antes fica', async (_, parar) => {
      const s = await abrir([linha()])
      clicarEm('Desenhar ou refazer uma linha')
      const c = camadaDo('axial')
      fireEvent.pointerDown(c, { button: 0, pointerId: 1, ...nela(20, 10) })
      for (const p of [[40, 10], [40, 30]] as [number, number][]) fireEvent.pointerMove(c, { pointerId: 1, ...nela(...p) })
      expect(document.querySelector('[data-linha-escudo="axial"] polyline')).toBeTruthy()
      parar()
      expect(document.querySelector('[data-linha-escudo="axial"] polyline')).toBeNull()
      fireEvent.pointerUp(c, { pointerId: 1 })
      await new Promise((ok) => setTimeout(ok, 50))
      expect(doMetodo(s, 'PUT')).toHaveLength(0)
      expect(poligono()).toBeTruthy()
    })

    it('a linha de uma estrutura não vale para outra', async () => {
      const s = await abrir([linha({ nome: 'Raiz', pontos: [[0.6, 0], [0.7, 0], [0.7, 1], [0.6, 1]] }), linha({ nome: 'Canal' })])
      expect(poligono()).toBeNull()
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(mascaras(s)).toEqual(['data:image/png;pixels=400']))
    })

    it('trocar o nome leva a linha', async () => {
      const usuario = userEvent.setup()
      const [linhas, itens] = [[linha()], [{ ...JA_PINTADA }]]
      const s = await abrir(linhas, itens, { 'PUT /segmentacoes-pessoais/ficha/1/estrutura-nome': () => { linhas[0].nome = itens[0].nome = 'Raiz'; return { corpo: { nome: 'Raiz', cortes: 1 } } } })
      clicarEm('Trocar o nome de Dente')
      const campo = screen.getByRole('textbox', { name: 'Novo nome de Dente' })
      await usuario.clear(campo)
      await usuario.type(campo, 'Raiz{Enter}')
      expect(await screen.findByText('Pintando: Raiz')).toBeTruthy()
      expect(poligono()).toBeTruthy()
      expect(s.alteracoes().at(-1)?.caminho).toBe('/segmentacoes-pessoais/ficha/1/estrutura-nome')
    })

    /** pintura que enche as colunas 20 a 29, com um buraco no meio e um dente na borda */
    function desenhar(endereco: string, dentro: (x: number, y: number) => boolean) {
      desenhos.set(endereco, Uint8ClampedArray.from({ length: L * A * 4 }, (_, i) => (i % 4 === 3 && dentro(((i - 3) / 4) % L, Math.floor((i - 3) / 4 / L)) ? 255 : 0)))
      return endereco
    }
    it('preencher buracos e suavizar param na linha', async () => {
      // anel que passa por fora da linha (ja estava la): o miolo de fora nao pode ser preenchido
      const anel = desenhar('data:anel', (x, y) => x >= 22 && x <= 48 && y >= 10 && y <= 40 && !(x >= 25 && x <= 45 && y >= 13 && y <= 37))
      // pente fino fora da linha: suavizar ligaria os dentes
      const pente = desenhar('data:pente', (x, y) => y >= 10 && y <= 40 && x >= 22 && x <= 50 && x % 3 !== 0)
      for (const [mascara, botao] of [[anel, 'Preencher buracos'], [pente, 'Suavizar bordas']]) {
        const s = await abrir([linha()], [{ ...JA_PINTADA, mascara }])
        clicarEm(botao)
        await waitFor(() => expect(mascaras(s)).toHaveLength(1))
        const [antes, depois] = [desenhos.get(mascara)!, desenhos.get(mascaras(s)[0])!]
        let [novosDentro, novosFora] = [0, 0]
        for (let i = 0; i < L * A; i++) if (depois[i * 4 + 3] && !antes[i * 4 + 3]) { if (i % L >= 20 && i % L <= 29) novosDentro++; else novosFora++ }
        expect([novosDentro > 0, novosFora], botao).toEqual([true, 0])
        cleanup()
        esquecerPendentesDaMemoria()
        localStorage.clear()
      }
    })

    it('voltar a uma versão anterior e mexer na tolerância param na linha', async () => {
      const versao = desenhar('data:versao', noDente)
      const s = await abrir([linha()], [JA_PINTADA], { 'GET /segmentacoes-pessoais/31/versoes': { corpo: { itens: [{ id: 1, salva_em: '2026-12-26T12:00:00Z', pixels: 400, mascara: versao }] } } })
      clicarEm(/^Versões anteriores/)
      fireEvent.click(await screen.findByRole('button', { name: /^Voltar à versão de/ }))
      await waitFor(() => expect(mascaras(s)).toHaveLength(1))
      expect(colunas(mascaras(s)[0])).toEqual(Array.from({ length: 10 }, (_, i) => 20 + i))
      await gravou()
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(screen.getByText('✓')).toBeTruthy())
      fireEvent.change(screen.getByRole('slider', { name: /Tolerância/ }), { target: { value: '70' } }) // agora pega a aureola
      await waitFor(() => expect(colunas(mascaras(s).at(-1)!).length).toBeGreaterThan(0))
      await gravou()
      const ultima = desenhos.get(mascaras(s).at(-1)!)!
      expect(fora(mascaras(s).at(-1)!)).toEqual([])
      expect(ultima[(7 * L + 25) * 4 + 3]).toBe(255) // a aureola, dentro da linha, entrou
    })

    it('RDX-167: passou o corte enquanto a linha cortava o rascunho: o aviso aparece assim mesmo', async () => {
      const linhas = [linha()]
      const extras = { 'PATCH /segmentacoes-pessoais/*': conferente(linhas, CANTO) }
      const antes = await abrir([], [JA_PINTADA], extras)
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      await waitFor(() => expect(mascaras(antes).length).toBeGreaterThan(0))
      await new Promise((ok) => setTimeout(ok, 50))
      cleanup()
      esquecerPendentesDaMemoria()
      // o rascunho cortado e guardado no navegador: nessa hora, os quadros vao para outro corte
      const guardar = Storage.prototype.setItem
      let trocou = false
      const espia = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, c: string, v: string) {
        guardar.call(this, c, v)
        if (trocou || !c.includes('pintura-pendente')) return
        trocou = true
        fireEvent.click(screen.getByRole('button', { name: 'outro corte' }))
      })
      try {
        await montarQuadros([JA_PINTADA], comLinhas(linhas, extras))
        expect(trocou).toBe(true)
        expect(await screen.findByText('A linha escudo segurou o que passou dela.')).toBeTruthy()
      } finally {
        espia.mockRestore()
      }
    })

    it('gravar a linha espera o traço que está a caminho', async () => {
      const s = await abrir([linha()], [JA_PINTADA])
      const direto = globalThis.fetch
      let soltar = () => {}
      const espera = new Promise<void>((ok) => { soltar = ok })
      vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'PATCH') await espera; return direto(url, init) }))
      clicarEm(/^Varinha/)
      tracar('axial', [[25, 15]])
      fireEvent.click(screen.getByRole('checkbox', { name: 'Linha ligada' }))
      await new Promise((ok) => setTimeout(ok, 500))
      expect(doMetodo(s, 'PUT')).toHaveLength(0)
      await act(async () => soltar())
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
      expect(s.alteracoes().map((p) => p.metodo)).toEqual(['PATCH', 'PUT'])
    })

    it('mudou a linha: a prévia da semente em 3D sai', async () => {
      await abrir([linha({ cortes: 20, corte_final: 19 })], [], {}, { volume: true })
      clicarEm(/^Sementes/)
      tracar('axial', [[25, 20]])
      clicarEm(/Fora \(0\)/)
      tracar('axial', [[5, 5]])
      clicarEm('Crescer em 3D')
      expect(await screen.findByText(/^Prévia de “Dente”/)).toBeTruthy()
      fireEvent.click(screen.getByRole('checkbox', { name: 'Linha ligada' }))
      await waitFor(() => expect(screen.queryByText(/^Prévia de “Dente”/)).toBeNull())
    })

    it('corte além do fim do exame vira o último; e propagar diz quando a linha segurou tudo', async () => {
      const s = await abrir([linha({ corte_final: 35, corte_inicial: 35 })], [JA_PINTADA])
      clicarEm(/Propagar/)
      expect(await screen.findByText(/A linha escudo segurou a propagação/)).toBeTruthy()
      expect(doMetodo(s, 'POST')).toHaveLength(0)
      const ate = screen.getByRole('spinbutton', { name: 'Até o corte (de 40)' }) as HTMLInputElement
      fireEvent.change(ate, { target: { value: '999' } })
      fireEvent.blur(ate)
      await waitFor(() => expect(doMetodo(s, 'PUT').at(-1)?.corpo).toMatchObject({ corte_final: 39 }))
      expect((screen.getByRole('spinbutton', { name: 'Até o corte (de 40)' }) as HTMLInputElement).value).toBe('40')
    })

    it('linha de estrutura ainda sem pintura aparece na lista, para poder ser apagada', async () => {
      const s = await abrir([linha({ nome: 'Raiz' })])
      clicarEm('Apagar a linha escudo de Raiz')
      expect(doMetodo(s, 'DELETE')).toHaveLength(0)
      clicarEm('Confirmar: apagar a linha')
      await waitFor(() => expect(doMetodo(s, 'DELETE').map((p) => p.caminho)).toEqual([`${BASE}/escudo?nome=Raiz&pessoal=true`]))
      await waitFor(() => expect(screen.queryByText('sem tinta, só a linha escudo')).toBeNull())
    })
    // Revisao do PR 796
    it('RDX-217: a linha já foi apagada noutra aba: mostra o erro e relê a lista, mesmo sem estrutura escolhida', async () => {
      const linhas = [linha({ nome: 'Raiz' })]
      await montarQuadros([], comLinhas(linhas, { [`DELETE ${BASE}/escudo?nome=Raiz&pessoal=true`]: () => { linhas.splice(0); return { status: 404, corpo: { detail: 'Linha não encontrada.' } } } }))
      await waitFor(() => expect(document.querySelector('[data-so-com-linha]')).toBeTruthy())
      clicarEm('Apagar a linha escudo de Raiz')
      clicarEm('Confirmar: apagar a linha')
      await waitFor(() => expect(document.querySelector('[data-so-com-linha]')).toBeNull())
    })
    // RDX-218, teste do Luciano na v214: ao voltar a aba, o clique se perdia, e o traco virava tinta
    it('RDX-218: "Desenhar a linha" durante a releitura do exame vale, e o traço vira linha, e não tinta', async () => {
      const s = await abrir()
      let soltar = () => {}
      const direto = globalThis.fetch
      const espera = new Promise<void>((ok) => { soltar = ok })
      vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => { if (!init?.method || init.method === 'GET') await espera; return direto(url, init) }))
      act(() => conferirExameDeNovo())
      expect((screen.getByRole('button', { name: 'Contornar a pintura' }) as HTMLButtonElement).disabled).toBe(true) // esta relendo
      clicarEm('Desenhar a linha')
      expect(screen.getByRole('button', { name: 'Cancelar o desenho' })).toBeTruthy()
      await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 50)) })
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
      expect(doMetodo(s, 'POST')).toHaveLength(0)
    })
    it('RDX-218: a linha desenhada antes de a releitura acabar também é gravada, e continua na tela depois dela', async () => {
      const s = await abrir()
      act(() => conferirExameDeNovo())
      clicarEm('Desenhar a linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
      expect(await screen.findByText('Linha escudo salva.')).toBeTruthy()
      await act(async () => { await new Promise((ok) => setTimeout(ok, 100)) })
      expect(document.querySelector('[data-linha-escudo="axial"] polygon')).toBeTruthy()
      expect(doMetodo(s, 'POST')).toHaveLength(0)
    })
    // RDX-232, teste do Luciano na v215: depois do F5, "O Dente rapido precisa do numero do dente"
    it('RDX-232: estrutura de nome livre, só com linha: depois de recarregar, o número do dente vem da linha', async () => {
      const { s } = await montarQuadros([], comLinhas([linha({ nome: 'Teste molar', dente: 46 })]))
      fireEvent.click(await screen.findByRole('button', { name: 'Pintar Teste molar' }))
      tracar('axial', [[25, 15], [30, 15]])
      await waitFor(() => expect(doMetodo(s, 'POST')).toHaveLength(1))
      expect(doMetodo(s, 'POST')[0].corpo).toMatchObject({ nome: 'Teste molar', dente: 46 })
    })
    it.each(['', '21'])('RDX-297: "Criar" com o nome de uma que só tem linha usa o número da linha, com "%s" no seletor', async (seletor) => {
      const { s } = await montarQuadros([], comLinhas([linha({ nome: 'Teste molar', dente: 46 })]))
      await screen.findByRole('button', { name: 'Pintar Teste molar' })
      fireEvent.change(screen.getByRole('combobox', { name: 'Dente (FDI)' }), { target: { value: seletor } })
      fireEvent.change(screen.getByRole('textbox', { name: 'Nome (opcional)' }), { target: { value: 'teste molar' } })
      fireEvent.click(screen.getByRole('button', { name: /^\+ Criar/ }))
      tracar('axial', [[25, 15], [30, 15]])
      await waitFor(() => expect(doMetodo(s, 'POST')).toHaveLength(1))
      expect(doMetodo(s, 'POST')[0].corpo).toMatchObject({ dente: 46 })
    })
    it('RDX-232: a linha desenhada leva o número do dente da estrutura escolhida', async () => {
      const { s } = await montarQuadros([], comLinhas([linha({ nome: 'Teste molar', dente: 46 })]))
      fireEvent.click(await screen.findByRole('button', { name: 'Pintar Teste molar' }))
      clicarEm('Desenhar ou refazer uma linha')
      tracar('axial', [[20, 10], [40, 10], [40, 30], [20, 30]])
      await waitFor(() => expect(doMetodo(s, 'PUT')).toHaveLength(1))
      expect(doMetodo(s, 'PUT')[0].corpo).toMatchObject({ nome: 'Teste molar', dente: 46 })
    })
    // RDX-217, teste do Luciano na v214: criada noutra aba so com a linha, ela nao estava em "Estruturas desta tomografia"
    it('RDX-217: estrutura só com linha está na lista, mesmo sem nenhuma escolhida, e "Pintar" a escolhe com o dente do nome', async () => {
      const { s } = await montarQuadros([], comLinhas([linha({ nome: 'Dente 46' })]))
      const lista = await screen.findByRole('region', { name: 'Estruturas desta tomografia' })
      await waitFor(() => expect(within(lista).getByText('Dente 46')).toBeTruthy())
      expect(within(lista).getByText('sem tinta, só a linha escudo')).toBeTruthy()
      fireEvent.click(within(lista).getByRole('button', { name: 'Pintar Dente 46' }))
      await waitFor(() => expect(document.querySelector('[data-estrutura-ativa]')!.textContent).toContain('Dente 46'))
      expect(within(lista).queryByRole('button', { name: 'Pintar Dente 46' })).toBeNull() // ja e a escolhida
      tracar('axial', [[25, 15], [30, 15]])
      await waitFor(() => expect(doMetodo(s, 'POST')).toHaveLength(1))
      expect(doMetodo(s, 'POST')[0].corpo).toMatchObject({ nome: 'Dente 46', dente: 46 })
      await waitFor(() => expect(document.querySelector('[data-so-com-linha]')).toBeNull()) // com tinta, e uma linha comum
      expect(within(lista).getAllByText('Dente 46')).toHaveLength(1)
    })
  })
})
