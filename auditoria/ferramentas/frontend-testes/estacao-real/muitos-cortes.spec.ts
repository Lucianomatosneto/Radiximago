// RDX-100: 16 dentes num exame (1760 cortes pintados). O servidor manda o desenho com a
// transparencia do proprio PNG: no navegador de verdade, ele tem de aparecer no lugar
// certo, e pintar por cima nao pode perder nada do que ja estava la.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { foto, irParaCorte, medir } from './apoio'
import { abrirEstacao, CORTE_DA_ESFERA, CORTES, LADO, type Guardada } from './apoio-pintura'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 987 } })
const { mascara, pontos } = JSON.parse(readFileSync(path.join(__dirname, '../../../../backend/tests/dados/mascara_para_exibir.json'), 'utf8')) as { mascara: string; pontos: number }

test('RDX-100: com 1760 cortes pintados, a pintura do servidor aparece no lugar e o traço novo se soma a ela', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  for (let k = 0; k < 22; k += 1) for (let corte = 0; corte < CORTES; corte += 1) {
    guardadas.push({ id: guardadas.length + 1, curation_id: 101, nome: `Estrutura ${k + 1}`, dente: null, cor: '#e69f00', plano: 'axial', corte, mascara, pixels: pontos, largura: LADO, altura: LADO, atualizado_em: '2026-12-27T00:00:00Z' } as Guardada)
  }
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await irParaCorte(page, 'axial', CORTE_DA_ESFERA)
  const pintura = page.locator(`[data-quadro-pintura="axial"][data-corte="${CORTE_DA_ESFERA}"] [data-pintura]`)
  await expect(pintura).toBeVisible()
  await page.getByRole('button', { name: 'Pintar Estrutura 22' }).click()
  await expect(page.getByText('Pintando: Estrutura 22').first()).toBeVisible()

  /** os pontos de um desenho: quantos, e quantos dentro do L */
  const ler = (src: string) => page.evaluate(async (s) => {
    const img = new Image()
    img.src = s
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    const x = c.getContext('2d')!
    x.drawImage(img, 0, 0)
    const { data } = x.getImageData(0, 0, c.width, c.height)
    let [n, noL] = [0, 0]
    for (let i = 0; i < c.width * c.height; i += 1) if (data[i * 4 + 3] > 127) {
      const [col, lin] = [i % c.width, Math.floor(i / c.width)]
      n += 1
      if (lin >= 20 && lin < 60 && col >= 30 && (col < 35 || (lin >= 55 && col < 50))) noL += 1
    }
    return { n, noL }
  }, src)
  // a folha da estrutura na tela, com o mesmo tamanho da mascara
  const naTela = () => pintura.evaluate((e) => {
    const folhas = Array.from((e.closest('[data-quadro-pintura]') ?? e).querySelectorAll('canvas')).filter((c) => c.width === 120 && c.height === 120)
    return folhas.map((c) => c.toDataURL('image/png'))
  })
  await expect.poll(async () => (await Promise.all((await naTela()).map(ler))).filter((d) => d.n === pontos && d.noL === pontos).length).toBe(22)
  await foto(page, 'rdx-100-muitos-cortes')

  // um traco no meio da esfera, fora do L
  const e = (await medir(page, 'axial', 'esfera'))!
  const q = (await page.locator('[data-plano="axial"] canvas').first().boundingBox())!
  await page.mouse.move(q.x + e.x + 25, q.y + e.y)
  await page.mouse.down()
  await page.mouse.up()
  const s = guardadas.find((x) => x.nome === 'Estrutura 22' && x.corte === CORTE_DA_ESFERA - 1)!
  await expect.poll(() => s.mascara === mascara).toBe(false)
  const depois = await ler(s.mascara)
  expect(depois.noL).toBe(pontos) // nada do que havia saiu
  expect(depois.n).toBeGreaterThan(pontos)
})
