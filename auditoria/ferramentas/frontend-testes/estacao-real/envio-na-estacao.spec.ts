// RDX-382: a tomografia enviada, ainda fora da curadoria, abre na Estacao a partir da tela de envios, e a volta funciona.
import { expect, test } from '@playwright/test'
import { ESTUDO } from './apoio'
import { foto } from './apoio'
import { ilegiveis } from './legivel'
import { responder } from './simular'

for (const [width, height, tema] of [[1278, 808, 'dark'], [390, 740, 'light']] as const) {
  test(`em ${width} x ${height}: do envio para a Estação, e de volta`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
    await page.route('**/saved-images/', (r) => responder(r, { itens: [] }))
    await page.route('**/envios/meus', (r) => responder(r, { itens: [{ id: 7, situacao: 'so_para_mim', enviado_em: '2026-11-10T12:00:00Z', enviado_por: null, analista: null, analise_nota: null, devolucao_nota: null, curation_id: null, study_instance_uid: ESTUDO, tipo_radiografia: 'tomografia', em_volume: true, cortes: 80 }] }))
    await page.route('**/envios/analistas', (r) => responder(r, { pessoas: [] }))
    await page.goto('/minhas-imagens')
    await page.getByRole('button', { name: 'Abrir no visualizador' }).first().click()
    const visor = page.getByRole('dialog', { name: 'Imagens enviadas' })
    const estacao = visor.getByRole('link', { name: 'Estação de trabalho' })
    await expect(estacao).toBeInViewport({ ratio: 1 })
    await expect(visor.getByText('A Estação abre sem a ficha')).toBeInViewport({ ratio: 1 })
    await expect(visor.getByRole('button', { name: 'Fechar' })).toBeInViewport({ ratio: 1 })
    await visor.locator('> div').first().evaluate((e) => e.setAttribute('data-ensaio', ''))
    expect(await ilegiveis(page, '[data-ensaio]')).toEqual([])
    await foto(page, `rdx-382-envio-${width}`)
    await estacao.click()
    await expect(page).toHaveURL(/\/estacao\?estudo=/)
    await expect(page.locator('[data-plano="axial"] canvas').first()).toBeVisible({ timeout: 60_000 })
    await page.goBack()
    await expect(page.getByRole('button', { name: 'Abrir no visualizador' }).first()).toBeVisible()
  })
}
