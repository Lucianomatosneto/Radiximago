// @vitest-environment jsdom
//
// COMPONENTE "Curadoria por voz" (Fase 2, 13/11/2026):
// frontend/src/components/curadoria/PainelVoz.tsx - o microfone da Curadoria.
// Dois jeitos de usar:
// - gravar e parar (painel flutuante, Alt+V): grava um trecho, manda ao
//   servidor de transcricao e preenche a ficha;
// - escuta continua (coluna da ficha, tecla espaco): o microfone fica aberto
//   e cada fala vai para o item aceso.
//
// SIMULADO (o navegador de teste nao tem microfone nem som):
// - o microfone (navigator.mediaDevices.getUserMedia) e o gravador
//   (MediaRecorder): o "audio" e um pedaco de texto qualquer;
// - a escuta continua (lib/escutaContinua.ts), que mede o volume do som
//   para separar as falas: aqui o teste entrega o trecho na mao;
// - o "interpretador" das falas (lib/vozCuradoria.ts, regras proprias):
//   aqui cada frase de teste tem uma resposta fixa. O componente e o que
//   esta sob teste: o que ele faz com cada resposta (preencher, perguntar,
//   comandos, mudar de item).
// FICA DE FORA (so com microfone real, no Playwright ou a mao): a qualidade
// da transcricao, a deteccao de pausa na fala e a permissao do navegador.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PainelVoz from '../../../../frontend/src/components/curadoria/PainelVoz'
import type { FormularioFicha } from '../../../../frontend/src/components/curadoria/FichaCuradoriaForm'
import type { ResultadoVoz } from '../../../../frontend/src/lib/vozCuradoria'
import { comIdioma, montarTela, servidorFalso, type Rota } from './apoio/montar'

// ---------- interpretador simulado: frase de teste -> resposta fixa ----------
const voz = vi.hoisted(() => ({
  respostas: {} as Record<string, Partial<ResultadoVoz>>,
  chamadas: [] as { texto: string; opcoes: unknown }[],
}))
vi.mock('../../../../frontend/src/lib/vozCuradoria', () => ({
  interpretar: (texto: string, _ficha: unknown, _vocab: unknown, opcoes: unknown) => {
    voz.chamadas.push({ texto, opcoes })
    return { ficha: {}, alteracoes: [], naoReconhecidos: [], comandos: [], ...voz.respostas[texto] }
  },
  // escolher uma sugestao falando: a fala igual ao rotulo escolhe
  escolherSugestaoPorVoz: (texto: string, rotulos: string[]) => (rotulos.includes(texto) ? rotulos.indexOf(texto) : null),
  // "o item aceso foi resolvido" quando a fala preencheu algo
  itemResolvidoPelaFala: (_etapa: string, r: ResultadoVoz) => r.alteracoes.length > 0,
}))

// ---------- escuta continua simulada ----------
const escuta = vi.hoisted(() => ({
  falha: null as null | 'semSuporte' | 'semPermissao',
  atual: null as null | {
    onTrecho: (b: Blob) => void
    onFalando?: (f: boolean) => void
    pausas: boolean[]
    parada: boolean
  },
}))
vi.mock('../../../../frontend/src/lib/escutaContinua', () => ({
  EscutaContinua: class {
    pausas: boolean[] = []
    parada = false
    ligada = false
    onTrecho: (b: Blob) => void
    onFalando?: (f: boolean) => void
    constructor(op: { onTrecho: (b: Blob) => void; onFalando?: (f: boolean) => void }) {
      this.onTrecho = op.onTrecho
      this.onFalando = op.onFalando
      escuta.atual = this
    }
    get ativa() {
      return this.ligada
    }
    async iniciar() {
      if (escuta.falha) return escuta.falha
      this.ligada = true
      return null
    }
    pausar(p: boolean) {
      this.pausas.push(p)
    }
    parar() {
      this.parada = true
    }
  },
}))

