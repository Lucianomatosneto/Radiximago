// @vitest-environment jsdom
//
// ESTACAO DE TRABALHO DA TOMOGRAFIA (30/11/2026, etapa 1a).
// frontend/src/components/estacao/EstacaoTrabalho.tsx
// O motor de imagens (WebGL, lib/estacao/cena.ts) nao roda no navegador
// simulado: aqui ele e trocado por um "motor falso" que anota o que a tela
// pediu. O que se confere e a TELA: series, ferramentas, layouts, janelas,
// espessura, 3D so osso, medidas, atalhos e mensagens de erro. O desenho das
// imagens foi conferido num Chrome de verdade com um volume sintetico
// (auditoria/ferramentas/estacao/servidor_dicomweb_teste.py).
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EstacaoTrabalho from '../../../../frontend/src/components/estacao/EstacaoTrabalho'
import { anotarPlaca } from '../../../../frontend/src/lib/estacao/diagnosticoPlaca'
import { montarTela, servidorFalso } from './apoio/montar'

type Callbacks = {
  aoQuadro: (p: string, i: unknown) => void
  aoVolume: (v: unknown) => void
  aoMedidas: (m: unknown[]) => void
  aoCursor: (t: string) => void
}

const motor = vi.hoisted(() => ({
  detalhe: Promise.resolve() as Promise<void>,
  callbacks: null as null | Callbacks,
  abrir: vi.fn(async () => undefined),
  fechar: vi.fn(),
  escolherFerramenta: vi.fn(),
  janela: vi.fn(),
  espessura: vi.fn(),
  inverter: vi.fn(),
  nitidez: vi.fn(),
  suavizar: vi.fn(),
  centro: [10, 20, 30] as number[] | null,
  irPara: vi.fn(),
  irParaCorteCentral: vi.fn(),
  posicao: null as null | { coluna: number; linha: number; corte: number },
  irParaPosicao: vi.fn(),
  clique: null as null | ((mundo: number[]) => void),
  capturarClique: vi.fn((cb: null | ((mundo: number[]) => void)) => { motor.clique = cb }),
  perfilDaMedida: vi.fn((uid: string) => (uid === 'm1' ? { comprimentoMm: 3, pontos: [{ mm: 0, hu: 100 }, { mm: 1, hu: 900 }, { mm: 2, hu: 1100 }, { mm: 3, hu: 200 }] } : null)),
  historico: { desfazer: false, refazer: false },
  desfazer: vi.fn(() => ({ desfazer: false, refazer: true })),
  refazer: vi.fn(() => ({ desfazer: true, refazer: false })),
  limiar3d: vi.fn(),
  girarLinhas: vi.fn(),
  mostrarLinhas: vi.fn(),
  zoomPasso: vi.fn(),
  moverArrastando: vi.fn(),
  janelaArrastando: vi.fn(),
  inclinacaoAtual: 12.5 as number | null,
  predefinicao3d: vi.fn(),
  recorte3d: vi.fn((r: unknown, _modo?: string) => r),
  recorteDaCaixa: vi.fn((_p: string, _x0: number, _y0: number, _x1: number, _y1: number) => ({ x: [0, 1], y: [0.2, 0.6], z: [0, 1] })),
  faixa3d: vi.fn((planos: unknown[]) => planos.length > 0),
  vista3d: vi.fn(),
  qualidade3d: vi.fn(),
  semEixos: false,
  restaurarAngulos: vi.fn(),
  restaurarZoom: vi.fn(),
  redimensionar: vi.fn(),
  apagarMedida: vi.fn(),
  // 05/12/2026: medida embaixo do mouse (para o "x" de apagar)
  medidaPerto: vi.fn((): { uid: string; botao: [number, number] } | null => null),
  // 06/12/2026 (relatorio de teste)
  passarCorte: vi.fn(),
  irParaCorte: vi.fn(),
  avancarCineCorte: vi.fn(),
  instancia: null as null | { aoPedirTexto: ((inicial: string, pronto: (t: string) => void, editando?: boolean) => void) | null },
  apagarMedidas: vi.fn(),
  foto: vi.fn(() => 'data:image/png;base64,AAAA'),
  capturarRotacoes: vi.fn(async (tomadas: unknown[]) => tomadas.map(() => new Blob(['png'], { type: 'image/png' }))),
  // video (05/12): avisa o progresso de cada quadro e devolve um "video"
  gravarVideo: vi.fn(async (pedido: { cortes?: number[]; angulos?: number[] }, prog: (f: number, t: number) => void, comecar: (parar: () => void) => void) => {
    comecar(() => undefined)
    const n = (pedido.cortes ?? pedido.angulos ?? []).length
    prog(n, n)
    return new Blob(['video'], { type: 'video/mp4' })
  }),
  // panoramica (04/12): a cena guarda quem recebe os cliques no axial
  aoPonto: null as null | ((mundo: number[], px: [number, number]) => void),
  tracarArcada: vi.fn(),
  naTela: vi.fn((_p: string, m: number[]) => (m[0] < 0 ? null : [m[0] * 10, m[1] * 10] as [number, number])),
  falhaAbrir: '' as string,
  // RDX-036: o que a cena diz que esta na tela, em posicao da imagem
  paraGuardar: null as null | unknown[],
  porMedidas: vi.fn(),
  irParaMedida: vi.fn(),
  /** os quadros que a tela perguntou em planoAtual */
  planosPedidos: [] as string[],
  // Inicio/Fim (05/12): posicao do corte que a cena devolve em planoAtual
  plano: null as null | { normal: number[]; cima: number[]; centro: number[] },
  gravado: null as null | number,
}))

vi.mock('../../../../frontend/src/lib/estacao/cena', () => ({
  Cena: class {
    constructor(cb: Callbacks) {
      motor.callbacks = cb
      motor.instancia = this
    }
    async abrir(...args: unknown[]) {
      if (motor.falhaAbrir) throw new Error(motor.falhaAbrir)
      return motor.abrir(...(args as []))
    }
    fechar() { motor.fechar() }
    aoPedirTexto: ((inicial: string, pronto: (t: string) => void, editando?: boolean) => void) | null = null
    passarCorte(p: string, d: number) { motor.passarCorte(p, d) }
    irParaCorte(p: string, a: number) { motor.irParaCorte(p, a) }
    posicaoNoExame() { return motor.posicao }
    irParaPosicao(c: unknown) { motor.irParaPosicao(c) }
    irParaCorteCentral(p: string) { motor.irParaCorteCentral(p) }
    avancarCineCorte(p: string) { motor.avancarCineCorte(p) }
    vp() { return { getCamera: () => ({ viewUp: [0, -1, 0], viewPlaneNormal: [0, 0, -1] }) } }
    planoAtual(p: string) { motor.planosPedidos.push(p); return p === 'tresD' ? null : motor.plano ?? { normal: [0, 0.5, 0.866], cima: [0, -0.866, 0.5], centro: [10, 20, 30] } }
    corteGravado() { return motor.gravado }
    escolherFerramenta(n: string) { motor.escolherFerramenta(n) }
    janela(l: number | null, n: number | null) { motor.janela(l, n) }
    espessura(mm: number, modo: string) { motor.espessura(mm, modo) }
    inverter(v: boolean) { motor.inverter(v) }
    nitidez(v: number) { motor.nitidez(v) }
    suavizar(v: number) { motor.suavizar(v) }
    centroDasLinhas() { return motor.centro }
    irPara(c: number[]) { motor.irPara(c) }
    capturarClique(cb: null | ((mundo: number[]) => void)) { motor.capturarClique(cb) }
    perfilDaMedida(uid: string) { return motor.perfilDaMedida(uid) }
    estadoHistorico() { return motor.historico }
    desfazer() { return motor.desfazer() }
    refazer() { return motor.refazer() }
    limiar3d(v: number | null) { motor.limiar3d(v) }
    limiarAtualHu() { return 260 }
    girarLinhas(p: string, g: number) { motor.girarLinhas(p, g) }
    mostrarLinhas(v: boolean) { motor.mostrarLinhas(v) }
    inclinacao() { return motor.inclinacaoAtual }
    zoomPasso(p: string, f: number) { motor.zoomPasso(p, f) }
    moverArrastando(p: string, dx: number, dy: number) { motor.moverArrastando(p, dx, dy) }
    janelaArrastando(p: string, dx: number, dy: number) { motor.janelaArrastando(p, dx, dy) }
    predefinicao3d(p: string) { motor.predefinicao3d(p) }
    recorte3d(r: unknown, modo?: string) { return modo === undefined ? motor.recorte3d(r) : motor.recorte3d(r, modo) }
    recorteDaCaixa(p: string, x0: number, y0: number, x1: number, y1: number) { return motor.recorteDaCaixa(p, x0, y0, x1, y1) }
    faixa3d(planos: unknown[]) { return motor.faixa3d(planos) }
    vista3d(v: string) { motor.vista3d(v) }
    detalheDo3dPronto = () => motor.detalhe
    qualidade3d(f: boolean) { motor.qualidade3d(f) }
    eixos3d() { return motor.semEixos ? null : { x: ['D', 'E'], y: ['A', 'P'], z: ['I', 'S'] } }
    restaurarAngulos() { motor.restaurarAngulos() }
    estadoAngulos() { return motor.estadoAngulos?.() ?? { podeDesfazer: false, podeRefazer: false } }
    desfazerAngulo() { return motor.desfazerAngulo?.() ?? { podeDesfazer: false, podeRefazer: false } }
    refazerAngulo() { return motor.refazerAngulo?.() ?? { podeDesfazer: false, podeRefazer: false } }
    restaurarZoom() { motor.restaurarZoom() }
    redimensionar() { motor.redimensionar() }
    apagarMedida(uid: string) { motor.apagarMedida(uid) }
    medidaPerto(p: string, x: number, y: number) { return motor.medidaPerto(p as never, x as never, y as never) }
    apagarMedidas() { motor.apagarMedidas() }
    medidasParaGuardar() { return motor.paraGuardar }
    porMedidas(itens: unknown[]) { motor.porMedidas(itens) }
    irParaMedida(uid: string) { motor.irParaMedida(uid) }
    foto(p: string) { return motor.foto(p) }
    capturarRotacoes(tm: unknown[], prog: (n: number) => void) { return motor.capturarRotacoes(tm, prog) }
    gravarVideo(p: never, prog: never, comecar: never) { return motor.gravarVideo(p, prog, comecar) }
    tracarArcada(f: ((mundo: number[], px: [number, number]) => void) | null) { motor.aoPonto = f; motor.tracarArcada(f) }
    naTela(p: string, m: number[]) { return motor.naTela(p, m) }
  },
}))

const dados = vi.hoisted(() => ({ listarSeries: vi.fn() }))
vi.mock('../../../../frontend/src/lib/estacao/dados', () => ({
  listarSeries: dados.listarSeries,
  eVolume: (s: { cortes: number; modalidade: string }) => s.cortes >= 10 && s.modalidade === 'CT',
}))

// o pintor de tomografia tem teste próprio; aqui vira um stub que registra os props
vi.mock('../../../../frontend/src/components/curadoria/MarcadorTomografia', () => ({
  default: (p: { orthancReferenceId: number; curationId?: number; pessoal?: boolean; podePublicar?: boolean; aoCalibrar?: () => void }) => (
    <div data-testid="stub-pintor" data-ref={p.orthancReferenceId} data-curation={p.curationId}
         data-pessoal={String(!!p.pessoal)} data-publicar={String(!!p.podePublicar)}>
      {p.aoCalibrar && <button type="button" onClick={p.aoCalibrar}>calibrar antes</button>}
    </div>
  ),
}))

const publicada = vi.hoisted(() => ({ versao: null as string | null }))
import { cadernoDaSerie, esquecerCadernos } from '../../../../frontend/src/lib/estacao/medidasGuardadas'
const placa = vi.hoisted(() => ({ desenha: false, motivo: null as null | 'recusou' | 'semWebgl' }))
vi.mock('../../../../frontend/src/lib/estacao/motor', () => ({ navegadorDesenha: () => placa.desenha, porQueNaoDesenha: () => placa.motivo }))
vi.mock('../../../../frontend/src/lib/versao', () => ({ get VERSAO_PUBLICADA() { return publicada.versao } }))

const SERIES = [
  { uid: '1.2.3.1', numero: 1, modalidade: 'CT', cortes: 128, descricao: 'volume' },
  { uid: '1.2.3.2', numero: 2, modalidade: 'CT', cortes: 300, descricao: 'volume fino' },
  { uid: '1.2.3.9', numero: 9, modalidade: 'OT', cortes: 1, descricao: 'captura' },
]
const VOLUME = {
  carregado: true, progresso: 100, reduzido: false, dimensoes: [192, 192, 128], espacamento: [0.3, 0.3, 0.3],
  escala: { a: 1, b: 1000, emHu: false },
}

beforeEach(() => {
  for (const f of Object.values(motor)) if (typeof f === 'function' && 'mockClear' in f) (f as ReturnType<typeof vi.fn>).mockClear()
  motor.callbacks = null
  motor.falhaAbrir = ''
  motor.paraGuardar = null
  esquecerCadernos()
  // sem servidor; as medidas guardadas respondem "serie que nao conheco"
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).includes('/medidas/')) return new Response('{}', { status: 404 })
    if (String(url).endsWith('/auth/me')) return Response.json({ id: 7, nome: 'Ana Souza', perfil: 'curador' })
    throw new TypeError('sem rede')
  }))
  motor.semEixos = false
  motor.inclinacaoAtual = 12.5
  window.localStorage.setItem('radix-estacao-guia-visto', '1')
  dados.listarSeries.mockReset()
  dados.listarSeries.mockResolvedValue(SERIES)
})
afterEach(cleanup)

async function abrir(props: Partial<Parameters<typeof EstacaoTrabalho>[0]> = {}) {
  const voltar = vi.fn()
  montarTela(<EstacaoTrabalho estudo="1.2.3" onVoltar={voltar} {...props} />)
  await waitFor(() => expect(motor.abrir).toHaveBeenCalled())
  return { voltar }
}

// 05/12/2026: o painel da direita virou uma grade de icones; so a secao escolhida aparece
function painel(nome: string) {
  fireEvent.click(within(screen.getByRole('group', { name: 'Funções do painel' })).getByRole('button', { name: nome }))
}

const volumeChegou = (extra = {}) => act(() => motor.callbacks!.aoVolume({ ...VOLUME, ...extra }))

it('abre a primeira serie de volume, mostra quadros, matriz, voxel e a qualidade total', async () => {
  await abrir()
  expect(motor.abrir).toHaveBeenCalledWith('1.2.3', '1.2.3.1', expect.objectContaining({ axial: expect.any(HTMLElement), tresD: expect.any(HTMLElement) }))
  expect(screen.getByRole('heading', { level: 1, name: 'Estação de trabalho · Tomografia' })).toBeTruthy()
  for (const nome of ['Axial', 'Sagital', 'Coronal', '3D']) expect(screen.getByRole('region', { name: nome })).toBeTruthy()
  // a captura (1 corte, "OT") nao entra na lista de series
  painel('Série')
  const seletor = screen.getByRole('combobox') as HTMLSelectElement
  expect(within(seletor).getAllByRole('option')).toHaveLength(2)

  await volumeChegou()
  const aside = screen.getByRole('complementary', { name: 'Painel de ajustes' })
  expect(within(aside).getByText('192 × 192 × 128')).toBeTruthy()
  expect(within(aside).getByText('0,30 × 0,30 × 0,30 mm')).toBeTruthy()
  // a janela "Osso" e aplicada assim que o volume chega
  expect(motor.janela).toHaveBeenLastCalledWith(3000, 900)
  expect(document.querySelector('[data-qualidade="total"]')?.textContent).toMatch(/Resolução total/)
})

it('serie com cortes inclinados: o 1o quadro se chama "Plano da série"', async () => {
  await abrir()
  await volumeChegou({ nativo: true })
  expect(within(screen.getByRole('region', { name: 'Axial' })).getByText('Plano da série')).toBeTruthy()
})

it('RDX-200: em série gravada em coronal, cada quadro tem o nome do plano que mostra', async () => {
  await abrir()
  await volumeChegou({ nativo: true, mostra: { axial: 'coronal', sagital: 'sagital', coronal: 'axial' } })
  const quadro = (nome: string) => screen.getByRole('region', { name: nome }).getAttribute('data-plano')
  expect([quadro('Coronal'), quadro('Sagital'), quadro('Axial')]).toEqual(['axial', 'sagital', 'coronal'])
  expect(within(screen.getByRole('region', { name: 'Coronal' })).getByText('Plano da série')).toBeTruthy()
})

// quem pede um plano pelo nome recebe o quadro que o mostra
const quadroAtivo = () => document.querySelector('[data-plano][class*="border-white/30"]')?.getAttribute('data-plano')
const GRAVADA = {
  coronal: { axial: 'coronal', sagital: 'sagital', coronal: 'axial' },
  sagital: { axial: 'sagital', sagital: 'coronal', coronal: 'axial' },
} as const
it.each([
  ['coronal', 'Terceiro molar', 'Coronal'], ['sagital', 'Terceiro molar', 'Coronal'], ['sagital', 'ATM', 'Sagital'], ['coronal', 'Vias aéreas', 'Sagital'], ['sagital', 'Endodontia', 'Axial'],
] as const)('RDX-200: em série gravada em %s, o protocolo %s abre no %s', async (gravada, protocolo, plano) => {
  await abrir()
  await volumeChegou({ nativo: true, mostra: GRAVADA[gravada] })
  fireEvent.click(within(screen.getByRole('group', { name: 'Protocolos de 1 clique' })).getByRole('button', { name: protocolo }))
  expect(quadroAtivo()).toBe(screen.getByRole('region', { name: plano }).getAttribute('data-plano'))
})

it('RDX-200: aula em série gravada em coronal abre no plano certo, também a guardada antes', async () => {
  const base = { tipo: 'cena', texto: 'Veja', layout: 'quatro', janela: 'osso', espessura_mm: 0, modo: 'media', centro: [4, 5, 6] }
  const aula = { id: 3, titulo: 'Mandíbula', serie_uid: '1.2.3.1', e_dono: false, grupos: [], passos: [
    { ...base, titulo: 'Antiga no coronal', quadro: 'coronal' },
    { ...base, titulo: 'Antiga no plano da serie', quadro: 'axial', mostra: null },
    { ...base, titulo: 'Nova no axial', quadro: 'coronal', mostra: 'axial' },
    { ...base, titulo: 'No 3D', quadro: 'tresD', mostra: 'axial' },
  ] }
  servidorFalso({
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [aula] } },
    'GET /grupos': { status: 403 },
    'GET /aulas/3': { corpo: aula },
  })
  await abrir()
  await volumeChegou({ nativo: true, mostra: GRAVADA.coronal })
  painel('Aula')
  fireEvent.click(await screen.findByRole('button', { name: /Apresentar|Começar|Abrir/ }))
  await screen.findByText('Antiga no coronal')
  const ativo = () => document.querySelector(`[data-plano="${quadroAtivo()}"]`)!.getAttribute('aria-label')
  await waitFor(() => expect(ativo()).toBe('Coronal'))
  fireEvent.click(screen.getByRole('button', { name: 'Próximo' }))
  await screen.findByText('Antiga no plano da serie')
  expect(ativo()).toBe('Coronal')
  fireEvent.click(screen.getByRole('button', { name: 'Próximo' }))
  await screen.findByText('Nova no axial')
  expect(ativo()).toBe('Axial')
  fireEvent.click(screen.getByRole('button', { name: 'Próximo' }))
  await screen.findByText('No 3D')
  expect(ativo()).toBe('3D')
})

it('RDX-200: implante com o 3D ativo nasce na vertical do Coronal, e a cena nova da aula leva o plano mostrado', async () => {
  const s = servidorFalso({
    'GET /auth/me': { corpo: { id: 7, nome: 'Ana Souza', perfil: 'curador' } },
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [] } },
    'GET /grupos': { corpo: { grupos: [] } },
    'POST /aulas': (p) => ({ status: 201, corpo: { id: 9, titulo: 'T', serie_uid: '1.2.3.1', e_dono: true, grupos: [], passos: (p.corpo as { passos: unknown[] }).passos } }),
  })
  await abrir()
  await volumeChegou({ nativo: true, mostra: GRAVADA.coronal })
  painel('Implante')
  fireEvent.pointerDown(screen.getByRole('region', { name: '3D' }))
  motor.planosPedidos = []
  fireEvent.click(screen.getByRole('button', { name: 'Colocar no cruzamento' }))
  expect(motor.planosPedidos[0]).toBe('axial') // o quadro que mostra o coronal
  painel('Aula')
  fireEvent.click(await screen.findByRole('button', { name: 'Nova aula' }))
  fireEvent.change(screen.getByLabelText('Título da aula'), { target: { value: 'T' } })
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Axial' }))
  fireEvent.click(screen.getByRole('button', { name: '+ Esta cena' }))
  fireEvent.click(screen.getByRole('button', { name: '+ Esta cena' }))
  // o 2o passo passa a ser do 3D: o plano de antes nao pode ficar nele
  fireEvent.pointerDown(screen.getByRole('region', { name: '3D' }))
  fireEvent.click(screen.getAllByRole('button', { name: /tela atual/ }).at(-1)!)
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByText('Aula salva.')).toBeTruthy()
  const corpo = s.pedidos.find((p) => p.metodo === 'POST' && p.caminho === '/aulas')!.corpo as { passos: Record<string, unknown>[] }
  expect(corpo.passos[0]).toMatchObject({ quadro: 'coronal', mostra: 'axial' })
  expect(corpo.passos[1]).toMatchObject({ quadro: 'tresD', mostra: null })
})

