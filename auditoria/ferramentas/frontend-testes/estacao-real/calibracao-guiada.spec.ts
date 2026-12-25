// RDX-037 (R-03) no motor de verdade: calibrar pela distancia, conferir em um
// segundo objeto e ver a marca "não calibrado" sair da imagem. O exame tem objetos
// de tamanho conhecido: a esfera e o cilindro, com 16 mm de diametro.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, abrir, foto, irParaCorte, medir, type Plano, type TOM } from './apoio'
import { abrirImagemSalva } from './simular'

const cab = { 'access-control-allow-origin': 'http://127.0.0.1:3790', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS' }

/** mede o diametro horizontal de um objeto com a ferramenta Distancia */
async function medirObjeto(page: Page, plano: Plano, objeto: keyof typeof TOM) {
  const c = (await medir(page, plano, objeto))!
  const raio = c.largura / 2 + 2.5 // medir() descarta a borda suavizada do objeto
  const q = (await page.locator(`[data-plano="${plano}"] canvas`).first().boundingBox())!
  const botao = page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: /^Distância/ })
  if ((await botao.getAttribute('aria-pressed')) !== 'true') await botao.click()
  await page.mouse.move(q.x + c.x - raio, q.y + c.y)
  await page.mouse.down()
  await page.mouse.move(q.x + c.x + raio, q.y + c.y, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(600)
}

test('calibrar, conferir em outro objeto e ver a marca sair', async ({ page }) => {
  // o arquivo diz 0,5 mm por pixel; o teste finge que o real e o dobro
  let calibracao: Record<string, unknown> | null = null
  const medidas = { itens: [] as unknown[], versao: 0 }
  await page.route('**/calibracao/serie/**', async (r) => {
    const corpo = r.request().postDataJSON()
    if (r.request().method() === 'PUT') calibracao = { ...corpo, calibrado_por: 'Ensaio', calibrado_em: null, conferencia: null }
    if (r.request().method() === 'DELETE') calibracao = null
    if (r.request().method() === 'POST') calibracao = { ...calibracao, conferencia: { ...corpo, conferido_por: 'Ensaio', conferido_em: new Date().toISOString() } }
    return r.fulfill({ headers: cab, json: { calibracao, confirmada: Boolean(calibracao?.conferencia) } })
  })
  await page.route('**/medidas/serie/**', async (r) => {
    if (r.request().method() === 'PUT') Object.assign(medidas, { itens: r.request().postDataJSON().itens, versao: medidas.versao + 1 })
    return r.fulfill({ headers: cab, json: { ...medidas, autor: 'Ensaio', autor_id: 1, salva_em: null } })
  })
  const painel = () => page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()
  const noQuadro = page.locator('[data-plano="axial"] svg.svg-layer text').filter({ hasText: /^\d+,\d\d mm/ })
  const valor = async (i: number) => Number((await noQuadro.nth(i).textContent())!.match(/^([\d,]+)/)![1].replace(',', '.'))

  await abrir(page)
  // RDX-105: a pagina nao recarrega. Para quem abriu pela pesquisa, recarregar era sair da Estacao
  await page.evaluate(() => { (window as unknown as { mesmaPagina?: boolean }).mesmaPagina = true })
  const cortes = () => Promise.all(['axial', 'sagital', 'coronal'].map((p) => page.locator(`[data-barra-cortes="${p}"]`).inputValue()))
  const voxel = async (mm: string) => expect(page.getByText(new RegExp(`^voxel ${mm} mm`))).toBeVisible({ timeout: 90_000 })
  const continua = async (antes: string[]) => {
    await expect.poll(cortes, { timeout: 90_000 }).toEqual(antes)
    expect(await page.evaluate(() => (window as unknown as { mesmaPagina?: boolean }).mesmaPagina)).toBe(true)
  }
  await irParaCorte(page, 'axial', 45)
  await irParaCorte(page, 'sagital', 33)
  const lugar = await cortes()
  // marca de Reformatar em mm da escala antiga: nao pode sobrar
  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Reformatar' }).click()
  await page.getByRole('button', { name: 'Início', exact: true }).click()
  await expect(page.getByText(/^Início: /)).toBeVisible()
  await painel()
  await medirObjeto(page, 'axial', 'esfera')
  await expect(noQuadro).toHaveText(/mm \(não calibrado\)$/)
  const antes = await valor(0)
  await expect.poll(() => medidas.itens.length).toBe(1)
  await page.getByRole('button', { name: 'Calibrar medidas' }).click()
  await page.getByLabel(/Tamanho real/).fill(String(antes * 2).replace('.', ','))
  await page.getByLabel(/O que foi medido/).fill('esfera')
  await page.getByRole('button', { name: 'Salvar calibração' }).click()

  // passo 2: a escala ja mudou, mas a marca continua; a mesma medida nao serve
  await expect(page.getByRole('button', { name: 'Calibrar medidas' })).toHaveCount(0)
  await voxel('1,00')
  await continua(lugar)
  await expect(noQuadro).toHaveCount(1, { timeout: 90_000 })
  expect(Math.abs((await valor(0)) - antes * 2)).toBeLessThan(0.05)
  await expect(noQuadro).toHaveText(/mm \(não calibrado\)$/)
  await foto(page, 'rdx-105-depois-de-salvar')
  await page.getByRole('button', { name: 'Conferir em um segundo objeto' }).click()
  await expect(page.getByText(/A última distância é a que foi usada/)).toBeVisible()
  await medirObjeto(page, 'axial', 'cilindro')
  await page.getByLabel(/Tamanho real/).fill('32')
  await page.getByLabel(/O que foi medido/).fill('cilindro')
  await expect(page.getByText(/^Diferença: [0-4],\d%/)).toBeVisible()
  await foto(page, 'rdx-037-passo-2')
  await page.getByRole('button', { name: 'Confirmar escala' }).click()

  await expect(page.getByRole('button', { name: 'Confirmar escala' })).toHaveCount(0)
  await continua(lugar)
  await expect(noQuadro).toHaveCount(2, { timeout: 90_000 })
  for (const i of [0, 1]) await expect(noQuadro.nth(i)).toHaveText(/^\d+,\d\d mm$/)
  await expect(page.getByText(/^Conferida por Ensaio/)).toBeVisible()
  await expect(page.getByText('não calibrado')).toHaveCount(0)
  await foto(page, 'rdx-037-confirmada')

  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Reformatar' }).click()
  await expect(page.getByRole('button', { name: 'Início', exact: true })).toBeVisible()
  await expect(page.getByText(/^Início: .*corte/)).toHaveCount(0)
  await painel()

  // desfazer: volta a escala do arquivo, no mesmo lugar
  await page.getByRole('button', { name: 'Calibrar medidas' }).click()
  await page.getByRole('button', { name: 'Desfazer calibração' }).click()
  await expect(page.getByText(/^Conferida por/)).toHaveCount(0)
  await voxel('0,50')
  await continua(lugar)
  await expect(noQuadro).toHaveCount(2, { timeout: 90_000 })
  expect(Math.abs((await valor(0)) - antes)).toBeLessThan(0.05)
  await expect(noQuadro.first()).toHaveText(/mm \(não calibrado\)$/)
})

