// RDX-325: no mosaico do Image Studio, com o tema claro, os icones dos selos ficavam ambar escuro
// sobre a imagem preta.
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { ilegiveis } from './legivel'
import { responder } from './simular'

const MARCA = { id: 'm', tipo: 'oval', x: 0.2, y: 0.2, largura: 0.2, altura: 0.2, achado: 'carie', plano: 'axial', corte: 40 }
const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  salvo_em: '2026-11-01T10:00:00Z', study_instance_uid: '1.2.826.0.1.3680043.10.1338.1', marcacoes: [MARCA], dentes: [36],
})

for (const tema of ['light', 'dark'] as const) {
  test(`tema ${tema}: número e selos de cada quadro do mosaico legíveis`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: tema, reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.route('**/saved-images/', (r) => responder(r, { itens: [1, 2].map(imagem) }))
    await page.goto('/minhas-imagens')
    for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
    await page.getByRole('button', { name: /Ver 2( |$)/ }).click()
    await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
    await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
    await page.getByRole('button', { name: '2 imagens', exact: true }).click()
    await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toHaveCount(2, { timeout: 90_000 })
    expect(await page.evaluate(() => document.documentElement.classList.contains('light'))).toBe(tema === 'light')
    await page.waitForTimeout(500)
    await foto(page, `rdx-325-${tema}`)
    for (const k of [0, 1]) expect.soft(await ilegiveis(page, `[data-celula="${k}"]`), `quadro ${k}`).toEqual([])
  })
}
