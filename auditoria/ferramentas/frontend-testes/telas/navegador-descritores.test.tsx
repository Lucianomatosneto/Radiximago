// @vitest-environment jsdom
// RDX-239: as setas do teclado passam os descritores, menos dentro da caixa de texto
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NavegadorDescritores from '../../../../frontend/src/components/vocabulario/NavegadorDescritores'
import { montarTela } from './apoio/montar'

afterEach(cleanup)

describe('navegador de descritores, pelo teclado', () => {
  const abrir = (posicao: number) => {
    const aoIr = vi.fn()
    montarTela(<NavegadorDescritores total={3} posicao={posicao} onIr={aoIr} busca="" onBusca={() => {}}><button type="button">cartão</button></NavegadorDescritores>)
    return aoIr
  }
  it('com o foco no cartão, as setas vão ao anterior e ao seguinte', () => {
    const aoIr = abrir(1)
    const cartao = screen.getByRole('button', { name: 'cartão' })
    expect(fireEvent.keyDown(cartao, { key: 'ArrowRight' })).toBe(false)
    fireEvent.keyDown(cartao, { key: 'ArrowLeft' })
    expect(aoIr.mock.calls).toEqual([[2], [0]])
  })
  it('na caixa de busca, a seta é do texto; na ponta da lista, não passa', () => {
    const aoIr = abrir(2)
    expect(fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'ArrowLeft' })).toBe(true)
    fireEvent.keyDown(screen.getByRole('button', { name: 'cartão' }), { key: 'ArrowRight' })
    expect(aoIr).not.toHaveBeenCalled()
  })
})
