// @vitest-environment jsdom
//
// RDX-176: a superficie 3D sem degraus, nervuras, pontas nem pedacos soltos, com o vtk.js DE
// VERDADE (as contas dele nao precisam de placa de video). Um dente artificial: contornos
// axiais a cada 7 cortes, com erro de mao, e 4 cortes sagitais que passam 2 voxels deles.
import { describe, expect, it } from 'vitest'
import { superficieDaEstrutura } from '../../../../frontend/src/components/segmentacao/cena3dEstrutura'
import type { Estrutura3d } from '../../../../frontend/src/lib/segmentacao3d'

type Dentro = (x: number, y: number, z: number) => boolean
function estrutura(dim: [number, number, number], dentro: Dentro, espacamento_mm: [number, number, number] = [0.2, 0.2, 0.2]) {
  const [nx, ny, nz] = dim
  const bits = new Uint8Array(Math.ceil((nx * ny * nz) / 8))
  let voxels = 0
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (dentro(x, y, z)) {
    const i = x + nx * (y + ny * z)
    bits[i >> 3] |= 1 << (i & 7)
    voxels++
  }
  let texto = ''
  for (const b of bits) texto += String.fromCharCode(b)
  const mm3 = voxels * espacamento_mm[0] * espacamento_mm[1] * espacamento_mm[2]
  return { e: { nome: 'x', dente: 11, cor: '#e69f00', dimensoes: dim, espacamento_mm, origem_mm: [10, 20, 30], voxels_pintados: voxels, volume_mm3: mm3, dados: btoa(texto) } as unknown as Estrutura3d, mm3 }
}

/** triangulos, volume, area, caixa, arestas abertas e pedacos */
function medir(e: Estrutura3d, suavizar: boolean) {
  const pd = superficieDaEstrutura(e, suavizar).getOutputData()
  const [pts, polys] = [pd.getPoints().getData() as Float32Array, pd.getPolys().getData() as Uint32Array]
  // o mesmo ponto pode aparecer duas vezes na lista: vale o lugar
  const lugares = new Map<string, number>()
  const id = Array.from({ length: pts.length / 3 }, (_, i) => {
    const k = [0, 1, 2].map((c) => pts[i * 3 + c].toFixed(4)).join()
    if (!lugares.has(k)) lugares.set(k, lugares.size)
    return lugares.get(k)!
  })
  const pai = Array.from({ length: lugares.size }, (_, i) => i)
  const raiz = (i: number): number => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i }
  const arestas = new Map<string, number>()
  let [volume, area] = [0, 0]
  for (let t = 0; t < polys.length; t += 4) {
    const [a, b, c] = [polys[t + 1], polys[t + 2], polys[t + 3]]
    const p = (i: number) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]
    const [A, B, C] = [p(a), p(b), p(c)]
    const cruz = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const n = cruz(B.map((x, i) => x - A[i]), C.map((x, i) => x - A[i]))
    area += Math.hypot(...n) / 2
    volume += (A[0] * n[0] + A[1] * n[1] + A[2] * n[2]) / 6
    const v = [id[a], id[b], id[c]]
    if (new Set(v).size < 3) continue // triangulo sem area
    for (let k = 0; k < 3; k++) {
      const [i, j] = [v[k], v[(k + 1) % 3]]
      pai[raiz(i)] = raiz(j)
      arestas.set(`${i},${j}`, (arestas.get(`${i},${j}`) ?? 0) + 1)
    }
  }
  const abertas = [...arestas].filter(([k, n]) => arestas.get(k.split(',').reverse().join()) !== n).length
  return { triangulos: polys.length / 4, volume: Math.abs(volume), area, abertas, pedacos: new Set(pai.map((_, i) => raiz(i))).size, caixa: pd.getBounds() as number[] }
}

const raioDe = (z: number) => (z < 5 || z > 85 ? 0 : 4 + 10 * Math.sqrt((z - 5) / 80))
const dente = (folga: (z: number) => number): Dentro => (x, y, z) => { const r = raioDe(z) + folga(z); return r > 1 && ((x - 25) / r) ** 2 + ((y - 25) / (r * 0.8)) ** 2 <= 1 }
const certo = dente(() => 0)
const deMao = dente((z) => [1, -1, 0.5, -0.5, 1, 0, -1][Math.floor(z / 7) % 7]) // degrau a cada 7 cortes
const sagital = dente((z) => (raioDe(z) ? 2 : 0))
const pintado: Dentro = (x, y, z) => deMao(x, y, z) || ([19, 23, 28, 32].includes(x) && sagital(x, y, z))
const DIM: [number, number, number] = [50, 50, 91]