it('barra de rolagem dos cortes: aparece no quadro 2D e vai direto ao corte (14/12)', async () => {
  await abrir()
  await volumeChegou({ nativo: true })
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 64, total: 128, zoom: 1, largura: null, nivel: null }))
  const barra = screen.getByRole('slider', { name: 'Passar os cortes do Axial (arraste)' }) as HTMLInputElement
  expect(barra.value).toBe('64')
  expect(barra.max).toBe('128')
  fireEvent.change(barra, { target: { value: '80' } })
  expect(motor.irParaCorte).toHaveBeenCalledWith('axial', 80)
})

it('cine (16/12): "play" passa os cortes do plano automaticamente; pausar para', async () => {
  await abrir()
  await volumeChegou({ nativo: true })
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 10, total: 128, zoom: 1, largura: null, nivel: null }))
  vi.useFakeTimers()
  try {
    const play = document.querySelector('[data-cine="axial"]') as HTMLButtonElement
    expect(play).toBeTruthy()
    act(() => { play.click() })
    act(() => { vi.advanceTimersByTime(300) }) // ~2 passos de 140ms
    expect(motor.avancarCineCorte).toHaveBeenCalledWith('axial')
    // pausar: o timer para de chamar
    motor.avancarCineCorte.mockClear()
    act(() => { play.click() })
    act(() => { vi.advanceTimersByTime(300) })
    expect(motor.avancarCineCorte).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it.each([[false, ' (não calibrado)'], [true, ''], [null, '']])('N1-04: voxel sobre a imagem, no painel e no rodapé, com a escala confirmada=%s', async (escalaConfirmada, marca) => {
  await abrir()
  await volumeChegou({ nativo: true, escalaConfirmada })
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 64, total: 128, zoom: 1, largura: 3000, nivel: 900 }))
  const textos = screen.getAllByText(/0,30 mm/).map((e) => e.textContent!)
  expect(textos.length).toBeGreaterThanOrEqual(3)
  textos.forEach((x) => expect(x.includes('mm (não calibrado)')).toBe(marca !== ''))
  expect((motor.callbacks as unknown as { textoNaoCalibrado: string }).textoNaoCalibrado).toBe('não calibrado')
})

it.each([[false, true], [null, false]])('N1-04: a última distância do painel de calibração, com a escala confirmada=%s', async (escalaConfirmada, marcada) => {
  await abrir({ podeGerarSerie: true })
  await volumeChegou({ escalaConfirmada, calibracao: null })
  painel('Medidas')
  act(() => motor.callbacks!.aoMedidas([{ uid: 'm1', tipo: 'distancia', texto: '12,34 mm', plano: 'axial', valorMm: 12.34 }]))
  fireEvent.click(screen.getByRole('button', { name: /Calibrar medidas/ }))
  expect(screen.getByText(/^Última distância medida/).textContent!.includes('não calibrado')).toBe(marcada)
})

it('RDX-105: calibrar monta o volume de novo sem sair da Estação, no mesmo corte e com a mesma ferramenta', async () => {
  motor.posicao = { coluna: 3, linha: 4, corte: 5 }
  const gravadas: unknown[] = []
  const direto = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (!String(url).includes('/calibracao/serie/')) return direto(url, init)
    gravadas.push(init?.method)
    return new Response(JSON.stringify({ calibracao: null }), { status: 200 })
  }))
  const { voltar } = await abrir({ podeGerarSerie: true })
  await volumeChegou({ escalaConfirmada: false, calibracao: null })
  // Inicio e Fim ficam em mm da escala antiga: se sobrassem, a serie sairia de outros cortes
  motor.plano = { normal: [0, 0, -1], cima: [0, -1, 0], centro: [5, 5, 12] }
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 40, total: 128, zoom: 1, largura: null, nivel: null }))
  painel('Reformatar')
  fireEvent.click(screen.getByRole('button', { name: 'Início' }))
  expect(screen.getByText('Início: Axial, corte 40 de 128')).toBeTruthy()
  painel('Medidas')
  act(() => motor.callbacks!.aoCursor('10.0 · 20.0 · 30.0 mm'))
  fireEvent.keyDown(window, { key: 'd' })
  act(() => motor.callbacks!.aoMedidas([{ uid: 'm1', tipo: 'distancia', texto: '12,00 mm', plano: 'axial', valorMm: 12 }]))
  fireEvent.click(screen.getByRole('button', { name: /Calibrar medidas/ }))
  fireEvent.change(screen.getByLabelText(/Tamanho real/), { target: { value: '24' } })
  fireEvent.change(screen.getByLabelText(/O que foi medido/), { target: { value: 'coroa' } })
  const vezes = motor.abrir.mock.calls.length
  motor.escolherFerramenta.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Salvar calibração' }))
  await waitFor(() => expect(motor.abrir).toHaveBeenCalledTimes(vezes + 1))
  await waitFor(() => expect(motor.irParaPosicao).toHaveBeenCalledWith({ coluna: 3, linha: 4, corte: 5 }))
  expect(motor.escolherFerramenta).toHaveBeenCalledWith('distancia')
  expect(gravadas).toEqual(['PUT'])
  expect(voltar).not.toHaveBeenCalled()
  expect(screen.queryByText(/10\.0 · 20\.0/)).toBeNull()
  expect(screen.getByTestId('calibracao')).toBeTruthy() // o painel continua em Medidas
  painel('Reformatar')
  expect(screen.queryByText(/^Início: Axial, corte 40/)).toBeNull()
  motor.posicao = null
  motor.plano = null
})

/** calibra a distancia medida; a gravacao so termina quando `responder` e chamado */
async function calibrar() {
  let responder!: () => void
  const presa = new Promise<void>((ok) => { responder = ok })
  const direto = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (!String(url).includes('/calibracao/serie/')) return direto(url, init)
    await presa
    return Response.json({ calibracao: null })
  }))
  await volumeChegou({ escalaConfirmada: false, calibracao: null })
  painel('Medidas')
  act(() => motor.callbacks!.aoMedidas([{ uid: 'm1', tipo: 'distancia', texto: '12,00 mm', plano: 'axial', valorMm: 12 }]))
  fireEvent.click(screen.getByRole('button', { name: /Calibrar medidas/ }))
  fireEvent.change(screen.getByLabelText(/Tamanho real/), { target: { value: '24' } })
  fireEvent.change(screen.getByLabelText(/O que foi medido/), { target: { value: 'coroa' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar calibração' }))
  return responder
}
const escolherSerie = (uid: string) => {
  painel('Série')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: uid } })
}

it('RDX-142: a rede cai ao reabrir: "Tentar de novo" volta ao mesmo corte', async () => {
  motor.posicao = { coluna: 3, linha: 4, corte: 5 }
  try {
    await abrir({ podeGerarSerie: true })
    const responder = await calibrar()
    motor.falhaAbrir = 'rede'
    await act(async () => responder())
    expect((await screen.findByRole('alert')).textContent).toMatch(/Tentar de novo$/)
    const vezes = motor.abrir.mock.calls.length
    motor.falhaAbrir = ''
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(motor.irParaPosicao).toHaveBeenCalledWith({ coluna: 3, linha: 4, corte: 5 }))
    expect(motor.abrir).toHaveBeenCalledTimes(vezes + 1)
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
  } finally {
    motor.posicao = null
  }
})

it('RDX-142: a rede cai ao reabrir e a pessoa escolhe outra série: ela abre no próprio centro', async () => {
  motor.posicao = { coluna: 3, linha: 4, corte: 300 }
  try {
    await abrir({ podeGerarSerie: true })
    const responder = await calibrar()
    motor.falhaAbrir = 'rede'
    await act(async () => responder())
    await screen.findByRole('button', { name: 'Tentar de novo' })
    motor.falhaAbrir = ''
    motor.escolherFerramenta.mockClear()
    escolherSerie('1.2.3.2')
    await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.2', expect.anything()))
    await waitFor(() => expect(motor.escolherFerramenta).toHaveBeenCalled()) // terminou de abrir
    expect(motor.irParaPosicao).not.toHaveBeenCalled()
  } finally {
    motor.posicao = null
  }
})

it('RDX-142: o filtro trocado enquanto o exame reabre vale na imagem, como no botão', async () => {
  await abrir({ podeGerarSerie: true })
  fireEvent.keyDown(window, { key: 'i' })
  const responder = await calibrar()
  let terminar!: () => void
  motor.abrir.mockImplementationOnce(() => new Promise<undefined>((ok) => { terminar = () => ok(undefined) }))
  const vezes = motor.abrir.mock.calls.length
  await act(async () => responder())
  await waitFor(() => expect(motor.abrir).toHaveBeenCalledTimes(vezes + 1))
  fireEvent.keyDown(window, { key: 'i' }) // desliga, ainda reabrindo
  motor.inverter.mockClear()
  motor.escolherFerramenta.mockClear()
  await act(async () => terminar())
  await waitFor(() => expect(motor.escolherFerramenta).toHaveBeenCalled())
  expect(motor.inverter).not.toHaveBeenCalledWith(true)
})

it('RDX-142: trocar de série com a imagem invertida: a nova abre invertida, como no botão', async () => {
  await abrir()
  await volumeChegou()
  fireEvent.keyDown(window, { key: 'i' })
  motor.inverter.mockClear()
  escolherSerie('1.2.3.2')
  await waitFor(() => expect(motor.inverter).toHaveBeenCalledWith(true))
})

it('RDX-142: trocar de série durante a gravação da calibração não reabre a nova', async () => {
  await abrir({ podeGerarSerie: true })
  const responder = await calibrar()
  escolherSerie('1.2.3.2')
  await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.2', expect.anything()))
  const vezes = motor.abrir.mock.calls.length
  await act(async () => responder())
  await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
  expect(motor.abrir).toHaveBeenCalledTimes(vezes)
  expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('1.2.3.2')
})

it('RDX-142: a lista de séries não veio: "Tentar de novo" a pede outra vez', async () => {
  dados.listarSeries.mockRejectedValueOnce(new Error('rede'))
  montarTela(<EstacaoTrabalho estudo="1.2.3" onVoltar={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  await waitFor(() => expect(motor.abrir).toHaveBeenCalledWith('1.2.3', '1.2.3.1', expect.anything()))
  // sem permissao, repetir nao ajuda
  cleanup()
  dados.listarSeries.mockRejectedValueOnce(new Error('sem-permissao'))
  montarTela(<EstacaoTrabalho estudo="1.2.3" onVoltar={vi.fn()} />)
  await screen.findByRole('alert')
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull()
})

it('RDX-142: gerou a série e a lista não veio: "Tentar de novo" pede só a lista, com o exame aberto', async () => {
  servidorFalso({
    'GET /reconstrucao/serie/1.2.3.1/obliqua': { corpo: [] },
    'POST /reconstrucao/serie/1.2.3.1/obliqua': { status: 201, corpo: { numero_serie: 9804, total_cortes: 5 } },
  })
  await abrir({ podeGerarSerie: true })
  await volumeChegou()
  painel('Reformatar')
  dados.listarSeries.mockRejectedValueOnce(new Error('rede'))
  fireEvent.click(screen.getByRole('button', { name: 'Gerar série no estudo' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar série' }))
  // o aviso das medidas tambem tem um botao com esse nome
  const aviso = await screen.findByText(/Não foi possível carregar as imagens/)
  const botao = within(aviso).getByRole('button', { name: 'Tentar de novo' })
  const [listas, aberturas] = [dados.listarSeries.mock.calls.length, motor.abrir.mock.calls.length]
  fireEvent.click(botao)
  await waitFor(() => expect(dados.listarSeries).toHaveBeenCalledTimes(listas + 1))
  expect(motor.abrir).toHaveBeenCalledTimes(aberturas)
  expect(screen.queryByText(/Não foi possível carregar as imagens/)).toBeNull()
})

it('A3 (13/12/2026): série/volume sobre a imagem (matriz·voxel·escala) e botão de ocultar', async () => {
  await abrir()
  await volumeChegou({ nativo: true })
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 64, total: 128, zoom: 1, largura: 3000, nivel: 900 }))
  const axial = screen.getByRole('region', { name: 'Axial' })
  expect(within(axial).getByText('Plano da série')).toBeTruthy()
  // a matriz·voxel·escala agora aparece SOBRE a imagem (sem espaços no separador)
  expect(within(axial).getByText(/192×192×128 · 0,30 mm/)).toBeTruthy()
  const botao = screen.getByRole('button', { name: 'Informações da série (mostrar/ocultar)' })
  expect(botao.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(botao) // oculta
  expect(within(axial).queryByText('Plano da série')).toBeNull()
  expect(within(axial).queryByText(/192×192×128/)).toBeNull()
  expect(botao.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(botao) // mostra de novo
  expect(within(axial).getByText('Plano da série')).toBeTruthy()
  expect(within(axial).getByText(/192×192×128/)).toBeTruthy()
})

it('respeita a serie pedida no endereco e troca de serie pelo seletor', async () => {
  await abrir({ serieInicial: '1.2.3.2' })
  expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.2', expect.anything())
  painel('Série')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '1.2.3.1' } })
  await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.1', expect.anything()))
  expect(motor.fechar).toHaveBeenCalled()
})

// ------------------------------------------------------------------ 13/12/2026: C5 arrastar item da pasta para o centro
it('C5: soltar um item da pasta no centro da workstation abre a série', async () => {
  await abrir()
  const centro = screen.getByRole('main')
  const dt = {
    types: ['application/x-radix-pasta'],
    dropEffect: '',
    getData: (tipo: string) => (tipo === 'application/x-radix-pasta' ? JSON.stringify({ estudo: '1.2.3', serie: '1.2.3.9' }) : ''),
  }
  fireEvent.dragOver(centro, { dataTransfer: dt })
  fireEvent.drop(centro, { dataTransfer: dt })
  await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.9', expect.anything()))
})

it('letras de orientacao e corte/janela de cada quadro', async () => {
  await abrir()
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 64, total: 128, zoom: 1, largura: 3000, nivel: 900 }))
  const axial = screen.getByRole('region', { name: 'Axial' })
  expect(within(axial).getByText('A')).toBeTruthy()
  expect(within(axial).getByText('D')).toBeTruthy()
  expect(within(axial).getByText(/64\/128/)).toBeTruthy()
  expect(within(axial).getByText(/Larg\. 3000 · Nív\. 900/)).toBeTruthy()
})

it('ferramentas pela barra e pelo teclado', async () => {
  await abrir()
  const barra = screen.getByRole('navigation', { name: 'Ferramentas' })
  fireEvent.click(within(barra).getByRole('button', { name: /^Distância/ }))
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('distancia')
  expect(within(barra).getByRole('button', { name: /^Distância/ }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.keyDown(window, { key: 'a' })
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('angulo')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('linhas')
  // com Ctrl a tecla e do navegador, nao da estacao
  fireEvent.keyDown(window, { key: 'd', ctrlKey: true })
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('linhas')
  painel('Ângulo')
  fireEvent.click(within(barra).getByRole('button', { name: 'Restaurar ângulos' }))
  expect(motor.restaurarAngulos).toHaveBeenCalled()
  fireEvent.click(within(barra).getByRole('button', { name: 'Restaurar zoom e posição' }))
  expect(motor.restaurarZoom).toHaveBeenCalled()
})

it('A6 (13/12/2026): clicar de novo na ferramenta ativa desliga (volta a linhas)', async () => {
  await abrir()
  const barra = screen.getByRole('navigation', { name: 'Ferramentas' })
  const distancia = within(barra).getByRole('button', { name: /^Distância/ })
  fireEvent.click(distancia) // liga
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('distancia')
  expect(distancia.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(distancia) // clicar de novo DESLIGA -> volta à navegação por linhas
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('linhas')
  expect(distancia.getAttribute('aria-pressed')).toBe('false')
})

it('layouts: botoes, teclas 1-4, ampliar e restaurar um quadro', async () => {
  await abrir()
  const grupo = screen.getByRole('group', { name: 'Layouts' })
  fireEvent.click(within(grupo).getByRole('button', { name: /^Um quadro/ }))
  // minimapa (A4): o ativo (Axial) grande, Sagital+Coronal como miniaturas, 3D escondido
  expect(screen.getByRole('region', { name: 'Axial' }).className).not.toMatch(/(^| )hidden( |$)/)
  expect(screen.getByRole('region', { name: 'Sagital' }).className).not.toMatch(/(^| )hidden( |$)/)
  expect(screen.getByRole('region', { name: 'Coronal' }).className).not.toMatch(/(^| )hidden( |$)/)
  expect(screen.getByRole('region', { name: '3D' }).className).toMatch(/(^| )hidden( |$)/)
  // a miniatura (Sagital) fica limpa (sem barra de ferramentas); o grande (Axial) mantem
  expect(within(screen.getByRole('region', { name: 'Sagital' })).queryByRole('toolbar')).toBeNull()
  expect(within(screen.getByRole('region', { name: 'Axial' })).getByRole('toolbar')).toBeTruthy()
  fireEvent.keyDown(window, { key: '3' })
  expect(screen.getByRole('region', { name: '3D' }).className).toMatch(/(^| )hidden( |$)/)
  expect(screen.getByRole('region', { name: 'Coronal' }).className).not.toMatch(/(^| )hidden( |$)/)
  fireEvent.keyDown(window, { key: '2' })
  for (const nome of ['Axial', 'Sagital', 'Coronal', '3D']) expect(screen.getByRole('region', { name: nome }).className).not.toMatch(/(^| )hidden( |$)/)
  // ampliar o coronal (botao do quadro) e voltar
  fireEvent.click(screen.getByRole('button', { name: 'Ampliar Coronal' }))
  // Coronal grande; Axial vira miniatura (visivel); so o 3D fica escondido
  expect(screen.getByRole('region', { name: 'Axial' }).className).not.toMatch(/(^| )hidden( |$)/)
  expect(screen.getByRole('region', { name: '3D' }).className).toMatch(/(^| )hidden( |$)/)
  fireEvent.doubleClick(screen.getByRole('region', { name: 'Coronal' }))
  expect(screen.getByRole('region', { name: 'Axial' }).className).not.toMatch(/(^| )hidden( |$)/)
})

it('janelas, inverter e nitidez', async () => {
  await abrir()
  await volumeChegou()
  painel('Janela')
  fireEvent.click(screen.getByRole('button', { name: 'Partes moles' }))
  expect(motor.janela).toHaveBeenLastCalledWith(1000, 150)
  fireEvent.click(screen.getByRole('button', { name: 'Original' }))
  expect(motor.janela).toHaveBeenLastCalledWith(null, null)
  fireEvent.click(screen.getByRole('button', { name: 'Inverter' }))
  expect(motor.inverter).toHaveBeenLastCalledWith(true)
  fireEvent.keyDown(window, { key: 'i' })
  expect(motor.inverter).toHaveBeenLastCalledWith(false)
  fireEvent.change(screen.getByRole('slider', { name: /Nitidez/ }), { target: { value: '0.5' } })
  expect(motor.nitidez).toHaveBeenLastCalledWith(0.5)
})

it('medidas: escala do DICOM, aviso sem Pixel Spacing e uso educacional (Documento Mestre 4.7)', async () => {
  await abrir()
  await volumeChegou()
  painel('Medidas')
  // 06/12/2026 (BUG-02): a escala diz de onde vem (arquivo ou curador)
  await volumeChegou({ pixelArquivoMm: 1 })
  // P1-04 (22/12/2026): escala do arquivo, não conferida -> ressalva de medida provisória
  expect(screen.getByText(/Medida provisória: escala vinda do arquivo \(pixel de 1,000 mm\)/)).toBeTruthy()
  expect(screen.getByText(/não são validadas para planejamento cirúrgico/)).toBeTruthy()
  await volumeChegou({ semEscalaFisica: true })
  expect(screen.getByRole('alert').textContent).toMatch(/NÃO têm escala garantida/)
})

it('RDX-148: exame sem tamanho de pixel: perfil em px, e nenhum voxel em mm', async () => {
  await abrir()
  await volumeChegou({ semEscalaFisica: true, escalaConfirmada: false, dimensoes: [512, 512, 400], espacamento: [0.5, 1, 1] })
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 64, total: 128, zoom: 1, largura: 3000, nivel: 900 }))
  act(() => motor.callbacks!.aoMedidas([{ uid: 'm1', tipo: 'distancia', texto: '3,00 px', plano: 'axial', valorMm: 3 }]))
  painel('Medidas')
  fireEvent.click(screen.getByRole('button', { name: /perfil/i }))
  expect(screen.getByRole('img', { name: 'Densidade ao longo de 3,0 px' })).toBeTruthy()
  expect(screen.getByText(/^Acima de 700 HU: [\d,]+ px em 1 trecho$/)).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Axial' }).textContent).toContain('512×512×400 · pixel sem tamanho no arquivo')
  expect(screen.getByRole('contentinfo').textContent).toContain('pixel sem tamanho no arquivo')
  expect(screen.getByRole('contentinfo').textContent).not.toMatch(/voxel \d|\d mm/)
  painel('Série')
  expect(screen.getByText('Voxel').nextElementSibling!.textContent).toBe('pixel sem tamanho no arquivo')
})

