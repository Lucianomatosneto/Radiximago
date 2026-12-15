// @vitest-environment node
//
// DESENHO 2D (14/12/2026): monta a Marcacao a partir de dois pontos relativos
// (0-1). Parte pura usada pela camada de desenho do visor nativo.
import { describe, it, expect } from 'vitest'
import { construirMarcacao } from '../../../../frontend/src/lib/estacao/desenho2d'

describe('construirMarcacao', () => {
  it('oval: usa o canto superior esquerdo e o tamanho', () => {
    const m = construirMarcacao('oval', [0.2, 0.2], [0.5, 0.6])
    expect(m?.tipo).toBe('oval')
    expect(m?.x).toBeCloseTo(0.2)
    expect(m?.y).toBeCloseTo(0.2)
    expect(m?.largura).toBeCloseTo(0.3)
    expect(m?.altura).toBeCloseTo(0.4)
    expect(m?.id).toBeTruthy()
  })

  it('arrasto ao contrario: normaliza para o canto superior esquerdo', () => {
    const m = construirMarcacao('retangulo', [0.5, 0.6], [0.2, 0.2])
    expect(m?.x).toBeCloseTo(0.2)
    expect(m?.y).toBeCloseTo(0.2)
    expect(m?.largura).toBeCloseTo(0.3)
    expect(m?.altura).toBeCloseTo(0.4)
  })

  it('seta: guarda cauda (x1,y1) e ponta (x2,y2)', () => {
    const m = construirMarcacao('seta', [0.1, 0.1], [0.4, 0.5])
    expect(m?.tipo).toBe('seta')
    expect(m?.x1).toBeCloseTo(0.1)
    expect(m?.y1).toBeCloseTo(0.1)
    expect(m?.x2).toBeCloseTo(0.4)
    expect(m?.y2).toBeCloseTo(0.5)
  })

  it('arrasto pequeno demais: devolve null (clique acidental)', () => {
    expect(construirMarcacao('oval', [0.5, 0.5], [0.503, 0.504])).toBeNull()
    expect(construirMarcacao('seta', [0.5, 0.5], [0.502, 0.502])).toBeNull()
  })

  it('limita as coordenadas a 0-1 (clique fora da imagem)', () => {
    const m = construirMarcacao('retangulo', [-0.3, -0.2], [1.4, 1.1])
    expect(m?.x).toBe(0)
    expect(m?.y).toBe(0)
    expect(m?.largura).toBe(1)
    expect(m?.altura).toBe(1)
  })
})
