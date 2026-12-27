// RDX-180: quem passa o corte ve a tinta junto com a imagem, e nao depois de a rede responder.
import { expect, test } from '@playwright/test'
import { responder } from './simular'
import { abrirEstacao, LADO, png, TAMANHO, type P2d } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })
const REDE_MS = 700 // cada resposta, com o exame ainda baixando
const espera = () => new Promise((ok) => setTimeout(ok, REDE_MS))

test('a pintura do corte seguinte já está na tela, com o servidor lento', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  const antigo = !!process.env.RDX180_ANTES // para medir como era
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', async (r) => {
    await espera()
    const q = new URL(r.request().url()).searchParams
    const [corte, n] = [Number(q.get('corte')), Number(q.get('vizinhos') ?? 0)]
    const imagem = png(...TAMANHO[q.get('plano') as P2d], [230, 159, 0])
    if (antigo || !n) return responder(r, imagem)
    return responder(r, { cortes: Array.from({ length: 2 * n + 1 }, (_, i) => ({ corte: corte - n + i, png: imagem.toString('base64') })) })
  })
  await page.route('**/reconstrucao/55/plano.png**', async (r) => { await espera(); return responder(r, png(...TAMANHO[new URL(r.request().url()).searchParams.get('plano') as P2d])) })
  await page.getByRole('button', { name: 'Segmentar', exact: true }).click()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  const camada = page.locator('[data-quadro-pintura="axial"]')
  await expect(camada.locator('[data-camada-pintura]')).toBeVisible()
  const b = (await camada.boundingBox())!
  await expect(async () => {
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + 10, b.y + b.height / 2, { steps: 3 })
    await page.mouse.up()
    expect(guardadas.length).toBe(1)
  }).toPass()
  const secao = camada.locator('[data-camada-pintura] [data-secao]')
  await expect(secao).toHaveCount(1)
  await page.waitForTimeout(3 * REDE_MS)
  const tempos: number[] = []
  for (let vez = 0; vez < 4; vez += 1) {
    const ms = await page.evaluate(async () => {
      const quadro = document.querySelector('[data-quadro-pintura="axial"]')!
      const antes = quadro.querySelector('[data-camada-pintura]')
      const t0 = performance.now()
      quadro.parentElement!.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }))
      for (;;) {
        await new Promise((ok) => requestAnimationFrame(ok))
        const agora = quadro.querySelector('[data-camada-pintura]')
        if (agora && agora !== antes && agora.querySelector('[data-secao]')) return performance.now() - t0
        if (performance.now() - t0 > 20_000) return -1
      }
    })
    tempos.push(Math.round(ms))
    await page.waitForTimeout(4 * REDE_MS)
  }
  console.log(`troca de corte: ${tempos.join(', ')} ms`)
  if (antigo) return
  for (const ms of tempos) {
    expect(ms).toBeGreaterThan(0)
    expect(ms).toBeLessThan(REDE_MS) // sem esperar nenhuma resposta
  }
  expect(LADO).toBe(120)
})
