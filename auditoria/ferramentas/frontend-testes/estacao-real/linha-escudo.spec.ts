// RDX-157: a linha escudo no motor de imagem real. A linha desenhada em volta da esfera tem
// de aparecer em volta dela nos tres planos, em qualquer zoom e tamanho de janela, e nenhum
// traco pode chegar ao servidor com tinta fora dela.
import { expect, test, type Page } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CENTRO, CORTES, CORTE_DA_ESFERA, LADO, TAMANHO, type P2d } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })
const PLANOS = ['axial', 'sagital', 'coronal'] as const
const RAIO = 16 // da esfera, em pontos da imagem
/** a linha e um losango a tantos raios do meio da esfera */
const FOLGA = 1.5

const tela = async (page: Page, p: P2d) => (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!
/** a esfera na janela: o meio e o raio */
async function esfera(page: Page, p: P2d) {
  await expect.poll(() => medir(page, p, 'esfera')).not.toBeNull()
  const [e, q] = [(await medir(page, p, 'esfera'))!, await tela(page, p)]
  return { x: q.x + e.x, y: q.y + e.y, raio: e.altura / 2 }
}
const limite = (page: Page, p: P2d) => page.locator(`[data-linha-escudo="${p}"] ${p === 'axial' ? 'polygon' : 'rect'}`).last()
async function limiteEmVoltaDaEsfera(page: Page, quando: string) {
  for (const p of PLANOS) {
    await expect(limite(page, p), `${p}, ${quando}`).toBeVisible()
    await expect.poll(async () => {
      const [e, l] = [await esfera(page, p), await limite(page, p).evaluate((x) => { const { x: esquerda, width } = x.getBoundingClientRect(); return { x: esquerda, width } })]
      // o meio do limite cai no meio da esfera, e a largura e a do desenho
      return Math.max(Math.abs(l.x + l.width / 2 - e.x) / e.raio, Math.abs(l.width / 2 / e.raio - FOLGA))
    }, { message: `${p}, ${quando}: o limite saiu do lugar` }).toBeLessThan(0.15)
  }
}
const pontos = (page: Page, mascara: string) => page.evaluate(async (src) => {
  const img = new Image()
  img.src = src
  await img.decode()
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
  c.drawImage(img, 0, 0)
  const { data } = c.getImageData(0, 0, img.width, img.height)
  return Array.from({ length: img.width * img.height }, (_, i) => i).filter((i) => data[i * 4 + 3] > 127).map((i) => [i % img.width, Math.floor(i / img.width)])
}, mascara)

test('a linha desenhada no axial aparece nos três planos, acompanha zoom e janela, e segura o pincel', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.getByRole('button', { name: 'Desenhar a linha' }).click()
  const e = await esfera(page, 'axial')
  const canto = (a: number): [number, number] => [e.x + FOLGA * e.raio * Math.cos(a), e.y + FOLGA * e.raio * Math.sin(a)]
  await page.mouse.move(...canto(0))
  await page.mouse.down()
  for (let i = 1; i < 4; i += 1) await page.mouse.move(...canto((i * Math.PI) / 2), { steps: 12 })
  await page.mouse.move(...canto(-0.05), { steps: 12 })
  await page.mouse.up()
  await expect(page.getByText('Linha escudo salva.')).toBeVisible()
  expect(guardadas).toHaveLength(0) // a linha nao e pintura
  await limiteEmVoltaDaEsfera(page, 'ao desenhar')
  await page.locator('[data-painel-escudo]').scrollIntoViewIfNeeded()
  await foto(page, 'rdx-157-linha')
  // RDX-217: ela ja esta na lista, sem tinta
  await expect(page.locator('[data-so-com-linha]')).toContainText('sem tinta, só a linha escudo')
  await page.locator('[data-so-com-linha]').scrollIntoViewIfNeeded()
  await foto(page, 'rdx-217-lista')

  // zoom e tamanho da janela: o limite continua em volta da esfera
  for (const p of PLANOS) await page.locator(`[data-plano="${p}"]`).getByRole('button', { name: /Aproximar|Mais zoom|Aumentar/ }).first().click()
  await limiteEmVoltaDaEsfera(page, 'com zoom')
  // o visualizador por baixo pediu tela cheia, e nela a janela nao muda de tamanho
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  await page.setViewportSize({ width: 1100, height: 820 })
  await limiteEmVoltaDaEsfera(page, 'com a janela menor')
  await page.setViewportSize({ width: 1278, height: 987 })
  await limiteEmVoltaDaEsfera(page, 'com a janela de volta')

  // um traco do meio da esfera ate bem longe, em cada plano: a tinta para na linha
  for (const p of PLANOS) {
    const q = await esfera(page, p)
    await page.mouse.move(q.x, q.y)
    await page.mouse.down()
    await page.mouse.move(q.x + 2.2 * q.raio, q.y, { steps: 10 })
    await page.mouse.up()
    await expect.poll(() => guardadas.filter((s) => s.plano === p).length, { message: p }).toBe(1)
    const xs = (await pontos(page, guardadas.find((s) => s.plano === p)!.mascara)).map(([x]) => x)
    expect(Math.max(...xs), `${p}: passou da linha`).toBeLessThanOrEqual(CENTRO + FOLGA * RAIO + 1)
    expect(Math.max(...xs), `${p}: parou antes da linha`).toBeGreaterThanOrEqual(CENTRO + (FOLGA - 0.35) * RAIO)
    expect(TAMANHO[p]).toEqual([LADO, p === 'axial' ? LADO : CORTES])
  }
  await foto(page, 'rdx-157-pintado')

  // a linha passa a comecar no corte aberto: abaixo dele, nada
  await page.getByRole('button', { name: /^Varinha/ }).first().scrollIntoViewIfNeeded()
  await page.mouse.click((await esfera(page, 'axial')).x, (await esfera(page, 'axial')).y)
  await page.getByRole('button', { name: 'Começa neste corte' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Do corte axial' })).toHaveValue(String(CORTE_DA_ESFERA))
  const antes = guardadas.length
  await irParaCorte(page, 'axial', CORTE_DA_ESFERA - 5)
  await expect(page.locator(`[data-quadro-pintura="axial"][data-corte="${CORTE_DA_ESFERA - 5}"] [data-pintura]`)).toBeVisible()
  const f = await esfera(page, 'axial')
  await expect(async () => {
    await page.mouse.click(f.x, f.y)
    await expect(page.getByText(/A linha escudo não vale neste corte/)).toBeVisible({ timeout: 1000 })
  }).toPass()
  await page.waitForTimeout(500)
  expect(guardadas).toHaveLength(antes)
})

// RDX-205, pedido do Luciano: marcar a linha nos tres planos que estao na tela
test('a linha desenhada no sagital e depois no axial: o limite das duas aparece nos três planos e segura o pincel', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  /** um quadrado em volta da esfera, a tantos raios do meio */
  async function desenhar(p: P2d, folga: number, botao: string) {
    await page.getByRole('button', { name: botao }).first().click()
    const e = await esfera(page, p)
    const cantos = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -0.95]].map(([x, y]): [number, number] => [e.x + x * folga * e.raio, e.y + y * folga * e.raio])
    await page.mouse.move(...cantos[0])
    await page.mouse.down()
    for (const c of cantos.slice(1)) await page.mouse.move(...c, { steps: 10 })
    await page.mouse.up()
    await expect(page.getByText('Linha escudo salva.')).toBeVisible()
  }
  /** meia largura e meia altura do limite, em raios da esfera, e quanto o meio dele saiu do lugar */
  async function medida(p: P2d) {
    const e = await esfera(page, p)
    const l = await page.locator(`[data-linha-escudo="${p}"] path`).last().evaluate((x) => { const r = x.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })
    return { largura: l.w / 2 / e.raio, altura: l.h / 2 / e.raio, saiu: Math.max(Math.abs(l.x + l.w / 2 - e.x), Math.abs(l.y + l.h / 2 - e.y)) / e.raio }
  }
  const perto = (v: number, de: number) => Math.abs(v - de) < 0.15
  await desenhar('sagital', 1.5, 'Desenhar a linha')
  await expect.poll(async () => { const m = await medida('sagital'); return perto(m.largura, 1.5) && perto(m.altura, 1.5) && m.saiu < 0.15 }).toBe(true)
  // de lado a lado do paciente ainda nao ha limite: no coronal, uma faixa da largura da imagem
  expect((await medida('coronal')).largura).toBeGreaterThan(2)
  await expect(page.locator('[data-escudo-plano="sagital"][data-desenhada="true"]')).toBeVisible()
  await foto(page, 'rdx-205-sagital')

  await desenhar('axial', 1.2, 'Desenhar ou refazer uma linha')
  // axial 1,2 nos dois sentidos; sagital: 1,2 (do axial) por 1,5 (dele); coronal: 1,2 por 1,5
  for (const [p, l, a] of [['axial', 1.2, 1.2], ['sagital', 1.2, 1.5], ['coronal', 1.2, 1.5]] as const) {
    await expect.poll(async () => { const m = await medida(p); return perto(m.largura, l) && perto(m.altura, a) && m.saiu < 0.15 }, { message: p }).toBe(true)
  }
  await page.locator('[data-painel-escudo]').scrollIntoViewIfNeeded()
  await foto(page, 'rdx-205-axial-e-sagital')
  expect(guardadas).toHaveLength(0)

  for (const p of PLANOS) {
    const q = await esfera(page, p)
    await page.mouse.move(q.x, q.y)
    await page.mouse.down()
    await page.mouse.move(q.x + 2.2 * q.raio, q.y, { steps: 10 })
    await page.mouse.up()
    await expect.poll(() => guardadas.filter((s) => s.plano === p).length, { message: p }).toBe(1)
    const xs = (await pontos(page, guardadas.find((s) => s.plano === p)!.mascara)).map(([x]) => x)
    expect(Math.max(...xs), `${p}: passou da linha`).toBeLessThanOrEqual(CENTRO + 1.2 * RAIO + 1)
    expect(Math.max(...xs), `${p}: parou antes da linha`).toBeGreaterThanOrEqual(CENTRO + 1.05 * RAIO)
  }
})

