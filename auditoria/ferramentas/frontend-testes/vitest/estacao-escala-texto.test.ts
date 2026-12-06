/**
 * METROLOGIA M2 — textos de medida e de escala da Estação (código REAL do Radix).
 *
 * As funções puras de frontend/src/lib/estacao/escala_texto.ts decidem a UNIDADE
 * da medida (mm com escala, px sem escala) e montam o rótulo de escala da
 * exportação. A conta px->mm em si é do cornerstone (lib externa); o que o Radix
 * controla — e o que aqui se testa — é NÃO mostrar "mm" sem escala e declarar a
 * escala certa na exportação.
 *
 * TOLERÂNCIA: igualdade exata dos textos (não há cálculo aproximado aqui); o
 * valor declarado tem de bater com o Pixel Spacing (±0, string formatada).
 */
import { describe, it, expect } from 'vitest'
import { textoDistancia, textoArea, textoDeEscalaExport } from '../../../../frontend/src/lib/estacao/escala_texto'

describe('unidade da medida: mm só quando há escala', () => {
  it('distância com escala física é mm', () => {
    expect(textoDistancia(31.34, false)).toBe('31,34 mm')
  })
  it('distância SEM escala física é px (nunca mm)', () => {
    expect(textoDistancia(50, true)).toBe('50,00 px')
    expect(textoDistancia(50, true)).not.toContain('mm')
  })
  it('área com escala é mm²; sem escala é px²', () => {
    expect(textoArea(12.3, '≈ 400 HU', false)).toBe('12,3 mm² · média ≈ 400 HU')
    expect(textoArea(12.3, '—', true)).toBe('12,3 px² · média —')
    expect(textoArea(12.3, '—', true)).not.toContain('mm')
  })
  it('valor ausente vira travessão', () => {
    expect(textoDistancia(undefined, false)).toBe('— mm')
  })
})

describe('escala declarada na exportação bate com o Pixel Spacing', () => {
  it('isotrópico 0,30 mm', () => {
    // espacamento = [dz, dy, dx]
    expect(textoDeEscalaExport([0.5, 0.3, 0.3], false)).toBe('pixel do exame: 0,30 × 0,30 mm')
  })
  it('anisotrópico usa o eixo certo (dx colunas, dy linhas)', () => {
    expect(textoDeEscalaExport([0.5, 0.1, 0.2], false)).toBe('pixel do exame: 0,20 × 0,10 mm')
  })
  it('sem escala física: "escala desconhecida", nunca inventa mm', () => {
    expect(textoDeEscalaExport([0.5, 0.3, 0.3], true)).toBe('escala desconhecida')
    expect(textoDeEscalaExport(null, false)).toBe('escala desconhecida')
    expect(textoDeEscalaExport([0, 0, 0], false)).toBe('escala desconhecida')
    expect(textoDeEscalaExport([0.5, 0.3, 0.3], true)).not.toContain('mm')
  })
})