// Na radiografia a tela nao recarrega: as reguas ja desenhadas precisam mudar de
// escala junto, e uma medida antiga nao pode confirmar uma escala errada.
test('radiografia: as réguas acompanham a escala nova, e só outra medida confirma', async ({ page }) => {
  let calibracao: Record<string, unknown> | null = null
  const conferencias: { medido_mm: number; mm_por_pixel: number }[] = []
  await page.route('**/calibracao/serie/**', async (r) => {
    const corpo = r.request().postDataJSON()
    if (r.request().method() === 'PUT') calibracao = { ...corpo, calibrado_por: 'Ensaio', calibrado_em: null, conferencia: null }
    if (r.request().method() === 'POST') {
      conferencias.push(corpo)
      calibracao = { ...calibracao, conferencia: { ...corpo, conferido_por: 'Ensaio', conferido_em: new Date().toISOString() } }
    }
    return r.fulfill({ headers: cab, json: { calibracao, confirmada: Boolean(calibracao?.conferencia) } })
  })
  await abrirImagemSalva(page, CALIBRADO)
  const visor = page.getByTestId('visor-nativo-2d')
  const corte40 = async () => { await visor.locator('input[type=range]').first().fill('40'); await page.waitForTimeout(1500) }
  const textos = visor.locator('svg.svg-layer text').filter({ hasText: /^\d+,\d\d (mm|px)/ })
  const valores = async () => (await textos.allTextContents()).map((x) => Number(x.match(/^([\d,]+)/)![1].replace(',', '.'))).sort((a, b) => a - b)
  const linhas = () => visor.locator('svg.svg-layer line').evaluateAll((l) => l.map((e) => ['x1', 'x2', 'y1'].map((k) => Math.round(Number(e.getAttribute(k)))).join(' ')).sort())
  const riscar = async (x0: number, x1: number, y: number) => {
    const q = (await visor.locator('canvas').first().boundingBox())!
    await page.mouse.move(q.x + q.width / 2 + x0, q.y + q.height / 2 + y)
    await page.mouse.down()
    await page.mouse.move(q.x + q.width / 2 + x1, q.y + q.height / 2 + y, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(800)
  }
  await page.getByRole('button', { name: 'Mostrar o painel' }).click()
  await corte40()
  await visor.getByRole('button', { name: 'Régua' }).click()
  await riscar(-100, 100, -60)
  await riscar(-50, 50, 60)
  await expect(textos).toHaveCount(2) // a 1a imagem da pagina ja mede
  const [curta, longa] = await valores()
  const antes = await linhas()

  await page.getByRole('button', { name: 'Calibrar medidas' }).click()
  await page.getByLabel(/Tamanho real/).fill(String(curta * 2).replace('.', ','))
  await page.getByLabel(/O que foi medido/).fill('régua curta')
  await page.getByRole('button', { name: 'Salvar calibração' }).click()
  await expect(page.getByText('Passo 2 de 2: conferir')).toBeVisible()
  await corte40()
  await expect(textos).toHaveCount(2)
  const depois = await valores()
  expect(Math.abs(depois[0] - curta * 2)).toBeLessThan(0.05)
  expect(Math.abs(depois[1] - longa * 2)).toBeLessThan(0.05)
  expect(await linhas()).toEqual(antes) // no mesmo lugar da imagem
  await expect(textos.first()).toHaveText(/\(não calibrado\)$/)
  await expect(page.getByText(/A última distância é a que foi usada/)).toBeVisible()

  await visor.getByRole('button', { name: 'Régua' }).click()
  await riscar(-80, 80, 110)
  await expect(textos).toHaveCount(3)
  const terceira = (await valores())[1]
  await page.getByLabel(/Tamanho real/).fill(String(terceira).replace('.', ','))
  await page.getByLabel(/O que foi medido/).fill('outra')
  await page.getByRole('button', { name: 'Confirmar escala' }).click()
  await expect(page.getByText(/^Conferida por Ensaio/)).toBeVisible()
  expect(Math.abs(conferencias[0].medido_mm - terceira)).toBeLessThan(0.01)
  await corte40()
  await expect(textos).toHaveCount(3)
  for (const t of await textos.allTextContents()) expect(t).toMatch(/^\d+,\d\d mm$/)
  await foto(page, 'rdx-037-radiografia')
})
