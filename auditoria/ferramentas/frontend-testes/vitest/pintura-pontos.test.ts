// Preencher por pontos + "Ajustar à densidade" (reescrito em 22/12/2026).
// Regras do teste real do Luciano:
//  1) nunca pintar FORA da curva marcada;
//  2) preencher a estrutura INTEIRA (inclusive o interior escuro: canal/polpa);
//  3) aparar só o fundo que encostou na borda (ponto que pegou osso/vizinho).
import { describe, it, expect } from 'vitest'
import {
  preencherPorPontos,
  preencherPoligono,
  ordenarEmVolta,
  curvaSuave,
  contornoDosPontos,
  inserirNoContorno,
  contar,
  type Pt,
} from '../../../../frontend/src/lib/pinturaAlgoritmos'

const W = 60
const H = 60

// imagem sintética: "dente" claro (200) sobre fundo escuro (30), com uma
// "polpa" escura (30) no interior. O dente ocupa x[20..39], y[10..49].
function cena() {
  const g = new Uint8Array(W * H).fill(30)
  for (let y = 10; y < 50; y++) for (let x = 20; x < 40; x++) g[y * W + x] = 200
  // polpa escura interna (não encosta na borda do dente)
  for (let y = 22; y < 38; y++) for (let x = 28; x < 32; x++) g[y * W + x] = 30
  return g
}

// pontos um pouco PARA FORA do dente (o curador costuma transbordar um pouco)
const PONTOS: Pt[] = [
  { x: 20, y: 8 }, { x: 39, y: 8 }, { x: 42, y: 20 }, { x: 42, y: 39 },
  { x: 39, y: 52 }, { x: 20, y: 52 }, { x: 17, y: 39 }, { x: 17, y: 20 },
]

const dentroDaCurva = () => preencherPoligono(W, H, curvaSuave(ordenarEmVolta(PONTOS)))
const idx = (x: number, y: number) => y * W + x

describe('preencherPorPontos: ajustar à densidade (P-densidade, 22/12/2026)', () => {
  it('NUNCA pinta fora da curva marcada', () => {
    const dentro = dentroDaCurva()
    const r = preencherPorPontos(cena(), W, H, PONTOS, true)
    for (let i = 0; i < r.length; i++) if (r[i]) expect(dentro[i]).toBe(1)
  })

  it('preenche o dente inteiro, inclusive a polpa escura no interior', () => {
    const r = preencherPorPontos(cena(), W, H, PONTOS, true)
    expect(r[idx(25, 30)]).toBe(1) // dentina (claro)
    expect(r[idx(30, 30)]).toBe(1) // polpa (escuro) — interior fica pintado
    expect(r[idx(35, 15)]).toBe(1) // outra parte do dente
  })

  it('apara o fundo que encostou na borda (não vaza para o lado)', () => {
    const r = preencherPorPontos(cena(), W, H, PONTOS, true)
    // fundo dentro da curva, encostado na borda esquerda do polígono -> aparado
    expect(r[idx(18, 30)]).toBe(0)
    // o resultado é menor que a curva cheia (aparou o fundo da borda)...
    const dentro = contar(dentroDaCurva())
    expect(contar(r)).toBeLessThan(dentro)
    // ...mas manteve a maior parte do dente (não "comeu" a estrutura)
    expect(contar(r)).toBeGreaterThan(600) // dente ~ 20x40 = 800
  })

  it('sem ajuste, preenche exatamente a curva (tudo dentro, fundo incluído)', () => {
    const semAjuste = preencherPorPontos(cena(), W, H, PONTOS, false)
    const dentro = dentroDaCurva()
    expect(contar(semAjuste)).toBe(contar(dentro))
    // com ajuste pinta menos (apara o fundo da borda) que sem ajuste
    const comAjuste = preencherPorPontos(cena(), W, H, PONTOS, true)
    expect(contar(comAjuste)).toBeLessThan(contar(semAjuste))
  })
})

// RDX-175: contorno de 12 pontos com curva para dentro. A ordem em volta do centro ligava
// pontos que nao eram vizinhos, e sobravam areas.
describe('contorno com curva para dentro', () => {
  // um "C": aberto a direita, com o vao de y 20 a 40 indo ate x 20
  const C: Pt[] = [
    { x: 10, y: 10 }, { x: 25, y: 8 }, { x: 45, y: 10 }, { x: 46, y: 18 }, { x: 30, y: 20 }, { x: 21, y: 24 },
    { x: 20, y: 36 }, { x: 30, y: 40 }, { x: 46, y: 42 }, { x: 45, y: 50 }, { x: 25, y: 52 }, { x: 10, y: 50 },
  ]
  const feito = (pontos: Pt[]) => preencherPorPontos(new Uint8Array(W * H).fill(100), W, H, pontos, false)
  const area = contar(preencherPoligono(W, H, C))

  it('respeita a ordem dos cliques: os dois braços entram, o vão não', () => {
    const r = feito(C)
    for (const [x, y] of [[40, 14], [40, 46], [14, 30], [14, 14], [14, 46]]) expect(r[idx(x, y)], `${x},${y}`).toBe(1)
    for (const [x, y] of [[30, 30], [44, 30], [25, 30]]) expect(r[idx(x, y)], `${x},${y}`).toBe(0)
    expect(Math.abs(contar(r) - area) / area).toBeLessThan(0.2) // a curva arredonda os cantos
    // no sentido contrario e comecando de outro ponto, o mesmo
    expect(contar(feito([...C.slice(5), ...C.slice(0, 5)].reverse()))).toBe(contar(r))
  })

  it('a curva passa por todos os pontos marcados', () => {
    const curva = contornoDosPontos(C)
    for (const p of C) expect(Math.min(...curva.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(1e-9)
  })

  it('pontos fora de ordem: vale a volta em torno do centro, como antes', () => {
    const embaralhados = [0, 4, 1, 6, 2, 5, 3, 7].map((i) => PONTOS[i])
    expect(contornoDosPontos(embaralhados)).toEqual(curvaSuave(ordenarEmVolta(PONTOS)))
  })

  it('ponto a mais entra no trecho mais perto, também do lado de dentro da curva', () => {
    const novo = { x: 28, y: 12 } // um pouco para dentro da borda de cima
    const lista = inserirNoContorno(C, novo)
    expect(lista.indexOf(novo)).toBe(2)
    expect(lista.filter((p) => p !== novo)).toEqual(C)
    // no fim da fila, ele cortaria a figura
    expect(feito(lista)[idx(14, 30)]).toBe(1)
    expect(contar(feito(lista))).toBeGreaterThan(area * 0.88)
  })
})
