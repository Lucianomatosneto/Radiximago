// @vitest-environment jsdom
//
// N1-04 (RDX-068): nos paineis, todo numero MEDIDO em mm leva "(não calibrado)"
// ate o curador confirmar a escala; confirmada, ou nao se sabe, sai limpo.
import { cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import PerfilDensidade from '../../../../frontend/src/components/estacao/PerfilDensidade'
import PlanejamentoImplante, { type EstadoPlanejamento } from '../../../../frontend/src/components/estacao/PlanejamentoImplante'
import PainelPanoramica from '../../../../frontend/src/components/estacao/PainelPanoramica'
import ReconstrucoesTomografia from '../../../../frontend/src/components/detalhe/ReconstrucoesTomografia'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(() => cleanup())
const CASOS: [boolean | null, string][] = [[false, ' (não calibrado)'], [true, ''], [null, '']]

it.each(CASOS)('perfil de densidade, confirmada=%s', (calibrado, marca) => {
  montarTela(<PerfilDensidade comprimentoMm={2} pontos={[{ mm: 0, hu: 800 }, { mm: 1, hu: 800 }, { mm: 2, hu: 0 }]} calibrado={calibrado} />)
  expect(screen.getByText(/^Acima de 700 HU/).textContent).toMatch(/^Acima de 700 HU: [\d,]+ mm em 1 trecho/)
  expect(screen.getByText(/^Acima de 700 HU/).textContent!.endsWith(`trecho${marca}`)).toBe(true)
  expect(screen.getByRole('img').getAttribute('aria-label')).toBe(`Densidade ao longo de 2,0 mm${marca}`)
})

it.each(CASOS)('folga do implante, confirmada=%s', (calibrado, marca) => {
  const estado = (folgaMm: number) => ({ canal: [], marcandoCanal: false, implante: {}, diametroMm: 4, comprimentoMm: 10, margemMm: 2, folga: { folgaMm, pontoCanal: [0, 0, 0] } }) as unknown as EstadoPlanejamento
  for (const [folga, texto] of [[3, 'Folga até o canal: 3 mm'], [0.5, 'Atenção: folga de 0,5 mm, abaixo da margem de 2 mm'], [-1, 'Atenção: o implante invade o canal em 1 mm']] as const) {
    montarTela(<PlanejamentoImplante estado={estado(folga)} mudar={vi.fn()} colocarImplante={vi.fn()} aoMarcar={vi.fn()} calibrado={calibrado} />)
    expect(screen.getByText(`${texto}${marca}`)).toBeTruthy()
    cleanup()
  }
})

it.each(CASOS)('comprimento da arcada, confirmada=%s', (calibrado, marca) => {
  const nada = vi.fn()
  montarTela(<PainelPanoramica serie="1.2" pronto pontos={[{ mundo: [0, 0, 0] }, { mundo: [30, 40, 0] }] as never} valores={{ espessura: 10, intervalo: 2, largura: 40 } as never} setValores={nada}
    tracando={false} onTracar={nada} onDesfazer={nada} onLimpar={nada} podePublicar={false} onSalvoNaPasta={nada} onPublicado={nada} calibrado={calibrado} />)
  expect(screen.getByText(/ mm/, { selector: '[aria-live]' }).textContent!.endsWith(` mm${marca}`)).toBe(true)
})

it.each(CASOS)('corte transversal, confirmada=%s', async (calibrado, marca) => {
  servidorFalso({ 'GET /search/7/tomografia/reconstrucoes': { corpo: [{ id: 3, criado_em: null, total_cortes: 41, tamanho_pixel_mm: 0.5, intervalo_mm: 2, largura_mm: 40, tem_canal: false, calibrado }] } })
  montarTela(<ReconstrucoesTomografia curationId={7} />)
  expect(await screen.findByText(`Corte transversal 21 de 41 · 40 mm ao longo da arcada${marca}`)).toBeTruthy()
})
