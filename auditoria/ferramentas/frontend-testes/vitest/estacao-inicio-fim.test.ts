// Inicio/Fim dos cortes (05/12/2026): calculo da faixa a partir das duas marcas
import { describe, expect, it } from 'vitest'
import {
  cortesPorEspessura, distanciaMm, faixaDasMarcas, intervaloPorQuantidade, limitarEspessuraManual, mesmoPlano, planosDaFaixa, problemaDaFaixa, type MarcaCorte,
} from '../../../../frontend/src/lib/estacao/inicioFim'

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

  it('por quantidade: o intervalo faz o servidor chegar exatamente em N imagens', () => {
    const contar = (d: number, i: number) => Math.floor(d / i + 1e-9) + 1 // igual ao motor.py
    for (const [d, n] of [[3, 4], [10, 7], [37.3, 29], [12.6, 3], [0.9, 2]] as const) {
      const i = intervaloPorQuantidade(d, n)
      expect(contar(d, i)).toBe(n)
    }
    expect(intervaloPorQuantidade(3, 4)).toBe(1)
    expect(intervaloPorQuantidade(-3, 4)).toBe(1)
    expect(intervaloPorQuantidade(3, 1)).toBe(0)
    expect(intervaloPorQuantidade(0, 5)).toBe(0)
  })

  it('por espessura: fatias encostadas', () => {
    expect(cortesPorEspessura(3, 1)).toBe(4)
    expect(cortesPorEspessura(10, 3)).toBe(4)
    expect(cortesPorEspessura(-10, 2)).toBe(6)
    expect(cortesPorEspessura(10, 0)).toBe(0)
  })

  it('limites iguais aos do servidor', () => {
    expect(problemaDaFaixa(1, 4)).toBeNull()
    expect(problemaDaFaixa(0, 0)).toBe('semDistancia')
    expect(problemaDaFaixa(0.15, 21)).toBe('perto')
    expect(problemaDaFaixa(12, 2)).toBe('longe')
    expect(problemaDaFaixa(0.2, 401)).toBe('demais')
    expect(problemaDaFaixa(0.2, 400)).toBeNull()
  })

  it('3D so do trecho: 2 planos com a normal para dentro, nos dois sentidos', () => {
    expect(planosDaFaixa(marca([0, 0, 12]), marca([0, 0, 9]))).toEqual([
      { origem: [0, 0, 12], normal: [0, 0, -1] },
      { origem: [0, 0, 9], normal: [-0, -0, 1] },
    ])
    // Fim "atras" do Inicio: a normal inverte para continuar apontando para dentro
    const [a, b] = planosDaFaixa(marca([0, 0, 9]), marca([0, 0, 12]))
    expect(a.origem).toEqual([0, 0, 9])
    expect(a.normal.map((v) => v + 0)).toEqual([0, 0, 1])
    expect(b.origem).toEqual([0, 0, 12])
    expect(b.normal.map((v) => v + 0)).toEqual([0, 0, -1])
  })

  it('espessura manual: ignora invalido/negativo, limita ao maximo e arredonda a 0,1 mm', () => {
    expect(limitarEspessuraManual(3)).toBe(3)
    expect(limitarEspessuraManual(0)).toBe(0)
    expect(limitarEspessuraManual(-5)).toBe(0)
    expect(limitarEspessuraManual(Number.NaN)).toBe(0)
    expect(limitarEspessuraManual(2.37)).toBe(2.4)
    expect(limitarEspessuraManual(20)).toBe(20)
    expect(limitarEspessuraManual(25)).toBe(20)
    expect(limitarEspessuraManual(Infinity)).toBe(0)
  })
})
