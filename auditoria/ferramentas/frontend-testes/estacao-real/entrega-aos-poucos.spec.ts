// RDX-135: ao reabrir, com os cortes na memoria, a tomografia vai para a placa de video aos
// poucos, e o 3D so entra depois. Antes iam todos os cortes num desenho so. Aqui se conta
// quantos cortes a pagina entrega em cada quadro da tela.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, GRANDE, foto, irParaCorte, medir, pontosClaros } from './apoio'

interface Entrega { quadros: number[] }
const contarEntregas = (page: Page) => page.addInitScript(() => {
  window.localStorage.setItem('radix-estacao-guia-visto', '1')
  const w = Object.assign(window, { quadros: [] as number[] })
  let aberto = false
  const original = WebGL2RenderingContext.prototype.texSubImage3D
  WebGL2RenderingContext.prototype.texSubImage3D = function (this: WebGL2RenderingContext, ...a: unknown[]) {
    if ((a[7] as number) === 1 && (a[5] as number) > 64) { // um corte do exame
      if (!aberto) { aberto = true; w.quadros.push(0); requestAnimationFrame(() => { aberto = false }) }
      w.quadros[w.quadros.length - 1] += 1
    }
    return (original as (...x: unknown[]) => void).apply(this, a)
  } as never
})
const irPara = (page: Page, url: string) => page.evaluate((e) => (window as unknown as { next: { router: { push: (e: string) => void } } }).next.router.push(e), url)
const comImagem = async (page: Page) => {
  await expect.poll(() => pontosClaros(page, 'tresD'), { timeout: 90_000 }).toBeGreaterThan(300)
  await irParaCorte(page, 'sagital', 41)
  await irParaCorte(page, 'coronal', 41)
  for (const p of ['sagital', 'coronal'] as const) {
    // esfera inteira e redonda: nenhum corte ficou por entregar
    await expect.poll(async () => { const e = await medir(page, p, 'esfera'); return e && Math.abs(e.largura - e.altura) <= 2 }, { message: p, timeout: 30_000 }).toBe(true)
  }
}

test('RDX-135: reabrir entrega os cortes à placa em lotes, todos, e sem repetir', async ({ page }) => {
  await contarEntregas(page)
  await page.goto(`/estacao?estudo=${CALIBRADO}`)
  await comImagem(page)
  const vistos = () => page.evaluate(() => (window as unknown as Entrega).quadros)
  for (let vez = 1; vez <= 2; vez++) {
    await irPara(page, '/sugestoes')
    await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
    await page.evaluate(() => { (window as unknown as Entrega).quadros = [] })
    await irPara(page, `/estacao?estudo=${CALIBRADO}`)
    await comImagem(page)
    const lotes = await vistos()
    expect(Math.max(...lotes), `lotes: ${lotes}`).toBeLessThanOrEqual(16)
    expect(lotes.reduce((s, n) => s + n, 0), `lotes: ${lotes}`).toBe(80)
  }
  await foto(page, 'rdx-135-reaberta')
})

/** 3D parado: duas leituras iguais, com 1,5 s entre elas */
const pontosDo3d = async (page: Page) => {
  let antes = -1
  await expect(async () => {
    const agora = await pontosClaros(page, 'tresD')
    const igual = agora === antes && agora > 300
    antes = agora
    expect(igual).toBe(true)
  }).toPass({ timeout: 120_000, intervals: [1500] })
  return antes
}

test('RDX-135: trocar de aba no meio da entrega não deixa o 3D com pedaços faltando', async ({ page }) => {
  test.setTimeout(300_000)
  await contarEntregas(page)
  // aba escondida: o navegador nao desenha, e a pagina sabe disso
  await page.addInitScript(() => {
    const w = Object.assign(window, { escondida: false, mostrar: () => undefined as void })
    const fila: FrameRequestCallback[] = []
    const pedir = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (f) => { if (!w.escondida) return pedir(f); fila.push(f); return -1 }
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => w.escondida })
    w.mostrar = () => { w.escondida = false; fila.splice(0).forEach((f) => pedir(f)) }
  })
  await page.goto(`/estacao?estudo=${GRANDE}`)
  const inteiro = await pontosDo3d(page)
  await irPara(page, '/sugestoes')
  await expect(page.locator('html[data-topbar][data-largura="limitada"] main')).toBeVisible({ timeout: 60_000 })
  await page.evaluate(() => { (window as unknown as Entrega).quadros = [] })
  await irPara(page, `/estacao?estudo=${GRANDE}`)
  await page.waitForFunction(() => (window as unknown as Entrega).quadros.length >= 1, undefined, { polling: 5, timeout: 60_000 })
  await page.evaluate(() => { (window as unknown as { escondida: boolean }).escondida = true })
  await page.waitForTimeout(25_000)
  const entregues = () => page.evaluate(() => (window as unknown as Entrega).quadros.reduce((s, n) => s + n, 0))
  expect(await entregues(), 'a entrega terminou antes de a aba ser escondida').toBeLessThan(400)
  await page.evaluate(() => (window as unknown as { mostrar: () => void }).mostrar())
  await expect.poll(entregues, { timeout: 60_000 }).toBe(400)
  expect(Math.abs((await pontosDo3d(page)) / inteiro - 1)).toBeLessThan(0.05)
  await foto(page, 'rdx-135-aba-escondida')
})
