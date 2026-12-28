// RDX-178: quais pontos a tela do dente rapido pede, pelo numero do dente (FDI).
import { expect, it } from 'vitest'
import { corteDosLados, ehSuperior, marcasDe, melhorPlano, pedidosDo, raizesDe, type PontoDoDente } from '../../../../frontend/src/lib/roteiroDoDente'

it('6 pontos no dente de uma raiz, um a mais por raiz', () => {
  expect(pedidosDo(1).map((p) => p.papel)).toEqual(['coroa', 'apice', 'mesial', 'distal', 'vestibular', 'lingual'])
  expect(pedidosDo(3).filter((p) => p.papel === 'apice').map((p) => p.raiz)).toEqual([1, 2, 3])
})

it('superior ou inferior, e quantas raízes, também nos dentes de leite', () => {
  expect([11, 28, 55, 61].map(ehSuperior)).toEqual([true, true, true, true])
  expect([31, 48, 75, 81].map(ehSuperior)).toEqual([false, false, false, false])
  expect([11, 13, 14, 15, 16, 24, 27].map(raizesDe)).toEqual([1, 1, 2, 1, 3, 2, 3])
  expect([31, 34, 35, 36, 47].map(raizesDe)).toEqual([1, 1, 1, 2, 2])
  expect([53, 54, 65, 74, 85].map(raizesDe)).toEqual([1, 3, 3, 2, 2])
})

it('melhor plano: comprimento no sagital (frente) ou coronal (trás); lados no axial', () => {
  expect([melhorPlano('coroa', 11), melhorPlano('apice', 43), melhorPlano('coroa', 45), melhorPlano('apice', 26), melhorPlano('mesial', 11)]).toEqual(['sagital', 'sagital', 'coronal', 'coronal', 'axial'])
})

const p = (papel: PontoDoDente['papel'], corte: number, mais = {}): PontoDoDente => ({ papel, coluna: 1, linha: 2, corte, ...mais })
it('o corte dos lados fica a um quarto do caminho da coroa à raiz', () => {
  expect(corteDosLados([p('coroa', 10)])).toBeNull()
  expect(corteDosLados([p('coroa', 10), p('apice', 90)])).toBe(30)
  expect(corteDosLados([p('coroa', 90), p('apice', 10), p('apice', 30)])).toBe(73)
})

it('só há marcas com todos os pontos; os a mais levam o lado', () => {
  const seis = [p('coroa', 9), p('apice', 1), p('mesial', 7), p('distal', 7), p('vestibular', 7), p('lingual', 7)]
  expect(marcasDe(seis.slice(0, 5), 1)).toBeNull()
  expect(marcasDe(seis, 2)).toBeNull()
  expect(marcasDe([...seis, p('extra', 5, { dentro: false }), p('extra', 6, { dentro: true })], 1)).toMatchObject({ coroa: { corte: 9 }, apices: [{ corte: 1 }], extras: [{ corte: 5, dentro: false }, { corte: 6, dentro: true }] })
})
