// RDX-311: Imagens selecionadas com 10 e com 20 imagens no visualizador nativo, com o motor de
// verdade. O navegador aceita 16 areas de desenho por pagina; com uma por imagem, as primeiras
// eram derrubadas e ficavam pretas. Aqui todas dividem uma, e giro, zoom e marcacao de um quadro
// nao mexem nos vizinhos.
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { responder } from './simular'

// o oval em volta da esfera do exame sintetico (centro 20, 20 e raio 8, num corte de 60 x 60 mm)
const ESFERA = { id: 'e', tipo: 'oval', x: 12 / 60, y: 12 / 60, largura: 16 / 60, altura: 16 / 60, achado: 'carie' }
const CILINDRO = { id: 'c', tipo: 'oval', x: 36 / 60, y: 34 / 60, largura: 16 / 60, altura: 16 / 60, achado: 'carie' }
const imagem = (n: number) => ({
  curation_id: 100 + n, numero: 100 + n, tipo_radiografia: 'tomografia', cortes: 80, achado_principal: 'carie', descricao_didatica: `Imagem sintética ${n}.`,
  // so os dois exames axiais, para a esfera estar no mesmo lugar em todos
  salvo_em: '2026-11-01T10:00:00Z', viewer_url: `http://127.0.0.1:3790/viewer?StudyInstanceUIDs=1.2.826.0.1.3680043.10.1338.${1 + (n % 2)}`, marcacoes: [ESFERA, CILINDRO], dentes: [36],
})

async function abrirMosaico(page: Page, total: number) {
  await page.addInitScript(() => {
    const w = window as unknown as { areas: number; perdidas: number }
    w.areas = 0
    w.perdidas = 0
    const vistas = new WeakSet<object>()
    for (const Tela of [HTMLCanvasElement, OffscreenCanvas] as { prototype: { getContext: (...a: unknown[]) => unknown } }[]) {
      const original = Tela.prototype.getContext
      Tela.prototype.getContext = function (this: EventTarget, ...a: unknown[]) {
        const area = original.apply(this, a)
        if (a[0] === 'webgl2' && area && !vistas.has(this)) {
          vistas.add(this)
          w.areas += 1
          this.addEventListener('webglcontextlost', () => { w.perdidas += 1 })
        }
        return area
      }
    }
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.route('**/saved-images/', (r) => responder(r, { itens: Array.from({ length: total }, (_, k) => imagem(k + 1)) }))
  await page.goto('/minhas-imagens')
  for (let n = 1; n <= total; n += 1) await page.getByRole('checkbox', { name: new RegExp(`(#|n°)${n}$`) }).press('Space')
  await page.getByRole('button', { name: new RegExp(`Ver ${total}( |$)`) }).click()
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click()
  // a 1a imagem aberta e a tela cheia pronta: antes disso a tela muda de tamanho e engole o clique
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByRole('button', { name: /Sair da tela cheia/ })).toBeVisible()
}

const quadro = (page: Page, k: number) => page.locator(`[data-celula="${k}"]`)
/** leva todos os quadros ao corte do meio da esfera (o exame de ensaio tem 80 cortes) */
async function irParaEsfera(page: Page, total: number) {
  await expect(page.getByTestId('visor-nativo-2d').getByRole('slider')).toHaveCount(total, { timeout: 120_000 })
  for (let k = 0; k < total; k += 1) await quadro(page, k).getByRole('slider').fill('40')
}

/** brilho da imagem no centro da marcacao `m` (0 ou 1) e num canto do quadro dela, em cada quadro */
const brilhos = (page: Page, m = 0) => page.evaluate((marca) => [...document.querySelectorAll('[data-celula]')].map((c) => {
  const tela = c.querySelector('canvas')!
  const r = tela.getBoundingClientRect()
  const oval = c.querySelectorAll(':scope svg > g path')[marca]?.getBoundingClientRect()
  if (!oval || !tela.width) return null
  const tom = (x: number, y: number) => tela.getContext('2d')!.getImageData(Math.round((x - r.left) * tela.width / r.width), Math.round((y - r.top) * tela.height / r.height), 1, 1).data[0]
  return { dentro: tom(oval.left + oval.width / 2, oval.top + oval.height / 2), fora: tom(oval.left + 1, oval.top + 1) }
}), m)
const desenhos = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLCanvasElement>('[data-celula] canvas')].map((c) => c.toDataURL()))
const areas = (page: Page) => page.evaluate(() => { const { areas: abertas, perdidas } = window as unknown as { areas: number; perdidas: number }; return { abertas, perdidas } })
/** quadros girados 90 graus: a marcacao 1, que fica a esquerda da 2, passa para a direita dela */
const deitadas = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-celula]')].flatMap((c, k) => {
  const [um, dois] = [...c.querySelectorAll(':scope svg > g path')].map((p) => p.getBoundingClientRect().left)
  return um > dois ? [k] : []
}))
async function tudoDesenhado(page: Page, total: number, m = 0) {
  await expect.poll(async () => (await brilhos(page, m)).filter((b) => b && b.dentro > 90 && b.fora < 40).length, { timeout: 60_000, message: 'quadros com a esfera dentro da marcação' }).toBe(total)
}

