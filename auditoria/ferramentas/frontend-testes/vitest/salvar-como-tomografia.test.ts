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

import { montarResumoImpressao, type TextosImpressao } from '../../../../frontend/src/lib/estacao/salvarComoTomografia'

const TEXTOS: TextosImpressao = {
  titulo: 'Resumo da curadoria', descricao: 'Descrição', achados: 'Achados', marcacoes: 'Marcações',
  medicoes: 'Medições', marcacaoLinha: '{plano}, corte {corte}', semConteudo: 'Sem conteúdo.', rodape: 'uso educacional',
}

describe('montarResumoImpressao (impressão do item 12.3)', () => {
  it('monta descrição, achados, marcações e medições; escapa HTML', () => {
    const html = montarResumoImpressao(
      { tipo_radiografia: 'tomografia', descricao_didatica: 'Lesão <b>no</b> ápice', achado_principal: 'lesao_periapical',
        marcacoes: [{ plano: 'axial', corte: 20 }] },
      [{ nome: 'Medida 1', texto: '12,3 mm' }],
      TEXTOS,
    )
    expect(html).toContain('Resumo da curadoria')
    expect(html).toContain('Descrição')
    expect(html).toContain('Lesão &lt;b&gt;no&lt;/b&gt; ápice') // escapado, sem injetar <b>
    expect(html).toContain('axial, corte 20')
    expect(html).toContain('Medida 1')
    expect(html).toContain('12,3 mm')
  })
  it('sem nada: mostra o aviso de sem conteúdo', () => {
    const html = montarResumoImpressao({}, [], TEXTOS)
    expect(html).toContain('Sem conteúdo.')
  })
})
