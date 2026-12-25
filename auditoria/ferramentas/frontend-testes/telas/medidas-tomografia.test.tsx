// @vitest-environment jsdom
// P2-12 (22/12/2026): ao trocar de ferramenta no painel de medidas, os pontos
// parciais (pendentes) precisam ser descartados. Antes, um ponto solto da Régua
// era reaproveitado ao começar o Ângulo e dava um valor errado (58° em vez de
// 90°).
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { render, cleanup, fireEvent } from '@testing-library/react'
import MedidasTomografia from '../../../../frontend/src/components/curadoria/MedidasTomografia'

const tamanho = { largura: 200, altura: 200 }
const rotulo = () => 'x'

beforeAll(() => {
  // jsdom devolve 0x0; o handler ignora cliques sem área. Damos uma área real.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 200, height: 200, left: 0, top: 0, right: 200, bottom: 200, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect)
})

function pontosPendentes() {
  return document.querySelectorAll('circle[fill="#facc15"]').length
}

describe('MedidasTomografia: trocar de ferramenta limpa os pontos pendentes (P2-12)', () => {
  it('um ponto solto da Régua some ao trocar para Ângulo', () => {
    const onNova = vi.fn()
    const { rerender, getByTestId } = render(
      <MedidasTomografia modo="regua" tamanho={tamanho} medidas={[]} onNova={onNova} rotulo={rotulo} />,
    )
    // 1 clique na Régua: fica 1 ponto pendente (régua precisa de 2)
    fireEvent.click(getByTestId('camada-medida'), { clientX: 50, clientY: 50 })
    expect(pontosPendentes()).toBe(1)
    expect(onNova).not.toHaveBeenCalled()
    // troca para Ângulo: o ponto pendente é descartado
    rerender(<MedidasTomografia modo="angulo" tamanho={tamanho} medidas={[]} onNova={onNova} rotulo={rotulo} />)
    expect(pontosPendentes()).toBe(0)
    cleanup()
  })

  it('Régua completa com 2 cliques (sanidade) e não sobra pendência', () => {
    const onNova = vi.fn()
    const { getByTestId } = render(
      <MedidasTomografia modo="regua" tamanho={tamanho} medidas={[]} onNova={onNova} rotulo={rotulo} />,
    )
    fireEvent.click(getByTestId('camada-medida'), { clientX: 20, clientY: 20 })
    fireEvent.click(getByTestId('camada-medida'), { clientX: 120, clientY: 20 })
    expect(onNova).toHaveBeenCalledTimes(1) // criou a medida
    expect(pontosPendentes()).toBe(0) // sem pendência
    cleanup()
  })

  it('RDX-087: com a imagem ampliada, o texto e as pontas ficam do mesmo tamanho na tela, presos ao mesmo ponto', () => {
    const medidas = [{ id: 'a', tipo: 'regua' as const, pontos: [{ x: 0.2, y: 0.4 }, { x: 0.6, y: 0.4 }], valor: 12 }]
    const { container, getByText, rerender } = render(<MedidasTomografia modo={null} tamanho={tamanho} medidas={medidas} onNova={vi.fn()} rotulo={rotulo} />)
    const estilo = () => getByText(rotulo(medidas[0])).style
    const raio = () => Number(container.querySelector('circle')!.getAttribute('r'))
    const antes = raio()
    expect(estilo().transform).toBe('translateY(-100%) scale(1)')
    rerender(<MedidasTomografia modo={null} tamanho={tamanho} medidas={medidas} onNova={vi.fn()} rotulo={rotulo} zoom={4} />)
    expect(estilo()).toMatchObject({ transform: 'translateY(-100%) scale(0.25)', transformOrigin: 'left bottom', left: '40%', top: '40%' })
    expect(raio()).toBeCloseTo(antes / 4)
  })
})
