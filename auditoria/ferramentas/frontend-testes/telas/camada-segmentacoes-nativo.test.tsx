// @vitest-environment jsdom
//
// CAMADA DE ESTRUTURAS PINTADAS do visor 2D nativo (14/12/2026):
// frontend/src/components/visualizador/CamadaSegmentacoesNativo.tsx. Posiciona a
// caixa da mascara no retangulo que a imagem ocupa na tela (projecao do visor,
// aqui um visor FALSO) e delega o desenho ao CamadaSegmentacoes (aqui dublado).
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../../../../frontend/src/components/segmentacao/CamadaSegmentacoes', () => ({
  default: ({ segmentacoes }: { segmentacoes: { id: number }[] }) => <div data-camada-seg>{segmentacoes.length}</div>,
}))

import CamadaSegmentacoesNativo from '../../../../frontend/src/components/visualizador/CamadaSegmentacoesNativo'
import type { Visor2d, VistaVisor2d } from '../../../../frontend/src/lib/estacao/motor2d'
import type { Segmentacao } from '../../../../frontend/src/lib/segmentacoes'

function visorFalso(vista: VistaVisor2d | null): Visor2d {
  return { vista: () => vista, assinarVista: () => () => {}, aplicarFerramenta: () => {}, girar: () => {}, medidas: () => [], destruir: () => {} } as Visor2d
}
// imagem ocupa o retangulo (10,20)-(110,220): left 10, top 20, 100x200
const VISTA: VistaVisor2d = {
  paraTela: (rx, ry) => [10 + rx * 100, 20 + ry * 200],
  telaParaImagem: (x, y) => [(x - 10) / 100, (y - 20) / 200],
  largura: 100,
  altura: 200,
}
const SEG: Segmentacao = { id: 1, nome: 'Canal', cor: '#f00', mascara: 'data:image/png;base64,AAA' } as Segmentacao

afterEach(() => cleanup())

it('posiciona a caixa no retangulo da imagem (segue zoom/mover) e desenha as estruturas', () => {
  const { container, getByText } = render(
    <CamadaSegmentacoesNativo visor={visorFalso(VISTA)} segmentacoes={[SEG]} mostrar />,
  )
  const caixa = container.querySelector('[aria-hidden="true"]') as HTMLElement
  expect(caixa.style.left).toBe('10px')
  expect(caixa.style.top).toBe('20px')
  expect(caixa.style.width).toBe('100px')
  expect(caixa.style.height).toBe('200px')
  expect(getByText('1')).toBeTruthy() // CamadaSegmentacoes recebeu 1 estrutura
})

it('nao desenha quando mostrar=false, sem estruturas, ou sem vista', () => {
  expect(render(<CamadaSegmentacoesNativo visor={visorFalso(VISTA)} segmentacoes={[SEG]} mostrar={false} />).container.querySelector('[data-camada-seg]')).toBeNull()
  cleanup()
  expect(render(<CamadaSegmentacoesNativo visor={visorFalso(VISTA)} segmentacoes={[]} mostrar />).container.querySelector('[data-camada-seg]')).toBeNull()
  cleanup()
  expect(render(<CamadaSegmentacoesNativo visor={visorFalso(null)} segmentacoes={[SEG]} mostrar />).container.querySelector('[data-camada-seg]')).toBeNull()
})