// RDX-236, pedido do Luciano: "o escudo deve ser ajustado arrastando os cantos"
test('arrastar os cantos ajusta a linha nos três planos, com zoom e com a janela menor', async ({ page }) => {
  await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.getByRole('button', { name: 'Desenhar a linha' }).click()
  const e = await esfera(page, 'axial')
  const cantos = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -0.95]].map(([x, y]): [number, number] => [e.x + x * 1.5 * e.raio, e.y + y * 1.5 * e.raio])
  await page.mouse.move(...cantos[0])
  await page.mouse.down()
  for (const c of cantos.slice(1)) await page.mouse.move(...c, { steps: 10 })
  await page.mouse.up()
  await expect(page.getByText('Linha escudo salva.')).toBeVisible()

  /** os quatro lados do limite, em raios a partir do meio da esfera, como estao na tela */
  async function lados(p: P2d) {
    const q = await esfera(page, p)
    const r = await limite(page, p).evaluate((x) => { const b = x.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom] })
    return r.map((v, i) => (v - (i % 2 ? q.y : q.x)) / q.raio)
  }
  /** cada quadrado fica encostado no canto dele, do lado de fora */
  async function cantoNoLugar(p: P2d, qual: string, quando: string) {
    await expect.poll(async () => {
      const [a, l] = [(await page.locator(`[data-quadro-pintura="${p}"] [data-alca-do-escudo="${qual}"]`).boundingBox())!, await limite(page, p).evaluate((x) => { const b = x.getBoundingClientRect(); return { x: b.right, y: b.bottom } })]
      return Math.max(Math.abs(a.x + a.width / 2 - l.x - 13), Math.abs(a.y + a.height / 2 - l.y - 13))
    }, { message: `${p}, ${quando}: o canto saiu do lugar` }).toBeLessThan(4)
  }
  async function arrastar(p: P2d, qual: string, dx: number, dy: number) {
    const [q, a] = [await esfera(page, p), (await page.locator(`[data-quadro-pintura="${p}"] [data-alca-do-escudo="${qual}"]`).boundingBox())!]
    const gravou = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/escudo'))
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + dx * q.raio, a.y + a.height / 2 + dy * q.raio, { steps: 12 })
    await page.mouse.up()
    expect((await gravou).ok()).toBe(true)
  }
  const confere = (p: P2d, esperado: (number | null)[], quando: string) => expect.poll(async () => {
    const l = await lados(p)
    return Math.max(...esperado.map((v, i) => (v === null ? 0 : Math.abs(l[i] - v))))
  }, { message: `${p}, ${quando}` }).toBeLessThan(0.15)

  await confere('axial', [-1.5, -1.5, 1.5, 1.5], 'ao desenhar')
  await cantoNoLugar('axial', 'baixoDireita', 'ao desenhar')
  await foto(page, 'rdx-236-cantos')
  await arrastar('axial', 'baixoDireita', 0.6, 0.4)
  await confere('axial', [-1.5, -1.5, 2.1, 1.9], 'arrastado')
  // o limite e um so: a largura nova aparece no coronal, e a nova altura do axial na largura do sagital
  await confere('coronal', [-1.5, null, 2.1, null], 'depois do axial')
  const sagital = await lados('sagital')
  expect(Math.abs(sagital[2] - sagital[0] - 3.4)).toBeLessThan(0.2)

  for (const p of PLANOS) await page.locator(`[data-plano="${p}"]`).getByRole('button', { name: /Aproximar|Mais zoom|Aumentar/ }).first().click()
  await confere('axial', [-1.5, -1.5, 2.1, 1.9], 'com zoom')
  await cantoNoLugar('axial', 'baixoDireita', 'com zoom')
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  await page.setViewportSize({ width: 1100, height: 820 })
  await confere('axial', [-1.5, -1.5, 2.1, 1.9], 'com a janela menor')
  await cantoNoLugar('axial', 'baixoDireita', 'com a janela menor')
  await arrastar('axial', 'baixoDireita', -0.6, -0.4)
  await confere('axial', [-1.5, -1.5, 1.5, 1.5], 'de volta')
  await arrastar('coronal', 'direita', 0.3, 0)
  await confere('coronal', [-1.5, null, 1.8, null], 'arrastado no coronal')
  await confere('axial', [-1.5, -1.5, 1.8, 1.5], 'depois do coronal')
  await foto(page, 'rdx-236-depois')
})

