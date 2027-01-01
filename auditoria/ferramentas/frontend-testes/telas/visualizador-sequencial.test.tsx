// @vitest-environment jsdom
//
// COMPONENTE "Visualizador" das imagens selecionadas (Fase 2, 13/11/2026):
// frontend/src/components/VisualizadorSequencial.tsx - abre por cima da
// Pesquisa, de Minhas imagens e das Compartilhadas. Confere: andar entre as
// imagens (botoes e setas do teclado), grade lado a lado, series de um
// estudo, marcacoes do curador (tecla K, holofote), girar (tecla R) com e
// sem gravar, baixar, salvar em Minhas imagens, enviar por e-mail, tela
// cheia, o quadro ampliado ao lado da imagem e a conversa com o OHIF.
//
// SIMULADO:
// - o OHIF (visualizador DICOM) roda num iframe de OUTRO endereco: o
//   navegador de teste nao o carrega. Aqui o iframe recebe uma "janela"
//   falsa que anota as mensagens enviadas a ele, e as mensagens que o OHIF
//   mandaria de volta sao disparadas pelo teste (window "message");
// - medidas da tela (getBoundingClientRect): tudo mede 1000 x 600 px;
// - partes com teste proprio (etiqueta "i", menu de impressao, anexos,
//   anotacoes, miniatura e imagem marcada, seletor de layout) viram
//   versoes simples que mostram o que receberam.
// FICA DE FORA (Playwright/e2e): o OHIF de verdade desenhando as marcacoes,
// girando e mudando de serie; o modo tela cheia real do navegador.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useImperativeHandle, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VisualizadorSequencial, { type ItemSequencia } from '../../../../frontend/src/components/VisualizadorSequencial'
import { girarMarcacoes } from '../../../../frontend/src/lib/orientacao'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/pesquisa' }))
const sessao = vi.hoisted(() => ({ perfil: 'estudante' as string | null }))
// desde a Fase 3e a sessao tem tres resultados (valida, invalida, sem_conexao)
// o resto do modulo fica o de verdade (as pecas que usam a sessao tambem leem
// dele o que falta aceitar dos termos - D11, 07/12/2026)
vi.mock('../../../../frontend/src/lib/sessao', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../../../../frontend/src/lib/sessao')>()),
  obterSessaoAtual: async () => (sessao.perfil ? { estado: 'valida', sessao: { id: 1, perfil: sessao.perfil } } : { estado: 'invalida' }),
  esquecerSessao: () => undefined, // o apoio dos testes chama a cada servidor falso (D-8, 07/12/2026)
}))

// ---------- partes com teste proprio: versoes simples ----------
type Area = () => { left: number; top: number; width: number; height: number } | null
const etiquetas = vi.hoisted(() => ({} as Record<number, { areaAmpliada?: Area; areaPropria?: Area; ampliado?: boolean; marcacoes?: { x: number; y: number }[] }>))
vi.mock('../../../../frontend/src/components/visualizador/EtiquetaMarcacoes', () => ({
  default: (p: {
    item: { curation_id: number; numero: number; marcacoes?: { x: number; y: number }[] }
    ampliado?: boolean
    onAmpliar?: (v: boolean) => void
    onFocoMarcacao?: (i: number | null) => void
    onIsolarMarcacao?: (i: number) => void
    areaAmpliada?: Area
    areaPropria?: Area
  }) => {
    etiquetas[p.item.curation_id] = { areaAmpliada: p.areaAmpliada, areaPropria: p.areaPropria, ampliado: p.ampliado, marcacoes: p.item.marcacoes }
    return (
      <span>
        {createPortal(<p>informações #{p.item.numero}</p>, document.body)}
        <button type="button" aria-pressed={!!p.ampliado} onClick={() => p.onAmpliar?.(!p.ampliado)}>
          ampliar #{p.item.numero}
        </button>
        <button type="button" onClick={() => p.onFocoMarcacao?.(0)}>
          focar #{p.item.numero}
        </button>
        <button type="button" onClick={() => p.onFocoMarcacao?.(null)}>
          desfocar #{p.item.numero}
        </button>
        <button type="button" onClick={() => p.onIsolarMarcacao?.(0)}>
          isolar #{p.item.numero}
        </button>
      </span>
    )
  },
}))
// 04/12/2026: a tomografia abre na Estacao de trabalho (motor 3D real nao
// roda aqui) - a falsa mostra o que recebeu e os botoes de voltar/navegar
vi.mock('../../../../frontend/src/components/estacao/EstacaoTrabalho', () => ({
  default: (p: {
    estudo: string
    serieInicial: string | null
    podeGerarSerie?: boolean
    onVoltar: () => void
    rotuloVoltar?: string
    navegacao?: { posicao: string; anterior?: () => void; proxima?: () => void }
    barraAcoes?: React.ReactNode
    avisoAcoes?: { texto: string; falha: boolean } | null
    painelFicha?: React.ReactNode
  }) => (
    <section aria-label="Estação falsa" data-estudo={p.estudo} data-serie={p.serieInicial ?? ''} data-gera={String(!!p.podeGerarSerie)}>
      <button type="button" onClick={p.onVoltar}>{p.rotuloVoltar}</button>
      {p.navegacao && (
        <>
          <span>{p.navegacao.posicao}</span>
          <button type="button" disabled={!p.navegacao.anterior} onClick={p.navegacao.anterior}>estação anterior</button>
          <button type="button" disabled={!p.navegacao.proxima} onClick={p.navegacao.proxima}>estação próxima</button>
        </>
      )}
      <div role="group" aria-label="barra da estação">{p.barraAcoes}{p.avisoAcoes?.texto && <span role="status">{p.avisoAcoes.texto}</span>}</div>
      <div role="group" aria-label="ficha na estação">{p.painelFicha}</div>
    </section>
  ),
}))
vi.mock('../../../../frontend/src/components/visualizador/SeletorLayout', () => ({
  default: ({ onEscolher, onAbrir }: { onEscolher: (g: { linhas: number; colunas: number }) => void; onAbrir?: () => void }) => (
    <span>
      <button type="button" onClick={() => onAbrir?.()}>
        abrir layouts
      </button>
      <button type="button" onClick={() => onEscolher({ linhas: 1, colunas: 1 })}>
        layout 1x1
      </button>
      <button type="button" onClick={() => onEscolher({ linhas: 2, colunas: 2 })}>
        layout 2x2
      </button>
      <button type="button" onClick={() => onEscolher({ linhas: 2, colunas: 5 })}>
        layout 2x5
      </button>
    </span>
  ),
}))
vi.mock('../../../../frontend/src/components/MiniaturaImagem', () => ({
  default: ({ alt }: { alt: string }) => <img alt={alt} data-tipo="miniatura" />,
}))
vi.mock('../../../../frontend/src/components/detalhe/ImagemPrincipalMarcada', () => ({
  default: ({ alt, srcPreCarregado }: { alt: string; srcPreCarregado?: string }) => (
    <img alt={alt} data-tipo="marcada" data-src={srcPreCarregado ?? ''} />
  ),
}))
vi.mock('../../../../frontend/src/components/detalhe/AnotacoesImagem', () => ({ default: () => <span>anotações</span> }))
vi.mock('../../../../frontend/src/components/Logo', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/fundo/FundoMapaMundi', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/ThemeToggle', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/anexos/AnexosCuradoria', () => ({ BotaoAnexosImagem: () => <span>anexos</span> }))
// 05/12/2026 (Documento Mestre 7.1): sem icone de impressao - os grupos da
// prancha sao conferidos no "Salvar como" (que tambem imprime)
vi.mock('../../../../frontend/src/components/impressao/MenuSalvar', () => ({
  BotaoSalvar: ({ grupos }: { grupos: { rotulo: string; itens: unknown[] }[] }) => (
    <span data-testid="grupos-prancha">{grupos.map((g) => `${g.rotulo}: ${g.itens.length}`).join(' | ')}</span>
  ),
  MenuSalvarMinhasImagens: () => null,
}))
vi.mock('../../../../frontend/src/components/impressao/MenuPrancha', () => ({
  BotaoComPrancha: (p: { rotulo: string; rotuloAcao: string; onAcao: () => void; semAcao?: boolean; desativado?: boolean }) => (
    <span>
      <button type="button" disabled={p.desativado}>
        {p.rotulo}
      </button>
      {!p.semAcao && (
        <button type="button" onClick={p.onAcao}>
          {p.rotuloAcao}
        </button>
      )}
    </span>
  ),
  // 04/12/2026: o botao "Enviar" (BotaoEnviar, real) usa estes dois
  IconePrancha: () => null,
  DialogoPrancha: () => <div role="dialog" aria-label="prancha simulada" />,
}))

// ---------- OHIF simulado ----------
const OHIF = 'http://ohif.teste'
const janelaOhif = { postMessage: vi.fn() }
const descritorOriginal = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')
function doOhif(data: unknown, origem = OHIF) {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { origin: origem, data }))
  })
}
const enviadas = (tipo: string) => janelaOhif.postMessage.mock.calls.map((c) => c[0]).filter((m) => m.tipo === tipo)

vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', () => ({
  default: ({ ref, ...p }: PropsNativo & { ref?: Ref<{ girar: (g: number) => void; pronto: () => boolean }> }) => {
    nativos[p.estudo] = p
    useImperativeHandle(ref, () => ({ girar: (g: number) => { giros.push([p.estudo, g]) }, pronto: () => nativoPronto.valor }), [p.estudo])
    return <div data-testid="stub-nativo">{`n:${p.estudo}:${p.marcacoes?.length ?? 0}`}</div>
  },
}))
type PropsNativo = {
  estudo: string; marcacoes?: { x: number; y: number }[]; marcacoesSugeridas?: unknown[]; mostrarMarcacoes?: boolean; holofote?: boolean
  focoMarcacao?: number | null; marcacaoIsolada?: number | null; aoIsolarMarcacao?: (i: number) => void; barraOculta?: boolean; aoInfoCalibracao?: (i: unknown) => void
}
const nativos: Record<string, PropsNativo> = {}
const giros: [string, number][] = []
const nativoPronto = { valor: true }

const MARCA = { id: 'a', tipo: 'oval', x: 0.2, y: 0.3, largura: 0.1, altura: 0.2, achado: 'lesao_periapical' }
function item(id: number, comOhif = false, extra: Partial<ItemSequencia> = {}): ItemSequencia {
  return {
    curation_id: id,
    orthanc_reference_id: id * 100,
    numero: id + 4,
    descricao_didatica: id === 2 ? null : `Imagem de teste ${id}`,
    tipo_radiografia: 'periapical',
    viewer_url: comOhif ? `${OHIF}/viewer?StudyInstanceUIDs=1.${id}` : null,
    marcacoes: id === 1 ? [MARCA as never] : [],
    ...extra,
  }
}
const TRES = [item(1), item(2), item(3)]

function servidor(extras: Record<string, Rota> = {}) {
  return servidorFalso({
    'GET /search/*': { status: 404 },
    'GET /search/1/preview': { corpo: {} },
    ...extras,
  })
}
function abrir(itens: ItemSequencia[], opcoes: { indice?: number; descricaoAoLado?: boolean; preferirNativo?: boolean } = {}) {
  const fechar = vi.fn()
  const tela = montarTela(
    <VisualizadorSequencial itens={itens} indiceInicial={opcoes.indice ?? 0} onFechar={fechar} descricaoAoLado={opcoes.descricaoAoLado} preferirNativo={opcoes.preferirNativo} />
  )
  return { fechar, tela }
}
const cabecalho = () => screen.getByText('Imagem', { exact: false, selector: 'div.text-sm' }).textContent
const botao = (nome: string | RegExp) => screen.getByRole('button', { name: nome })

let baixados: string[] = []
beforeEach(() => {
  sessao.perfil = 'estudante'
  for (const k of Object.keys(etiquetas)) delete etiquetas[Number(k)]
  giros.length = 0
  nativoPronto.valor = true
  for (const k of Object.keys(nativos)) delete nativos[k]
  janelaOhif.postMessage.mockClear()
  roteador.push.mockClear()
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { get: () => janelaOhif, configurable: true })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
  window.innerWidth = 1024
  URL.createObjectURL = vi.fn(() => 'blob:previa')
  URL.revokeObjectURL = vi.fn()
  baixados = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    baixados.push(this.download)
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  if (descritorOriginal) Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', descritorOriginal)
  Reflect.deleteProperty(document, 'fullscreenElement')
})

