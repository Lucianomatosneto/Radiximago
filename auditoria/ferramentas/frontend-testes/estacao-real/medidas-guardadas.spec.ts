// RDX-036 (R-02) no motor de verdade: as medidas voltam depois de recarregar a
// pagina, no mesmo corte e com o mesmo valor, e acompanham a escala calibrada.
// O servidor das medidas e simulado aqui, com a regra da versao do de verdade.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, abrir, foto, irParaCorte } from './apoio'

interface Item { uid: string; tipo: string; nome: string; texto: string; corte: number | null; pontos: number[][]; rotulo: number[] | null; media: number | null }

async function guardar(page: Page) {
  const s = { itens: [] as Item[], versao: 0, puts: 0, foraDoAr: false, demora: 0, mmPorPixel: null as number | null, pessoa: 1, respostas: [] as number[], antigas: [] as { id: number; salva_em: string; medidas: Item[] }[] }
  const cabecalhos = () => ({
    'access-control-allow-origin': 'http://127.0.0.1:3790', 'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, PUT, OPTIONS',
  })
  await page.route('**/medidas/serie/**', async (r) => {
    if (s.foraDoAr) return r.abort()
    if (s.demora && r.request().method() === 'GET') await new Promise((ok) => setTimeout(ok, s.demora))
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cabecalhos() })
    if (r.request().url().endsWith('/versoes')) return r.fulfill({ headers: cabecalhos(), json: { itens: s.antigas } })
    if (r.request().method() === 'PUT') {
      const corpo = r.request().postDataJSON() as { itens: Item[]; versao: number }
      s.puts += 1
      // o servidor de verdade recusa medida repetida (422)
      const status = new Set(corpo.itens.map((i) => i.uid)).size !== corpo.itens.length ? 422 : corpo.versao !== s.versao ? 409 : 200
      s.respostas.push(status)
      if (status !== 200) return r.fulfill({ status, headers: cabecalhos(), json: {} })
      if (s.itens.length > 0) s.antigas.unshift({ id: s.versao, salva_em: new Date().toISOString(), medidas: s.itens })
      Object.assign(s, { itens: corpo.itens, versao: s.versao + 1 })
    }
    return r.fulfill({ headers: cabecalhos(), json: { autor: `Pessoa ${s.pessoa}`, autor_id: s.pessoa, itens: s.itens, versao: s.versao, salva_em: s.versao ? new Date().toISOString() : null } })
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
  const botao = page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: ferramenta })
  if ((await botao.getAttribute('aria-pressed')) !== 'true') await botao.click() // clicar de novo desligaria
  await page.mouse.move(...(await ponto(page, plano, ...de)))
  await page.mouse.down()
  await page.mouse.move(...(await ponto(page, plano, ...ate)), { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(600)
}
const numero = (texto: string) => Number(texto.match(/([\d.]+,\d+) mm/)![1].replace(',', '.'))
const valores = async (page: Page) => (await lista(page).allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).sort()

const irPara = (page: Page, endereco: string) =>
  page.evaluate((e) => (window as unknown as { next: { router: { push: (e: string) => void } } }).next.router.push(e), endereco)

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
  // o motor calcula o valor ao desenhar: espera a lista e o quadro chegarem ao mesmo
  await expect.poll(async () => numero(await lista(page).innerText())).toBeGreaterThan(comprimento * 1.2)
  await expect.poll(async () => numero((await noTraco.textContent())!) - numero(await lista(page).innerText())).toBe(0)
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
  const tentar = page.getByRole('button', { name: 'Tentar de novo' })
  await expect(tentar).toBeVisible()
  s.foraDoAr = false
  // em maquina lenta a nova tentativa automatica (5 s) pode gravar antes do clique,
  // e o botao some: tambem vale (o clique sozinho e conferido em telas/estacao.test.tsx)
  await tentar.click({ timeout: 3000 }).catch(() => undefined)
  await expect.poll(() => s.itens.length).toBe(1)
  await expect(page.getByRole('alert').filter({ hasText: 'As medidas não foram salvas' })).toHaveCount(0)
})

test('outra pessoa entra sem recarregar a página: não vê nem recebe as medidas da anterior', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await page.getByRole('textbox', { name: 'Nome da medida 1' }).fill('segredo da Ana')
  await expect.poll(() => s.itens[0]?.nome).toBe('segredo da Ana')
  await irPara(page, '/banco-imagens')
  await expect(page.locator('[data-estacao]')).toHaveCount(0, { timeout: 60_000 })
  Object.assign(s, { itens: [], versao: 0, pessoa: 2, antigas: [] })
  await irPara(page, `/estacao?estudo=${CALIBRADO}`)
  await painelMedidas(page)
  await expect(page.getByText('Só você vê estas medidas. Autor: Pessoa 2.')).toBeVisible({ timeout: 90_000 })
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.7], [0.6, 0.7])
  await expect.poll(() => s.itens.length).toBe(1)
  await expect(lista(page)).toHaveCount(1)
  expect(s.itens[0].nome).toBe('')
})