describe('superfície 3D da estrutura pintada', () => {
  it('dente com degraus e lâminas: sai liso, com o mesmo volume, fechado e num pedaço só', () => {
    const { e, mm3 } = estrutura(DIM, pintado)
    const [liso, cru, gabarito] = [medir(e, true), medir(e, false), medir(estrutura(DIM, certo).e, true)]
    expect(cru.area / gabarito.area).toBeGreaterThan(1.3) // o defeito esta mesmo la
    expect(liso.area / gabarito.area).toBeLessThan(1.05)
    expect(Math.abs(liso.volume - mm3) / mm3).toBeLessThan(0.03)
    expect([liso.abertas, liso.pedacos]).toEqual([0, 1])
  })

  it('a suavização não encolhe nem tira do lugar: esfera e cortes grossos', () => {
    for (const [dim, esp] of [[[40, 40, 40], [0.3, 0.3, 0.3]], [[40, 40, 14], [0.25, 0.25, 0.75]]] as [[number, number, number], [number, number, number]][]) {
      const c = dim.map((n) => (n - 1) / 2)
      const { e, mm3 } = estrutura(dim, (x, y, z) => [x, y, z].reduce((s, v, i) => s + ((v - c[i]) * esp[i]) ** 2, 0) <= 16, esp)
      const m = medir(e, true);
      expect(Math.abs(m.volume - mm3) / mm3).toBeLessThan(0.03)
      expect(m.abertas).toBe(0)
      for (let i = 0; i < 3; i++) {
        const centro = [10, 20, 30][i] + c[i] * esp[i]
        expect(Math.abs((m.caixa[i * 2] + m.caixa[i * 2 + 1]) / 2 - centro)).toBeLessThan(0.05)
        expect(Math.abs(m.caixa[i * 2 + 1] - m.caixa[i * 2] - 8)).toBeLessThan(esp[i] * 1.2)
      }
    }
  })

  it('pedacinho solto some; duas partes de verdade ficam', () => {
    const bola = (cx: number, r: number): Dentro => (x, y, z) => (x - cx) ** 2 + (y - 20) ** 2 + (z - 20) ** 2 <= r * r
    const [a, resto, b] = [bola(15, 10), bola(45, 2), bola(45, 8)]
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || resto(x, y, z)).e, true).pedacos).toBe(1)
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || b(x, y, z)).e, true).pedacos).toBe(2)
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || resto(x, y, z)).e, false).pedacos).toBe(2) // "Sem suavizar" mostra tudo
  })

  it('canal fino, de 2 voxels, continua inteiro', () => {
    const { e, mm3 } = estrutura([12, 12, 60], (x, y, z) => x >= 5 && x <= 6 && y >= 5 && y <= 6 && z >= 3 && z <= 56)
    const m = medir(e, true)
    expect([m.pedacos, m.abertas]).toEqual([1, 0])
    expect(m.caixa[5] - m.caixa[4]).toBeGreaterThan(53 * 0.2 * 0.95)
    expect(m.volume / mm3).toBeGreaterThan(0.45) // so 2 voxels: a superficie corta os cantos, como ja era
  })

  it('estrutura que encosta na beira do exame sai fechada, com e sem suavizar', () => {
    const { e } = estrutura([20, 20, 20], (x, y, z) => x < 12 && y < 12 && z < 12)
    for (const suavizar of [true, false]) expect(medir(e, suavizar).abertas).toBe(0)
  })

  it('volume grande não trava a página', () => {
    const { e } = estrutura([200, 200, 200], (x, y, z) => (x - 100) ** 2 + (y - 100) ** 2 + (z - 100) ** 2 <= 90 ** 2)
    const antes = performance.now()
    superficieDaEstrutura(e, true).getOutputData()
    expect(performance.now() - antes).toBeLessThan(20_000)
  })
})
