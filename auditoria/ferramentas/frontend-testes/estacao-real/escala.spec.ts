// N1-04 no motor de verdade: a regua desenhada sobre a imagem leva a marca
// enquanto o curador nao confirmar a escala, e sai limpa depois.
import { expect, test } from '@playwright/test'
import { abrir, foto } from './apoio'

for (const [confirmada, marca] of [[false, ' (não calibrado)'], [true, '']] as const) {
  test(`N1-04: régua sobre a imagem com a escala confirmada=${confirmada}`, async ({ page }) => {
    await page.route('**/calibracao/serie/*', (r) => r.fulfill({
      headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' },
      json: { calibracao: null, confirmada },
    }))
    await abrir(page)
    await page.getByRole('button', { name: /^Distância/ }).first().click()
    const quadro = page.locator('[data-plano="axial"]')
    const c = (await quadro.boundingBox())!
    await page.mouse.move(c.x + c.width * 0.15, c.y + c.height * 0.62)
    await page.mouse.down()
    await page.mouse.move(c.x + c.width * 0.4, c.y + c.height * 0.62, { steps: 6 })
    await page.mouse.up()
    const textos = quadro.locator('svg text')
    await expect(textos.filter({ hasText: /^\d+,\d\d mm/ })).toHaveText(new RegExp(`mm${marca.replace(/[()]/g, '\\$&')}$`))
    // a barra de escala do motor tambem diz mm: a marca vai na linha de baixo
    await expect(textos.filter({ hasText: /^\d+ mm/ })).toHaveText(new RegExp(`^\\d+ mm${confirmada ? '' : 'não calibrado'}$`))
    // e cabe no quadro, sem cortar
    for (const plano of ['axial', 'sagital', 'coronal']) {
      const q = (await page.locator(`[data-plano="${plano}"]`).boundingBox())!
      const b = (await page.locator(`[data-plano="${plano}"] svg text`).filter({ hasText: /^\d+ mm/ }).boundingBox())!
      expect(b.y + b.height, plano).toBeLessThanOrEqual(q.y + q.height)
      expect(b.x + b.width, plano).toBeLessThanOrEqual(q.x + q.width)
    }
    await foto(page, `n1-04-${confirmada ? 'calibrado' : 'nao-calibrado'}`)
  })
}
