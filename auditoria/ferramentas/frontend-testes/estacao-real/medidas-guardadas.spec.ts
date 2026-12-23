// RDX-036 (R-02) no motor de verdade: as medidas voltam depois de recarregar a
// pagina, no mesmo corte e com o mesmo valor, e acompanham a escala calibrada.
// O servidor das medidas e simulado aqui, com a regra da versao do de verdade.
import { expect, test, type Page } from '@playwright/test'
import { abrir, foto, irParaCorte } from './apoio'

interface Item { uid: string; tipo: string; nome: string; corte: number | null; pontos: number[][]; rotulo: number[] | null; media: number | null }

async function guardar(page: Page) {
  const s = { itens: [] as Item[], versao: 0, puts: 0, foraDoAr: false, mmPorPixel: null as number | null }
  const cabecalhos = () => ({
    'access-control-allow-origin': 'http://127.0.0.1:3790', 'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, PUT, OPTIONS',
  })
  await page.route('**/medidas/serie/**', async (r) => {
    if (s.foraDoAr) return r.abort()
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cabecalhos() })
    if (r.request().method() === 'PUT') {
      const corpo = r.request().postDataJSON() as { itens: Item[]; versao: number }
      s.puts += 1
      if (corpo.versao !== s.versao) return r.fulfill({ status: 409, headers: cabecalhos(), json: {} })
      Object.assign(s, { itens: corpo.itens, versao: s.versao + 1 })
    }
    return r.fulfill({ headers: cabecalhos(), json: { autor: 'Ensaio da Bancada', autor_id: 1, itens: s.itens, versao: s.versao, salva_em: s.versao ? new Date().toISOString() : null } })
  })
  await page.route('**/calibracao/serie/*', (r) => r.fulfill({
    headers: cabecalhos(),
    json: { confirmada: true, calibracao: s.mmPorPixel ? { mm_por_pixel: s.mmPorPixel, pixel_arquivo_mm: null, metodo: 'valor', referencia_mm: null, estrutura: '', calibrado_por: null, calibrado_em: null } : null },
  }))
  return s
}
const painelMedidas = (page: Page) => page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: 'Medidas' }).click()
const lista = (page: Page) => page.getByRole('complementary', { name: 'Painel de ajustes' }).locator('li', { has: page.getByRole('textbox', { name: /^Nome da medida/ }) })
/** o texto desenhado pelo motor ao lado de cada medida, no quadro */
const noQuadro = (page: Page, plano = 'axial') => page.locator(`[data-plano="${plano}"] svg.svg-layer text`)
const ponto = async (page: Page, plano: string, x: number, y: number) => {
  const r = (await page.locator(`[data-plano="${plano}"]`).boundingBox())!
  return [r.x + r.width * x, r.y + r.height * y] as const
}
async function arrastar(page: Page, ferramenta: RegExp, plano: string, de: [number, number], ate: [number, number]) {
  // pelo botao: com o foco na barra dos cortes, a tecla de atalho nao vale
  await page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: ferramenta }).click()
  await page.mouse.move(...(await ponto(page, plano, ...de)))
  await page.mouse.down()
  await page.mouse.move(...(await ponto(page, plano, ...ate)), { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(600)
}
const numero = (texto: string) => Number(texto.match(/([\d.]+,\d+) mm/)![1].replace(',', '.'))
const valores = async (page: Page) => (await lista(page).allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).sort()

test('recarregar a página traz as mesmas medidas, no mesmo lugar', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await irParaCorte(page, 'axial', 20)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await page.getByRole('textbox', { name: 'Nome da medida 1' }).fill('raiz')
  await arrastar(page, /^Área \(retângulo/, 'axial', [0.25, 0.6], [0.45, 0.8]) // longe das linhas, que tambem se arrastam
  await arrastar(page, /^Área \(elipse/, 'coronal', [0.55, 0.25], [0.75, 0.45])
  await expect(lista(page)).toHaveCount(3)
  await expect.poll(() => s.itens.length).toBe(3)
  await expect(page.getByText(/^Medidas salvas às/)).toBeVisible()
  const antes = await valores(page)
  const desenho = await noQuadro(page).allTextContents()
  const guardado = structuredClone(s.itens)
  const gravacoes = s.puts
  expect(s.itens.find((i) => i.tipo === 'distancia')).toMatchObject({ nome: 'raiz', corte: 20 })
  await foto(page, 'rdx-036-antes')

  await page.reload()
  await expect.poll(() => lista(page).count(), { timeout: 90_000 }).toBe(0) // o painel abre em Protocolos
  await painelMedidas(page)
  await expect(lista(page)).toHaveCount(3, { timeout: 90_000 })
  expect(await valores(page)).toEqual(antes)
  // o clique no corte leva ate ela, e o motor escreve o mesmo valor ao lado do traco
  await irParaCorte(page, 'axial', 5)
  await expect(noQuadro(page).filter({ hasText: /^\d+,\d\d mm/ })).toHaveCount(0)
  await page.getByRole('button', { name: /^Ir para a medida \d: Axial, corte 20$/ }).first().click()
  await expect.poll(async () => (await noQuadro(page).allTextContents()).sort()).toEqual([...desenho].sort())
  await page.getByRole('button', { name: /^Ir para a medida \d: Coronal/ }).click()
  await page.waitForTimeout(1500)
  expect(await valores(page)).toEqual(antes)
  await foto(page, 'rdx-036-depois')
  // so abrir e olhar nao grava nada, e as posicoes sao as mesmas
  expect([s.puts, s.itens]).toEqual([gravacoes, guardado])

  // e ela continua viva: apagar e desfazer gravam
  const distancia = async () => numero((await valores(page)).find((v) => /\d mm(?!²)/.test(v))!)
  const comprimento = await distancia()
  await page.getByRole('button', { name: 'Apagar Distância' }).click()
  await expect(lista(page)).toHaveCount(2)
  await expect.poll(() => s.itens.length).toBe(2)
  await page.keyboard.press('Control+z')
  await expect(lista(page)).toHaveCount(3)
  await expect.poll(() => s.itens.length).toBe(3)
  expect(await distancia()).toBe(comprimento)
})

test('arrastar a ponta de uma medida que voltou muda o valor no quadro e na lista, e grava', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await expect.poll(() => s.itens.length).toBe(1)
  const antes = structuredClone(s.itens[0])
  await page.reload()
  await painelMedidas(page)
  await expect(lista(page)).toHaveCount(1, { timeout: 90_000 })
  const noTraco = noQuadro(page).filter({ hasText: /^\d+,\d\d mm/ })
  await expect(noTraco).toHaveCount(1) // o exame abre no mesmo corte
  const comprimento = numero(await lista(page).innerText())
  await arrastar(page, /^Distância/, 'axial', [0.6, 0.3], [0.7, 0.3])
  await expect(lista(page)).toHaveCount(1)
  await expect.poll(() => s.itens[0].pontos[1][0]).toBeGreaterThan(antes.pontos[1][0] + 5)
  expect(s.itens[0].pontos[0]).toEqual(antes.pontos[0])
  const depois = numero(await lista(page).innerText())
  expect(depois).toBeGreaterThan(comprimento * 1.2)
  expect(numero((await noTraco.textContent())!)).toBe(depois)
})

test('escala calibrada depois: a medida continua no mesmo lugar e o valor acompanha', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await expect.poll(() => s.itens.length).toBe(1)
  const antes = numero(await lista(page).innerText())
  const pixels = Math.hypot(...[0, 1].map((i) => s.itens[0].pontos[0][i] - s.itens[0].pontos[1][i]))
  s.mmPorPixel = (antes / pixels) * 2
  await page.reload()
  await painelMedidas(page)
  await expect(lista(page)).toHaveCount(1, { timeout: 90_000 })
  const depois = numero(await lista(page).innerText())
  expect(Math.abs(depois - antes * 2)).toBeLessThan(0.03)
  await page.getByRole('button', { name: /^Ir para a medida 1/ }).click()
  await expect(noQuadro(page).filter({ hasText: /^\d+,\d\d mm/ })).toHaveCount(1)
  await page.waitForTimeout(1500)
  expect(numero((await noQuadro(page).filter({ hasText: /^\d+,\d\d mm/ }).textContent())!)).toBe(depois)
  console.log(`antes ${antes} mm; com o dobro da escala ${depois} mm`)
})

test('sem rede: avisa, não perde ao fechar e reabrir o exame, e grava quando volta', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await expect(page.getByText('As medidas desta série ficam guardadas.')).toBeVisible()
  s.foraDoAr = true
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await expect(page.getByRole('alert').filter({ hasText: 'As medidas não foram salvas' })).toBeVisible()
  await foto(page, 'rdx-036-sem-rede')
  s.foraDoAr = false
  await page.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect.poll(() => s.itens.length).toBe(1)
  await expect(page.getByRole('alert').filter({ hasText: 'As medidas não foram salvas' })).toHaveCount(0)
})