describe('uma imagem por vez', () => {
  beforeEach(() => {
    window.innerWidth = 500 // tela estreita: comeca com 1 imagem
  })

  it('16/12 (Compartilhadas): preferirNativo abre já no visor nativo (Cornerstone)', () => {
    servidor()
    abrir([item(1, true)], { preferirNativo: true })
    // sem clicar no alternador, o visor nativo (com estudo DICOM) ja aparece
    expect(screen.getByTestId('stub-nativo')).toBeTruthy()
  })

  it('cabecalho, setas « » e do teclado, Esc e "Fechar"', async () => {
    const usuario = userEvent.setup()
    const s = servidor()
    const { fechar } = abrir(TRES)
    expect(cabecalho()).toContain('#5')
    expect(cabecalho()).toContain('(1 de 3 selecionadas)')
    expect(screen.getByRole('img', { name: 'Imagem de teste 1' })).toBeTruthy()
    expect((botao(/Estudo anterior/) as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect(s.pedidos.map((p) => p.caminho)).toEqual(expect.arrayContaining(['/search/1/serie-info', '/search/1/preview'])))
    await usuario.click(botao(/Próximo estudo/))
    expect(cabecalho()).toContain('(2 de 3 selecionadas)')
    expect(screen.getByRole('img', { name: 'Imagem #6' })).toBeTruthy() // sem descricao: "Imagem #N"
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    fireEvent.keyDown(document, { key: 'ArrowRight' }) // ja na ultima: fica
    expect(cabecalho()).toContain('(3 de 3 selecionadas)')
    expect((botao(/Próximo estudo/) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(cabecalho()).toContain('(2 de 3 selecionadas)')
    await usuario.click(botao(/Estudo anterior/))
    fireEvent.keyDown(document, { key: 'ArrowLeft' }) // ja na primeira: fica
    expect(cabecalho()).toContain('(1 de 3 selecionadas)')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(fechar).toHaveBeenCalledTimes(1)
    await usuario.click(botao('Fechar'))
    expect(fechar).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('grupos-prancha').textContent).toBe('Todas desta sequência: 3 | As que estão na tela: 1')
  })

  it('tecla K liga as marcacoes (imagem marcada com a previa ja baixada), o selo e o holofote', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(TRES)
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled())
    fireEvent.keyDown(document, { key: 'k' })
    const marcada = screen.getByRole('img', { name: 'Imagem de teste 1' })
    expect(marcada.getAttribute('data-tipo')).toBe('marcada')
    expect(marcada.getAttribute('data-src')).toBe('blob:previa')
    const selo = screen.getByTitle('Ocultar as marcações do curador desta imagem')
    expect(selo.getAttribute('aria-pressed')).toBe('true')
    const holofote = botao('Holofote: escurecer a imagem fora da marcação em destaque')
    await usuario.click(holofote)
    expect(botao('Desligar o holofote').getAttribute('aria-pressed')).toBe('true')
    await usuario.click(selo)
    expect(screen.getByRole('img', { name: 'Imagem de teste 1' }).getAttribute('data-tipo')).toBe('miniatura')
    expect(screen.queryByRole('button', { name: 'Desligar o holofote' })).toBeNull()
    // K com Ctrl, ou digitando num campo, nao mexe
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
    const campo = document.createElement('input')
    document.body.appendChild(campo)
    fireEvent.keyDown(campo, { key: 'K' })
    campo.remove()
    expect(screen.getByRole('img', { name: 'Imagem de teste 1' }).getAttribute('data-tipo')).toBe('miniatura')
    await usuario.click(screen.getByTitle('Mostrar as marcações do curador nesta imagem'))
    expect(screen.getByRole('img', { name: 'Imagem de teste 1' }).getAttribute('data-tipo')).toBe('marcada')
  })

  it('tela cheia: entra ao abrir, o botao alterna e acompanha o navegador', async () => {
    const usuario = userEvent.setup()
    servidor()
    const entrar = vi.fn(async () => {})
    HTMLElement.prototype.requestFullscreen = entrar
    const sair = vi.fn(async () => {})
    document.exitFullscreen = sair
    abrir(TRES)
    expect(entrar).toHaveBeenCalledTimes(1) // ja abre em tela cheia
    await usuario.click(botao('Tela cheia'))
    expect(entrar).toHaveBeenCalledTimes(2)
    Object.defineProperty(document, 'fullscreenElement', { value: document.body, configurable: true })
    act(() => {
      document.dispatchEvent(new Event('fullscreenchange'))
    })
    await usuario.click(botao('Sair da tela cheia'))
    expect(sair).toHaveBeenCalled()
  })

  // 30/11/2026 (pedido do Luciano: abrir em tela cheia): se o navegador
  // recusar ao abrir, a tela cheia entra no primeiro clique dentro dele
  it('tela cheia recusada ao abrir: entra no primeiro clique, uma vez so', async () => {
    servidor()
    let chamadas = 0
    const entrar = vi.fn(async () => {
      chamadas += 1
      if (chamadas === 1) throw new Error('sem gesto da pessoa')
    })
    HTMLElement.prototype.requestFullscreen = entrar
    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true })
    abrir(TRES)
    await act(async () => {})
    expect(entrar).toHaveBeenCalledTimes(1)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Tela cheia' }).parentElement as HTMLElement)
    expect(entrar).toHaveBeenCalledTimes(2)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Tela cheia' }).parentElement as HTMLElement)
    expect(entrar).toHaveBeenCalledTimes(2)
  })

  it('"Ampliar" a descricao: quadro na metade direita e moldura em volta de imagem + quadro', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(TRES)
    await usuario.click(botao('ampliar #5'))
    expect(etiquetas[1].ampliado).toBe(true)
    expect(etiquetas[1].areaAmpliada?.()).toEqual({ left: 504, top: 8, width: 488, height: 584 })
    expect(etiquetas[1].areaPropria?.()).toEqual({ left: 8, top: 8, width: 984, height: 584 })
    // sem OHIF nao ha medida da imagem: a moldura conjunta nao aparece
    expect(document.querySelector('.border-amber-300.fixed')).toBeNull()
    await usuario.click(botao('ampliar #5'))
    expect(etiquetas[1].ampliado).toBe(false)
  })
})

