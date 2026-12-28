// N1-04 no motor de verdade: a regua desenhada sobre a imagem leva a marca
// enquanto o curador nao confirmar a escala, e sai limpa depois.
import { expect, test } from '@playwright/test'
import { SEM_ESCALA, abrir, foto, irParaCorte, medir } from './apoio'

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

test('RDX-057: exame sem tamanho de pixel abre; na mesma altura mede em px, e de um corte a outro diz que falta a escala', async ({ page }) => {
  await abrir(page, SEM_ESCALA)
  for (const plano of ['axial', 'sagital', 'coronal'] as const) {
    await irParaCorte(page, plano, 41) // passa pela esfera nos tres planos
    await expect.poll(async () => !!(await medir(page, plano, 'esfera')), { message: plano }).toBe(true)
  }
  await page.getByRole('button', { name: /^Distância/ }).first().click()
  const tracar = async (plano: string, de: [number, number], ate: [number, number]) => {
    const c = (await page.locator(`[data-plano="${plano}"]`).boundingBox())!
    await page.mouse.move(c.x + c.width * de[0], c.y + c.height * de[1])
    await page.mouse.down()
    await page.mouse.move(c.x + c.width * ate[0], c.y + c.height * ate[1], { steps: 6 })
    await page.mouse.up()
  }
  const textos = (plano: string) => page.locator(`[data-plano="${plano}"] svg.svg-layer text`)
  await tracar('axial', [0.15, 0.62], [0.4, 0.62])
  await expect(textos('axial').filter({ hasText: /^[\d.]+,\d\d px$/ })).toHaveCount(1)
  await tracar('sagital', [0.4, 0.4], [0.4, 0.6])
  await expect(textos('sagital').filter({ hasText: 'sem escala: calibre o exame' })).toHaveCount(1)
  await foto(page, 'rdx-057-sem-escala')
  // RDX-148: nem o voxel, nem a posicao do mouse, nem o perfil dizem mm
  const rodape = page.getByRole('contentinfo')
  // cortes longe do meio: o numero do rodape e o do quadro em que o mouse esta
  for (const [plano, corte, texto] of [['axial', 5, /\d+ · \d+ px · 5\/80 /], ['sagital', 8, /8 · \d+ px · \d+\/80 /], ['coronal', 11, /\d+ · 11 px · \d+\/80 /]] as const) {
    await irParaCorte(page, plano, corte)
    const c = (await page.locator(`[data-plano="${plano}"]`).boundingBox())!
    await page.mouse.move(c.x + c.width * 0.45, c.y + c.height * 0.55)
    await expect(rodape, plano).toContainText(texto)
  }
  await expect(rodape).not.toContainText('mm')
  await expect(page.locator('[data-plano="axial"]')).toContainText('pixel sem tamanho no arquivo')
  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()
  await page.getByRole('button', { name: /perfil/i }).first().click()
  await expect(page.getByRole('img', { name: /^Densidade ao longo de [\d.]+,\d px$/ })).toBeVisible()
})

// RDX-146: a letra de baixo tem fundo e tapava o meio da barra em quadro baixo
test('RDX-146: a letra de baixo não tapa a barra de escala, com e sem a marca', async ({ page }) => {
  let confirmada = true
  await page.route('**/calibracao/serie/*', (r) => r.fulfill({
    headers: { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true' },
    json: { calibracao: null, confirmada },
  }))
  await page.setViewportSize({ width: 1100, height: 560 })
  for (confirmada of [true, false]) {
    await abrir(page)
    for (const plano of ['axial', 'sagital', 'coronal']) {
      const q = page.locator(`[data-plano="${plano}"]`)
      await expect(q.locator('svg text').filter({ hasText: /^[\d.]+ [cm]m/ })).toHaveCount(1)
      const r = await page.evaluate((p) => {
        const doQuadro = document.querySelector(`[data-plano="${p}"]`)!
        let dono: Element = doQuadro
        while (!dono.querySelector('[data-letra="baixo"]')) dono = dono.parentElement!
        const letra = dono.querySelector('[data-letra="baixo"]')!.getBoundingClientRect()
        // as linhas da barra (a comprida e os riscos): perto do pe do quadro e deitadas ou curtas
        const quadro = doQuadro.getBoundingClientRect()
        const barra = Array.from(doQuadro.querySelectorAll('svg.svg-layer line[id*="scaleline"], svg.svg-layer line')).map((l) => l.getBoundingClientRect())
          .filter((b) => b.height < 14 && b.top > quadro.bottom - 60)
        return { altura: quadro.height, barra: barra.length, tapadas: barra.filter((b) => b.left < letra.right && b.right > letra.left && b.bottom > letra.top && b.top < letra.bottom).length }
      }, plano)
      expect(r.barra, `${plano}: a barra foi achada`).toBeGreaterThan(0)
      expect(r.tapadas, `${plano}, ${r.altura} de altura`).toBe(0)
    }
    await foto(page, `rdx-146-${confirmada ? 'calibrado' : 'nao-calibrado'}`)
  }
})
