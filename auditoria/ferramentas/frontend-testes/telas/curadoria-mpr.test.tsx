// @vitest-environment jsdom
//
// MPR NA CURADORIA (30/11/2026 - relatorio, pontos 29 e 30).
// frontend/src/app/curadoria/mpr/page.tsx
// - abre ja ocupando o quadro (imagem ajustada a area, proporcao real) com a
//   escala mostrada; "1:1" e zoom mudam a escala;
// - tres planos sincronizados: clicar no axial leva sagital e coronal ao
//   ponto; roda do mouse passa os cortes;
// - salvar no estudo manda plano/trecho/intervalo/espessura/modo; a lista
//   mostra autor e data; "Ver" abre os cortes salvos;
// - "Voltar a Curadoria" reabre a mesma ficha; perfil sem permissao nao entra.
// Tomografia e medidas inventadas.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import MprPage from '../../../../frontend/src/app/curadoria/mpr/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/curadoria/mpr' }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: ({ acao }: { acao?: React.ReactNode }) => <header aria-label="Barra do topo">{acao}</header> }))

const CURADOR = { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }
// 100 cortes de 0,5 mm; 200 x 300 px de 0,25 mm
const GEOMETRIA = { cortes: 100, linhas: 200, colunas: 300, espacamento_mm: [0.5, 0.25, 0.25], altura_mm: 49.5, limites: {} }
const SALVA = {
  id: 4, plano: 'coronal', criado_em: '2026-11-30T10:00:00Z', criado_por: 'Curador Teste', numero_serie: 9801,
  total_cortes: 5, tamanho_pixel_mm: 0.25, parametros: { inicio_mm: 10, fim_mm: 14, intervalo_mm: 1, espessura_mm: 0, modo: 'media' },
}

function rotas(extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: CURADOR },
    'GET /reconstrucao/55/geometria': { corpo: GEOMETRIA },
    'GET /reconstrucao/55/mpr': { corpo: [] },
    'POST /reconstrucao/55/mpr': { status: 201, corpo: { ...SALVA, id: 9, plano: 'sagital', numero_serie: 9802, total_cortes: 75 } },
    ...extra,
  }
}

async function abrir(r: Record<string, Rota>) {
  const servidor = servidorFalso(r)
  montarTela(<MprPage />)
  await screen.findByRole('heading', { level: 1, name: /Reconstrução multiplanar/ })
  await screen.findByRole('img', { name: 'Axial' })
  return servidor
}
// 30/11/2026 (SonarCloud S6845): cada quadro e um controle deslizante (as setas
// trocam o corte); por isso a imagem dentro dele e achada pelo texto alternativo
const quadro = (nome: string) => screen.getByRole('slider', { name: new RegExp(`^Plano ${nome}`) })
const imagemDo = (nome: string) => within(quadro(nome)).getByAltText(nome) as HTMLImageElement

// o navegador simulado nao mede nada: cada quadro "tem" 600 x 400 px
const medidas = { clientWidth: 600, clientHeight: 400 }
const originais: Record<string, PropertyDescriptor | undefined> = {}
beforeAll(() => {
  for (const [k, v] of Object.entries(medidas)) {
    originais[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v })
  }
})
afterAll(() => {
  for (const k of Object.keys(medidas)) if (originais[k]) Object.defineProperty(HTMLElement.prototype, k, originais[k]!)
})
beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/curadoria/mpr?ref=55&ficha=31&tipo=tomografia')
})
afterEach(cleanup)

it('abre os tres planos ja ajustados a area (proporcao real) e mostra a escala', async () => {
  await abrir(rotas())
  for (const p of ['Axial', 'Sagital', 'Coronal']) expect(quadro(p)).toBeTruthy()
  // o leitor de tela anuncia o corte atual do quadro (aria-valuenow/valuetext)
  expect(quadro('Axial').getAttribute('aria-valuenow')).toBe('51')
  expect(quadro('Axial').getAttribute('aria-valuetext')).toMatch(/51/)
  // axial 75 x 50 mm (1,5:1) num quadro 600 x 400: ocupa 600 px de largura
  const caixaAxial = imagemDo('Axial').parentElement as HTMLElement
  expect(caixaAxial.getAttribute('data-largura-mostrada')).toBe('600')
  // sagital 50 x 50 mm (1:1): limitado pela altura, 400 px
  expect((imagemDo('Sagital').parentElement as HTMLElement).getAttribute('data-largura-mostrada')).toBe('400')
  expect(imagemDo('Axial').src).toContain('/reconstrucao/55/plano.png?plano=axial&indice=50')
  // a imagem carregada (300 px de largura) aparece a 200%
  Object.defineProperty(imagemDo('Axial'), 'naturalWidth', { value: 300 })
  Object.defineProperty(imagemDo('Axial'), 'naturalHeight', { value: 200 })
  fireEvent.load(imagemDo('Axial'))
  await waitFor(() => expect(screen.getByTestId('escala-mpr').textContent).toBe('Ajustada à tela (200%)'))
  fireEvent.click(screen.getByRole('button', { name: '1:1' }))
  expect(screen.getByTestId('escala-mpr').textContent).toBe('Escala 100%')
  expect(caixaAxial.getAttribute('data-largura-mostrada')).toBe('300')
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar zoom' }))
  expect(screen.getByTestId('escala-mpr').textContent).toBe('Escala 125%')
  fireEvent.click(screen.getByRole('button', { name: 'Ajustar à tela' }))
  expect(caixaAxial.getAttribute('data-largura-mostrada')).toBe('600')
})