it('espessura do corte e modo de projecao', async () => {
  await abrir()
  painel('Espessura')
  const grupo = screen.getByRole('group', { name: 'Espessura do corte' })
  fireEvent.click(within(grupo).getByRole('button', { name: '5 mm' }))
  expect(motor.espessura).toHaveBeenLastCalledWith(5, 'mip')
  fireEvent.click(within(screen.getByRole('group', { name: 'Modo do corte espesso' })).getByRole('button', { name: 'Média' }))
  expect(motor.espessura).toHaveBeenLastCalledWith(5, 'media')
  fireEvent.click(within(grupo).getByRole('button', { name: 'Corte fino (resolução do voxel)' }))
  expect(motor.espessura).toHaveBeenLastCalledWith(0, 'media')
  // 05/12/2026 (Documento Mestre 4.5): com "fino", escolher MinIP/MIP/Media
  // passa a usar 10 mm - antes o botao nao mudava nada na tela
  const modos = screen.getByRole('group', { name: 'Modo do corte espesso' })
  painel('Espessura')
  expect(within(modos).getByRole('button', { name: 'MinIP' }).getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(within(modos).getByRole('button', { name: 'MinIP' }))
  expect(motor.espessura).toHaveBeenLastCalledWith(10, 'minip')
  expect(within(grupo).getByRole('button', { name: '10 mm' }).getAttribute('aria-pressed')).toBe('true')
})

it('3D so osso: limiar automatico, manual e volta ao automatico', async () => {
  await abrir()
  await volumeChegou()
  expect(screen.getByText(/≈ 260 HU · automático/)).toBeTruthy()
  painel('3D')
  fireEvent.change(screen.getByRole('slider', { name: 'Limiar do 3D (HU)' }), { target: { value: '500' } })
  expect(motor.limiar3d).toHaveBeenLastCalledWith(500)
  fireEvent.click(screen.getByRole('button', { name: 'automático' }))
  expect(motor.limiar3d).toHaveBeenLastCalledWith(null)
})

it('recorte inclinado (Fase 5): inclina no mesmo painel do salvar', async () => {
  await abrir()
  await volumeChegou()
  painel('Reformatar')
  // o bloco "Recorte inclinado" aparece no painel de gerar/salvar
  expect(screen.getByText('Recorte inclinado')).toBeTruthy()
  // girar pelo botao do bloco inclinado
  const grupo = screen.getByRole('group', { name: 'Inclinar o plano para o recorte' })
  fireEvent.click(within(grupo).getAllByRole('button')[0])
  expect(motor.girarLinhas).toHaveBeenCalled()
  // aplicar um angulo digitado (submete o formulario do bloco -> gira de novo)
  const antes = motor.girarLinhas.mock.calls.length
  const campo = screen.getByLabelText('Ângulo do recorte inclinado (graus)')
  fireEvent.change(campo, { target: { value: '15' } })
  fireEvent.submit(campo.closest('form')!)
  expect(motor.girarLinhas.mock.calls.length).toBeGreaterThan(antes)
})

it('medidas aparecem no painel, ganham nome, desfazer/refazer (botoes e Ctrl+Z/Ctrl+Y) e podem ser apagadas', async () => {
  await abrir()
  await volumeChegou({ escalaConfirmada: false }) // N1-04: os mm levam a marca
  painel('Medidas')
  expect(screen.getByText(/Escolha uma medida/)).toBeTruthy()
  // sem historico: os botoes ficam desligados
  expect((screen.getByRole('button', { name: 'Desfazer' }) as HTMLButtonElement).disabled).toBe(true)
  motor.historico = { desfazer: true, refazer: false }
  act(() => motor.callbacks!.aoMedidas([
    { uid: 'm1', tipo: 'distancia', texto: '31,34 mm', plano: 'axial' },
    { uid: 'm2', tipo: 'angulo', texto: '92,0°', plano: null },
  ]))
  expect(screen.getByText('31,34 mm')).toBeTruthy()
  // nome da medida: comeca com o tipo e o numero como dica
  const nome = screen.getByLabelText('Nome da medida 1') as HTMLInputElement
  expect(nome.placeholder).toBe('Distância 1')
  fireEvent.change(nome, { target: { value: 'Altura 36' } })
  expect(nome.value).toBe('Altura 36')
  // desfazer pelo botao; depois refazer pelo teclado
  fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
  expect(motor.desfazer).toHaveBeenCalledTimes(1)
  expect((screen.getByRole('button', { name: 'Refazer' }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.keyDown(window, { key: 'y', ctrlKey: true })
  expect(motor.refazer).toHaveBeenCalledTimes(1)
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
  expect(motor.desfazer).toHaveBeenCalledTimes(2)
  fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true })
  expect(motor.refazer).toHaveBeenCalledTimes(2)
  // digitando no nome, Ctrl+Z e do campo de texto (nao desfaz medida)
  fireEvent.keyDown(nome, { key: 'z', ctrlKey: true })
  expect(motor.desfazer).toHaveBeenCalledTimes(2)
  motor.historico = { desfazer: false, refazer: false }
  // perfil de densidade (so na distancia): grafico, resumo e limiar
  expect(screen.queryByRole('button', { name: 'Perfil de densidade da medida 2' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Perfil de densidade da medida 1' }))
  expect(screen.getByRole('img', { name: 'Densidade ao longo de 3,0 mm (não calibrado)' })).toBeTruthy()
  expect(screen.getByText('Mín 100 · Máx 1100 · Média 575 HU')).toBeTruthy()
  expect(screen.getByText('Acima de 700 HU: 1,0 mm em 1 trecho (não calibrado)')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '1000' }))
  expect(screen.getByText('Acima de 1000 HU: 0,0 mm em 1 trecho (não calibrado)')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Apagar Distância' }))
  expect(motor.apagarMedida).toHaveBeenCalledWith('m1')
  // "Apagar todas" pede confirmacao: o 1o clique so avisa
  fireEvent.click(screen.getByRole('button', { name: 'Apagar todas' }))
  expect(motor.apagarMedidas).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Clique de novo para apagar todas' }))
  expect(motor.apagarMedidas).toHaveBeenCalled()
})

it('cursor, carga do volume, foto, painel, atalhos e voltar', async () => {
  const { voltar } = await abrir()
  act(() => motor.callbacks!.aoVolume({ carregado: false, progresso: 40, reduzido: false, dimensoes: null, espacamento: null, escala: null }))
  expect(screen.getAllByText(/40%/).length).toBeGreaterThan(0)
  act(() => motor.callbacks!.aoCursor('x 1 · y 2 | 955 (≈ -13 HU)'))
  expect(screen.getByText(/955 \(≈ -13 HU\)/)).toBeTruthy()

  const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Foto do quadro ativo (PNG)' }))
  expect(motor.foto).toHaveBeenCalledWith('axial')
  expect(clique).toHaveBeenCalled()
  clique.mockRestore()

  fireEvent.keyDown(window, { key: '?' })
  expect(screen.getByRole('dialog', { name: 'Atalhos de teclado' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Atalhos de teclado' }))
  expect(screen.queryByRole('dialog', { name: 'Atalhos de teclado' })).toBeNull()

  fireEvent.keyDown(window, { key: 'p' })
  expect(screen.queryByRole('complementary', { name: 'Painel de ajustes' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Abrir o painel' }))
  expect(screen.getByRole('complementary', { name: 'Painel de ajustes' })).toBeTruthy()

  // tela cheia: o navegador simulado recusa; a tela segue sem erro
  ;(HTMLElement.prototype as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = vi.fn(async () => { throw new Error('nao') })
  fireEvent.keyDown(window, { key: 'f' })
  fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }))

  // teclas dentro de campos nao mudam ferramenta
  motor.escolherFerramenta.mockClear()
  painel('Série')
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'd' })
  expect(motor.escolherFerramenta).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  expect(voltar).toHaveBeenCalled()
})

it('Sair: encerra a sessao, desliga o motor e recarrega no login (mesmo sem resposta)', async () => {
  const substituir = vi.fn()
  const local = window.location
  Object.defineProperty(window, 'location', { configurable: true, value: { ...local, replace: substituir } })
  try {
    const s = servidorFalso({ 'POST /auth/logout': 'SEM_CONEXAO' })
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }))
    await waitFor(() => expect(substituir).toHaveBeenCalledWith('/login'))
    expect(s.pedidos.some((p) => p.metodo === 'POST' && p.caminho === '/auth/logout')).toBe(true)
    expect(motor.fechar).toHaveBeenCalled()
  } finally {
    Object.defineProperty(window, 'location', { configurable: true, value: local })
  }
})

it('estudo sem volume, sem permissao e falha ao carregar', async () => {
  dados.listarSeries.mockResolvedValueOnce([SERIES[2]])
  montarTela(<EstacaoTrabalho estudo="1.2.3" onVoltar={() => undefined} />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/não tem série de tomografia/)
  cleanup()

  dados.listarSeries.mockRejectedValueOnce(new Error('sem-permissao'))
  montarTela(<EstacaoTrabalho estudo="1.2.3" onVoltar={() => undefined} />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/permissão/)
  cleanup()

  motor.falhaAbrir = 'falha-dicomweb'
  montarTela(<EstacaoTrabalho estudo="1.2.3" onVoltar={() => undefined} />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível/)
})

it('modo Pintura (21/12): botão na barra abre o pintor pessoal; apagado fora do Workstation', async () => {
  // o botão fica na barra de ferramentas (rótulo = a dica), onde o usuário procura
  const nomePincel = /Pintar estruturas/
  // com orthancReferenceId + curationId + Workstation: o botão "Pintura" liga o pintor
  await abrir({ curationId: 7, orthancReferenceId: 100, podeWorkstation: true, podePublicar: true })
  const pintura = screen.getByRole('button', { name: nomePincel })
  expect(pintura.className).not.toMatch(/grayscale/)
  expect(screen.queryByTestId('stub-pintor')).toBeNull()
  fireEvent.click(pintura)
  const pintor = await screen.findByTestId('stub-pintor')
  expect(pintor.dataset.ref).toBe('100')
  expect(pintor.dataset.curation).toBe('7')
  expect(pintor.dataset.pessoal).toBe('true')
  expect(pintor.dataset.publicar).toBe('true')
  cleanup()
  // sem Workstation: botão apagado; clicar mostra a mensagem e NÃO abre o pintor
  await abrir({ curationId: 7, orthancReferenceId: 100, podeWorkstation: false })
  const pintura2 = screen.getByRole('button', { name: nomePincel })
  expect(pintura2.className).toMatch(/grayscale/)
  fireEvent.click(pintura2)
  expect(screen.queryByTestId('stub-pintor')).toBeNull()
  expect(screen.getByRole('alert').textContent).toMatch(/Workstation/)
})

it('modo Pintura (RDX-031): com ela aberta, o teclado e a passagem automática não mexem na Estação atrás', async () => {
  await abrir({ curationId: 7, orthancReferenceId: 100, podeWorkstation: true })
  await volumeChegou()
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 10, total: 128, zoom: 1, largura: null, nivel: null }))
  fireEvent.click(document.querySelector('[data-cine="axial"]')!)
  await waitFor(() => expect(motor.avancarCineCorte).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: /Pintar estruturas/ }))
  await screen.findByTestId('stub-pintor')
  motor.avancarCineCorte.mockClear()
  motor.desfazer.mockClear()
  motor.passarCorte.mockClear()
  for (const key of ['ArrowUp', 'PageDown', '[']) fireEvent.keyDown(window, { key })
  fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
  await new Promise((r) => setTimeout(r, 320))
  expect(motor.passarCorte).not.toHaveBeenCalled()
  expect(motor.girarLinhas).not.toHaveBeenCalled()
  expect(motor.desfazer).not.toHaveBeenCalled()
  expect(motor.avancarCineCorte).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Voltar ao 3D' })) // de volta, as teclas valem de novo
  fireEvent.keyDown(window, { key: 'ArrowUp' })
  expect(motor.passarCorte).toHaveBeenCalledWith('axial', -1)
})

it.each([[true], [false]])('RDX-173: "Calibrar antes", no 3D da Pintura, leva ao painel Medidas; pode calibrar = %s', async (podeGerarSerie) => {
  await abrir({ curationId: 7, orthancReferenceId: 100, podeWorkstation: true, podeGerarSerie })
  await volumeChegou()
  fireEvent.click(screen.getByRole('button', { name: /Pintar estruturas/ }))
  await screen.findByTestId('stub-pintor')
  const botao = screen.queryByRole('button', { name: 'calibrar antes' })
  if (!podeGerarSerie) return expect(botao).toBeNull()
  fireEvent.click(botao!)
  expect(screen.queryByTestId('stub-pintor')).toBeNull()
  expect(await screen.findByRole('button', { name: 'Calibrar medidas' })).toBeTruthy()
})

it('modo Pintura (21/12): sem orthancReferenceId, resolve o ref pelo curationId (serie-info)', async () => {
  // robustez: a tela que abre a Estação pode não passar o orthancReferenceId;
  // a Estação o busca sozinha pelo curationId e o pincel aparece mesmo assim.
  servidorFalso({ 'GET /search/7/serie-info': { corpo: { eh_serie: true, total_cortes: 12, orthanc_reference_id: 321 } } })
  await abrir({ curationId: 7, podeWorkstation: true }) // SEM orthancReferenceId
  const pintura = await screen.findByRole('button', { name: /Pintar estruturas/ })
  fireEvent.click(pintura)
  const pintor = await screen.findByTestId('stub-pintor')
  expect(pintor.dataset.ref).toBe('321') // o ref resolvido chega ao pintor
})

// ------------------------------------------------------------------ etapa 1b
const GERADA = {
  id: 3, serie_uid: '1.2.3.77', numero_serie: 9803, total_cortes: 21, criado_em: '2026-11-30T20:00:00Z', criado_por: 'Curador Teste',
  parametros: { nome: 'Longo eixo 36', intervalo_mm: 1, espessura_mm: 0, modo: 'media' },
}

it('sem permissao (estudante): nao publica no estudo, mas salva na propria pasta', async () => {
  let itens: unknown[] = []
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': () => ({ corpo: { itens, bytes_usados: 0, limite_bytes: 1024 ** 3 } }),
    'POST /pasta/reformatacao': () => {
      itens = [{ id: 1, tipo: 'reformatacao', nome: 'Meu', estudo_uid: '9.9.9', serie_uid: '9.9.9.1', numero_serie: 9901,
        total_imagens: 21, bytes: 1, criado_em: null, parametros: {} }]
      return { status: 201, corpo: { total_imagens: 21 } }
    },
  })
  await abrir()
  painel('Reformatar')
  expect(screen.queryByRole('button', { name: 'Gerar série no estudo' })).toBeNull()
  const salvar = screen.getByRole('button', { name: 'Salvar na minha pasta' }) as HTMLButtonElement
  expect(salvar.disabled).toBe(true)
  await volumeChegou()
  fireEvent.change(screen.getByLabelText('De (mm)'), { target: { value: '-10' } })
  fireEvent.change(screen.getByLabelText('Até (mm)'), { target: { value: '10' } })
  fireEvent.change(screen.getByLabelText('Nome da série (opcional)'), { target: { value: 'Meu' } })
  fireEvent.click(salvar)
  const pergunta = await screen.findByRole('alertdialog', { name: 'Salvar na sua pasta?' })
  expect(pergunta.textContent).toMatch(/21 cortes paralelos ao plano Axial vão para a SUA pasta/)
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByText(/Salvo na sua pasta: 21 imagens/)).toBeTruthy()
  expect(s.pedidos.find((p) => p.metodo === 'POST')!.corpo).toEqual({
    normal: [0, 0.5, 0.866], cima: [0, -0.866, 0.5], centro: [10, 20, 30], serie_uid: '1.2.3.1',
    inicio_mm: -10, fim_mm: 10, intervalo_mm: 1, espessura_mm: 0, modo: 'mip', nome: 'Meu',
  })
  // a pasta recarregou; abrir o item: e outro estudo (o privado), a pagina troca
  const assign = vi.fn()
  const local = window.location
  Object.defineProperty(window, 'location', { configurable: true, value: { ...local, assign } })
  painel('Pasta do exame')
  try {
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir na Estação' }))
    expect(assign).toHaveBeenCalledWith('/estacao?estudo=9.9.9&serie=9.9.9.1')
  } finally {
    Object.defineProperty(window, 'location', { configurable: true, value: local })
  }
})