test('RDX-241: linha estreita como um dente, a 100% de zoom: os 8 quadradinhos aparecem nos três quadros, sem se cobrir', async ({ page }) => {
  await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  await page.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.getByRole('button', { name: 'Desenhar a linha' }).click()
  const e = await esfera(page, 'axial')
  // 36 por 40 pontos da tela
  const cantos = [[-18, -20], [18, -20], [18, 20], [-18, 20], [-18, -18]].map(([x, y]): [number, number] => [e.x + x, e.y + y])
  await page.mouse.move(...cantos[0])
  await page.mouse.down()
  for (const c of cantos.slice(1)) await page.mouse.move(...c, { steps: 10 })
  await page.mouse.up()
  await expect(page.getByText('Linha escudo salva.')).toBeVisible()
  for (const p of PLANOS) {
    const alcas = page.locator(`[data-quadro-pintura="${p}"] [data-alca-do-escudo]`)
    await expect(alcas, p).toHaveCount(8)
    const lugares = await alcas.evaluateAll((l) => l.map((a) => { const b = a.getBoundingClientRect(); return [b.x, b.y, b.width] }))
    for (const [i, [ax, ay, lado]] of lugares.entries()) for (const [bx, by] of lugares.slice(i + 1)) expect(Math.abs(ax - bx) >= lado - 0.5 || Math.abs(ay - by) >= lado - 0.5, `${p}: ${lugares}`).toBe(true)
  }
  await foto(page, 'rdx-241-estreita')
})
