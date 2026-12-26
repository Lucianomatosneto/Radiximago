// @vitest-environment jsdom
// RDX-161: a barra de girar fica sobre a radiografia, com fundo escuro nos dois temas. As cores
// dela precisam vir do conjunto escuro (.tela-estacao): as do tema claro sumiam no preto.
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it } from 'vitest'
import ControleOrientacao from '../../../../frontend/src/components/curadoria/ControleOrientacao'
import pt from '../../../../frontend/messages/pt.json'

afterEach(cleanup)

it('a barra de girar usa as cores escuras nos dois temas', () => {
  render(
    <NextIntlClientProvider locale="pt" messages={pt}>
      <ControleOrientacao orthancReferenceId={1} dentes={[]} tipoRadiografia="periapical" giroAtual={90} onGirarNaTela={() => true} onGirou={() => {}} />
    </NextIntlClientProvider>,
  )
  const botoes = screen.getAllByRole('button')
  expect(botoes.length).toBe(4)
  for (const b of botoes) expect(b.closest('.tela-estacao')).not.toBeNull()
})