it('pasta: dentro do proprio estudo privado, abrir so troca a serie; a rotacao usa o 3D', async () => {
  servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [{ id: 2, tipo: 'reformatacao', nome: '', estudo_uid: '1.2.3', serie_uid: '1.2.3.2',
      numero_serie: 9902, total_imagens: 30, bytes: 1, criado_em: null, parametros: {} }], bytes_usados: 1, limite_bytes: 1024 ** 3 } },
    'POST /pasta/rotacao': { status: 201, corpo: { total_imagens: 7 } },
  })
  await abrir()
  await volumeChegou()
  painel('Pasta do exame')
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir na Estação' }))
  await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.2', expect.anything()))
  await volumeChegou()
  fireEvent.click(screen.getByRole('button', { name: 'Gerar e salvar na minha pasta' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar' }))
  painel('Reformatar')
  expect(await screen.findByText('Salvo na sua pasta: 7 imagens.')).toBeTruthy()
  expect(motor.capturarRotacoes).toHaveBeenCalledTimes(1)
  expect(motor.capturarRotacoes.mock.calls[0][0]).toHaveLength(7)
})

it('pasta: o servidor recusa a reformatacao e a mensagem aparece', async () => {
  servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'POST /pasta/reformatacao': { status: 404, corpo: { detail: 'Série não encontrada (ou é uma série gerada: use a série original da tomografia).' } },
  })
  await abrir()
  await volumeChegou()
  painel('Reformatar')
  fireEvent.click(screen.getByRole('button', { name: 'Salvar na minha pasta' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Salvar' }))
  expect((await screen.findByText(/use a série original/)).getAttribute('role')).toBe('alert')
})

it('curadoria: gera serie pela angulacao do quadro ativo, com confirmacao, e a lista atualiza', async () => {
  let lista = [GERADA]
  const s = servidorFalso({
    'GET /reconstrucao/serie/1.2.3.1/obliqua': () => ({ corpo: lista }),
    'POST /reconstrucao/serie/1.2.3.1/obliqua': () => {
      lista = [{ ...GERADA, id: 4, serie_uid: '1.2.3.78', numero_serie: 9804, total_cortes: 5, parametros: {} }, GERADA]
      return { status: 201, corpo: { numero_serie: 9804, total_cortes: 5 } }
    },
  })
  await abrir({ podeGerarSerie: true })
  expect(await screen.findByText(/Série 9803 · Longo eixo 36 · 21 cortes/)).toBeTruthy()
  painel('Reformatar')
  const botao = screen.getByRole('button', { name: 'Gerar série no estudo' }) as HTMLButtonElement
  expect(botao.disabled).toBe(true) // volume ainda nao carregou
  await volumeChegou()
  expect(botao.disabled).toBe(false)

  fireEvent.change(screen.getByLabelText('De (mm)'), { target: { value: '-2' } })
  fireEvent.change(screen.getByLabelText('Até (mm)'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('A cada (mm)'), { target: { value: '1' } })
  fireEvent.change(screen.getByLabelText('Nome da série (opcional)'), { target: { value: ' Longo eixo 46 ' } })
  painel('Espessura')
  fireEvent.click(within(screen.getByRole('group', { name: 'Espessura do corte' })).getByRole('button', { name: '2 mm' }))
  expect(screen.getByText('5 cortes · 2 mm · MIP')).toBeTruthy()

  // cancelar nao envia nada
  fireEvent.click(botao)
  const pergunta = await screen.findByRole('alertdialog', { name: 'Gerar série nova no estudo?' })
  expect(pergunta.textContent).toMatch(/5 cortes paralelos ao plano Axial/)
  fireEvent.click(within(pergunta).getAllByRole('button', { name: 'Cancelar' }).at(-1)!)
  expect(s.pedidos.filter((p) => p.metodo === 'POST')).toHaveLength(0)

  fireEvent.click(botao)
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar série' }))
  expect(await screen.findByText(/Série 9804 gerada com 5 cortes/)).toBeTruthy()
  const post = s.pedidos.find((p) => p.metodo === 'POST')!
  expect(post.corpo).toEqual({
    normal: [0, 0.5, 0.866], cima: [0, -0.866, 0.5], centro: [10, 20, 30],
    inicio_mm: -2, fim_mm: 2, intervalo_mm: 1, espessura_mm: 2, modo: 'mip', nome: 'Longo eixo 46',
  })
  // lista e series recarregadas; a serie de 5 cortes so abre no OHIF
  await screen.findByText(/Série 9804 · sem nome · 5 cortes/)
  expect(screen.getByText('ver no OHIF')).toBeTruthy()
  expect(dados.listarSeries).toHaveBeenCalledTimes(2)
  // abrir a serie gerada (21 cortes) na propria Estacao
  painel('Reformatar')
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
  await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.77', expect.anything()))
})

it('curadoria: erros do servidor aparecem; quadro 3D ativo pede um plano', async () => {
  let resposta: unknown = { status: 422, corpo: { detail: 'O centro do plano está fora da tomografia.' } }
  servidorFalso({
    'GET /reconstrucao/serie/1.2.3.1/obliqua': { status: 404, corpo: {} },
    'POST /reconstrucao/serie/1.2.3.1/obliqua': () => resposta as never,
  })
  await abrir({ podeGerarSerie: true })
  await volumeChegou()
  painel('Reformatar')
  const botao = screen.getByRole('button', { name: 'Gerar série no estudo' })
  const confirmar = async () => {
    fireEvent.click(botao)
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar série' }))
  }
  await confirmar()
  expect((await screen.findByText(/fora da tomografia/)).getAttribute('role')).toBe('alert')
  resposta = { status: 500, corpo: {} }
  await confirmar()
  expect(await screen.findByText('Não foi possível gerar a série. Tente de novo.')).toBeTruthy()
  resposta = 'SEM_CONEXAO'
  await confirmar()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gerar série no estudo' })).toBeTruthy())
  expect(screen.getByText('Não foi possível gerar a série. Tente de novo.')).toBeTruthy()

  // com o 3D ativo o botao fica desligado (o 3D nao tem plano)
  fireEvent.pointerDown(screen.getByRole('region', { name: '3D' }))
  expect((screen.getByRole('button', { name: 'Gerar série no estudo' }) as HTMLButtonElement).disabled).toBe(true)
})

// ------------------------------------------------------------------ etapa 1c
it('3D avancado: predefinicoes, vistas, recorte, 3D fino e foto do 3D', async () => {
  await abrir()
  await volumeChegou()
  painel('3D')
  const pred = screen.getByRole('group', { name: 'Predefinições do 3D' })
  expect(within(pred).getByRole('button', { name: 'Osso' }).getAttribute('aria-pressed')).toBe('true')
  // limiar manual e depois trocar de predefinicao: volta ao automatico
  fireEvent.change(screen.getByRole('slider', { name: 'Limiar do 3D (HU)' }), { target: { value: '700' } })
  fireEvent.click(within(pred).getByRole('button', { name: 'Dentes' }))
  expect(motor.predefinicao3d).toHaveBeenLastCalledWith('dentes')
  expect(screen.getByText(/≈ 260 HU · automático/)).toBeTruthy()
  expect(screen.getByText(/corte entre osso e dente/)).toBeTruthy()
  for (const [nome, chave] of [['Pele', 'pele'], ['Vias aéreas', 'viasAereas'], ['MIP 3D', 'mip']]) {
    fireEvent.click(within(pred).getByRole('button', { name: nome }))
    expect(motor.predefinicao3d).toHaveBeenLastCalledWith(chave)
  }
  // vistas: giram a camera e deixam o 3D ativo
  fireEvent.click(within(screen.getByRole('group', { name: 'Vistas do 3D' })).getByRole('button', { name: 'Direita' }))
  expect(motor.vista3d).toHaveBeenLastCalledWith('direita')
  // recorte: cada ponta nao passa da outra
  fireEvent.change(screen.getByRole('slider', { name: 'Recorte do lado A' }), { target: { value: '30' } })
  expect(motor.recorte3d.mock.calls.at(-1)![0]).toEqual({ x: [0, 1], y: [0.3, 1], z: [0, 1] })
  fireEvent.change(screen.getByRole('slider', { name: 'Recorte do lado P (fim)' }), { target: { value: '10' } })
  expect(motor.recorte3d.mock.calls.at(-1)![0]).toEqual({ x: [0, 1], y: [0.3, 0.32], z: [0, 1] })
  fireEvent.change(screen.getByRole('slider', { name: 'Recorte do lado A' }), { target: { value: '90' } })
  expect((motor.recorte3d.mock.calls.at(-1)![0] as { y: number[] }).y[0]).toBeCloseTo(0.3)
  // 05/12/2026 (Documento Mestre 4.6): remover a caixa (recortar DENTRO) e voltar a manter
  const modos = screen.getByRole('group', { name: 'O que fazer com a caixa' })
  expect(within(modos).getByRole('button', { name: 'Manter a caixa' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(within(modos).getByRole('button', { name: 'Remover a caixa' }))
  expect(motor.recorte3d.mock.calls.at(-1)![1]).toBe('remover')
  expect(within(modos).getByRole('button', { name: 'Remover a caixa' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(within(modos).getByRole('button', { name: 'Manter a caixa' }))
  expect(motor.recorte3d.mock.calls.at(-1)![1]).toBe('manter')
  fireEvent.click(screen.getByRole('button', { name: 'Sem recorte' }))
  expect(motor.recorte3d.mock.calls.at(-1)![0]).toEqual({ x: [0, 1], y: [0, 1], z: [0, 1] })
  // 3D fino liga e desliga
  fireEvent.click(screen.getByRole('button', { name: '3D fino' }))
  expect(motor.qualidade3d).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByRole('button', { name: '3D fino' }))
  expect(motor.qualidade3d).toHaveBeenLastCalledWith(false)
  // foto do 3D (mesmo com outro quadro ativo)
  const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Axial' }))
  fireEvent.click(screen.getByRole('button', { name: 'Foto do 3D (PNG)' }))
  await waitFor(() => expect(motor.foto).toHaveBeenLastCalledWith('tresD'))
  clique.mockRestore()
})

it('caixa arrastada (Fase 2): liga o modo e desenha o recorte num quadro 2D', async () => {
  await abrir()
  await volumeChegou()
  painel('3D')
  fireEvent.click(screen.getByRole('button', { name: 'Desenhar caixa' }))
  // a camada de captura aparece nos quadros 2D (uma por plano)
  const camada = screen.getByRole('application', { name: 'Desenhar a caixa de recorte no quadro Axial' })
  fireEvent.pointerDown(camada, { clientX: 10, clientY: 10, pointerId: 1 })
  fireEvent.pointerMove(camada, { clientX: 80, clientY: 90, pointerId: 1 })
  fireEvent.pointerUp(camada, { clientX: 80, clientY: 90, pointerId: 1 })
  expect(motor.recorteDaCaixa).toHaveBeenCalledWith('axial', 10, 10, 80, 90)
  // arrasto curto (clique) nao vira recorte
  motor.recorteDaCaixa.mockClear()
  fireEvent.pointerDown(camada, { clientX: 40, clientY: 40, pointerId: 2 })
  fireEvent.pointerUp(camada, { clientX: 42, clientY: 41, pointerId: 2 })
  expect(motor.recorteDaCaixa).not.toHaveBeenCalled()
  // mover/soltar sem ter comecado um arrasto: nao faz nada (retorno antecipado)
  fireEvent.pointerMove(camada, { clientX: 5, clientY: 5, pointerId: 9 })
  fireEvent.pointerUp(camada, { clientX: 5, clientY: 5, pointerId: 9 })
  expect(motor.recorteDaCaixa).not.toHaveBeenCalled()
  // arrasto com largura mas quase sem altura: tambem ignora (outro lado do ||)
  fireEvent.pointerDown(camada, { clientX: 10, clientY: 50, pointerId: 7 })
  fireEvent.pointerUp(camada, { clientX: 80, clientY: 52, pointerId: 7 })
  expect(motor.recorteDaCaixa).not.toHaveBeenCalled()
  // arrasto comecado no Axial; mover num quadro de outro plano e ignorado la
  const camadaSag = screen.getByRole('application', { name: 'Desenhar a caixa de recorte no quadro Sagital' })
  fireEvent.pointerDown(camada, { clientX: 10, clientY: 10, pointerId: 8 })
  fireEvent.pointerMove(camadaSag, { clientX: 50, clientY: 50, pointerId: 8 }) // outro plano: ignorado la
  fireEvent.pointerMove(camada, { clientX: 60, clientY: 60, pointerId: 8 })    // de volta no Axial: atualiza
  fireEvent.pointerUp(camada, { clientX: 60, clientY: 60, pointerId: 8 })
  expect(motor.recorteDaCaixa).toHaveBeenLastCalledWith('axial', 10, 10, 60, 60)
  // quando a cena nao consegue converter (devolve null), nao aplica recorte
  motor.recorteDaCaixa.mockReturnValueOnce(null)
  fireEvent.pointerDown(camada, { clientX: 10, clientY: 10, pointerId: 3 })
  fireEvent.pointerMove(camada, { clientX: 70, clientY: 70, pointerId: 3 })
  fireEvent.pointerUp(camada, { clientX: 70, clientY: 70, pointerId: 3 })
  expect(motor.recorteDaCaixa).toHaveBeenCalledWith('axial', 10, 10, 70, 70)
  // soltar num quadro de outro plano do que comecou: ignora (c.plano !== p)
  motor.recorteDaCaixa.mockClear()
  fireEvent.pointerDown(camada, { clientX: 10, clientY: 10, pointerId: 10 })
  fireEvent.pointerMove(camada, { clientX: 70, clientY: 70, pointerId: 10 })
  fireEvent.pointerUp(camadaSag, { clientX: 70, clientY: 70, pointerId: 10 })
  expect(motor.recorteDaCaixa).not.toHaveBeenCalled()
  // desligar o modo tira a camada
  fireEvent.click(screen.getByRole('button', { name: 'Desenhar caixa' }))
  expect(screen.queryByRole('application', { name: 'Desenhar a caixa de recorte no quadro Axial' })).toBeNull()
})

it('3D avancado: sem as direcoes do volume os lados vem do padrao (D-E, A-P, I-S)', async () => {
  motor.semEixos = true
  await abrir()
  await volumeChegou()
  expect(screen.getByText('D–E')).toBeTruthy()
  expect(screen.getByText('A–P')).toBeTruthy()
  expect(screen.getByText('I–S')).toBeTruthy()
})

// ------------------------------------------------------------------ 01/12/2026: linhas praticas e guia
it('girar as linhas sem arrastar: botoes, teclado e angulo digitado (no plano ativo)', async () => {
  await abrir()
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 1, total: 2, zoom: 1, largura: null, nivel: null, inclinacao: 12.5 }))
  expect(document.querySelector('[data-inclinacao]')!.textContent).toBe('12,5°')
  expect(within(screen.getByRole('region', { name: 'Axial' })).getByText(/∠ 12,5°/)).toBeTruthy()
  painel('Ângulo')
  const grupo = screen.getByRole('group', { name: 'Girar as linhas' })
  fireEvent.click(within(grupo).getByRole('button', { name: 'Girar 5° no sentido anti-horário' }))
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('axial', 5)
  fireEvent.click(within(grupo).getByRole('button', { name: 'Girar 1° no sentido horário' }))
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('axial', -1)
  // teclado: [ ] = 1 grau; com Shift ({ }) = 5 graus; no plano ativo
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Coronal' }))
  fireEvent.keyDown(window, { key: '[' })
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('coronal', 1)
  fireEvent.keyDown(window, { key: '}' })
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('coronal', -5)
  fireEvent.keyDown(window, { key: '{' })
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('coronal', 5)
  fireEvent.keyDown(window, { key: ']' })
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('coronal', -1)
  // angulo digitado: vai direto (gira a diferenca do atual)
  const campo = screen.getByLabelText('Ângulo das linhas (graus)')
  fireEvent.change(campo, { target: { value: '20,5' } })
  fireEvent.submit(campo.closest('form')!)
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('coronal', 8)
  expect((campo as HTMLInputElement).value).toBe('')
  // invalido: nada
  motor.girarLinhas.mockClear()
  fireEvent.change(campo, { target: { value: '999' } })
  fireEvent.submit(campo.closest('form')!)
  fireEvent.change(campo, { target: { value: 'abc' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
  expect(motor.girarLinhas).not.toHaveBeenCalled()
  // sem leitura de inclinacao: considera 0; com o 3D ativo gira as linhas do axial
  motor.inclinacaoAtual = null
  fireEvent.pointerDown(screen.getByRole('region', { name: '3D' }))
  fireEvent.change(campo, { target: { value: '10' } })
  fireEvent.submit(campo.closest('form')!)
  expect(motor.girarLinhas).toHaveBeenLastCalledWith('axial', 10)
})

// ------------------------------------------------------------------ 11/12/2026: desfazer/refazer da angulação (Reformatar)
it('desfazer e refazer a angulação: os botões habilitam conforme o histórico', async () => {
  await abrir()
  painel('Ângulo')
  const desfazer = () => screen.getByRole('button', { name: 'Desfazer' }) as HTMLButtonElement
  const refazer = () => screen.getByRole('button', { name: 'Refazer' }) as HTMLButtonElement
  // começam desabilitados: não há nada no histórico
  expect(desfazer().disabled).toBe(true)
  expect(refazer().disabled).toBe(true)
  // depois de um giro, passa a haver o que desfazer
  motor.estadoAngulos = vi.fn(() => ({ podeDesfazer: true, podeRefazer: false }))
  const grupo = screen.getByRole('group', { name: 'Girar as linhas' })
  fireEvent.click(within(grupo).getByRole('button', { name: 'Girar 5° no sentido anti-horário' }))
  expect(desfazer().disabled).toBe(false)
  expect(refazer().disabled).toBe(true)
  // desfazer: volta uma foto e habilita o refazer
  motor.desfazerAngulo = vi.fn(() => ({ podeDesfazer: false, podeRefazer: true }))
  fireEvent.click(desfazer())
  expect(motor.desfazerAngulo).toHaveBeenCalled()
  expect(desfazer().disabled).toBe(true)
  expect(refazer().disabled).toBe(false)
  // refazer: avança de novo
  motor.refazerAngulo = vi.fn(() => ({ podeDesfazer: true, podeRefazer: false }))
  fireEvent.click(refazer())
  expect(motor.refazerAngulo).toHaveBeenCalled()
  expect(desfazer().disabled).toBe(false)
  expect(refazer().disabled).toBe(true)
})

// ------------------------------------------------------------------ 11/12/2026: Reformatar recolhe a grade de ícones
it('Reformatar recolhe a grade de ícones; a barra "Acesse os recursos" traz de volta', async () => {
  await abrir()
  // no início a grade de ícones aparece
  expect(screen.getByRole('group', { name: 'Funções do painel' })).toBeTruthy()
  // entrar no Reformatar (Ângulo) recolhe a grade e mostra a barra
  painel('Ângulo')
  await waitFor(() => expect(screen.queryByRole('group', { name: 'Funções do painel' })).toBeNull())
  const barra = screen.getByRole('button', { name: 'Acesse os recursos aqui' })
  // clicar na barra traz a grade de volta (para navegar a outra seção)
  fireEvent.click(barra)
  expect(screen.getByRole('group', { name: 'Funções do painel' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Acesse os recursos aqui' })).toBeNull()
})

// ------------------------------------------------------------------ 11/12/2026: atalhos na Pasta do exame (Grupo C)
it('Pasta do exame mostra atalhos para Medidas, Momentos e Vídeos e eles navegam', async () => {
  await abrir()
  painel('Pasta do exame')
  const atalhos = screen.getByRole('group', { name: 'Também salvos neste exame' })
  expect(within(atalhos).getByRole('button', { name: /Medidas/ })).toBeTruthy()
  expect(within(atalhos).getByRole('button', { name: 'Momentos' })).toBeTruthy()
  expect(within(atalhos).getByRole('button', { name: 'Vídeo' })).toBeTruthy()
  // o atalho leva à seção correspondente (sem duplicar conteúdo)
  fireEvent.click(within(atalhos).getByRole('button', { name: /Medidas/ }))
  expect(screen.queryByRole('group', { name: 'Também salvos neste exame' })).toBeNull()
  const grade = screen.getByRole('group', { name: 'Funções do painel' })
  expect(within(grade).getByRole('button', { name: 'Medidas' }).getAttribute('aria-pressed')).toBe('true')
})

it('dica da ferramenta escolhida embaixo da tela', async () => {
  await abrir()
  const dica = document.querySelector('[data-dica-ferramenta]')!
  expect(dica.textContent).toMatch(/arraste a bolinha da ponta para girar/)
  fireEvent.keyDown(window, { key: 'a' })
  expect(dica.textContent).toMatch(/clique três pontos/)
})

it('guia do primeiro acesso: abre sozinho uma vez, passos, pular e reabrir', async () => {
  window.localStorage.removeItem('radix-estacao-guia-visto')
  await abrir()
  const guia = screen.getByRole('dialog', { name: 'Quatro vistas da mesma tomografia' })
  expect(within(guia).getByText('Passo 1 de 5')).toBeTruthy()
  fireEvent.click(within(guia).getByRole('button', { name: 'Próximo' }))
  expect(screen.getByRole('dialog', { name: /linhas coloridas/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Anterior' }))
  expect(screen.getByRole('dialog', { name: 'Quatro vistas da mesma tomografia' })).toBeTruthy()
  for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Próximo' }))
  expect(screen.getByText('Passo 5 de 5')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Começar' }))
  expect(screen.queryByText(/Passo \d de 5/)).toBeNull()
  expect(window.localStorage.getItem('radix-estacao-guia-visto')).toBe('1')
  // o "?" da barra de cima abre de novo; "Pular o guia" fecha
  fireEvent.click(screen.getByRole('button', { name: 'Guia rápido' }))
  fireEvent.click(screen.getByRole('button', { name: 'Pular o guia' }))
  expect(screen.queryByText(/Passo \d de 5/)).toBeNull()
})

it('guia: navegador sem armazenamento nao quebra a tela', async () => {
  const ler = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
  const gravar = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado') })
  try {
    await abrir()
    expect(screen.queryByText(/Passo \d de 5/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Guia rápido' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pular o guia' }))
    expect(screen.queryByText(/Passo \d de 5/)).toBeNull()
  } finally {
    ler.mockRestore()
    gravar.mockRestore()
  }
})

it('controles no canto de cada quadro: zoom, mover e brilho/contraste arrastando (e pelo teclado)', async () => {
  await abrir()
  const barra = screen.getByRole('toolbar', { name: 'Controles do quadro Sagital' })
  fireEvent.click(within(barra).getByRole('button', { name: 'Aproximar (zoom +)' }))
  expect(motor.zoomPasso).toHaveBeenLastCalledWith('sagital', 1.25)
  fireEvent.click(within(barra).getByRole('button', { name: 'Afastar (zoom −)' }))
  expect(motor.zoomPasso).toHaveBeenLastCalledWith('sagital', 0.8)
  const mover = within(barra).getByRole('button', { name: 'Mover a imagem: aperte aqui e arraste' })
  fireEvent.pointerDown(mover, { clientX: 100, clientY: 100, pointerId: 1 })
  fireEvent.pointerMove(mover, { clientX: 130, clientY: 90, pointerId: 1 })
  fireEvent.pointerMove(mover, { clientX: 130, clientY: 90, pointerId: 1 }) // parado: nada
  fireEvent.pointerUp(mover, { pointerId: 1 })
  fireEvent.pointerMove(mover, { clientX: 200, clientY: 200, pointerId: 1 }) // ja soltou: nada
  expect(motor.moverArrastando.mock.calls).toEqual([['sagital', 30, -10]])
  fireEvent.keyDown(mover, { key: 'ArrowLeft' })
  expect(motor.moverArrastando).toHaveBeenLastCalledWith('sagital', -10, 0)
  fireEvent.keyDown(mover, { key: 'Enter' }) // outra tecla: nada
  expect(motor.moverArrastando).toHaveBeenCalledTimes(2)
  const janela = within(barra).getByRole('button', { name: /Brilho e contraste/ })
  fireEvent.pointerDown(janela, { clientX: 0, clientY: 0, pointerId: 2 })
  fireEvent.pointerMove(janela, { clientX: 15, clientY: -5, pointerId: 2 })
  fireEvent.pointerCancel(janela, { pointerId: 2 })
  expect(motor.janelaArrastando).toHaveBeenLastCalledWith('sagital', 15, -5)
  fireEvent.keyDown(janela, { key: 'ArrowUp' })
  expect(motor.janelaArrastando).toHaveBeenLastCalledWith('sagital', 0, -10)
  // o 3D nao tem brilho/contraste por janela
  const tres = screen.getByRole('toolbar', { name: 'Controles do quadro 3D' })
  expect(within(tres).queryByRole('button', { name: /Brilho e contraste/ })).toBeNull()
})

it('aberta pelo visualizador (04/12): barra de acoes, ficha, navegacao e "Visualizador" no lugar de "Voltar"', async () => {
  const anterior = vi.fn()
  const { voltar } = await abrir({
    rotuloVoltar: 'Visualizador',
    navegacao: { posicao: '2/3', anterior },
    barraAcoes: <button type="button">ação de teste</button>,
    painelFicha: <p>ficha de teste</p>,
  })
  fireEvent.click(screen.getByRole('button', { name: 'Visualizador' }))
  expect(voltar).toHaveBeenCalledTimes(1)
  const seq = screen.getByRole('group', { name: 'Imagens da sequência' })
  expect(within(seq).getByText('2/3')).toBeTruthy()
  fireEvent.click(within(seq).getByRole('button', { name: 'Imagem anterior da sequência' }))
  expect(anterior).toHaveBeenCalledTimes(1)
  expect((within(seq).getByRole('button', { name: 'Próxima imagem da sequência' }) as HTMLButtonElement).disabled).toBe(true)
  expect(within(screen.getByRole('group', { name: 'Ações da imagem' })).getByRole('button', { name: 'ação de teste' })).toBeTruthy()
  // a ficha tem o seu icone no painel
  const aside = screen.getByRole('complementary', { name: 'Painel de ajustes' })
  painel('Achados')
  expect(within(aside).getAllByRole('button', { expanded: true }).some((b) => b.textContent === 'Achados da curadoria e anotações')).toBe(true)
  expect(within(aside).getByText('ficha de teste')).toBeTruthy()
})

it('aberta sozinha (endereco /estacao): sem barra de acoes, sem ficha e sem navegacao', async () => {
  await abrir()
  expect(screen.getByRole('button', { name: 'Voltar' })).toBeTruthy()
  expect(screen.queryByRole('group', { name: 'Imagens da sequência' })).toBeNull()
  expect(screen.queryByRole('group', { name: 'Ações da imagem' })).toBeNull()
  expect(screen.queryByText('Achados da curadoria e anotações')).toBeNull()
})


it('panoramica (04/12): tracar a arcada no axial, desfazer, Backspace, Esc, salvar na pasta e publicar', async () => {
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'POST /pasta/panoramica': { status: 201, corpo: { total_imagens: 31 } },
    'POST /reconstrucao/serie/1.2.3.1/panoramica': { status: 201, corpo: { id: 9, ref_id: 55, total_cortes: 30 } },
    'GET /reconstrucao/55/9/panoramica': { corpo: { largura: 600, altura: 200, tamanho_pixel_mm: 0.3, canal: null } },
  })
  await abrir({ podeGerarSerie: true })
  painel('Panorâmica')
  // 20/12/2026 (frente A): abrir a Panorâmica leva a Estação ao axial num corte central
  await waitFor(() => expect(motor.irParaCorteCentral).toHaveBeenCalledWith('axial'))
  const tracar = screen.getByRole('button', { name: 'Traçar arcada no axial' }) as HTMLButtonElement
  expect(tracar.disabled).toBe(true) // volume ainda chegando
  await volumeChegou({ escalaConfirmada: false })
  fireEvent.click(tracar)
  expect(tracar.getAttribute('aria-pressed')).toBe('true')
  await waitFor(() => expect(motor.aoPonto).toBeTypeOf('function'))
  // quatro cliques; um deles fora da tela (nao desenha, mas conta)
  act(() => {
    motor.aoPonto!([1, 1, 0], [10, 10])
    motor.aoPonto!([4, 5, 0], [40, 50])
    motor.aoPonto!([-7, 1, 0], [70, 10])
  })
  expect(screen.getByText(/3 de até 60 pontos/)).toBeTruthy()
  const tracado = screen.getByRole('img', { name: 'Curva da arcada marcada no axial' })
  // marcadores de ponto (o handle de arrastar a largura, role="slider", não conta)
  expect(tracado.querySelectorAll('circle:not([role="slider"])')).toHaveLength(2)
  expect(tracado.querySelector('[role="slider"]')).toBeTruthy() // handle de arrastar a largura presente
  // Backspace tira o ultimo; o botao "desfazer" tambem
  fireEvent.keyDown(window, { key: 'Backspace' })
  expect(screen.getByText(/2 de até 60 pontos/).textContent).toMatch(/ mm \(não calibrado\)$/) // N1-04
  expect(screen.getByText('Marque mais 1 ponto(s) na arcada (mínimo 3)')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Gerar panorâmica na minha pasta' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Tirar o último ponto' }))
  act(() => {
    motor.aoPonto!([4, 5, 0], [40, 50])
    motor.aoPonto!([8, 1, 0], [80, 10])
  })
  // Esc para de tracar (o clique volta as ferramentas)
  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(motor.aoPonto).toBeNull())
  expect(tracar.getAttribute('aria-pressed')).toBe('false')
  // faixa, intervalo, largura e nome
  fireEvent.change(screen.getByLabelText('Faixa (mm)'), { target: { value: '99' } })
  fireEvent.blur(screen.getByLabelText('Faixa (mm)'))
  expect((screen.getByLabelText('Faixa (mm)') as HTMLInputElement).value).toBe('40')
  fireEvent.change(screen.getByLabelText('Intervalo (mm)'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('Nome (opcional)', { selector: 'input[placeholder="ex.: Arcada inferior"]' }), { target: { value: ' Inferior ' } })
  // projecao da faixa: MIP em vez da media (padrao)
  fireEvent.change(screen.getByLabelText('Projeção'), { target: { value: 'mip' } })
  // salvar na pasta
  fireEvent.click(screen.getByRole('button', { name: 'Gerar panorâmica na minha pasta' }))
  const pergunta = await screen.findByRole('alertdialog', { name: 'Gerar a panorâmica na sua pasta?' })
  fireEvent.click(within(pergunta).getByRole('button', { name: 'Gerar' }))
  painel('Reformatar')
  expect(await screen.findByText(/Salvo na sua pasta: 31 imagens/)).toBeTruthy()
  expect(s.pedidos.find((p) => p.caminho === '/pasta/panoramica')!.corpo).toEqual({
    pontos_px: [[10, 10], [40, 50], [80, 10]], espessura_mm: 40, intervalo_mm: 2, largura_mm: 40, modo: 'mip', serie_uid: '1.2.3.1', nome: 'Inferior',
  })
  // publicar no estudo (curadoria)
  painel('Panorâmica')
  fireEvent.click(screen.getByRole('button', { name: 'Publicar panorâmica no estudo' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Publicar a panorâmica no estudo?' })).getByRole('button', { name: 'Publicar' }))
  expect(await screen.findByText('Publicada no estudo: panorâmica + 30 cortes transversais.')).toBeTruthy()
  expect(s.pedidos.find((p) => p.caminho === '/reconstrucao/serie/1.2.3.1/panoramica')!.corpo).toEqual({
    pontos_px: [[10, 10], [40, 50], [80, 10]], espessura_mm: 40, intervalo_mm: 2, largura_mm: 40, modo: 'mip',
  })
  // 05/12/2026: "Marcar canal mandibular" (veio da tela de Reconstrucao antiga) abre numa janela sobre a Estacao
  fireEvent.click(screen.getByRole('button', { name: 'Marcar canal mandibular' }))
  const janelaCanal = await screen.findByRole('dialog', { name: 'Canal mandibular' })
  expect(within(janelaCanal).getByRole('img', { name: 'Panorâmica reconstruída da tomografia' }).getAttribute('src')).toContain('/reconstrucao/55/9/panoramica.png')
  fireEvent.click(within(janelaCanal).getAllByRole('button', { name: 'Fechar' })[0])
  expect(screen.queryByRole('dialog', { name: 'Canal mandibular' })).toBeNull()
  // limpar
  fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os pontos' }))
  expect(screen.getByText(/0 de até 60 pontos/)).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'Curva da arcada marcada no axial' })).toBeNull()
})

it('panoramica: erros do servidor, cancelar, sem conexao; estudante nao publica', async () => {
  let resposta: unknown = { status: 422, corpo: { detail: 'Há pontos fora do corte axial; marque a arcada dentro da imagem.' } }
  servidorFalso({
    'GET /auth/me': { corpo: { id: 7, nome: 'Ana Souza', perfil: 'curador' } },
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'POST /pasta/panoramica': () => resposta as never,
  })
  await abrir()
  await volumeChegou()
  painel('Panorâmica')
  expect(screen.queryByRole('button', { name: 'Publicar panorâmica no estudo' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Traçar arcada no axial' }))
  await waitFor(() => expect(motor.aoPonto).toBeTypeOf('function'))
  act(() => { [1, 2, 3].forEach((i) => motor.aoPonto!([i, i, 0], [i, i])) })
  expect(screen.getByText(/1 panorâmica \+ cerca de/)).toBeTruthy()
  const gerar = () => fireEvent.click(screen.getByRole('button', { name: 'Gerar panorâmica na minha pasta' }))
  gerar()
  fireEvent.click(within(await screen.findByRole('alertdialog')).getAllByRole('button', { name: 'Cancelar' }).at(-1)!)
  expect(screen.queryByRole('alert')).toBeNull()
  gerar()
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar' }))
  expect((await screen.findByText(/pontos fora do corte axial/)).getAttribute('role')).toBe('alert')
  resposta = { status: 500, corpo: {} }
  gerar()
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar' }))
  expect(await screen.findByText('Não foi possível gerar a panorâmica. Tente de novo.')).toBeTruthy()
  resposta = 'SEM_CONEXAO'
  gerar()
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gerar' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Gerar panorâmica na minha pasta' })).toBeTruthy())
  // gerar para de tracar; tracando de novo, o limite e de 60 pontos
  expect(motor.aoPonto).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Traçar arcada no axial' }))
  await waitFor(() => expect(motor.aoPonto).toBeTypeOf('function'))
  act(() => { for (let i = 0; i < 70; i++) motor.aoPonto!([i, i, 0], [i, i]) })
  expect(screen.getByText(/60 de até 60 pontos/)).toBeTruthy()
})

// INICIO e FIM dos cortes (05/12/2026): marcar no corte da tela em vez de
// digitar De/Ate; as imagens geradas aparecem como icones na mesma tela
it('Inicio e Fim: a serie vai do corte marcado no Inicio ao do Fim; miniaturas e passador', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:mini')
  URL.revokeObjectURL = vi.fn()
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'POST /pasta/reformatacao': { status: 201, corpo: { id: 7, tipo: 'reformatacao', nome: '', estudo_uid: '9.9', serie_uid: '9.9.1', numero_serie: 9901, total_imagens: 3, bytes: 1, criado_em: null, parametros: {} } },
    'GET /pasta/7/imagem/*': { corpo: 'png' },
  })
  await abrir()
  await volumeChegou({ escalaConfirmada: false })
  // Inicio no corte 40 (z = 12 mm), Fim no corte 50 (z = 15 mm), axial olhando para -z
  motor.plano = { normal: [0, 0, -1], cima: [0, -1, 0], centro: [5, 5, 12] }
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 40, total: 128, zoom: 1, largura: null, nivel: null }))
  painel('Reformatar')
  fireEvent.click(screen.getByRole('button', { name: 'Início' }))
  expect(screen.getByText('Início: Axial, corte 40 de 128')).toBeTruthy()
  motor.plano = { normal: [0, 0, -1], cima: [0, -1, 0], centro: [5, 5, 9] }
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 50, total: 128, zoom: 1, largura: null, nivel: null }))
  fireEvent.click(screen.getByRole('button', { name: 'Fim' }))
  expect(screen.getByText('Fim: Axial, corte 50 de 128')).toBeTruthy()
  expect(screen.getByText('Do Início ao Fim: 3.0 mm (não calibrado)')).toBeTruthy()
  // com as marcas, os campos De/Ate somem: escolhe-se so QUANTIDADE ou ESPESSURA
  expect(screen.queryByLabelText('De (mm)')).toBeNull()
  // padrao: 20 imagens em 3 mm = perto demais (minimo 0,2 mm) -> nao deixa gerar
  expect(screen.getByText(/Imagens perto demais/)).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Salvar na minha pasta' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Quantas imagens'), { target: { value: '4' } })
  expect(screen.getByText('4 imagens, uma a cada 1.00 mm')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Salvar na minha pasta' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByText(/Salvo na sua pasta: 3 imagens/)).toBeTruthy()
  // o plano e a posicao sao os do Inicio, mesmo que a tela ja esteja em outro corte
  expect(s.pedidos.find((p) => p.metodo === 'POST')!.corpo).toMatchObject({
    normal: [0, 0, -1], cima: [0, -1, 0], centro: [5, 5, 12], inicio_mm: 0, fim_mm: 3, intervalo_mm: 1, serie_uid: '1.2.3.1',
  })
  // as imagens geradas aparecem como icones; clicar abre o passador naquela imagem
  const icones = await screen.findAllByRole('button', { name: /^Ver a imagem/ })
  expect(icones).toHaveLength(3)
  await waitFor(() => expect(s.pedidos.filter((p) => p.caminho.startsWith('/pasta/7/imagem/'))).toHaveLength(3))
  fireEvent.click(screen.getByRole('button', { name: 'Ver a imagem 2' }))
  expect(await screen.findByRole('dialog', { name: /Imagens de/ })).toBeTruthy()
  // POR ESPESSURA: fatias de 1 mm encostadas -> 4 imagens, media, intervalo = espessura
  fireEvent.click(screen.getByRole('button', { name: 'Por espessura' }))
  fireEvent.click(within(screen.getByRole('group', { name: 'Espessura de cada fatia' })).getByRole('button', { name: '1 mm' }))
  expect(screen.getByText('4 imagens de 1 mm (fatias encostadas)')).toBeTruthy()
  // 3D SO DO TRECHO: 2 planos, normais para dentro (Inicio z=12 olhando -z ate Fim z=9)
  fireEvent.click(screen.getByRole('button', { name: 'Ver em 3D só este trecho' }))
  expect(motor.faixa3d.mock.calls.at(-1)![0]).toEqual([
    { origem: [5, 5, 12], normal: [0, 0, -1] },
    { origem: [5, 5, 9], normal: [-0, -0, 1] },
  ])
  fireEvent.click(screen.getByRole('button', { name: 'Ver o 3D inteiro' }))
  expect(motor.faixa3d.mock.calls.at(-1)![0]).toEqual([])
  // limpar as marcas volta aos campos De/Ate (ajuste manual)
  fireEvent.click(screen.getByRole('button', { name: 'Limpar Início e Fim' }))
  expect(screen.getByLabelText('De (mm)')).toBeTruthy()
  motor.plano = null
})