// RDX-145: numa maquina lenta, a medida ia para o servidor pela metade, antes do 1o desenho dela
test('máquina lenta, com o botão do mouse apertado: nada é gravado até a medida terminar', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await expect(page.getByText('As medidas desta série ficam guardadas.')).toBeVisible()
  await page.getByRole('button', { name: /^Distância/ }).first().click()
  const [de, ate] = [await ponto(page, 'axial', 0.3, 0.3), await ponto(page, 'axial', 0.6, 0.3)]
  await page.mouse.move(...de)
  // cada desenho da tela demora 1,5 s: mais que a espera para gravar (0,6 s)
  await page.evaluate(() => {
    const w = window as unknown as { rapido: typeof requestAnimationFrame }
    w.rapido = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (f) => window.setTimeout(() => w.rapido(f), 1500)
  })
  await page.mouse.down()
  await page.waitForTimeout(3500)
  expect(s.puts).toBe(0)
  await page.evaluate(() => { window.requestAnimationFrame = (window as unknown as { rapido: typeof requestAnimationFrame }).rapido })
  await page.mouse.move(...ate, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => s.itens.length).toBe(1)
  expect(s.antigas).toEqual([])
})

test('apagar, voltar à versão anterior e Ctrl+Z: nada em dobro, e continua gravando', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await expect.poll(() => s.itens.length).toBe(1)
  await page.getByRole('button', { name: 'Apagar Distância' }).click()
  await expect.poll(() => s.itens.length).toBe(0)
  // uma medida, uma gravacao: se houver duas, a mensagem mostra o que mudou entre elas
  expect(s.antigas.map((v) => v.medidas), JSON.stringify(s.antigas)).toHaveLength(1)
  await page.getByRole('button', { name: 'Versões anteriores' }).click()
  await page.getByRole('button', { name: /^Voltar às medidas de/ }).click()
  await expect(lista(page)).toHaveCount(1)
  await page.locator('[data-plano="axial"]').hover()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(1000)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.7], [0.6, 0.7])
  await expect(lista(page)).toHaveCount(2)
  await expect.poll(() => s.itens.length).toBe(2)
  expect(s.respostas.every((x) => x === 200), s.respostas.join(' ')).toBe(true)
})

test('medida feita com o exame ainda chegando é gravada junto com as que já havia', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await arrastar(page, /^Distância/, 'axial', [0.3, 0.3], [0.6, 0.3])
  await expect.poll(() => s.itens.length).toBe(1)
  // segura os ultimos cortes: o exame fica "carregando", ja com imagem
  const soltar: (() => void)[] = []
  let segurando = true
  await page.route(/instances\/[\d.]+\.7\d\/frames/, async (r) => {
    if (segurando) await new Promise<void>((ok) => soltar.push(ok))
    return r.continue()
  })
  await page.reload()
  await painelMedidas(page)
  await expect(page.getByText(/^Medidas salvas às/)).toBeVisible({ timeout: 90_000 })
  await expect.poll(() => soltar.length, { timeout: 60_000 }).toBeGreaterThan(5)
  await arrastar(page, /^Distância/, 'sagital', [0.3, 0.7], [0.45, 0.65]) // o axial mostra uma previa ate o fim
  await expect.poll(() => s.itens.length).toBe(2)
  segurando = false
  soltar.forEach((f) => f())
  await expect(lista(page)).toHaveCount(2, { timeout: 60_000 })
  await page.waitForTimeout(1500)
  expect(s.itens).toHaveLength(2)
})

const seta = async (page: Page, texto: string | null) => {
  await arrastar(page, /^Seta/, 'axial', [0.2, 0.65], [0.35, 0.8])
  const campo = page.getByRole('dialog', { name: 'Texto da seta' })
  await expect(campo).toBeVisible()
  if (texto === null) return
  await campo.getByRole('textbox').fill(texto)
  await campo.getByRole('textbox').press('Enter')
  await expect(campo).toHaveCount(0)
}

test('o texto da seta volta com ela', async ({ page }) => {
  const s = await guardar(page)
  await abrir(page)
  await painelMedidas(page)
  await seta(page, 'canal')
  await expect.poll(() => s.itens[0]?.texto).toBe('canal')
  await page.reload()
  await painelMedidas(page)
  await expect(lista(page)).toHaveCount(1, { timeout: 90_000 })
  await expect(lista(page)).toContainText('canal')
  await expect(noQuadro(page).filter({ hasText: 'canal' })).toHaveCount(1)
  await page.waitForTimeout(1000)
  expect(s.itens[0].texto).toBe('canal')
})

