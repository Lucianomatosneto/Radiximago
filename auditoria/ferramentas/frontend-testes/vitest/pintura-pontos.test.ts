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
