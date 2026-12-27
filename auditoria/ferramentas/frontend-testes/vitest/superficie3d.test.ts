// @vitest-environment jsdom
//
// RDX-176: a superficie 3D sem degraus, nervuras, pontas nem pedacos soltos, com o vtk.js DE
// VERDADE (as contas dele nao precisam de placa de video). Um dente artificial: contornos
// axiais a cada 7 cortes, com erro de mao, e 4 cortes sagitais que passam 2 voxels deles.
import { describe, expect, it } from 'vitest'
import { superficieDaEstrutura } from '../../../../frontend/src/components/segmentacao/cena3dEstrutura'
import type { Estrutura3d } from '../../../../frontend/src/lib/segmentacao3d'

type Dentro = (x: number, y: number, z: number) => boolean
type Tres = [number, number, number]
function estrutura(dim: Tres, dentro: Dentro, espacamento_mm: Tres = [0.2, 0.2, 0.2], sobra?: Dentro) {
  const [nx, ny, nz] = dim
  const empacotar = (d: Dentro): [string, number] => {
    const bits = new Uint8Array(Math.ceil((nx * ny * nz) / 8))
    let voxels = 0
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (d(x, y, z)) {
      const i = x + nx * (y + ny * z)
      bits[i >> 3] |= 1 << (i & 7)
      voxels++
    }
    let texto = ''
    for (const b of bits) texto += String.fromCharCode(b)
    return [btoa(texto), voxels]
  }
  const [dados, voxels] = empacotar(dentro)
  const mm3 = voxels * espacamento_mm[0] * espacamento_mm[1] * espacamento_mm[2]
  return { e: { nome: 'x', dente: 11, cor: '#e69f00', dimensoes: dim, espacamento_mm, origem_mm: [10, 20, 30], voxels_pintados: voxels, volume_mm3: mm3, dados, sobras: sobra ? empacotar(sobra)[0] : null } as unknown as Estrutura3d, mm3 }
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
  const usados = new Set<number>()
  for (let t = 0; t < polys.length; t += 4) {
    const [a, b, c] = [polys[t + 1], polys[t + 2], polys[t + 3]]
    const p = (i: number) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]
    const [A, B, C] = [p(a), p(b), p(c)]
    const cruz = (u: number[], v: number[]) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const n = cruz(B.map((x, i) => x - A[i]), C.map((x, i) => x - A[i]))
    area += Math.hypot(...n) / 2
    volume += (A[0] * n[0] + A[1] * n[1] + A[2] * n[2]) / 6
    const v = [id[a], id[b], id[c]]
    v.forEach((q) => usados.add(q))
    if (new Set(v).size < 3) continue // triangulo sem area
    for (let k = 0; k < 3; k++) {
      const [i, j] = [v[k], v[(k + 1) % 3]]
      pai[raiz(i)] = raiz(j)
      arestas.set(`${i},${j}`, (arestas.get(`${i},${j}`) ?? 0) + 1)
    }
  }
  const abertas = [...arestas].filter(([k, n]) => arestas.get(k.split(',').reverse().join()) !== n).length
  return { triangulos: polys.length / 4, volume: Math.abs(volume), area, abertas, pedacos: new Set([...usados].map(raiz)).size, caixa: pd.getBounds() as number[] }
}

const raioDe = (z: number) => (z < 5 || z > 85 ? 0 : 4 + 10 * Math.sqrt((z - 5) / 80))
const dente = (folga: (z: number) => number): Dentro => (x, y, z) => { const r = raioDe(z) + folga(z); return r > 1 && ((x - 25) / r) ** 2 + ((y - 25) / (r * 0.8)) ** 2 <= 1 }
const certo = dente(() => 0)
const deMao = dente((z) => [1, -1, 0.5, -0.5, 1, 0, -1][Math.floor(z / 7) % 7]) // degrau a cada 7 cortes
const sagital = dente((z) => (raioDe(z) ? 2 : 0))
const pintado: Dentro = (x, y, z) => deMao(x, y, z) || ([19, 23, 28, 32].includes(x) && sagital(x, y, z))
const DIM: [number, number, number] = [50, 50, 91]
/** como o servidor diz: o que so o sagital pintou */
const sobrou: Dentro = (x, y, z) => pintado(x, y, z) && !deMao(x, y, z)

