// Regra de modalidade volumetrica (ehVolumetrica). Pedido 14/12: tomografia E ressonancia abrem
// direto na Estacao; esta regra decide o que e "volume".
import { describe, expect, it } from 'vitest'
import { ehVolumetrica } from '../../../../frontend/src/lib/volumetrica'

describe('ehVolumetrica: volume = exame com varios cortes (contagem real)', () => {
  it('usa a contagem de cortes quando ela veio: >1 e volume, <=1 nao', () => {
    expect(ehVolumetrica({ cortes: 120 })).toBe(true)
    expect(ehVolumetrica({ cortes: 2 })).toBe(true)
    expect(ehVolumetrica({ cortes: 1 })).toBe(false)
    expect(ehVolumetrica({ cortes: 0 })).toBe(false)
  })

  it('tomografia de UM corte so NAO e volume (bug da imagem preta, 17/12/2026)', () => {
    // mesmo com o rotulo "tomografia", 1 corte = imagem 2D -> visor nativo
    expect(ehVolumetrica({ cortes: 1, tipo_radiografia: 'tomografia' })).toBe(false)
    // e uma tomografia de verdade (varios cortes) segue sendo volume
    expect(ehVolumetrica({ cortes: 300, tipo_radiografia: 'tomografia' })).toBe(true)
  })

  it('a contagem manda mesmo contra o rotulo', () => {
    // rotulo 2D, mas serie com varios cortes -> volume
    expect(ehVolumetrica({ cortes: 64, tipo_radiografia: 'periapical' })).toBe(true)
  })

  it('sem contagem, cai no rotulo (compatibilidade com dados antigos)', () => {
    expect(ehVolumetrica({ tipo_radiografia: 'tomografia' })).toBe(true)
    expect(ehVolumetrica({ tipo_radiografia: 'ressonancia' })).toBe(true)
    for (const t of ['panoramica', 'periapical', 'interproximal', 'oclusal', '', null, undefined]) {
      expect(ehVolumetrica({ tipo_radiografia: t })).toBe(false)
    }
    // cortes null/undefined = "nao informado" -> usa o rotulo
    expect(ehVolumetrica({ cortes: null, tipo_radiografia: 'tomografia' })).toBe(true)
    expect(ehVolumetrica({ cortes: undefined, tipo_radiografia: 'panoramica' })).toBe(false)
  })
})
