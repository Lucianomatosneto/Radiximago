// RDX-075 no motor de verdade: "Salvar recorte" copia arquivos do exame pelo numero do
// corte. O numero tem de ser o do corte que esta na tela, ou a tela avisa e nao salva.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, CORONAL, INCLINADO, abrir, foto, irParaCorte, medir } from './apoio'

const AVISO = /O recorte copia os cortes originais do exame, e este quadro mostra outros/

/** marca Inicio e Fim no axial e clica em salvar; devolve os pedidos que sairam */
async function recortar(page: Page, de: number, ate: number) {
  const pedidos: { primeiro: number; ultimo: number }[] = []
  await page.route('**/pasta/recorte-cortes', (rota) => { pedidos.push(rota.request().postDataJSON()); return rota.fulfill({ status: 502, json: { detail: 'ensaio' } }) })
  await expect(async () => {
    const recolhida = page.getByRole('button', { name: 'Acesse os recursos aqui' })
    if (await recolhida.isVisible()) await recolhida.click({ timeout: 1_000 })
    await page.getByRole('button', { name: 'Reformatar', exact: true }).first().click({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  for (const [corte, nome] of [[de, 'Início'], [ate, 'Fim']] as const) {
    await irParaCorte(page, 'axial', corte)
    await expect(page.locator('[data-barra-cortes="axial"]')).toHaveValue(String(corte))
    await page.getByRole('button', { name: nome, exact: true }).click()
  }
  await page.getByRole('button', { name: 'Salvar recorte na Pasta do exame' }).click()
  return pedidos
}
const confirmar = (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: 'Salvar na Pasta do exame' }).click()

test('RDX-075: exame axial reto salva os cortes vistos', async ({ page }) => {
  await abrir(page, CALIBRADO)
  const pedidos = await recortar(page, 12, 20)
  await confirmar(page)
  await expect.poll(() => pedidos).toEqual([expect.objectContaining({ primeiro: 12, ultimo: 20 })])
})

test('RDX-075: exame adquirido em coronal salva os cortes vistos, contados como no servidor', async ({ page }) => {
  await abrir(page, CORONAL)
  // corte 25 = linha 24 do volume, na contagem do servidor: a marca da base (esquerda, embaixo).
  // Contado ao contrario, seria a marca do topo (direita, em cima)
  await irParaCorte(page, 'axial', 25)
  const quadro = (await page.locator('[data-plano="axial"] canvas').boundingBox())!
  await expect.poll(async () => { const m = await medir(page, 'axial', 'marca'); return m && [m.x < quadro.width / 2, m.y > quadro.height / 2] }).toEqual([true, true])
  await foto(page, 'rdx-075-coronal')
  const pedidos = await recortar(page, 25, 30)
  await confirmar(page)
  await expect.poll(() => pedidos).toEqual([expect.objectContaining({ primeiro: 25, ultimo: 30 })])
})

test('RDX-075: axial girado e exame inclinado avisam e não salvam', async ({ page }) => {
  await abrir(page, INCLINADO)
  let pedidos = await recortar(page, 12, 20)
  await expect(page.getByText(AVISO)).toBeVisible()
  expect(pedidos).toEqual([])

  await abrir(page, CALIBRADO)
  pedidos = await recortar(page, 12, 20)
  await page.getByRole('alertdialog').locator('[data-acao="cancelar"]').click()
  await page.getByRole('button', { name: 'Limpar Início e Fim' }).click()
  // girar as linhas no sagital inclina o axial
  const ativar = (plano: string) => page.locator(`[data-plano="${plano}"]`).dispatchEvent('pointerdown')
  await ativar('sagital')
  await page.locator('#estacao-angulo-recorte').fill('10')
  await page.locator('#estacao-angulo-recorte').press('Enter')
  await ativar('axial')
  await page.getByRole('button', { name: 'Início', exact: true }).click()
  await page.getByRole('button', { name: 'Fim', exact: true }).click()
  await page.getByRole('button', { name: 'Salvar recorte na Pasta do exame' }).click()
  await expect(page.getByText(AVISO)).toBeVisible()
  expect(pedidos).toEqual([])
  await foto(page, 'rdx-075-girado')
})
