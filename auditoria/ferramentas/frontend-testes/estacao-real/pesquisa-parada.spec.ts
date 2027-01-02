// RDX-368, teste do Luciano na v228: com a barra de rolagem do Windows, que ocupa lugar, a grade da Pesquisa
// alternava sozinha entre 5 e 4 colunas, e o clique abria a imagem vizinha.
import { expect, test } from '@playwright/test'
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
const IMAGENS = Array.from({ length: 10 }, (_, i) => ({
  curation_id: 100 + i, orthanc_reference_id: i + 1, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: `Imagem sintética ${i + 1}.`,
  study_instance_uid: '1.2.3', marcacoes: [], dentes: [36], alteracoes_observadas: [],
}))

for (const menu of ['aberto', 'fechado']) test(`com o menu ${menu}, a grade fica parada em toda altura de janela, e o clique abre a imagem clicada`, async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1046, height: 661 })
  await page.route(/\/search\/?(\?.*)?$/, (r) => responder(r, { total: 10, itens: IMAGENS }))
  await page.route('**/search/*/series', (r) => responder(r, { series: [] }))
  await page.goto('/pesquisa')
  await page.getByRole('button', { name: /Pesquisar$/ }).click()
  await expect(page.locator('[data-cartao-imagem]')).toHaveCount(10, { timeout: 60_000 })
  if (menu === 'fechado') await page.locator('.coluna-nav button, aside button').first().click()
  await page.getByRole('checkbox', { name: /(#|n°)1$/ }).press('Space')
  // a pagina um pouco mais alta que a conta da grade, como no computador do teste: e o que dispara o vaivem
  await page.addStyleTag({ content: 'main { padding-bottom: 18px !important }' })
  const tremem: string[] = []
  let comBarra = 0
  for (let height = 590; height <= 700; height += height < 630 ? 20 : 1) {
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
  expect(tremem).toEqual([])
  await page.setViewportSize({ width: 1046, height: menu === 'aberto' ? 641 : 678 })
  await page.waitForTimeout(300)
  await foto(page, `rdx-368-menu-${menu}`)
  expect(await page.locator('[data-cartao-imagem]').evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().x))).size)).toBe(5)
  const setima = (await page.locator('[data-cartao-imagem]').nth(6).boundingBox())!
  await page.mouse.click(setima.x + setima.width / 2, setima.y + setima.height / 3)
  await expect(page).toHaveURL(/visualizar\/106/)
  // fora da Pesquisa, as outras telas continuam como eram
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('scrollbar-gutter'))).toBe('')
})
