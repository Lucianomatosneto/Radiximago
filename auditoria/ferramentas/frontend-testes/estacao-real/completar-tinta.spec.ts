// RDX-366: o Radix propoe a tinta que falta na borda; a pessoa ve no 3D e nos tres cortes, acrescenta e pode desfazer. Com o
// vtk.js, o WebGL e a conta em segundo plano reais. Exame artificial: um dente pintado 0,6 mm para dentro.
import { expect, test } from '@playwright/test'
import { desempacotarVoxels, empacotarVoxels } from '../../../../frontend/src/lib/segmentacao3d'
import { distancia2 } from '../../../../frontend/src/lib/superficie3d'
import { exame } from '../vitest/denteDePintura'
import { foto } from './apoio'
import { abrirEstacao } from './apoio-pintura'
import { ilegiveis } from './legivel'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 } })

test('completar a tinta: propõe, mostra, acrescenta só com o clique e desfaz', async ({ page }) => {
  test.setTimeout(240_000)
  const mascara = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
  const guardadas = await abrirEstacao(page)
  guardadas.push({ id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-28T00:00:00Z', mascara })
  const e = exame({ ruido: 100 })
  const fundo = distancia2((i) => !e.dente[i], e.dimensoes, [1, 1, 1])
  const tinta = e.dente.map((d, i) => (d && Math.sqrt(fundo[i]) * 0.3 > 0.6 ? 1 : 0))
  const antes = tinta.slice()
  const soma = (v: Uint8Array) => v.reduce((a, b) => a + b, 0)
  let [entrou, desfeito] = [0, 0]
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, {
    curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 60 }, interpolado: true, dimensoes: e.dimensoes, espacamento_mm: e.espacamento, origem_mm: [3, 3, 3],
    voxels_pintados: soma(tinta), volume_mm3: 500, calibrado: false, dados: empacotarVoxels(tinta), grade_paciente_mm: [0, 0, 0],
    ...(r.request().url().includes('tons_da_caixa=true') ? { tons_da_caixa: Buffer.from(e.tons.buffer).toString('base64'), tons_em_hu: false } : {}),
    ...(r.request().url().includes('ocupados=true') ? { ocupados: empacotarVoxels(new Uint8Array(tinta.length)) } : {}),
  }))
  await page.route(/\/ficha\/101\/estrutura-(acrescentar|tirar\/desfazer)$/, (r) => {
    if (r.request().method() === 'OPTIONS') return responder(r, {})
    if (r.request().url().endsWith('/desfazer')) { desfeito += 1; tinta.set(antes); return responder(r, { desfeitos: 1 }) }
    const voxels = desempacotarVoxels((r.request().postDataJSON() as { dados: string }).dados, tinta.length)
    expect(voxels.some((v, i) => v && (tinta[i] || !e.dente[i]))).toBe(false) // so a borda do dente
    voxels.forEach((v, i) => { if (v) tinta[i] = 1 })
    entrou += soma(voxels)
    return responder(r, { itens: [{ id: 1, versao: '2027-01-02T00:00:00Z', anterior: mascara }], pixels: 1 })
  })

  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  await expect(janela.getByText(/^Exame não calibrado\. O tamanho/)).toBeInViewport({ ratio: 1 }) // RDX-381: à vista ao abrir
  await expect(janela.locator('[data-escala]').getByRole('button', { name: 'Calibrar medidas' })).toBeInViewport({ ratio: 1 })
  await foto(page, 'rdx-381-aviso')
  await janela.getByRole('button', { name: 'Completar a tinta que falta' }).click()
  await expect(janela.getByText(/^Em rosa, a tinta proposta/)).toBeVisible()
  expect(entrou).toBe(0)
  for (const plano of ['axial', 'sagital', 'coronal']) await expect(janela.getByRole('img', { name: `Corte ${plano} no meio do pedaço` })).toBeVisible()
  await expect.poll(() => ilegiveis(page, '[role=dialog]')).toEqual([]) // o botao que volta a valer clareia aos poucos
  await expect(janela.getByRole('button', { name: 'Acrescentar' })).toBeInViewport({ ratio: 1 }) // sem rolar
  await foto(page, 'rdx-366-proposta')

  await janela.getByRole('button', { name: 'Acrescentar' }).focus()
  await page.keyboard.press('Enter') // pelo teclado
  await expect(janela.getByText('Tinta acrescentada.')).toBeVisible()
  expect(entrou).toBeGreaterThan(3000)
  await expect(janela.getByText(/^Em rosa/)).toHaveCount(0)
  await foto(page, 'rdx-366-acrescentada')

  await janela.getByRole('button', { name: 'Desfazer: voltar a pintura a como estava' }).click()
  await expect(janela.getByText('A pintura voltou a ser a de antes.')).toBeVisible()
  expect(desfeito).toBe(1)
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)
})