describe('baixar, salvar e enviar por e-mail', () => {
  beforeEach(() => {
    window.innerWidth = 500
  })

  it('baixar esta imagem: com as marcacoes ligadas pede a versao marcada', async () => {
    const usuario = userEvent.setup()
    const s = servidor({ 'GET /search/1/preview?com_marcacao=true': { corpo: {} } })
    abrir(TRES)
    await usuario.click(botao('⬇ Esta imagem'))
    await waitFor(() => expect(baixados).toEqual(['radix-imago-1.png']))
    fireEvent.keyDown(document, { key: 'k' })
    await usuario.click(botao('⬇ Esta imagem'))
    await waitFor(() => expect(baixados).toHaveLength(2))
    expect(s.pedidos.map((p) => p.caminho)).toContain('/search/1/preview?com_marcacao=true')
  })

  it('arquivo inexistente: avisa sem "Tentar de novo"; servidor em pane: avisa e permite repetir', async () => {
    const usuario = userEvent.setup()
    let resposta: Rota = { status: 404 }
    servidor({ 'GET /search/2/preview': () => resposta as never })
    abrir(TRES, { indice: 1 })
    await usuario.click(botao('⬇ Esta imagem'))
    expect(await screen.findByText('Não foi possível baixar o arquivo.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
    resposta = { status: 500 }
    await usuario.click(botao('⬇ Esta imagem'))
    expect(await screen.findByText(/o servidor não respondeu/)).toBeTruthy()
    resposta = { corpo: {} }
    await usuario.click(botao('Tentar de novo'))
    await waitFor(() => expect(baixados).toEqual(['radix-imago-2.png']))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('servidor fora do ar: tenta 3 vezes e depois oferece "Tentar de novo"', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const s = servidor({ 'GET /search/2/preview': 'SEM_CONEXAO' })
    abrir(TRES, { indice: 1 })
    fireEvent.click(botao('⬇ Esta imagem'))
    await vi.advanceTimersByTimeAsync(3000)
    vi.useRealTimers()
    expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
    expect(s.pedidos.filter((p) => p.caminho === '/search/2/preview')).toHaveLength(3)
  })

  it('serie (tomografia): botoes de ZIP das imagens e do DICOM; e-mail so pela prancha', async () => {
    const usuario = userEvent.setup()
    servidor({
      'GET /search/1/serie-info': { corpo: { eh_serie: true, total_cortes: 12 } },
      'GET /search/1/download/imagens.zip': { corpo: {} },
      'GET /search/1/download/dicom.zip': { corpo: {} },
    })
    abrir(TRES)
    await usuario.click(await screen.findByRole('button', { name: '⬇ Baixar imagens do estudo (ZIP, 12 imagens de todas as séries)' }))
    await usuario.click(botao('⬇ Baixar DICOM (ZIP)'))
    await waitFor(() => expect(baixados).toEqual(['radix-imago-1-imagens.zip', 'radix-imago-1-dicom.zip']))
    expect(screen.queryByRole('menuitem', { name: 'Esta imagem' })).toBeNull()
    // sem estudo no OHIF (sem endereco do visualizador): sem botao da Estacao
    expect(screen.queryByRole('link', { name: 'Estação de trabalho' })).toBeNull()
  })

  it('tomografia (opção A, 20/12): abre no visor nativo com "Abrir na Estação"; o botão abre a Estação (ficha + barra) e "Visualizador" volta ao nativo', async () => {
    const usuario = userEvent.setup()
    sessao.perfil = 'curador'
    const SERIES = { corpo: { series: [{ series_instance_uid: '1.1.9', series_number: '1', modality: 'CT', total_instancias: 12 }] } }
    servidor({
      'GET /search/1/serie-info': { corpo: { eh_serie: true, total_cortes: 12 } },
      'GET /search/1/series': SERIES,
      'POST /saved-images/1': { corpo: {} },
    })
    const { fechar } = abrir([item(1, true)])
    // opção A: por padrão NÃO abre a Estação; fica no visor nativo (rola cortes)
    expect(await screen.findByTestId('stub-nativo')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Estação falsa' })).toBeNull()
    // o botão "Abrir na Estação" (dica "Abrir a Estação") abre a Estação 3D
    const abrirEstacao = botao('Estação de trabalho')
    expect(abrirEstacao.title).toMatch(/Abrir a Estação/)
    await usuario.click(abrirEstacao)
    const estacao = await screen.findByRole('region', { name: 'Estação falsa' })
    expect(estacao.dataset.estudo).toBe('1.1')
    expect(estacao.dataset.serie).toBe('1.1.9')
    expect(estacao.dataset.gera).toBe('true')
    // a ficha e a barra com as acoes de sempre continuam na Estacao
    expect(within(screen.getByRole('group', { name: 'ficha na estação' })).getByRole('button', { name: 'ampliar #5' })).toBeTruthy()
    const barra = screen.getByRole('group', { name: 'barra da estação' })
    await usuario.click(within(barra).getByRole('button', { name: '★ Minhas imagens' }))
    expect((await within(barra).findByRole('status')).textContent).toBe('Imagem salva em "Minhas imagens".')
    // com a Estacao na tela, as teclas sao dela: Esc nao fecha o visualizador
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(fechar).not.toHaveBeenCalled()
    // "Visualizador": volta ao visor nativo
    await usuario.click(within(estacao).getByRole('button', { name: 'Visualizador' }))
    expect(screen.queryByRole('region', { name: 'Estação falsa' })).toBeNull()
    expect(await screen.findByTestId('stub-nativo')).toBeTruthy()
  })

  it('tomografia na sequencia: abre no nativo; a Estação é a pedido; sem lista de series fica no visualizador', async () => {
    const usuario = userEvent.setup()
    servidor({
      'GET /search/2/serie-info': { corpo: { eh_serie: true, total_cortes: 12 } },
      'GET /search/2/series': { corpo: { series: [] } },
    })
    window.innerWidth = 500 // celular: uma imagem por vez
    const { fechar } = abrir([item(1), item(2, true), item(3, true)], { indice: 1 })
    // a #2 (indice 1) é tomografia: abre no nativo (cabeçalho "#6")
    expect(await screen.findByTestId('stub-nativo')).toBeTruthy()
    expect(cabecalho()).toContain('#6')
    expect(screen.queryByRole('region', { name: 'Estação falsa' })).toBeNull()
    // abre a Estação a pedido; sem lista de series a Estação escolhe (serie vazia)
    await usuario.click(botao('Estação de trabalho'))
    const estacao = await screen.findByRole('region', { name: 'Estação falsa' })
    expect(estacao.dataset.serie).toBe('')
    expect(estacao.dataset.gera).toBe('false') // estudante
    // "Visualizador" volta ao nativo; daí a seta » vai para a #3
    await usuario.click(within(estacao).getByRole('button', { name: 'Visualizador' }))
    await screen.findByTestId('stub-nativo')
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    // a #3 e tomografia, mas a lista de series nao chega (404): fica no visualizador
    await waitFor(() => expect(cabecalho()).toContain('#7'))
    expect(screen.queryByRole('region', { name: 'Estação falsa' })).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(fechar).toHaveBeenCalled()
  })

  it('tomografia na grade (varias imagens lado a lado): nao abre a Estacao', async () => {
    servidor({
      'GET /search/1/serie-info': { corpo: { eh_serie: true, total_cortes: 12 } },
      'GET /search/1/series': { corpo: { series: [] } },
    })
    window.innerWidth = 1024 // notebook: abre em grade 1x2
    abrir([item(1, true), item(2, true)])
    expect(await screen.findByRole('button', { name: 'Estação de trabalho' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Estação falsa' })).toBeNull()
  })

  it('salvar em Minhas imagens: confirma e trava o botao; erros explicam', async () => {
    const usuario = userEvent.setup()
    let resposta: Rota = { status: 409, corpo: { detail: 'Imagem já está salva.' } }
    servidor({ 'POST /saved-images/1': () => resposta as never })
    abrir(TRES)
    await usuario.click(botao('★ Minhas imagens'))
    expect(await screen.findByText('Imagem já está salva.')).toBeTruthy()
    resposta = 'SEM_CONEXAO'
    await usuario.click(botao('★ Minhas imagens'))
    expect(await screen.findByText('Não foi possível salvar a imagem.')).toBeTruthy()
    resposta = { corpo: {} }
    await usuario.click(botao('★ Minhas imagens'))
    expect(await screen.findByText('Imagem salva em "Minhas imagens".')).toBeTruthy()
    expect((botao('✓ Salva') as HTMLButtonElement).disabled).toBe(true)
  })

  it('salvar ou enviar com a sessao vencida leva ao login', async () => {
    const usuario = userEvent.setup()
    servidor({ 'POST /saved-images/1': { status: 401 }, 'POST /search/1/send-email': { status: 401 } })
    abrir(TRES)
    await usuario.click(botao('★ Minhas imagens'))
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/login'))
    await usuario.click(botao('Enviar'))
    await usuario.click(await screen.findByRole('menuitem', { name: 'Esta imagem' }))
    await usuario.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }))
    await waitFor(() => expect(roteador.push).toHaveBeenCalledTimes(2))
  })

  it('enviar por e-mail: pergunta antes; cancelar nao envia; confirmar envia e mostra a resposta', async () => {
    const usuario = userEvent.setup()
    let resposta: Rota = { corpo: { mensagem: 'Enviada para o seu e-mail.' } }
    const s = servidor({ 'POST /search/1/send-email*': () => resposta as never })
    abrir(TRES)
    await usuario.click(botao('Enviar'))
    await usuario.click(await screen.findByRole('menuitem', { name: 'Esta imagem' }))
    const pergunta = screen.getByRole('alertdialog')
    expect(pergunta.textContent).toContain('Esta imagem vai para o e-mail cadastrado na sua conta.')
    await usuario.click(within(pergunta).getByText('Cancelar', { selector: 'button[data-acao="cancelar"]' }))
    expect(s.alteracoes()).toHaveLength(0)

    await usuario.click(botao('Enviar'))
    await usuario.click(await screen.findByRole('menuitem', { name: 'Esta imagem' }))
    await usuario.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }))
    expect(await screen.findByText('Enviada para o seu e-mail.')).toBeTruthy()

    resposta = { corpo: {} } // sem mensagem do servidor: texto padrao
    await usuario.click(botao('Enviar'))
    await usuario.click(await screen.findByRole('menuitem', { name: 'Esta imagem' }))
    await usuario.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }))
    expect(await screen.findByText('Imagem enviada por e-mail.')).toBeTruthy()

    resposta = { status: 502, corpo: { detail: 'SMTP fora do ar' } }
    await usuario.click(botao('Enviar'))
    await usuario.click(await screen.findByRole('menuitem', { name: 'Esta imagem' }))
    await usuario.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }))
    expect(await screen.findByText('SMTP fora do ar')).toBeTruthy()

    resposta = 'SEM_CONEXAO'
    fireEvent.keyDown(document, { key: 'k' }) // com marcacao: pede a versao marcada
    await usuario.click(botao('Enviar'))
    await usuario.click(await screen.findByRole('menuitem', { name: 'Esta imagem' }))
    await usuario.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Sim, enviar' }))
    expect(await screen.findByText('Não foi possível enviar por e-mail.')).toBeTruthy()
    expect(s.alteracoes().at(-1)?.caminho).toBe('/search/1/send-email?com_marcacao=true')
  })
})

