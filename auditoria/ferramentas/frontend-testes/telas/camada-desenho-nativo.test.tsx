// @vitest-environment jsdom
//
// CAMADA DE DESENHO do visor 2D nativo (14/12/2026, Fatia 2):
// pressiona/arrasta/solta -> cria a marcacao (coords relativas via
// telaParaImagem do visor). Aqui o visor e FALSO (telaParaImagem: pixel/100).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CamadaDesenhoNativo from '../../../../frontend/src/components/visualizador/CamadaDesenhoNativo'
import type { Visor2d, VistaVisor2d } from '../../../../frontend/src/lib/estacao/motor2d'

const VISTA: VistaVisor2d = {
  paraTela: (rx, ry) => [rx * 100, ry * 100],
  telaParaImagem: (x, y) => [x / 100, y / 100],
  largura: 100,
  altura: 100,
}
const visorFalso = { vista: () => VISTA } as unknown as Visor2d

afterEach(() => cleanup())

describe('CamadaDesenhoNativo', () => {
  it('arrastar cria a marcacao (oval) nas coords relativas certas', () => {
    const onCriar = vi.fn()
    render(<CamadaDesenhoNativo visor={visorFalso} forma="oval" onCriar={onCriar} />)
    const area = screen.getByTestId('camada-desenho-nativo')
    fireEvent.pointerDown(area, { clientX: 20, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(area, { clientX: 50, clientY: 60, pointerId: 1 })
    fireEvent.pointerUp(area, { clientX: 50, clientY: 60, pointerId: 1 })
    expect(onCriar).toHaveBeenCalledTimes(1)
    const m = onCriar.mock.calls[0][0]
    expect(m.tipo).toBe('oval')
    expect(m.x).toBeCloseTo(0.2)
    expect(m.y).toBeCloseTo(0.2)
    expect(m.largura).toBeCloseTo(0.3)
    expect(m.altura).toBeCloseTo(0.4)
  })

  it('clique sem arrasto (muito pequeno) nao cria marcacao', () => {
    const onCriar = vi.fn()
    render(<CamadaDesenhoNativo visor={visorFalso} forma="oval" onCriar={onCriar} />)
    const area = screen.getByTestId('camada-desenho-nativo')
    fireEvent.pointerDown(area, { clientX: 20, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(area, { clientX: 20, clientY: 20, pointerId: 1 })
    expect(onCriar).not.toHaveBeenCalled()
  })
})
