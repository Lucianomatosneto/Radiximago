// @vitest-environment jsdom
//
// ALTERNADOR BETA do PainelVisualizador (13/12/2026, Fatia 2):
// troca o iframe do OHIF pelo visualizador 2D nativo. Padrao OHIF; o botao so
// aparece quando a imagem tem StudyInstanceUID. O VisualizadorNativo2D e
// SIMULADO (o de verdade precisa de canvas/WebGL).
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', async () => {
  const { forwardRef } = await import('react')
  return {
    default: forwardRef(function Stub(
      { estudo, serie }: { estudo: string; serie?: string | null },
      _ref: unknown,
    ) {
      return <div data-testid="stub-nativo">{`nativo:${estudo}:${serie ?? 'sem-serie'}`}</div>
    }),
  }
})

import PainelVisualizador from '../../../../frontend/src/components/curadoria/PainelVisualizador'
import { comIdioma, montarTela } from './apoio/montar'

const BASE = {
  fichaAtiva: true,
  carregandoViewer: false,
  telaCheia: false,
  onAlternarTelaCheia: vi.fn(),
  modoAjustado: false,
  onAlternarAjustar: vi.fn(),
  statusFicha: 'em_curadoria',
  segundaOpiniaoReview: null,
  form: {} as never,
  onChange: vi.fn(),
  dadosNaColuna: true,
}
const comUid = { abrivel: true, viewer_url: 'http://ohif/x', study_instance_uid: '1.2.est', series_instance_uid: '1.2.serie' }
const iframe = () => document.querySelector('iframe')

afterEach(() => cleanup())

describe('alternador OHIF / nativo', () => {
  it('padrao e o visor nativo; o botao "OHIF" aparece quando ha StudyInstanceUID', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} />)
    expect(screen.getByTestId('stub-nativo').textContent).toBe('nativo:1.2.est:1.2.serie')
    expect(iframe()).toBeNull()
    expect(screen.getByRole('button', { name: /OHIF/i })).toBeTruthy()
  })

  it('clicar troca para o OHIF (iframe aparece) e o botao passa a "Nativo"', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} />)
    fireEvent.click(screen.getByRole('button', { name: /OHIF/i }))
    expect(iframe()).toBeTruthy()
    expect(screen.queryByTestId('stub-nativo')).toBeNull()
    expect(screen.getByRole('button', { name: /Nativo/i })).toBeTruthy()
  })

  it('avisa a Curadoria (onUsarNativo): comeca no nativo (true); ao trocar para OHIF vira false', () => {
    const onUsarNativo = vi.fn()
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} onUsarNativo={onUsarNativo} />)
    // comeca no nativo: avisado com true
    expect(onUsarNativo).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: /OHIF/i }))
    expect(onUsarNativo).toHaveBeenLastCalledWith(false)
  })

  it('outra imagem, mesmo da mesma serie: outro visor, e a escolha OHIF/nativo continua (RDX-277)', () => {
    const { rerender } = montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={301} />)
    const primeiro = screen.getByTestId('stub-nativo')
    rerender(comIdioma(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={301} />))
    expect(screen.getByTestId('stub-nativo')).toBe(primeiro)
    rerender(comIdioma(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={302} />))
    expect(screen.getByTestId('stub-nativo')).not.toBe(primeiro)
    fireEvent.click(screen.getByRole('button', { name: /OHIF/i }))
    rerender(comIdioma(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={303} />))
    expect(iframe()).toBeTruthy()
  })

  it('sem StudyInstanceUID: nao ha alternador (so o OHIF)', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={{ abrivel: true, viewer_url: 'http://ohif/x' }} />)
    expect(screen.queryByRole('button', { name: /Nativo/i })).toBeNull()
    expect(iframe()).toBeTruthy()
  })
})