// BUG-17 (06/12/2026): na 1a vez de cada imagem pergunta se grava para todos
const gravarParaTodos = async () => fireEvent.click(await screen.findByRole('button', { name: 'Gravar para todos' }))

describe('girar a imagem (tecla R)', () => {
  beforeEach(() => {
    window.innerWidth = 500
  })
  const giro = () => (document.querySelector('[style*="rotate"]') as HTMLElement | null)?.style.transform ?? ''

  it('estudante: gira so na tela, sem gravar', async () => {
    const s = servidor()
    abrir(TRES)
    await act(async () => {}) // le a sessao
    fireEvent.keyDown(window, { key: 'r' })
    expect(giro()).toBe('rotate(90deg)')
    expect(botao('Gira a imagem 90° só nesta tela (atalho R)')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'R', ctrlKey: true }) // Ctrl+R e do navegador
    expect(giro()).toBe('rotate(90deg)')
    await new Promise((r) => setTimeout(r, 800))
    expect(s.alteracoes()).toHaveLength(0)
  })

  it('curador: dois cliques em "R" viram um pedido de 180°; deu certo, a imagem volta a 0° (arquivo ja girado)', async () => {
    sessao.perfil = 'curador'
    const s = servidor({ 'POST /curation/ficha/1/girar': { corpo: {} } })
    abrir(TRES)
    const r = await screen.findByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.click(r)
    fireEvent.click(r)
    await gravarParaTodos()
    await waitFor(() => expect(giro()).toBe('rotate(180deg)'))
    await waitFor(() => expect(s.alteracoes()).toEqual([{ metodo: 'POST', caminho: '/curation/ficha/1/girar', corpo: { graus: 180 } }]))
    await waitFor(() => expect(giro()).toBe(''))
  })

  it('curador: o servidor recusa, a imagem volta e o motivo aparece', async () => {
    sessao.perfil = 'administrador'
    let resposta: Rota = { status: 422, corpo: { detail: 'Imagem bloqueada.' } }
    servidor({ 'POST /curation/ficha/1/girar': () => resposta as never })
    abrir(TRES)
    await screen.findByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    await gravarParaTodos()
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Imagem bloqueada.')
    expect(giro()).toBe('') // volta a posicao original
    resposta = 'SEM_CONEXAO'
    fireEvent.keyDown(window, { key: 'r' })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Não foi possível girar a imagem.'))
  })

  it('BUG-17: curador escolhe "Só nesta tela": gira sem gravar', async () => {
    sessao.perfil = 'curador'
    const s = servidor({ 'POST /curation/ficha/1/girar': { corpo: {} } })
    abrir(TRES)
    fireEvent.click(await screen.findByRole('button', { name: /Grava o giro na imagem/ }))
    expect(await screen.findByText('Girar a imagem para todos?')).toBeTruthy()
    // 07/12/2026 (reconferencia, item C-2): a pergunta fica ACIMA do quadro
    // "Curadoria da imagem" (camada 250) - antes ficava por baixo dele
    expect(Number(/z-\[(\d+)\]/.exec(screen.getByRole('alertdialog').className)?.[1])).toBeGreaterThan(250)
    fireEvent.click(document.querySelector('[data-acao="cancelar"]') as HTMLElement)
    await waitFor(() => expect(giro()).toBe('rotate(90deg)'))
    await new Promise((r) => setTimeout(r, 800))
    expect(s.alteracoes()).toHaveLength(0)
  })

  it('digitando num campo, "r" nao gira', async () => {
    servidor()
    abrir(TRES)
    const campo = document.createElement('textarea')
    document.body.appendChild(campo)
    fireEvent.keyDown(campo, { key: 'r' })
    campo.remove()
    expect(giro()).toBe('')
  })
})

describe('grade: varias imagens lado a lado (sem OHIF)', () => {
  it('botao "Enviar" (04/12): na grade, "outra pessoa" fica pelo quadro de cada imagem; com uma imagem, abre o formulario', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(TRES)
    await usuario.click(botao('Enviar'))
    const outra = screen.getByRole('menuitem', { name: /Escolher pessoa/ }) as HTMLButtonElement
    expect(outra.disabled).toBe(true)
    expect(outra.title).toBe('Na grade, use o quadro de cada imagem para enviar')
    await usuario.click(botao('Enviar'))
    fireEvent.doubleClick(botao('Ir para imagem #6'))
    await usuario.click(botao('Enviar'))
    await usuario.click(screen.getByRole('menuitem', { name: /Escolher pessoa/ }))
    const painel = screen.getByRole('dialog', { name: 'Para outra pessoa do Rádix' })
    expect(within(painel).getByRole('combobox', { name: 'Nome ou e-mail da pessoa' })).toBeTruthy()
    await usuario.click(within(painel).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog', { name: 'Para outra pessoa do Rádix' })).toBeNull()
  })

  it('celulas clicaveis, paginas com « », clique duplo abre so a imagem', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(TRES)
    expect(cabecalho()).toContain('(imagens 1–2 de 3 selecionadas)')
    const c6 = botao('Ir para imagem #6')
    expect(botao('Ir para imagem #5').getAttribute('aria-pressed')).toBe('true')
    await usuario.click(c6)
    expect(c6.getAttribute('aria-pressed')).toBe('true')
    expect(cabecalho()).toContain('#6')
    fireEvent.keyDown(botao('Ir para imagem #5'), { key: 'Enter' })
    expect(botao('Ir para imagem #5').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('grupos-prancha').textContent).toBe('Todas desta sequência: 3 | As que estão na tela: 2')
    expect(screen.queryByText('anexos')).toBeNull() // anexos so com uma imagem
    await usuario.click(botao(/Próximo estudo/))
    expect(cabecalho()).toContain('(imagens 3–3 de 3 selecionadas)')
    expect(document.querySelectorAll('[data-celula]')).toHaveLength(2) // a segunda fica vazia
    expect((botao(/Próximo estudo/) as HTMLButtonElement).disabled).toBe(true)
    await usuario.click(botao(/Estudo anterior/))
    expect(cabecalho()).toContain('(imagens 1–2 de 3 selecionadas)')
    fireEvent.doubleClick(botao('Ir para imagem #6'))
    expect(cabecalho()).toContain('(2 de 3 selecionadas)')
    expect(screen.getByText('anexos')).toBeTruthy()
  })

  it('layout 2x2 e girar na celula; marcacao ligada mostra a imagem marcada na celula', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(TRES, { indice: 2 })
    await usuario.click(botao('layout 2x2'))
    expect(cabecalho()).toContain('(imagens 1–3 de 3 selecionadas)')
    expect(cabecalho()).toContain('#5') // volta ao inicio da pagina
    await usuario.click(screen.getAllByRole('button', { name: 'Gira a imagem 90° só nesta tela (atalho R)' })[1])
    expect(cabecalho()).toContain('#6')
    expect((document.querySelector('[data-celula="1"] [style*="rotate"]') as HTMLElement).style.transform).toBe('rotate(90deg)')
    fireEvent.keyDown(document, { key: 'K' })
    expect(within(document.querySelector('[data-celula="0"]') as HTMLElement).getByRole('img').getAttribute('data-tipo')).toBe('marcada')
  })

  it('ampliar a descricao da imagem da esquerda: o quadro ocupa a celula da direita', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(TRES)
    await usuario.click(botao('ampliar #5'))
    expect(etiquetas[1].areaAmpliada?.()).toEqual({ left: 0, top: 0, width: 1000, height: 600 }) // celula vizinha (medida simulada)
    await usuario.click(botao('abrir layouts')) // abrir o seletor de layout fecha o quadro ampliado
    expect(etiquetas[1].ampliado).toBe(false)
    await usuario.click(botao('ampliar #6'))
    expect(etiquetas[2].ampliado).toBe(true)
    // moldura em volta da imagem e do quadro
    await waitFor(() => expect(document.querySelector('div.fixed.border-amber-300')).not.toBeNull())
  })
})

