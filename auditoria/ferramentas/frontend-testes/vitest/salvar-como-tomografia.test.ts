// Logica pura do "Salvar como" da tomografia/RM (item 12, 08/12/2026).
import { describe, expect, it } from 'vitest'
import { acoesSelecionadas, ehVolume, podeSalvar, tipoDisponivel } from '../../../../frontend/src/lib/estacao/salvarComoTomografia'

describe('ehVolume: so tomografia/RM tem o "Salvar como"', () => {
  it('aceita CT/MR (e os nomes em portugues), rejeita o resto', () => {
    for (const m of ['CT', 'MR', 'ct', 'tomografia', 'ressonancia']) expect(ehVolume(m)).toBe(true)
    for (const m of ['RX', 'US', '', null, undefined]) expect(ehVolume(m)).toBe(false)
  })
})

describe('tipoDisponivel: volume axial (DICOM) so com ficha', () => {
  it('volume_axial precisa de curation_id; os outros sempre', () => {
    expect(tipoDisponivel('volume_axial', null)).toBe(false)
    expect(tipoDisponivel('volume_axial', 7)).toBe(true)
    for (const t of ['reformatacoes', 'marcadas', 'momentos'] as const) {
      expect(tipoDisponivel(t, null)).toBe(true)
    }
  })
})

describe('acoesSelecionadas / podeSalvar', () => {
  it('devolve os tipos marcados na ordem fixa', () => {
    expect(acoesSelecionadas({ momentos: true, volume_axial: true })).toEqual(['volume_axial', 'momentos'])
    expect(acoesSelecionadas({ marcadas: true })).toEqual(['marcadas'])
    expect(acoesSelecionadas({})).toEqual([])
  })
  it('podeSalvar: ao menos um marcado', () => {
    expect(podeSalvar({})).toBe(false)
    expect(podeSalvar({ reformatacoes: false })).toBe(false)
    expect(podeSalvar({ reformatacoes: true })).toBe(true)
  })
})
