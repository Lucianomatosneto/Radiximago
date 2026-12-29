// RDX-038 no motor de verdade: a nova tela (chave workstation_v2) da 65% ou mais
// da janela para a imagem, e ligar ou desligar mantem corte, zoom e medidas.
import { expect, test, type Page } from '@playwright/test'
import { abrir, foto, irParaCorte, medir } from './apoio'

const PLANOS = ['axial', 'sagital', 'coronal'] as const
const trocar = (page: Page) => page.getByRole('button', { name: 'Nova tela' }).click()

/** quanto da janela os quadros de imagem ocupam (0 a 1) */
const parteDaImagem = (page: Page) => page.evaluate(() => {
  let area = 0
  for (const q of document.querySelectorAll('[data-plano]')) {
    const r = q.getBoundingClientRect()
    area += r.width * r.height
  }
  return area / (window.innerWidth * window.innerHeight)
})
const situacao = async (page: Page) => (await Promise.all(PLANOS.map((p) => page.locator(`[data-plano="${p}"]`).innerText())))
  .map((x) => x.match(/\d+\/\d+ · \d+%/)?.[0])

/** a esfera redonda e a imagem com a proporcao do quadro */
async function semDeformar(page: Page, momento: string) {
  await expect.poll(async () => {
    const e = await medir(page, 'axial', 'esfera')
    return e ? Math.abs(e.largura - e.altura) : null
  }, { message: momento, timeout: 40_000 }).toBeLessThan(2.1)
  for (const p of PLANOS) {
    await expect.poll(() => page.evaluate((plano) => {
      const c = document.querySelector<HTMLCanvasElement>(`[data-plano="${plano}"] canvas`)!
      const r = c.getBoundingClientRect()
      return Math.abs((r.width / r.height) / (c.width / c.height) - 1)
    }, p), { message: `${momento}: ${p}`, timeout: 40_000 }).toBeLessThan(0.01)
  }
}

test('RDX-038: imagem com 65% da tela, e trocar de tela não perde nada', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 987 })
  await abrir(page)
  let cortesPedidos = 0
  page.on('request', (r) => { if (/\/frames\//.test(r.url())) cortesPedidos += 1 })
  await expect(page.getByRole('group', { name: 'Modos de trabalho' })).toHaveCount(0) // desligada por padrao
  await irParaCorte(page, 'sagital', 41)
  await page.locator('[data-plano="axial"]').getByRole('button', { name: 'Aproximar (zoom +)' }).click()
  await page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: /^Distância/ }).click()
  // longe da linha do sagital, que tambem se arrasta
  const q = (await page.locator('[data-plano="axial"]').boundingBox())!
  await page.mouse.move(q.x + q.width * 0.55, q.y + q.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(q.x + q.width * 0.8, q.y + q.height * 0.3, { steps: 8 })
  await page.mouse.up()
  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()
  const lista = page.getByRole('complementary', { name: 'Painel de ajustes' }).locator('li')
  await expect(lista).toHaveCount(1)
  const [medida, antes] = [await lista.innerText(), await situacao(page)]
  await foto(page, 'rdx-038-tela-atual')

  await trocar(page)
  await expect(page.getByRole('group', { name: 'Modos de trabalho' }).getByRole('button')).toHaveCount(6)
  expect(await parteDaImagem(page)).toBeGreaterThanOrEqual(0.65)
  await semDeformar(page, 'nova tela')
  expect(await situacao(page)).toEqual(antes)
  expect(await lista.innerText()).toBe(medida)
  await foto(page, 'rdx-038-nova-tela')
  // nenhum modo rouba espaco da imagem, nem sai da janela
  for (const modo of ['ver', 'medir', 'reconstruir', 'segmentar', 'planejar', 'ensinar']) {
    await page.locator(`[data-modo="${modo}"]`).click()
    expect(await parteDaImagem(page), modo).toBeGreaterThanOrEqual(0.65)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), modo).toBe(true)
    await foto(page, `rdx-038-modo-${modo}`)
  }
  await page.locator('[data-modo="medir"]').click()

  await trocar(page)
  await semDeformar(page, 'de volta')
  expect(await situacao(page)).toEqual(antes)
  expect(await lista.innerText()).toBe(medida)
  expect(cortesPedidos, 'o exame nao pode ser baixado de novo').toBe(0)

  // a escolha fica neste navegador
  await trocar(page)
  await abrir(page)
  await expect(page.getByRole('group', { name: 'Modos de trabalho' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })
  await semDeformar(page, '1280 x 720')
  await foto(page, 'rdx-038-1280x720')
})

