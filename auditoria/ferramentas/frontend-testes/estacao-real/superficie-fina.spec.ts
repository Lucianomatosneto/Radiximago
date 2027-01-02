// RDX-360: o 3D de um dente pintado com a borda irregular, como sai do Dente rapido. Com o vtk.js e o WebGL reais:
// a superficie lisa sai da grade fina, no mesmo lugar e com o volume pintado, sem travar nem acumular memoria.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { foto } from './apoio'
import { abrirEstacao, type Guardada } from './apoio-pintura'
import { responder } from './simular'

test.use({ actionTimeout: 60_000, viewport: { width: 1278, height: 808 }, acceptDownloads: true })
const E = 0.3
const N = [44, 40, 77]
const ESTRUTURA: Guardada = {
  id: 1, curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', plano: 'axial', corte: 3, pixels: 10, largura: 120, altura: 120, atualizado_em: '2026-12-28T00:00:00Z',
  mascara: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==',
}
/** coroa e duas raizes, com carocos e buracos de ate 1 mm na borda, sempre os mesmos */
function dente() {
  const acaso = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s) - 0.5 }
  const bits = Buffer.alloc(Math.ceil((N[0] * N[1] * N[2]) / 8))
  let pintados = 0
  const caixa = [99, 99, 99, 0, 0, 0]
  for (let k = 0; k < N[2]; k += 1) for (let j = 0; j < N[1]; j += 1) for (let i = 0; i < N[0]; i += 1) {
    const q = [i, j, k].map((c) => c / 2.2)
    const b = q.map(Math.floor)
    let folga = 0.4 * acaso(i, j, k)
    for (let c = 0; c < 8; c += 1) {
      const d = [c & 1, (c >> 1) & 1, c >> 2]
      folga += acaso(b[0] + d[0], b[1] + d[1], b[2] + d[2]) * d.reduce((w, e, a) => w * (e ? q[a] - b[a] : 1 - q[a] + b[a]), 1)
    }
    const [x, y, z] = [(i - (N[0] - 1) / 2) * E, (j - (N[1] - 1) / 2) * E, k * E]
    const r = Math.sqrt(Math.max(0.0004, 1 - ((z - 14) / 7) ** 2)) * (1 + 0.08 * Math.cos(4 * Math.atan2(y, x)))
    const t = (z - 0.8) / 12.2
    const dentro = z > 13 ? Math.hypot(x / (4.6 * r), y / (4 * r)) < 1 + folga / (4 * r)
      : z > 0.8 && [-1, 1].some((l) => Math.hypot(x - l * 2.6 * (1 - 0.3 * t), y * 0.9) < 0.6 + 1.9 * t + folga)
    if (!dentro) continue
    const n = i + N[0] * (j + N[1] * k)
    bits[n >> 3] |= 1 << (n & 7)
    pintados += 1
    ;[i, j, k].forEach((c, a) => { caixa[a] = Math.min(caixa[a], c); caixa[a + 3] = Math.max(caixa[a + 3], c) })
  }
  return { pintados, caixa, resposta: { curation_id: 101, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 70 }, interpolado: true, dimensoes: N, espacamento_mm: [E, E, E], origem_mm: [5, 6, 7], voxels_pintados: pintados, volume_mm3: pintados * E ** 3, calibrado: true, dados: bits.toString('base64'), grade_paciente_mm: null } }
}
/** volume (mm3), caixa e quantos triangulos tem o STL binario */
function lerStl(b: Buffer) {
  const n = b.readUInt32LE(80)
  const caixa = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
  let volume = 0
  for (let k = 0; k < n; k += 1) {
    const p = Array.from({ length: 9 }, (_, i) => b.readFloatLE(84 + 50 * k + 12 + 4 * i))
    p.forEach((c, i) => { caixa[i % 3] = Math.min(caixa[i % 3], c); caixa[3 + (i % 3)] = Math.max(caixa[3 + (i % 3)], c) })
    volume += (p[0] * (p[4] * p[8] - p[5] * p[7]) - p[1] * (p[3] * p[8] - p[5] * p[6]) + p[2] * (p[3] * p[7] - p[4] * p[6])) / 6
  }
  return { n, caixa, volume: Math.abs(volume) }
}

test('dente com a borda irregular: superfície lisa na tela e no STL, no lugar e com o volume pintado', async ({ page }) => {
  test.setTimeout(240_000)
  const { pintados, caixa, resposta } = dente()
  const guardadas = await abrirEstacao(page)
  guardadas.push(ESTRUTURA)
  await page.route('**/ficha/101/estrutura3d**', (r) => responder(r, resposta))
  await page.getByRole('button', { name: 'Segmentar' }).first().click()
  const abrir = async () => {
    // o maior tempo em que a tela ficou parada
    await page.evaluate(() => {
      const w = window as unknown as { parada: number; vigia?: PerformanceObserver }
      w.parada = 0
      w.vigia?.disconnect()
      w.vigia = new PerformanceObserver((l) => l.getEntries().forEach((e) => { w.parada = Math.max(w.parada, e.duration) }))
      w.vigia.observe({ entryTypes: ['longtask'] })
    })
    await page.getByRole('button', { name: 'Ver Dente 11 em 3D' }).click()
    const janela = page.getByRole('dialog', { name: 'Dente 11 em 3D' })
    await expect(janela.getByText(/Superfície com [1-9]/)).toBeVisible()
    await page.waitForTimeout(300)
    return { janela, parada: await page.evaluate(() => Math.round((window as unknown as { parada: number }).parada)) }
  }
  const { janela, parada } = await abrir()
  console.log('tela parada ao montar o 3D:', parada, 'ms')
  expect(parada).toBeLessThan(4000)
  await foto(page, 'rdx-360-dente')
  const [arquivo] = await Promise.all([page.waitForEvent('download'), janela.getByRole('button', { name: /STL/ }).click()])
  const stl = lerStl(await readFile((await arquivo.path())!))
  console.log('STL:', JSON.stringify(stl), 'pintado', pintados * E ** 3)
  expect(stl.n).toBeGreaterThan(30_000) // a grade fina: a de sempre daria menos de 20 mil
  expect(Math.abs(stl.volume / (pintados * E ** 3) - 1)).toBeLessThan(0.01)
  const esperada = caixa.map((c, i) => [5, 6, 7][i % 3] + c * E + (i < 3 ? -E / 2 : E / 2))
  stl.caixa.forEach((c, i) => expect(Math.abs(c - esperada[i]), `lado ${i}`).toBeLessThan(0.7))
  await page.keyboard.press('Escape')
  await expect(janela).toHaveCount(0)

  const memoria = () => page.evaluate(() => Math.round((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1e6))
  const cdp = await page.context().newCDPSession(page)
  const usos: number[] = []
  for (let vez = 0; vez < 6; vez += 1) {
    await abrir()
    await page.keyboard.press('Escape')
    await expect(janela).toHaveCount(0)
    await cdp.send('HeapProfiler.collectGarbage')
    usos.push(await memoria())
  }
  console.log('memoria depois de fechar (MB):', usos.join(' '))
  expect(usos[5] - usos[1]).toBeLessThan(60)
})
