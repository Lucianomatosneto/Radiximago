// RDX-197: ocultar as linhas, andar nos cortes e mostra-las de novo nao pode mover a imagem.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, CORONAL, SAGITAL, abrir, irParaCorte } from './apoio'

const PLANOS = ['axial', 'sagital', 'coronal'] as const
const cortes = (page: Page) => Promise.all(PLANOS.map((p) => page.locator(`[data-barra-cortes="${p}"]`).inputValue()))

for (const [nome, estudo] of [['axial', CALIBRADO], ['coronal', CORONAL], ['sagital', SAGITAL]] as const) {
  test(`série ${nome}: mostrar as linhas mantém cada plano no corte em que estava`, async ({ page }) => {
    await abrir(page, estudo)
    const linhas = page.locator('[data-teste="alternar-linhas"]')
    for (const mudado of PLANOS) {
      await linhas.click()
      await expect(linhas).toHaveAttribute('aria-pressed', 'false')
      const antes = await cortes(page)
      antes[PLANOS.indexOf(mudado)] = '30'
      await irParaCorte(page, mudado, 30)
      await expect.poll(() => cortes(page)).toEqual(antes)
      await linhas.click()
      await expect(linhas).toHaveAttribute('aria-pressed', 'true')
      await page.waitForTimeout(600) // o motor avisa o corte no desenho seguinte
      expect(await cortes(page), `mudou o ${mudado}`).toEqual(antes)
      // e com elas a vista, andar num plano tambem so move aquele
      antes[PLANOS.indexOf(mudado)] = '34'
      await irParaCorte(page, mudado, 34)
      await page.waitForTimeout(600)
      expect(await cortes(page), `linhas a vista, mudou o ${mudado}`).toEqual(antes)
    }
  })

  // com as linhas ocultas, escolher a ferramenta Linhas a religa por outro caminho
  test(`série ${nome}: voltar à ferramenta Linhas, com elas ocultas, mantém os cortes`, async ({ page }) => {
    await abrir(page, estudo)
    const ferramenta = (n: RegExp) => page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: n }).click()
    await page.locator('[data-teste="alternar-linhas"]').click()
    await ferramenta(/^Distância/)
    const antes = await cortes(page)
    antes[0] = '41'
    await irParaCorte(page, 'axial', 41)
    await expect.poll(() => cortes(page)).toEqual(antes)
    await ferramenta(/^Linhas/)
    await page.waitForTimeout(600)
    expect(await cortes(page)).toEqual(antes)
  })
}
