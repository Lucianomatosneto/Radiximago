// @vitest-environment jsdom
//
// AjudaSecao: o "?" ao lado de cada seção da ficha de curadoria abre um
// balão com exemplos do que falar no microfone + uma dica. Fecha com
// Escape ou clicando fora. (frontend/src/components/curadoria/AjudaSecao.tsx)
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import AjudaSecao from '../../../../frontend/src/components/curadoria/AjudaSecao'
import { montarTela } from './apoio/montar'

afterEach(() => cleanup())

describe('AjudaSecao', () => {
  it('abre o balão com exemplos e dica; fecha com Escape e com clique fora', async () => {
    const usuario = userEvent.setup()
    montarTela(<AjudaSecao secao={'dados' as never} />)

    const botao = screen.getByRole('button')
    expect(botao.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog')).toBeNull()

    // abre
    await usuario.click(botao)
    expect(botao.getAttribute('aria-expanded')).toBe('true')
    const balao = screen.getByRole('dialog')
    expect(within(balao).getAllByRole('listitem').length).toBeGreaterThan(0)

    // fecha com Escape
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()

    // reabre e fecha clicando fora
    await usuario.click(botao)
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
