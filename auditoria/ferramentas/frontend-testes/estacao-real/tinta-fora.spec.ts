// RDX-364: o Radix aponta tinta que parece fora do dente; a pessoa ve no 3D e nos tres cortes e decide. Com o vtk.js e
// o WebGL reais. O exame e artificial: um dente e, no osso ao lado, um borrao pintado.
import { expect, test, type Page } from '@playwright/test'
import { empacotarVoxels, desempacotarVoxels } from '../../../../frontend/src/lib/segmentacao3d'
import { exame } from '../vitest/denteDePintura'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })
const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-28T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}
/** quantos pontos da tela do 3D tem a cor do destaque, e de que lado ficam */
const rosas = (page: Page) => page.getByTestId('area-3d').screenshot().then((png) => page.evaluate(async (dados) => {
  const img = new Image()
  img.src = `data:image/png;base64,${dados}`
  await img.decode()
  const x = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!
  x.drawImage(img, 0, 0)
  // so o alto: embaixo ficam os tres cortes
  const { data } = x.getImageData(0, 0, img.width, Math.round(img.height * 0.6))
  let n = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] > 90 && data[i] > data[i + 1] * 2 && data[i + 2] > data[i + 1] * 1.3) n += 1
  return n
}, png.toString('base64')))

test('tinta fora do dente: aponta, mostra, tira só com o clique e devolve', async ({ page }) => {
  test.setTimeout(240_000)
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  const e = exame({ borrao: [4.6, 0, 3] })
  const inteira = e.tinta.slice()
  const tirados: number[] = []
  let desfeito = 0
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, {
    curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 60 }, interpolado: true, dimensoes: e.dimensoes, espacamento_mm: e.espacamento, origem_mm: [3, 3, 3],
    voxels_pintados: e.tinta.reduce((a, b) => a + b, 0), volume_mm3: 500, calibrado: false, dados: empacotarVoxels(e.tinta), grade_paciente_mm: [0, 0, 0],
    ...(r.request().url().includes('tons_da_caixa=true') ? { tons_da_caixa: Buffer.from(e.tons.buffer).toString('base64'), tons_em_hu: false } : {}),
  }))
  await page.route('**/ficha/101/estrutura-tirar**', (r) => {
    if (r.request().method() === 'OPTIONS') return responder(r, {})
    if (r.request().url().endsWith('/desfazer')) { desfeito += 1; e.tinta.set(inteira); return responder(r, { desfeitos: 1 }) }
    const voxels = desempacotarVoxels((r.request().postDataJSON() as { dados: string }).dados, e.tinta.length)
    voxels.forEach((v, i) => { if (v) e.tinta[i] = 0 })
    tirados.push(voxels.reduce((a, b) => a + b, 0))
    return responder(r, { itens: [{ id: 1, versao: '2027-01-02T00:00:00Z', anterior: ESTRUTURA.mascara }], pixels: 1 })
  })
  let listas = 0
  page.on('request', (r) => { if (r.method() === 'GET' && r.url().endsWith('/segmentacoes-pessoais/ficha/101')) listas += 1 })

  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  expect(await rosas(page)).toBe(0)

  await janela.getByRole('button', { name: 'Procurar tinta fora do dente' }).click()
  await expect(janela.getByText(/^1 pedaço para conferir/)).toBeVisible()
  await expect.poll(() => rosas(page)).toBeGreaterThan(300)
  expect(tirados).toEqual([])
  for (const plano of ['axial', 'sagital', 'coronal']) await expect(janela.getByRole('img', { name: `Corte ${plano} no meio do pedaço` })).toBeVisible()
  await expect.poll(() => ilegiveis(page, '[role=dialog]')).toEqual([]) // o botao que volta a valer clareia aos poucos
  await expect(janela.getByRole('button', { name: 'Tirar: Pedaço 1' })).toBeInViewport({ ratio: 1 }) // sem rolar
  await foto(page, 'rdx-364-apontado')
  await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined))
  await page.setViewportSize({ width: 390, height: 844 })
  await janela.getByRole('button', { name: 'Tirar: Pedaço 1' }).scrollIntoViewIfNeeded()
  const coronal = (await janela.getByRole('img', { name: 'Corte coronal no meio do pedaço' }).boundingBox())!
  expect(coronal.x + coronal.width).toBeLessThanOrEqual(390)
  await foto(page, 'rdx-364-celular')
  await page.setViewportSize({ width: 1278, height: 808 })

  // pelo teclado
  const antes = listas
  await janela.getByRole('button', { name: 'Tirar: Pedaço 1' }).focus()
  await page.keyboard.press('Enter')
  await expect(janela.getByText('tirado')).toBeVisible()
  await expect.poll(() => rosas(page)).toBe(0)
  expect(tirados).toHaveLength(1)
  await expect.poll(() => listas).toBeGreaterThan(antes) // os quadros, embaixo, releem a pintura
  await foto(page, 'rdx-364-tirado')

  await janela.getByRole('button', { name: 'Desfazer: voltar a pintura a como estava' }).click()
  await expect(janela.getByText('A pintura voltou a ser a de antes.')).toBeVisible()
  expect(desfeito).toBe(1)
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)
})
