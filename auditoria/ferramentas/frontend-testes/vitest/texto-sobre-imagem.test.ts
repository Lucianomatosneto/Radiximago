// RDX-034 e RDX-120: onde os textos do motor cabem no quadro.
import { expect, it } from 'vitest'
import { alturaDaBarra, apoioDoTexto, encostarBarra, escalaCabe, larguraDoTextoDaEscala, tamanhoDaBarra } from '../../../../frontend/src/lib/estacao/textoSobreImagem'

const LINHAS = ['Área: 120,3 mm² (não calibrado)', 'Média: 1500 HU', 'Mín.: 1500 HU · Máx.: 1500 HU', 'Desvio-padrão: 0'] // ~300 x 118
const desenho = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as [number, number][]

it('cabe ao lado: deixa como o motor quer', () => {
  expect(apoioDoTexto(desenho(20, 100, 60, 140), { largura: 600, altura: 340 }, LINHAS)).toBeUndefined()
  expect(apoioDoTexto(desenho(400, 100, 440, 140), { largura: 600, altura: 340 }, LINHAS)).toBeUndefined()
  expect(apoioDoTexto([], { largura: 600, altura: 340 }, LINHAS)).toBeUndefined()
})
it('não cabe ao lado: vai para baixo, ou para cima; sem lugar nenhum, não mexe', () => {
  const quadro = { largura: 438, altura: 342 }
  const [baixo] = apoioDoTexto(desenho(130, 70, 200, 155), quadro, LINHAS)!
  expect(baixo[1] - 59).toBeGreaterThanOrEqual(155) // o alto do texto fica abaixo do desenho
  const [cima] = apoioDoTexto(desenho(130, 200, 200, 300), quadro, LINHAS)!
  expect(cima[1] + 59).toBeLessThanOrEqual(200)
  expect(apoioDoTexto(desenho(130, 60, 200, 300), quadro, LINHAS)).toBeUndefined()
})
it('barra de escala: diminui e encosta até o texto caber', () => {
  for (const [larguraPx, mm, doMotor] of [[274, 60, 50], [438, 77, 25], [602, 60, 10], [289, 120, 50]]) {
    const barra = tamanhoDaBarra(doMotor, mm, larguraPx, true)
    const px = (barra / mm) * larguraPx
    const [[a], [b]] = encostarBarra([[(larguraPx + px) / 2, 0], [(larguraPx - px) / 2, 0]], larguraPx, true)
    expect(Math.max(a, b) + larguraDoTextoDaEscala(true), `${larguraPx} px`).toBeLessThanOrEqual(larguraPx)
    expect(Math.min(a, b)).toBeGreaterThanOrEqual(0)
    expect(barra).toBeLessThanOrEqual(mm * 0.6)
  }
  expect(tamanhoDaBarra(25, 77, 0, true)).toBe(25) // sem saber a largura, nao mexe
})

it('RDX-154: na miniatura (114 px) a escala some inteira; nos quadros comuns, continua', () => {
  for (const comMarca of [true, false]) {
    expect(escalaCabe(114, comMarca)).toBe(false)
    expect(escalaCabe(274, comMarca)).toBe(true)
  }
  expect(escalaCabe(0, true)).toBe(true) // sem saber a largura, nao mexe
})

it('RDX-146: a barra fica acima da letra de baixo, que ocupa os ultimos 20 pontos', () => {
  for (const altura of [150, 200, 380, 480, 900]) for (const comMarca of [true, false]) {
    const y = altura * 0.95 // onde o motor a poria
    expect(alturaDaBarra(y, altura, comMarca), `${altura} ${comMarca}`).toBeLessThanOrEqual(altura - 22)
    expect(alturaDaBarra(y, altura, comMarca)).toBeLessThanOrEqual(y)
  }
  expect(alturaDaBarra(855, 900, false)).toBe(855) // quadro alto: nao mexe
  expect(alturaDaBarra(100, Infinity, true)).toBe(86) // sem saber a altura, so a marca
})
