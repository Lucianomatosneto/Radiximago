// RDX-366: a tinta que falta na borda. Exames artificiais: o dente inteiro, e a pintura encolhida por dentro dele. Os numeros
// em `REFERENCIA` sao os do random_walker do scikit-image 0.26 (com o scipy.ndimage), nos mesmos exames: a conta da tela
// tem de propor os mesmos voxels.
import { describe, expect, it } from 'vitest'
import { completarTinta } from '../../../../frontend/src/lib/completarTinta'
import { distancia2 } from '../../../../frontend/src/lib/superficie3d'
import { exame, type Opcoes } from './denteDePintura'

/** a pintura `falta` mm para dentro da borda do dente */
function encolhida(o: Opcoes, falta: number) {
  const e = exame(o)
  const m = Math.min(...e.espacamento)
  const fundo = distancia2((i) => !e.dente[i], e.dimensoes, e.espacamento.map((x) => x / m))
  return { ...e, ocupados: null as Uint8Array | null, tinta: e.dente.map((d, i) => (d && Math.sqrt(fundo[i]) * m > falta ? 1 : 0)) }
}
const quantos = (v: Uint8Array) => v.reduce((a, b) => a + b, 0)

const REFERENCIA: [string, Opcoes, number, number][] = [
  ['falta 0,5 mm', {}, 0.5, 5908],
  ['com ruido', { ruido: 150 }, 0.5, 5908],
  ['muito ruido, falta menos', { ruido: 300 }, 0.35, 4212],
  ['ponto de 0,2 mm', { espacamento: [0.2, 0.2, 0.2], ruido: 100 }, 0.5, 23294],
  ['corte mais grosso, com canal', { espacamento: [0.25, 0.25, 0.5], ruido: 100, canal: true }, 0.5, 5926],
  ['falta mais do que o alcance', { ruido: 100 }, 1, 8148],
]

describe('completar a tinta que falta', () => {
  it.each(REFERENCIA)('%s: o mesmo que o scikit-image, e so dente', (_nome, opcoes, falta, total) => {
    const e = encolhida(opcoes, falta)
    const novos = completarTinta(e)!
    expect(quantos(novos)).toBe(total)
    expect(novos.some((v, i) => v && (e.tinta[i] || !e.dente[i]))).toBe(false)
  })

  it('nao passa de 0,7 mm da tinta de antes', () => {
    const e = encolhida({ espacamento: [0.2, 0.2, 0.2] }, 1.2)
    const longe = distancia2((i) => e.tinta[i] === 1, e.dimensoes, [1, 1, 1])
    const maior = completarTinta(e)!.reduce((m, v, i) => (v ? Math.max(m, Math.sqrt(longe[i]) * 0.2) : m), 0)
    expect(maior).toBeGreaterThan(0.5)
    expect(maior).toBeLessThan(0.7)
  })

  it('a pintura que ja acompanha a imagem nao ganha nada, com ruido ou canal', () => {
    for (const o of [{}, { ruido: 250 }, { canal: true }] as Opcoes[]) {
      const e = exame(o)
      expect(quantos(completarTinta({ ...e, tinta: e.dente, ocupados: null })!), JSON.stringify(o)).toBe(0)
    }
  })

  it('canal e cavidade continuam vazios: fechados na tinta, ou abertos para fora', () => {
    for (const ate of [4, 20]) { // 20 = o canal sai pela coroa
      const e = encolhida({ canal: true }, 0.5)
      const [nx, ny, nz] = e.dimensoes
      const noCanal = (i: number) => {
        const [x, y, z] = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
        return Math.hypot((x - nx / 2) * 0.3, (y - ny / 2) * 0.3) < 0.6 && (z - nz / 2) * 0.3 < ate && (z - nz / 2) * 0.3 > -7
      }
      // canal claro, como com material dentro: so o tom nao o protegeria
      e.tons.forEach((_, i) => { if (noCanal(i)) e.tons[i] = ate === 4 ? 1400 : 150 })
      e.tinta.forEach((_, i) => { if (noCanal(i)) e.tinta[i] = 0 })
      const novos = completarTinta(e)!
      expect(quantos(novos)).toBeGreaterThan(1000)
      expect(novos.some((v, i) => v && noCanal(i)), `ate ${ate}`).toBe(false)
    }
  })

  it('o vao entre duas raizes, com osso dentro, continua vazio', () => {
    const e = exame()
    const [nx, ny, nz] = e.dimensoes
    const raizes = (i: number, raio: number) => {
      const [x, y, z] = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))].map((c, k) => (c - [nx, ny, nz][k] / 2) * 0.3)
      const coroa = z > 2 && z < 7 && Math.hypot(x, y) < raio + 1.9
      return coroa || (z <= 2 && z > -8 && Math.min(Math.hypot(x - 1.9, y), Math.hypot(x + 1.9, y)) < raio)
    }
    e.tons.forEach((_, i) => { e.tons[i] = raizes(i, 1.5) ? 1500 : 500 }) // vao de 0,8 mm
    const novos = completarTinta({ ...e, tinta: e.tinta.map((_, i) => (raizes(i, 1.1) ? 1 : 0)), ocupados: null })!
    expect(quantos(novos)).toBeGreaterThan(500)
    expect(novos.some((v, i) => v && !raizes(i, 1.5))).toBe(false)
  })

  it('nunca entra no que ja esta ocupado', () => {
    const e = encolhida({}, 0.5)
    const livre = completarTinta(e)!
    const ocupados = e.tinta.map((t, i) => (!t && i % e.dimensoes[0] > e.dimensoes[0] / 2 ? 1 : 0))
    expect(livre.some((v, i) => v && ocupados[i])).toBe(true)
    const novos = completarTinta({ ...e, ocupados })!
    expect(quantos(novos)).toBeGreaterThan(0)
    expect(novos.some((v, i) => v && ocupados[i])).toBe(false)
  })

  it('so propoe: a pintura recebida nao muda; pintura fina, sem tom ou tamanhos trocados: nao propoe', () => {
    const e = encolhida({}, 0.5)
    const antes = e.tinta.slice()
    completarTinta(e)
    expect(e.tinta).toEqual(antes)
    const fina = e.tinta.map((t, i) => (t && i % e.dimensoes[0] === Math.round(e.dimensoes[0] / 2) ? 1 : 0))
    expect(completarTinta({ ...e, tinta: fina })).toBeNull()
    expect(completarTinta({ ...e, tinta: new Uint8Array(fina.length) })).toBeNull()
    expect(completarTinta({ ...e, tons: e.tons.map(() => -800) })).toBeNull()
    expect(completarTinta({ ...e, tons: e.tons.slice(1) })).toBeNull()
    expect(completarTinta({ ...e, ocupados: new Uint8Array(3) })).toBeNull()
    // caixa justa demais: nada nela e fora com certeza, e tudo viraria dente
    const n = [9, 9, 9] as [number, number, number]
    const miolo = Uint8Array.from({ length: 729 }, (_, i) => ([i % 9, Math.floor(i / 9) % 9, Math.floor(i / 81)].every((c) => c > 1 && c < 7) ? 1 : 0))
    expect(completarTinta({ tinta: miolo, tons: new Int16Array(729).fill(1500), ocupados: null, dimensoes: n, espacamento: [0.3, 0.3, 0.3] })).toBeNull()
  })
})
