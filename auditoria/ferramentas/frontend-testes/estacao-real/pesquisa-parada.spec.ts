// RDX-368, teste do Luciano na v228: com a barra de rolagem do Windows, que ocupa lugar, a grade da Pesquisa
// alternava sozinha entre 5 e 4 colunas, e o clique abria a imagem vizinha.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

// o navegador da bancada esconde a barra; aqui ela aparece e tira 15 pontos da pagina
test.use({
  launchOptions: {
    ...(process.env.PLAYWRIGHT_CHROME_DO_SISTEMA ? { executablePath: process.env.PLAYWRIGHT_CHROME_DO_SISTEMA } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
})
const imagens = (quantas: number) => Array.from({ length: quantas }, (_, i) => ({
  curation_id: 100 + i, orthanc_reference_id: i + 1, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: `Imagem sintética ${i + 1}.`,
  study_instance_uid: '1.2.3', marcacoes: [], dentes: [36], alteracoes_observadas: [],
}))

const salvas = (quantas: number) => imagens(quantas).map((i) => ({ ...i, id: i.curation_id, salvo_em: '2026-11-01T10:00:00Z', compartilhado_em: '2026-11-01T10:00:00Z', recebido_em: '2026-11-01T10:00:00Z', novo: false }))
async function pesquisar(page: Page, quantas = 10) {
  const itens = imagens(quantas)
  await page.route(/\/search\/?(\?.*)?$/, (r) => responder(r, { total: quantas, itens }))
  await page.route('**/search/*/series', (r) => responder(r, { series: [] }))
  await page.goto('/pesquisa')
  await page.getByRole('button', { name: /Pesquisar$/ }).click()
  await expect(page.locator('[data-cartao-imagem]')).toHaveCount(quantas, { timeout: 60_000 })
}
/** muda a altura da janela ponto a ponto; devolve as alturas em que os cartoes mudam de lugar sozinhos */
async function alturasQueTremem(page: Page, de: number, ate: number) {
  // a pagina um pouco mais alta que a conta da grade, como no computador do teste: e o que dispara o vaivem
  await page.addStyleTag({ content: 'main { padding-bottom: 18px !important }' })
  const tremem: string[] = []
  let comBarra = 0
  for (const height of [590, 610, ...Array.from({ length: ate - de + 1 }, (_, i) => de + i)]) {
    await page.setViewportSize({ width: 1046, height })
    const r = await page.evaluate(async () => {
      const visto: string[] = []
      for (let k = 0; k < 16; k += 1) {
        await new Promise((ok) => requestAnimationFrame(ok))
        visto.push([...document.querySelectorAll('[data-cartao-imagem]')].map((e) => { const c = e.getBoundingClientRect(); return [c.x, c.y].map(Math.round).join() }).join(' '))
      }
      return { lugares: new Set(visto.slice(6)).size, barra: document.documentElement.scrollHeight > window.innerHeight && window.innerWidth > document.documentElement.clientWidth }
    })
    if (r.barra) comBarra += 1
    if (r.lugares > 1) tremem.push(String(height))
  }
  expect(comBarra, 'a barra de rolagem tem de ocupar lugar neste teste').toBeGreaterThan(0)
  return tremem
}

for (const menu of ['aberto', 'fechado']) test(`com o menu ${menu}, a grade fica parada em toda altura de janela, e o clique abre a imagem clicada`, async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1046, height: 661 })
  await pesquisar(page)
  if (menu === 'fechado') await page.locator('.coluna-nav button, aside button').first().click()
  await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
  expect(await alturasQueTremem(page, 630, 690)).toEqual([])
  await page.setViewportSize({ width: 1046, height: menu === 'aberto' ? 641 : 678 })
  await page.waitForTimeout(300)
  await foto(page, `rdx-368-menu-${menu}`)
  expect(await page.locator('[data-cartao-imagem]').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().x))).size)).toBe(5)
  const setima = (await page.locator('[data-cartao-imagem]').nth(6).boundingBox())!
  await page.mouse.click(setima.x + setima.width / 2, setima.y + setima.height / 3)
  await expect(page).toHaveURL(/visualizar\/106/)
  // fora da Pesquisa, as outras telas continuam como eram
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter)).toBe('auto')
})

