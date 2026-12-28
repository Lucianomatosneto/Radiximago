// RDX-180: quem passa o corte ve a tinta junto com a imagem, e nao depois de a rede responder.
import { expect, test } from '@playwright/test'
import { foto, irParaCorte } from './apoio'
import { responder } from './simular'
import { abrirEstacao, png, TAMANHO, type P2d } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })

test('a pintura do corte seguinte já está na tela, sem esperar nenhuma resposta do servidor', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  // sem relogio: a maquina do GitHub e lenta. As respostas ficam presas, e a tinta tem de aparecer assim mesmo
  let soltar = () => {}
  let presas: Promise<void> | null = null
  let respondidas = 0
  const prender = () => { presas = new Promise((ok) => { soltar = () => { presas = null; ok() } }) }
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', async (r) => {
    await presas
    const q = new URL(r.request().url()).searchParams
    const [corte, n] = [Number(q.get('corte')), Number(q.get('vizinhos') ?? 0)]
    const imagem = png(...TAMANHO[q.get('plano') as P2d], [230, 159, 0])
    if (n) await responder(r, { cortes: Array.from({ length: 2 * n + 1 }, (_, i) => ({ corte: corte - n + i, png: imagem.toString('base64') })) })
    else await responder(r, imagem)
    respondidas += 1
  })
  await page.route('**/reconstrucao/55/plano.png**', async (r) => { await presas; await responder(r, png(...TAMANHO[new URL(r.request().url()).searchParams.get('plano') as P2d])); respondidas += 1 })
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
  /** a secao deste corte (e as dos lados) chegou: o proximo corte pode abrir com ela */
  const parado = async () => { for (let antes = -1; antes !== respondidas;) { antes = respondidas; await page.waitForTimeout(1500) } }
  await parado()
  for (let vez = 0; vez < 4; vez += 1) {
    const corte = await camada.getAttribute('data-corte')
    prender()
    const antes = respondidas
    await page.mouse.wheel(0, 100)
    await expect.poll(async () => { const c = await camada.getAttribute('data-corte'); return c !== null && c !== corte }).toBe(true)
    await expect(secao).toHaveCount(1)
    expect(respondidas).toBe(antes)
    soltar()
    await parado()
  }
})

// RDX-209, teste do Luciano na v212: pular do corte 137 para o 150 mostrava a imagem sem tinta por 0,7 a 3 s
test('pular para um corte distante já pintado: a tinta aparece antes de o servidor responder', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (const p of ['axial', 'sagital', 'coronal'] as const) await irParaCorte(page, p, 41)
  await page.getByRole('button', { name: 'Segmentar', exact: true }).click()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  const camada = page.locator('[data-quadro-pintura="axial"]')
  await expect(camada.locator('[data-camada-pintura]')).toBeVisible()
  const b = (await camada.boundingBox())!
  await expect(async () => {
    await page.mouse.move(b.x + b.width / 3, b.y + b.height / 3)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 3 + 30, b.y + b.height / 3, { steps: 3 })
    await page.mouse.up()
    expect(guardadas.length).toBe(1)
  }).toPass()
  // o mesmo desenho, bem longe dali, como o dente rapido deixa
  guardadas.push({ ...guardadas[0], id: 50, corte: guardadas[0].corte + 20 })
  await irParaCorte(page, 'axial', 42) // a lista do exame e relida
  await page.waitForTimeout(1500)
  let soltar = () => {}
  const presas = new Promise<void>((ok) => { soltar = ok })
  for (const url of ['**/segmentacoes/ficha/101/estrutura-reslice**', '**/segmentacoes-pessoais/**']) await page.route(url, async (r) => { await presas; await r.fallback() })
  await irParaCorte(page, 'axial', 61)
  const tinta = camada.locator('[data-previa-da-tinta]')
  await expect(tinta).toBeVisible()
  await foto(page, 'rdx-209-tinta-na-hora')
  // num corte sem pintura feita nele, ela avisa enquanto espera
  await irParaCorte(page, 'axial', 70)
  await expect(camada.getByText('Carregando a pintura…')).toBeVisible()
  await foto(page, 'rdx-209-aviso')
  soltar()
  await expect(page.getByText('Carregando a pintura…')).toHaveCount(0)
  await irParaCorte(page, 'axial', 61)
  await expect(tinta).toHaveCount(0) // agora e o desenho deste corte
  await expect(camada.locator('[data-camada-pintura] canvas')).toBeVisible()
})
