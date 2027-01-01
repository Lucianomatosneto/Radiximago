// RDX-178: o dente rapido no motor de imagem real. A esfera do exame sintetico faz o papel
// do dente: 6 cliques nos quadros e a linha escudo tem de pintar no lugar certo, de uma
// ponta a outra, e abrir o 3D. A qualidade da conta esta em vitest/dente-rapido.test.ts. Arrastar um ponto refaz; um Ctrl+Z tira tudo.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CENTRO, CORTES, CORTE_DA_ESFERA, LADO, type Guardada, type P2d } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })
const RAIO = 16 // da esfera, em pontos da imagem
const PLANOS = ['axial', 'sagital', 'coronal'] as const

async function esfera(page: Page, p: P2d) {
  await expect.poll(() => medir(page, p, 'esfera')).not.toBeNull()
  const [e, q] = [(await medir(page, p, 'esfera'))!, (await page.locator(`[data-plano="${p}"] canvas`).first().boundingBox())!]
  return { x: q.x + e.x, y: q.y + e.y, rx: e.largura / 2, ry: e.altura / 2 }
}
/** (dx, dy) em raios da esfera, a partir do meio dela */
const naTela = async (page: Page, p: P2d, dx: number, dy: number): Promise<[number, number]> => { const e = await esfera(page, p); return [e.x + dx * e.rx, e.y + dy * e.ry] }

/** cada mascara gravada, em 0 e 1 */
const abrirMascaras = (page: Page, guardadas: Guardada[]) => page.evaluate(async (lista) => Promise.all(lista.map(async (src) => {
  const img = new Image()
  img.src = src
  await img.decode()
  const x = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
  x.drawImage(img, 0, 0)
  const { data } = x.getImageData(0, 0, img.width, img.height)
  return Array.from({ length: img.width * img.height }, (_, i) => (data[i * 4 + 3] > 127 ? 1 : 0))
})), guardadas.map((s) => s.mascara))

/** A esfera nao afina como uma raiz: do meio para cima, o dente esperado e mais fino que ela, e a
 *  conta para antes da borda. Por isso: `dentro`, quanto do que foi pintado e esfera; `coroa`, o
 *  Dice na parte de baixo, onde as duas formas combinam */
async function conferir(page: Page, guardadas: Guardada[]) {
  const mascaras = await abrirMascaras(page, guardadas)
  const conta = (de: number, ate: number) => {
    let [comum, minha, dela] = [0, 0, 0]
    for (let k = de; k <= ate; k += 1) {
      const i = guardadas.findIndex((s) => s.corte === k)
      for (let j = 0; j < LADO * LADO; j += 1) {
        const naEsfera = Math.hypot((j % LADO) - CENTRO, Math.floor(j / LADO) - CENTRO, k - CENTRO) <= RAIO
        const pintou = i >= 0 && mascaras[i][j] === 1
        dela += naEsfera ? 1 : 0
        minha += pintou ? 1 : 0
        comum += naEsfera && pintou ? 1 : 0
      }
    }
    return { comum, minha, dela }
  }
  const [tudo, coroa] = [conta(0, CORTES - 1), conta(CENTRO - RAIO + 2, CENTRO - 6)]
  return { dentro: tudo.comum / tudo.minha, coroa: (2 * coroa.comum) / (coroa.minha + coroa.dela), cortes: guardadas.map((s) => s.corte) }
}
/** o 3D do servidor: aqui basta um bloco */
function bloco() {
  const [nx, ny, nz] = [12, 14, 24]
  const bits = Buffer.alloc(Math.ceil((nx * ny * nz) / 8))
  for (let z = 2; z < nz - 2; z += 1) for (let y = 2; y < ny - 2; y += 1) for (let x = 2; x < nx - 2; x += 1) { const i = x + nx * (y + ny * z); bits[i >> 3] |= 1 << (i & 7) }
  return { curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 20 }, interpolado: true, dimensoes: [nx, ny, nz], espacamento_mm: [0.5, 0.5, 0.5], origem_mm: [0, 0, 0], voxels_pintados: 1600, volume_mm3: 200, calibrado: true, dados: bits.toString('base64'), grade_paciente_mm: null }
}

