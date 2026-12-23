// RDX-029: a conta das sementes (GrowCut) roda fora da tela. Navegador de
// verdade, com a politica de seguranca (CSP) das telas compiladas: o ajudante
// precisa carregar, a tela precisa responder durante a conta e o resultado
// precisa ser o mesmo da conta feita na propria tela.
import { expect, test, type Page, type Route } from '@playwright/test'

import { CALIBRADO } from './apoio'

test.use({ actionTimeout: 60_000 })
const LADO = 1024
const SEG = { id: 7, curation_id: 101, nome: 'Dente 36', dente: 36, cor: '#56b4e9', largura: LADO, altura: LADO, atualizado_em: null }

/** radiografia sintetica: fundo claro com ruido suave e um disco escuro grande */
const desenhar = (page: Page) =>
  page.evaluate((lado) => {
    const c = Object.assign(document.createElement('canvas'), { width: lado, height: lado })
    const x = c.getContext('2d')!
    const img = x.createImageData(lado, lado)
    for (let j = 0; j < lado; j += 1) for (let i = 0; i < lado; i += 1) {
      const dentro = Math.hypot(i - lado / 2, j - lado / 2) < lado * 0.3
      const v = (dentro ? 70 : 190) + ((i * 7 + j * 13) % 11)
      img.data.set([v, v, v, 255], (j * lado + i) * 4)
    }
    x.putImageData(img, 0, 0)
    return c.toDataURL('image/png').split(',')[1]
  }, LADO)

/** cresce as sementes; devolve a mascara gravada, a maior parada da tela e quanto a conta levou (ms) */
async function crescer(page: Page, comAjudante: boolean) {
  let mascara = ''
  if (!comAjudante) await page.addInitScript(() => { delete (window as unknown as { Worker?: unknown }).Worker })
  await page.goto('/login') // so para ter uma pagina onde desenhar
  const png = Buffer.from(await desenhar(page), 'base64')
  // a estrutura comeca sem pintura
  const vazia = await page.evaluate((lado) => Object.assign(document.createElement('canvas'), { width: lado, height: lado }).toDataURL('image/png'), LADO)
  const responder = (r: Route, corpo: unknown) => {
    const origem = r.request().headers().origin ?? 'http://127.0.0.1:3790'
    return r.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': origem, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, PATCH, OPTIONS' },
      ...(Buffer.isBuffer(corpo) ? { contentType: 'image/png', body: corpo } : { contentType: 'application/json', body: JSON.stringify(corpo) }),
    })
  }
  await page.route('**/saved-images/', (r) => responder(r, { itens: [{ curation_id: 101, tipo_radiografia: 'periapical', achado_principal: 'carie', descricao_didatica: 'Imagem sintética.', salvo_em: '2026-11-01T10:00:00Z', viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=${CALIBRADO}`, marcacoes: [], dentes: [36] }] }))
  await page.route('**/search/101/preview**', (r) => responder(r, png))
  await page.route('**/segmentacoes-pessoais/ficha/101', (r) => responder(r, { itens: [{ ...SEG, mascara: vazia }] }))
  await page.route('**/segmentacoes-pessoais/7', (r) => {
    if (r.request().method() === 'PATCH') mascara = (r.request().postDataJSON() as { mascara: string }).mascara
    return responder(r, { ...SEG, atualizado_em: '2026-12-23T00:00:00Z' })
  })
  await page.goto('/minhas-imagens')
  // pelo teclado: com o mouse em cima, o cartao cresce e a caixa muda de lugar no meio do clique
  await page.getByRole('checkbox', { name: 'Selecionar imagem #1' }).press('Space')
  await page.getByRole('button', { name: /▶/ }).click()
  await page.getByRole('button', { name: 'Pintar estruturas' }).click()
  const camada = page.locator('[data-pintura]')
  await expect(page.getByText(/pixels pintados/)).toBeVisible()
  await page.getByRole('button', { name: /^Sementes/ }).click()
  const r = (await camada.boundingBox())!
  const marcar = async (x: number, y: number) => page.mouse.click(r.x + r.width / 2 + x * r.height, r.y + r.height / 2 + y * r.height)
  await marcar(0, 0)
  await page.getByRole('button', { name: '● Fora' }).click()
  for (const [x, y] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) await marcar(x, y)
  await expect(page.getByText('5 semente(s)')).toBeVisible()
  // um relogio na pagina: se ela para, o intervalo entre duas batidas cresce
  await page.evaluate(() => {
    const m = Object.assign(window, { parada: 0, avisou: false })
    let antes = performance.now()
    setInterval(() => {
      const agora = performance.now()
      m.parada = Math.max(m.parada, agora - antes)
      antes = agora
      if (document.body.textContent?.includes('Processando…')) m.avisou = true
    }, 20)
  })
  const inicio = Date.now()
  await page.getByRole('button', { name: /^Crescer/ }).click()
  await expect.poll(() => mascara, { timeout: 120_000 }).not.toBe('')
  const levou = Date.now() - inicio
  const { parada, avisou } = await page.evaluate(() => { const m = window as unknown as { parada: number; avisou: boolean }; return { parada: m.parada, avisou: m.avisou } })
  console.log(`sementes ${comAjudante ? 'em segundo plano' : 'na tela'}: levou ${levou} ms, maior parada da tela ${Math.round(parada)} ms`)
  return { mascara, parada, avisou }
}

test('sementes: a tela responde durante a conta, e o resultado é o mesmo da conta na tela', async ({ page, context }) => {
  const erros: string[] = []
  page.on('console', (m) => { if (/Content Security Policy|worker/i.test(m.text())) erros.push(m.text()) })
  let ajudantes = 0
  page.on('worker', (w) => { if (/_next\/static/.test(w.url())) ajudantes += 1 })
  const novo = await crescer(page, true)
  expect(erros).toEqual([])
  expect(ajudantes).toBeGreaterThan(0)
  expect(novo.avisou).toBe(true)
  const antigo = await crescer(await context.newPage(), false)
  expect(novo.mascara).toBe(antigo.mascara)
  // a mesma maquina, a mesma conta: antes a tela parava a conta inteira
  expect(novo.parada).toBeLessThan(antigo.parada / 2)
})
