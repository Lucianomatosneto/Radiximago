// CALIBRACAO DAS MEDIDAS (06/12/2026, BUG-02): a escala corrigida nos
// metadados antes do motor; as proporcoes nao mudam, so a escala.
import { describe, expect, it } from 'vitest'
import { aplicarCalibracao, mmPorPixelPelaLinha, pixelDoArquivo } from '../../../../frontend/src/lib/estacao/calibracao'

const corte = {
  '00280030': { vr: 'DS', Value: [1, 1] },
  '00200032': { vr: 'DS', Value: [-10, 20, 5] },
  '00180050': { vr: 'DS', Value: [1] },
  '00080018': { vr: 'UI', Value: ['1.2.3'] },
}

describe('calibracao', () => {
  it('multiplica pixel, posicao e espessura pelo fator; o resto nao muda', () => {
    const c = aplicarCalibracao(corte, 0.3)
    expect(c['00280030'].Value).toEqual([0.3, 0.3])
    expect(c['00200032'].Value).toEqual([-3, 6, 1.5])
    expect(c['00180050'].Value).toEqual([0.3])
    expect(c['00080018']).toBe(corte['00080018'])
    expect(corte['00280030'].Value).toEqual([1, 1]) // o original nao e alterado
  })

  it('arquivo sem tamanho do pixel: passa a ter o valor calibrado', () => {
    const c = aplicarCalibracao({ '00200032': { vr: 'DS', Value: [0, 0, 2] } }, 0.25)
    expect(c['00280030'].Value).toEqual([0.25, 0.25])
    expect(c['00200032'].Value).toEqual([0, 0, 0.5])
  })

  it('pixel do arquivo e a conta pela linha', () => {
    expect(pixelDoArquivo(corte)).toBe(1)
    expect(pixelDoArquivo({})).toBeNull()
    // mediu 28 mm onde o real e 8,5 mm, com pixel de 1 mm em uso
    expect(mmPorPixelPelaLinha(1, 28, 8.5)).toBeCloseTo(0.3036, 3)
    expect(mmPorPixelPelaLinha(1, 0, 8.5)).toBeNull()
  })
})