// RDX-095: no celular, o painel ao lado deixava os quadros com uns 80 px
test('no celular, o painel fica embaixo e a imagem usa a largura toda', async ({ page }) => {
  await abrir(page)
  await trocar(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const [quadros, painel] = [page.locator('[data-estacao] > main'), page.getByRole('complementary', { name: 'Painel de ajustes' })]
  if (!(await painel.isVisible())) await page.locator('[data-modo="ver"]').click()
  await expect(painel).toBeVisible()
  // RDX-213: a arrumacao muda depois da janela; medir uma vez so pegava a tela ainda larga
  await expect.poll(async () => (await quadros.boundingBox())!.width).toBeGreaterThan(300)
  const [q, p] = [(await quadros.boundingBox())!, (await painel.boundingBox())!]
  expect(q.height).toBeGreaterThan(280)
  expect(p.y).toBeGreaterThanOrEqual(q.y + q.height)
  expect(p.height).toBeGreaterThan(200)
  await semDeformar(page, 'celular com painel')
  await foto(page, 'rdx-095-celular')
  // sem o painel, a imagem fica com o lugar dele, e o rodape continua no fim
  await page.keyboard.press('p')
  await expect(painel).toBeHidden()
  await expect.poll(async () => (await quadros.boundingBox())!.height).toBeGreaterThan(q.height + 200)
  await semDeformar(page, 'celular sem painel')
  const rodape = (await page.getByRole('contentinfo').boundingBox())!
  expect(rodape.y + rodape.height).toBeLessThanOrEqual(844)
  expect(rodape.height).toBeLessThan(40)
})

// RDX-193: nenhum botao da barra do alto sai da tela, e a imagem nao vira uma faixa
for (const [width, height] of [[360, 740], [390, 844], [480, 800], [600, 360]] as const) {
  test(`RDX-193: em ${width} x ${height}, os botoes do alto e a imagem cabem`, async ({ page }) => {
    await abrir(page)
    await trocar(page)
    await page.setViewportSize({ width, height })
    const painel = page.getByRole('complementary', { name: 'Painel de ajustes' })
    if (!(await painel.isVisible())) await page.locator('[data-modo="ver"]').click()
    await expect(painel).toBeVisible()
    const fora = () => page.evaluate(() => [...document.querySelectorAll('[data-estacao] > header button')]
      .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.left < 0 || r.right > window.innerWidth) })
      .map((b) => b.getAttribute('aria-label') ?? b.textContent))
    await expect.poll(fora).toEqual([])
    // RDX-213: idem
    const lado = async (qual: 'width' | 'height') => (await page.locator('[data-estacao] > main').boundingBox())![qual]
    await expect.poll(() => lado('width')).toBeGreaterThan(280)
    await expect.poll(() => lado('height')).toBeGreaterThan(height * 0.4)
    await semDeformar(page, `${width} x ${height}`)
    await foto(page, `rdx-193-${width}x${height}`)
    await page.getByRole('button', { name: 'Recolher o painel' }).click()
    await expect(painel).toBeHidden()
    await semDeformar(page, 'painel recolhido')
  })
}

// RDX-220, teste do Luciano na v214: em 434 x 724, "Medir" saia cortado, e os outros quatro modos nao apareciam
for (const [width, height, idioma] of [[360, 740, 'pt'], [360, 740, 'fr'], [390, 844, 'pt'], [434, 724, 'pt'], [600, 360, 'pt'], [768, 1024, 'fr'], [900, 700, 'fr']] as const) {
  test(`RDX-220: em ${width} x ${height} (${idioma}), os seis modos aparecem inteiros, sem rolar`, async ({ page }) => {
    await page.context().addCookies([{ name: 'idioma', value: idioma, url: 'http://127.0.0.1:3790' }]) // o frances tem os nomes mais longos
    await page.addInitScript(() => window.localStorage.setItem('workstation_v2', '1'))
    await abrir(page)
    await page.setViewportSize({ width, height })
    const cortados = () => page.locator('[data-modo]').evaluateAll((botoes) => botoes.filter((b) => {
      const [r, faixa] = [b.getBoundingClientRect(), b.parentElement!.getBoundingClientRect()]
      const nome = document.createRange()
      nome.selectNodeContents(b)
      const n = nome.getBoundingClientRect()
      // inteiro na faixa e na janela, com o nome dentro do botao, e o ponto do meio e dele
      return r.left < faixa.left - 0.5 || r.right > faixa.right + 0.5 || r.right > window.innerWidth || n.left < r.left - 0.5 || n.right > r.right + 0.5
        || r.height < 24 || document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-modo]') !== b
    }).map((b) => b.getAttribute('data-modo')))
    await expect(page.locator('[data-modo]')).toHaveCount(6)
    await expect.poll(cortados).toEqual([])
    await page.locator('[data-modo="ensinar"]').click()
    await expect(page.locator('[data-modo="ensinar"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-modo]').first().locator('xpath=../following-sibling::*[1]')).toBeInViewport({ ratio: 1 }) // os layouts continuam a mao
    await foto(page, `rdx-220-${width}x${height}-${idioma}`)
  })
}

test('RDX-193: Estação estreita dentro de uma janela larga usa a arrumação de celular', async ({ page }) => {
  await abrir(page)
  await trocar(page)
  const painel = page.getByRole('complementary', { name: 'Painel de ajustes' })
  if (!(await painel.isVisible())) await page.locator('[data-modo="ver"]').click()
  await page.locator('[data-estacao]').evaluate((e: HTMLElement) => { e.style.right = 'auto'; e.style.width = '420px' })
  const quadros = page.locator('[data-estacao] > main')
  await expect.poll(async () => (await quadros.boundingBox())!.width).toBeGreaterThan(330)
  const [q, p] = [(await quadros.boundingBox())!, (await painel.boundingBox())!]
  expect(p.y).toBeGreaterThanOrEqual(q.y + q.height)
  await semDeformar(page, 'estreita numa janela larga')
})
