// Lista do Luciano de 24/12, itens 9 a 18 e RDX-127, na janela dele (1278 x 808).
import { expect, test, type Locator } from '@playwright/test'
import { CALIBRADO, abrir, foto, irParaCorte } from './apoio'
import { abrirEstacao } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })
const caixa = async (l: Locator) => (await l.boundingBox())!

test('escala inteira nos 4 layouts, texto da área fora do desenho, espessura na imagem e ângulos restaurados no mesmo corte', async ({ page }) => {
  await page.route('**/calibracao/serie/*', (r) => r.fulfill({ headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' }, json: { calibracao: null, confirmada: false } }))
  await abrir(page)
  const layouts = page.locator('[role="group"]').filter({ has: page.getByRole('button', { name: /quadro/i }) }).first().getByRole('button')
  for (let i = await layouts.count() - 1; i >= 0; i--) {
    await layouts.nth(i).click()
    for (const p of ['axial', 'sagital', 'coronal']) {
      const quadro = page.locator(`[data-plano="${p}"]`)
      if ((await caixa(quadro)).width < 150) continue // miniatura: a marca fica no alto do quadro
      const texto = quadro.locator('svg text').filter({ hasText: /^\d+ [cm]m/ })
      await expect(texto).toContainText('não calibrado')
      await expect.poll(async () => {
        const [q, t] = [await caixa(quadro), await caixa(texto)]
        return t.x >= q.x && t.x + t.width <= q.x + q.width && t.y + t.height <= q.y + q.height
      }, { message: `layout ${i}, ${p}` }).toBe(true)
    }
  }
  // 14: o texto da area nao cobre a elipse
  await page.getByRole('button', { name: /^Área/ }).first().click()
  const q = await caixa(page.locator('[data-plano="axial"]'))
  const [x0, y0, x1, y1] = [q.x + q.width * 0.38, q.y + q.height * 0.33, q.x + q.width * 0.45, q.y + q.height * 0.45]
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await page.mouse.move(x1, y1, { steps: 6 })
  await page.mouse.up()
  const area = page.locator('[data-plano="axial"] svg text').filter({ hasText: /Área:/ })
  await expect(area).toBeVisible()
  const t = await caixa(area)
  // a elipse vai do centro (x0, y0) para os dois lados
  const cobre = t.x < x1 && t.x + t.width > x0 - (x1 - x0) && t.y < y1 && t.y + t.height > y0 - (y1 - y0)
  expect(cobre, JSON.stringify({ t, x0, y0, x1, y1 })).toBe(false)
  await foto(page, 'lista-24-12-area')
  // 9: espessura acima do limite avisa; o quadro mostra espessura e modo
  await page.getByRole('button', { name: 'Espessura' }).first().click()
  await page.getByLabel('Outra espessura (mm)').fill('30')
  await expect(page.getByText('O limite é 20 mm: foi usado esse valor.')).toBeVisible()
  await expect(page.locator('[data-plano="axial"] [data-espessura]')).toHaveText(/20 mm · MIP/)
  await page.getByLabel('Outra espessura (mm)').fill('0')
  await expect(page.locator('[data-espessura]')).toHaveCount(0)
  // 16: restaurar angulos nao muda o corte
  await irParaCorte(page, 'axial', 21)
  await irParaCorte(page, 'sagital', 34)
  await irParaCorte(page, 'coronal', 92)
  await page.getByRole('button', { name: 'Ângulo' }).first().click()
  await page.getByRole('button', { name: /Restaurar ângulos/i }).first().click()
  await page.waitForTimeout(500)
  for (const [p, n] of [['axial', '21'], ['sagital', '34'], ['coronal', '92']]) await expect(page.locator(`[data-barra-cortes="${p}"]`), p).toHaveValue(n)
})

for (const nova of [false, true]) test(`barra do alto inteira, com a versão e as ações, na tela ${nova ? 'nova' : 'antiga'}`, async ({ page }) => {
  await abrirEstacao(page, `${CALIBRADO}.1`, nova)
  const barra = page.locator('[data-estacao] header').first()
  const b = await caixa(barra)
  const dentro = async (l: Locator) => {
    const c = await caixa(l)
    return c.x >= b.x - 1 && c.x + c.width <= b.x + b.width + 1 && c.y >= b.y - 1 && c.y + c.height <= b.y + b.height + 1
  }
  for (const botao of await barra.getByRole('button').all()) if (await botao.isVisible()) expect(await dentro(botao), await botao.innerText() + (await botao.getAttribute('aria-label'))).toBe(true)
  expect(await dentro(barra.locator('h1 span[title]'))).toBe(true)
  await foto(page, `rdx-101-${nova ? 'nova' : 'antiga'}`)
  const zip = barra.getByRole('button', { name: /Imagens \(ZIP\)/ })
  await expect(zip).toBeHidden()
  await barra.locator('[data-menu-acoes]').click()
  await expect(zip).toBeVisible()
  await zip.click({ trial: true })
  await page.keyboard.press('Escape')
  await expect(zip).toBeHidden()
})

test('RDX-127: com a Estação em tela cheia, o 3D da estrutura aparece e recebe o clique', async ({ page }) => {
  const g = await abrirEstacao(page, `${CALIBRADO}.1`, false)
  await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await expect.poll(() => g.length).toBe(1)
  if (!(await page.evaluate(() => !!document.fullscreenElement))) await page.evaluate(() => document.querySelector('[data-estacao]')!.requestFullscreen())
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await page.getByRole('button', { name: `Ver ${g[0].nome} em 3D` }).click()
  const janela = page.getByRole('dialog', { name: new RegExp(g[0].nome) })
  await janela.getByRole('button', { name: /Fechar/i }).first().click({ timeout: 10_000 })
  await expect(janela).toHaveCount(0)
})
