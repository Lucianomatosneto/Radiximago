// AQUISICAO EM ROTACAO DO 3D (01/12/2026): a matematica (sem WebGL).
// frontend/src/lib/estacao/rotacao.ts
import { describe, expect, it } from 'vitest'
import {
  cameraDaTomada, limparPasso, limparQuantidades, planoDeTomadas, rotuloDaTomada, tamanhoDaFoto, totalTomadas,
} from '../../../../frontend/src/lib/estacao/rotacao'

const perto = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6))
// camera olhando de +z para o centro (0,0,0), "para cima" = +y, tela: direita = +x
const FRENTE = { focalPoint: [0, 0, 0], position: [0, 0, 100], viewUp: [0, 1, 0] }

describe('quantas fotos e em que ordem', () => {
  it('arruma os numeros digitados', () => {
    expect(limparQuantidades({ esquerda: 2.7, direita: -3, cima: 99, baixo: Number.NaN })).toEqual({ esquerda: 2, direita: 0, cima: 18, baixo: 0 })
    expect(limparQuantidades({})).toEqual({ esquerda: 0, direita: 0, cima: 0, baixo: 0 })
    expect([limparPasso(0), limparPasso(12.4), limparPasso(90), limparPasso(Number.NaN)]).toEqual([1, 12, 45, 10])
  })

  it('ordem do filme: esquerda (de fora para dentro), frente, direita, cima, baixo', () => {
    const q = { esquerda: 2, direita: 1, cima: 2, baixo: 1 }
    expect(totalTomadas(q)).toBe(7)
    expect(planoDeTomadas(q, 15)).toEqual([
      { direcao: 'esquerda', graus: 30 }, { direcao: 'esquerda', graus: 15 },
      { direcao: 'frente', graus: 0 },
      { direcao: 'direita', graus: 15 },
      { direcao: 'cima', graus: 30 }, { direcao: 'cima', graus: 15 },
      { direcao: 'baixo', graus: 15 },
    ])
    expect(planoDeTomadas({ esquerda: 0, direita: 0, cima: 0, baixo: 0 }, 10)).toEqual([{ direcao: 'frente', graus: 0 }])
  })

  it('rotulos de cada foto', () => {
    const nomes = { frente: 'Frente', esquerda: 'Esquerda', direita: 'Direita', cima: 'Cima', baixo: 'Baixo' }
    expect(rotuloDaTomada({ direcao: 'frente', graus: 0 }, nomes)).toBe('Frente')
    expect(rotuloDaTomada({ direcao: 'cima', graus: 20 }, nomes)).toBe('Cima 20°')
  })
})

describe('camera de cada foto', () => {
  it('frente: a mesma camera (copia, sem mexer na original)', () => {
    const c = cameraDaTomada(FRENTE, { direcao: 'frente', graus: 0 })
    expect(c).toEqual(FRENTE)
    expect(c.position).not.toBe(FRENTE.position)
    expect(cameraDaTomada(FRENTE, { direcao: 'direita', graus: 0 })).toEqual(FRENTE)
  })

  it('esquerda e direita: anda em volta, na mesma altura, mesma distancia', () => {
    const e = cameraDaTomada(FRENTE, { direcao: 'esquerda', graus: 90 })
    perto(e.position, [-100, 0, 0]) // foi para a esquerda da tela (-x)
    perto(e.viewUp, [0, 1, 0])
    const d = cameraDaTomada(FRENTE, { direcao: 'direita', graus: 30 })
    perto(d.position, [50, 0, 100 * Math.cos(Math.PI / 6)])
    expect(Math.hypot(...d.position)).toBeCloseTo(100, 6)
    perto(d.focalPoint, [0, 0, 0])
  })

  it('cima e baixo: sobe/desce e o "para cima" gira junto', () => {
    const c = cameraDaTomada(FRENTE, { direcao: 'cima', graus: 90 })
    perto(c.position, [0, 100, 0]) // olha de cima
    perto(c.viewUp, [0, 0, -1])
    const b = cameraDaTomada(FRENTE, { direcao: 'baixo', graus: 45 })
    perto(b.position, [0, -100 * Math.SQRT1_2, 100 * Math.SQRT1_2])
  })

  it('vale para qualquer posicao de partida (centro fora da origem)', () => {
    const outra = { focalPoint: [10, 20, 30], position: [10, 120, 30], viewUp: [0, 0, 1] }
    // olhando de cima (+y), "para cima" = +z: a direita da tela e cross(cima, normal) = (0,0,1)x(0,1,0) = (-1,0,0)
    perto(cameraDaTomada(outra, { direcao: 'direita', graus: 90 }).position, [-90, 20, 30])
  })
})

it('tamanho da foto gravada: no maximo 1024 no lado maior, mantendo a proporcao', () => {
  expect(tamanhoDaFoto(800, 600)).toEqual([800, 600])
  expect(tamanhoDaFoto(2048, 1024)).toEqual([1024, 512])
  expect(tamanhoDaFoto(500, 3000)).toEqual([171, 1024])
  expect(tamanhoDaFoto(0, 0)).toEqual([1, 1])
})
