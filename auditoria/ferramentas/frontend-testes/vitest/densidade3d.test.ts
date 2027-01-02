// RDX-362: porcentagem e cor da densidade na superficie, em peca artificial de densidade conhecida.
import { describe, expect, it } from 'vitest'
import { corDaDensidade, desempacotarTons, mapaDeDensidade, NEUTRO, porcentagem, porDentro, tomSobASuperficie, volumePorDentro } from '../../../../frontend/src/lib/densidade3d'

type N3 = [number, number, number]
const N: N3 = [40, 40, 50]
/** cilindro de raio 5 mm, voxel 0,3 mm; `hu` diz o tom em cada lugar (mm, a partir do centro) */
function peca(hu: (x: number, y: number, z: number) => number, esp: N3 = [0.3, 0.3, 0.3], raio = 5) {
  const tinta = new Uint8Array(N[0] * N[1] * N[2])
  const tons: number[] = []
  for (let z = 0, i = 0; z < N[2]; z++) for (let y = 0; y < N[1]; y++) for (let x = 0; x < N[0]; x++, i++) {
    const [a, b, c] = [(x - 19.5) * esp[0], (y - 19.5) * esp[1], z * esp[2]]
    if (Math.hypot(a, b) > raio || z < 2 || z > 47) continue
    tinta[i] = 1
    tons.push(Math.round(hu(a, b, c)))
  }
  return mapaDeDensidade(tinta, Int16Array.from(tons), N, esp, [10, 20, 30])!
}
/** le na superficie do cilindro, no angulo e na altura pedidos */
const ler = (m: ReturnType<typeof peca>, angulo: number, z: number, raio = 5) => {
  const fora = [Math.cos(angulo), Math.sin(angulo), 0]
  return porcentagem(m, tomSobASuperficie(m, [10 + 19.5 * m.espacamento[0] + fora[0] * raio, 20 + 19.5 * m.espacamento[1] + fora[1] * raio, 30 + z], fora)!)
}

describe('densidade na superficie do 3D', () => {
  it('peca uniforme, com ruido: 100% em toda parte, e nenhuma cor', () => {
    let s = 7
    const ruido = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 300 }
    const m = peca(() => 1500 + ruido())
    expect(Math.abs(m.referencia / 1500 - 1)).toBeLessThan(0.01)
    for (let a = 0; a < 6.28; a += 0.3) for (const z of [2, 5, 8, 12]) {
      const p = ler(m, a, z)
      expect(Math.abs(p - 100)).toBeLessThan(8)
      expect(corDaDensidade(p)).toEqual(corDaDensidade(100))
    }
  })

  it('regiao menos densa e regiao mais densa: a porcentagem certa no lugar certo', () => {
    // metade da frente (x > 3) a 60%, e a de tras (x < -3) a 160%
    const m = peca((x) => (x > 2.5 ? 900 : x < -2.5 ? 2400 : 1500))
    expect(m.referencia).toBeCloseTo(1500, -1)
    expect(Math.abs(ler(m, 0, 7) - 60)).toBeLessThan(2)
    expect(Math.abs(ler(m, Math.PI, 7) - 160)).toBeLessThan(2)
    expect(Math.abs(ler(m, Math.PI / 2, 7) - 100)).toBeLessThan(2)
    const [azul, laranja] = [corDaDensidade(60), corDaDensidade(160)]
    expect(azul[2] - azul[0]).toBeGreaterThan(100)
    expect(laranja[0] - laranja[2]).toBeGreaterThan(100)
    expect(corDaDensidade(160, false)).toEqual(corDaDensidade(100)) // sem o laranja
    expect(corDaDensidade(60, false)).toEqual(azul)
  })

  it('o ar de fora nao entra na conta: peca fina fica em 100%', () => {
    const m = peca(() => 1400, [0.3, 0.3, 0.3], 0.5)
    expect(ler(m, 0, 7, 0.5)).toBeCloseTo(100, 0)
  })

  it('voxel de 1 mm na altura: o corte vizinho nao contamina', () => {
    const m = peca((_x, _y, z) => (z > 30 ? 750 : 1500), [0.3, 0.3, 1])
    expect(ler(m, 0, 10)).toBeCloseTo(100, 0)
    expect(ler(m, 0, 40)).toBeCloseTo(50, 0)
  })

  it('faixa neutra, e cores que mudam sem degrau', () => {
    for (let p = NEUTRO[0]; p <= NEUTRO[1]; p++) expect(corDaDensidade(p)).toEqual(corDaDensidade(100))
    for (let p = 0; p < 300; p++) corDaDensidade(p).forEach((c, i) => expect(Math.abs(c - corDaDensidade(p + 1)[i])).toBeLessThan(12))
  })

  it('tons que nao combinam com a tinta: nao ha mapa', () => {
    expect(mapaDeDensidade(Uint8Array.from([1, 1, 0, 0]), Int16Array.from([5]), [4, 1, 1], [1, 1, 1], [0, 0, 0])).toBeNull()
    expect(mapaDeDensidade(new Uint8Array(4), new Int16Array(0), [4, 1, 1], [1, 1, 1], [0, 0, 0])).toBeNull()
  })

  it('tons do servidor: int16, com negativo', () => {
    const b = Buffer.from(Int16Array.from([-1000, 0, 3071]).buffer).toString('base64')
    expect([...desempacotarTons(b)]).toEqual([-1000, 0, 3071])
  })
})

