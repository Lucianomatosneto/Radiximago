// @vitest-environment jsdom
//
// BUG-27 (relatorio de 06/12/2026): no layout "2 lado a lado" a marcacao do
// curador ficava na faixa preta acima da panoramica. A caixa da marcacao so
// era medida no carregamento da imagem e quando a JANELA mudava; trocar o
// layout encolhe o quadro sem mudar a janela. Agora a caixa acompanha o
// tamanho real do quadro (ResizeObserver).
import { act, cleanup, fireEvent } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ImagemPrincipalMarcada from '../../../../frontend/src/components/detalhe/ImagemPrincipalMarcada'
import { montarTela } from './apoio/montar'

vi.mock('../../../../frontend/src/components/detalhe/CamadaMarcacoes', () => ({
  default: () => <div data-testid="camada" />,
}))

const vigias: (() => void)[] = []
class VigiaFalso {
  constructor(private aviso: () => void) {
    vigias.push(() => this.aviso())
  }
  observe() {}
  disconnect() {}
}

afterEach(() => {
  cleanup()
  vigias.length = 0
  vi.unstubAllGlobals()
})

function retangulo(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect
}

it('a caixa da marcacao acompanha o quadro quando o layout muda (sem a janela mudar)', () => {
  vi.stubGlobal('ResizeObserver', VigiaFalso)
  const { container } = montarTela(
    <ImagemPrincipalMarcada curationId={7} alt="Panorâmica" srcPreCarregado="blob:teste" marcacoes={[{ tipo: 'oval', x: 0.4, y: 0.4, largura: 0.1, altura: 0.2 }]} />,
  )
  const img = container.querySelector('img')!
  const quadro = img.parentElement!
  // layout de 1 imagem: quadro grande, imagem no alto
  quadro.getBoundingClientRect = () => retangulo(0, 0, 800, 600)
  img.getBoundingClientRect = () => retangulo(0, 0, 800, 300)
  fireEvent.load(img)
  const caixa = () => container.querySelector('[data-testid="camada"]')!.parentElement as HTMLElement
  expect(caixa().style.top).toBe('0px')
  expect(caixa().style.width).toBe('800px')

  // "2 lado a lado": o quadro fica estreito e alto; a imagem desce para o meio
  quadro.getBoundingClientRect = () => retangulo(0, 0, 390, 600)
  img.getBoundingClientRect = () => retangulo(0, 227, 390, 146)
  expect(vigias.length).toBeGreaterThan(0)
  act(() => vigias.forEach((avisar) => avisar()))
  expect(caixa().style.top).toBe('227px')
  expect(caixa().style.width).toBe('390px')
  expect(caixa().style.height).toBe('146px')
})