// RDX-075: o numero mostrado nem sempre e o de um arquivo do exame
it.each([['o corte original de cada marca', 41, 'salva'], ['plano girado ou de outra direcao', null, 'avisa']] as const)('salvar recorte: %s', async (_nome, gravado, resultado) => {
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'POST /pasta/recorte-cortes': { status: 201, corpo: { id: 8, tipo: 'recorte', nome: '', estudo_uid: '9.9', serie_uid: '9.9.2', numero_serie: 9902, total_imagens: 5, bytes: 1, criado_em: null, parametros: {} } },
  })
  await abrir()
  await volumeChegou()
  painel('Reformatar')
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 43, total: 84, zoom: 1, largura: null, nivel: null }))
  motor.gravado = gravado
  fireEvent.click(screen.getByRole('button', { name: 'Início' }))
  motor.gravado = 37 // so uma marca boa nao basta
  fireEvent.click(screen.getByRole('button', { name: 'Fim' }))
  motor.gravado = null
  fireEvent.click(screen.getByRole('button', { name: 'Salvar recorte na Pasta do exame' }))
  const pedidos = () => s.pedidos.filter((p) => p.caminho.endsWith('/pasta/recorte-cortes'))
  if (resultado === 'avisa') {
    expect(await screen.findByText(/O recorte copia os cortes originais do exame, e este quadro mostra outros/)).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(pedidos()).toHaveLength(0)
    return
  }
  const confirmar = await screen.findByRole('alertdialog')
  expect(confirmar.textContent).toContain('os cortes 37 a 41 (5 no total)')
  fireEvent.click(within(confirmar).getByRole('button', { name: 'Salvar na Pasta do exame' }))
  await waitFor(() => expect(pedidos()).toHaveLength(1))
  expect(pedidos()[0].corpo).toMatchObject({ primeiro: 37, ultimo: 41 })
})

