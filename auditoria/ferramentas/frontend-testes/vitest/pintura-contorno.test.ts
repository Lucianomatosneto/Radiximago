// CONTORNO FECHADO COM PREENCHIMENTO (RDX-028, 23/12/2026): a ferramenta Laco ja
// faz isso. Faltava provar o volume: contornar a esfera e o cilindro do exame
// sintetico, corte a corte, e somar os voxels, como o servidor faz. Meta: 2%.
import { expect, it } from 'vitest'
import { contar, preencherPoligono } from '../../../../frontend/src/lib/pinturaAlgoritmos'

const VOXEL = 0.5 // mm, nos tres eixos
const N = 120

/** o contorno desenhado a mao: `pontos` paradas do mouse, com tremor de `tremor` pixels, sem fechar no fim */
function contorno(cx: number, cy: number, raio: number, pontos: number, tremor: number) {
  return Array.from({ length: pontos }, (_, i) => {
    const a = (2 * Math.PI * i) / pontos
    const r = raio + tremor * Math.sin(7 * a)
    return { x: cx + 0.5 + r * Math.cos(a), y: cy + 0.5 + r * Math.sin(a) } // o centro do pixel i fica em i + 0,5
  })
}
const erro = (medido: number, certo: number) => Math.abs(medido - certo) / certo

it.each([[90, 0], [40, 0], [90, 0.7]])('esfera e cilindro contornados com %i pontos e tremor de %f pixel: volume com erro de até 2%%', (pontos, tremor) => {
  let esfera = 0
  let cilindro = 0
  for (let z = 0; z < 80; z++) {
    const raio = Math.sqrt(Math.max(0, 16 ** 2 - (z - 40) ** 2))
    if (raio > 0) esfera += contar(preencherPoligono(N, N, contorno(40, 40, raio, pontos, tremor)))
    if (z >= 20 && z < 60) cilindro += contar(preencherPoligono(N, N, contorno(88, 84, 16, pontos, tremor)))
  }
  expect(erro(esfera * VOXEL ** 3, (4 / 3) * Math.PI * 8 ** 3)).toBeLessThanOrEqual(0.02)
  expect(erro(cilindro * VOXEL ** 3, Math.PI * 8 ** 2 * 20)).toBeLessThanOrEqual(0.02)
})
