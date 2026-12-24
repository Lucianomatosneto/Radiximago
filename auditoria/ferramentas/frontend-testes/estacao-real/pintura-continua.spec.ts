// Lista do Luciano de 24/12, itens 2 a 6 (RDX-112 a RDX-116), na tela antiga da Pintura,
// com a Estacao de verdade: contorno, atalhos, estrutura, ajustes e cores.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })

const camada = (page: Page) => page.locator('[data-pintura]')
const naTela = (page: Page, corte: number, total = 80) => expect(page.getByText(`Corte ${corte} de ${total}`, { exact: true })).toBeVisible()
async function abrirPintura(page: Page) {
  const guardadas = await abrirEstacao(page, `${CALIBRADO}.1`, false)
  // o servidor de verdade devolve a estrutura cheia: aqui, a mascara do corte pedido
  await page.route('**/segmentacoes/ficha/101/estrutura-reslice**', async (r) => {
    const q = new URL(r.request().url()).searchParams
    const s = guardadas.find((g) => g.nome === q.get('nome') && g.plano === q.get('plano'))
    if (!s) return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': r.request().headers().origin ?? '*', 'access-control-allow-credentials': 'true' } })
    return r.fulfill({ body: Buffer.from(s.mascara.split(',')[1], 'base64'), contentType: 'image/png', headers: { 'access-control-allow-origin': r.request().headers().origin ?? '*', 'access-control-allow-credentials': 'true' } })
  })
  await page.getByRole('button', { name: 'Pintar estruturas na tomografia (seu uso)' }).click()
  await expect(camada(page)).toBeVisible()
  return guardadas
}
async function pintar(page: Page, dx = 0) {
  const b = (await camada(page).boundingBox())!
  await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + dx + 12, b.y + b.height / 2, { steps: 3 })
  await page.mouse.up()
}
const criadas = (g: Guardada[]) => g.map((s) => `${s.nome}@${s.plano}:${s.corte}`)
/** pontos pintados em todas as folhas e secoes por cima da imagem */
const pintados = (page: Page) => camada(page).evaluate((c) => {
  let n = 0
  const caixa = c.closest('[data-pintura]')!.parentElement!
  caixa.querySelectorAll('canvas').forEach((t) => {
    if (!t.width || !t.height) return
    const { data } = t.getContext('2d')!.getImageData(0, 0, t.width, t.height)
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) n += 1
  })
  return { n, cheias: caixa.querySelectorAll('img[aria-hidden="true"]').length }
})
const botao = (page: Page, nome: RegExp) => page.getByRole('button', { name: nome })

test('a mesma estrutura, os ajustes e o teclado seguem de corte em corte e de plano em plano', async ({ page }) => {
  const g = await abrirPintura(page)
  await botao(page, /^\+ Criar/).click()
  await expect.poll(() => g.length).toBe(1)
  await botao(page, /^Pincel\s*B$/).click()
  const tamanho = page.locator('input[type="range"][min="2"][max="150"]')
  await tamanho.fill('60')
  await pintar(page)
  const corte0 = g[0].corte + 1

  // o foco esta no painel: a seta passa o corte, mais de uma vez (o pintor e remontado a cada corte)
  await botao(page, /^Pincel\s*B$/).click()
  await page.keyboard.press('ArrowUp')
  await naTela(page, corte0 + 1)
  await page.keyboard.press('ArrowUp')
  await naTela(page, corte0 + 2)
  await page.keyboard.press('PageDown')
  await naTela(page, corte0 - 8)

  // pinta sem "Continuar aqui": nasce com o traco, mesmo nome e mesma cor
  await expect(page.locator('[data-estrutura-ativa]')).toContainText(g[0].nome)
  expect(g).toHaveLength(1) // so escolher nao cria nada
  await pintar(page)
  await expect.poll(() => criadas(g)).toEqual([`${g[0].nome}@axial:${corte0 - 1}`, `${g[0].nome}@axial:${corte0 - 9}`])
  expect(g[1].cor).toBe(g[0].cor)
  await expect(tamanho).toHaveValue('60')

  // Ctrl+Z e Ctrl+Shift+Z com o foco no painel e o mouse fora da imagem
  const cheia = g[1].mascara
  await botao(page, /^Pincel\s*B$/).click()
  await page.keyboard.press('Control+z')
  await expect.poll(() => g[1].mascara).not.toBe(cheia)
  await page.keyboard.press('Control+Shift+Z')
  await expect.poll(() => g[1].mascara).toBe(cheia)

  // arrastar o controle com o mouse nao prende as setas
  const b = (await tamanho.boundingBox())!
  await page.mouse.click(b.x + b.width * 0.6, b.y + b.height / 2)
  const novo = await tamanho.inputValue()
  await page.keyboard.press('ArrowUp')
  await naTela(page, corte0 - 7)
  await expect(tamanho).toHaveValue(novo)

  // outro plano: contorno e tamanho continuam, e a estrutura tambem
  await botao(page, /^Contorno/).click()
  await page.getByRole('group', { name: 'Plano' }).getByRole('button', { name: 'Sagital' }).click()
  await expect(botao(page, /^Contorno/)).toHaveClass(/border-brand /)
  await expect(tamanho).toHaveValue(novo)
  await expect(camada(page)).toBeVisible()
  await pintar(page)
  await expect.poll(() => g.at(-1)!.plano).toBe('sagital')
  expect(g.at(-1)!.nome).toBe(g[0].nome)
})

