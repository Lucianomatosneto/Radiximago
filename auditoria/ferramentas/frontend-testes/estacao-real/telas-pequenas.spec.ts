// RDX-201, RDX-204 e RDX-257: em tela pequena, nada pode ficar fora do alcance.
// Navegador de verdade: o jsdom nao calcula posicoes.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const IMAGENS = Array.from({ length: 24 }, (_, i) => ({
  id: i + 1, orthanc_reference_id: i + 1, curation_id: 100 + i, numero: 100 + i, tipo_radiografia: 'periapical', achado_principal: 'carie',
  descricao_didatica: `Imagem sintética ${i + 1}.`, salvo_em: '2026-11-01T10:00:00Z',
  viewer_url: 'http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.2.3', marcacoes: [], dentes: [36],
}))

for (const [width, height] of [[600, 360], [320, 568], [1278, 808]]) {
  test(`RDX-201: em ${width} x ${height}, todas as opções do menu Enviar ficam ao alcance`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.route('**/saved-images/', (r) => responder(r, { itens: IMAGENS }))
    await page.goto('/minhas-imagens')
    await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
    await page.locator('[data-teste="botao-enviar"]').first().click()
    const menu = page.getByRole('menu', { name: 'Enviar' })
    await expect(menu).toBeVisible()
    const opcoes = menu.getByRole('menuitem')
    expect(await opcoes.count()).toBeGreaterThan(1)
    await expect.poll(async () => {
      const m = (await menu.boundingBox())!
      return [m.x, m.y, width - m.x - m.width, height - m.y - m.height].every((folga) => folga >= 0)
    }, { message: 'o menu cabe na tela' }).toBe(true)
    for (const opcao of await opcoes.all()) {
      await opcao.scrollIntoViewIfNeeded()
      await expect(opcao).toBeInViewport({ ratio: 1 })
    }
    await foto(page, `rdx-201-enviar-${width}x${height}`)
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
  })
}

for (const width of [320, 360, 390, 414, 820]) {
  test(`RDX-204: em ${width} de largura, o nome RADIX IMAGO aparece inteiro no login`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await page.goto('/login')
    const nome = page.locator('h1 .titulo-login-animado')
    await expect(nome).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    // o texto, e nao a caixa: a palavra passava da caixa e da tela
    const direita = await nome.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      return Math.max(...[...r.getClientRects()].map((c) => c.right))
    })
    expect(direita).toBeLessThanOrEqual(width - 8)
    await foto(page, `rdx-204-login-${width}`)
  })
}

for (const width of [390, 320]) {
  test(`RDX-257: em ${width} de largura, a Triagem cabe na tela`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS, total_pendentes: 24, por_tipo: { periapical: 24 } }))
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(24)
    await page.getByRole('button', { name: 'Selecionar todas' }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const fora = await page.getByRole('main').locator('button, select, h1, p').evaluateAll((els) => els
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 0.5 })
      .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 40)))
    expect(fora).toEqual([])
    await foto(page, `rdx-257-triagem-${width}`)
  })
}