// ---------- microfone e gravador simulados ----------
const faixa = { stop: vi.fn() }
const microfone = { getUserMedia: vi.fn(async () => ({ getTracks: () => [faixa] })) }
class GravadorFalso {
  static isTypeSupported = (m: string) => m === 'audio/webm'
  static ultimo: GravadorFalso | null = null
  state = 'inactive'
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  constructor(_fluxo: unknown, op?: { mimeType?: string }) {
    this.mimeType = op?.mimeType ?? ''
    GravadorFalso.ultimo = this
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['audio de teste'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

const FORM = {
  tipo_radiografia: 'periapical',
  dentes: [],
  marcacoes: [],
  achados: [],
  descricao_didatica: '',
  achados_detalhe: '',
  observacoes_internas: 'Primeira nota',
} as unknown as FormularioFicha

let pedidosAtuais: { caminho: string }[] = []
function servidor(transcrever: Rota = { corpo: { texto: 'dente 36' } }, extras: Record<string, Rota> = {}) {
  const s = servidorFalso({
    'GET /voz/saude': { corpo: { disponivel: true } },
    'GET /vocabulario': { corpo: { termos: [{ id: 1, termo: 'cárie' }] } },
    'POST /voz/transcrever': transcrever,
    'POST /voz/aquecer': { corpo: {} },
    'POST /voz/frases': { corpo: {} },
    ...extras,
  })
  pedidosAtuais = s.pedidos
  return s
}
const altV = () => fireEvent.keyDown(window, { key: 'v', altKey: true })

beforeEach(() => {
  voz.respostas = {}
  voz.chamadas = []
  escuta.falha = null
  escuta.atual = null
  faixa.stop.mockClear()
  microfone.getUserMedia.mockClear()
  Object.defineProperty(navigator, 'mediaDevices', { value: microfone, configurable: true })
  vi.stubGlobal('MediaRecorder', GravadorFalso)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('painel flutuante: gravar e parar', () => {
  it('fechado mostra so o botao; aberto mostra privacidade e a ajuda "Como falar"', async () => {
    const usuario = userEvent.setup()
    servidor()
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    await usuario.click(screen.getByRole('button', { name: 'Curadoria por voz' }))
    expect(screen.getByText(/O áudio é transcrito no próprio Rádix Imago e não é guardado/)).toBeTruthy()
    const ajuda = screen.getByRole('button', { name: /Como falar/ })
    await usuario.click(ajuda)
    expect(ajuda.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(/Comandos: “desfazer”/)).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: '▾' }))
    expect(screen.getByRole('button', { name: 'Curadoria por voz' })).toBeTruthy()
  })

  it('servico de voz desligado: avisa e o microfone fica desativado', async () => {
    const usuario = userEvent.setup()
    servidorFalso({ 'GET /voz/saude': { corpo: { disponivel: false } }, 'GET /vocabulario': { status: 500 } })
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    await usuario.click(screen.getByRole('button', { name: 'Curadoria por voz' }))
    expect(await screen.findByText(/Ditado por voz indisponível/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Falar (Alt+V)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('Alt+V grava, Alt+V para: manda o audio, preenche a ficha, lista o preenchido e desfaz', async () => {
    const usuario = userEvent.setup()
    const s = servidor()
    const aplicar = vi.fn()
    const destacar = vi.fn()
    voz.respostas['dente 36'] = { ficha: { dentes: [36] }, alteracoes: [{ campo: 'dentes', descricao: 'Dentes: 36' }] }
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} onDestacar={destacar} etapaAtiva="dentes" />)
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    altV()
    expect(await screen.findByText('Gravando… 0:00')).toBeTruthy()
    expect(microfone.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    expect(GravadorFalso.ultimo?.mimeType).toBe('audio/webm')
    altV()
    expect(await screen.findByText('“dente 36” → Dentes: 36')).toBeTruthy()
    expect(faixa.stop).toHaveBeenCalled() // desliga o microfone ao parar
    expect(s.alteracoes()).toContainEqual({ metodo: 'POST', caminho: '/voz/transcrever', corpo: { arquivo: 'arquivo:trecho.webm:audio/webm' } })
    expect(aplicar).toHaveBeenLastCalledWith({ ...FORM, dentes: [36] })
    expect(destacar).toHaveBeenCalledWith(['dentes'])
    expect(voz.chamadas[0].opcoes).toMatchObject({ secaoAtiva: 'dados', etapa: 'dentes' })
    expect(screen.getByText('A fala vai para:').textContent).toContain('Dentes')
    expect(screen.getByText('Preenchido pela voz')).toBeTruthy()
    expect(screen.getByText('Dentes: 36')).toBeTruthy()

    await usuario.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(aplicar).toHaveBeenLastCalledWith(FORM)
    expect(screen.getByText('Última alteração desfeita.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull() // nada mais a desfazer
  })

  it('o relogio conta os segundos e a gravacao para sozinha em 60 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] })
    servidor({ corpo: { texto: 'frase longa' } })
    voz.respostas['frase longa'] = { alteracoes: [{ campo: 'descricao_didatica', descricao: 'Descrição' }] }
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    altV()
    await vi.waitFor(() => expect(screen.getByText('Gravando… 0:00')).toBeTruthy())
    await vi.advanceTimersByTimeAsync(65_000 - 59_000) // 6 s
    expect(screen.getByText('Gravando… 0:06')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(54_000) // completa 60 s
    vi.useRealTimers()
    expect(await screen.findByText('“frase longa” → Descrição')).toBeTruthy()
    expect(GravadorFalso.ultimo?.state).toBe('inactive')
  })

  it('navegador sem gravador ou microfone negado: explica o motivo', async () => {
    servidor()
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Curadoria por voz' })) // abre o painel para ver o aviso
    microfone.getUserMedia.mockRejectedValueOnce(new Error('negado'))
    altV()
    expect(await screen.findByText('Sem acesso ao microfone. Permita o uso do microfone para este site.')).toBeTruthy()
    vi.stubGlobal('MediaRecorder', undefined)
    altV()
    expect(await screen.findByText('Este navegador não permite gravar áudio.')).toBeTruthy()
  })

  // cada resposta do servidor de transcricao e o que aparece para o curador
  const casos: [string, Rota, string][] = [
    ['sessao expirada (401)', { status: 401 }, 'Sua sessão expirou e o microfone foi pausado.'],
    ['muitos trechos (429)', { status: 429, corpo: { detail: 'limite' } }, 'Muitos trechos seguidos. Aguarde um minuto.'],
    ['erro com explicacao do servidor', { status: 503, corpo: { detail: 'Whisper desligado' } }, 'Whisper desligado'],
    ['erro sem explicacao', { status: 500, corpo: { outro: 1 } }, 'Não foi possível transcrever o áudio.'],
    ['servidor fora do ar', 'SEM_CONEXAO', 'Não foi possível transcrever o áudio.'],
    ['nenhuma fala no audio', { corpo: { texto: '  ' } }, 'Nenhuma fala foi detectada. Tente de novo, mais perto do microfone.'],
    ['fala sem nada reconhecido', { corpo: { texto: 'blá blá' } }, 'Não entendi: “blá blá”. Fale de novo a opção.'],
  ]
  it.each(casos)('%s', async (_nome, rota, mensagem) => {
    servidor(rota)
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    altV()
    await screen.findByText(/Gravando/)
    altV()
    expect(await screen.findByText((_c, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith(mensagem))).toBeTruthy()
  })

  it('erro que nao e JSON: mensagem padrao', async () => {
    servidorFalso({ 'GET /voz/saude': { corpo: { disponivel: true } }, 'GET /vocabulario': 'SEM_CONEXAO' })
    const fetchOriginal = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      String(url).endsWith('/voz/transcrever') ? new Response('pane', { status: 502 }) : fetchOriginal(url, init)
    )
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    altV()
    await screen.findByText(/Gravando/)
    altV()
    expect(await screen.findByText('Não foi possível transcrever o áudio.')).toBeTruthy()
  })

  it('comandos falados: salvar, desfazer, nada a registrar e trocar de secao', async () => {
    const usuario = userEvent.setup()
    let fala = 'salvar'
    servidor(() => ({ corpo: { texto: fala } }))
    voz.respostas = {
      salvar: { comandos: ['salvar'] },
      'nada a registrar': { comandos: ['nada_a_registrar'] },
      'próxima seção': { comandos: ['proxima_secao'] },
      'seção anterior': { comandos: ['secao_anterior'] },
      desfazer: { comandos: ['desfazer'] },
    }
    const salvar = vi.fn()
    const nada = vi.fn()
    const etapa = vi.fn()
    const aplicar = vi.fn()
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={salvar} onNadaRegistrar={nada} onEtapa={etapa} etapaAtiva="descricao" />)
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    async function falar(texto: string) {
      fala = texto
      altV()
      await screen.findByText(/Gravando/)
      altV()
      await screen.findByText(`“${texto}”`)
    }
    await falar('salvar')
    expect(salvar).toHaveBeenCalledTimes(1)
    await falar('nada a registrar')
    expect(nada).toHaveBeenCalledWith('descricao')
    await falar('próxima seção')
    expect(etapa).toHaveBeenLastCalledWith('observacoes')
    await falar('seção anterior') // o destaque ja foi para "observacoes": volta para "descricao"
    expect(etapa).toHaveBeenLastCalledWith('descricao')
    await falar('desfazer') // sem nada a desfazer: nao mexe na ficha
    expect(aplicar).not.toHaveBeenCalled()
    await usuario.click(screen.getByRole('button', { name: '▾' }))
  })

  it('na etapa "aprovar" a fala nao preenche nada', async () => {
    servidor({ corpo: { texto: 'dente 36' } })
    voz.respostas['dente 36'] = { alteracoes: [{ campo: 'dentes', descricao: 'Dentes: 36' }] }
    const aplicar = vi.fn()
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} etapaAtiva="aprovar" />)
    altV()
    await screen.findByText(/Gravando/)
    altV()
    expect(await screen.findByText('“dente 36”')).toBeTruthy()
    expect(voz.chamadas).toHaveLength(0)
    expect(aplicar).not.toHaveBeenCalled()
  })
})

describe('duvidas: fala nao reconhecida espera a confirmacao do curador', () => {
  function sugestoes() {
    return [
      { rotulo: 'Cárie', aplicar: () => ({ termos: [1] }), destino: { tipo: 'termo' as const, valor: '1' }, campo: 'termos' as const },
      { rotulo: 'Tipo panorâmica', aplicar: () => ({ tipo_radiografia: 'panoramica' }), destino: { tipo: 'tipo' as const, valor: 'panoramica' } },
    ]
  }
  async function falarDuvida(props: Partial<Parameters<typeof PainelVoz>[0]> = {}, texto = 'carry') {
    const s = servidor({ corpo: { texto } })
    voz.respostas[texto] = { naoReconhecidos: [{ texto, sugestoes: sugestoes(), parecido: true }] }
    const aplicar = vi.fn()
    const duvidas = vi.fn()
    const aprendeu = vi.fn()
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} onDuvidas={duvidas} onAprendeu={aprendeu} {...props} />)
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    altV()
    await screen.findByText(/Gravando/)
    altV()
    await screen.findByText('Dúvidas (1) — confirme antes de entrar na ficha')
    return { s, aplicar, duvidas, aprendeu }
  }

  it('"Você quis dizer Cárie?": aceita, preenche e ensina a frase ao sistema', async () => {
    const usuario = userEvent.setup()
    const { s, aplicar, duvidas, aprendeu } = await falarDuvida()
    // o contador de dúvidas é avisado num efeito; espera ele chegar a 1
    await waitFor(() => expect(duvidas).toHaveBeenLastCalledWith(1))
    expect((screen.getByRole('checkbox', { name: /Lembrar esta correção/ }) as HTMLInputElement).checked).toBe(true)
    await usuario.click(screen.getByRole('button', { name: 'Você quis dizer Cárie?' }))
    expect(aplicar).toHaveBeenLastCalledWith({ ...FORM, termos: [1] })
    await waitFor(() => expect(duvidas).toHaveBeenLastCalledWith(0))
    // o aviso so aparece depois que o servidor guardou a frase
    expect(await screen.findByText('Aprendido: “carry” será reconhecido da próxima vez.')).toBeTruthy()
    expect(aprendeu).toHaveBeenCalled()
    expect(s.alteracoes()).toContainEqual({ metodo: 'POST', caminho: '/voz/frases', corpo: { frase: 'carry', tipo: 'termo', valor: '1' } })
    expect(s.pedidos.filter((p) => p.caminho === '/vocabulario')).toHaveLength(2) // recarrega o vocabulario
    expect(screen.getByText('Cárie')).toBeTruthy() // entra em "Preenchido pela voz"
  })

  it('duvida de dente: a fala seguinte nao aceita o botao (o "36" pode ser a idade); o clique aceita', async () => {
    const usuario = userEvent.setup()
    servidor({ corpo: { texto: 'dentino 36' } })
    voz.respostas['dentino 36'] = { naoReconhecidos: [{ texto: 'dentino 36', sugestoes: [{ rotulo: 'Dente 36', aplicar: () => ({ dentes: [36] }), campo: 'dentes' as const }] }] }
    const aplicar = vi.fn()
    montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} />)
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    const falar = async () => { altV(); await screen.findByText(/Gravando/); altV() }
    await falar()
    const botao = await screen.findByRole('button', { name: /Dente 36/ })
    // a dublagem de escolherSugestaoPorVoz escolhe quando a fala e igual ao rotulo
    servidor({ corpo: { texto: 'Dente 36' } })
    const antes = voz.chamadas.length
    await falar()
    await waitFor(() => expect(voz.chamadas.length).toBeGreaterThan(antes)) // seguiu o caminho normal
    expect(aplicar).not.toHaveBeenCalled()
    await usuario.click(botao)
    expect(aplicar).toHaveBeenLastCalledWith({ ...FORM, dentes: [36] })
  })

  it('repetir "dente 36" responde a duvida do 36, e so ela (RDX-267)', async () => {
    const duvida = (texto: string, dentes?: number[]) => ({ texto, dentes, sugestoes: [{ rotulo: `Dente ${texto.slice(-2)}`, aplicar: () => ({}), campo: 'dentes' as const }] })
    voz.respostas['tres duvidas'] = { naoReconhecidos: [duvida('dentino 36', [36]), duvida('gente 46', [46]), duvida('fratura gente 36')] }
    voz.respostas['idade 36'] = { ficha: { ...FORM, idade_min: '36' }, alteracoes: [{ campo: 'idade' as const, descricao: 'Idade: 36' }] }
    voz.respostas['dente 36'] = { ficha: { ...FORM, dentes: [36] }, alteracoes: [{ campo: 'dentes' as const, descricao: 'Dentes: 36', dentes: [36] }] }
    // a ficha ja tinha o 36: falar ou tirar outro dente nao responde a duvida
    voz.respostas['dente 11'] = { ficha: { ...FORM, dentes: [11, 36] }, alteracoes: [{ campo: 'dentes' as const, descricao: 'Dentes: 11', dentes: [11] }] }
    voz.respostas['remover dente 11'] = { ficha: { ...FORM, dentes: [36] }, alteracoes: [{ campo: 'dentes' as const, descricao: 'Dentes removidos: 11' }] }
    montarTela(<PainelVoz fichaId={1} form={{ ...FORM, dentes: [36] }} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    const falar = async (texto: string) => {
      servidor({ corpo: { texto } })
      const antes = voz.chamadas.length
      altV(); await screen.findByText(/Gravando/); altV()
      await waitFor(() => expect(voz.chamadas.length).toBeGreaterThan(antes))
    }
    await falar('tres duvidas')
    await screen.findByText(/dentino 36/)
    await falar('idade 36')
    await screen.findAllByText(/Idade: 36/)
    expect(screen.queryByText(/dentino 36/)).toBeTruthy()
    await falar('dente 11')
    await screen.findAllByText(/Dentes: 11/)
    await falar('remover dente 11')
    await screen.findAllByText(/Dentes removidos: 11/)
    expect(screen.queryByText(/dentino 36/)).toBeTruthy()
    await falar('dente 36')
    await waitFor(() => expect(screen.queryByText(/dentino 36/)).toBeNull())
    expect(screen.queryByText(/gente 46/)).toBeTruthy()
    expect(screen.queryByText(/fratura gente 36/)).toBeTruthy()
  })

  it('"Desfazer" depois de um giro devolve as marcacoes na posicao de agora (RDX-272)', async () => {
    const usuario = userEvent.setup()
    servidor()
    voz.respostas['dente 36'] = { ficha: { ...FORM, dentes: [36] }, alteracoes: [{ campo: 'dentes' as const, descricao: 'Dentes: 36' }] }
    const antes = { ...FORM, marcacoes: [{ id: 'a', tipo: 'oval', x: 0.1, y: 0.2, largura: 0.3, altura: 0.1 }] } as unknown as FormularioFicha
    const girada = { ...antes, dentes: [36], marcacoes: [{ id: 'a', tipo: 'oval', x: 0.7, y: 0.1, largura: 0.1, altura: 0.3 }] } as unknown as FormularioFicha
    const aplicar = vi.fn()
    const painel = (form: FormularioFicha, giro: number) => <PainelVoz fichaId={1} form={form} giroDaImagem={giro} onAplicar={aplicar} onSalvar={vi.fn()} />
    const { rerender } = montarTela(painel(antes, 270)) // ja tinha girado antes da fala
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    altV(); await screen.findByText(/Gravando/); altV()
    await waitFor(() => expect(aplicar).toHaveBeenCalledTimes(1))
    rerender(comIdioma(painel(girada, 360)))
    await usuario.click(await screen.findByRole('button', { name: /Desfazer/ }))
    const volta = aplicar.mock.lastCall![0] as unknown as { dentes: number[]; marcacoes: { x: number; y: number; largura: number; altura: number }[] }
    expect(volta.dentes).toEqual([])
    const m = volta.marcacoes[0]
    expect([m.x, m.y, m.largura, m.altura].map((v) => v.toFixed(2))).toEqual(['0.70', '0.10', '0.10', '0.30'])
  })

  it.each([['dente 36', true], ['', false]])('gravacao manual ("%s") entendida depois de trocar de imagem: nao preenche a outra, e a tela diz se havia fala (RDX-278)', async (texto, diz) => {
    let responder: (v: unknown) => void = () => {}
    servidor()
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn((u: string, i?: RequestInit) => (String(u).endsWith('/voz/transcrever') ? new Promise((ok) => { responder = ok }) : direto(u, i))))
    voz.respostas['dente 36'] = { ficha: { ...FORM, dentes: [36] }, alteracoes: [{ campo: 'dentes' as const, descricao: 'Dentes: 36' }] }
    const aplicar = vi.fn()
    const painel = (ficha: number) => <PainelVoz fichaId={ficha} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} />
    const { rerender } = montarTela(painel(1))
    await screen.findByRole('button', { name: 'Curadoria por voz' })
    altV(); await screen.findByText(/Gravando/); altV()
    await waitFor(() => expect(vi.mocked(globalThis.fetch).mock.calls.some(([u]) => String(u).endsWith('/voz/transcrever'))).toBe(true))
    rerender(comIdioma(painel(2)))
    await act(async () => responder({ ok: true, status: 200, json: async () => ({ texto }) }))
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    expect(screen.queryByText(/A imagem mudou antes de a fala ser entendida/) !== null).toBe(diz)
    expect(aplicar).not.toHaveBeenCalled()
  })