test('10 imagens: todas desenhadas, com a marcação no lugar; girar, ampliar e isolar só mexem no quadro escolhido', async ({ page }) => {
  await abrirMosaico(page, 10)
  const deAntes = (await areas(page)).perdidas // a biblioteca experimenta a placa ao ligar, e solta
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '10 imagens', exact: true }).click()
  await expect(page.locator('iframe')).toHaveCount(0)
  await irParaEsfera(page, 10)
  await tudoDesenhado(page, 10)
  await tudoDesenhado(page, 10, 1)
  await foto(page, 'rdx-311-mosaico-10')

  // girar o 4o quadro: a marcacao acompanha, e os outros continuam iguais
  await quadro(page, 3).locator('canvas').click({ position: { x: 20, y: 90 } })
  await page.waitForTimeout(500)
  const antes = await desenhos(page)
  await page.keyboard.press('r')
  await page.locator('[data-acao="cancelar"]').click() // so nesta tela
  await expect.poll(async () => (await desenhos(page))[3]).not.toBe(antes[3])
  await tudoDesenhado(page, 10)
  expect(await deitadas(page)).toEqual([3])
  const depois = await desenhos(page)
  expect(depois.map((d, k) => d !== antes[k])).toEqual(antes.map((_, k) => k === 3))

  // a janela mudou de tamanho: todos se reenquadram, com a marcacao no lugar
  // (em tela cheia, o navegador do GitHub nao deixa mudar a janela)
  await page.getByRole('button', { name: /Sair da tela cheia/ }).click()
  await expect(page.getByRole('button', { name: /Sair da tela cheia/ })).toHaveCount(0)
  await page.setViewportSize({ width: 1200, height: 700 })
  await expect.poll(async () => (await desenhos(page))[0]).not.toBe(antes[0])
  await tudoDesenhado(page, 10)
  expect(await deitadas(page), 'o giro continua depois de mudar o tamanho').toEqual([3])

  // isolar pelo clique na marcacao: so ela fica, so naquele quadro
  await quadro(page, 5).locator('svg > g').first().locator('text').click()
  await expect(quadro(page, 5).locator('svg > g')).toHaveCount(1)
  await expect(quadro(page, 6).locator('svg > g')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(quadro(page, 5).locator('svg > g')).toHaveCount(2)

  const { abertas, perdidas } = await areas(page)
  expect(perdidas).toBe(deAntes)
  expect(abertas).toBeLessThanOrEqual(6)
})

test('20 imagens, o maior tamanho do seletor: nenhuma fica preta', async ({ page }) => {
  await abrirMosaico(page, 20)
  const deAntes = (await areas(page)).perdidas // a biblioteca experimenta a placa ao ligar, e solta
  await page.getByTitle('Layout da tela: quantas imagens lado a lado').click()
  await page.getByRole('button', { name: '4 linhas por 5 colunas' }).click() // a grade descia ao passar o mouse, e o clique se perdia
  await irParaEsfera(page, 20)
  await tudoDesenhado(page, 20)
  await foto(page, 'rdx-311-mosaico-20')
  expect((await areas(page)).perdidas).toBe(deAntes)
})