// a lista chega (rede lenta) ou muda (outra janela) com o campo do texto aberto
for (const caso of ['lista atrasada', 'outra janela gravou'] as const) {
  test(`campo do texto da seta aberto e ${caso}: a seta fica, com o texto, e medir continua`, async ({ page }) => {
    const erros: string[] = []
    page.on('pageerror', (e) => erros.push(e.message))
    const s = await guardar(page)
    await abrir(page)
    await painelMedidas(page)
    await arrastar(page, /^Distância/, 'axial', [0.2, 0.2], [0.45, 0.2])
    await expect.poll(() => s.itens.length).toBe(1)
    const outra = { ...structuredClone(s.itens[0]), uid: 'outra-janela', nome: 'outra' }
    if (caso === 'lista atrasada') {
      s.demora = 9000
      await page.reload()
      await painelMedidas(page)
      await page.waitForTimeout(3500)
      await seta(page, null)
      await expect(page.getByText(/^Medidas salvas às/)).toBeVisible({ timeout: 30_000 })
    } else {
      // a gravacao e recusada, e a lista juntada so chega com o campo aberto
      Object.assign(s, { itens: [...s.itens, outra], versao: s.versao + 5, demora: 5000 })
      await arrastar(page, /^Distância/, 'axial', [0.2, 0.9], [0.45, 0.9])
      await seta(page, null)
      const gravacoes = s.puts
      await expect.poll(() => s.puts, { timeout: 15_000 }).toBeGreaterThan(gravacoes)
      expect(s.respostas).toContain(409)
    }
    await page.waitForTimeout(1000)
    const campo = page.getByRole('dialog', { name: 'Texto da seta' })
    await campo.getByRole('textbox').fill('canal')
    await campo.getByRole('textbox').press('Enter')
    await expect(campo).toHaveCount(0)
    const antes = caso === 'lista atrasada' ? 2 : 4
    await expect(lista(page)).toHaveCount(antes)
    await expect.poll(() => s.itens.map((i) => i.texto).filter(Boolean)).toEqual(['canal'])
    await arrastar(page, /^Distância/, 'sagital', [0.2, 0.75], [0.35, 0.65])
    await expect(lista(page)).toHaveCount(antes + 1)
    await expect.poll(() => s.itens.length).toBe(antes + 1)
    expect(erros).toEqual([])
  })
}

for (const graus of [20, -35]) test(`série inclinada ${graus}°: o corte da medida é o número que o quadro mostra`, async ({ page }) => {
  const s = await guardar(page)
  const [cos, sen] = [Math.cos((graus * Math.PI) / 180), Math.sin((graus * Math.PI) / 180)]
  await page.route('**/dicom-web/**/metadata', async (r) => {
    const cortes = (await (await r.fetch()).json()) as Record<string, { Value: number[] }>[]
    for (const c of cortes) {
      const [x, y, z] = c['00200032'].Value
      c['00200037'].Value = [1, 0, 0, 0, cos, sen]
      c['00200032'].Value = [x, y * cos - z * sen, y * sen + z * cos]
    }
    return r.fulfill({ contentType: 'application/dicom+json', json: cortes })
  })
  await abrir(page)
  await painelMedidas(page)
  const numeroNoQuadro = async (plano: string) => Number((await page.locator(`[data-plano="${plano}"]`).innerText()).match(/(\d+)\/\d+ ·/)![1])
  const vistos: string[] = []
  for (const plano of ['axial', 'sagital', 'coronal'] as const) {
    const total = Number(await page.locator(`[data-barra-cortes="${plano}"]`).getAttribute('max'))
    // perto do comeco e do fim e onde o arredondamento errava por um
    for (const corte of plano === 'coronal' ? [2, 20, 33, 50, 77, 100, 120, total - 1] : [7, Math.round(total * 0.77)]) {
      await irParaCorte(page, plano, corte)
      const antes = s.itens.map((m) => m.uid)
      await arrastar(page, /^Distância/, plano, [0.1, 0.88], [0.25, 0.92])
      await expect.poll(() => s.itens.length, `${plano} ${corte}`).toBe(antes.length + 1)
      expect(s.itens.find((m) => !antes.includes(m.uid))!.corte, plano).toBe(await numeroNoQuadro(plano))
      vistos.push(`${plano} ${corte}`)
    }
  }
  console.log(`${graus} graus, conferidos: ${vistos.join(', ')}`)
  const gravadas = s.puts
  await page.reload()
  await painelMedidas(page)
  await expect(lista(page)).toHaveCount(s.itens.length, { timeout: 90_000 })
  await page.waitForTimeout(1500)
  expect(s.puts).toBe(gravadas) // so reabrir nao muda numero nenhum
})
