// Perfil de densidade (05/12/2026, Onda 3, item 6)
import { describe, expect, it } from 'vitest'
import { caminhoDoPerfil, resumoDoPerfil } from '../../../../frontend/src/lib/estacao/perfil'

const p = (huS: number[]) => huS.map((hu, i) => ({ mm: i, hu }))

describe('perfil de densidade', () => {
  it('resume menor, maior, media e os trechos acima do limiar', () => {
    const r = resumoDoPerfil(p([0, 900, 1200, 300, 200, 800, 900]), 700)!
    expect(r).toMatchObject({ menor: 0, maior: 1200, media: 614 })
    expect(r.trechos).toEqual([{ de: 1, ate: 2, mm: 1 }, { de: 5, ate: 6, mm: 1 }])
    expect(r.totalAcimaMm).toBe(2)
    // tudo acima: um trecho do inicio ao fim
    expect(resumoDoPerfil(p([800, 800, 800]), 700)!.trechos).toEqual([{ de: 0, ate: 2, mm: 2 }])
    expect(resumoDoPerfil(p([100, 100]), 700)!.trechos).toEqual([])
    expect(resumoDoPerfil(p([1]), 700)).toBeNull()
  })

  it('caminho do grafico: x pelo mm, y invertido (mais denso = mais alto) e limitado a faixa', () => {
    expect(caminhoDoPerfil(p([0, 1000, 5000]), 100, 50, 0, 1000)).toBe('M0.0,50.0 L50.0,0.0 L100.0,0.0')
    expect(caminhoDoPerfil(p([1]), 100, 50, 0, 1)).toBe('')
  })
})
