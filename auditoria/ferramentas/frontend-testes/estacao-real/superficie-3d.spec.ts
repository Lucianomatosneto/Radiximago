// RDX-176: a janela 3D com um dente pintado em cortes axiais espacados e 4 sagitais, no motor
// real. A conta da forma esta em vitest/superficie3d.test.ts; aqui, o STL que sai e a foto.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 }, acceptDownloads: true })

const raioDe = (z: number) => (z < 5 || z > 85 ? 0 : 4 + 10 * Math.sqrt((z - 5) / 80) * (z > 78 ? Math.sqrt((86 - z) / 8) : 1))
const noDente = (x: number, y: number, z: number, folga: number) => { const r = raioDe(z) && raioDe(z) + folga; return r > 1 && ((x - 25) / r) ** 2 + ((y - 25) / (r * 0.8)) ** 2 <= 1 }
function dente() {
  const dim = [50, 50, 91]
  const [bits, sobras] = [0, 1].map(() => Buffer.alloc(Math.ceil((dim[0] * dim[1] * dim[2]) / 8)))
  let n = 0
  for (let z = 0; z < dim[2]; z += 1) for (let y = 0; y < dim[1]; y += 1) for (let x = 0; x < dim[0]; x += 1) {
    const axial = noDente(x, y, z, [1, -1, 0.5, -0.5, 1, 0, -1][Math.floor(z / 7) % 7])
    if (!axial && !([19, 23, 28, 32].includes(x) && noDente(x, y, z, 2))) continue
    const i = x + dim[0] * (y + dim[1] * z)
    bits[i >> 3] |= 1 << (i & 7)
    if (!axial) sobras[i >> 3] |= 1 << (i & 7) // como o servidor diz: so o sagital pintou
    n += 1
  }
  return {
    curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 13, sagital: 4 }, interpolado: true, dimensoes: dim,
    espacamento_mm: [0.3, 0.3, 0.3], origem_mm: [0, 0, 0], voxels_pintados: n, volume_mm3: n * 0.027, calibrado: true, dados: bits.toString('base64'),
    sobras: sobras.toString('base64'), grade_paciente_mm: null,
  }
}
const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-27T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}

/** volume e area de um STL binario, e quantas arestas nao tem par (0 = malha fechada) */
function lerStl(b: Buffer) {
  const arestas = new Map<string, number>()
  let [volume, area] = [0, 0]
  for (let t = 0; t < b.readUInt32LE(80); t += 1) {
    const [A, B, C] = [0, 1, 2].map((v) => [0, 1, 2].map((e) => b.readFloatLE(84 + t * 50 + 12 + v * 12 + e * 4)))
    const [u, w] = [B.map((x, i) => x - A[i]), C.map((x, i) => x - A[i])]
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    volume += (A[0] * n[0] + A[1] * n[1] + A[2] * n[2]) / 6
    area += Math.hypot(...n) / 2
    const k = [A, B, C].map((p) => p.map((x) => x.toFixed(4)).join())
    if (new Set(k).size === 3) for (let i = 0; i < 3; i += 1) {
      const [de, para] = [k[i], k[(i + 1) % 3]]
      const [chave, s] = de < para ? [`${de}|${para}`, 1] : [`${para}|${de}`, -1]
      arestas.set(chave, (arestas.get(chave) ?? 0) + s)
    }
  }
  return { volume: Math.abs(volume), area, abertas: [...arestas.values()].filter((s) => s !== 0).length }
}

test('o dente sai liso, fechado e com o volume da pintura; "Sem suavizar" continua mostrando os voxels', async ({ page }) => {
  const e = dente()
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, e))
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
  const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
  await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
  const baixar = async () => {
    const [arquivo] = await Promise.all([page.waitForEvent('download'), janela.getByRole('button', { name: 'Baixar modelo 3D (STL)' }).click()])
    return lerStl(await readFile((await arquivo.path())!))
  }
  await janela.getByRole('button', { name: 'Direita' }).click()
  await foto(page, 'rdx-176-suavizada')
  const liso = await baixar()
  await janela.getByRole('button', { name: 'Sem suavizar' }).click()
  await foto(page, 'rdx-176-sem-suavizar')
  const cru = await baixar()
  expect(liso.abertas).toBe(0)
  expect(cru.abertas).toBe(0)
  expect(Math.abs(liso.volume - e.volume_mm3) / e.volume_mm3).toBeLessThan(0.03)
  expect(liso.area).toBeLessThan(cru.area * 0.8) // degraus e laminas aumentam a superficie
})