test('contorno mostra só a borda, também da parte que vem do servidor; estrutura nova tem outra cor', async ({ page }) => {
  const g = await abrirPintura(page)
  await botao(page, /^\+ Criar/).click()
  await expect.poll(() => g.length).toBe(1)
  await botao(page, /^Pincel\s*B$/).click()
  await page.locator('input[type="range"][min="2"][max="150"]').fill('90')
  await pintar(page)
  await expect.poll(async () => (await pintados(page)).cheias).toBe(1)
  const antes = await pintados(page)
  await botao(page, /^Contorno/).click()
  await expect.poll(async () => (await pintados(page)).cheias).toBe(0) // nenhuma imagem cheia por baixo
  await expect.poll(async () => (await pintados(page)).n).toBeGreaterThan(10)
  expect((await pintados(page)).n).toBeLessThan(antes.n) // as duas bordas juntas, menores que uma area cheia
  await foto(page, 'rdx-112-contorno')

  // outro corte, outra estrutura: a cor e outra (antes, so o corte aberto contava)
  await page.keyboard.press('ArrowUp')
  await naTela(page, g[0].corte + 2)
  await page.getByRole('combobox', { name: 'Tipo' }).selectOption('canal')
  await botao(page, /^\+ Criar/).click()
  await expect.poll(() => g.length).toBe(2)
  expect(g[1].cor).not.toBe(g[0].cor)
})

const alteracoes = (page: Page) => {
  const lista: string[] = []
  page.on('request', (r) => { if (/segmentacoes-pessoais/.test(r.url()) && ['POST', 'PATCH', 'DELETE'].includes(r.method())) lista.push(`${r.method()} ${new URL(r.url()).pathname.split('segmentacoes-pessoais')[1]}`) })
  return lista
}

test('pintar enquanto o "+ Criar" espera o servidor: avisa, e o traço não vai para outra estrutura nem se perde', async ({ page }) => {
  const g = await abrirPintura(page)
  await botao(page, /^\+ Criar/).click()
  await expect.poll(() => g.length).toBe(1)
  await botao(page, /^Pincel\s*B$/).click()
  await pintar(page, -60)
  await expect(page.getByText(/^Salvo às/)).toBeVisible()
  const dente = g[0].mascara
  await page.route('**/segmentacoes-pessoais/ficha/101', async (r) => {
    if (r.request().method() === 'POST') await new Promise((ok) => setTimeout(ok, 2500))
    await r.fallback()
  })
  const pedidos = alteracoes(page)
  const criar = async (tipo: string) => {
    const antes = g.length
    await page.getByRole('combobox', { name: 'Tipo' }).selectOption(tipo)
    await botao(page, /^\+ Criar/).click()
    await pintar(page, 60)
    await expect(page.getByText(/Aguarde/i).first()).toBeVisible()
    await expect.poll(() => g.length).toBe(antes + 1)
  }
  await criar('canal')
  expect(g[0].mascara).toBe(dente)
  // agora com a estrutura ativa ainda por nascer neste corte
  await page.keyboard.press('PageUp')
  await expect(page.locator('[data-estrutura-ativa]')).toContainText(g[1].nome)
  await criar('lesao')
  expect(pedidos).toEqual(['POST /ficha/101', 'POST /ficha/101']) // so as duas criacoes
  // depois da espera, pinta na nova
  const vazia = g[2].mascara
  await pintar(page, 60)
  await expect.poll(() => g[2].mascara).not.toBe(vazia)
})

test('com o 3D da estrutura aberto por cima, ou com a pintura escondida, o teclado não mexe nela', async ({ page }) => {
  const g = await abrirPintura(page)
  await botao(page, /^\+ Criar/).click()
  await expect.poll(() => g.length).toBe(1)
  await botao(page, /^Pincel\s*B$/).click()
  await pintar(page)
  await expect(page.getByText(/^Salvo às/)).toBeVisible()
  const pedidos = alteracoes(page)
  await botao(page, /^Pontos/).first().click()
  await page.getByRole('button', { name: `Ver ${g[0].nome} em 3D` }).click()
  const janela = page.getByRole('dialog', { name: new RegExp(g[0].nome) })
  await expect(janela).toBeVisible()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('ArrowUp')
  await naTela(page, g[0].corte + 1)
  await expect(janela).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)
  // fechada no X, com o mouse: o teclado volta para a pintura
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined)) // RDX-127: em tela cheia a janela fica atras
  await page.getByRole('button', { name: `Ver ${g[0].nome} em 3D` }).click()
  await janela.getByRole('button', { name: /Fechar/i }).first().click()
  await expect(janela).toHaveCount(0)
  await page.keyboard.press('ArrowUp')
  await naTela(page, g[0].corte + 2)
  await page.keyboard.press('ArrowDown')
  await naTela(page, g[0].corte + 1)
  // escondida, mas ainda montada (a marcacao recolhida da Curadoria)
  await camada(page).evaluate((c) => {
    let e = c as HTMLElement
    while (e.parentElement && !e.querySelector('aside')) e = e.parentElement
    e.style.display = 'none'
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
  await page.mouse.move(2, 2)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(600)
  expect(pedidos).toEqual([])
})
