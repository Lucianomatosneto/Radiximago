// Lista do Luciano de 24/12, itens 9 a 18 e RDX-127, na janela dele (1278 x 808).
import { expect, test, type Locator } from '@playwright/test'
import { CALIBRADO, abrir, foto, irParaCorte } from './apoio'
import { abrirEstacao } from './apoio-pintura'
import { responder } from './simular'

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
  const inclinacoes = async () => (await page.locator('[data-plano]').allInnerTexts()).join(' ').match(/∠/g)?.length ?? 0
  await page.locator('[data-plano="axial"] canvas').first().click({ position: { x: 30, y: 30 }, trial: true })
  for (let i = 0; i < 4; i++) await page.keyboard.press(']')
  await expect.poll(inclinacoes).toBeGreaterThan(0)
  await page.getByRole('button', { name: /Restaurar ângulos/i }).first().click()
  await expect.poll(inclinacoes).toBe(0)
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
  await expect(janela.locator('canvas')).not.toHaveCount(0)
  await janela.locator('canvas').first().evaluate((c) => { (window as unknown as { telaDo3d: Element }).telaDo3d = c })
  await janela.getByRole('button', { name: /Fechar/i }).first().focus()
  await page.evaluate(() => document.exitFullscreen()) // o 1o Esc do navegador
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
  // a janela continua, com o mesmo desenho e o foco nela
  expect(await janela.evaluate((j) => j.contains(document.activeElement))).toBe(true)
  await expect(janela).toBeVisible()
  expect(await page.evaluate(() => { const c = (window as unknown as { telaDo3d: Element }).telaDo3d; return c.isConnected && c.getBoundingClientRect().width > 0 })).toBe(true)
  await page.evaluate(() => document.querySelector('[data-estacao]')!.requestFullscreen())
  await janela.getByRole('button', { name: /Fechar/i }).first().click({ timeout: 10_000 })
  await expect(janela).toHaveCount(0)
})

// Teste do Luciano na v215: saiu da conta ao fechar o 3D
for (const nova of [false, true]) {
  test(`RDX-234: clique repetido no X do 3D não sai da conta, na tela ${nova ? 'nova' : 'antiga'}`, async ({ page }) => {
    await page.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('sem tela cheia neste ensaio')) })
    const dente = { id: 1, nome: 'Dente 11', dente: 11, cor: '#fb923c', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' }
    await page.route('**/segmentacoes/ficha/101', (r) => responder(r, { itens: [dente] }))
    await abrirEstacao(page, `${CALIBRADO}.1`, nova)
    const saidas: string[] = []
    page.on('request', (q) => { if (q.url().includes('/auth/logout')) saidas.push(q.url()) })
    const abrir3d = page.getByRole('button', { name: /^Abrir Dente 11 em 3D/ })
    const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
    const fechar = janela.locator('header').getByRole('button')
    const sair = page.locator('[data-estacao] header').first().getByRole('button', { name: 'Sair da conta' })
    await page.getByRole('button', { name: nova ? 'Segmentar' : /^Estruturas/ }).first().click()
    await abrir3d.click()
    const larguras = [320, 700, 768, 1024, 1920]
    const doX = []
    for (const width of larguras) {
      await page.setViewportSize({ width, height: 800 })
      await expect.poll(async () => width - (await fechar.boundingBox())!.x).toBeLessThan(80)
      doX.push((await fechar.boundingBox())!)
    }
    // 768: o tablet em pé. Um clique duplo e, passado o meio segundo, mais um no mesmo lugar
    await page.setViewportSize({ width: 768, height: 1024 })
    await expect.poll(async () => 768 - (await fechar.boundingBox())!.x).toBeLessThan(80)
    const x = (await fechar.boundingBox())!
    const meio: [number, number] = [x.x + x.width / 2, x.y + x.height / 2]
    await page.mouse.dblclick(...meio)
    await expect(janela).toHaveCount(0)
    await page.waitForTimeout(700)
    await page.mouse.click(...meio)
    await page.waitForTimeout(700)
    expect(saidas).toEqual([])
    // e "Sair" fica à vista, longe do X, em qualquer largura
    for (const [i, width] of larguras.entries()) {
      await page.setViewportSize({ width, height: 800 })
      await expect(sair, `${width}`).toBeInViewport({ ratio: 1 })
      const s = (await sair.boundingBox())!
      expect(doX[i].x - (s.x + s.width), `${width}: folga entre "Sair" e o X`).toBeGreaterThan(40)
    }
    await foto(page, `rdx-234-${nova ? 'nova' : 'antiga'}`)
  })
}

