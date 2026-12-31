// RDX-065: a pintura salva depressa mesmo com a tomografia ainda baixando.
// A internet e imitada como UMA fila: cada resposta sai depois das que foram pedidas
// antes, no tempo do tamanho dela. E o que acontece quando a conexao do servidor enche.
import { expect, test, type Page, type Route } from '@playwright/test'
import { CALIBRADO } from './apoio'
import { abrirEstacao } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })

// um corte do exame sintetico tem 29 KB e leva 0,4 s: a proporcao de um corte de uns
// 200 KB numa conexao de 4 Mbps. Os 80 cortes levam 32 s.
const [CORTE_MS, RESPOSTA_MS] = [400, 10]

function umaLinhaSo() {
  let livreEm = 0
  return (ms: number) => {
    livreEm = Math.max(livreEm, Date.now()) + ms
    return new Promise((ok) => setTimeout(ok, livreEm - Date.now()))
  }
}

async function abrirComCargaLenta(page: Page) {
  const linha = umaLinhaSo()
  const conta = { cortes: 0, primeiro: 0, ultimo: 0, pedidos: 0 }
  await page.route('**/frames/**', async (r) => {
    conta.pedidos += 1
    conta.primeiro ||= Date.now()
    const resposta = await r.fetch()
    await linha(CORTE_MS)
    conta.cortes += 1
    conta.ultimo = Date.now()
    await r.fulfill({ response: resposta }).catch(() => undefined)
  })
  const guardadas = await abrirEstacao(page, `${CALIBRADO}.1`, false, false)
  await page.route('**/segmentacoes-pessoais/**', async (r: Route) => { await linha(RESPOSTA_MS); await r.fallback() })
  return { conta, guardadas }
}

test('o traco e salvo em ate 3 s com os cortes ainda chegando, e a carga termina', async ({ page }) => {
  const { conta, guardadas } = await abrirComCargaLenta(page)
  await expect.poll(() => conta.cortes, { timeout: 60_000 }).toBeGreaterThan(2)
  await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
  await expect(page.locator('[data-pintura]')).toBeVisible()
  const relogio = async (o: string, fim: () => Promise<unknown>) => {
    const inicio = Date.now()
    await fim()
    const ms = Date.now() - inicio
    console.log(`${o}: ${ms} ms, com ${conta.cortes} de 80 cortes`)
    return ms
  }
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  const criar = await relogio('criar', () => expect.poll(() => guardadas.length, { intervals: [50], timeout: 30_000 }).toBe(1))
  await page.getByRole('button', { name: /^Pincel\s*B$/ }).click()
  const tempos: number[] = []
  for (const dx of [0, 25, 50]) {
    const antes = guardadas[0].mascara
    const b = (await page.locator('[data-pintura]').boundingBox())!
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + dx + 12, b.y + b.height / 2, { steps: 3 })
    await page.mouse.up()
    tempos.push(await relogio('salvar', () => expect.poll(() => guardadas[0].mascara, { intervals: [50], timeout: 30_000 }).not.toBe(antes)))
  }
  // os tempos primeiro: se o salvamento demorar, e isso que a falha tem de dizer
  expect(Math.max(criar, ...tempos)).toBeLessThanOrEqual(3000)
  expect(conta.cortes, 'a carga precisa estar no meio').toBeLessThan(80)
  // quem espera um salvamento nao fica parado depois dele
  await expect.poll(() => conta.cortes, { timeout: 60_000 }).toBeGreaterThanOrEqual(80)
  console.log(`carga: ${conta.ultimo - conta.primeiro} ms`)
  expect(conta.ultimo - conta.primeiro).toBeLessThan(80 * CORTE_MS * 1.25)
})

