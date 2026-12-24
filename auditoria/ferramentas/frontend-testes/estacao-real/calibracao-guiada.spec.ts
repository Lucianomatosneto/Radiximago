// RDX-037 (R-03) no motor de verdade: calibrar pela distancia, conferir em um
// segundo objeto e ver a marca "não calibrado" sair da imagem. O exame tem objetos
// de tamanho conhecido: a esfera e o cilindro, com 16 mm de diametro.
import { expect, test, type Page } from '@playwright/test'
import { abrir, foto, medir, type Plano, type TOM } from './apoio'

const cab = { 'access-control-allow-origin': 'http://127.0.0.1:3790', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, PUT, POST, OPTIONS' }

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
  await painel()
  await expect(noQuadro).toHaveCount(1, { timeout: 90_000 })
  expect(Math.abs((await valor(0)) - antes * 2)).toBeLessThan(0.05)
  await expect(noQuadro).toHaveText(/mm \(não calibrado\)$/)
  await page.getByRole('button', { name: 'Conferir em um segundo objeto' }).click()
  await expect(page.getByText(/A última distância é a que foi usada/)).toBeVisible()
  await medirObjeto(page, 'axial', 'cilindro')
  await page.getByLabel(/Tamanho real/).fill('32')
  await page.getByLabel(/O que foi medido/).fill('cilindro')
  await expect(page.getByText(/^Diferença: [0-4],\d%/)).toBeVisible()
  await foto(page, 'rdx-037-passo-2')
  await page.getByRole('button', { name: 'Confirmar escala' }).click()

  await expect(page.getByRole('button', { name: 'Confirmar escala' })).toHaveCount(0)
  await painel()
  await expect(noQuadro).toHaveCount(2, { timeout: 90_000 })
  for (const i of [0, 1]) await expect(noQuadro.nth(i)).toHaveText(/^\d+,\d\d mm$/)
  await expect(page.getByText(/^Conferida por Ensaio/)).toBeVisible()
  await expect(page.getByText('não calibrado')).toHaveCount(0)
  await foto(page, 'rdx-037-confirmada')
})