it('Inicio e Fim em quadros diferentes: avisa e nao marca; 3D nao marca; limpar', async () => {
  await abrir()
  await volumeChegou()
  painel('Reformatar')
  fireEvent.click(screen.getByRole('button', { name: 'Início' }))
  expect(screen.getByText(/Início: Axial/)).toBeTruthy()
  // outro quadro (sagital): Fim recusado
  fireEvent.pointerDown(screen.getByRole('region', { name: 'Sagital' }))
  fireEvent.click(screen.getByRole('button', { name: 'Fim' }))
  expect(screen.getByRole('alert').textContent).toMatch(/mesmo quadro/)
  expect(screen.queryByText(/Fim: /)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Limpar Início e Fim' }))
  expect(screen.queryByText(/Início: Axial/)).toBeNull()
  fireEvent.pointerDown(screen.getByRole('region', { name: '3D' }))
  fireEvent.click(screen.getByRole('button', { name: 'Início' }))
  expect(screen.getByRole('alert').textContent).toMatch(/Clique num quadro de plano/)
})


// ONDA 1 (05/12/2026): protocolos de 1 clique e filtros prontos
it('protocolo de 1 clique arruma quadros, janela, espessura, ferramenta e 3D; filtros prontos', async () => {
  await abrir()
  await volumeChegou()
  const protocolos = () => within(screen.getByRole('group', { name: 'Protocolos de 1 clique' }))
  fireEvent.click(protocolos().getByRole('button', { name: 'Vias aéreas' }))
  expect(protocolos().getByRole('button', { name: 'Vias aéreas' }).getAttribute('aria-pressed')).toBe('true')
  expect(motor.espessura).toHaveBeenLastCalledWith(5, 'minip')
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('area')
  expect(motor.predefinicao3d).toHaveBeenLastCalledWith('viasAereas')
  expect(motor.janela).toHaveBeenLastCalledWith(1000, 150)
  fireEvent.click(protocolos().getByRole('button', { name: 'Implante' }))
  expect(motor.espessura).toHaveBeenLastCalledWith(1, 'media')
  expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('distancia')
  expect(motor.janela).toHaveBeenLastCalledWith(3000, 900)
  // terceiro molar: corte fino (0) e quadro coronal ativo
  fireEvent.click(protocolos().getByRole('button', { name: 'Terceiro molar' }))
  expect(motor.espessura).toHaveBeenLastCalledWith(0, 'media')
  // filtros
  painel('Janela')
  fireEvent.click(within(screen.getByRole('group', { name: 'Filtro da imagem' })).getByRole('button', { name: 'Menos ruído' }))
  expect(motor.suavizar).toHaveBeenLastCalledWith(0.5)
  expect(motor.nitidez).toHaveBeenLastCalledWith(0)
  fireEvent.click(within(screen.getByRole('group', { name: 'Filtro da imagem' })).getByRole('button', { name: 'Realçar bordas' }))
  expect(motor.nitidez).toHaveBeenLastCalledWith(0.6)
  expect(motor.suavizar).toHaveBeenLastCalledWith(0)
  fireEvent.change(screen.getByLabelText(/Suavizar ruído/), { target: { value: '0.3' } })
  expect(motor.suavizar).toHaveBeenLastCalledWith(0.3)
  fireEvent.click(within(screen.getByRole('group', { name: 'Filtro da imagem' })).getByRole('button', { name: 'Normal' }))
  expect(motor.nitidez).toHaveBeenLastCalledWith(0)
  expect(motor.suavizar).toHaveBeenLastCalledWith(1) // "normal" = interpolação linear (suave) por padrão
})

// ONDA 2 (05/12/2026): aula guiada (cenas) e modo exercicio (correcao na hora, nada guardado)
it('professor monta a aula com cena e pergunta, salva e compartilha; apresentacao vai ate a cena', async () => {
  const s = servidorFalso({
    'GET /auth/me': { corpo: { id: 7, nome: 'Ana Souza', perfil: 'curador' } },
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [] } },
    'GET /grupos': { corpo: { grupos: [{ id: 5, nome: 'Turma A' }] } },
    'POST /aulas': (p) => ({ status: 201, corpo: { id: 9, titulo: 'Mandíbula', serie_uid: '1.2.3.1', e_dono: true, grupos: [], passos: (p.corpo as { passos: unknown[] }).passos } }),
  })
  await abrir()
  await volumeChegou()
  painel('Aula')
  fireEvent.click(await screen.findByRole('button', { name: 'Nova aula' }))
  fireEvent.change(screen.getByLabelText('Título da aula'), { target: { value: 'Mandíbula' } })
  // cena: o cruzamento das linhas (10,20,30) e o estado da tela
  fireEvent.click(screen.getByRole('button', { name: '+ Esta cena' }))
  fireEvent.change(screen.getByLabelText('Texto do passo 1'), { target: { value: 'Veja o canal' } })
  // pergunta: o cruzamento agora (12,22,30) e a resposta
  motor.centro = [12, 22, 30]
  fireEvent.click(screen.getByRole('button', { name: /\+ Pergunta/ }))
  // sem a estrutura: avisa e nao salva
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(screen.getByRole('alert').textContent).toMatch(/estrutura/)
  fireEvent.change(screen.getByLabelText('Estrutura (resposta)'), { target: { value: 'Forame mentual' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByText('Aula salva.')).toBeTruthy()
  const corpo = s.pedidos.find((p) => p.metodo === 'POST' && p.caminho === '/aulas')!.corpo as { serie_uid: string; titulo: string; passos: Record<string, unknown>[] }
  expect(corpo.serie_uid).toBe('1.2.3.1')
  expect(corpo.passos[0]).toMatchObject({ tipo: 'cena', centro: [10, 20, 30], texto: 'Veja o canal', layout: 'quatro', quadro: 'axial', janela: 'osso' })
  expect(corpo.passos[1]).toMatchObject({ tipo: 'pergunta', alvo: [12, 22, 30], resposta: 'Forame mentual', raio_mm: 5 })
  motor.centro = [10, 20, 30]
})

it('aluno apresenta a aula compartilhada e responde clicando; a correcao vem do servidor', async () => {
  const passos = [
    { tipo: 'cena', titulo: 'Canal', texto: 'Veja o canal', layout: 'um', quadro: 'coronal', janela: 'osso', espessura_mm: 2, modo: 'media', centro: [1, 2, 3] },
    { tipo: 'pergunta', pergunta: true, titulo: 'Exercício', texto: 'Clique no forame', layout: 'quatro', quadro: 'axial', janela: 'osso', espessura_mm: 0, modo: 'media', centro: [4, 5, 6] },
  ]
  const aula = { id: 3, titulo: 'Mandíbula', serie_uid: '1.2.3.1', e_dono: false, grupos: [], passos }
  const s = servidorFalso({
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [aula] } },
    'GET /grupos': { status: 403, corpo: { detail: 'sem permissao' } },
    'GET /aulas/3': { corpo: aula },
    'POST /aulas/3/passos/2/responder': { corpo: { acerto: false } },
    'GET /aulas/3/gabarito': { corpo: { perguntas: [{ numero: 2, resposta: 'Forame mentual', alvo: [9, 9, 9], raio_mm: 4 }] } },
  })
  await abrir()
  await volumeChegou()
  // aluno nao cria aula
  painel('Aula')
  expect(screen.queryByRole('button', { name: 'Nova aula' })).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Apresentar Mandíbula' }))
  const dialogo = await screen.findByRole('dialog', { name: 'Apresentação: Mandíbula' })
  expect(within(dialogo).getByText('Passo 1 de 2')).toBeTruthy()
  expect(within(dialogo).getByText('Veja o canal')).toBeTruthy()
  await waitFor(() => expect(motor.irPara).toHaveBeenLastCalledWith([1, 2, 3]))
  expect(motor.espessura).toHaveBeenLastCalledWith(2, 'media')
  fireEvent.click(within(dialogo).getByRole('button', { name: /Próximo/ }))
  expect(await within(dialogo).findByText(/Clique na estrutura/)).toBeTruthy()
  await waitFor(() => expect(motor.clique).toBeTypeOf('function'))
  act(() => motor.clique!([1.234, 2, 3]))
  // 08/12/2026 (Fase A): durante a atividade so "ainda nao" + tentativas; NAO revela
  expect(await within(dialogo).findByText(/Ainda não\. Restam 2 tentativas/)).toBeTruthy()
  expect(within(dialogo).queryByText('Forame mentual')).toBeNull()
  expect(s.pedidos.find((p) => p.caminho === '/aulas/3/passos/2/responder')!.corpo).toEqual({ ponto: [1.23, 2, 3] })
  expect(s.pedidos.some((p) => p.caminho.includes('/gabarito'))).toBe(false) // gabarito so no fim
  // finaliza: so agora a marcacao certa aparece
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Finalizar' }))
  expect(await within(dialogo).findByText('Você acertou 0 de 1.')).toBeTruthy()
  expect(within(dialogo).getByText('Forame mentual')).toBeTruthy()
  fireEvent.click(within(dialogo).getByRole('button', { name: /Ver a marcação/ }))
  expect(motor.irPara).toHaveBeenLastCalledWith([9, 9, 9])
  fireEvent.click(within(dialogo).getByRole('button', { name: 'Encerrar a apresentação' }))
  expect(screen.queryByRole('dialog', { name: /Apresentação/ })).toBeNull()
  expect(motor.clique).toBeNull()
})


// ONDA 3, itens 5 e 7 (05/12/2026): implante virtual e alerta de margem do canal
it('planejamento educacional: marca o canal, coloca o implante e avisa abaixo da margem', async () => {
  await abrir()
  await volumeChegou({ escalaConfirmada: false })
  painel('Implante')
  expect(screen.getByRole('note').textContent).toMatch(/não validado para planejamento clínico/)
  // marcar o canal: 2 cliques nos cortes (linha em y = 28)
  fireEvent.click(screen.getByRole('button', { name: 'Marcar canal' }))
  expect(motor.clique).toBeTypeOf('function')
  act(() => motor.clique!([0, 28, 30]))
  act(() => motor.clique!([20, 28, 30]))
  expect(screen.getByText(/Marcando: .*2 pontos/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Parar' }))
  expect(motor.clique).toBeNull()
  expect(screen.getByText('Canal: 2 pontos.')).toBeTruthy()
  // implante no cruzamento (10,20,30), eixo para baixo na tela (cima do quadro = -y => eixo +y)
  motor.plano = { normal: [0, 0, -1], cima: [0, -1, 0], centro: [10, 20, 30] }
  fireEvent.click(screen.getByRole('button', { name: 'Colocar no cruzamento' }))
  // ⌀4,1 x 10: apice em y = 25 -> 3 mm do canal
  expect(screen.getByText('Folga até o canal: 3 mm (não calibrado)')).toBeTruthy()
  // a camada aparece nos quadros de plano
  expect(screen.getAllByRole('img', { name: 'Canal e implante virtual' }).length).toBeGreaterThan(0)
  // comprimento 15: apice em y = 27,5 -> 0,5 mm, abaixo da margem de 2 mm
  fireEvent.click(screen.getByRole('button', { name: 'Comprimento 15 mm' }))
  expect(screen.getByRole('alert').textContent).toBe('Atenção: folga de 0,5 mm, abaixo da margem de 2 mm (não calibrado)')
  // RDX-119: acima do limite, avisa e usa o limite
  const margem = screen.getByLabelText('Margem de segurança (mm)') as HTMLInputElement
  expect(screen.getByText('Até 5 mm')).toBeTruthy()
  fireEvent.change(margem, { target: { value: '8' } })
  expect(screen.getByText('O limite é 5 mm: foi usado esse valor.')).toBeTruthy()
  expect(margem.value).toBe('5')
  // margem menor: some o alerta
  fireEvent.change(screen.getByLabelText('Margem de segurança (mm)'), { target: { value: '0.5' } })
  expect(screen.getByText('Folga até o canal: 0,5 mm (não calibrado)')).toBeTruthy()
  // desfazer ponto e limpar; tirar o implante
  fireEvent.click(screen.getByRole('button', { name: 'Limpar' }))
  expect(screen.getByText('Marque o canal para ver a folga.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Tirar implante' }))
  expect(screen.queryByText(/Folga/)).toBeNull()
  motor.plano = null
})

// 05/12/2026: painel em icones com nome embaixo e descricao ao passar o mouse
it('painel em icones: nome embaixo, descricao no mouse, so a secao escolhida e contador de medidas', async () => {
  await abrir()
  await volumeChegou()
  const grade = screen.getByRole('group', { name: 'Funções do painel' })
  const botoes = within(grade).getAllByRole('button')
  expect(botoes.map((b) => b.textContent)).toEqual(['Protocolos', 'Série', 'Janela', 'Espessura', 'Ângulo', '3D', 'Medidas', 'Reformatar', 'Panorâmica', 'Pasta do exame', 'Momentos', 'Aula', 'Vídeo', 'Implante'])
  const janela = within(grade).getByRole('button', { name: 'Janela' })
  expect(janela.getAttribute('title')).toMatch(/Janela de osso, dentes/)
  // comeca em Protocolos; trocar mostra so a secao escolhida
  expect(within(grade).getByRole('button', { name: 'Protocolos' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByRole('group', { name: 'Filtro da imagem' })).toBeNull()
  // a descricao do icone escolhido fica escrita abaixo da grade
  expect(screen.getByTestId('descricao-grupo').textContent).toMatch(/^Protocolos: Protocolos de 1 clique/)
  fireEvent.click(janela)
  expect(janela.getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByTestId('descricao-grupo').textContent).toMatch(/^Janela: Janela de osso, dentes/)
  expect(screen.getByRole('group', { name: 'Filtro da imagem' })).toBeTruthy()
  expect(screen.queryByRole('group', { name: 'Protocolos de 1 clique' })).toBeNull()
  // contador de medidas no icone
  act(() => motor.callbacks!.aoMedidas([{ uid: 'm1', tipo: 'distancia', texto: '3 mm', plano: 'axial' }]))
  expect(within(grade).getByRole('button', { name: /Medidas/ }).textContent).toBe('Medidas1')
})

it('placa de vídeo parou: avisa e o botão abre o exame de novo (N2-01)', async () => {
  await abrir()
  volumeChegou()
  const vezes = motor.abrir.mock.calls.length
  act(() => (motor.callbacks as unknown as { aoPerderImagem: (m: string) => void }).aoPerderImagem('parou'))
  expect(screen.getByRole('alert').textContent).toMatch(/a imagem sumiu/)
  fireEvent.click(screen.getByRole('button', { name: 'Recarregar imagem' }))
  await waitFor(() => expect(motor.abrir).toHaveBeenCalledTimes(vezes + 1))
  expect(screen.queryByRole('button', { name: 'Recarregar imagem' })).toBeNull()
})

it('RDX-132: o exame não abre porque o navegador desligou o desenho: orienta, em vez de só "tente de novo"', async () => {
  placa.motivo = 'semWebgl'
  motor.abrir.mockRejectedValueOnce(new Error('sem motor'))
  try {
    await abrir()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Feche todas as janelas do navegador/))
    expect(screen.getByRole('button', { name: 'Recarregar a página' })).toBeTruthy()
  } finally {
    placa.motivo = null
  }
})

it('RDX-111: 3D com menos detalhe avisa, e o botão pede a qualidade total', async () => {
  await abrir()
  volumeChegou()
  const detalhe = (d: string) => act(() => (motor.callbacks as unknown as { ao3dDetalhe: (d: string) => void }).ao3dDetalhe(d))
  const botao = () => screen.queryByRole('button', { name: 'Usar qualidade total' })
  expect(botao()).toBeNull()
  detalhe('melhorando')
  expect(botao()).toBeNull()
  detalhe('simples')
  expect(screen.getByText('3D com menos detalhe')).toBeTruthy()
  expect(screen.getByText(/^3D com menos detalhe,/)).toBeTruthy()
  fireEvent.click(botao()!)
  expect(motor.qualidade3d).toHaveBeenLastCalledWith(false) // sem o "3D fino", a total e a normal
  detalhe('total')
  expect(botao()).toBeNull()
})

it('RDX-125: a foto do 3D espera o detalhe, com o botão desligado; se a série muda no meio, não sai a foto da outra', async () => {
  const baixar = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  try {
    await abrir()
    await volumeChegou()
    painel('3D')
    const botao = () => screen.getByRole('button', { name: 'Foto do 3D (PNG)' }) as HTMLButtonElement
    let soltar = () => {}
    motor.detalhe = new Promise<void>((ok) => { soltar = ok })
    fireEvent.click(botao())
    expect(botao().disabled).toBe(true)
    expect(screen.getByText('Melhorando o detalhe do 3D antes da foto…')).toBeTruthy()
    fireEvent.click(botao())
    await act(async () => soltar())
    expect(baixar).toHaveBeenCalledTimes(1)
    expect(botao().disabled).toBe(false)

    // com o 3D fora da tela ele nao desenha: diz na hora, em vez de esperar 15 segundos
    fireEvent.click(screen.getByRole('region', { name: 'Axial' }))
    fireEvent.keyDown(window, { key: '3' })
    fireEvent.click(botao())
    expect(screen.getByText(/O 3D não está na tela/)).toBeTruthy()
    fireEvent.keyDown(window, { key: '1' })
    expect(screen.queryByText(/O 3D não está na tela/)).toBeNull()

    // saiu da tela durante a espera: a foto nao sai, e a tela diz
    motor.detalhe = new Promise<void>((ok) => { soltar = ok })
    fireEvent.click(botao())
    fireEvent.keyDown(window, { key: '3' })
    await act(async () => soltar())
    expect(screen.getByText(/O 3D não está na tela/)).toBeTruthy()
    expect(baixar).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: '1' })

    motor.detalhe = new Promise<void>((ok) => { soltar = ok })
    fireEvent.click(botao())
    act(() => (motor.callbacks as unknown as { aoPerderImagem: (m: string) => void }).aoPerderImagem('parou'))
    fireEvent.click(screen.getByRole('button', { name: 'Recarregar imagem' })) // outra cena
    await waitFor(() => expect(motor.abrir).toHaveBeenCalledTimes(2))
    await volumeChegou()
    expect(botao().disabled).toBe(false) // a espera era da outra
    await act(async () => soltar())
    expect(baixar).toHaveBeenCalledTimes(1)
  } finally {
    motor.detalhe = Promise.resolve()
    baixar.mockRestore()
  }
})

it('RDX-125: "Registrar este momento" desligado diz por quê', async () => {
  await abrir()
  painel('Momentos')
  expect(screen.getByText('Disponível quando o exame terminar de carregar.')).toBeTruthy()
  await volumeChegou()
  expect(screen.queryByText(/^Disponível quando/)).toBeNull()
  fireEvent.pointerDown(screen.getByRole('region', { name: '3D' }))
  act(() => (motor.callbacks as unknown as { ao3dDetalhe: (d: string) => void }).ao3dDetalhe('melhorando'))
  expect(screen.getByText(/^Disponível quando o 3D terminar de ganhar detalhe/)).toBeTruthy()
})

it('RDX-103: a imagem volta sozinha quando o navegador libera, no máximo 2 vezes', async () => {
  anotarPlaca({ isContextLost: () => false, getExtension: () => null, getParameter: () => 'placa' } as never) // a pagina ja desenhou
  await abrir()
  volumeChegou()
  const perder = () => act(() => (motor.callbacks as unknown as { aoPerderImagem: (m: string) => void }).aoPerderImagem('recusou'))
  const vezes = () => motor.abrir.mock.calls.length
  const inicio = vezes()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    perder()
    expect(screen.getByRole('alert').textContent).toMatch(/volta sozinha/)
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000) })
    expect(vezes()).toBe(inicio) // ainda bloqueado
    placa.desenha = true
    for (const vez of [1, 2]) {
      await act(async () => { await vi.advanceTimersByTimeAsync(5_500) })
      await waitFor(() => expect(vezes()).toBe(inicio + vez))
      expect(screen.queryByRole('button', { name: 'Recarregar imagem' })).toBeNull()
      perder()
    }
    // caiu de novo depois de 2 voltas: para de insistir e deixa o botao
    expect(screen.getByRole('alert').textContent).not.toMatch(/volta sozinha/)
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
    expect(vezes()).toBe(inicio + 2)
    expect(screen.getByRole('button', { name: 'Recarregar imagem' })).toBeTruthy()
  } finally {
    placa.desenha = false
    vi.useRealTimers()
  }
})

it('RDX-103: a placa parou com o exame em uso: não reabre sozinha', async () => {
  await abrir()
  volumeChegou()
  const inicio = motor.abrir.mock.calls.length
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    placa.desenha = true
    act(() => (motor.callbacks as unknown as { aoPerderImagem: (m: string) => void }).aoPerderImagem('parou'))
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000) })
    expect(motor.abrir).toHaveBeenCalledTimes(inicio)
    expect(screen.getByRole('button', { name: 'Recarregar imagem' })).toBeTruthy()
  } finally {
    placa.desenha = false
    vi.useRealTimers()
  }
})

it('RDX-103: com a curva da arcada traçada, reabrir a apagaria: espera a pessoa clicar', async () => {
  anotarPlaca({ isContextLost: () => false, getExtension: () => null, getParameter: () => 'placa' } as never) // a pagina ja desenhou
  await abrir()
  await volumeChegou()
  painel('Panorâmica')
  fireEvent.click(screen.getByRole('button', { name: 'Traçar arcada no axial' }))
  await waitFor(() => expect(motor.aoPonto).toBeTypeOf('function'))
  act(() => { [1, 2, 3].forEach((i) => motor.aoPonto!([i, i, 0], [i, i])) })
  const inicio = motor.abrir.mock.calls.length
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    placa.desenha = true
    act(() => (motor.callbacks as unknown as { aoPerderImagem: (m: string) => void }).aoPerderImagem('recusou'))
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000) })
    expect(motor.abrir).toHaveBeenCalledTimes(inicio)
    expect(screen.getByRole('alert').textContent).toMatch(/precisam ser refeitos/)
  } finally {
    placa.desenha = false
    vi.useRealTimers()
  }
})

it('melhor momento: o corte registrado é o mesmo que o quadro mostra (N2-06)', async () => {
  await abrir()
  volumeChegou()
  act(() => motor.callbacks!.aoQuadro('axial', { corte: 40, total: 128, zoom: 1, largura: null, nivel: null }))
  painel('Momentos')
  fireEvent.click(screen.getByRole('button', { name: /Registrar este momento/ }))
  expect(screen.getByRole('group', { name: 'Novo melhor momento' }).textContent).toMatch(/corte 40 de 128/)
})