// RDX-369, teste do Luciano na v228: 253% do miolo apareceu rosa, cor que a legenda nao tem
it('acima do fim da legenda, a cor continua a do fim dela', () => {
  const fim = corDaDensidade(190)
  for (const pct of [191, 253, 400, 3000]) expect(corDaDensidade(pct), `${pct}%`).toEqual(fim)
  for (let pct = -50; pct < 500; pct += 1) for (const c of corDaDensidade(pct)) expect(c >= 0 && c <= 255, `${pct}%`).toBe(true)
})

describe('modo Transparente (RDX-363)', () => {
  const em = (v: Uint8Array, x: number, y: number, z: number) => { const i = 4 * (x + N[0] * (y + N[1] * z)); return { cor: [...v.slice(i, i + 3)], a: v[i + 3] } }

  it('canal pintado junto: azul e visivel no lugar dele; miolo quase invisivel; nada fora da tinta', () => {
    const canal = (x: number, y: number) => Math.hypot(x - 1.5, y) < 0.9
    const m = peca((x, y) => (canal(x, y) ? 400 : 1500))
    const v = volumePorDentro(m)
    const [noCanal, noMiolo] = [em(v, 25, 20, 25), em(v, 8, 20, 25)] // x = 1,65 e -3,45 mm
    expect(noCanal.a).toBeGreaterThan(150)
    expect(noCanal.cor[2] - noCanal.cor[0]).toBeGreaterThan(150)
    expect(noMiolo.a).toBeGreaterThan(5)
    expect(noMiolo.a).toBeLessThan(25)
    for (let i = 0; i < m.tinta.length; i++) if (!m.tinta[i]) expect(v[4 * i + 3]).toBe(0)
  })

  it('cavidade com ar ou quase zero, pintada junto, continua azul, e nao some', () => {
    for (const tom of [-900, 0, 30, 150]) {
      const noVao = em(volumePorDentro(peca((x, y) => (Math.hypot(x - 1.5, y) < 0.9 ? tom : 1500))), 25, 20, 25)
      expect(noVao.a, `tom ${tom}`).toBeGreaterThan(150)
      expect(noVao.cor[2] - noVao.cor[0], `tom ${tom}`).toBeGreaterThan(150)
    }
  })

  it('a casca, que mistura o dente com o ar ao lado, nao sai azul', () => {
    const m = peca((x, y) => (Math.hypot(x, y) > 4.75 ? 700 : 1500)) // so a camada de fora
    const v = volumePorDentro(m)
    let azuis = 0
    for (let i = 0; i < m.tinta.length; i++) if (v[4 * i + 3] > 100) azuis++
    expect(azuis).toBe(0)
  })

  it('peca fina, quase so casca: continua aparecendo', () => {
    const v = volumePorDentro(peca(() => 1500, [0.3, 0.3, 0.3], 0.5))
    expect(v.filter((_, i) => i % 4 === 3 && v[i] > 0).length).toBeGreaterThan(100)
  })

  it('opacidade muda sem salto', () => {
    for (let p = 0; p < 250; p++) expect(Math.abs(porDentro(p + 1).opacidade - porDentro(p).opacidade)).toBeLessThan(0.0105)
  })
})
