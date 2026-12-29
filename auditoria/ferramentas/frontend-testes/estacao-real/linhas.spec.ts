// RDX-197: ocultar as linhas, andar nos cortes e mostra-las de novo nao pode mover a imagem.
// RDX-203 e RDX-210: o botao e a tela dizem a mesma coisa; girar e restaurar devolve os cortes.
import { expect, test, type Page } from '@playwright/test'
import { CALIBRADO, CORONAL, INCLINADO, SAGITAL, abrir, foto, irParaCorte } from './apoio'

const PLANOS = ['axial', 'sagital', 'coronal'] as const
const cortes = (page: Page) => Promise.all(PLANOS.map((p) => page.locator(`[data-barra-cortes="${p}"]`).inputValue()))

for (const [nome, estudo] of [['axial', CALIBRADO], ['coronal', CORONAL], ['sagital', SAGITAL]] as const) {
  test(`série ${nome}: mostrar as linhas mantém cada plano no corte em que estava`, async ({ page }) => {
    await abrir(page, estudo)
    const linhas = page.locator('[data-teste="alternar-linhas"]')
    for (const mudado of PLANOS) {
      await linhas.click()
      await expect(linhas).toHaveAttribute('aria-pressed', 'false')
      const antes = await cortes(page)
      antes[PLANOS.indexOf(mudado)] = '30'
      await irParaCorte(page, mudado, 30)
      await expect.poll(() => cortes(page)).toEqual(antes)
      await linhas.click()
      await expect(linhas).toHaveAttribute('aria-pressed', 'true')
      await page.waitForTimeout(600) // o motor avisa o corte no desenho seguinte
      expect(await cortes(page), `mudou o ${mudado}`).toEqual(antes)
      // e com elas a vista, andar num plano tambem so move aquele
      antes[PLANOS.indexOf(mudado)] = '34'
      await irParaCorte(page, mudado, 34)
      await page.waitForTimeout(600)
      expect(await cortes(page), `linhas a vista, mudou o ${mudado}`).toEqual(antes)
    }
  })

  // com as linhas ocultas, escolher a ferramenta Linhas a religa por outro caminho
  test(`série ${nome}: voltar à ferramenta Linhas, com elas ocultas, mantém os cortes`, async ({ page }) => {
    await abrir(page, estudo)
    const ferramenta = (n: RegExp) => page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: n }).click()
    await page.locator('[data-teste="alternar-linhas"]').click()
    await ferramenta(/^Distância/)
    const antes = await cortes(page)
    antes[0] = '41'
    await irParaCorte(page, 'axial', 41)
    await expect.poll(() => cortes(page)).toEqual(antes)
    await ferramenta(/^Linhas/)
    await page.waitForTimeout(600)
    expect(await cortes(page)).toEqual(antes)
  })
}

const barra = (page: Page, nome: RegExp) => page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('button', { name: nome })
/** as cores das linhas desenhadas num quadro */
const cores = (page: Page, plano: string) => page.locator(`[data-plano="${plano}"]`).evaluate((q) => [...new Set([...q.querySelectorAll('svg line')].map((l) => l.getAttribute('stroke')))])
const [VERMELHO, AMARELO, VERDE] = ['#f87171', '#facc15', '#4ade80']
/** gira 20 graus pelo teclado (com o foco numa caixa, as teclas seriam dela) */
async function girar(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('{')
  await page.waitForTimeout(600)
}
const restaurar = async (page: Page) => { await page.getByRole('button', { name: 'Restaurar ângulos' }).first().click(); await page.waitForTimeout(600) }
const maximos = (page: Page) => Promise.all(PLANOS.map((p) => page.locator(`[data-barra-cortes="${p}"]`).getAttribute('max')))
async function porCortes(page: Page, alvo: string[]) {
  for (const [i, p] of PLANOS.entries()) await irParaCorte(page, p, Number(alvo[i]))
  await expect.poll(() => cortes(page)).toEqual(alvo)
}

for (const [nome, estudo] of [['axial', CALIBRADO], ['inclinada', INCLINADO], ['coronal', CORONAL], ['sagital', SAGITAL]] as const) {
  test(`série ${nome}: girar em cada quadro e restaurar devolve os três cortes`, async ({ page }) => {
    await abrir(page, estudo)
    const total = await maximos(page)
    for (const plano of PLANOS) {
      await page.locator(`[data-plano="${plano}"]`).click({ button: 'right', position: { x: 150, y: 150 } }) // escolhe o quadro sem mover as linhas
      const antes = ['45', '50', '33']
      await porCortes(page, antes)
      await girar(page)
      expect(await maximos(page), `girou no ${plano}`).not.toEqual(total)
      await restaurar(page)
      expect(await cortes(page), `girou no ${plano}`).toEqual(antes)
      expect(await maximos(page), `girou no ${plano}`).toEqual(total)
    }
  })

  test(`série ${nome}: com as linhas ocultas, ou depois de desfazer, o giro é em volta do corte de agora`, async ({ page }) => {
    await abrir(page, estudo)
    const antes = ['25', '80', '55']
    await page.locator('[data-teste="alternar-linhas"]').click()
    await porCortes(page, antes)
    await girar(page)
    await restaurar(page)
    expect(await cortes(page), 'linhas ocultas').toEqual(antes)
    await page.locator('[data-teste="alternar-linhas"]').click()
    await page.getByRole('button', { name: 'Ângulo', exact: true }).click()
    await girar(page)
    await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
    await girar(page)
    await restaurar(page)
    expect(await cortes(page), 'depois de desfazer').toEqual(antes)
  })
}

test('linhas ocultas: Esc e soltar a ferramenta não as trazem de volta; escolher Linhas mostra, e o botão diz', async ({ page }) => {
  await abrir(page)
  const botao = page.locator('[data-teste="alternar-linhas"]')
  expect((await cores(page, 'axial')).filter((c) => c === AMARELO || c === VERDE)).toHaveLength(2)
  await botao.click()
  const some = () => expect.poll(async () => (await cores(page, 'axial')).filter((c) => c === AMARELO || c === VERDE)).toEqual([])
  await some()
  await barra(page, /^Distância/).click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  await expect(botao).toHaveAttribute('aria-pressed', 'false')
  await some()
  await barra(page, /^Distância/).click()
  await barra(page, /^Distância/).click()
  await page.waitForTimeout(600)
  await some()
  await barra(page, /^Linhas/).click() // ja e a ferramenta atual: antes, este clique nao fazia nada
  await expect(botao).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await cores(page, 'axial')).filter((c) => c === AMARELO || c === VERDE)).toHaveLength(2)
})

test('série coronal: a linha do Axial é vermelha, como diz o guia', async ({ page }) => {
  await abrir(page, CORONAL)
  // o 1o quadro mostra o coronal, e o quadro "coronal" mostra o axial
  await expect.poll(() => cores(page, 'axial')).toContain(VERMELHO)
  expect(await cores(page, 'axial')).not.toContain(VERDE)
  expect(await cores(page, 'coronal')).toContain(VERDE)
  const ponto = (plano: string) => page.locator(`[data-plano="${plano}"] [data-nome-do-plano] span`).first().evaluate((e) => getComputedStyle(e).backgroundColor)
  expect(await ponto('coronal')).toBe('rgb(248, 113, 113)')
  expect(await ponto('axial')).toBe('rgb(74, 222, 128)')
  await foto(page, 'rdx-210-cores-coronal')
})