// 05/12/2026 (plano da Estacao, item 13): video da rolagem dos cortes e da volta do 3D
it('video: grava os cortes do quadro ativo (todos, faixa ou Inicio/Fim) e a volta do 3D; baixa o arquivo', async () => {
  const original = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
  ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = { isTypeSupported: (m: string) => m.startsWith('video/mp4') }
  URL.createObjectURL = vi.fn(() => 'blob:video')
  URL.revokeObjectURL = vi.fn()
  try {
    await abrir()
    volumeChegou()
    act(() => motor.callbacks!.aoQuadro('axial', { corte: 40, total: 128, zoom: 1, largura: null, nivel: null }))
    painel('Vídeo')
    expect(screen.getByRole('radio', { name: 'Rolagem dos cortes' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('128 quadros · 10,7 s · MP4')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Do corte'), { target: { value: '11' } })
    fireEvent.change(screen.getByLabelText('Até o corte'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Gravar vídeo' }))
    await screen.findByText('Vídeo pronto (0,0 MB).')
    const pedido = motor.gravarVideo.mock.calls[0][0] as { plano: string; cortes: number[]; fps: number; formato: { extensao: string } }
    expect(pedido.plano).toBe('axial')
    expect(pedido.cortes).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
    expect(pedido.fps).toBe(12)
    expect(pedido.formato.extensao).toBe('mp4')
    const baixar = screen.getByRole('link', { name: 'Baixar vídeo' })
    expect(baixar.getAttribute('href')).toBe('blob:video')
    expect(baixar.getAttribute('download')).toMatch(/^radix-cortes-axial-\d{4}-\d{2}-\d{2}-\d{4}\.mp4$/)
    fireEvent.click(screen.getByRole('button', { name: 'Todos (128)' }))
    expect((screen.getByLabelText('Até o corte') as HTMLInputElement).value).toBe('128')

    // volta do 3D: pede o quadro 3D; com ele ativo, 12 fps x 8 s = 96 angulos
    fireEvent.click(screen.getByRole('radio', { name: 'Volta do 3D' }))
    expect(screen.getByText('Clique no quadro 3D para gravar a volta.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Gravar vídeo' }) as HTMLButtonElement).disabled).toBe(true)
  } finally {
    ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = original
  }
})

it('video: navegador sem gravador mostra o aviso', async () => {
  const original = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
  delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder
  try {
    await abrir()
    painel('Vídeo')
    expect(screen.getByText(/Este navegador não grava vídeo/)).toBeTruthy()
  } finally {
    ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = original
  }
})

// 05/12/2026 (Curadoria): a Estacao embutida em outra tela
it('embutida: sem Voltar e sem Sair; o teclado so vale depois de um clique dentro dela', async () => {
  await abrir({ embutida: true })
  const raiz = document.querySelector('[data-estacao]') as HTMLElement
  expect(raiz.hasAttribute('data-embutida')).toBe(true)
  expect(raiz.className).not.toMatch(/fixed inset-0/)
  expect(screen.queryByRole('button', { name: /^Voltar/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Sair da conta' })).toBeNull()
  const fecharPainel = () => screen.queryByRole('button', { name: 'Recolher o painel' })
  expect(fecharPainel()).toBeTruthy()
  // clique fora (na tela de fora): P nao fecha o painel
  fireEvent.pointerDown(document.body)
  fireEvent.keyDown(window, { key: 'p' })
  expect(fecharPainel()).toBeTruthy()
  // clique dentro: agora P fecha
  fireEvent.pointerDown(raiz)
  fireEvent.keyDown(window, { key: 'p' })
  await waitFor(() => expect(fecharPainel()).toBeNull())
})

// 05/12/2026 (pedido do Luciano): apagar a medida pelo mouse e setas de desfazer/refazer a vista
it('mouse sobre a medida: aparece um "x" pequeno que apaga; desfazer/refazer ficam na barra de ferramentas', async () => {
  await abrir()
  const ferramentas = screen.getByRole('navigation', { name: 'Ferramentas' })
  const desfazerBarra = within(ferramentas).getByRole('button', { name: 'Desfazer a última ação nas medidas (Ctrl+Z)' }) as HTMLButtonElement
  expect(desfazerBarra.disabled).toBe(true)
  const axial = screen.getByRole('region', { name: 'Axial' })
  // longe de qualquer medida: nada aparece
  fireEvent.pointerMove(axial, { clientX: 50, clientY: 50, buttons: 0 })
  await new Promise((ok) => setTimeout(ok, 40))
  expect(screen.queryByRole('button', { name: 'Apagar esta medida (Ctrl+Z traz de volta)' })).toBeNull()
  // sobre a medida: o "x" aparece ao lado dela
  motor.medidaPerto.mockReturnValue({ uid: 'm9', botao: [120, 60] })
  fireEvent.pointerMove(axial, { clientX: 110, clientY: 70, buttons: 0 })
  const apagar = await screen.findByRole('button', { name: 'Apagar esta medida (Ctrl+Z traz de volta)' })
  expect(motor.medidaPerto).toHaveBeenLastCalledWith('axial', 110, 70)
  // arrastando (botao apertado): nao procura
  const chamadas = motor.medidaPerto.mock.calls.length
  fireEvent.pointerMove(axial, { clientX: 111, clientY: 71, buttons: 1 })
  await new Promise((ok) => setTimeout(ok, 40))
  expect(motor.medidaPerto.mock.calls.length).toBe(chamadas)
  motor.historico = { desfazer: true, refazer: false }
  fireEvent.click(apagar)
  expect(motor.apagarMedida).toHaveBeenCalledWith('m9')
  expect(screen.queryByRole('button', { name: 'Apagar esta medida (Ctrl+Z traz de volta)' })).toBeNull()
  // a seta da barra liga e desfaz
  expect(desfazerBarra.disabled).toBe(false)
  fireEvent.click(desfazerBarra)
  expect(motor.desfazer).toHaveBeenCalled()
  motor.medidaPerto.mockReturnValue(null)
  motor.historico = { desfazer: false, refazer: false }
})

// 06/12/2026 (relatorio de teste da Estacao): setas, Esc, texto da seta e tela cheia
it('teclado: setas e PageUp/PageDown passam cortes do quadro ativo; Esc fecha a lista de atalhos', async () => {
  await abrir()
  fireEvent.keyDown(window, { key: 'ArrowDown' })
  fireEvent.keyDown(window, { key: 'ArrowUp' })
  fireEvent.keyDown(window, { key: 'PageDown' })
  expect(motor.passarCorte.mock.calls).toEqual([['axial', 1], ['axial', -1], ['axial', 10]])
  fireEvent.keyDown(window, { key: '?' })
  expect(screen.getByText('Passar os cortes do quadro ativo')).toBeTruthy()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByText('Passar os cortes do quadro ativo')).toBeNull()
})

it('seta com texto: o texto e pedido num campo da propria Estacao (sem window.prompt)', async () => {
  await abrir()
  const pronto = vi.fn()
  act(() => motor.instancia!.aoPedirTexto!('', pronto))
  const janela = screen.getByRole('dialog', { name: 'Texto da seta' })
  fireEvent.change(within(janela).getByRole('textbox', { name: 'Texto da seta' }), { target: { value: '  canal mandibular  ' } })
  fireEvent.click(within(janela).getByRole('button', { name: 'Colocar' }))
  expect(pronto).toHaveBeenCalledWith('canal mandibular')
  expect(screen.queryByRole('dialog', { name: 'Texto da seta' })).toBeNull()
  // Esc ou "Sem texto": seta sem texto
  const pronto2 = vi.fn()
  act(() => motor.instancia!.aoPedirTexto!('', pronto2))
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Texto da seta' }), { key: 'Escape' })
  expect(pronto2).toHaveBeenCalledWith('')
})

it('RDX-092: editar o texto da seta: Cancelar e Esc deixam o texto de antes', async () => {
  await abrir()
  for (const desistir of [
    () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })),
    () => fireEvent.keyDown(screen.getByRole('textbox', { name: 'Texto da seta' }), { key: 'Escape' }),
  ]) {
    const pronto = vi.fn()
    act(() => motor.instancia!.aoPedirTexto!('antigo', pronto, true))
    expect(screen.queryByRole('button', { name: 'Sem texto' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Texto da seta' }), { target: { value: 'outro' } })
    desistir()
    expect(pronto.mock.calls).toEqual([['antigo']])
  }
  const pronto = vi.fn()
  act(() => motor.instancia!.aoPedirTexto!('antigo', pronto, true))
  fireEvent.change(screen.getByRole('textbox', { name: 'Texto da seta' }), { target: { value: 'novo' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(pronto.mock.calls).toEqual([['novo']])
})

it('tela cheia dentro de outra tela cheia: o botao poe a PROPRIA Estacao em tela cheia', async () => {
  await abrir()
  const raiz = document.querySelector('[data-estacao]') as HTMLElement
  const fora = document.createElement('div')
  let atual: Element | null = fora
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => atual })
  const pedir = vi.fn(async function (this: Element) { atual = this; document.dispatchEvent(new Event('fullscreenchange')) })
  const sair = vi.fn(async () => { atual = fora; document.dispatchEvent(new Event('fullscreenchange')) })
  ;(raiz as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = pedir
  ;(document as unknown as { exitFullscreen: () => Promise<void> }).exitFullscreen = sair
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' }))
    await waitFor(() => expect(pedir).toHaveBeenCalled())
    expect(sair).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Sair da tela cheia' }))
    await waitFor(() => expect(sair).toHaveBeenCalled())
  } finally {
    delete (document as unknown as Record<string, unknown>).fullscreenElement
  }
})

it('RDX-124: o navegador recusa a tela cheia, e a Estação avisa', async () => {
  await abrir()
  expect(screen.queryByText(/não abriu a tela cheia/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Tela cheia' })) // no navegador simulado, sempre recusa
  expect(await screen.findByText('O navegador não abriu a tela cheia. Clique de novo ou use F11.')).toBeTruthy()
})

it('linhas de referência: botão mostra/oculta (pedido do Luciano, 08/12)', async () => {
  await abrir()
  const botao = screen.getByRole('button', { name: 'Linhas de referência' })
  expect(botao.getAttribute('aria-pressed')).toBe('true') // começam visíveis
  fireEvent.click(botao)
  expect(motor.mostrarLinhas).toHaveBeenLastCalledWith(false)
  expect(botao.getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(botao)
  expect(motor.mostrarLinhas).toHaveBeenLastCalledWith(true)
  expect(botao.getAttribute('aria-pressed')).toBe('true')
})

// RDX-203: escolher as Linhas as mostrava, e o botão continuava a dizer que estavam ocultas
it('linhas ocultas: só pedir as Linhas as mostra, e o botão acompanha', async () => {
  await abrir()
  const botao = screen.getByRole('button', { name: 'Linhas de referência' })
  const linhas = screen.getAllByRole('button', { name: /^Linhas \(/ })[0]
  motor.mostrarLinhas.mockClear()
  fireEvent.click(linhas) // já à vista: nada a mostrar
  expect(motor.mostrarLinhas).not.toHaveBeenCalled()
  for (const pedir of [() => fireEvent.click(linhas), () => fireEvent.keyDown(window, { key: 'l' })]) {
    fireEvent.click(botao)
    fireEvent.keyDown(window, { key: 'd' })
    fireEvent.keyDown(window, { key: 'Escape' }) // só larga a ferramenta
    expect(motor.mostrarLinhas).toHaveBeenLastCalledWith(false)
    expect(botao.getAttribute('aria-pressed')).toBe('false')
    pedir()
    expect(motor.mostrarLinhas).toHaveBeenLastCalledWith(true)
    expect(botao.getAttribute('aria-pressed')).toBe('true')
  }
})

// ---------------------------------------------------- item 12: "Salvar como"
it('Salvar como (tomo/RM): baixa o volume em DICOM e abre os melhores momentos', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:x') as typeof URL.createObjectURL
  URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL
  const janela = { addEventListener: (ev: string, cb: () => void) => { if (ev === 'load') cb() }, focus: vi.fn(), print: vi.fn() }
  window.open = vi.fn(() => janela) as unknown as typeof window.open
  const s = servidorFalso({
    'GET /search/5/download/dicom.zip': { corpo: { ok: true } },
    'GET /search/5/ficha-resumo': { corpo: { tipo_radiografia: 'tomografia', descricao_didatica: 'Lesão no 36.', marcacoes: [{ plano: 'axial', corte: 20 }] } },
  })
  await abrir({ curationId: 5 })
  // o botao so aparece em tomo/RM (as series do teste sao CT)
  fireEvent.click(screen.getByRole('button', { name: 'Salvar como (tomografia/RM)' }))
  // volume axial fica habilitado porque ha ficha (curationId=5)
  const volume = await screen.findByRole('checkbox', { name: /Volume axial/ }) as HTMLInputElement
  expect(volume.disabled).toBe(false)
  fireEvent.click(volume)
  fireEvent.click(screen.getByRole('checkbox', { name: /Reformatações salvas/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Imagem marcada/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Melhores momentos/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Imprimir a descrição da curadoria/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(s.pedidos.some((p) => p.caminho === '/search/5/download/dicom.zip')).toBe(true))
  await waitFor(() => expect(s.pedidos.some((p) => p.caminho === '/search/5/ficha-resumo')).toBe(true))
  await waitFor(() => expect(janela.print).toHaveBeenCalled())
  // apos salvar, o dialogo fecha e o painel vai para "Melhores momentos"
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Salvar como' })).toBeNull())
})

it('o melhor momento leva a escala em uso: a calibrada ou, sem ela, a do arquivo (RDX-151)', async () => {
  const s = servidorFalso({ 'POST /momentos': { status: 201, corpo: { id: 5 } } })
  await abrir({ curationId: 5 })
  fireEvent.click(within(screen.getByRole('group', { name: 'Funções do painel' })).getByRole('button', { name: /[Mm]omentos/ }))
  for (const [volume, pixel] of [[{ calibracao: null, pixelArquivoMm: 1 }, '1'], [{ calibracao: { mm_por_pixel: 0.3 }, pixelArquivoMm: 1 }, '0.3']] as const) {
    await volumeChegou(volume)
    fireEvent.click(screen.getByRole('button', { name: /Registrar este momento/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect((s.alteracoes().at(-1)?.corpo as Record<string, string>)?.pixel_mm).toBe(pixel))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Novo melhor momento' })).toBeNull())
  }
})

// ------------------------------------------------------------------ 22/12/2026: Esc com a aula aberta (N2-11)
it('com a aula aberta, o Esc vai primeiro para o que esta por cima: atalhos e tracado; so depois fecha a aula', async () => {
  const estado = { layout: 'quatro', quadro: 'axial', janela: 'osso', espessura_mm: 1, modo: 'media' }
  const aula = { id: 3, titulo: 'Mandíbula', serie_uid: '1.2.3.1', e_dono: false, grupos: [], passos: [{ ...estado, tipo: 'cena', titulo: 'Cena 1', texto: '', centro: [0, 0, 0] }] }
  servidorFalso({
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [aula] } },
    'GET /grupos': { status: 403 },
    'GET /aulas/3': { corpo: aula },
  })
  await abrir({ podeGerarSerie: true })
  await volumeChegou()
  painel('Aula')
  fireEvent.click(await screen.findByRole('button', { name: 'Apresentar Mandíbula' }))
  await screen.findByRole('dialog', { name: 'Apresentação: Mandíbula' })
  const aulaAberta = () => screen.queryByRole('dialog', { name: 'Apresentação: Mandíbula' }) !== null

  fireEvent.keyDown(window, { key: '?' })
  expect(screen.getByRole('dialog', { name: 'Atalhos de teclado' })).toBeTruthy()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Atalhos de teclado' })).toBeNull()
  expect(aulaAberta()).toBe(true)

  painel('Panorâmica')
  const tracar = screen.getByRole('button', { name: 'Traçar arcada no axial' })
  fireEvent.click(tracar)
  expect(tracar.getAttribute('aria-pressed')).toBe('true')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(tracar.getAttribute('aria-pressed')).toBe('false')
  expect(aulaAberta()).toBe(true)

  fireEvent.keyDown(window, { key: 'Escape' })
  expect(aulaAberta()).toBe(false)
})

// RDX-083: o cabecalho mostrava "p186", um texto fixo, na versao 194
it.each([['v195 · 1a2b3c4d', 'v195 · 1a2b3c4d'], [null, 'versão não informada']])('cabeçalho com a versão publicada (%s)', async (versao, texto) => {
  publicada.versao = versao
  await abrir()
  const titulo = screen.getByRole('heading', { level: 1 }).textContent
  expect(titulo).toContain(`${texto} · pincel`)
  expect(titulo).not.toContain('p186')
  publicada.versao = null
})

// ------------------------------------------------------------ RDX-036: medidas guardadas
const GUARDADA = {
  uid: 'm1', tipo: 'distancia', nome: 'raiz do 23', plano: 'axial', corte: 41, pontos: [[1, 2, 40], [5, 2, 40]], normal: [0, 0, -1], cima: [0, -1, 0], texto: '', rotulo: null, media: null,
}
const NA_TELA = { uid: 'm1', tipo: 'distancia', texto: '12,34 mm', plano: 'axial', corte: 41 }
function servidorDeMedidas(itens: unknown[] = [GUARDADA]) {
  const s = { itens, versao: itens.length ? 1 : 0, falha: 0, versoes: [] as unknown[], puts: [] as { itens: { uid: string; nome: string }[] }[] }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).includes('/medidas/')) throw new TypeError('sem rede')
    if (s.falha) return new Response('{}', { status: s.falha })
    if (String(url).endsWith('/versoes')) return Response.json({ itens: s.versoes })
    if (init?.method === 'PUT') {
      const corpo = JSON.parse(String(init.body))
      s.puts.push(corpo)
      s.itens = corpo.itens
      s.versao += 1
    }
    return Response.json({ autor: 'Ana Souza', autor_id: 7, itens: s.itens, versao: s.versao, salva_em: s.versao ? '2026-12-23T15:04:00Z' : null })
  }))
  return s
}

it('RDX-036: a medida guardada volta com nome, corte e autor, e o clique no corte leva até ela', async () => {
  servidorDeMedidas()
  await abrir()
  await volumeChegou()
  await waitFor(() => expect(motor.porMedidas).toHaveBeenCalledWith([GUARDADA]))
  painel('Medidas')
  motor.paraGuardar = [{ ...GUARDADA, nome: '' }]
  act(() => motor.callbacks!.aoMedidas([NA_TELA]))
  expect((screen.getByRole('textbox', { name: 'Nome da medida 1' }) as HTMLInputElement).value).toBe('raiz do 23')
  expect(screen.getByText('Só você vê estas medidas. Autor: Ana Souza.')).toBeTruthy()
  expect(screen.getByText(/^Medidas salvas às \d/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Ir para a medida 1: Axial, corte 41' }))
  expect(motor.irParaMedida).toHaveBeenCalledWith('m1')
})

it('RDX-036: dar nome e apagar gravam; trocar de série não apaga as da anterior', async () => {
  const s = servidorDeMedidas()
  await abrir()
  await volumeChegou()
  painel('Medidas')
  motor.paraGuardar = [{ ...GUARDADA, nome: '' }]
  await waitFor(() => expect(motor.porMedidas).toHaveBeenCalled())
  act(() => motor.callbacks!.aoMedidas([NA_TELA]))
  fireEvent.change(screen.getByRole('textbox', { name: 'Nome da medida 1' }), { target: { value: 'ápice' } })
  await waitFor(() => expect(s.puts).toHaveLength(1), { timeout: 3000 })
  expect(s.puts[0].itens).toMatchObject([{ uid: 'm1', nome: 'ápice' }])
  // a cena que fecha ainda avisa "nenhuma medida": isso nao e apagar
  const velha = motor.callbacks!
  painel('Série')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '1.2.3.2' } })
  await waitFor(() => expect(motor.abrir).toHaveBeenLastCalledWith('1.2.3', '1.2.3.2', expect.anything()))
  motor.paraGuardar = []
  act(() => velha.aoMedidas([]))
  await new Promise((ok) => setTimeout(ok, 800))
  expect(s.puts).toHaveLength(1)
})

it('RDX-036: a falha aparece sobre a imagem, em qualquer painel, e "Tentar de novo" grava', async () => {
  const s = servidorDeMedidas([])
  await abrir()
  await volumeChegou()
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  await act(async () => {})
  s.falha = 503
  motor.paraGuardar = [GUARDADA]
  act(() => motor.callbacks!.aoMedidas([NA_TELA]))
  const aviso = await screen.findByRole('alert', undefined, { timeout: 3000 })
  expect(aviso.textContent).toMatch(/^As medidas não foram salvas. Tentando de novo…/)
  s.falha = 0
  fireEvent.click(within(aviso).getByRole('button', { name: 'Tentar de novo' }))
  await waitFor(() => expect(s.itens).toHaveLength(1))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

it('RDX-036: volta a uma versão anterior das medidas', async () => {
  const s = servidorDeMedidas([])
  s.versao = 2
  s.versoes = [{ id: 1, salva_em: '2026-12-23T14:00:00Z', medidas: [GUARDADA] }]
  await abrir()
  await volumeChegou()
  painel('Medidas')
  fireEvent.click(await screen.findByRole('button', { name: 'Versões anteriores' }))
  expect(await screen.findByText(/· 1 medida$/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Voltar às medidas de/ }))
  expect(motor.porMedidas).toHaveBeenLastCalledWith([GUARDADA])
  await waitFor(() => expect(s.puts).toHaveLength(1), { timeout: 3000 })
  expect(s.puts[0]).toMatchObject({ guardar_anterior: true, itens: [{ uid: 'm1' }] })
})

it('RDX-036: série que o servidor não conhece avisa que as medidas somem ao fechar', async () => {
  await abrir()
  await volumeChegou()
  painel('Medidas')
  expect(await screen.findByText(/as medidas não ficam guardadas/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Versões anteriores' })).toBeNull()
})

it.each(['fechar a tela', 'Sair'])('RDX-036: %s logo depois de medir grava antes de ir embora', async (como) => {
  const s = servidorDeMedidas([])
  await abrir()
  await volumeChegou()
  painel('Medidas')
  await screen.findByText('Só você vê estas medidas. Autor: Ana Souza.')
  motor.paraGuardar = [GUARDADA]
  act(() => motor.callbacks!.aoMedidas([NA_TELA]))
  expect(s.puts).toHaveLength(0) // ainda na espera de juntar as mudancas
  const ordem: string[] = []
  const original = fetch
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    ordem.push(`${init?.method ?? 'GET'} ${String(url).replace(/^.*?\/(medidas|auth)/, '$1')}`)
    return original(url, init)
  }))
  if (como === 'Sair') fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }))
  // RDX-092: enquanto grava, o botao diz o que esta acontecendo e nao aceita outro clique
  if (como === 'Sair') expect((screen.getByRole('button', { name: 'Salvando e saindo…' }) as HTMLButtonElement).disabled).toBe(true)
  else cleanup()
  await waitFor(() => expect(ordem.length).toBeGreaterThanOrEqual(como === 'Sair' ? 2 : 1), { timeout: 400 })
  expect(ordem[0]).toBe('PUT medidas/serie/1.2.3.1')
  if (como === 'Sair') expect(ordem[1]).toBe('POST auth/logout')
  expect(s.itens).toMatchObject([{ uid: 'm1' }])
})

it('RDX-192: a pessoa escolheu ficar, na pergunta do navegador: "Sair" volta ao normal', async () => {
  servidorDeMedidas([])
  await abrir()
  await volumeChegou()
  const ir = vi.fn() // o navegador perguntou, e ela ficou: a pagina nao muda
  const local = window.location
  Object.defineProperty(window, 'location', { configurable: true, value: { ...local, href: local.href, replace: ir } })
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }))
    expect((screen.getByRole('button', { name: 'Salvando e saindo…' }) as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect(ir).toHaveBeenCalledWith('/login'))
    expect((await screen.findByRole('button', { name: 'Sair da conta' }) as HTMLButtonElement).disabled).toBe(false)
  } finally {
    Object.defineProperty(window, 'location', { configurable: true, value: local })
  }
})