test('6 pontos e a linha escudo: pintado no lugar certo e o 3D aberto; arrastar refaz; um Ctrl+Z volta o ajuste, e outro tira tudo', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, bloco()))
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  const painel = page.locator('[data-painel-pintura]')
  await painel.getByRole('combobox', { name: 'Dente (FDI)' }).selectOption('11')
  await painel.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.keyboard.press('n') // o atalho
  await expect(painel.getByText(/^Antes, desenhe a linha escudo/)).toBeVisible()

  // a linha escudo, a 1,5 raio do meio da esfera
  await painel.locator('[data-dente-rapido]').getByRole('button', { name: 'Desenhar a linha' }).click()
  const e = await esfera(page, 'axial')
  const canto = (a: number): [number, number] => [e.x + 1.5 * e.rx * Math.cos(a), e.y + 1.5 * e.ry * Math.sin(a)]
  await page.mouse.move(...canto(0))
  await page.mouse.down()
  for (let i = 1; i < 16; i += 1) await page.mouse.move(...canto((i * Math.PI) / 8), { steps: 3 })
  await page.mouse.up()
  await expect(page.getByText('Linha escudo salva.')).toBeVisible()

  const pedido = painel.locator('[data-pedido]')
  await expect(pedido).toContainText('Ponto 1 de 6: borda da coroa')
  // dente de cima: a coroa embaixo, a raiz em cima
  await page.mouse.click(...(await naTela(page, 'sagital', 0, 0.96)))
  await expect(pedido).toContainText('Ponto 2 de 6')
  await page.mouse.click(...(await naTela(page, 'coronal', 0, -0.96)))
  await expect(pedido).toContainText('Ponto 3 de 6: mesial')
  // o axial vai sozinho a altura dos lados: um quarto do caminho da coroa a raiz
  await expect(page.locator('[data-quadro-pintura="axial"]')).toHaveAttribute('data-corte', /^3[2-4]$/)
  await foto(page, 'rdx-178-pedindo')
  expect(await ilegiveis(page, '[data-dente-rapido]')).toEqual([])
  expect(guardadas).toHaveLength(0)
  for (const [dx, dy] of [[-0.97, 0], [0.97, 0], [0, -0.97]]) await page.mouse.click(...(await naTela(page, 'axial', dx, dy)))
  await expect(pedido).toContainText('Ponto 6 de 6: palatino')
  // cada plano mostra os pontos dos cortes perto dele
  await expect(page.locator('[data-quadro-pintura="axial"] [data-ponto-dente]')).toHaveCount(3)
  await expect(page.locator('[data-quadro-pintura="sagital"] [data-ponto-dente="apice"]')).toBeVisible()
  const ultimo = await naTela(page, 'axial', 0, 0.97)
  const inicio = Date.now()
  await page.mouse.click(...ultimo)
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible({ timeout: 60_000 })
  console.log(`dente rapido: ${Date.now() - inicio} ms do ultimo ponto ao 3D`)
  expect(Date.now() - inicio).toBeLessThan(process.env.CI ? 60_000 : 10_000)
  const feito = await conferir(page, guardadas)
  console.log(`dente rapido: ${(100 * feito.dentro).toFixed(1)}% dentro da esfera, Dice da coroa ${feito.coroa.toFixed(3)}, cortes ${Math.min(...feito.cortes)} a ${Math.max(...feito.cortes)}`)
  expect(feito.dentro).toBeGreaterThanOrEqual(0.98)
  expect(feito.coroa).toBeGreaterThanOrEqual(0.93)
  // de uma ponta a outra da esfera (cortes 24 a 56)
  expect(Math.min(...feito.cortes)).toBeLessThanOrEqual(CENTRO - RAIO + 3)
  expect(Math.max(...feito.cortes)).toBeGreaterThanOrEqual(CENTRO + RAIO - 3)
  await foto(page, 'rdx-178-3d')
  // com o 3D na frente, o teclado e dele: o Ctrl+Z apagava o dente recem-gravado, por baixo
  const gravados = guardadas.length
  for (const tecla of ['b', 'd', 'Control+z']) await page.keyboard.press(tecla)
  await page.waitForTimeout(500)
  expect(guardadas).toHaveLength(gravados)
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)
  // o Esc e so da janela: a ferramenta continua a mesma
  await expect(painel.getByRole('button', { name: /^Dente rápido/ })).toHaveAttribute('aria-pressed', 'true')
  await foto(page, 'rdx-178-pronto')

  // arrastar um ponto refaz, sem abrir o 3D por cima
  const pedidos: string[] = []
  page.on('request', (q) => { if (q.method() === 'POST' && q.url().includes('/lote')) pedidos.push(q.url().split('/').pop()!) })
  const alvo = await page.locator('[data-quadro-pintura="axial"] [data-ponto-dente="mesial"] circle').boundingBox()
  const [x, y] = [alvo!.x + alvo!.width / 2, alvo!.y + alvo!.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => pedidos, { timeout: 60_000 }).toEqual(['desfazer', 'lote'])
  await expect(painel.getByRole('button', { name: 'Ver em 3D' })).toBeVisible()
  await expect(janela).toHaveCount(0)
  expect((await conferir(page, guardadas)).dentro).toBeGreaterThanOrEqual(0.98)

  // RDX-242: um Ctrl+Z traz o ponto e a pintura de antes de arrastar
  const doMesial = () => page.locator('[data-quadro-pintura="axial"] [data-ponto-dente="mesial"] circle').boundingBox()
  pedidos.length = 0
  await page.keyboard.press('Control+z')
  await expect.poll(() => pedidos, { timeout: 60_000 }).toEqual(['desfazer', 'lote'])
  await expect(page.getByText(/^Ajuste desfeito: “Dente 11”/)).toBeVisible()
  expect(Math.abs((await doMesial())!.x - alvo!.x)).toBeLessThan(1)
  expect((await conferir(page, guardadas)).coroa).toBeCloseTo(feito.coroa, 5)

  // o seguinte: tudo sai, e os 6 pontos ficam
  await page.keyboard.press('Control+z')
  await expect.poll(() => guardadas.length, { timeout: 60_000 }).toBe(0)
  await expect(painel.getByRole('button', { name: 'Calcular o dente' })).toBeEnabled()
  await expect(page.locator('[data-quadro-pintura="axial"] [data-ponto-dente]')).toHaveCount(4)

  // RDX-302: refeito e apagado pela lixeira, o "Desfazer" dele e o aviso de que foi gravado saem da tela
  await painel.getByRole('button', { name: 'Calcular o dente' }).click()
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible({ timeout: 60_000 })
  await page.keyboard.press('Escape')
  const desfazer = painel.getByRole('button', { name: /^Desfazer “Dente 11”/ })
  await expect(desfazer).toBeVisible()
  await painel.getByRole('button', { name: 'Apagar Dente 11 de todos os cortes' }).click()
  await painel.getByRole('button', { name: /^Apagar \d+ cortes$/ }).click()
  await expect(page.getByText(/^"Dente 11" apagada de \d+ cortes\.$/)).toBeVisible()
  expect(guardadas).toHaveLength(0)
  await expect(desfazer).toHaveCount(0)
  await expect(painel.getByText(/“Dente 11” gravada em/)).toHaveCount(0)
  await foto(page, 'rdx-302-apagada')
  // recuperada, continua sem ele: a gravacao ja nao e a de antes
  await painel.getByRole('button', { name: /^Recuperar Dente 11/ }).click()
  await expect.poll(() => guardadas.length).toBeGreaterThan(20)
  await expect(desfazer).toHaveCount(0)
})

