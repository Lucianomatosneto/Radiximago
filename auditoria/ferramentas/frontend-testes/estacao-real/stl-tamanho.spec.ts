// RDX-173: STL de exame nao calibrado, com o vtk.js e o motor reais. O tamanho avisado
// tem de ser o do arquivo que sai.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 }, acceptDownloads: true })

const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-27T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}

/** bloco de 8 x 10 x 20 voxels de 1 mm, com 2 de folga em volta */
function bloco() {
  const [nx, ny, nz] = [12, 14, 24]
  const bits = Buffer.alloc(Math.ceil((nx * ny * nz) / 8))
  for (let z = 2; z < nz - 2; z += 1) for (let y = 2; y < ny - 2; y += 1) for (let x = 2; x < nx - 2; x += 1) {
    const i = x + nx * (y + ny * z)
    bits[i >> 3] |= 1 << (i & 7)
  }
  return {
    curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 20 }, interpolado: true, dimensoes: [nx, ny, nz],
    espacamento_mm: [1, 1, 1], origem_mm: [0, 0, 0], voxels_pintados: 1600, volume_mm3: 1600, calibrado: false, dados: bits.toString('base64'), grade_paciente_mm: null,
  }
}

/** a caixa em volta dos vertices de um STL binario */
function caixaDoStl(b: Buffer) {
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  const total = b.readUInt32LE(80)
  for (let t = 0; t < total; t += 1) for (let v = 0; v < 3; v += 1) for (let e = 0; e < 3; e += 1) {
    const n = b.readFloatLE(84 + t * 50 + 12 + v * 12 + e * 4)
    min[e] = Math.min(min[e], n)
    max[e] = Math.max(max[e], n)
  }
  return max.map((x, e) => x - min[e])
}

for (const tema of ['light', 'dark'] as const) test(`tema ${tema}: avisa antes de baixar, o tamanho avisado é o do arquivo, e "Calibrar antes" leva às medidas`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: tema })
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, bloco()))
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  let baixou = false
  page.on('download', () => { baixou = true })
  await janela.getByRole('button', { name: 'Baixar modelo 3D (STL)' }).click()
  const aviso = janela.getByRole('alertdialog')
  await expect(aviso).toBeInViewport({ ratio: 0.99 })
  expect(baixou).toBe(false)
  await foto(page, `rdx-173-aviso-stl-${tema}`)
  // a janela 3D fica fora da Estacao: no tema claro, quase todo o texto dela sumia
  expect(await ilegiveis(page, '[role=dialog]')).toEqual([])
  const avisado = (await aviso.textContent())!.match(/caixa de ([\d,]+) × ([\d,]+) × ([\d,]+) mm/)!.slice(1).map((n) => Number(n.replace(',', '.')))
  // 8 x 10 x 20 mm, e a suavizacao arredonda um pouco as pontas
  avisado.forEach((n, e) => expect(Math.abs(n - [8, 10, 20][e])).toBeLessThan(1))
  const [arquivo] = await Promise.all([page.waitForEvent('download'), aviso.getByRole('button', { name: 'Baixar assim mesmo' }).click()])
  expect(arquivo.suggestedFilename()).toBe('radix-imago-ficha-101-dente-11-3d-nao-calibrado.stl')
  caixaDoStl(await readFile((await arquivo.path())!)).forEach((n, e) => expect(Math.abs(n - avisado[e])).toBeLessThan(0.06))
  await expect(janela.getByText(/^STL baixado: /)).toBeVisible()
  await janela.getByRole('button', { name: 'Baixar modelo 3D (STL)' }).click()
  await aviso.getByRole('button', { name: 'Calibrar antes' }).click()
  await expect(janela).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Calibrar medidas' })).toBeVisible()
})

test('pela lista "Estruturas pintadas", na tela de antes: um Esc fecha o aviso, outro o 3D, e "Calibrar antes" leva às medidas', async ({ page }) => {
  await page.route('**/segmentacoes/ficha/101', (r) => responder(r, { itens: [ESTRUTURA] }))
  await abrirEstacao(page, undefined, false)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, bloco()))
  await page.getByRole('group', { name: 'Funções do painel' }).getByRole('button', { name: /^Estruturas/ }).click()
  const abrir = page.getByRole('button', { name: /^Abrir Dente 11 em 3D/ })
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  const [stl, aviso] = [janela.getByRole('button', { name: 'Baixar modelo 3D (STL)' }), janela.getByRole('alertdialog')]
  await abrir.click()
  await stl.click()
  await expect(aviso).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(aviso).toHaveCount(0)
  await expect(stl).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)
  await abrir.click()
  await stl.click()
  await aviso.getByRole('button', { name: 'Calibrar antes' }).click()
  await expect(janela).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Calibrar medidas' })).toBeVisible()
})
