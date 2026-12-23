// MOTOR DE SEMENTES (Fatia 3, 21/12/2026): GrowCut 2D em lib/pinturaAlgoritmos.
// Casos sintéticos com resposta conhecida: duas regiões com borda nítida, a
// barreira (semente de fora) que impede o vazamento, e sem semente de dentro.
import { describe, expect, it } from 'vitest'
import { growCut, type SementeGrowCut } from '../../../../frontend/src/lib/pinturaAlgoritmos'
import { growCutReferencia } from './apoio-growcut-referencia'

function soma(m: Uint8Array): number {
  let s = 0
  for (const v of m) s += v
  return s
}

describe('growCut: segmentação assistida por sementes', () => {
  it('borda nítida: a semente de dentro toma só o lado dela; a de fora barra o outro', () => {
    const w = 24
    const h = 24
    // metade esquerda escura (40), metade direita clara (220): borda forte em x=12
    const cinza = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cinza[y * w + x] = x < 12 ? 40 : 220
    const sementes: SementeGrowCut[] = [
      { x: 5, y: 12, dentro: true }, // verde, na esquerda
      { x: 18, y: 12, dentro: false }, // vermelho, na direita
    ]
    const m = growCut(cinza, w, h, sementes)
    // a esquerda (onde está a semente) é tomada
    expect(m[12 * w + 5]).toBe(1)
    expect(m[12 * w + 2]).toBe(1)
    expect(m[2 * w + 2]).toBe(1)
    // a direita (depois da borda) NÃO entra
    expect(m[12 * w + 18]).toBe(0)
    let direita = 0
    for (let y = 0; y < h; y++) for (let x = 14; x < w; x++) direita += m[y * w + x]
    expect(direita).toBe(0)
    expect(soma(m)).toBeGreaterThan(0)
  })

  it('sem semente de dentro: devolve máscara vazia', () => {
    const w = 16
    const h = 16
    const cinza = new Uint8Array(w * h).fill(150)
    const m = growCut(cinza, w, h, [{ x: 8, y: 8, dentro: false }])
    expect(soma(m)).toBe(0)
  })

  it('campo uniforme: a barreira (semente de fora) limita o crescimento', () => {
    const w = 28
    const h = 20
    const cinza = new Uint8Array(w * h).fill(150) // sem borda: só as sementes separam
    const m = growCut(cinza, w, h, [
      { x: 6, y: 10, dentro: true },
      { x: 22, y: 10, dentro: false },
    ])
    expect(m[10 * w + 6]).toBe(1) // a semente de dentro
    expect(m[10 * w + 22]).toBe(0) // a de fora não é tomada
    expect(m[10 * w + 25]).toBe(0) // o lado da barreira fica de fora
    // sem a barreira, o verde tomaria tudo; com ela, sobra menos que o campo todo
    expect(soma(m)).toBeLessThan(w * h)
  })

  it('raio: a semente carimba uma área maior quando o raio aumenta', () => {
    const w = 20
    const h = 20
    const cinza = new Uint8Array(w * h).fill(100)
    const r0 = growCut(cinza, w, h, [{ x: 10, y: 10, dentro: true }], { raio: 0, iteracoes: 1 })
    const r3 = growCut(cinza, w, h, [{ x: 10, y: 10, dentro: true }], { raio: 3, iteracoes: 1 })
    expect(soma(r3)).toBeGreaterThan(soma(r0))
  })
})

describe('growCut rapido (RDX-029)', () => {
  it('da o mesmo resultado, ponto a ponto, da conta que olhava a caixa inteira', () => {
    let s = 7
    const sorteio = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 // sempre os mesmos numeros
    let comEstrutura = 0
    for (let caso = 0; caso < 60; caso++) {
      const w = 20 + Math.floor(sorteio() * 70)
      const h = 20 + Math.floor(sorteio() * 70)
      const ruido = [0, 8, 60, 255][caso % 4] // de imagem lisa (cheia de empates) a so ruido
      const cinza = Uint8Array.from({ length: w * h }, (_, i) => {
        const dentro = Math.hypot((i % w) - w / 2, Math.floor(i / w) - h / 2) < Math.min(w, h) / 3
        return Math.min(255, (dentro ? 70 : 170) * (ruido === 255 ? 0 : 1) + Math.floor(sorteio() * (ruido + 1)))
      })
      const sementes = Array.from({ length: 2 + Math.floor(sorteio() * 6) }, (_, i) => ({ x: Math.floor(sorteio() * w), y: Math.floor(sorteio() * h), dentro: i % 2 === 0 }))
      const opc = caso % 3 === 0 ? { iteracoes: 1 + Math.floor(sorteio() * 20), raio: caso % 5 } : {}
      const nova = growCut(cinza, w, h, sementes, opc)
      expect(Buffer.from(nova).equals(Buffer.from(growCutReferencia(cinza, w, h, sementes, opc))), `caso ${caso}`).toBe(true)
      if (nova.includes(1) && nova.includes(0)) comEstrutura++
    }
    expect(comEstrutura).toBeGreaterThan(40) // os casos nao sao triviais
  })
})