  it('desmarcar "Lembrar" aceita sem ensinar; sugestao que nao ensina tambem nao manda nada', async () => {
    const usuario = userEvent.setup()
    const { s, aplicar } = await falarDuvida()
    await usuario.click(screen.getByRole('checkbox', { name: /Lembrar esta correção/ }))
    await usuario.click(screen.getByRole('button', { name: 'Você quis dizer Cárie?' }))
    expect(aplicar).toHaveBeenLastCalledWith({ ...FORM, termos: [1] })
    cleanup()
    const segunda = await falarDuvida()
    await usuario.click(screen.getByRole('button', { name: 'Tipo panorâmica' })) // "tipo" nao se ensina
    expect(segunda.aplicar).toHaveBeenLastCalledWith({ ...FORM, tipo_radiografia: 'panoramica' })
    await new Promise((r) => setTimeout(r, 20))
    expect([...s.alteracoes(), ...segunda.s.alteracoes()].filter((p) => p.caminho === '/voz/frases')).toHaveLength(0)
  })

  it('falha ao ensinar: a sugestao entra na ficha mesmo assim, sem aviso de aprendido', async () => {
    const usuario = userEvent.setup()
    const { aplicar, aprendeu } = await falarDuvida()
    const s = servidorFalso({ 'POST /voz/frases': 'SEM_CONEXAO' })
    await usuario.click(screen.getByRole('button', { name: 'Você quis dizer Cárie?' }))
    expect(aplicar).toHaveBeenCalled()
    expect(aprendeu).not.toHaveBeenCalled()
    await waitFor(() => expect(s.pedidos.map((p) => p.caminho)).toContain('/voz/frases'))
    expect(screen.queryByText(/Aprendido/)).toBeNull()
  })