test('RDX-233: clique em cima de um ponto já marcado, num corte vizinho: o aviso aparece no quadro, também em tela de notebook', async ({ page }) => {
  // em tela cheia, o navegador do GitHub nao deixa mudar o tamanho da janela
  await page.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('sem tela cheia neste ensaio')) })
  await page.setViewportSize({ width: 1278, height: 808 })
  await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  for (const p of PLANOS) await expect(page.locator(`[data-quadro-pintura="${p}"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)).toBeVisible()
  const painel = page.locator('[data-painel-pintura]')
  await painel.getByRole('combobox', { name: 'Dente (FDI)' }).selectOption('11')
  await painel.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.keyboard.press('n')
  const aviso = page.locator('[data-quadro-pintura="sagital"] [data-recusa-do-dente]')
  const coroa = await naTela(page, 'sagital', 0, 0.96)
  await page.mouse.click(...coroa)
  await expect(aviso).toContainText('Antes, desenhe a linha escudo')
  await expect(aviso).toBeInViewport({ ratio: 1 })
  await foto(page, 'rdx-233-aviso')
  expect(await ilegiveis(page, '[data-recusa-do-dente]')).toEqual([])
  await painel.locator('[data-dente-rapido]').getByRole('button', { name: 'Desenhar a linha' }).click()
  const e = await esfera(page, 'axial')
  const canto = (a: number): [number, number] => [e.x + 1.5 * e.rx * Math.cos(a), e.y + 1.5 * e.ry * Math.sin(a)]
  await page.mouse.move(...canto(0))
  await page.mouse.down()
  for (let i = 1; i < 16; i += 1) await page.mouse.move(...canto((i * Math.PI) / 8), { steps: 3 })
  await page.mouse.up()
  await expect(page.getByText('Linha escudo salva.')).toBeVisible()
  await page.mouse.click(...coroa)
  await expect(painel.locator('[data-pedido]')).toContainText('Ponto 2 de 6')
  await expect(aviso).toHaveCount(0)
  await page.waitForTimeout(700) // mais que um clique duplo
  await page.mouse.click(...coroa)
  await expect(aviso).toContainText('Nenhum ponto novo')
  await expect(aviso).toBeInViewport({ ratio: 1 })
  // RDX-298: sem cobrir o ponto, que esta na metade de baixo; e o contrario na de cima
  const caixaDoAviso = async () => { const c = (await aviso.boundingBox())!; return [c.y, c.y + c.height] }
  expect((await caixaDoAviso())[1]).toBeLessThan(coroa[1] - 10)
  const noAlto = await naTela(page, 'sagital', 0, -0.96)
  await page.mouse.click(...noAlto)
  await expect(painel.locator('[data-pedido]')).toContainText('Ponto 3 de 6')
  await page.waitForTimeout(700)
  await page.mouse.click(...noAlto)
  await expect(aviso).toContainText('Nenhum ponto novo')
  expect((await caixaDoAviso())[0]).toBeGreaterThan(noAlto[1] + 10)
  // no celular, o aviso cabe no quadro
  await page.setViewportSize({ width: 390, height: 844 })
  const quadro = page.locator('[data-quadro-pintura="sagital"]')
  await expect.poll(async () => (await quadro.boundingBox())!.width).toBeLessThan(300)
  await page.waitForTimeout(700)
  await page.mouse.click(...(await naTela(page, 'sagital', 0, 0.96)))
  await expect(aviso).toHaveText(/^Nenhum ponto novo: aqui já há um \(borda da coroa\), deste corte ou de um vizinho\.$/)
  const [q, c] = [(await quadro.boundingBox())!, (await aviso.boundingBox())!]
  expect(c.y).toBeGreaterThanOrEqual(q.y)
  expect(c.y + c.height).toBeLessThanOrEqual(q.y + q.height)
  await foto(page, 'rdx-298-celular')
  // nos 4 idiomas, em pe e deitado
  const frases = ['pt', 'en', 'es', 'fr'].flatMap((l) => {
    const { recusa, foraDaLinha, faltaDente, ponto } = JSON.parse(readFileSync(path.join(__dirname, `../../../../frontend/messages/${l}.json`), 'utf8')).Segmentacao.denteRapido
    const nome = ponto.apiceDe.replace('{n}', '1').replace('{total}', '3')
    return [...Object.values<string>(recusa), foraDaLinha, faltaDente].map((f: string) => f.replace('{nome}', nome).split(/(?<=\.) /)[0])
  })
  for (const [width, height] of [[390, 844], [844, 390], [360, 740]]) {
    await page.setViewportSize({ width, height })
    await expect.poll(async () => (await quadro.boundingBox())!.width).toBeLessThan(300)
    await page.waitForTimeout(700)
    const b = (await quadro.boundingBox())!
    await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.8)
    await page.waitForTimeout(700)
    await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.8) // em cima do que acabou de entrar
    await expect(aviso).toBeVisible()
    const passam = await aviso.evaluate((el, lista) => {
      const q = el.parentElement!.getBoundingClientRect()
      return lista.filter((f) => { el.textContent = f; const c = el.getBoundingClientRect(); return c.top < q.top || c.bottom > q.bottom })
    }, frases)
    expect(passam, `${width}x${height}`).toEqual([])
  }
})

test('RDX-298: em quadro inclinado, o aviso não fica atrás da faixa que o explica', async ({ page }) => {
  await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  await expect(page.locator('[data-quadro-pintura="axial"] [data-pintura]')).toBeVisible()
  const painel = page.locator('[data-painel-pintura]')
  await painel.getByRole('combobox', { name: 'Dente (FDI)' }).selectOption('11')
  await painel.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.keyboard.press('n')
  await page.locator('[data-plano="axial"]').click({ position: { x: 60, y: 120 } })
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('}')
  const sagital = page.locator('[data-quadro-pintura="sagital"]')
  await expect(page.locator('[data-plano="axial"]').getByText(/∠/)).toBeVisible()
  const q = (await sagital.boundingBox())!
  await page.waitForTimeout(1200)
  await page.mouse.click(q.x + q.width / 2, q.y + q.height * 0.3)
  const [aviso, faixa] = [sagital.locator('[data-recusa-do-dente]'), sagital.getByText(/^Este quadro está inclinado/)]
  await expect(aviso).toContainText('este quadro está inclinado')
  await expect(faixa).toBeVisible()
  const [a, f] = [(await aviso.boundingBox())!, (await faixa.boundingBox())!]
  expect(a.y + a.height).toBeLessThanOrEqual(f.y)
})

test('RDX-298: clique com a imagem do corte novo ainda chegando: a tela diz que não valeu', async ({ page }) => {
  await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  await expect(page.locator('[data-quadro-pintura="sagital"] [data-pintura]')).toBeVisible()
  const painel = page.locator('[data-painel-pintura]')
  await painel.getByRole('combobox', { name: 'Dente (FDI)' }).selectOption('11')
  await painel.getByRole('button', { name: /^\+ Criar/ }).click()
  await page.keyboard.press('n')
  let soltar = () => {}
  const espera = new Promise<void>((ok) => { soltar = ok })
  await page.route('**/reconstrucao/55/plano.png**', async (r) => { await espera; await r.fallback() })
  await irParaCorte(page, 'sagital', CORTE_DA_ESFERA + 2)
  const quadro = page.locator(`[data-quadro-pintura="sagital"][data-corte="${CORTE_DA_ESFERA + 2}"]`)
  await expect(quadro).toBeVisible()
  await expect(quadro.locator('[data-pintura]')).toHaveCount(0)
  await page.mouse.click(...(await naTela(page, 'sagital', 0, 0.5)))
  await expect(quadro.locator('[data-recusa-do-dente]')).toContainText('ainda estava trocando de corte')
  soltar()
})

// Teste do Luciano na v222: com Linhas na mao, a tecla N nao fazia nada, e o traco da linha escudo movia as linhas de referencia
test('RDX-301: com a ferramenta Linhas, a tecla N e "Desenhar a linha" passam para a pintura, e as linhas não se movem', async ({ page }) => {
  await abrirEstacao(page)
  for (const p of PLANOS) await irParaCorte(page, p, CORTE_DA_ESFERA)
  await page.locator('[data-modo="segmentar"]').click()
  await expect(page.locator('[data-quadro-pintura="axial"] [data-pintura]')).toBeVisible()
  const painel = page.locator('[data-painel-pintura]')
  await painel.getByRole('combobox', { name: 'Dente (FDI)' }).selectOption('11')
  await painel.getByRole('button', { name: /^\+ Criar/ }).click()
  const linhas = page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: /^Linhas/ })
  const denteRapido = painel.getByRole('button', { name: /^Dente rápido/ })
  await linhas.click()
  await page.keyboard.press('n')
  await expect(denteRapido).toHaveAttribute('aria-pressed', 'true')
  // de novo com as Linhas, e agora pelo botao
  await linhas.click()
  await painel.locator('[data-dente-rapido]').getByRole('button', { name: 'Desenhar a linha' }).click()
  const cortes = () => Promise.all(PLANOS.map((p) => page.locator(`[data-barra-cortes="${p}"]`).inputValue()))
  const antes = await cortes()
  const e = await esfera(page, 'axial')
  await page.mouse.move(e.x + 1.5 * e.rx, e.y)
  await page.mouse.down()
  for (let i = 1; i < 16; i += 1) await page.mouse.move(e.x + 1.5 * e.rx * Math.cos((i * Math.PI) / 8), e.y + 1.5 * e.ry * Math.sin((i * Math.PI) / 8), { steps: 3 })
  await page.mouse.up()
  await expect(page.getByText('Linha escudo salva.')).toBeVisible()
  expect(await cortes()).toEqual(antes)
})
