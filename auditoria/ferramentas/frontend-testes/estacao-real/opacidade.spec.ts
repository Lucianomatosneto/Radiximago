// RDX-174: a porcentagem do controle e o que se ve, antes e depois de a secao da estrutura
// chegar do servidor. Antes, as duas se somavam, e a do servidor tinha 59% fixos.
import { expect, test, type Page } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CORTE_DA_ESFERA, LADO, png } from './apoio-pintura'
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

test('10% são 10%, durante e depois de pintar; H esconde; com 0% o meio fica limpo', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  const daCor = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  let liberar = () => {}
  const espera = new Promise<void>((ok) => { liberar = ok })
  let secoes = 0
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', async (r) => {
    await espera
    secoes += 1
    return responder(r, png(LADO, LADO, daCor(guardadas[0].cor)))
  })
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await irParaCorte(page, 'axial', CORTE_DA_ESFERA)
  await expect(page.locator(`[data-quadro-pintura="axial"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.locator('input[type="range"][min="2"][max="150"]').fill('20')
  const controle = page.getByRole('slider', { name: /^Opacidade da pintura/ })
  await controle.fill('10')
  const e = (await medir(page, 'axial', 'esfera'))!
  const q = (await page.locator('[data-plano="axial"] canvas').first().boundingBox())!
  // fora do centro: ali passam as linhas de referencia
  const [x, y] = [q.x + e.x + 12, q.y + e.y + 12]
  const limpo = await corEm(page, x, y)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.up()
  await page.mouse.move(q.x + 5, q.y + q.height - 5) // tira o circulo do pincel da frente
  await expect.poll(() => guardadas.length).toBe(1)
  const esperada = limpo.map((v, i) => v * 0.9 + daCor(guardadas[0].cor)[i] * 0.1)
  const conferir = async (cor: number[], quando: string) => (await corEm(page, x, y)).forEach((v, i) => expect(Math.abs(v - cor[i]), `${quando}: ${v} e ${cor[i]}`).toBeLessThanOrEqual(3))
  await conferir(esperada, 'antes da seção')
  liberar()
  await expect.poll(() => secoes).toBeGreaterThan(0)
  await expect(page.locator('[data-camada-pintura="axial"] [data-secao]')).toHaveCount(1)
  await page.waitForTimeout(300)
  await conferir(esperada, 'depois da seção')
  await foto(page, 'rdx-174-dez-por-cento')
  await page.keyboard.down('h')
  await conferir(limpo, 'com H apertado')
  await page.keyboard.up('h')
  await conferir(esperada, 'ao soltar H')
  await controle.fill('0')
  await page.waitForTimeout(300)
  await conferir(limpo, 'com 0%')
  await controle.fill('100')
  await page.waitForTimeout(300)
  await conferir(daCor(guardadas[0].cor), 'com 100%')
})
