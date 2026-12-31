// RDX-266: em Imagens selecionadas com 4 quadros, a barra de cortes da tomografia fica entre as
// ferramentas (em cima) e o quadradinho de selecionar (embaixo): o puxador vai de ponta a ponta.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', viewer_url: 'http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.2.826.0.1.3680043.10.1338.1', marcacoes: [], dentes: [36],
})

for (const [width, height] of [[1366, 768], [1024, 700]]) {
  test(`mosaico de 4 em ${width} x ${height}: o puxador da barra de cortes vai de ponta a ponta`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.route('**/saved-images/', (r) => responder(r, { itens: [1, 2, 3, 4].map(imagem) }))
    await page.goto('/minhas-imagens')
    for (const n of [1, 2, 3, 4]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
    await page.getByRole('button', { name: /Ver 4 selecionadas/ }).click()
    const visor = page.getByTestId('visor-nativo-2d')
    const barra = visor.getByRole('slider')
    await expect(barra).toBeVisible({ timeout: 90_000 })
    await expect(page.getByRole('button', { name: 'Selecionar esta imagem para impressão e ações' })).toHaveCount(4)
    await foto(page, `rdx-266-mosaico-${width}`)
    const q = (await barra.boundingBox())!
    expect(q.height).toBeGreaterThan(60)
    const total = Number(await barra.getAttribute('max'))
    const x = q.x + q.width / 2
    // pega o puxador onde ele esta, em cada ponta, e leva a outra: nada por cima dele
    const arrastar = async (de: number, ate: number) => {
      await page.mouse.move(x, de)
      await page.mouse.down()
      await page.mouse.move(x, ate, { steps: 8 })
      await page.mouse.up()
      return Number(await barra.inputValue())
    }
    const [emCima, embaixo] = [q.y + 6, q.y + q.height - 6]
    await barra.focus()
    await page.keyboard.press('Home')
    await expect(barra).toHaveValue('0')
    const noFim = await arrastar(embaixo, emCima) // direction rtl na vertical: o corte 1 fica embaixo
    expect(noFim).toBeGreaterThan(total * 0.9)
    expect(await arrastar(emCima, embaixo)).toBeLessThan(total * 0.1)
  })
}
