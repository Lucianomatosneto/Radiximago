// RDX-134: a trilha de navegacao ("Voltar", "Inicio") ficava embaixo da barra do topo, em
// todas as telas que a tem. Um navegador de verdade confere: o jsdom nao calcula posicoes.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'

for (const [width, height] of [[1278, 808], [820, 1100], [390, 800]]) {
  test(`com ${width} de largura, a trilha aparece e "Início" recebe o clique`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    for (const rota of ['/pesquisa', '/minhas-imagens', '/meus-acessos']) {
      await page.goto(rota)
      const trilha = page.getByRole('navigation', { name: 'Trilha de navegação' })
      const inicio = trilha.getByRole('link', { name: 'Início' })
      await expect(inicio).toBeVisible()
      await inicio.click({ trial: true, timeout: 20_000 }) // falha se outra coisa receber o clique
      await trilha.getByRole('button', { name: 'Voltar' }).click({ trial: true, timeout: 20_000 })
      const [t, m] = [(await trilha.boundingBox())!, (await page.locator('main').boundingBox())!]
      expect(m.y - (t.y + t.height), `${rota}: o conteúdo segue a trilha, sem vão nem sobreposição`).toBeCloseTo(0, 0)
    }
    await page.goto('/pesquisa')
    await expect(page.getByRole('navigation', { name: 'Trilha de navegação' })).toBeVisible()
    await foto(page, `rdx-134-pesquisa-${width}`)
    await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('link', { name: 'Início' }).click()
    await expect(page).not.toHaveURL(/pesquisa/)
  })
}