describe('com o OHIF (estudos DICOM)', () => {
  const COM_OHIF = [item(1, true), item(2, true), item(3, true)]

  it('grade no OHIF: um iframe com os estudos da pagina; o OHIF avisa qual estudo esta ativo', async () => {
    servidor()
    abrir(COM_OHIF, { preferirNativo: false })
    const quadro = screen.getByTitle('Visualizador com 2 imagens lado a lado') as HTMLIFrameElement
    const url = new URL(quadro.src)
    expect(url.origin).toBe(OHIF)
    expect(url.searchParams.get('StudyInstanceUIDs')).toBe('1.1,1.2')
    expect(url.searchParams.get('radixGrade')).toBe('1x2')
    expect(quadro.src).toContain('StudyInstanceUIDs=1.1,1.2') // virgula sem codificar
    doOhif({ tipo: 'radix-estudo-ativo', estudo: '1.2' })
    expect(cabecalho()).toContain('#6')
    doOhif({ tipo: 'radix-estudo-ativo', estudo: '1.1' }, 'http://outro.site') // outro endereco: ignorado
    doOhif({ tipo: 'outra-coisa', estudo: '1.1' })
    doOhif({ tipo: 'radix-estudo-ativo', estudo: '9.9' }) // estudo que nao esta na lista
    expect(cabecalho()).toContain('#6')
  })

  it('manda as marcacoes ao OHIF: com o texto de cada uma, quais estao visiveis, foco e holofote', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(COM_OHIF, { preferirNativo: false })
    const ultima = () => enviadas('radix-marcacoes').at(-1)
    expect(ultima().estudos['1.1'][0].texto).toMatch(/^Marcação 1: /)
    expect(ultima().estudos['1.2']).toEqual([])
    expect(ultima().visiveis).toEqual([])
    fireEvent.keyDown(document, { key: 'k' })
    expect(ultima().visiveis).toEqual(['1.1'])
    await usuario.click(botao('focar #5'))
    expect(ultima().foco).toEqual({ uid: '1.1', indice: 0 })
    await usuario.click(botao('desfocar #5'))
    expect(ultima().foco).toBeNull()
    janelaOhif.postMessage.mockClear()
    doOhif({ tipo: 'radix-ohif-pronto' }) // o OHIF acabou de abrir: reenvia
    expect(enviadas('radix-marcacoes')).toHaveLength(1)
    janelaOhif.postMessage.mockClear()
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(enviadas('radix-marcacoes')).toHaveLength(1)
  })

  it('isolar uma marcacao: liga as marcacoes da imagem e pede ao OHIF para isolar', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(COM_OHIF, { preferirNativo: false })
    await usuario.click(botao('isolar #5'))
    expect(enviadas('radix-isolar')).toEqual([{ tipo: 'radix-isolar', uid: '1.1', indice: 0 }])
    expect(enviadas('radix-marcacoes').at(-1).visiveis).toEqual(['1.1'])
  })

  it('o OHIF informa onde cada imagem esta: o "i" usa essas medidas (ate 25, so numeros validos)', async () => {
    servidor()
    abrir(COM_OHIF, { preferirNativo: false })
    doOhif({
      tipo: 'radix-quadros',
      quadros: [{ x: 510, y: 60, w: 480, h: 500 }, { x: 10, y: 60, w: 480, h: 500 }, { x: 'x' }, null],
    })
    // ordenados pela posicao: o primeiro da esquerda e a celula 0
    expect(etiquetas[1].areaPropria?.()).toEqual({ left: 10, top: 60, width: 480, height: 500 })
    expect(etiquetas[2].areaPropria?.()).toEqual({ left: 510, top: 60, width: 480, height: 500 })
    // quadro ampliado da celula da direita fica sobre a celula da esquerda
    expect(etiquetas[2].areaAmpliada?.()).toEqual({ left: 10, top: 60, width: 480, height: 500 })
  })

  it('uma imagem no OHIF: series da pasta (‹ ›), dica do OHIF e quadro ampliado ao lado da imagem', async () => {
    const usuario = userEvent.setup()
    window.innerWidth = 500
    servidor({
      'GET /search/1/series': {
        corpo: {
          series: [
            { series_instance_uid: 's1', series_number: '1', modality: 'CT', total_instancias: 10 },
            { series_instance_uid: 's2', series_number: '2', modality: 'CT', total_instancias: 0 },
          ],
        },
      },
    })
    abrir(COM_OHIF, { descricaoAoLado: true, preferirNativo: false })
    expect(await screen.findByText(/Série 1 de 2/)).toBeTruthy()
    expect(cabecalho()).toContain('(10 cortes)')
    const quadro = () => screen.getByTitle('Visualizador OHIF - Imagem #5') as HTMLIFrameElement
    expect(quadro().src).toBe(`${OHIF}/viewer?StudyInstanceUIDs=1.1&SeriesInstanceUIDs=s1&radixRecolherEstudos=1&radixTeclaR=1`)
    expect((botao('Série (pasta) anterior deste estudo') as HTMLButtonElement).disabled).toBe(true)
    await usuario.click(botao('Próxima série (pasta) deste estudo'))
    expect(quadro().src).toContain('SeriesInstanceUIDs=s2')
    expect(cabecalho()).not.toContain('cortes')
    await usuario.click(botao('Próxima série (pasta) deste estudo')) // ja na ultima
    await usuario.click(botao('Série (pasta) anterior deste estudo'))
    expect(quadro().src).toContain('SeriesInstanceUIDs=s1')
    await usuario.click(botao('Série (pasta) anterior deste estudo'))

    // "Expandir" de Minhas imagens: o quadro da descricao ja abre ampliado
    expect(etiquetas[1].ampliado).toBe(true)
    // sem as medidas do OHIF: metade direita, abaixo da barra do OHIF
    expect(etiquetas[1].areaAmpliada?.()).toEqual({ left: 504, top: 64, width: 488, height: 528 })
    expect(etiquetas[1].areaPropria?.()).toEqual({ left: 8, top: 64, width: 984, height: 528 })
    doOhif({ tipo: 'radix-quadros', quadros: [{ x: 10, y: 20, w: 300, h: 200 }] })
    expect(etiquetas[1].areaAmpliada?.()).toEqual({ left: 318, top: 20, width: 672, height: 200 })
    // tomografia (30/11/2026): o exame ocupa 4 quadros no OHIF (2 x 2); o quadro
    // ampliado fica a direita do CONJUNTO, com a altura toda - nao em cima do sagital
    doOhif({ tipo: 'radix-quadros', quadros: [
      { x: 10, y: 20, w: 150, h: 100 }, { x: 165, y: 20, w: 150, h: 100 },
      { x: 10, y: 125, w: 150, h: 100 }, { x: 165, y: 125, w: 150, h: 100 },
    ] })
    expect(etiquetas[1].areaAmpliada?.()).toEqual({ left: 323, top: 20, width: 667, height: 205 })
    expect(etiquetas[1].areaPropria?.()).toEqual({ left: 10, top: 20, width: 305, height: 205 })
    doOhif({ tipo: 'radix-quadros', quadros: [{ x: 10, y: 20, w: 300, h: 200 }] })
    // espaco reservado a direita para o OHIF centralizar a imagem
    janelaOhif.postMessage.mockClear()
    doOhif({ tipo: 'radix-ohif-pronto' })
    expect(enviadas('radix-marcacoes')[0].espacoDireita).toBe(500)
    await waitFor(() => expect(document.querySelector('div.fixed.border-amber-300')).not.toBeNull())
  })

  it('girar no OHIF (curador): manda o comando ao OHIF e grava; gravou, as marcacoes passam a ser as giradas', async () => {
    window.innerWidth = 500
    sessao.perfil = 'curador'
    const s = servidor({ 'POST /curation/ficha/1/girar': { corpo: {} } })
    abrir(COM_OHIF, { preferirNativo: false })
    await screen.findByRole('button', { name: /Grava o giro na imagem/ })
    doOhif({ tipo: 'radix-tecla-girar' }) // tecla R apertada dentro do OHIF
    await gravarParaTodos()
    await waitFor(() => expect(enviadas('radix-comando')).toHaveLength(1))
    expect(enviadas('radix-comando')).toEqual([{ tipo: 'radix-comando', comando: 'rotateViewportCW', uid: '1.1' }])
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    // gravou: a ficha passa a ter as marcacoes giradas 90 graus
    const girada = girarMarcacoes([MARCA as never], 90)[0] as unknown as { x: number; y: number }
    await waitFor(() => expect(etiquetas[1].marcacoes?.[0]).toMatchObject({ x: girada.x, y: girada.y }))
    expect([girada.x, girada.y]).not.toEqual([MARCA.x, MARCA.y])
    // o OHIF ja mostra a imagem girada: as marcacoes vao "desgiradas" para casar com o arquivo carregado
    const ultima = enviadas('radix-marcacoes').at(-1).estudos['1.1'][0]
    expect([ultima.x, ultima.y]).toEqual([MARCA.x, MARCA.y].map((v) => expect.closeTo(v, 6)))
  })

  it('girar no OHIF e o servidor recusa: desfaz o giro no OHIF', async () => {
    window.innerWidth = 500
    sessao.perfil = 'suporte'
    servidor({ 'POST /curation/ficha/1/girar': { status: 500 } })
    abrir(COM_OHIF, { preferirNativo: false })
    await screen.findByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    await gravarParaTodos()
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Não foi possível girar a imagem.')
    expect(enviadas('radix-comando').map((m) => m.comando)).toEqual(['rotateViewportCW', 'rotateViewportCCW'])
  })
})

