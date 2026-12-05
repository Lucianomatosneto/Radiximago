// Planejamento educacional: implante virtual e canal (05/12/2026, Onda 3 itens 5 e 7)
import { describe, expect, it } from 'vitest'
import {
  distanciaAoCilindro, distanciaAoPlano, distanciaEntreSegmentos, folgaAoCanal, formaNoPlano, pontasDoImplante, type Implante,
} from '../../../../frontend/src/lib/estacao/implante'

const imp: Implante = { centro: [0, 0, 0], eixo: [0, 0, -1], diametroMm: 4, comprimentoMm: 10 }

describe('implante virtual', () => {
  it('pontas: plataforma acima do centro e apice abaixo, no sentido do eixo', () => {
    expect(pontasDoImplante(imp)).toEqual({ topo: [0, 0, 5], apice: [0, 0, -5] })
  })

  it('distancia entre segmentos: paralelos, cruzados, ponto e extremos', () => {
    expect(distanciaEntreSegmentos([0, 0, 0], [0, 0, 10], [3, 0, 0], [3, 0, 10]).distancia).toBeCloseTo(3)
    expect(distanciaEntreSegmentos([0, 0, 0], [10, 0, 0], [5, -5, 2], [5, 5, 2]).distancia).toBeCloseTo(2)
    expect(distanciaEntreSegmentos([0, 0, 0], [0, 0, 0], [3, 4, 0], [3, 4, 0]).distancia).toBeCloseTo(5)
    // o mais proximo e a ponta (nao a reta infinita)
    expect(distanciaEntreSegmentos([0, 0, 0], [0, 0, 1], [0, 0, 5], [0, 0, 9]).distancia).toBeCloseTo(4)
  })

  it('folga ao canal: da superficie (raio descontado); negativa se invade; canal de 1 ponto', () => {
    // canal horizontal 3 mm abaixo do apice (z=-8): folga = 3
    expect(folgaAoCanal(imp, [[-10, 0, -8], [10, 0, -8]])!.folgaMm).toBe(3)
    // canal ao lado, a 3 mm do eixo: folga = 3 - 2 = 1
    expect(folgaAoCanal(imp, [[3, -10, 0], [3, 10, 0]])!.folgaMm).toBe(1)
    // invade: canal passando pelo eixo (2 mm para dentro da parede)
    expect(folgaAoCanal(imp, [[0, -10, 0], [0, 10, 0]])!.folgaMm).toBe(-2)
    expect(folgaAoCanal(imp, [[0, 0, -9]])!.folgaMm).toBe(4)
    // diagonal ao canto do apice: hipotenusa
    expect(distanciaAoCilindro([5, 0, -9], imp)).toBeCloseTo(5)
    expect(distanciaAoCilindro([1, 0, 4.5], imp)).toBeCloseTo(-0.5)
    expect(folgaAoCanal(imp, [])).toBeNull()
  })

  it('forma no plano: circulo quando o eixo atravessa o plano; retangulo quando o eixo esta no plano', () => {
    const c = formaNoPlano(imp, [0, 0, 1])
    expect(c.tipo).toBe('circulo')
    if (c.tipo === 'circulo') expect(Math.hypot(...c.borda.map((v, i) => v - c.centro[i]))).toBeCloseTo(2)
    const r = formaNoPlano(imp, [0, 1, 0])
    expect(r.tipo).toBe('retangulo')
    if (r.tipo === 'retangulo') {
      expect(r.cantos).toHaveLength(4)
      // largura = diametro
      expect(Math.hypot(...r.cantos[0].map((v, i) => v - r.cantos[3][i]))).toBeCloseTo(4)
    }
    expect(distanciaAoPlano([0, 0, 7], [0, 0, 2], [5, 5, 3])).toBeCloseTo(4)
  })
})
