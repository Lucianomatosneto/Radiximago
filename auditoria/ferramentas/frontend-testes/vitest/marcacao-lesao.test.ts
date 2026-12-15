// Matematica do desenho da lesao do exercicio (Fase B, 08/12/2026).
// Projetor simulado (ortografico, como um quadro AXIAL): o ponto do mundo
// [x,y,z] cai no pixel [100 + x*4, 100 + y*4] (4 px por mm), ignorando z.
import { describe, expect, it } from 'vitest'
import { caixaDaMarcacao, desenhoNoQuadro, noCorte, type MarcacaoLesao } from '../../../../frontend/src/lib/estacao/marcacaoLesao'

const naTela = (m: number[]): [number, number] => [100 + m[0] * 4, 100 + m[1] * 4]
const NORMAL_Z = [0, 0, 1]

describe('noCorte: em quais cortes a lesao aparece', () => {
  it('centro: so perto do corte do alvo (folga de 3 mm)', () => {
    const m: MarcacaoLesao = { forma: 'circulo', metodo: 'centro', alvo: [0, 0, 10], raio_mm: 5, normal: NORMAL_Z }
    expect(noCorte(m, [0, 0, 10])).toBe(true)
    expect(noCorte(m, [0, 0, 12])).toBe(true) // 2 mm: dentro da folga
    expect(noCorte(m, [0, 0, 14])).toBe(false) // 4 mm: fora
  })
  it('inicio_fim: do primeiro ao ultimo corte (folga de 1 mm)', () => {
    const m: MarcacaoLesao = {
      forma: 'circulo', metodo: 'inicio_fim', alvo: [0, 0, 10], raio_mm: 5, normal: NORMAL_Z,
      corte_inicio: [0, 0, 5], corte_fim: [0, 0, 15],
    }
    expect(noCorte(m, [0, 0, 5])).toBe(true)
    expect(noCorte(m, [0, 0, 13])).toBe(true)
    expect(noCorte(m, [0, 0, 20])).toBe(false)
  })
})

describe('desenhoNoQuadro: a forma em pixels', () => {
  it('circulo: centro na tela e raio em pixels acompanham o zoom', () => {
    const m: MarcacaoLesao = { forma: 'circulo', metodo: 'centro', alvo: [0, 0, 10], raio_mm: 5, normal: NORMAL_Z }
    const d = desenhoNoQuadro(m, [0, 0, 10], naTela)!
    expect(d.tipo).toBe('circulo')
    expect([d.cx, d.cy]).toEqual([100, 100])
    expect(d.rx).toBeCloseTo(20) // 5 mm * 4 px/mm
    expect(d.ry).toBeCloseTo(20)
  })
  it('fora do corte: nao desenha', () => {
    const m: MarcacaoLesao = { forma: 'circulo', metodo: 'centro', alvo: [0, 0, 10], raio_mm: 5, normal: NORMAL_Z }
    expect(desenhoNoQuadro(m, [0, 0, 30], naTela)).toBeNull()
  })
  it('oval: dois raios diferentes', () => {
    const m: MarcacaoLesao = {
      forma: 'oval', metodo: 'centro', alvo: [0, 0, 10], raio_mm: 6, raio_b_mm: 3,
      normal: NORMAL_Z, cima: [0, 1, 0],
    }
    const d = desenhoNoQuadro(m, [0, 0, 10], naTela)!
    expect(d.tipo).toBe('elipse')
    expect(d.rx).toBeCloseTo(24) // 6 mm
    expect(d.ry).toBeCloseTo(12) // 3 mm
  })
  it('seta: ponta e cauda em pixels', () => {
    const m: MarcacaoLesao = {
      forma: 'seta', metodo: 'centro', alvo: [0, 0, 10], raio_mm: 4, normal: NORMAL_Z, seta_cauda: [10, 0, 10],
    }
    const d = desenhoNoQuadro(m, [0, 0, 10], naTela)!
    expect(d.tipo).toBe('seta')
    expect([d.cx, d.cy]).toEqual([100, 100])
    expect(d.cauda).toEqual([140, 100])
  })
  it('inicio_fim: desenha num corte da faixa, some fora dela', () => {
    const m: MarcacaoLesao = {
      forma: 'circulo', metodo: 'inicio_fim', alvo: [0, 0, 10], raio_mm: 5, normal: NORMAL_Z,
      corte_inicio: [0, 0, 5], corte_fim: [0, 0, 15],
    }
    expect(desenhoNoQuadro(m, [0, 0, 13], naTela)).not.toBeNull()
    expect(desenhoNoQuadro(m, [0, 0, 25], naTela)).toBeNull()
  })
})

describe('retangulo e caixa 3D (08/12/2026)', () => {
  it('retangulo: dois raios, desenhado como retangulo', () => {
    const m: MarcacaoLesao = {
      forma: 'retangulo', metodo: 'centro', alvo: [0, 0, 10], raio_mm: 6, raio_b_mm: 3,
      normal: NORMAL_Z, cima: [0, 1, 0],
    }
    const d = desenhoNoQuadro(m, [0, 0, 10], naTela)!
    expect(d.tipo).toBe('retangulo')
    expect(d.rx).toBeCloseTo(24) // 6 mm
    expect(d.ry).toBeCloseTo(12) // 3 mm
  })
  it('caixa: aparece em toda a faixa de cortes, como o inicio-fim', () => {
    const m: MarcacaoLesao = {
      forma: 'retangulo', metodo: 'caixa', alvo: [0, 0, 10], raio_mm: 6, raio_b_mm: 3,
      normal: NORMAL_Z, cima: [0, 1, 0], corte_inicio: [0, 0, 5], corte_fim: [0, 0, 15],
    }
    expect(noCorte(m, [0, 0, 13])).toBe(true)
    expect(noCorte(m, [0, 0, 25])).toBe(false)
  })
  it('caixaDaMarcacao: os seis limites (caixa envolvente alinhada aos eixos)', () => {
    const m: MarcacaoLesao = {
      forma: 'retangulo', metodo: 'caixa', alvo: [0, 0, 10], raio_mm: 6, raio_b_mm: 3,
      normal: NORMAL_Z, cima: [0, 1, 0], corte_inicio: [0, 0, 5], corte_fim: [0, 0, 15],
    }
    const c = caixaDaMarcacao(m)!
    expect(c.min).toEqual([-6, -3, 5])
    expect(c.max).toEqual([6, 3, 15])
  })
  it('caixaDaMarcacao: sem os dois cortes, nao fecha', () => {
    const m: MarcacaoLesao = {
      forma: 'retangulo', metodo: 'caixa', alvo: [0, 0, 10], raio_mm: 6, raio_b_mm: 3, normal: NORMAL_Z, cima: [0, 1, 0],
    }
    expect(caixaDaMarcacao(m)).toBeNull()
  })
})
