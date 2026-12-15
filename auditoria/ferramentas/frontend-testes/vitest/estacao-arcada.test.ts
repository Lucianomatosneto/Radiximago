// PANORAMICA A PARTIR DO VOLUME (04/12/2026): frontend/src/lib/estacao/arcada.ts
// limites (os mesmos do servidor), ponto clicado -> pixel da serie, previa da
// curva suave, comprimento e quantos cortes transversais saem.
import { describe, expect, it } from 'vitest'
import {
  LIMITES, caminhoSuave, comprimentoMm, cortesEstimados, escalaTelaPorMm, faixasLaterais, larguraArrastada, limitar, meioDaCurva, pixelDoIndice, type PontoArcada,
} from '../../../../frontend/src/lib/estacao/arcada'

const ponto = (x: number, y: number): PontoArcada => ({ mundo: [x, y, 10], px: [x, y] })

describe('limites e pixels', () => {
  it('os mesmos limites do servidor; fora deles, o mais perto; invalido, o padrao', () => {
    expect(LIMITES.espessura).toEqual({ min: 0.5, max: 40, padrao: 10 })
    expect([limitar('espessura', 100), limitar('intervalo', 0.01), limitar('largura', Number.NaN)]).toEqual([40, 0.2, 40])
    expect(limitar('intervalo', 2.5)).toBe(2.5)
  })

  it('indice do volume -> coluna e linha (2 casas); fora da imagem: null', () => {
    expect(pixelDoIndice([10.123, 20.456, 64], 192, 192)).toEqual([10.12, 20.46])
    expect(pixelDoIndice([-0.3, 191.4, 0], 192, 192)).toEqual([0, 191]) // na borda: puxa para dentro
    expect(pixelDoIndice([-1, 5, 0], 192, 192)).toBeNull()
    expect(pixelDoIndice([5, 192, 0], 192, 192)).toBeNull()
    expect(pixelDoIndice([Number.NaN, 5, 0], 192, 192)).toBeNull()
  })
})

describe('previa da curva', () => {
  it('vazio, um ponto, uma reta e a curva suave pelos pontos', () => {
    expect(caminhoSuave([])).toBe('')
    expect(caminhoSuave([[1.04, 2]])).toBe('M 1 2')
    expect(caminhoSuave([[0, 0], [10, 0]])).toBe('M 0 0 L 10 0')
    const d = caminhoSuave([[0, 0], [10, 10], [20, 0]])
    expect(d.startsWith('M 0 0 C ')).toBe(true)
    expect(d.endsWith(', 20 0')).toBe(true)
    expect(d.match(/C /g)).toHaveLength(2) // um trecho por par de pontos
    expect(d).toContain(', 10 10') // passa pelo ponto do meio
  })
})

it('comprimento e cortes estimados', () => {
  const tres = [ponto(0, 0), ponto(30, 40), ponto(60, 0)]
  expect(comprimentoMm(tres)).toBe(100)
  expect(cortesEstimados(tres, 2)).toBe(51)
  expect(cortesEstimados(tres, 0)).toBe(501) // intervalo invalido: o minimo (0,2 mm)
  expect(cortesEstimados(tres.slice(0, 2), 1)).toBe(0) // menos de 3 pontos
  expect(comprimentoMm([])).toBe(0)
})

// -------------------------------------------------------- faixa lateral (11/12/2026)
describe('faixa lateral da curva (esquerda/direita)', () => {
  it('escalaTelaPorMm: px de tela por mm entre dois pontos', () => {
    // 10 mm no mundo -> 20 px na tela = 2 px/mm
    expect(escalaTelaPorMm([0, 0, 0], [10, 0, 0], [0, 0], [20, 0])).toBe(2)
    // distância nula no mundo -> 0 (sem divisão por zero)
    expect(escalaTelaPorMm([5, 5, 5], [5, 5, 5], [0, 0], [9, 9])).toBe(0)
  })

  it('faixasLaterais vazia com menos de 2 pontos ou largura <= 0', () => {
    expect(faixasLaterais([[0, 0]], 10)).toEqual({ esquerda: '', direita: '', banda: '' })
    expect(faixasLaterais([[0, 0], [10, 0]], 0)).toEqual({ esquerda: '', direita: '', banda: '' })
  })

  it('linha horizontal: bordas deslocadas para cima e para baixo pela meia-largura', () => {
    // curva reta na horizontal; normal = vertical; meia-largura 5 px
    const { esquerda, direita, banda } = faixasLaterais([[0, 0], [10, 0], [20, 0]], 5)
    // as duas bordas ficam a 5 px da linha, uma de cada lado (y = +5 e y = -5)
    expect(esquerda).toContain('M 0 5')
    expect(direita).toContain('M 0 -5')
    // a banda é um polígono fechado cobrindo as duas bordas
    expect(banda.startsWith('M ')).toBe(true)
    expect(banda.endsWith(' Z')).toBe(true)
    expect(banda).toContain('-5')
    expect(banda).toContain('5')
  })
})

// ---------------------------------------------------- arrastar a largura (13/12/2026)
describe('arrastar para ajustar a largura', () => {
  it('meioDaCurva: centro e normal no vértice do meio', () => {
    const m = meioDaCurva([[0, 0], [10, 0], [20, 0]])
    expect(m?.centro).toEqual([10, 0])
    // linha horizontal -> normal vertical unitária
    expect(Math.abs(m!.normal[0])).toBeCloseTo(0)
    expect(Math.abs(m!.normal[1])).toBeCloseTo(1)
    expect(meioDaCurva([[0, 0]])).toBeNull()
  })

  it('larguraArrastada: dobro da distância perpendicular convertida px->mm', () => {
    // centro (0,0), normal (0,1), ponteiro 10 px abaixo, escala 2 px/mm
    // distância perpendicular = 10 px = 5 mm; largura (dobro) = 10 mm
    expect(larguraArrastada([0, 0], [0, 1], [3, 10], 2)).toBeCloseTo(10)
    // escala inválida -> 0
    expect(larguraArrastada([0, 0], [0, 1], [0, 10], 0)).toBe(0)
  })
})
