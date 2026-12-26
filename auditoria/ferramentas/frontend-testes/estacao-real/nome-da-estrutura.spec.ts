// RDX-086: nome livre para a estrutura, nos quadros da Estacao, com o motor real.
// O que se pinta depois da troca tem de nascer com o nome novo, em outro plano.
import { expect, test } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CORTE_DA_ESFERA, type P2d } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })

test('criar com nome livre, trocar o nome e continuar pintando em outro plano', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  await page.route('**/segmentacoes-pessoais/ficha/101/estrutura-nome', (r) => {
    if (r.request().method() === 'OPTIONS') return responder(r, {})
    const { nome, novo_nome: novo } = r.request().postDataJSON() as { nome: string; novo_nome: string }
    const linhas = guardadas.filter((s) => s.nome === nome)
    linhas.forEach((s) => { s.nome = novo })
    return responder(r, { nome: novo, cortes: linhas.length })
  })
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  for (const p of ['axial', 'sagital'] as const) await irParaCorte(page, p, CORTE_DA_ESFERA)
  const pintar = async (p: P2d) => {
    await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
    const e = (await medir(page, p, 'esfera'))!
    const q = (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!
    await page.mouse.move(q.x + e.x, q.y + e.y)
    await page.mouse.down()
    await page.mouse.up()
  }
  await page.getByRole('textbox', { name: 'Nome (opcional)' }).fill('Teste 194')
  await page.getByRole('button', { name: '+ Criar "Teste 194"' }).click()
  await pintar('axial')
  await expect.poll(() => guardadas.map((s) => s.nome)).toEqual(['Teste 194'])
  await page.getByRole('button', { name: 'Trocar o nome de Teste 194' }).click()
  const campo = page.getByRole('textbox', { name: 'Novo nome de Teste 194' })
  await campo.fill('Raiz mesial')
  // ja saiu branco no branco
  expect(await campo.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgb(255, 255, 255)')
  await foto(page, 'rdx-086-trocando')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Pintando: Raiz mesial').first()).toBeVisible()
  await pintar('sagital')
  await expect.poll(() => guardadas.map((s) => `${s.plano} ${s.nome}`)).toEqual(['axial Raiz mesial', 'sagital Raiz mesial'])
  await foto(page, 'rdx-086-depois')
})
