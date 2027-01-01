// RDX-341, teste da v226 em janela de 1046 px: no Image Studio, o menu de quantidade saia da tela, a seta de
// proxima cobria botoes dos quadros, o primeiro clique num botao de outro quadro se perdia, e a ficha tapava a imagem.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: n === 1 ? 'tomografia' : 'periapical', cortes: n === 1 ? 80 : 1, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}. ` + 'Texto longo da curadoria. '.repeat(20),
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: `1.2.826.0.1.3680043.10.1338.${n === 1 ? 1 : 2}`, marcacoes: [], dentes: [36],
})
async function abrir(page: Page, width: number, height: number, quantas = 5) {
  await page.setViewportSize({ width: 1366, height: 768 })
  const numeros = Array.from({ length: quantas }, (_, i) => i + 1)
  await page.route('**/saved-images/', (r) => responder(r, { itens: numeros.map(imagem) }))
  // so a tomografia e uma serie: ao sair dela, a barra de baixo troca de botoes e de altura
  await page.route('**/serie-info*', (r) => responder(r, { eh_serie: /101/.test(r.request().url()), total_cortes: 80 }))
  // duas series: ganha o botao "proxima serie" junto do "proximo estudo"
  await page.route('**/search/*/series', (r) => responder(r, { series: [1, 2].map((n) => ({ series_instance_uid: `1.2.3.${n}`, series_description: `Série ${n}`, modality: 'CT', total_instancias: 80 })) }))
  await page.goto('/minhas-imagens')
  for (const n of numeros) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: new RegExp(`Ver ${quantas}( |$)`) }).click()
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  await page.getByRole('button', { name: /Sair da tela cheia/ }).click()
  await expect(page.getByRole('button', { name: /Sair da tela cheia/ })).toHaveCount(0)
  await page.setViewportSize({ width, height })
}
const seletor = (page: Page) => page.getByTitle('Layout da tela: quantas imagens lado a lado')
async function quatro(page: Page) {
  await seletor(page).click()
  await page.getByRole('button', { name: '4 imagens', exact: true }).click()
  await expect(page.getByTestId('visor-nativo-2d').locator('canvas')).toHaveCount(4, { timeout: 90_000 })
  await expect(page.getByTestId('visor-nativo-2d').first().getByRole('slider')).toBeVisible({ timeout: 90_000 })
}

for (const [width, height] of [[1366, 768], [1046, 661], [1046, 480], [390, 844], [320, 568]]) {
  test(`o menu de quantidade cabe inteiro em ${width} x ${height}`, async ({ page }) => {
    await abrir(page, width, height, 2)
    await seletor(page).click()
    const menu = page.getByText('Personalizar').locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]')
    await expect.poll(async () => { const m = (await menu.boundingBox())!; return m.x >= 0 && m.y >= 0 && m.x + m.width <= width && m.y + m.height <= height }).toBe(true)
    await foto(page, `rdx-341-menu-${width}`)
    // cada botao, rolado ate aparecer, recebe o clique: a barra de baixo ficava por cima
    expect(await menu.evaluate((m) => [...m.querySelectorAll('button')].filter((b) => {
      b.scrollIntoView({ block: 'nearest' })
      const r = b.getBoundingClientRect()
      return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    }).map((b) => b.textContent || b.getAttribute('aria-label')))).toEqual([])
    await page.getByRole('button', { name: '2 imagens', exact: true }).click()
    await expect(page.getByTestId('visor-nativo-2d')).toHaveCount(2)
  })
}

test('4 quadros em 1046 x 661: nenhum botão coberto; um clique na régua de outro quadro já a liga', async ({ page }) => {
  await abrir(page, 1046, 661)
  await quatro(page)
  const visores = page.getByTestId('visor-nativo-2d')
  await foto(page, 'rdx-341-quatro')
  const cobertos = () => page.locator('[data-celula]').evaluateAll((cs) => cs.flatMap((c, k) => [...c.querySelectorAll<HTMLElement>('button')].flatMap((b) => {
    const r = b.getBoundingClientRect()
    if (!r.width) return []
    const pontos = [[r.left + 2, r.top + r.height / 2], [r.right - 2, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height / 2]]
    return pontos.every(([x, y]) => b.contains(document.elementFromPoint(x, y))) ? [] : [`${k + 1}: ${b.title || b.getAttribute('aria-label')}`]
  })))
  await expect.poll(cobertos).toEqual([])
  // comeca pela tomografia (a barra de baixo tem os botoes da serie), e vai a cada um dos outros
  await visores.first().click({ position: { x: 120, y: 120 } })
  await page.waitForTimeout(500)
  for (const k of [3, 0, 2, 1]) {
    const regua = visores.nth(k).getByRole('button', { name: 'Régua' })
    const b = (await regua.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(120) // o tempo de um clique de mao
    await page.mouse.up()
    await expect(regua, `quadro ${k + 1}`).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator(`[data-celula="${k}"]`)).toHaveAttribute('data-ativa', 'true')
    await page.waitForTimeout(300)
  }
})

