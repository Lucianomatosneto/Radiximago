// RDX-147: ao rolar a pagina, a barra de ferramentas da grade cobria a barra do topo, com
// "Ajuda" e o menu do usuario. Navegador de verdade: o jsdom nao calcula posicoes.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

const IMAGENS = Array.from({ length: 60 }, (_, i) => ({
  curation_id: 100 + i, numero: 100 + i, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: `Imagem sintética ${i + 1}.`,
  salvo_em: '2026-11-01T10:00:00Z', viewer_url: 'http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.2.3', marcacoes: [], dentes: [36],
}))

const TELAS: Array<[string, (page: Page) => Promise<void>]> = [
  ['Minhas imagens', async (page) => {
    await page.route('**/saved-images/', (r) => responder(r, { itens: IMAGENS }))
    await page.goto('/minhas-imagens')
  }],
  ['Compartilhadas comigo', async (page) => {
    await page.route('**/shares/recebidas', (r) => responder(r, { itens: IMAGENS.map((x, i) => ({
      ...x, id: i + 1, remetente_nome: "Pessoa Teste", mensagem: null, compartilhado_em: "2026-11-01T10:00:00Z", novo: false, quantidade_anotacoes: 0 })) }))
    await page.goto('/compartilhadas-comigo')
  }],
  ['Pesquisa', async (page) => {
    await page.route(/\/search\/?(\?.*)?$/, (r) => responder(r, { total: 60, itens: IMAGENS, resultados: IMAGENS }))
    await page.goto('/pesquisa')
    await page.getByRole('button', { name: /Pesquisar$/ }).click()
  }],
  ['Triagem', async (page) => {
    await page.route('**/curation/pending?*', (r) => responder(r, { itens: IMAGENS.map((x, i) => ({
      ...x, id: i + 1, orthanc_reference_id: i + 1 })), total_pendentes: 60, por_tipo: { periapical: 60 } }))
    await page.goto('/curadoria/triagem?tipo=periapical')
    await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(60)
  }],
]

for (const [width, height] of [[1278, 808], [820, 1100], [390, 800]]) {
  for (const [tela, abrir] of TELAS) {
    test(`${tela}, ${width} de largura: a barra de ferramentas para embaixo da barra do topo`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await abrir(page)
      const barra = page.locator('[data-barra-grade]').first()
      await expect(barra).toBeVisible()
      const inicio = (await barra.boundingBox())!.y
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), inicio + 300)
      const topo = page.locator('.barra-topo')
      await expect.poll(async () => {
        const [t, b] = [(await topo.boundingBox())!, (await barra.boundingBox())!]
        return Math.round(b.y - (t.y + t.height))
      }, { message: 'a barra fica encostada embaixo da do topo' }).toBe(0)
      if (tela !== 'Triagem') await expect(barra, 'presa, ela ganha sombra').toHaveClass(/shadow-/)
      await foto(page, `rdx-147-${tela.split(' ')[0].toLowerCase()}-${width}`)
      // o menu do usuario recebe o clique e abre por cima da barra de ferramentas
      await topo.getByRole('button', { name: /Ajuda/ }).click({ trial: true, timeout: 20_000 })
      await topo.locator('button[aria-controls="menu-usuario"]').click()
      const sair = page.getByRole('menuitem').last()
      await sair.click({ trial: true, timeout: 20_000 })
    })
  }
}

test('com um cartão ampliado e a página rolada, os botões da barra continuam recebendo o clique', async ({ page }) => {
  await page.setViewportSize({ width: 1278, height: 808 })
  await TELAS[2][1](page)
  const barra = page.locator('[data-barra-grade]').first()
  await expect(barra).toBeVisible()
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }))
  // a lupa de um cartao da metade de baixo da janela
  const lupas = page.getByRole('button', { name: /[Aa]mpliar/ })
  const n = await lupas.count()
  let escolhida = -1
  for (let i = 0; i < n && escolhida < 0; i++) {
    const c = await lupas.nth(i).boundingBox()
    if (c && c.y > 450 && c.y < 760 && c.x < 700) escolhida = i
  }
  expect(escolhida).toBeGreaterThanOrEqual(0)
  await lupas.nth(escolhida).click()
  const ampliado = page.locator('.z-30.shadow-2xl')
  await expect(ampliado).toBeVisible()
  // rola ate o cartao chegar embaixo da barra
  await expect.poll(async () => {
    await page.evaluate(() => window.scrollBy({ top: 40, behavior: 'instant' }))
    const [a, b] = [(await ampliado.boundingBox())!, (await barra.boundingBox())!]
    return a.y < b.y + 5 && a.y + a.height > b.y + b.height
  }).toBe(true)
  const tapados = await barra.evaluate((el) => [...el.querySelectorAll('button')].filter((botao) => {
    const c = botao.getBoundingClientRect()
    if (!c.width) return false
    const emCima = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)
    return !(emCima && el.contains(emCima))
  }).map((botao) => botao.textContent))
  expect(tapados).toEqual([])
})