// 29/11/2026 (relatorio, ponto 08): "Ver imagem selecionada em sequencia" abre
// num clique so com imagem a esquerda, dados da curadoria a direita e as
// marcacoes do curador ligadas; navegar mantem o layout.
describe('ponto 08: abrir com o painel da curadoria', () => {
  it('uma imagem por vez, quadro da curadoria aberto e marcacoes ligadas; navegar mantem', async () => {
    servidor()
    abrir(TRES, { descricaoAoLado: true })
    await waitFor(() => expect(etiquetas[1]?.ampliado).toBe(true))
    expect(screen.getByTitle('Ocultar as marcações do curador desta imagem').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('img', { name: 'Imagem de teste 1' }).getAttribute('data-tipo')).toBe('marcada')
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    await waitFor(() => expect(etiquetas[2]?.ampliado).toBe(true))
  })

  it('sem descricaoAoLado continua como antes (marcacoes desligadas)', async () => {
    servidor()
    abrir(TRES)
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled())
    expect(screen.queryByTitle('Ocultar as marcações do curador desta imagem')).toBeNull()
  })
})

describe('alternador OHIF / nativo (imagem unica)', () => {
  it('imagem unica com estudo: o botao Nativo troca o OHIF pelo visor nativo', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir([item(1, true)], { preferirNativo: false })
    expect(document.querySelector('iframe')).toBeTruthy()
    await usuario.click(botao(/Nativo/i))
    expect(screen.getByTestId('stub-nativo').textContent).toBe('n:1.1:1')
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('imagem sem estudo (sem OHIF): nao ha alternador', () => {
    servidor()
    abrir([item(1, false)])
    expect(screen.queryByRole('button', { name: /Nativo/i })).toBeNull()
  })

  it('grade pequena (2 estudos): Nativo mostra o grid nativo, um visor por estudo', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir([item(1, true), item(2, true)], { preferirNativo: false }) // grade padrao 1x2 -> grade do OHIF
    expect(document.querySelector('iframe')).toBeTruthy()
    await usuario.click(botao(/Nativo/i))
    expect(screen.getAllByTestId('stub-nativo')).toHaveLength(2)
    expect(document.querySelector('iframe')).toBeNull()
  })
})

