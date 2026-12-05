// Inicio/Fim dos cortes (05/12/2026): calculo da faixa a partir das duas marcas
import { describe, expect, it } from 'vitest'
import { distanciaMm, faixaDasMarcas, mesmoPlano, type MarcaCorte } from '../../../../frontend/src/lib/estacao/inicioFim'

const marca = (centro: number[], extra: Partial<MarcaCorte> = {}): MarcaCorte => ({
  plano: 'axial', normal: [0, 0, -1], cima: [0, -1, 0], centro, corte: 1, total: 10, ...extra,
})

describe('inicioFim', () => {
  it('distancia ao longo da normal do Inicio (com sinal)', () => {
    expect(distanciaMm(marca([0, 0, 12]), marca([3, 4, 9]))).toBe(3)
    expect(distanciaMm(marca([0, 0, 9]), marca([0, 0, 12]))).toBe(-3)
    expect(distanciaMm(marca([0, 0, 0]), marca([0, 0, -1.234]))).toBe(1.23)
  })
  it('mesmo plano exige mesmo quadro e normal paralela', () => {
    expect(mesmoPlano(marca([0, 0, 0]), marca([0, 0, 5]))).toBe(true)
    expect(mesmoPlano(marca([0, 0, 0]), marca([0, 0, 5], { normal: [0, 0, 1] }))).toBe(true)
    expect(mesmoPlano(marca([0, 0, 0]), marca([0, 0, 5], { plano: 'sagital' }))).toBe(false)
    expect(mesmoPlano(marca([0, 0, 0]), marca([0, 0, 5], { normal: [0, 0.5, -0.866] }))).toBe(false)
  })
  it('a faixa comeca no Inicio (0) e vai ate o Fim', () => {
    const f = faixaDasMarcas(marca([1, 2, 12]), marca([1, 2, 9]))
    expect(f).toEqual({ plano: { normal: [0, 0, -1], cima: [0, -1, 0], centro: [1, 2, 12] }, de: 0, ate: 3 })
  })
})