  it('servidor recusa a frase: nao avisa que aprendeu', async () => {
    const usuario = userEvent.setup()
    const { aprendeu } = await falarDuvida()
    const s = servidorFalso({ 'POST /voz/frases': { status: 422 } })
    await usuario.click(screen.getByRole('button', { name: 'Você quis dizer Cárie?' }))
    await waitFor(() => expect(s.pedidos.map((p) => p.caminho)).toContain('/voz/frases'))
    expect(screen.queryByText(/Aprendido/)).toBeNull()
    expect(aprendeu).not.toHaveBeenCalled()
  })

  it('mandar o texto para Descrição ou Observações (emenda com ";") e descartar', async () => {
    const usuario = userEvent.setup()
    const { aplicar } = await falarDuvida()
    await usuario.click(screen.getByRole('button', { name: '→ Observações' }))
    expect(aplicar).toHaveBeenLastCalledWith({ ...FORM, observacoes_internas: 'Primeira nota; Carry' })
    expect(screen.getByText('Observações: Carry')).toBeTruthy()
    expect(screen.queryByText(/Dúvidas/)).toBeNull()

    cleanup()
    const segunda = await falarDuvida({}, 'lesão grande')
    await usuario.click(screen.getByRole('button', { name: '→ Descrição' }))
    expect(segunda.aplicar).toHaveBeenLastCalledWith({ ...FORM, descricao_didatica: 'Lesão grande' })

    cleanup()
    const terceira = await falarDuvida({}, 'ruído')
    await usuario.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(screen.queryByText(/Dúvidas/)).toBeNull()
    expect(terceira.aplicar).not.toHaveBeenCalled()
  })

