// @vitest-environment jsdom
//
// BOTAO DO TEMA VISUAL (frontend/src/components/VisualToggle.tsx) - o botao
// (paleta) da barra superior que troca entre o visual "classico" e o "novo".
// A logica pura esta em vitest/visual.test.ts; aqui conferimos o componente:
// aparece, mostra o selo "P" quando segue o padrao, e cada clique troca o
// atributo data-visual do <html> e guarda a escolha no navegador.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import VisualToggle from '../../../../frontend/src/components/VisualToggle'
import { montarTela } from './apoio/montar'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-visual')
  document.documentElement.setAttribute('data-visual-padrao', 'classico')
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.removeAttribute('data-visual')
  document.documentElement.removeAttribute('data-visual-padrao')
})

describe('VisualToggle', () => {
  it('aparece como botao e, seguindo o padrao, mostra o selo "P"', async () => {
    montarTela(<VisualToggle />)
    const botao = await screen.findByTestId('alternar-visual')
    expect(botao).toBeTruthy()
    // sem escolha salva: segue o padrao -> selo "P"
    expect(botao.textContent).toContain('P')
  })

  it('1o clique (padrao classico) liga o tema novo e salva a escolha', async () => {
    const usuario = userEvent.setup()
    montarTela(<VisualToggle />)
    const botao = await screen.findByTestId('alternar-visual')
    await usuario.click(botao)
    await waitFor(() => expect(document.documentElement.getAttribute('data-visual')).toBe('novo'))
    expect(localStorage.getItem('visual')).toBe('novo')
  })

  it('ciclo completo: novo -> classico(fixo) -> volta a seguir o padrao', async () => {
    const usuario = userEvent.setup()
    montarTela(<VisualToggle />)
    const botao = await screen.findByTestId('alternar-visual')

    await usuario.click(botao) // -> novo
    await waitFor(() => expect(localStorage.getItem('visual')).toBe('novo'))

    await usuario.click(botao) // -> classico (fixo)
    await waitFor(() => expect(localStorage.getItem('visual')).toBe('classico'))
    expect(document.documentElement.getAttribute('data-visual')).toBe('classico')

    await usuario.click(botao) // -> segue o padrao (apaga a escolha)
    await waitFor(() => expect(localStorage.getItem('visual')).toBeNull())
    // voltou a seguir o padrao do sistema (classico) -> selo "P" de novo
    expect(botao.textContent).toContain('P')
  })
})
