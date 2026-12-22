// MOTOR DE SEMENTES (Fatia 3, 21/12/2026): GrowCut 2D em lib/pinturaAlgoritmos.
// Casos sintéticos com resposta conhecida: duas regiões com borda nítida, a
// barreira (semente de fora) que impede o vazamento, e sem semente de dentro.
import { describe, expect, it } from 'vitest'
import { growCut, sementesDaMascara, type SementeGrowCut } from '../../../../frontend/src/lib/pinturaAlgoritmos'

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

// SEMENTES A PARTIR DE MÁSCARA (P2-08, 22/12/2026): converter uma máscara
// pintada em sementes (verde dentro, vermelho no anel em volta) para propagar
// a estrutura a um corte vizinho.
describe('sementesDaMascara: máscara -> sementes para propagar aos vizinhos', () => {
  it('máscara vazia não gera sementes', () => {
    const w = 20
    const h = 20
    expect(sementesDaMascara(new Uint8Array(w * h), w, h)).toEqual([])
  })

  it('gera sementes DENTRO (dentro da máscara) e FORA (anel em volta)', () => {
    const w = 40
    const h = 40
    // quadrado cheio 12..27 em x e y
    const m = new Uint8Array(w * h)
    for (let y = 12; y < 28; y++) for (let x = 12; x < 28; x++) m[y * w + x] = 1
    const sementes = sementesDaMascara(m, w, h, 4)
    const dentro = sementes.filter((s) => s.dentro)
    const fora = sementes.filter((s) => !s.dentro)
    // há sementes dos dois tipos
    expect(dentro.length).toBeGreaterThan(0)
    expect(fora.length).toBeGreaterThan(0)
    // toda semente "dentro" cai sobre a máscara; toda "fora" cai fora dela
    expect(dentro.every((s) => m[s.y * w + s.x] === 1)).toBe(true)
    expect(fora.every((s) => m[s.y * w + s.x] === 0)).toBe(true)
  })

  it('as sementes recriam a estrutura num corte vizinho parecido (GrowCut)', () => {
    const w = 40
    const h = 40
    // corte A: um "dente" claro (200) sobre fundo escuro (30); pinto-o todo
    const cinzaA = new Uint8Array(w * h).fill(30)
    const m = new Uint8Array(w * h)
    for (let y = 14; y < 26; y++) for (let x = 14; x < 26; x++) { cinzaA[y * w + x] = 200; m[y * w + x] = 1 }
    // corte vizinho B: o mesmo dente, levemente deslocado
    const cinzaB = new Uint8Array(w * h).fill(30)
    for (let y = 15; y < 27; y++) for (let x = 15; x < 27; x++) cinzaB[y * w + x] = 200
    const sementes = sementesDaMascara(m, w, h, 3)
    const rec = growCut(cinzaB, w, h, sementes)
    // recriou algo não vazio, concentrado na região do dente em B
    expect(soma(rec)).toBeGreaterThan(0)
    expect(rec[20 * w + 20]).toBe(1) // centro do dente é tomado
    expect(rec[2 * w + 2]).toBe(0) // o canto (fundo) não
  })
})