// RDX-130: na biblioteca, a fila de cortes so anda quando um corte chega. Durante o
// salvamento ha um so a caminho: se ele travar, nada mais a acordava.
test('um corte travado durante o salvamento nao para a carga', async ({ page }) => {
  let modo: 'normal' | 'travar' = 'normal'
  let [aCaminho, travados] = [0, 0]
  const prontos = new Set<string>() // o mesmo corte pode ser pedido duas vezes
  // depois de 20 cortes, a carga espera o "+ Criar": em maquina rapida ela acabava antes dele
  let soltarCarga!: () => void
  const noMeio = new Promise<void>((ok) => { soltarCarga = ok })
  await page.route('**/frames/**', async (r) => {
    if (modo === 'travar' && aCaminho === 0 && travados === 0) { travados = 1; return } // nunca responde
    aCaminho += 1
    const resposta = await r.fetch()
    await new Promise((ok) => setTimeout(ok, 150))
    if (prontos.size >= 20) await noMeio
    aCaminho -= 1
    prontos.add(r.request().url())
    await r.fulfill({ response: resposta }).catch(() => undefined)
  })
  const guardadas = await abrirEstacao(page, `${CALIBRADO}.1`, false, false)
  await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
  await expect(page.locator('[data-pintura]')).toBeVisible()
  // a criacao so termina depois de o unico corte a caminho travar
  let liberar!: () => void
  const presa = new Promise<void>((ok) => { liberar = ok })
  await page.route('**/segmentacoes-pessoais/**', async (r) => {
    if (r.request().method() === 'POST') { modo = 'travar'; soltarCarga(); await presa }
    await r.fallback()
  })
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await expect.poll(() => travados, { timeout: 30_000 }).toBe(1)
  const parados = prontos.size
  expect(parados, 'a carga precisa estar no meio').toBeLessThan(70)
  await page.waitForTimeout(1500)
  expect(prontos.size, 'com um so por vez, e ele travado, nada anda').toBe(parados)
  liberar()
  await expect.poll(() => guardadas.length).toBe(1)
  await expect.poll(() => prontos.size, { timeout: 30_000 }).toBeGreaterThanOrEqual(79)
})

test('RDX-263: o 3D só diz que o corte do meio está na tela quando ele está', async ({ page }) => {
  // o corte do meio (41) fica preso, enquanto os outros chegam; o 2 segura o fim da carga
  const porta = () => { let abrir = () => {}; const aberta = new Promise<void>((ok) => { abrir = ok }); return { abrir, aberta } }
  const presos: Record<string, ReturnType<typeof porta>> = { 41: porta(), 2: porta() }
  await page.route('**/frames/**', async (r) => {
    const resposta = await r.fetch()
    await presos[/\.(\d+)\/frames\//.exec(r.request().url())![1]]?.aberta
    await r.fulfill({ response: resposta }).catch(() => undefined)
  })
  await abrirEstacao(page, `${CALIBRADO}.1`, false, false)
  const aviso = page.locator('[data-plano="tresD"]').getByRole('status')
  const naPrevia = () => page.getByTestId('previa-corte-2d').locator('canvas').evaluateAll(([c]) => {
    if (!c) return 0
    const copia = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }).getContext('2d')!
    copia.drawImage(c as HTMLCanvasElement, 0, 0, 60, 60)
    return copia.getImageData(0, 0, 60, 60).data.filter((v, i) => i % 4 === 0 && v > 60).length
  })
  await expect(aviso).toHaveText(/^Carregando o volume… 9[78]%$/)
  expect(await naPrevia()).toBe(0)
  presos[41].abrir()
  await expect(aviso).toHaveText(/O corte do meio já está na tela\.$/)
  await expect.poll(naPrevia).toBeGreaterThan(20)
  presos[2].abrir()
  await expect(page.getByTestId('previa-corte-2d')).toHaveCount(0)
})

test('RDX-263: o corte do meio falha: o 3D não diz que ele está na tela', async ({ page }) => {
  let soltar = () => {}
  const espera = new Promise<void>((ok) => { soltar = ok })
  await page.route('**/frames/**', async (r) => {
    const corte = /\.(\d+)\/frames\//.exec(r.request().url())![1]
    if (corte === '41') return r.fulfill({ status: 500, body: 'x' })
    const resposta = await r.fetch()
    if (corte === '2') await espera
    await r.fulfill({ response: resposta }).catch(() => undefined)
  })
  await abrirEstacao(page, `${CALIBRADO}.1`, false, false)
  const aviso = page.locator('[data-plano="tresD"]').getByRole('status')
  await expect(aviso).toHaveText(/^Carregando o volume… 9[78]%$/)
  await page.waitForTimeout(3000)
  await expect(aviso).toHaveText(/^Carregando o volume…/)
  soltar()
})