test('a falha do ZIP aparece com o menu Salvar fechado', async ({ page }) => {
  await abrirEstacao(page, `${CALIBRADO}.1`, false)
  await page.route(/zip/i, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ status: 500, headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' }, json: { detail: 'falhou' } }) })
  await page.locator('[data-menu-acoes]').click()
  await page.getByRole('button', { name: /Imagens \(ZIP\)/ }).click()
  const aviso = page.locator('[data-aviso-acoes]')
  // com o menu aberto e fechado: dentro da janela, e nao so "visivel"
  await expect(aviso).toHaveText(/Baixando/)
  await expect(aviso).toBeInViewport({ ratio: 1 })
  await expect(aviso.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(aviso.getByRole('alert')).toBeInViewport({ ratio: 1 })
  await foto(page, 'rdx-101-aviso')
  await page.getByRole('button', { name: 'Fechar o aviso' }).click()
  await expect(aviso).toHaveCount(0)
})

test('RDX-193: na barra curta, os botões, o menu Salvar e o aviso cabem na tela', async ({ page }) => {
  // o visualizador pede tela cheia ao abrir, e em tela cheia o navegador nao deixa mudar a janela
  await page.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('sem tela cheia neste ensaio')) })
  await abrirEstacao(page, `${CALIBRADO}.1`, true)
  await page.route(/zip/i, (r) => r.fulfill({ status: 500, headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' }, json: { detail: 'falhou' } }))
  const barra = page.locator('[data-estacao] header').first()
  const aviso = page.locator('[data-aviso-acoes]')
  for (const [width, height] of [[360, 740], [390, 844], [700, 800], [880, 700], [960, 700]]) {
    await page.setViewportSize({ width, height })
    // a barra se arruma depois que o tamanho novo e medido
    await expect(barra.getByRole('button', { name: 'Sair' }), `${width}`).toBeInViewport({ ratio: 1 })
    // RDX-234: longe do canto, onde fica o X do 3D (a 24 pontos da borda, com 32 de largura)
    const s = (await barra.getByRole('button', { name: 'Sair' }).boundingBox())!
    expect(width - (s.x + s.width), `${width}: "Sair" longe do X do 3D`).toBeGreaterThan(40)
    for (const b of await barra.getByRole('button').all()) if (await b.isVisible()) await expect(b, `${width}`).toBeInViewport({ ratio: 1 })
    await barra.locator('[data-menu-acoes]').click()
    for (const n of [/Imagens \(ZIP\)/, /DICOM \(ZIP\)/]) await expect(barra.getByRole('button', { name: n }), `${width}`).toBeInViewport({ ratio: 1 })
    await foto(page, `rdx-193-menu-${width}`)
    await barra.getByRole('button', { name: /Imagens \(ZIP\)/ }).click()
    await expect(aviso.getByRole('alert')).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
    await expect(aviso.getByRole('alert'), `${width}`).toBeInViewport({ ratio: 1 })
    await page.getByRole('button', { name: 'Fechar o aviso' }).click()
  }
})

test('RDX-235: a lista de estruturas apagadas rola dentro dela, e não empurra o resto do painel', async ({ page }) => {
  await abrirEstacao(page)
  const itens = Array.from({ length: 200 }, (_, i) => ({ lote: `l${i}`, nome: `Dente ${11 + i}`, cor: '#56b4e9', cortes: 80, apagada_em: '2026-12-25T12:00:00Z', guardada_ate: '2027-01-24T12:00:00Z' }))
  await page.route('**/ficha/101/apagadas', (r) => r.fulfill({ headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' }, json: { itens } }))
  await page.locator('[data-modo="segmentar"]').click()
  await page.getByRole('button', { name: 'Estruturas apagadas' }).click()
  const lista = page.getByRole('group', { name: 'Estruturas apagadas' }).getByRole('list')
  await expect(lista.getByRole('listitem')).toHaveCount(200)
  expect((await lista.boundingBox())!.height).toBeLessThan(260)
  // pelo teclado chega-se a ultima
  await lista.getByRole('button').last().focus()
  await expect(lista.getByRole('button').last()).toBeInViewport({ ratio: 1 })
  await foto(page, 'rdx-235-lista')
})