// a faixa de alturas em que cada tela treme sem o lugar guardado
for (const [tela, rota, de, ate] of [['/minhas-imagens', '**/saved-images/', 815, 850], ['/compartilhadas-comigo', '**/shares/recebidas', 770, 805]] as const) test(`${tela}: a mesma grade também fica parada`, async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1046, height: 661 })
  await page.route(rota, (r) => responder(r, { itens: salvas(10) }))
  await page.goto(tela)
  await expect(page.locator('[data-cartao-imagem]')).toHaveCount(10, { timeout: 60_000 })
  if (tela === '/minhas-imagens') await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
  expect(await alturasQueTremem(page, de, ate)).toEqual([])
})

// revisao do PR 931: sem a ancora do navegador, a lista descia 406 pontos sob o mouse
for (const [tela, rota, envios] of [['/minhas-imagens', '**/saved-images/', '**/envios/meus'], ['/compartilhadas-comigo', '**/shares/recebidas', '**/envios/recebidas']] as const) test(`${tela}: as enviadas que chegam depois, acima, não empurram a lista sob o mouse`, async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await page.route(rota, (r) => responder(r, { itens: salvas(30) }))
  let chegar = () => {}
  const espera = new Promise<void>((ok) => { chegar = ok })
  await page.route(envios, async (r) => {
    await espera
    await responder(r, { itens: Array.from({ length: 8 }, (_, i) => ({ id: 500 + i, situacao: 'so_para_mim', analista: null, analise_nota: null, devolucao_nota: null, study_instance_uid: null, tipo_radiografia: 'periapical' })) })
  })
  await page.goto(tela)
  await expect(page.locator('[data-cartao-imagem]')).toHaveCount(30, { timeout: 60_000 })
  await page.waitForTimeout(500)
  // rola como a pessoa rola: com a roda do mouse
  await page.mouse.move(640, 500)
  await page.mouse.wheel(0, 400)
  await page.waitForTimeout(500)
  const decima = page.locator('[data-cartao-imagem]').nth(12)
  const [antes, altura] = [(await decima.boundingBox())!.y, await page.evaluate(() => document.documentElement.scrollHeight)]
  chegar()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(altura + 150)
  await page.waitForTimeout(500)
  // o navegador segura a lista; a folga e a da propria ancora, menor que meio cartao
  expect(Math.abs((await decima.boundingBox())!.y - antes)).toBeLessThan(140)
})

test('ao fechar o visualizador, a lista longa volta ao mesmo ponto', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await pesquisar(page, 24)
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.evaluate(() => window.scrollTo(0, 200))
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: /▶/ }).click()
  await expect(page.locator('[data-visualizacao-selecionadas]')).toBeVisible()
  await page.waitForTimeout(300)
  await page.locator('[data-visualizacao-selecionadas]').getByRole('button', { name: 'Fechar' }).first().click()
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => window.scrollY)).toBe(200)
})

test('o que abre por cima da Pesquisa vai até a borda da janela, e a lista volta ao mesmo lugar', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1278, height: 500 })
  await pesquisar(page)
  const larguras = () => page.evaluate(() => [document.querySelector('[data-cobre-a-tela]')!.getBoundingClientRect().right, window.innerWidth])
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.evaluate(() => window.scrollTo(0, 60))
  const antes = await page.evaluate(() => window.scrollY)
  expect(antes).toBeGreaterThan(0)
  await page.getByRole('button', { name: /▶/ }).click()
  await expect(page.locator('[data-visualizacao-selecionadas]')).toBeVisible()
  let [direita, janela] = await larguras()
  expect(direita).toBe(janela)
  await foto(page, 'rdx-368-por-cima')
  await page.locator('[data-visualizacao-selecionadas]').getByRole('button', { name: 'Fechar' }).first().click()
  await expect(page.locator('[data-visualizacao-selecionadas]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(antes)
  // tela cheia, como o visualizador faz sozinho
  await page.getByRole('button', { name: /▶/ }).click()
  await page.locator('[data-visualizacao-selecionadas]').evaluate((e) => e.requestFullscreen())
  await page.waitForTimeout(500);
  [direita, janela] = await larguras()
  expect(direita).toBe(janela)
})
