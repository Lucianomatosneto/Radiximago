// @vitest-environment jsdom
//
// IMAGEM DA CURADORIA no PainelVisualizador: um visor so, o do Radix (RDX-312). O
// VisualizadorNativo2D e SIMULADO (o de verdade precisa de canvas/WebGL).
import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const visor = vi.hoisted(() => ({ resolver: undefined as undefined | (() => void) }))
vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', async () => {
  const { forwardRef } = await import('react')
  return {
    default: forwardRef(function Stub(
      { estudo, serie, aoResolver }: { estudo: string; serie?: string | null; aoResolver?: () => void },
      _ref: unknown,
    ) {
      visor.resolver = aoResolver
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
const comUid = { abrivel: true, study_instance_uid: '1.2.est', series_instance_uid: '1.2.serie' }

afterEach(() => cleanup())

describe('imagem da Curadoria', () => {
  it('abre no visor do Radix, no estudo e na serie da imagem, sem nada do OHIF na tela', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} />)
    expect(screen.getByTestId('stub-nativo').textContent).toBe('nativo:1.2.est:1.2.serie')
    expect(document.querySelector('iframe')).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/OHIF/i)
  })

  it('avisa quando a imagem aparece ou falha, para a Curadoria liberar as miniaturas', () => {
    const onImagemResolvida = vi.fn()
    montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} onImagemResolvida={onImagemResolvida} />)
    expect(onImagemResolvida).not.toHaveBeenCalled()
    act(() => visor.resolver!())
    expect(onImagemResolvida).toHaveBeenCalledOnce()
  })

  it('outra imagem, mesmo da mesma serie: outro visor (RDX-277)', () => {
    const { rerender } = montarTela(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={301} />)
    const primeiro = screen.getByTestId('stub-nativo')
    rerender(comIdioma(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={301} />))
    expect(screen.getByTestId('stub-nativo')).toBe(primeiro)
    rerender(comIdioma(<PainelVisualizador {...BASE} viewerInfo={comUid} chaveImagem={302} />))
    expect(screen.getByTestId('stub-nativo')).not.toBe(primeiro)
  })

  it('imagem que nao pode ser aberta: o motivo do servidor no lugar do visor', () => {
    montarTela(<PainelVisualizador {...BASE} viewerInfo={{ abrivel: false, motivo: 'Motivo do servidor.' }} />)
    expect(screen.getByText('Motivo do servidor.')).toBeTruthy()
    expect(screen.queryByTestId('stub-nativo')).toBeNull()
  })
})
