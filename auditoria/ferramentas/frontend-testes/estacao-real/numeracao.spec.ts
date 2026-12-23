// N2-06 (RDX-024): o corte N da Estacao e o corte N do servidor (Pintura,
// lesoes, recorte). As marcas do exame sintetico ocupam cortes conhecidos; as
// contas do servidor estao em backend/tests/test_numeracao_cortes.py.
import { expect, test } from '@playwright/test'
import { abrir, foto, irParaCorte, medir } from './apoio'

// primeiro e ultimo corte em que cada marca aparece (indice do voxel + 1)
const MARCAS = {
  axial: { base: [3, 7], topo: [75, 79] },
  sagital: { base: [19, 31], topo: [91, 103] },
  coronal: { base: [19, 31], topo: [91, 103] },
} as const

test('o número do corte é o do servidor nos três planos, sem errar nem por um', async ({ page }) => {
  await abrir(page)
  const lado: Record<string, number> = {}
  for (const plano of ['axial', 'sagital', 'coronal'] as const) {
    for (const [qual, [de, ate]] of Object.entries(MARCAS[plano])) {
      for (const [corte, aparece] of [[de - 1, false], [de, true], [ate, true], [ate + 1, false]] as const) {
        await irParaCorte(page, plano, corte)
        await expect(page.locator(`[data-barra-cortes="${plano}"]`)).toHaveValue(String(corte))
        await expect.poll(async () => (await medir(page, plano, 'marca')) !== null, { message: `${plano}, corte ${corte}, marca ${qual}` }).toBe(aparece)
        if (corte === ate) lado[`${plano}-${qual}`] = (await medir(page, plano, 'marca'))!.x
      }
    }
  }
  // e a marca certa: no axial a da base fica a esquerda; a do topo, a direita
  expect(lado['axial-base']).toBeLessThan(lado['axial-topo'])
  await foto(page, 'numeracao')
})

test('a passagem automática vai do corte 1 ao último', async ({ page }) => {
  await abrir(page)
  const barra = page.locator('[data-barra-cortes="axial"]')
  await irParaCorte(page, 'axial', 78)
  await page.getByRole('button', { name: /Passar os cortes.*[Aa]xial/ }).click()
  await expect.poll(async () => Number(await barra.inputValue())).toBeLessThan(20) // passou do 80 e recomecou no 1
})
