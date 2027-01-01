// RDX-319: com uma tomografia so na tela, a seta de proxima ficava sobre a barra de cortes, e o
// puxador nao arrastava. Aqui ele vai de ponta a ponta, e as setas continuam clicaveis.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: '1.2.826.0.1.3680043.10.1338.1', marcacoes: [], dentes: [36],
})

for (const [width, height] of [[1366, 768], [1046, 661], [390, 844]]) {
  test(`uma imagem em ${width} x ${height}: a barra de cortes arrasta de ponta a ponta, e as setas funcionam`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.route('**/saved-images/', (r) => responder(r, { itens: [1, 2].map(imagem) }))
    await page.goto('/minhas-imagens')
    for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
    await page.getByRole('button', { name: /Ver 2( |$)/ }).click()
    await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
    const visor = page.getByTestId('visor-nativo-2d')
    const barra = visor.getByRole('slider')
    await expect(barra).toBeVisible({ timeout: 90_000 })
    await page.getByRole('button', { name: /Sair da tela cheia/ }).click() // em tela cheia a janela nao muda de tamanho
    await expect(page.getByRole('button', { name: /Sair da tela cheia/ })).toHaveCount(0)
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(800)
    await foto(page, `rdx-319-${width}`)

    const q = (await barra.boundingBox())!
    // em quadro estreito de celular a barra fica deitada (RDX-334): o ultimo corte e a direita, e nao no alto
    const deitada = q.width > q.height
    const ponto = (k: number): [number, number] => (deitada ? [q.x + 6 + (q.width - 12) * k, q.y + q.height / 2] : [q.x + q.width / 2, q.y + q.height - 6 - (q.height - 12) * k])
    await barra.focus()
    // de 10 em 10 cortes, pega o puxador onde ele esta e leva ate o alto: nada por cima dele
    for (const corte of [0, 20, 39, 41, 60, 78]) {
      await barra.fill(String(corte))
      await page.mouse.move(...ponto(corte / 79))
      await page.mouse.down()
      const [fx, fy] = ponto(1)
      await page.mouse.move(deitada ? fx + 4 : fx, deitada ? fy : fy - 4, { steps: 6 })
      await page.mouse.up()
      await expect(barra, `do corte ${corte + 1} ao último`).toHaveValue('79')
    }
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.getByRole('button', { name: 'Próximo estudo' }).click()
    await expect(page.getByText(/Imagem #2/)).toBeVisible()
    await expect(barra).toBeVisible({ timeout: 90_000 })
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByText(/Imagem #1/)).toBeVisible()
  })
}