describe('superfície 3D da estrutura pintada', () => {
  it('dente com degraus e lâminas: sai liso, com o mesmo volume, fechado e num pedaço só', () => {
    const { e, mm3 } = estrutura(DIM, pintado, undefined, sobrou)
    const [liso, cru, gabarito] = [medir(e, true), medir(e, false), medir(estrutura(DIM, certo).e, true)]
    expect(cru.area / gabarito.area).toBeGreaterThan(1.3) // o defeito esta mesmo la
    expect(liso.area / gabarito.area).toBeLessThan(1.08)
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
        expect(Math.abs(m.caixa[i * 2 + 1] - m.caixa[i * 2] - 8)).toBeLessThan(esp[i] * 1.5)
      }
    }
  })

  it('pedaço solto pintado fica, por menor que seja a ponta de uma raiz; só um voxel perdido some', () => {
    const bola = (cx: number, r: number): Dentro => (x, y, z) => (x - cx) ** 2 + (y - 20) ** 2 + (z - 20) ** 2 <= r * r
    const [a, voxel, resto, b] = [bola(15, 10), bola(45, 0.5), bola(45, 1.5), bola(45, 4)]
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || voxel(x, y, z)).e, true).pedacos).toBe(1)
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || resto(x, y, z)).e, true).pedacos).toBe(2)
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || b(x, y, z)).e, true).pedacos).toBe(2)
    expect(medir(estrutura([60, 40, 40], (x, y, z) => a(x, y, z) || resto(x, y, z)).e, false).pedacos).toBe(2) // "Sem suavizar" mostra tudo
  })

  it('o corte da ponta da raiz, solto do resto, continua no 3D', () => {
    const raiz: Dentro = (x, y, z) => (x - 15) ** 2 + (y - 15) ** 2 <= (z >= 14 ? 49 : z === 5 ? 1 : -1) && z <= 50
    const { e } = estrutura([30, 30, 55], raiz, [0.2, 0.2, 0.2])
    const m = medir(e, true)
    expect(m.pedacos).toBe(2)
    expect(m.caixa[4]).toBeLessThan(30 + 5 * 0.2)
  })

  const cilindro = (n: number, r: number, esp: number) => estrutura([n, n, 50], (x, y, z) => z > 2 && z < 47 && (x - (n - 1) / 2) ** 2 + (y - (n - 1) / 2) ** 2 <= (r / esp) ** 2, [esp, esp, esp])
  it('estrutura fina guarda o volume e o comprimento: canais, raízes retas e inclinadas', () => {
    const casos: [string, ReturnType<typeof estrutura>][] = [
      ...[1, 2, 3, 4, 6].map((n) => [`canal ${n}x${n}`, estrutura([n + 8, n + 8, 60], (x, y, z) => x >= 4 && x < 4 + n && y >= 4 && y < 4 + n && z >= 3 && z <= 56)] as [string, ReturnType<typeof estrutura>]),
      ['cilindro 1 mm, voxel 0,4', cilindro(12, 1, 0.4)], ['cilindro 1,5 mm, voxel 0,4', cilindro(14, 1.5, 0.4)], ['cilindro 3 mm, voxel 0,4', cilindro(22, 3, 0.4)],
      ['cilindro 1 mm, voxel 0,3', cilindro(13, 1, 0.3)], ['cilindro 2 mm, voxel 0,3', cilindro(20, 2, 0.3)],
      ['raiz inclinada', estrutura([40, 20, 60], (x, y, z) => z > 2 && z < 57 && (x - 8 - z * 0.4) ** 2 + (y - 10) ** 2 <= 3.75 ** 2, [0.4, 0.4, 0.4])],
    ]
    const medidos = casos.map(([nome, { e, mm3 }]) => { const m = medir(e, true); return { nome, volume: Math.round((m.volume / mm3 - 1) * 1000) / 10, altura: Math.round((m.caixa[5] - m.caixa[4]) / e.espacamento_mm[2] * 10) / 10, abertas: m.abertas, pedacos: m.pedacos } })
    for (const m of medidos) {
      expect(Math.abs(m.volume), m.nome).toBeLessThan(3)
      expect([m.abertas, m.pedacos], m.nome).toEqual([0, 1])
    }
  })

  it.each([[false], [true]])('molar: as raízes finas não encurtam nem se soltam; com lâmina sagital em cada raiz = %s', (comLamina) => {
    for (const esp of [0.4, 0.3, 0.2]) for (const apice of [0.3, 0.5, 0.75]) {
      const dim = [16 / esp, 12 / esp, 24 / esp].map(Math.round) as Tres
      const molar = (folga: number): Dentro => (i, j, k) => {
        const [x, y, z] = [i * esp - 8, j * esp - 6, k * esp - 2]
        if (z >= 12 && z <= 20) return (x / 5.5) ** 2 + (y / 4.5) ** 2 + ((z - 14) / 6.2) ** 2 <= 1
        if (z < 0 || z > 12) return false
        const r = apice + (z / 12) * (2 - apice) + folga
        return [-1, 1].some((l) => (x - l * (3.6 - z * 0.08)) ** 2 + y ** 2 <= r * r)
      }
      const [certo, maior] = [molar(0), molar(2 * esp)]
      const naLamina: Dentro = (i, j, k) => comLamina && [-3.2, 3.2].some((x) => i === Math.round((x + 8) / esp)) && maior(i, j, k) && !certo(i, j, k)
      const { e, mm3 } = estrutura(dim, (i, j, k) => certo(i, j, k) || naLamina(i, j, k), [esp, esp, esp], naLamina)
      const [m, cru] = [medir(e, true), medir(estrutura(dim, certo, [esp, esp, esp]).e, false)]
      const nome = `voxel ${esp}, apice ${apice}`
      expect(Math.abs(m.volume / mm3 - 1), nome).toBeLessThan(0.03)
      expect(Math.abs(m.caixa[4] - cru.caixa[4]), nome).toBeLessThan(esp / 2)
      expect(Math.abs(m.caixa[5] - cru.caixa[5]), nome).toBeLessThan(esp / 2)
      expect([m.abertas, m.pedacos], nome).toEqual([0, 1])
    }
  })

  it('bloco pequeno não incha para compensar os cantos', () => {
    const m = medir(estrutura([12, 14, 24], (x, y, z) => x >= 2 && x < 10 && y >= 2 && y < 12 && z >= 2 && z < 22, [1, 1, 1]).e, true)
    ;[8, 10, 20].forEach((n, i) => expect(Math.abs(m.caixa[i * 2 + 1] - m.caixa[i * 2] - n)).toBeLessThan(0.6))
  })

  it('duas partes a 2 voxels uma da outra não se juntam; corte isolado continua', () => {
    const dois = estrutura([44, 24, 24], (x, y, z) => y > 2 && y < 21 && z > 2 && z < 21 && ((x > 2 && x < 21) || (x > 22 && x < 41)))
    expect(medir(dois.e, true).pedacos).toBe(2)
    const comCorte = estrutura([40, 40, 60], (x, y, z) => (x - 20) ** 2 + (y - 20) ** 2 <= 144 && ((z > 2 && z < 35) || z === 55))
    const m = medir(comCorte.e, true)
    expect(m.pedacos).toBe(2)
    expect(m.caixa[5] - m.caixa[4]).toBeGreaterThan(52 * 0.2)
  })

  it('estrutura que encosta na beira do exame sai fechada, com e sem suavizar', () => {
    const { e } = estrutura([20, 20, 20], (x, y, z) => x < 12 && y < 12 && z < 12)
    for (const suavizar of [true, false]) expect(medir(e, suavizar).abertas).toBe(0)
  })
})
