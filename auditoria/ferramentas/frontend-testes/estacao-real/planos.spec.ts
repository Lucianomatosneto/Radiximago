// RDX-200: em serie gravada em coronal ou sagital, dois quadros mostravam o mesmo plano e nenhum o axial.
import { expect, test } from '@playwright/test'
import { CALIBRADO, CORONAL, INCLINADO, SAGITAL, abrir, foto, irParaCorte, medir } from './apoio'

const LETRAS = { Axial: ['A', 'P', 'D', 'E'], Coronal: ['S', 'I', 'D', 'E'], Sagital: ['S', 'I', 'A', 'P'] } as const

for (const [nome, estudo, gravado] of [['axial', CALIBRADO, 'Axial'], ['inclinada', INCLINADO, 'Axial'], ['coronal', CORONAL, 'Coronal'], ['sagital', SAGITAL, 'Sagital']] as const) {
  test(`série ${nome}: axial, sagital e coronal, cada um com o nome e as letras certas`, async ({ page }) => {
    await abrir(page, estudo)
    for (const plano of ['Axial', 'Coronal', 'Sagital'] as const) {
      const quadro = page.getByRole('region', { name: plano, exact: true })
      const letras = await quadro.locator('[data-letra]').allInnerTexts()
      expect([...letras].map((l) => l.trim()[0]).sort(), plano).toEqual([...LETRAS[plano]].sort())
    }
    await expect(page.getByRole('region', { name: gravado, exact: true })).toHaveAttribute('data-plano', 'axial')
    await foto(page, `rdx-200-${nome}`)
  })
}

// o centro da esfera do exame sintetico esta a 20 mm da base e do topo. Neste quadro os cortes sao
// contados pelas linhas da imagem, de cima para baixo, como no servidor
test('série coronal: o quadro Axial tem um corte por altura e mostra a esfera na altura dela', async ({ page }) => {
  await abrir(page, CORONAL)
  await expect(page.locator('[data-barra-cortes="coronal"]')).toHaveAttribute('max', '80')
  await irParaCorte(page, 'coronal', 40)
  await expect.poll(async () => (await medir(page, 'coronal', 'esfera'))?.largura ?? 0).toBeGreaterThan(20)
  const cheia = (await medir(page, 'coronal', 'esfera'))!
  expect(Math.abs(cheia.largura - cheia.altura)).toBeLessThan(3)
  await irParaCorte(page, 'coronal', 20) // 10 mm acima: fora da esfera, de 8 mm de raio
  await expect.poll(() => medir(page, 'coronal', 'esfera')).toBeNull()
})
