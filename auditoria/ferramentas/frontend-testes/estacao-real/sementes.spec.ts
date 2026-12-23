// RDX-029: a conta das sementes (GrowCut) roda fora da tela. Navegador de
// verdade, com a politica de seguranca (CSP) das telas compiladas: o ajudante
// precisa carregar, a tela precisa responder durante a conta e o resultado
// precisa ser o mesmo da conta feita na propria tela.
import { expect, test, type Page } from '@playwright/test'

import { CALIBRADO } from './apoio'
import { abrirImagemSalva, responder } from './simular'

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

/** cresce as sementes; devolve a mascara gravada e as maiores paradas da tela (ms): durante o aviso, e no total */
async function crescer(page: Page, comAjudante: boolean) {
  let mascara = ''
  await page.addInitScript(() => {
    const m = Object.assign(window, { gravarPng: 0 })
    const original = HTMLCanvasElement.prototype.toDataURL
    HTMLCanvasElement.prototype.toDataURL = function (...a) {
      const inicio = performance.now()
      const png = original.apply(this, a)
      m.gravarPng = Math.max(m.gravarPng, performance.now() - inicio)
      return png
    }
  })
  if (!comAjudante) await page.addInitScript(() => { delete (window as unknown as { Worker?: unknown }).Worker })
  await page.goto('/login') // so para ter uma pagina onde desenhar
  const png = Buffer.from(await desenhar(page), 'base64')
  // a estrutura comeca sem pintura
  const vazia = await page.evaluate((lado) => Object.assign(document.createElement('canvas'), { width: lado, height: lado }).toDataURL('image/png'), LADO)
  await page.route('**/search/101/preview**', (r) => responder(r, png))
  await page.route('**/segmentacoes-pessoais/ficha/101', (r) => responder(r, { itens: [{ ...SEG, mascara: vazia }] }))
  await page.route('**/segmentacoes-pessoais/7', (r) => {
    if (r.request().method() === 'PATCH') mascara = (r.request().postDataJSON() as { mascara: string }).mascara
    return responder(r, { ...SEG, atualizado_em: '2026-12-23T00:00:00Z' })
  })
  await abrirImagemSalva(page, CALIBRADO)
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
    const m = Object.assign(window, { parada: 0, naConta: 0, avisou: false, gravarPng: 0 })
    let antes = performance.now()
    let avisava = false
    setInterval(() => {
      const agora = performance.now()
      m.parada = Math.max(m.parada, agora - antes)
      // so no aviso: os textos da tela tambem vem embutidos na pagina
      const avisa = Array.from(document.querySelectorAll('[role="status"]')).some((e) => e.textContent?.includes('Processando…'))
      if (avisa) m.avisou = true
      if (avisa && avisava) m.naConta = Math.max(m.naConta, agora - antes)
      avisava = avisa
      antes = agora
    }, 20)
  })
  const inicio = Date.now()
  await page.getByRole('button', { name: /^Crescer/ }).click()
  await expect.poll(() => mascara, { timeout: 120_000 }).not.toBe('')
  const levou = Date.now() - inicio
  const m = await page.evaluate(() => {
    const { parada, naConta, avisou, gravarPng } = window as unknown as { parada: number; naConta: number; avisou: boolean; gravarPng: number }
    return { parada, naConta, avisou, gravarPng }
  })
  console.log(`sementes ${comAjudante ? 'em segundo plano' : 'na tela'}: levou ${levou} ms; maior parada: ${Math.round(m.naConta)} ms na conta, ${Math.round(m.parada)} ms no total; gerar o PNG: ${Math.round(m.gravarPng)} ms`)
  return { mascara, ...m }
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
  // a mesma maquina, a mesma conta: antes a tela parava a conta inteira. O que vem
  // depois da conta (desenhar e gravar) vale para as duas e fica so no registro
  expect(novo.naConta).toBeLessThan(antigo.parada / 2)
})
