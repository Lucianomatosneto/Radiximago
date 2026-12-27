// RDX-174: a porcentagem do controle e o que se ve, antes e depois de a secao da estrutura
// chegar do servidor. Antes, as duas se somavam, e a do servidor tinha 59% fixos.
import { expect, test, type Page } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CORTE_DA_ESFERA, LADO, png, type P2d } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })

/** a cor na tela, no ponto dado */
async function corEm(page: Page, x: number, y: number): Promise<number[]> {
  const imagem = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64')
  return page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }, imagem)
}

const daCor = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const mistura = (fundo: number[], hex: string, parte: number) => fundo.map((v, i) => v * (1 - parte) + daCor(hex)[i] * parte)
const PLANOS = ['axial', 'sagital', 'coronal'] as const

/** um ponto da esfera em cada plano, fora das linhas de referencia */
async function preparar(page: Page) {
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  const pontos = {} as Record<P2d, [number, number]>
  for (const p of PLANOS) {
    const e = (await medir(page, p, 'esfera'))!
    const q = (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!
    pontos[p] = [q.x + e.x + 12, q.y + e.y + 12]
  }
  const fora = (await page.locator('[data-plano="tresD"]').boundingBox())! // o circulo do pincel sai da frente
  return { pontos, pintar: async (p: P2d) => {
    await page.mouse.move(...pontos[p])
    await page.mouse.down()
    await page.mouse.up()
    await page.mouse.move(fora.x + 20, fora.y + fora.height - 20)
  } }
}
const conferir = async (page: Page, ponto: [number, number], cor: number[], quando: string) => (await corEm(page, ...ponto)).forEach((v, i) => expect(Math.abs(v - cor[i]), `${quando}: ${v} e ${cor[i]}`).toBeLessThanOrEqual(3))
const tamanho = (page: Page, n: number) => page.locator('input[type="range"][min="2"][max="150"]').fill(String(n))

test('10% são 10%, durante e depois de pintar, nos três planos; H esconde; com 0% o meio fica limpo', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  let liberar = () => {}
  const espera = new Promise<void>((ok) => { liberar = ok })
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', async (r) => {
    await espera
    return responder(r, png(LADO, LADO, daCor(guardadas[0].cor)))
  })
  const { pontos, pintar } = await preparar(page)
  await tamanho(page, 20)
  const controle = page.getByRole('slider', { name: /^Opacidade da pintura/ })
  await controle.fill('10')
  const limpo = {} as Record<P2d, number[]>
  for (const p of PLANOS) limpo[p] = await corEm(page, ...pontos[p])
  for (const [n, p] of PLANOS.entries()) {
    await pintar(p)
    await expect.poll(() => guardadas.length).toBe(n + 1)
  }
  const todos = async (parte: number, quando: string) => { for (const p of PLANOS) await conferir(page, pontos[p], mistura(limpo[p], guardadas[0].cor, parte), `${p}, ${quando}`) }
  await todos(0.1, 'antes da seção')
  liberar()
  await expect(page.locator('[data-camada-pintura] [data-secao]')).toHaveCount(3)
  await page.waitForTimeout(300)
  await todos(0.1, 'depois da seção')
  await foto(page, 'rdx-174-dez-por-cento')
  await page.keyboard.down('h')
  await todos(0, 'com H apertado')
  await page.keyboard.up('h')
  await todos(0.1, 'ao soltar H')
  for (const [n, parte] of [['0', 0], ['100', 1]] as const) {
    await controle.fill(n)
    await page.waitForTimeout(300)
    await todos(parte, `${n}%`)
  }
})

test('duas estruturas sobrepostas: o traço da que está por baixo aparece', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  const { pontos, pintar } = await preparar(page) // "Dente", criado antes: fica por baixo
  await tamanho(page, 6)
  await pintar('axial')
  await expect.poll(() => guardadas.length).toBe(1)
  await page.getByRole('combobox', { name: 'Tipo' }).selectOption('canal')
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await tamanho(page, 40)
  await pintar('axial')
  await expect.poll(() => guardadas.length).toBe(2)
  const [x, y] = pontos.axial
  const aoLado: [number, number] = [x + 12, y] // so o canal
  const antes = await corEm(page, ...aoLado)
  await page.keyboard.press('1') // volta ao dente
  await tamanho(page, 40)
  await pintar('axial')
  await expect.poll(async () => (await corEm(page, ...aoLado)).reduce((s, v, i) => s + Math.abs(v - antes[i]), 0)).toBeGreaterThan(20)
})
