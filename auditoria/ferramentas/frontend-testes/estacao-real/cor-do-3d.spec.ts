// RDX-179: o dente abre branco no 3D, com a sombra desenhando o relevo, na tela e na foto.
// Com o vtk.js real. Nos cortes, a cor da pintura continua.
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 }, acceptDownloads: true })
const LARANJA = '#e69f00'
const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: LARANJA, plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-28T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}
/** um ovo de 24 x 24 x 40 voxels: tem relevo para a sombra */
function ovo() {
  const [nx, ny, nz] = [28, 28, 44]
  const bits = Buffer.alloc(Math.ceil((nx * ny * nz) / 8))
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    if (((x - 13.5) / 12) ** 2 + ((y - 13.5) / 12) ** 2 + ((z - 21.5) / 20) ** 2 > 1) continue
    const i = x + nx * (y + ny * z)
    bits[i >> 3] |= 1 << (i & 7)
  }
  return { curation_id: 101, nome: 'Dente 11', dente: 11, cor: LARANJA, cortes_pintados: { axial: 40 }, interpolado: true, dimensoes: [nx, ny, nz], espacamento_mm: [0.5, 0.5, 0.5], origem_mm: [0, 0, 0], voxels_pintados: 12000, volume_mm3: 1500, calibrado: true, dados: bits.toString('base64'), grade_paciente_mm: null }
}
/** a foto baixada: a cor no meio, e a mais clara e a mais escura da estrutura (o fundo e quase preto) */
async function cores(page: Page) {
  const [arquivo] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Foto do 3D (PNG)' }).click()])
  const png = (await readFile((await arquivo.path())!)).toString('base64')
  return page.evaluate(async (dados) => {
    const img = new Image()
    img.src = `data:image/png;base64,${dados}`
    await img.decode()
    const x = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
    x.drawImage(img, 0, 0)
    const { data } = x.getImageData(0, 0, img.width, img.height)
    const em = (i: number) => [data[i], data[i + 1], data[i + 2]]
    // so o miolo: na borda, a estrutura se mistura com o fundo, e ate um dente chapado teria escuro (RDX-188)
    const daEstrutura = (x: number, y: number) => x >= 0 && y >= 0 && x < img.width && y < img.height && Math.max(...em(4 * (y * img.width + x))) >= 60
    const MARGEM = 6
    const noMiolo = (i: number) => { const [x, y] = [(i / 4) % img.width, Math.floor(i / 4 / img.width)]; return [[MARGEM, 0], [-MARGEM, 0], [0, MARGEM], [0, -MARGEM]].every(([dx, dy]) => daEstrutura(x + dx, y + dy)) }
    let [clara, escura, total, estourados] = [0, 255, 0, 0]
    for (let i = 0; i < data.length; i += 4) {
      const maior = Math.max(...em(i))
      if (maior < 60 || !noMiolo(i)) continue
      total += 1
      if (Math.min(...em(i)) >= 254) estourados += 1
      clara = Math.max(clara, maior)
      escura = Math.min(escura, maior)
    }
    return { meio: em(4 * (Math.floor(img.height / 2) * img.width + Math.floor(img.width / 2))), clara, escura, total, estourados }
  }, png)
}

test('dente abre branco e com relevo, na tela e na foto; dá para trocar a cor; nos cortes ela não muda', async ({ page }) => {
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, ovo()))
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  const branco = await cores(page)
  console.log('cor do 3D:', JSON.stringify(branco))
  expect(branco.total).toBeGreaterThan(5000)
  expect(Math.min(...branco.meio)).toBeGreaterThan(200)
  expect(Math.max(...branco.meio) - Math.min(...branco.meio)).toBeLessThan(25) // sem cor
  expect(branco.estourados, 'branco sem relevo').toBeLessThan(branco.total * 0.01)
  expect(branco.clara - branco.escura).toBeGreaterThan(80) // a sombra desenha a forma
  expect(await ilegiveis(page, '[role=dialog]')).toEqual([])
  await foto(page, 'rdx-179-branco')
  await janela.getByRole('button', { name: 'A da pintura' }).click()
  const { meio } = await cores(page)
  expect(meio[0] - meio[2]).toBeGreaterThan(120) // laranja
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)
  // na lista e nos cortes, a cor da pintura
  expect(await page.locator('[data-painel-pintura]').evaluate((e) => [...e.querySelectorAll<HTMLElement>('[style*="background"]')].map((x) => x.style.background))).toContain('rgb(230, 159, 0)')
  expect(guardadas).toEqual([ESTRUTURA])
})
