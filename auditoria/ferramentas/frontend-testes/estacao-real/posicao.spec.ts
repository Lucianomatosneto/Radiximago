// N2-07 (RDX-031): a Pintura abre no ponto do exame em que a Estacao esta, trocar
// de plano continua no mesmo ponto, e a Estacao vai para onde a Pintura parou.
// Com o motor real: os numeros das barras sao os dos cortes desenhados.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, irParaCorte, pontosClaros } from './apoio'
import { abrirImagemSalva, responder } from './simular'

test.use({ actionTimeout: 60_000 })

const barra = (page: Page, plano: string) => page.locator(`[data-barra-cortes="${plano}"]`)
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

async function abrirEstacao(page: Page, serie: string) {
  await page.addInitScript(() => window.localStorage.setItem('radix-estacao-guia-visto', '1'))
  const pedidos: string[] = []
  await page.route('**/reconstrucao/55/geometria', (r) => responder(r, {
    cortes: 80, linhas: 120, colunas: 120, espacamento_mm: [0.5, 0.5, 0.5], altura_mm: 39.5, calibrado: true, serie_uid: serie,
    limites: { espessura_mm: [0.5, 40], intervalo_mm: [0.2, 10], largura_mm: [5, 80] },
  }))
  await page.route('**/reconstrucao/55/plano.png**', (r) => {
    const q = new URL(r.request().url()).searchParams
    pedidos.push(`${q.get('plano')} ${q.get('indice')}`)
    return responder(r, PIXEL)
  })
  await page.route('**/segmentacoes-pessoais/ficha/101', (r) => responder(r, { itens: [] }))
  await page.route('**/search/101/series', (r) => responder(r, { series: [{ series_instance_uid: `${CALIBRADO}.1`, modalidade: 'CT', total_instancias: 80, descricao: 'Exame sintetico' }] }))
  await page.route('**/search/101/serie-info', (r) => responder(r, { eh_serie: true, total_cortes: 80, orthanc_reference_id: 55 }))
  await abrirImagemSalva(page, CALIBRADO, { tipo_radiografia: 'tomografia', orthanc_reference_id: 55, cortes: 80 })
  await page.locator('[data-celula="0"]').dblclick()
  await page.locator('[data-abrir-estacao]').click()
  await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 90_000 }).toBeGreaterThan(500)
  return pedidos
}
/** o corte aberto na Pintura: o numero na tela e a imagem pedida ao servidor (as miniaturas pedem outras) */
async function naPintura(page: Page, pedidos: string[], plano: string, corte: number, total: number) {
  await expect(page.getByText(`Corte ${corte} de ${total}`, { exact: true })).toBeVisible()
  await expect.poll(() => pedidos).toContain(`${plano} ${corte - 1}`)
  pedidos.length = 0
}
const abrirPintura = (page: Page) => page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()

test('Estação e Pintura ficam no mesmo ponto do exame, na ida, na troca de plano e na volta', async ({ page }) => {
  const pedidos = await abrirEstacao(page, `${CALIBRADO}.1`)
  await irParaCorte(page, 'axial', 21)
  await irParaCorte(page, 'sagital', 34)
  await irParaCorte(page, 'coronal', 92)
  await abrirPintura(page)
  await naPintura(page, pedidos, 'axial', 21, 80)
  const planos = page.getByRole('group', { name: 'Plano' })
  await planos.getByRole('button', { name: 'Sagital' }).click()
  await naPintura(page, pedidos, 'sagital', 34, 120)
  await planos.getByRole('button', { name: 'Coronal' }).click()
  await naPintura(page, pedidos, 'coronal', 92, 120)
  await planos.getByRole('button', { name: 'Axial' }).click()
  await naPintura(page, pedidos, 'axial', 21, 80)
  // sem sair do lugar, a volta nao mexe em nada
  const zoom = await page.locator('[data-plano="axial"]').innerText()
  await page.getByRole('button', { name: 'Voltar ao 3D' }).click()
  await expect(barra(page, 'axial')).toHaveValue('21')
  expect(await page.locator('[data-plano="axial"]').innerText()).toBe(zoom)
  // anda 3 cortes na Pintura: a Estacao acompanha, e os outros dois planos ficam
  await abrirPintura(page)
  await naPintura(page, pedidos, 'axial', 21, 80)
  await page.getByRole('slider', { name: 'Corte', exact: true }).fill('23')
  await naPintura(page, pedidos, 'axial', 24, 80)
  await page.getByRole('button', { name: 'Voltar ao 3D' }).click()
  await expect(barra(page, 'axial')).toHaveValue('24')
  await expect(barra(page, 'sagital')).toHaveValue('34')
  await expect(barra(page, 'coronal')).toHaveValue('92')
  // pelo teclado: as setas passam os cortes da Pintura, e nao os da Estacao atras
  await abrirPintura(page)
  await naPintura(page, pedidos, 'axial', 24, 80)
  await page.getByRole('slider', { name: 'Imagem do corte: as setas mudam o corte' }).focus()
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowUp')
  await naPintura(page, pedidos, 'axial', 29, 80)
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowDown')
  await naPintura(page, pedidos, 'axial', 24, 80)
  await page.getByRole('button', { name: 'Voltar ao 3D' }).click()
  await expect(barra(page, 'axial')).toHaveValue('24')
})

test('com outra série aberta na Estação, cada tela fica no seu lugar', async ({ page }) => {
  const pedidos = await abrirEstacao(page, '1.2.3.outra')
  await irParaCorte(page, 'axial', 21)
  await abrirPintura(page)
  await naPintura(page, pedidos, 'axial', 41, 80) // o meio, como sempre
  await page.getByRole('slider', { name: 'Corte', exact: true }).fill('41')
  await naPintura(page, pedidos, 'axial', 42, 80)
  await page.getByRole('slider', { name: 'Imagem do corte: as setas mudam o corte' }).focus()
  await page.keyboard.press('ArrowDown') // so na Pintura
  await naPintura(page, pedidos, 'axial', 41, 80)
  await page.getByRole('button', { name: 'Voltar ao 3D' }).click()
  await expect(barra(page, 'axial')).toHaveValue('21')
})
