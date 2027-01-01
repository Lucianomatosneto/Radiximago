// RDX-330: a marcacao pessoal feita numa tomografia aparece so no corte em que foi feita, tambem
// depois de reabrir. Antes ela nem era gravada, sem aviso. Com o motor de verdade.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const IMAGEM = {
  curation_id: 101, numero: 101, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: 'Imagem sintética 1.',
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: '1.2.826.0.1.3680043.10.1338.1', marcacoes: [], dentes: [36],
}
async function abrir(page: Page) {
  await page.goto('/minhas-imagens')
  await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
  await page.getByRole('button', { name: /Ver 1( |$)/ }).click()
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toBeVisible({ timeout: 90_000 })
}

test('desenhar no corte 41: some nos outros, a tela leva de volta, e continua assim ao reabrir', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const guardadas: object[] = []
  await page.route('**/saved-images/', (r) => responder(r, { itens: [IMAGEM] }))
  await page.route('**/annotations/101', (r) => {
    if (r.request().method() !== 'POST') return responder(r, { itens: guardadas })
    guardadas.push({ id: 9, descritor_codigo: null, descritor_rotulo: null, ...(r.request().postDataJSON() as object) })
    return responder(r, guardadas[0])
  })
  await abrir(page)
  const visor = page.getByTestId('visor-nativo-2d')
  const barra = visor.getByRole('slider')
  await barra.fill('40')
  await expect(visor.getByText('41/80')).toBeVisible()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Marcar (pessoal)' }).click()
  await page.getByRole('button', { name: 'Retângulo' }).click()
  const q = (await visor.boundingBox())!
  await page.mouse.move(q.x + q.width / 2 - 40, q.y + q.height / 2 - 40)
  await page.mouse.down()
  await page.mouse.move(q.x + q.width / 2 + 40, q.y + q.height / 2 + 40, { steps: 6 })
  await page.mouse.up()
  const formas = visor.locator(':scope svg > g path')
  await expect(formas).toHaveCount(1)
  expect(guardadas[0]).toMatchObject({ geometria: { plano: 'axial', corte: 40 } })

  for (const vez of ['na hora', 'ao reabrir']) {
    await barra.fill('10')
    await expect(formas, `${vez}: no corte 11`).toHaveCount(0)
    const atalho = visor.getByRole('button', { name: '1 marcação em outro corte · ir ao corte 41' })
    await expect(atalho).toBeVisible()
    if (vez === 'na hora') await foto(page, 'rdx-330-outro-corte')
    await atalho.click()
    await expect(barra).toHaveValue('40')
    await expect(formas, `${vez}: no corte 41`).toHaveCount(1)
    if (vez === 'na hora') await abrir(page)
  }
})