describe('RDX-311: mosaico no visualizador nativo, em todos os tamanhos', () => {
  const doze = () => Array.from({ length: 12 }, (_, k) => item(k + 1, true))
  const ativa = () => document.querySelector('[data-ativa]')?.getAttribute('data-celula')

  it('10 imagens: todas no nativo; tocar numa a escolhe, e só ela mostra a barra; as setas trocam de página', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(doze())
    await usuario.click(botao('layout 2x5'))
    expect(screen.getAllByTestId('stub-nativo')).toHaveLength(10)
    expect(document.querySelector('iframe')).toBeNull()
    expect(ativa()).toBe('0')
    fireEvent.pointerDown(screen.getAllByTestId('stub-nativo')[6])
    expect(ativa()).toBe('6')
    expect(cabecalho()).toContain('#11')
    expect(Object.values(nativos).filter((n) => !n.barraOculta).map((n) => n.estudo)).toEqual(['1.7'])
    // a seta seguia com o layout de antes (1x2) e nao saia da pagina
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(screen.getAllByTestId('stub-nativo').map((n) => n.textContent)).toEqual(['n:1.11:0', 'n:1.12:0'])
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(screen.getAllByTestId('stub-nativo')).toHaveLength(10)
    // clique duplo na imagem abre so ela; num botao do quadro, nao
    fireEvent.doubleClick(botao('ampliar #7'))
    fireEvent.doubleClick(screen.getByText('informações #7')) // o quadro de informacoes, por cima da tela
    expect(screen.getAllByTestId('stub-nativo')).toHaveLength(10)
    fireEvent.pointerDown(screen.getAllByTestId('stub-nativo')[2])
    fireEvent.doubleClick(screen.getAllByTestId('stub-nativo')[2])
    expect(screen.getAllByTestId('stub-nativo').map((n) => n.textContent)).toEqual(['n:1.3:0'])
  })

  it('com 4 imagens cada quadro tem a sua barra; as setas dentro da barra de cortes não trocam a página', async () => {
    const usuario = userEvent.setup()
    servidor()
    abrir(doze())
    await usuario.click(botao('layout 2x2'))
    expect(Object.values(nativos).some((n) => n.barraOculta)).toBe(false)
    const barra = document.createElement('input')
    document.body.append(barra)
    fireEvent.keyDown(barra, { key: 'ArrowRight' })
    barra.remove()
    expect(cabecalho()).toContain('#5')
  })

  it('marcações: ligar e desligar com K, destacar, holofote e isolar; Esc mostra todas antes de fechar', async () => {
    const usuario = userEvent.setup()
    servidor()
    const { fechar } = abrir([item(1, true, { marcacoes_locais: [{ ...MARCA, id: 'l' }] as never }), item(2, true)])
    expect(nativos['1.1']).toMatchObject({ mostrarMarcacoes: false, marcacaoIsolada: null, focoMarcacao: null })
    expect(nativos['1.1'].marcacoesSugeridas).toHaveLength(1) // as de quem respondeu o compartilhamento
    fireEvent.keyDown(document, { key: 'k' })
    expect(nativos['1.1'].mostrarMarcacoes).toBe(true)
    fireEvent.keyDown(document, { key: 'k' })
    expect(nativos['1.1'].mostrarMarcacoes).toBe(false)
    await usuario.click(botao('focar #5'))
    expect(nativos['1.1'].focoMarcacao).toBe(0)
    expect(nativos['1.2'].focoMarcacao).toBeNull()
    await usuario.click(botao('desfocar #5'))
    await usuario.click(botao('isolar #5'))
    expect(nativos['1.1']).toMatchObject({ mostrarMarcacoes: true, marcacaoIsolada: 0 })
    act(() => nativos['1.1'].aoIsolarMarcacao?.(0)) // clique na propria marcacao: volta
    expect(nativos['1.1'].marcacaoIsolada).toBeNull()
    act(() => nativos['1.1'].aoIsolarMarcacao?.(0))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(nativos['1.1'].marcacaoIsolada).toBeNull()
    expect(fechar).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(fechar).toHaveBeenCalledTimes(1)
    await usuario.click(screen.getByRole('button', { name: /[Hh]olofote/ }))
    expect(nativos['1.1'].holofote).toBe(true)
  })

  it('R gira a imagem escolhida; o curador grava, e as marcações continuam no lugar do arquivo já aberto', async () => {
    sessao.perfil = 'curador'
    const s = servidor({ 'POST /curation/ficha/1/girar': { corpo: {} } })
    abrir([item(1, true), item(2, true)])
    await screen.findAllByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    await gravarParaTodos()
    await waitFor(() => expect(giros).toEqual([['1.1', 90]]))
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    const girada = girarMarcacoes([MARCA as never], 90)[0]
    await waitFor(() => expect(etiquetas[1].marcacoes?.[0]).toMatchObject({ x: girada.x, y: girada.y }))
    expect(nativos['1.1'].marcacoes![0].x).toBeCloseTo(MARCA.x, 6)
    // o visor carregou de novo (ex.: Tentar de novo): agora tem o arquivo girado
    act(() => nativos['1.1'].aoInfoCalibracao?.({}))
    expect(nativos['1.1'].marcacoes![0].x).toBeCloseTo(girada.x, 6)
  })

  it('uma imagem só também gira no nativo, e volta se o servidor recusar', async () => {
    window.innerWidth = 500
    sessao.perfil = 'suporte'
    servidor({ 'POST /curation/ficha/1/girar': { status: 500 } })
    abrir([item(1, true)])
    await screen.findByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    await gravarParaTodos()
    await screen.findByRole('alert')
    expect(giros).toEqual([['1.1', 90], ['1.1', -90]])
  })

  it('trocou para o OHIF depois de gravar o giro: ele abre o arquivo já girado, e as marcações vão giradas', async () => {
    const usuario = userEvent.setup()
    sessao.perfil = 'curador'
    const s = servidor({ 'POST /curation/ficha/1/girar': { corpo: {} } })
    abrir([item(1, true), item(2, true)])
    await screen.findAllByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    await gravarParaTodos()
    await waitFor(() => expect(s.alteracoes()).toHaveLength(1))
    const girada = girarMarcacoes([MARCA as never], 90)[0]
    await waitFor(() => expect(etiquetas[1].marcacoes?.[0]).toMatchObject({ x: girada.x, y: girada.y }))
    await usuario.click(botao('OHIF'))
    await waitFor(() => expect(enviadas('radix-marcacoes').at(-1).estudos['1.1'][0].x).toBeCloseTo(girada.x, 6))
  })

  it('imagem fechada e reaberta antes de o servidor recusar: não gira ao contrário', async () => {
    sessao.perfil = 'curador'
    let recusar = () => {}
    servidor({ 'POST /curation/ficha/1/girar': { status: 500 } })
    const responder = globalThis.fetch
    globalThis.fetch = (async (...pedido: Parameters<typeof fetch>) => {
      if (String(pedido[0]).endsWith('/girar')) await new Promise<void>((ok) => { recusar = ok })
      return responder(...pedido)
    }) as typeof fetch
    abrir([1, 2, 3, 4].map((n) => item(n, true)))
    await screen.findAllByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    await gravarParaTodos()
    await waitFor(() => expect(giros).toEqual([['1.1', 90]]))
    await new Promise((ok) => setTimeout(ok, 800)) // a gravacao espera 0,7 s
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    recusar()
    await screen.findByRole('alert')
    expect(giros).toEqual([['1.1', 90]])
  })

  it('sem imagem no quadro, R não grava nada', async () => {
    sessao.perfil = 'curador'
    nativoPronto.valor = false
    const s = servidor({ 'POST /curation/ficha/1/girar': { corpo: {} } })
    abrir([item(1, true), item(2, true)])
    await screen.findAllByRole('button', { name: /Grava o giro na imagem/ })
    fireEvent.keyDown(window, { key: 'r' })
    expect(screen.queryByRole('button', { name: 'Gravar para todos' })).toBeNull()
    expect(giros).toEqual([])
    expect(s.alteracoes()).toHaveLength(0)
  })

  it('Esc com uma marcação isolada só em outra página fecha de uma vez', async () => {
    const usuario = userEvent.setup()
    servidor()
    const { fechar } = abrir([1, 2, 3, 4].map((n) => item(n, true)))
    await usuario.click(botao('isolar #5'))
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(fechar).toHaveBeenCalledTimes(1)
  })
})
