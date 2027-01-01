// RDX-321, teste do Luciano na v225: a lista da Pesquisa descia ao marcar a primeira imagem, e o clique
// seguinte abria os detalhes; e "Voltar para pesquisa" perdia os resultados e a selecao.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const IMAGENS = Array.from({ length: 24 }, (_, i) => ({
  curation_id: 100 + i, orthanc_reference_id: i + 1, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: `Imagem sintética ${i + 1}.`,
  study_instance_uid: '1.2.3', marcacoes: [], dentes: [36], alteracoes_observadas: [],
}))
async function pesquisar(page: Page) {
  await page.route(/\/search\/?(\?.*)?$/, (r) => responder(r, { total: 24, itens: IMAGENS }))
  await page.route('**/search/*/series', (r) => responder(r, { series: [] }))
  await page.goto('/pesquisa')
  await page.getByRole('button', { name: /Pesquisar$/ }).click()
  await expect(page.locator('[data-cartao-imagem]')).toHaveCount(24, { timeout: 60_000 })
  await page.waitForTimeout(500)
}
const caixa = (page: Page, n: number) => page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) })

for (const [width, height] of [[1366, 768], [1278, 808], [1046, 661], [390, 844]]) {
  test(`em ${width} x ${height}, marcar e desmarcar a primeira imagem não mexe na lista`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await pesquisar(page)
    const lugares = () => page.locator('[data-cartao-imagem]').evaluateAll((els) => els.slice(0, 10).map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join() }))
    const antes = await lugares()
    await foto(page, `rdx-321-antes-${width}`)
    await caixa(page, 1).press('Space')
    await expect(page.getByRole('button', { name: /Ver 1\b/ })).toBeVisible()
    await page.waitForTimeout(400)
    await foto(page, `rdx-321-marcada-${width}`)
    expect(await lugares()).toEqual(antes)
    await caixa(page, 1).press('Space')
    await page.waitForTimeout(400)
    expect(await lugares()).toEqual(antes)
  })
}

test('"Voltar para pesquisa" devolve os resultados, a seleção e o lugar na lista', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await pesquisar(page)
  for (const n of [1, 20]) await caixa(page, n).press('Space')
  const vigesima = page.locator('[data-cartao-imagem]').nth(19)
  await vigesima.getByRole('button', { name: /^Abrir/ }).first().click()
  await expect(page).toHaveURL(/visualizar\/119/)
  await page.getByRole('button', { name: /Voltar para pesquisa/ }).click()
  await expect(page.locator('[data-cartao-imagem]')).toHaveCount(24, { timeout: 30_000 })
  await expect(page.getByRole('button', { name: /Ver 2\b/ })).toBeVisible()
  await expect(caixa(page, 20)).toBeChecked()
  await expect(vigesima).toBeInViewport({ ratio: 0.9 })
  await foto(page, 'rdx-321-de-volta')
})

// RDX-340, teste da v226: os outros dois jeitos de voltar perdiam tudo
for (const [como, voltar] of [
  ['"Voltar" do topo', (page: Page) => page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('button', { name: 'Voltar' }).click()],
  ['voltar do navegador', (page: Page) => page.goBack()],
] as const) {
  test(`${como}: devolve os resultados, a seleção e o lugar, mesmo depois de ver outros casos`, async ({ page }) => {
    await page.setViewportSize({ width: 1278, height: 808 })
    await pesquisar(page)
    for (const n of [1, 20]) await caixa(page, n).press('Space')
    const cartao = (k: number) => page.locator('[data-cartao-imagem]').nth(k - 1)
    await cartao(18).getByRole('button', { name: /^Abrir/ }).first().click()
    await expect(page).toHaveURL(/visualizar\/117/)
    for (const id of [118, 119]) {
      await page.getByRole('button', { name: /[Pp]róxim[ao]/ }).first().click()
      await expect(page).toHaveURL(new RegExp(`visualizar/${id}`))
    }
    await voltar(page)
    await expect(page).toHaveURL(/pesquisa/)
    await expect(page.locator('[data-cartao-imagem]')).toHaveCount(24, { timeout: 30_000 })
    await expect(page.getByRole('button', { name: /Ver 2\b/ })).toBeVisible()
    await expect(caixa(page, 20)).toBeChecked()
    await expect(cartao(20)).toBeInViewport({ ratio: 0.9 })
    // avancar e voltar de novo: a mesma lista
    await page.goForward()
    await expect(page).toHaveURL(/visualizar\/119/)
    await voltar(page)
    await expect(page.locator('[data-cartao-imagem]')).toHaveCount(24, { timeout: 30_000 })
    await expect(page.getByRole('button', { name: /Ver 2\b/ })).toBeVisible()
  })
}

test('entrar por um link que pede login: o "Voltar" do topo vai ao Início, e não à tela de login', async ({ page }) => {
  await page.route('**/auth/login', (r) => responder(r, { perfil: 'curador' }))
  await page.route('**/saved-images/', (r) => responder(r, { itens: [] }))
  await page.goto('/login?volta=/minhas-imagens')
  await page.getByLabel(/[Ee]-?mail/).first().fill('curador@exemplo.test')
  await page.locator('input[type=password]').fill('senha-de-ensaio')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/minhas-imagens$/, { timeout: 30_000 })
  await page.getByRole('navigation', { name: 'Trilha de navegação' }).getByRole('button', { name: 'Voltar' }).click()
  await expect(page).toHaveURL(/banco-imagens/)
})
