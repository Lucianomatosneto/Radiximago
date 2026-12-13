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
import { montarTela } from './apoio/montar'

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
  it('padrao e o OHIF (iframe); o botao "Nativo" aparece quando ha StudyInstanceUID', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} />)
    expect(iframe()).toBeTruthy()
    expect(screen.queryByTestId('stub-nativo')).toBeNull()
    expect(screen.getByRole('button', { name: /Nativo/i })).toBeTruthy()
  })

  it('clicar troca para o visor nativo (iframe sai) e o botao passa a "OHIF"', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} />)
    fireEvent.click(screen.getByRole('button', { name: /Nativo/i }))
    expect(screen.getByTestId('stub-nativo').textContent).toBe('nativo:1.2.est:1.2.serie')
    expect(iframe()).toBeNull()
    expect(screen.getByRole('button', { name: /OHIF/i })).toBeTruthy()
  })

  it('avisa a Curadoria (onUsarNativo) ao ligar o visor nativo', () => {
    const onUsarNativo = vi.fn()
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} onUsarNativo={onUsarNativo} />)
    // comeca no OHIF: avisado com false
    expect(onUsarNativo).toHaveBeenLastCalledWith(false)
    fireEvent.click(screen.getByRole('button', { name: /Nativo/i }))
    expect(onUsarNativo).toHaveBeenLastCalledWith(true)
  })

  it('sem StudyInstanceUID: nao ha alternador (so o OHIF)', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={{ abrivel: true, viewer_url: 'http://ohif/x' }} />)
    expect(screen.queryByRole('button', { name: /Nativo/i })).toBeNull()
    expect(iframe()).toBeTruthy()
  })
})