it('RDX-192: medida que saiu da tela por não se saber de quem é: a tela diz, até a pessoa fechar', async () => {
  servidorDeMedidas([])
  const caderno = cadernoDaSerie('1.2.3.1')
  caderno.descartadas = 2
  await abrir()
  await volumeChegou()
  const aviso = await screen.findByText(/^2 medidas saíram da tela: não deu para confirmar quem mediu/)
  expect(aviso.closest('[role="alert"]')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Fechar o aviso' }))
  expect(screen.queryByText(/saíram da tela/)).toBeNull()
})

// ------------------------------------------------------------------ RDX-038: nova tela (chave workstation_v2)
const NOVA = 'workstation_v2'
const modo = (nome: string) => within(screen.getByRole('group', { name: 'Modos de trabalho' })).getByRole('button', { name: new RegExp(`^${nome}`) })
const secaoVisivel = () => [...document.querySelectorAll('[data-grupo]')].filter((e) => !(e as HTMLElement).hidden).map((e) => e.getAttribute('data-grupo'))

it('RDX-038: a nova tela nasce desligada, e sem armazenamento a Estação abre igual', async () => {
  const ler = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado') })
  try {
    await abrir()
    expect(screen.queryByRole('group', { name: 'Modos de trabalho' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Funções do painel' }).querySelectorAll('button').length).toBeGreaterThan(10)
    expect(screen.getByRole('button', { name: 'Nova tela' }).getAttribute('aria-pressed')).toBe('false')
  } finally {
    ler.mockRestore()
  }
})

it('RDX-038: ligar e desligar com o exame aberto não reabre nada nem perde o que estava feito', async () => {
  window.localStorage.removeItem(NOVA)
  try {
    await abrir()
    await volumeChegou({ escalaConfirmada: false })
    act(() => motor.callbacks!.aoQuadro('axial', { corte: 64, total: 128, zoom: 1.5, largura: 3000, nivel: 900 }))
    act(() => motor.callbacks!.aoMedidas([{ uid: 'm1', tipo: 'distancia', texto: '12,34 mm', plano: 'axial', valorMm: 12.34 }]))
    painel('Reformatar')
    const nome = document.querySelector('[data-grupo="gerar"] input[maxlength="40"]') as HTMLInputElement
    fireEvent.change(nome, { target: { value: 'dente 23' } })
    const quadro = screen.getByRole('region', { name: 'Axial' })

    fireEvent.click(screen.getByRole('button', { name: 'Nova tela' }))
    expect(window.localStorage.getItem(NOVA)).toBe('1')
    expect(modo('Reconstruir').getAttribute('aria-pressed')).toBe('true')
    expect(nome.isConnected && nome.value).toBe('dente 23')
    expect(quadro.isConnected).toBe(true) // o mesmo quadro: o motor continua desenhando nele
    expect(document.querySelector('[data-situacao-quadro]')?.textContent).toBe('Axial · corte 64/128 · zoom 150%')
    expect(within(screen.getByRole('banner')).getByText('não calibrado')).toBeTruthy()
    fireEvent.click(modo('Medir'))
    expect(screen.getByText('12,34 mm')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Nova tela' }))
    expect(window.localStorage.getItem(NOVA)).toBeNull()
    expect(screen.queryByRole('group', { name: 'Modos de trabalho' })).toBeNull()
    expect(screen.getByText('12,34 mm')).toBeTruthy()
    expect(nome.isConnected && nome.value).toBe('dente 23')
    expect(quadro.isConnected).toBe(true)
    expect(motor.abrir).toHaveBeenCalledTimes(1)
    expect(motor.fechar).not.toHaveBeenCalled()
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-038: seis modos na ordem do trabalho; cada um volta na seção em que ficou', async () => {
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir({ curationId: 7, orthancReferenceId: 100, painelFicha: <p>ficha aqui</p> })
    await volumeChegou()
    const nomes = within(screen.getByRole('group', { name: 'Modos de trabalho' })).getAllByRole('button').map((b) => b.textContent)
    expect(nomes).toEqual(['Ver', 'Medir', 'Reconstruir', 'Segmentar', 'Planejar', 'Ensinar'])
    const primeira = { Ver: 'protocolos', Medir: 'medidas', Reconstruir: 'gerar', Segmentar: 'estruturas', Planejar: 'planejamento', Ensinar: 'aula' }
    for (const [nome, grupo] of Object.entries(primeira)) {
      fireEvent.click(modo(nome))
      expect(secaoVisivel()).toEqual([grupo])
      expect(modo(nome).getAttribute('aria-pressed')).toBe('true')
    }
    fireEvent.click(modo('Ver'))
    painel('Janela')
    fireEvent.click(modo('Medir'))
    fireEvent.click(modo('Ver'))
    expect(secaoVisivel()).toEqual(['janela'])
    // a ficha abre e fecha pelo botão dela; escolher um modo reabre o painel
    const ficha = screen.getByRole('button', { name: 'Ficha' })
    fireEvent.click(ficha)
    expect(secaoVisivel()).toEqual(['ficha'])
    fireEvent.click(ficha)
    expect(screen.queryByRole('complementary', { name: 'Painel de ajustes' })).toBeNull()
    fireEvent.click(modo('Planejar'))
    expect(secaoVisivel()).toEqual(['planejamento'])
    // a Pintura fica dentro de Segmentar
    expect(screen.queryByRole('button', { name: /Pintar estruturas/ })).toBeNull()
    fireEvent.click(modo('Segmentar'))
    // sem a geometria do exame nao da para pintar nos quadros: oferece a tela da Pintura
    fireEvent.click(await screen.findByRole('button', { name: /Pintar estruturas/ }))
    expect(screen.getByTestId('stub-pintor')).toBeTruthy()
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

const esperaDoVolume = () => document.querySelector('[data-espera-volume]')?.textContent
const segmentarCarregando = async () => {
  await abrir({ curationId: 7, orthancReferenceId: 3 })
  fireEvent.click(modo('Segmentar'))
}
describe('RDX-222: Segmentar enquanto o volume carrega', () => {
  beforeEach(() => window.localStorage.setItem(NOVA, '1'))
  afterEach(() => window.localStorage.removeItem(NOVA))

  it('diz o que o painel espera, até o volume chegar', async () => {
    await segmentarCarregando()
    expect(esperaDoVolume()).toBe('As ferramentas de pintura aparecem aqui quando o volume terminar de carregar. Os cortes já podem ser vistos.Carregando o volume… 0%')
    await volumeChegou({ carregado: false, progresso: 40 })
    expect(esperaDoVolume()).toContain('Carregando o volume… 40%')
    // nos outros modos, o painel tem o que mostrar
    fireEvent.click(modo('Ver'))
    expect(esperaDoVolume()).toBeUndefined()
    fireEvent.click(modo('Segmentar'))
    await volumeChegou()
    expect(esperaDoVolume()).toBeUndefined()
  })

  it('com a placa de vídeo parada, quem fala é o aviso dela', async () => {
    await segmentarCarregando()
    expect(esperaDoVolume()).toBeTruthy()
    act(() => (motor.callbacks as unknown as { aoPerderImagem: (m: string) => void }).aoPerderImagem('recusou'))
    expect(esperaDoVolume()).toBeUndefined()
  })

  it('se a carga falha, só o erro', async () => {
    motor.abrir.mockRejectedValueOnce(new Error('rede'))
    await segmentarCarregando()
    await screen.findByText(/Não foi possível carregar as imagens/)
    expect(esperaDoVolume()).toBeUndefined()
  })
})

it('RDX-038: Segmentar sem ficha explica o que falta, e voltar à tela anterior não deixa o painel vazio', async () => {
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir()
    await volumeChegou()
    expect(screen.queryByRole('button', { name: 'Ficha' })).toBeNull()
    fireEvent.click(modo('Segmentar'))
    expect(screen.getByText(/aberto sem ficha/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Nova tela' }))
    expect(secaoVisivel()).toEqual(['protocolos'])
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it.each([['a nova tela, pelo botão Ficha', true], ['a tela anterior, recolhendo o painel', false]])('RDX-038: fechar e reabrir o painel não apaga a aula em rascunho (%s)', async (_n, nova) => {
  if (nova) window.localStorage.setItem(NOVA, '1')
  servidorFalso({
    'GET /auth/me': { corpo: { id: 7, nome: 'Ana Souza', perfil: 'curador' } },
    'GET /pasta?estudo=1.2.3': { corpo: { itens: [], bytes_usados: 0, limite_bytes: 1024 ** 3 } },
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [] } },
    'GET /grupos': { corpo: { grupos: [] } },
  })
  try {
    await abrir({ curationId: 7, painelFicha: <p>ficha aqui</p> })
    await volumeChegou()
    if (nova) fireEvent.click(modo('Ensinar'))
    else painel('Aula')
    const aula = document.querySelector('[data-grupo="aula"]') as HTMLElement
    fireEvent.click(await within(aula).findByRole('button', { name: 'Nova aula' }))
    const titulo = aula.querySelector('input[type="text"], input:not([type])') as HTMLInputElement
    fireEvent.change(titulo, { target: { value: 'Seio maxilar' } })
    for (let i = 0; i < 2; i += 1) fireEvent.click(screen.getByRole('button', { name: nova ? 'Ficha' : /Recolher o painel|Abrir o painel/ }))
    if (nova) {
      expect(screen.queryByRole('complementary', { name: 'Painel de ajustes' })).toBeNull()
      fireEvent.click(modo('Ensinar'))
    }
    expect(within(screen.getByRole('complementary', { name: 'Painel de ajustes' })).getByDisplayValue('Seio maxilar')).toBeTruthy()
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

// ------------------------------------------------------------------ RDX-039: cada ferramenta no modo certo
const barra = () => within(screen.getByRole('navigation', { name: 'Ferramentas' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'))

it('RDX-039: toda seção e toda ferramenta da tela anterior é alcançável na nova, no modo certo', async () => {
  window.localStorage.removeItem(NOVA)
  try {
    await abrir({ curationId: 7, painelFicha: <p>ficha aqui</p> })
    await volumeChegou()
    const secoes = within(screen.getByRole('group', { name: 'Funções do painel' })).getAllByRole('button').map((b) => b.textContent!.replace(/\d+$/, ''))
    const ferramentas = barra()
    fireEvent.click(screen.getByRole('button', { name: 'Nova tela' }))
    const onde: Record<string, string[]> = {}
    for (const nome of ['Ver', 'Medir', 'Reconstruir', 'Segmentar', 'Planejar', 'Ensinar']) {
      fireEvent.click(modo(nome))
      const grupo = screen.queryByRole('group', { name: 'Funções do painel' })
      onde[nome] = grupo ? within(grupo).getAllByRole('button').map((b) => b.textContent!) : []
    }
    expect(onde).toEqual({
      Ver: ['Protocolos', 'Série', 'Janela', 'Espessura', 'Ângulo', '3D'], Medir: [], Reconstruir: ['Reformatar', 'Panorâmica', 'Pasta do exame'],
      Segmentar: [], Planejar: [], Ensinar: ['Aula', 'Momentos', 'Vídeo'],
    })
    // o que sobra: os tres modos de uma secao so e o botao da ficha
    expect(secoes.filter((x) => !Object.values(onde).flat().includes(x)).sort()).toEqual(['Achados', 'Estruturas', 'Implante', 'Medidas'])
    fireEvent.click(modo('Medir'))
    expect(barra()).toEqual(ferramentas)
    fireEvent.click(modo('Ver'))
    expect(barra()).toEqual(ferramentas.filter((x) => !/^(Distância|Ângulo|Densidade|Área|Seta)/.test(x!)))
    expect(ferramentas.length - barra().length).toBe(6)
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-039: a ferramenta de medir ativa fica à vista, e sair de Medir a desliga', async () => {
  window.localStorage.setItem(NOVA, '1')
  const regua = () => screen.queryByRole('button', { name: /^Distância.*\(D\)$/ })
  try {
    await abrir()
    await volumeChegou()
    expect(regua()).toBeNull()
    // o protocolo liga a regua sem sair de Ver: ela tem de aparecer
    fireEvent.click(screen.getByRole('button', { name: 'Implante' }))
    expect(regua()!.getAttribute('aria-pressed')).toBe('true')
    expect(modo('Ver').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(modo('Planejar'))
    expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('linhas')
    expect(regua()).toBeNull()
    // o atalho leva ao modo Medir
    fireEvent.keyDown(window, { key: 'd' })
    expect(modo('Medir').getAttribute('aria-pressed')).toBe('true')
    expect(regua()!.getAttribute('aria-pressed')).toBe('true')
    // zoom nao e de medir: continua ligado ao trocar de modo
    fireEvent.keyDown(window, { key: 'z' })
    fireEvent.click(modo('Ver'))
    expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('zoom')
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-039: com a tela anterior, o atalho da régua não muda a seção do painel', async () => {
  await abrir()
  await volumeChegou()
  fireEvent.keyDown(window, { key: 'd' })
  expect(secaoVisivel()).toEqual(['protocolos'])
})

// ------------------------------------------------------------------ RDX-095: ajustes da nova tela
it.each([
  ['o atalho da régua', () => fireEvent.keyDown(window, { key: 'd' })],
  ['trocar de modo', () => fireEvent.click(modo('Ver'))],
  ['abrir a Ficha', () => fireEvent.click(screen.getByRole('button', { name: 'Ficha' }))],
  ['recolher o painel (RDX-193)', () => fireEvent.keyDown(window, { key: 'p' })],
])('RDX-095: %s para a marcação do canal e da arcada, porque o botão de parar sai da vista', async (_n, sair) => {
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir({ curationId: 7, painelFicha: <p>ficha aqui</p>, podeGerarSerie: true })
    await volumeChegou()
    fireEvent.click(modo('Planejar'))
    fireEvent.click(screen.getByRole('button', { name: 'Marcar canal' }))
    act(() => motor.clique!([0, 28, 30]))
    sair()
    expect(motor.clique).toBeNull()
    fireEvent.click(modo('Planejar'))
    expect(screen.getByRole('button', { name: 'Marcar canal' })).toBeTruthy()
    expect(screen.getByText(/Canal: 1 ponto/)).toBeTruthy() // o que ja foi marcado fica

    fireEvent.click(modo('Reconstruir'))
    painel('Panorâmica')
    const tracar = screen.getByRole('button', { name: 'Traçar arcada no axial' })
    fireEvent.click(tracar)
    expect(tracar.getAttribute('aria-pressed')).toBe('true')
    sair()
    expect(tracar.getAttribute('aria-pressed')).toBe('false')
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

// RDX-193: vale o tamanho da Estacao, nao o da janela (1024 x 768 neste ambiente)
it.each([
  ['embutida e estreita numa janela larga', 390, 700, true],
  ['larga', 900, 700, false],
  ['celular deitado: embaixo sobraria so uma faixa de imagem', 600, 360, false],
])('RDX-193: %s (%i x %i) → painel embaixo: %s', async (_n, largura, altura, embaixo) => {
  const medida = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return (this.hasAttribute('data-estacao') ? new DOMRect(0, 0, largura, altura) : new DOMRect()) as DOMRect
  })
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir({ embutida: true })
    expect(document.querySelector('[data-estacao]')!.hasAttribute('data-painel-embaixo')).toBe(embaixo)
  } finally {
    medida.mockRestore()
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-095: abrir a Ficha larga a régua, como trocar de modo', async () => {
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir({ curationId: 7, painelFicha: <p>ficha aqui</p> })
    await volumeChegou()
    fireEvent.keyDown(window, { key: 'd' })
    expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('distancia')
    fireEvent.click(screen.getByRole('button', { name: 'Ficha' }))
    expect(motor.escolherFerramenta).toHaveBeenLastCalledWith('linhas')
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-095: com o painel recolhido, o atalho da régua não o abre por cima da imagem', async () => {
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir()
    await volumeChegou()
    fireEvent.keyDown(window, { key: 'p' })
    fireEvent.keyDown(window, { key: 'd' })
    expect(screen.queryByRole('complementary', { name: 'Painel de ajustes' })).toBeNull()
    // a barra mostra a regua ligada mesmo assim
    expect(screen.getByRole('button', { name: /^Distância.*\(D\)$/ }).getAttribute('aria-pressed')).toBe('true')
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-095: o guia da nova tela fala do modo Medir', async () => {
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Guia rápido' }))
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(screen.getByText(/Escolha o modo Medir, no alto/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pular o guia' }))
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})

it('RDX-095: recolher e abrir o painel no meio do exercício não perde o passo nem as tentativas', async () => {
  const base = { layout: 'quatro', quadro: 'axial', janela: 'osso', espessura_mm: 0, modo: 'media', centro: [4, 5, 6] }
  const aula = { id: 3, titulo: 'Mandíbula', serie_uid: '1.2.3.1', e_dono: false, grupos: [], passos: [
    { ...base, tipo: 'cena', titulo: 'Canal', texto: 'Veja o canal' },
    { ...base, tipo: 'pergunta', pergunta: true, titulo: 'Exercício', texto: 'Clique no forame' },
  ] }
  servidorFalso({
    'GET /aulas?serie=1.2.3.1': { corpo: { minhas: [], compartilhadas: [aula] } },
    'GET /grupos': { status: 403 },
    'GET /aulas/3': { corpo: aula },
    'POST /aulas/3/passos/2/responder': { corpo: { acerto: false } },
  })
  window.localStorage.setItem(NOVA, '1')
  try {
    await abrir()
    await volumeChegou()
    fireEvent.click(modo('Ensinar'))
    fireEvent.click(await screen.findByRole('button', { name: 'Apresentar Mandíbula' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Apresentação: Mandíbula' })
    fireEvent.click(within(dialogo).getByRole('button', { name: /Próximo/ }))
    await waitFor(() => expect(motor.clique).toBeTypeOf('function'))
    act(() => motor.clique!([1, 2, 3]))
    await within(dialogo).findByText(/Restam 2 tentativas/)
    for (let i = 0; i < 2; i++) fireEvent.keyDown(window, { key: 'p' })
    expect(dialogo.isConnected).toBe(true)
    expect(within(dialogo).getByText('Passo 2 de 2')).toBeTruthy()
    expect(within(dialogo).getByText(/Restam 2 tentativas/)).toBeTruthy()
  } finally {
    window.localStorage.removeItem(NOVA)
  }
})