  it('texto ja terminado em ponto nao ganha ";"', async () => {
    const usuario = userEvent.setup()
    const { aplicar } = await falarDuvida({ form: { ...FORM, observacoes_internas: 'Nota.' } })
    await usuario.click(screen.getByRole('button', { name: '→ Observações' }))
    expect(aplicar).toHaveBeenLastCalledWith({ ...FORM, observacoes_internas: 'Nota. Carry' })
  })

  it('trocar de imagem limpa as duvidas e o que foi preenchido', async () => {
    const { duvidas } = await falarDuvida()
    cleanup()
    // remonta com outra ficha: o painel comeca vazio
    servidor()
    montarTela(<PainelVoz fichaId={2} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} onDuvidas={duvidas} />)
    expect(screen.queryByText(/Dúvidas/)).toBeNull()
    expect(duvidas).toHaveBeenLastCalledWith(0)
  })
})

describe('escuta continua (coluna da ficha)', () => {
  function montar(props: Partial<Parameters<typeof PainelVoz>[0]> = {}, transcrever: Rota = { corpo: { texto: 'dois cárie' } }) {
    const s = servidor(transcrever)
    const fns = { aplicar: vi.fn(), etapa: vi.fn(), salvar: vi.fn() }
    const tela = montarTela(
      <div>
        <input aria-label="campo de texto" />
        <PainelVoz
          embutido
          continuo
          fichaId={1}
          form={FORM}
          onAplicar={fns.aplicar}
          onSalvar={fns.salvar}
          onEtapa={fns.etapa}
          etapaAtiva="achados"
          aoLado={<button type="button">Macros</button>}
          {...props}
        />
      </div>
    )
    return { s, tela, ...fns }
  }
  // o espaco so funciona depois que o painel sabe que o servico de voz esta ligado
  async function espacoQuandoPronto() {
    await waitFor(() => expect(pedidosAtuais.some((p) => p.caminho === '/voz/saude')).toBe(true))
    await act(async () => {})
    fireEvent.keyDown(document, { key: ' ' })
  }
  const microfoneBotao = () => screen.getByRole('button', { name: /microfone \(Alt\+V\)/ })

  it('espaco abre o microfone; cada trecho vai ao servidor com a dica do item aceso e passa ao proximo', async () => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'achados', descricao: '2 × Cárie' }] }
    const { s, aplicar, etapa } = montar()
    // so o icone do microfone; o texto aparece ao passar o mouse (dica)
    expect(screen.getByRole('tooltip').textContent).toBe('Pressione espaço para curar com áudio (ferramenta em teste)')
    expect(microfoneBotao().getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id)
    expect(screen.getByRole('button', { name: 'Macros' })).toBeTruthy()
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    expect(microfoneBotao().getAttribute('title')).toBe('Pausar microfone (Alt+V)')
    expect(s.alteracoes()).toContainEqual({ metodo: 'POST', caminho: '/voz/aquecer', corpo: undefined })

    escuta.atual!.onTrecho(new Blob(['a'], { type: 'audio/mp4' }))
    expect(await screen.findByText('✓ “dois cárie” → 2 × Cárie')).toBeTruthy()
    expect(s.alteracoes()).toContainEqual({ metodo: 'POST', caminho: '/voz/transcrever', corpo: { arquivo: 'arquivo:trecho.mp4:audio/mp4', rapido: '1', etapa: 'achados' } })
    expect(aplicar).toHaveBeenCalled()
    expect(etapa).toHaveBeenLastCalledWith('erro_tecnico') // item resolvido: passa ao proximo
  })

  it('dois trechos seguidos: um pedido de cada vez, cada um com a dica do item aceso na sua vez (RDX-279)', async () => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'achados', descricao: '2 × Cárie' }] }
    const { s } = montar()
    await espacoQuandoPronto()
    await waitFor(() => expect(escuta.atual).not.toBeNull())
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    let juntos = 0, maximo = 0
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!String(url).endsWith('/voz/transcrever')) return direto(url, init)
      maximo = Math.max(maximo, ++juntos)
      await new Promise((r) => setTimeout(r, 30))
      try { return await direto(url, init) } finally { juntos-- }
    })
    escuta.atual!.onTrecho(new Blob(['a'], { type: 'audio/webm' }))
    escuta.atual!.onTrecho(new Blob(['b'], { type: 'audio/webm' }))
    await waitFor(() => expect(s.alteracoes().filter((p) => p.caminho === '/voz/transcrever')).toHaveLength(2))
    const etapas = s.alteracoes().filter((p) => p.caminho === '/voz/transcrever').map((p) => (p.corpo as { etapa: string }).etapa)
    expect(etapas).toEqual(['achados', 'erro_tecnico'])
    expect(maximo).toBe(1)
  })

  /** segura a transcricao ate o teste soltar; `soltar(erro)` faz o pedido falhar */
  function segurarTranscricao() {
    const presos: ((erro?: Error) => void)[] = []
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/voz/transcrever')) await new Promise<void>((ok, falha) => presos.push((e) => (e ? falha(e) : ok())))
      return direto(url, init)
    })
    return presos
  }
  const falar = (x: string) => act(async () => escuta.atual!.onTrecho(new Blob([x], { type: 'audio/webm' })))
  const espera = () => document.querySelector('[data-teste="espera-da-voz"]')?.textContent

  it('espera longa: a tela conta os segundos, diz quantas falas faltam e avisa que esta lento (RDX-279)', async () => {
    const relogio = vi.spyOn(Date, 'now')
    try {
      montar()
      await espacoQuandoPronto()
      await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
      const presos = segurarTranscricao()
      expect(espera()).toBeUndefined()
      const agora = Date.now()
      relogio.mockReturnValue(agora)
      await falar('a')
      await falar('b')
      expect(espera()).toBe('Transcrevendo… 0 s (mais 1 na fila)')
      relogio.mockReturnValue(agora + 20_000)
      await waitFor(() => expect(espera()).toBe('Transcrevendo… 20 s (mais 1 na fila) Está demorando mais que o normal.'), { timeout: 3000 })
      await act(async () => presos[0](Object.assign(new Error('tempo'), { name: 'TimeoutError' })))
      expect((await screen.findByRole('alert')).textContent).toMatch(/demorou demais, e essa fala não foi usada/)
      await waitFor(() => expect(presos).toHaveLength(2))
      await act(async () => presos[1]())
      await waitFor(() => expect(espera()).toBeUndefined())
      // a segunda fala foi entendida, e o aviso da que se perdeu continua ate a pessoa fechar
      expect(screen.getByText(/demorou demais, e essa fala não foi usada/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))
      expect(screen.queryByText(/demorou demais/)).toBeNull()
    } finally {
      relogio.mockRestore()
    }
  })

  it('fala atrasada usada com Aprovar aceso: vale o item de quando foi dita, e o destaque nao anda (RDX-279)', async () => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'dentes', descricao: 'Dente 36' }] }
    const relogio = vi.spyOn(Date, 'now')
    try {
      const aplicar = vi.fn(), etapa = vi.fn()
      servidor({ corpo: { texto: 'dois cárie' } })
      const mensagens = (await import('../../../../frontend/messages/pt.json')).default
      const { NextIntlClientProvider } = await import('next-intl')
      const painel = (etapaAtiva: 'dentes' | 'aprovar') => (
        <PainelVoz embutido continuo fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} onEtapa={etapa} etapaAtiva={etapaAtiva} />
      )
      const tela = montarTela(painel('dentes'))
      const mudar = (e: 'dentes' | 'aprovar') => tela.rerender(<NextIntlClientProvider locale="pt" messages={mensagens} timeZone="America/Sao_Paulo">{painel(e)}</NextIntlClientProvider>)
      await espacoQuandoPronto()
      await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
      const presos = segurarTranscricao()
      const agora = Date.now()
      relogio.mockReturnValue(agora)
      await falar('a')
      mudar('aprovar')
      mudar('dentes')
      relogio.mockReturnValue(agora + 60_000)
      await act(async () => presos[0]())
      const usar = await screen.findByRole('button', { name: 'Usar esta fala' })
      expect(usar.parentElement!.textContent).toMatch(/Dentes/)
      mudar('aprovar')
      voz.chamadas.length = 0
      fireEvent.click(usar)
      expect(aplicar).toHaveBeenCalledTimes(1)
      expect((voz.chamadas[0].opcoes as { etapa: string }).etapa).toBe('dentes')
      expect(etapa).not.toHaveBeenCalled()
    } finally {
      relogio.mockRestore()
    }
  })

  it('fala entendida so com Aprovar aceso: vira pergunta, com o item de quando foi dita (RDX-281)', async () => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'dentes', descricao: 'Dente 36' }] }
    const aplicar = vi.fn()
    servidor({ corpo: { texto: 'dois cárie' } })
    const painel = (etapaAtiva: 'dentes' | 'aprovar') => <PainelVoz embutido continuo fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} onEtapa={vi.fn()} etapaAtiva={etapaAtiva} />
    const tela = montarTela(painel('dentes'))
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    const presos = segurarTranscricao()
    await falar('a')
    tela.rerender(comIdioma(painel('aprovar')))
    await falar('b') // o fim da fala, cortado quando o microfone fechou
    await act(async () => presos[0]())
    await waitFor(() => expect(presos).toHaveLength(2))
    await act(async () => presos[1]())
    const usar = await screen.findAllByRole('button', { name: 'Usar esta fala' })
    // a segunda foi dita com outra na fila: a tela nao sabe o item, e pede para acender um antes (RDX-283)
    expect(usar.map((b) => b.parentElement!.textContent)).toEqual([expect.stringMatching(/A fala vai para: Dentes\./), expect.stringMatching(/Clique antes no item a que ela se refere\./)])
    expect((usar[1] as HTMLButtonElement).disabled).toBe(true)
    expect(aplicar).not.toHaveBeenCalled()
    fireEvent.click(usar[0])
    expect(aplicar).toHaveBeenCalledTimes(1)
    tela.rerender(comIdioma(painel('dentes')))
    voz.chamadas.length = 0
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta fala' }))
    expect(aplicar).toHaveBeenCalledTimes(2)
    expect((voz.chamadas[0].opcoes as { etapa: string }).etapa).toBe('dentes')
  })

  it('duvida de qualidade sem resposta: a voz nao a escolhe, e dizer a qualidade no item dela responde e anda (RDX-282)', async () => {
    const boa = { rotulo: 'Qualidade: Boa', campo: 'qualidade_tecnica' as const, aplicar: (f: object) => ({ ...f, qualidade_tecnica: 'boa' }) }
    voz.respostas.boa = { naoReconhecidos: [{ texto: 'boa', sugestoes: [boa] }] } as never
    const falas = ['boa', 'Qualidade: Boa', 'de novo']
    voz.respostas['de novo'] = { alteracoes: [{ campo: 'qualidade_tecnica', descricao: 'Qualidade: Boa' }] }
    const { aplicar, etapa } = montar({ etapaAtiva: 'qualidade' })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => String(u).endsWith('/voz/transcrever') ? new Response(JSON.stringify({ texto: falas.shift() })) : direto(u, i))
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    await falar('a')
    await screen.findByRole('button', { name: 'Qualidade: Boa' })
    await falar('b') // igual ao rotulo: o escolhedor por voz a aceitaria
    await waitFor(() => expect(falas).toHaveLength(1))
    expect(aplicar).not.toHaveBeenCalled()
    await falar('c')
    await waitFor(() => expect(etapa).toHaveBeenCalledWith('origem'))
    expect(aplicar).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Qualidade: Boa' })).toBeNull()
  })

  it('varias falas perdidas pelo mesmo motivo: um aviso so, com quantas foram (RDX-283)', async () => {
    montar({}, { status: 500, corpo: {} })
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    await falar('a')
    await waitFor(() => expect(screen.getByRole('alert').textContent).not.toMatch(/falas\)/))
    await falar('b')
    await falar('c')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/\(3 falas\)/))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('a tela recusou o "proximo campo" no instante da troca: a fala seguinte vai para o item aceso (RDX-283)', async () => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'dentes', descricao: 'Dente 36' }] }
    const s = servidor({ corpo: { texto: 'dois cárie' } })
    const painel = (fichaId: number) => <PainelVoz embutido continuo fichaId={fichaId} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} onEtapa={vi.fn()} etapaAtiva="tipo" />
    const tela = montarTela(painel(1))
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    await falar('a') // o painel pede para passar a idade, e a tela nao aceita
    await waitFor(() => expect(voz.chamadas).toHaveLength(1))
    tela.rerender(comIdioma(painel(2)))
    await falar('b')
    await waitFor(() => expect(voz.chamadas).toHaveLength(2))
    expect(voz.chamadas.map((c) => (c.opcoes as { etapa: string }).etapa)).toEqual(['tipo', 'tipo'])
    expect(s.pedidos.filter((p) => p.caminho === '/voz/transcrever')).toHaveLength(2)
  })

  it.each([['a imagem muda', false], ['o painel sai da tela', true]])('pergunta "Usar esta fala" sem resposta, e %s: a tela avisa (RDX-281)', async (_nome, sai) => {
    const perdidas = vi.fn(), aplicar = vi.fn()
    servidor({ corpo: { texto: 'dois cárie' } })
    const painel = (fichaId: number, etapaAtiva: 'dentes' | 'aprovar') => (
      <PainelVoz embutido continuo fichaId={fichaId} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} onEtapa={vi.fn()} etapaAtiva={etapaAtiva} onFalasPerdidas={perdidas} />
    )
    const tela = montarTela(painel(1, 'dentes'))
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    const presos = segurarTranscricao()
    await falar('a')
    tela.rerender(comIdioma(painel(1, 'aprovar')))
    await act(async () => presos[0]())
    await screen.findByRole('button', { name: 'Usar esta fala' })
    if (sai) tela.unmount()
    else tela.rerender(comIdioma(painel(2, 'dentes')))
    expect(perdidas.mock.calls).toEqual([[1]])
    expect(screen.queryByRole('button', { name: 'Usar esta fala' })).toBeNull()
    expect(aplicar).not.toHaveBeenCalled()
  })

  it('o painel sai enquanto o navegador pede permissao: o microfone nao fica aberto (RDX-281)', async () => {
    let permitir = (_: unknown) => {}
    microfone.getUserMedia.mockImplementationOnce(() => new Promise((ok) => { permitir = ok as typeof permitir }))
    const s = servidor()
    const tela = montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={vi.fn()} onSalvar={vi.fn()} />)
    await waitFor(() => expect(s.pedidos.some((p) => p.caminho === '/voz/saude')).toBe(true))
    await act(async () => {})
    GravadorFalso.ultimo = null
    altV()
    tela.unmount()
    await act(async () => { permitir({ getTracks: () => [faixa] }) })
    expect(faixa.stop).toHaveBeenCalled()
    expect(GravadorFalso.ultimo).toBeNull()
  })

  it('o painel sai da tela no meio de uma gravacao: nada e aplicado, e a tela sabe que 1 fala se perdeu (RDX-281)', async () => {
    const perdidas = vi.fn(), aplicar = vi.fn()
    const s = servidor()
    const tela = montarTela(<PainelVoz fichaId={1} form={FORM} onAplicar={aplicar} onSalvar={vi.fn()} onFalasPerdidas={perdidas} />)
    await waitFor(() => expect(s.pedidos.some((p) => p.caminho === '/voz/saude')).toBe(true))
    await act(async () => {})
    altV()
    await waitFor(() => expect(GravadorFalso.ultimo?.state).toBe('recording'))
    tela.unmount()
    await act(async () => { await new Promise((ok) => setTimeout(ok, 30)) })
    expect(perdidas.mock.calls).toEqual([[1]])
    expect(aplicar).not.toHaveBeenCalled()
    expect(s.pedidos.some((p) => p.caminho === '/voz/transcrever')).toBe(false)
  })

  it('o painel sai da tela sem fala pendente: nenhum aviso', async () => {
    const perdidas = vi.fn()
    const { tela } = montar({ onFalasPerdidas: perdidas })
    await espacoQuandoPronto()
    tela.unmount()
    expect(perdidas).not.toHaveBeenCalled()
  })

  it.each([
    ['microfone fechado e reaberto, resposta depois de 10 s: pergunta', true, 60_000, true],
    ['microfone fechado e reaberto, resposta rapida: entra', true, 2_000, false],
    ['microfone sempre aberto, resposta demorada: entra', false, 60_000, false],
  ])('fala atrasada: %s (RDX-279)', async (_nome, reabrir, demora, pergunta) => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'dentes', descricao: 'Dente 36' }] }
    const relogio = vi.spyOn(Date, 'now')
    try {
      const usuario = userEvent.setup()
      const { aplicar } = montar()
      await espacoQuandoPronto()
      await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
      const presos = segurarTranscricao()
      const agora = Date.now()
      relogio.mockReturnValue(agora)
      await falar('a')
      if (reabrir) for (const aberto of ['false', 'true']) {
        fireEvent.keyDown(document, { key: ' ' })
        await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe(aberto))
      }
      relogio.mockReturnValue(agora + demora)
      await act(async () => presos[0]())
      if (pergunta) {
        const usar = await screen.findByRole('button', { name: 'Usar esta fala' })
        expect(aplicar).not.toHaveBeenCalled()
        await usuario.click(usar)
        expect(screen.queryByRole('button', { name: 'Usar esta fala' })).toBeNull()
      }
      await waitFor(() => expect(aplicar).toHaveBeenCalledTimes(1))
    } finally {
      relogio.mockRestore()
    }
  })

  it('com uma pergunta aberta por cima, o espaco e da pergunta (RDX-261)', async () => {
    montar()
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    const pergunta = document.createElement('div')
    pergunta.setAttribute('role', 'alertdialog')
    pergunta.setAttribute('aria-modal', 'true')
    document.body.append(pergunta)
    fireEvent.keyDown(document, { key: ' ' })
    await act(async () => {})
    expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true')
    pergunta.remove()
    fireEvent.keyDown(document, { key: ' ' })
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('false'))
  })

  it('espaco de novo pausa; clique no microfone retoma; desmontar desliga a escuta', async () => {
    const usuario = userEvent.setup()
    const { tela } = montar()
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    const atual = escuta.atual!
    fireEvent.keyDown(document, { key: ' ' })
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('false'))
    expect(atual.pausas.at(-1)).toBe(true)
    await usuario.click(microfoneBotao())
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    expect(atual.pausas.at(-1)).toBe(false)
    // tecla repetida, com Ctrl ou dentro de um campo de texto: nao mexe no microfone
    fireEvent.keyDown(document, { key: ' ', repeat: true })
    fireEvent.keyDown(document, { key: ' ', ctrlKey: true })
    screen.getByRole('textbox', { name: 'campo de texto' }).focus()
    fireEvent.keyDown(document, { key: ' ' })
    expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true')
    tela.unmount()
    expect(atual.parada).toBe(true)
  })

  it('espaco com foco num botao: tira o foco do botao e abre o microfone', async () => {
    montar()
    const macros = screen.getByRole('button', { name: 'Macros' })
    macros.focus()
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    expect(document.activeElement).not.toBe(macros)
  })

  it('na etapa "aprovar" o microfone fica fechado e o espaco nao abre', async () => {
    montar({ etapaAtiva: 'aprovar' })
    await screen.findByRole('tooltip')
    await espacoQuandoPronto()
    expect(escuta.atual).toBeNull()
  })

  it('sem permissao no microfone: avisa e nao abre', async () => {
    escuta.falha = 'semPermissao'
    montar()
    await espacoQuandoPronto()
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Sem acesso ao microfone. Permita o uso do microfone para este site.')
    expect(microfoneBotao().getAttribute('aria-pressed')).toBe('false')
  })

  it('trecho sem fala: avisa "Nenhuma fala"; sessao expirada pausa o microfone e oferece entrar de novo', async () => {
    let resposta: Rota = { corpo: { texto: '' } }
    montar({}, () => resposta as never)
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    escuta.atual!.onTrecho(new Blob(['a']))
    expect(await screen.findByText('Nenhuma fala foi detectada. Tente de novo, mais perto do microfone.')).toBeTruthy()
    resposta = { status: 401 }
    escuta.atual!.onTrecho(new Blob(['a']))
    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toContain('Sua sessão expirou')
    expect(within(alerta).getByRole('link', { name: /Entrar de novo/ }).getAttribute('href')).toBe('/login')
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('false'))
  })

  it('trecho que chega depois de trocar de imagem e descartado', async () => {
    voz.respostas['dois cárie'] = { alteracoes: [{ campo: 'achados', descricao: '2 × Cárie' }] }
    let liberar: () => void = () => {}
    const espera = new Promise<void>((r) => (liberar = r))
    const s = servidor({ corpo: { texto: 'dois cárie' } })
    const fetchFalso = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/voz/transcrever')) await espera
      return fetchFalso(url, init)
    })
    const aplicar = vi.fn()
    const props = { embutido: true, continuo: true, form: FORM, onAplicar: aplicar, onSalvar: vi.fn(), etapaAtiva: 'achados' as const }
    const tela = montarTela(<PainelVoz fichaId={1} {...props} />)
    await espacoQuandoPronto()
    await waitFor(() => expect(escuta.atual).not.toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: /microfone/ }).getAttribute('aria-pressed')).toBe('true'))
    escuta.atual!.onTrecho(new Blob(['a']))
    const { NextIntlClientProvider } = await import('next-intl')
    const mensagens = (await import('../../../../frontend/messages/pt.json')).default
    tela.rerender(
      <NextIntlClientProvider locale="pt" messages={mensagens} timeZone="America/Sao_Paulo">
        <PainelVoz fichaId={2} {...props} />
      </NextIntlClientProvider>
    )
    liberar()
    await waitFor(() => expect(s.pedidos.some((p) => p.caminho === '/voz/transcrever')).toBe(true))
    await new Promise((r) => setTimeout(r, 20))
    expect(aplicar).not.toHaveBeenCalled()
  })

  it('duvida pendente: falar o nome da sugestao escolhe e, com todas as marcacoes ligadas, passa de item', async () => {
    let fala = 'carry'
    const form = { ...FORM, marcacoes: [{ id: 'm1' }], achados: [{ marcacoes: ['m1'] }] } as unknown as FormularioFicha
    voz.respostas.carry = {
      naoReconhecidos: [{ texto: 'carry', sugestoes: [{ rotulo: 'Cárie', aplicar: () => ({ termos: [1] }), campo: 'termos' }] }],
    }
    const { aplicar, etapa } = montar({ form }, () => ({ corpo: { texto: fala } }))
    await espacoQuandoPronto()
    await waitFor(() => expect(microfoneBotao().getAttribute('aria-pressed')).toBe('true'))
    escuta.atual!.onTrecho(new Blob(['a']))
    expect(await screen.findByText('Dúvidas (1) — confirme antes de entrar na ficha')).toBeTruthy()
    expect(etapa).not.toHaveBeenCalled() // nao resolveu: fica no item
    fala = 'Cárie'
    escuta.atual!.onTrecho(new Blob(['a']))
    await waitFor(() => expect(screen.queryByText(/Dúvidas/)).toBeNull())
    expect(aplicar).toHaveBeenLastCalledWith({ ...form, termos: [1] })
    expect(etapa).toHaveBeenLastCalledWith('erro_tecnico')
  })

  it('professor (semVoz): nao consulta o servico e o microfone fica desativado', async () => {
    const { s } = montar({ semVoz: true })
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Ditado por voz indisponível no momento.')
    expect((microfoneBotao() as HTMLButtonElement).disabled).toBe(true)
    expect(s.pedidos.some((p) => p.caminho === '/voz/saude')).toBe(false)
  })
})