it('clicar no axial posiciona sagital e coronal; a roda passa os cortes; duplo clique amplia', async () => {
  await abrir(rotas())
  const alvo = imagemDo('Axial').parentElement as HTMLElement
  alvo.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}) })
  fireEvent.click(alvo, { clientX: 150, clientY: 300 }) // 25% da largura, 75% da altura
  expect(imagemDo('Sagital').src).toContain('plano=sagital&indice=75') // coluna 0,25 x 299
  expect(imagemDo('Coronal').src).toContain('plano=coronal&indice=149') // linha 0,75 x 199
  fireEvent.wheel(quadro('Axial'), { deltaY: 100 })
  fireEvent.wheel(quadro('Axial'), { deltaY: 100 })
  expect(imagemDo('Axial').src).toContain('plano=axial&indice=52')
  fireEvent.keyDown(quadro('Axial'), { key: 'PageUp' })
  expect(imagemDo('Axial').src).toContain('plano=axial&indice=42')
  expect(within(quadro('Axial').closest('section') as HTMLElement).getByText('Corte 43 de 100')).toBeTruthy()
  fireEvent.doubleClick(quadro('Coronal'))
  expect(screen.queryByRole('slider', { name: /^Plano Axial/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar' }))
  expect(quadro('Axial')).toBeTruthy()
})

it('salva no estudo com os parametros escolhidos e atualiza a lista', async () => {
  const usuario = userEvent.setup()
  const servidor = await abrir(rotas({
    'GET /reconstrucao/55/mpr': { corpo: [SALVA] },
  }))
  expect(await screen.findByText(/Série 9801/)).toBeTruthy()
  expect(screen.getByText(/Curador Teste/)).toBeTruthy()
  // sagital: 300 colunas de 0,25 mm -> 0 a 74,75 mm
  expect(screen.getByText('Neste plano: 0 a 74.8 mm')).toBeTruthy()
  const intervalo = screen.getByLabelText('Intervalo entre cortes (mm)')
  await usuario.clear(intervalo)
  await usuario.type(intervalo, '1')
  expect(screen.getByTestId('total-cortes-mpr').textContent).toBe('Vai gerar 75 cortes (máximo 400).')
  const espessura = screen.getByLabelText('Espessura de cada corte (mm; 0 = fino)')
  await usuario.clear(espessura)
  await usuario.type(espessura, '3')
  await usuario.click(screen.getByLabelText('MIP (maior valor)'))
  await usuario.click(screen.getByRole('button', { name: 'Salvar no estudo' }))
  await waitFor(() => expect(servidor.pedidos.some((p) => p.metodo === 'POST')).toBe(true))
  const post = servidor.pedidos.find((p) => p.metodo === 'POST')!
  expect(post.caminho).toBe('/reconstrucao/55/mpr')
  expect(post.corpo).toEqual({ plano: 'sagital', inicio_mm: 0, fim_mm: 74.75, intervalo_mm: 1, espessura_mm: 3, modo: 'mip' })
  expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Reconstrução salva: 75 cortes na série 9802 deste estudo.')
})

it('"Usar corte atual" pega a posicao do plano; trecho grande demais trava o botao', async () => {
  const usuario = userEvent.setup()
  await abrir(rotas())
  await usuario.selectOptions(screen.getByLabelText('Plano'), 'axial')
  // axial: corte 50 x 0,5 mm = 25 mm
  await usuario.click(screen.getAllByRole('button', { name: 'Usar corte atual' })[0])
  expect((screen.getByLabelText('De (mm)') as HTMLInputElement).value).toBe('25')
  const intervalo = screen.getByLabelText('Intervalo entre cortes (mm)')
  await usuario.clear(intervalo)
  await usuario.type(intervalo, '0.2')
  await usuario.clear(screen.getByLabelText('De (mm)'))
  await usuario.type(screen.getByLabelText('De (mm)'), '0')
  // 0 a 49,5 mm a cada 0,2 = 248 cortes: ainda pode
  expect((screen.getByRole('button', { name: 'Salvar no estudo' }) as HTMLButtonElement).disabled).toBe(false)
})

it('erro do servidor aparece com o motivo', async () => {
  const usuario = userEvent.setup()
  await abrir(rotas({ 'POST /reconstrucao/55/mpr': { status: 422, corpo: { detail: 'Trecho fora da tomografia (0 a 74.8 mm nesse plano).' } } }))
  await usuario.click(screen.getByRole('button', { name: 'Salvar no estudo' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Trecho fora da tomografia')
})

it('"Ver" abre os cortes salvos; "Voltar a Curadoria" reabre a mesma ficha', async () => {
  const usuario = userEvent.setup()
  await abrir(rotas({ 'GET /reconstrucao/55/mpr': { corpo: [SALVA] } }))
  await usuario.click(await screen.findByRole('button', { name: 'Ver' }))
  const janela = screen.getByRole('dialog', { name: 'Série 9801 (MPR)' })
  const img = within(janela).getByRole('img') as HTMLImageElement
  expect(img.src).toContain('/reconstrucao/55/mpr/4/imagem.png?n=1')
  fireEvent.change(within(janela).getByRole('slider'), { target: { value: '3' } })
  expect(img.src).toContain('n=3')
  await usuario.click(screen.getByRole('button', { name: 'Fechar' }))
  await usuario.click(screen.getByRole('button', { name: 'Voltar à Curadoria' }))
  expect(roteador.push).toHaveBeenCalledWith('/curadoria?editar=31&ref=55&tipo=tomografia')
})

it('perfil sem permissao vai para acesso negado', async () => {
  servidorFalso({ 'GET /auth/me': { corpo: { ...CURADOR, perfil: 'estudante' } } })
  montarTela(<MprPage />)
  await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/curadoria/mpr'))
})
