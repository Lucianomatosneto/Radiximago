// N2-10 (RDX-032): "Apagar todas" tira as medidas e deixa as linhas de referencia
// e a barra de escala, com o motor real.
import { expect, test, type Page } from '@playwright/test'
import { abrir } from './apoio'

/** o que esta desenhado por cima da imagem (linhas, medidas e barra de escala) */
const desenhos = (page: Page) =>
  page.locator('[data-plano="axial"] svg.svg-layer').evaluate((s) => Array.from(s.querySelectorAll('line, path, circle, text')).length)
const clicar = async (page: Page, x: number, y: number) => {
  const r = (await page.locator('[data-plano="axial"]').boundingBox())!
  await page.mouse.click(r.x + r.width * x, r.y + r.height * y, { delay: 40 })
  await page.waitForTimeout(600) // antes disso o motor le dois cliques como clique duplo
}

test('"Apagar todas" tira só as medidas', async ({ page }) => {
  await abrir(page)
  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()
  await page.mouse.move(5, 5)
  await expect.poll(() => desenhos(page)).toBeGreaterThan(3)
  const medidas = page.getByRole('textbox', { name: /^Nome da medida/ })
  await page.keyboard.press('d')
  await page.waitForTimeout(500)
  const antes = await desenhos(page)
  await clicar(page, 0.3, 0.3)
  await clicar(page, 0.6, 0.3)
  await expect(medidas).toHaveCount(1)
  expect(await desenhos(page)).toBeGreaterThan(antes)
  await page.getByRole('button', { name: 'Apagar todas' }).click()
  await page.getByRole('button', { name: 'Clique de novo para apagar todas' }).click()
  await expect(medidas).toHaveCount(0)
  await expect.poll(() => desenhos(page)).toBe(antes)
  console.log(`desenhos sobre o axial: ${antes}`)
  await page.keyboard.press('Control+z') // e a medida volta
  await expect(medidas).toHaveCount(1)
})

test('RDX-088: com uma medida pela metade, um só desfazer traz de volta as medidas prontas', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(e.message))
  await abrir(page)
  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()
  const medidas = page.getByRole('textbox', { name: /^Nome da medida/ })
  await page.keyboard.press('d')
  for (const y of [0.3, 0.6]) {
    await clicar(page, 0.3, y)
    await clicar(page, 0.6, y)
  }
  await expect(medidas).toHaveCount(2)
  await clicar(page, 0.3, 0.8) // a terceira, so com a primeira ponta
  await page.getByRole('button', { name: 'Apagar todas' }).click()
  await page.getByRole('button', { name: 'Clique de novo para apagar todas' }).click()
  await expect(medidas).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(medidas).toHaveCount(2)
  await page.waitForTimeout(800)
  await expect(medidas).toHaveCount(2) // a incompleta nao volta
  // e medir continua funcionando
  await clicar(page, 0.35, 0.75)
  await clicar(page, 0.65, 0.75)
  await expect(medidas).toHaveCount(3)
  expect(erros).toEqual([])
})