describe('escuta continua no painel flutuante: o que a barra diz', () => {
  it('Enter para iniciar, aberto, ouvindo, transcrevendo, pausado e fechado para aprovar', async () => {
    let liberar: () => void = () => {}
    const s = servidor({ corpo: { texto: 'x' } })
    const fetchFalso = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/voz/transcrever')) await new Promise<void>((r) => (liberar = r))
      return fetchFalso(url, init)
    })
    const props = { continuo: true, fichaId: 1, form: FORM, onAplicar: vi.fn(), onSalvar: vi.fn(), onEtapa: vi.fn() }
    const tela = montarTela(<PainelVoz {...props} etapaAtiva="descricao" />)
    fireEvent.click(screen.getByRole('button', { name: 'Curadoria por voz' }))
    expect(screen.getByText('⏎ Pressione Enter para iniciar a curadoria (abre o microfone)')).toBeTruthy()
    await waitFor(() => expect(s.pedidos.some((p) => p.caminho === '/voz/saude')).toBe(true))
    altV()
    expect(await screen.findByText('🎙️ Microfone aberto — fale o item aceso')).toBeTruthy()
    await import('react').then(({ act }) => act(() => escuta.atual!.onFalando?.(true)))
    expect(screen.getByText('🎙️ Ouvindo…')).toBeTruthy()
    await import('react').then(({ act }) => act(() => escuta.atual!.onTrecho(new Blob(['a']))))
    expect(screen.getByText(/· Transcrevendo… 0 s/)).toBeTruthy()
    liberar()
    altV()
    expect(await screen.findByText('Microfone pausado (Alt+V reabre)')).toBeTruthy()
    const { NextIntlClientProvider } = await import('next-intl')
    const mensagens = (await import('../../../../frontend/messages/pt.json')).default
    tela.rerender(
      <NextIntlClientProvider locale="pt" messages={mensagens} timeZone="America/Sao_Paulo">
        <PainelVoz {...props} etapaAtiva="aprovar" />
      </NextIntlClientProvider>
    )
    expect(await screen.findByText('Microfone fechado — aperte Enter para aprovar')).toBeTruthy()
  })
})
