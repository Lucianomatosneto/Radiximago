// RDX-380: em Minhas imagens, com 64 imagens, a tomografia levava uns 35 s para abrir, e as vezes dava erro. As miniaturas,
// tambem as que nao estavam a vista, entravam todas na fila do servidor, na frente dela. Aqui o servidor atende 4 pedidos
// por vez, com 1,5 s por miniatura; o motor de imagem e de verdade.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO } from './apoio'
import { responder } from './simular'

const PONTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const VAGAS = 4
const MINIATURA_MS = 1500

const salvas = (page: Page) => page.route('**/saved-images/', (r) => responder(r, { itens: Array.from({ length: 64 }, (_, i) => ({
  curation_id: 101 + i, tipo_radiografia: i ? 'periapical' : 'tomografia', achado_principal: 'carie', descricao_didatica: 'Imagem sintética.', salvo_em: '2026-11-01T10:00:00Z',
  study_instance_uid: i ? null : CALIBRADO, marcacoes: [], dentes: [36],
})) }))

test('a tomografia passa na frente das miniaturas, e elas voltam depois', async ({ page }) => {
  await page.setViewportSize({ width: 1046, height: 661 })
  const fila: (() => void)[] = []
  let ocupadas = 0
  const atender = async (demora: number, trabalho: () => Promise<unknown>) => {
    if (ocupadas >= VAGAS) await new Promise<void>((ok) => fila.push(ok))
    ocupadas += 1
    await new Promise((ok) => setTimeout(ok, demora))
    await trabalho().catch(() => undefined) // o navegador pode ter desistido do pedido
    ocupadas -= 1
    fila.shift()?.()
  }
  const pedidas: number[] = []
  await salvas(page)
  await page.route(/\/search\/\d+\/preview/, (r) => {
    pedidas.push(Number(/search\/(\d+)/.exec(r.request().url())![1]))
    return atender(MINIATURA_MS, () => responder(r, PONTO))
  })
  await page.route('**/dicom-web/**', (r) => atender(0, () => r.continue()))

  await page.goto('/minhas-imagens')
  await expect(page.getByRole('checkbox', { name: /#1$/ })).toBeVisible()
  await page.waitForTimeout(5000) // a pessoa olha a pagina, como no teste do Luciano
  const aVista = new Set(pedidas).size
  await page.getByRole('checkbox', { name: /#1$/ }).press('Space')
  await page.getByRole('button', { name: /▶/ }).click()
  const inicio = Date.now()
  await expect(page.getByTestId('visor-nativo-2d').getByText(/\d+\/\d+/).first()).toBeVisible({ timeout: 90_000 })
  const segundos = (Date.now() - inicio) / 1000
  console.log(`MEDIDA: ${segundos.toFixed(1)} s para abrir; ${aVista} miniaturas pedidas em 5 s`)
  expect(aVista, 'so as que estao a vista, ou quase').toBeLessThan(40)
  expect(segundos).toBeLessThan(6)

  // de volta a lista, as que faltavam aparecem
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
  await expect.poll(() => pedidas.includes(164), { timeout: 30_000 }).toBe(true)
})

for (const fim of ['abre', 'dá erro', 'é fechada'] as const) {
  test(`enquanto a imagem abre, nenhuma miniatura nova é pedida; quando ela ${fim}, as outras seguem`, async ({ page }) => {
    await page.setViewportSize({ width: 1046, height: 661 })
    await salvas(page)
    let pedidas = 0
    await page.route(/\/search\/\d+\/preview\?tamanho=miniatura/, async (r) => {
      pedidas += 1
      await new Promise((ok) => setTimeout(ok, 1500))
      await responder(r, PONTO).catch(() => undefined)
    })
    let liberar = () => {}
    const servidorDeImagens = new Promise<void>((ok) => { liberar = ok })
    await page.route('**/dicom-web/**', async (r) => {
      await servidorDeImagens
      await (fim === 'dá erro' ? r.fulfill({ status: 502 }) : r.continue()).catch(() => undefined)
    })
    await page.goto('/minhas-imagens')
    await page.getByRole('checkbox', { name: /#1$/ }).press('Space')
    await page.getByRole('button', { name: /▶/ }).click()
    await expect(page.getByTestId('visor-nativo-2d')).toBeVisible()
    const naAbertura = pedidas
    expect(naAbertura, 'ainda faltam miniaturas a vista').toBeLessThan(10)
    await page.waitForTimeout(5000)
    expect(pedidas).toBe(naAbertura)
    if (fim === 'é fechada') await page.keyboard.press('Escape')
    else liberar()
    await expect.poll(() => pedidas, { timeout: 30_000 }).toBeGreaterThan(naAbertura + 4)
    liberar()
  })
}
