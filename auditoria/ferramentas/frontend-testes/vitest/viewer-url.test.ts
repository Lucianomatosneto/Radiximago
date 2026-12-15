// Utilitarios puros da viewer_url (estudoDe) e da regra de modalidade
// volumetrica (ehVolumetrica). Pedido 14/12: tomografia E ressonancia abrem
// direto na Estacao; esta regra decide o que e "volume".
import { describe, expect, it } from 'vitest'
import { ehVolumetrica, estudoDe } from '../../../../frontend/src/lib/viewerUrl'

describe('estudoDe: le o StudyInstanceUIDs da viewer_url', () => {
  it('extrai o estudo quando a url e valida', () => {
    expect(estudoDe('https://x/viewer?StudyInstanceUIDs=1.2.3')).toBe('1.2.3')
  })
  it('devolve null sem url, sem o parametro, ou com url invalida', () => {
    expect(estudoDe(null)).toBeNull()
    expect(estudoDe('https://x/viewer?outro=1')).toBeNull()
    expect(estudoDe('nao-e-url')).toBeNull()
  })
})

describe('ehVolumetrica: tomografia e ressonancia sao volume; o 2D nao', () => {
  it('aceita tomografia e ressonancia', () => {
    expect(ehVolumetrica({ tipo_radiografia: 'tomografia' })).toBe(true)
    expect(ehVolumetrica({ tipo_radiografia: 'ressonancia' })).toBe(true)
  })
  it('rejeita exames 2D e valores vazios', () => {
    for (const t of ['panoramica', 'periapical', 'interproximal', 'oclusal', '', null, undefined]) {
      expect(ehVolumetrica({ tipo_radiografia: t })).toBe(false)
    }
  })
})