test('a ficha aberta, no tamanho normal, deixa metade da imagem à vista; ampliada e de volta, também', async ({ page }) => {
  await abrir(page, 1046, 807)
  await quatro(page)
  const celula = page.locator('[data-celula="1"]')
  const visivel = () => celula.evaluate((c) => {
    const tela = c.querySelector('canvas')!
    const r = tela.getBoundingClientRect()
    let [livres, total] = [0, 0]
    for (let x = r.left + 5; x < r.right; x += 12) for (let y = r.top + 5; y < r.bottom; y += 12) { total += 1; if (c.contains(document.elementFromPoint(x, y))) livres += 1 }
    return livres / total
  })
  await celula.getByTitle(/abrir as informações/).click()
  await page.waitForTimeout(500)
  await foto(page, 'rdx-341-ficha')
  expect(await visivel()).toBeGreaterThan(0.45)
  await page.getByTitle(/^Ampliar o quadro/).last().click()
  await page.waitForTimeout(500)
  expect(await visivel()).toBeGreaterThan(0.9)
  await page.getByTitle('Voltar ao tamanho normal').last().click()
  await page.waitForTimeout(500)
  expect(await visivel()).toBeGreaterThan(0.45)
})

for (const [width, height, quantas] of [[1366, 768, 20], [1046, 661, 20], [1046, 661, 9], [390, 844, 4]] as const) {
  test(`ficha em quadro pequeno (${quantas} imagens em ${width} x ${height}): cabe na tela, amplia e fecha`, async ({ page }) => {
    await abrir(page, width, height, quantas)
    await seletor(page).click()
    if (quantas > 8) await page.getByRole('button', { name: quantas === 20 ? '4 linhas por 5 colunas' : '3 linhas por 3 colunas' }).click()
    else await page.getByRole('button', { name: `${quantas} imagens`, exact: true }).click()
    await expect(page.locator('[data-celula]')).toHaveCount(quantas)
    const colunas = quantas === 20 ? 5 : quantas === 9 ? 3 : 2
    /** quanto do quadro continua a vista, e se cada botao da ficha recebe o clique onde esta */
    const conferir = async (k: number, menos: number, como: string) => {
      await page.waitForTimeout(400)
      const r = await page.evaluate((i) => {
        const c = document.querySelector(`[data-celula="${i}"]`)!
        const q = c.getBoundingClientRect()
        let [livres, total] = [0, 0]
        for (let x = q.left + 4; x < q.right; x += 9) for (let y = q.top + 4; y < q.bottom; y += 9) { total += 1; if (c.contains(document.elementFromPoint(x, y))) livres += 1 }
        const ficha = document.querySelector('.z-250')!
        const presos = [...ficha.querySelectorAll<HTMLElement>(':scope > div:first-child button')].filter((b) => { const p = b.getBoundingClientRect(); return !b.contains(document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2)) }).map((b) => b.title)
        const f = ficha.getBoundingClientRect()
        return { avista: livres / total, presos, dentro: f.left >= 0 && f.top >= 0 && f.right <= innerWidth && f.bottom <= innerHeight, botoes: ficha.querySelectorAll(':scope > div:first-child button').length }
      }, k)
      expect(r, `quadro ${k + 1}, ${como}`).toMatchObject({ presos: [], dentro: true })
      expect(r.botoes).toBeGreaterThan(0)
      expect(r.avista, `quadro ${k + 1}, ${como}`).toBeGreaterThan(menos)
    }
    for (const k of [...Array(colunas).keys(), quantas - 2, quantas - 1]) {
      await page.locator(`[data-celula="${k}"]`).getByTitle(/abrir as informações/).click()
      const ficha = page.getByRole('dialog', { name: /^Curadoria da imagem/ })
      await conferir(k, width > 500 ? 0.9 : 0.45, 'normal')
      if (k === 1) await foto(page, `rdx-341-ficha-${quantas}-${width}`)
      await ficha.getByTitle(/^Ampliar o quadro/).click({ timeout: 5000 })
      await conferir(k, width > 500 ? 0.9 : 0.3, 'ampliada')
      if (k === 1) await foto(page, `rdx-341-ampliada-${quantas}-${width}`)
      await page.getByTitle('Voltar ao tamanho normal').last().click({ timeout: 5000 })
      await page.waitForTimeout(400)
      await ficha.getByTitle(/fechar as informações/).click({ timeout: 5000 })
      await expect(ficha).toHaveCount(0)
    }
  })
}
