// RDX-362: cor pela densidade no 3D da estrutura, leitura no ponto e os tres cortes no mesmo ponto. Com o vtk.js,
// o WebGL e o motor dos cortes reais. A estrutura e artificial: uma bola de 1500 HU com a frente a 900.
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 }, acceptDownloads: true })
const E = 0.5
const N = 32
const RAIO = 7
const ORIGEM = [20, 18, 12]
// onde o exame da bancada comeca no paciente (servidor_dicomweb_teste.py)
const GRADE = [0, 0, 0]
const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-28T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}
function bola(comTons: boolean) {
  const bits = Buffer.alloc(Math.ceil(N ** 3 / 8))
  const tons: number[] = []
  const meio = (N - 1) / 2
  for (let z = 0, i = 0; z < N; z += 1) for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1, i += 1) {
    if (Math.hypot(x - meio, y - meio, z - meio) * E > RAIO) continue
    bits[i >> 3] |= 1 << (i & 7)
    tons.push((y - meio) * E < -3.5 ? 900 : 1500)
  }
  return {
    curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 28 }, interpolado: true, dimensoes: [N, N, N], espacamento_mm: [E, E, E], origem_mm: ORIGEM,
    voxels_pintados: tons.length, volume_mm3: tons.length * E ** 3, calibrado: false, dados: bits.toString('base64'), grade_paciente_mm: GRADE,
    ...(comTons ? { tons: Buffer.from(Int16Array.from(tons).buffer).toString('base64'), tons_em_hu: false } : {}),
  }
}
/** a cor no meio da foto baixada, e o tamanho dela */
async function daFoto(page: Page) {
  const [arquivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Foto do 3D (PNG)' }).click()])
  const png = (await readFile((await arquivo.path())!)).toString('base64')
  return page.evaluate(async (dados) => {
    const img = new Image()
    img.src = `data:image/png;base64,${dados}`
    await img.decode()
    const x = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
    x.drawImage(img, 0, 0)
    const em = (a: number, b: number) => [...x.getImageData(Math.round(a), Math.round(b), 1, 1).data.slice(0, 3)]
    const area = document.querySelector('[data-testid="area-3d"]')!.getBoundingClientRect()
    const escala = img.width / area.width
    return { meio: em(img.width / 2 + 12 * escala, (area.height / 2) * escala + 12 * escala), sobra: Math.round(img.height / escala - area.height) }
  }, png)
}

test('densidade: a frente menos densa fica azul, a leitura dá 60%, e os três cortes vão ao ponto', async ({ page }) => {
  test.setTimeout(240_000)
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  const pedidos: string[] = []
  await page.route('**/ficha/101/estrutura3d**', (r) => { pedidos.push(r.request().url()); return responder(r, bola(r.request().url().includes('tons=true'))) })
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  const comum = await daFoto(page)
  expect(Math.max(...comum.meio) - Math.min(...comum.meio)).toBeLessThan(25) // sem cor, como sempre
  expect(Math.abs(comum.sobra)).toBeLessThan(2)
  expect(pedidos.join()).not.toContain('tons')

  await janela.getByRole('checkbox', { name: /Colorir pela densidade/ }).check()
  await expect(janela.getByRole('img', { name: /Legenda/ })).toBeVisible()
  await expect(janela.getByText(/a profundidade em milímetros é aproximada/)).toBeVisible()
  await expect.poll(async () => { const { meio } = await daFoto(page); return meio[2] - meio[0] }).toBeGreaterThan(60) // azul
  expect((await daFoto(page)).sobra).toBeGreaterThan(40) // a legenda vai embaixo
  expect(await ilegiveis(page, '[role=dialog]')).toEqual([])
  await foto(page, 'rdx-362-frente')

  // toque no meio: 60%
  const area = (await page.getByTestId('area-3d').boundingBox())!
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
  const leitura = janela.locator('[data-leitura]')
  await expect(leitura).toHaveText(/^(59|60|61)% do miolo · ≈ (8[89]\d|9[01]\d) HU$/)
  // o valor e o caminho para os cortes estao a vista, sem rolar, em toda largura
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  for (const [width, height] of [[1366, 768], [700, 700], [390, 844], [1278, 808]]) {
    await page.setViewportSize({ width, height })
    for (const alvo of [leitura, janela.getByRole('button', { name: 'Ver nos cortes' })]) {
      const c = (await alvo.boundingBox())!
      expect([c.x >= 0, c.y >= 0, c.x + c.width <= width, c.y + c.height <= height], `${width}x${height}`).toEqual([true, true, true, true])
      expect(await alvo.evaluate((e) => { const b = e.getBoundingClientRect(); e.style.pointerEvents = 'auto'; const em = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); e.style.pointerEvents = ''; return em === e || e.contains(em) }), `coberto em ${width}x${height}`).toBe(true)
    }
    if (width === 390) { expect((await page.getByTestId('area-3d').boundingBox())!.width).toBeGreaterThan(300); await foto(page, 'rdx-362-celular') }
  }
  // fora da estrutura
  Object.assign(area, await page.getByTestId('area-3d').boundingBox())
  await page.mouse.click(area.x + 30, area.y + area.height - 60)
  await expect(leitura).toHaveText('Não há o que ler neste ponto.')
  // de tras: 100%, cor de dente; arrastar gira, sem ler
  await janela.getByRole('button', { name: 'Trás' }).click()
  await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2)
  await expect(leitura).toHaveText(/^(99|100|101)% do miolo/)
  await foto(page, 'rdx-362-tras')
  const { meio } = await daFoto(page)
  expect(Math.abs(meio[2] - meio[0])).toBeLessThan(40)

  // pelo teclado: o centro, de frente de novo, um pouco girado
  await janela.getByRole('button', { name: 'Frente' }).click()
  await janela.getByRole('group', { name: /Estrutura em 3D/ }).focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(leitura).toHaveText(/^(59|60|61)% do miolo/)

  // os tres cortes no ponto lido: o polo da frente da bola
  await janela.getByRole('button', { name: 'Ver nos cortes' }).click()
  await expect(janela).toHaveCount(0)
  const centro = ORIGEM.map((o) => o + ((N - 1) / 2) * E)
  const esperado = { sagital: centro[0] / E + 1, coronal: (centro[1] - RAIO) / E + 1, axial: centro[2] / E + 1 }
  for (const [plano, n] of Object.entries(esperado)) {
    await expect.poll(async () => Math.abs(Number(await page.locator(`[data-barra-cortes="${plano}"]`).inputValue()) - n), { message: plano }).toBeLessThan(1.6)
  }
  await foto(page, 'rdx-362-cortes')
})
