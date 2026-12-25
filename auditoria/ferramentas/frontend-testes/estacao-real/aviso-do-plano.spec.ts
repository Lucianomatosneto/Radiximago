// RDX-108: sem o plano Workstation, o aviso do recurso nao pode cobrir a imagem.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 30_000 })
for (const [width, height] of [[1278, 808], [1024, 768]]) {
  test(`aviso do plano em ${width} x ${height}: não cobre nenhum quadro, e fecha`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.route('**/auth/me', (r) => responder(r, { id: 1, nome: 'Professor', email: 'p@teste.example', perfil: 'professor', plano: 'pago', foto_perfil_url: null }))
    await abrirEstacao(page, undefined, false)
    await page.locator('button', { hasText: 'Pintura' }).click()
    const aviso = page.getByRole('alert').filter({ hasText: 'faz parte do plano Workstation' })
    await expect(aviso).toBeVisible()
    await foto(page, `rdx-108-${width}`)
    const a = (await aviso.boundingBox())!
    for (const p of ['axial', 'sagital', 'coronal', 'tresD']) {
      const q = (await page.locator(`[data-plano="${p}"]`).boundingBox())!
      expect(a.y + a.height, `cobre o quadro ${p}`).toBeLessThanOrEqual(q.y)
    }
    await page.getByRole('button', { name: 'Fechar o aviso' }).click()
    await expect(aviso).toHaveCount(0)
    // o aviso nasce embaixo do mouse: sem mexer nele, some sozinho
    await page.locator('button', { hasText: 'Pintura' }).click()
    await expect(aviso).toBeVisible()
    await expect(aviso).toHaveCount(0, { timeout: 12_000 })
  })
}
