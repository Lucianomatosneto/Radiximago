// RDX-362: porcentagem e cor da densidade na superficie, em peca artificial de densidade conhecida.
import { describe, expect, it } from 'vitest'
import { corDaDensidade, desempacotarTons, mapaDeDensidade, NEUTRO, porcentagem, tomSobASuperficie } from '../../../../frontend/src/lib/densidade3d'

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
