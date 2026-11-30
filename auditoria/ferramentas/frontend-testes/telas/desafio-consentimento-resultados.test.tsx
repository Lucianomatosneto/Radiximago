// @vitest-environment jsdom
//
// AVALIACAO LOCAL DO MODO DESAFIO (30/11/2026).
// - ConsentimentoDesafio: some sem TCLE configurado; com TCLE de TESTE avisa
//   que o texto e provisorio; aceitar e retirar chamam o servidor.
// - ResultadosDesafio (Relatorios, administrador): mostra a situacao, os
//   estudantes por codigo e o link do CSV.
// Dados inventados.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import ConsentimentoDesafio from '../../../../frontend/src/components/detalhe/ConsentimentoDesafio'
import ResultadosDesafio from '../../../../frontend/src/components/relatorios/ResultadosDesafio'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(cleanup)

it('sem TCLE configurado o painel nao aparece', async () => {
  const servidor = servidorFalso({ 'GET /desafio/consentimento': { corpo: { versao_tcle: null, aceito: false, registro_ativo: false } } })
  const { container } = montarTela(<ConsentimentoDesafio />)
  await waitFor(() => expect(servidor.pedidos).toHaveLength(1))
  expect(container.querySelector('[data-consentimento-desafio]')).toBeNull()
})

it('TCLE de teste: avisa que e provisorio; aceitar e retirar', async () => {
  const usuario = userEvent.setup()
  const servidor = servidorFalso({
    'GET /desafio/consentimento': { corpo: { versao_tcle: '0-teste-local', aceito: false, registro_ativo: true } },
    'POST /desafio/consentimento': { status: 201, corpo: { aceito: true } },
    'DELETE /desafio/consentimento': { corpo: { aceito: false } },
  })
  montarTela(<ConsentimentoDesafio />)
  expect(await screen.findByText('Você não participa: os resultados não são guardados.')).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: 'Ver o termo' }))
  expect(screen.getByRole('note').textContent).toContain('TEXTO PROVISÓRIO')
  await usuario.click(screen.getByRole('button', { name: 'Li e aceito participar' }))
  expect(await screen.findByText(/Você participa \(TCLE versão 0-teste-local\)/)).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: 'Ver o termo' }))
  await usuario.click(screen.getByRole('button', { name: 'Retirar meu consentimento' }))
  expect(await screen.findByText('Você não participa: os resultados não são guardados.')).toBeTruthy()
  expect(servidor.pedidos.map((p) => p.metodo)).toEqual(['GET', 'POST', 'DELETE'])
})

it('resultados para o pesquisador: codigos, situacao e CSV', async () => {
  servidorFalso({
    'GET /desafio/resultados': {
      corpo: {
        registro_ativo: true, versao_tcle: '0-teste-local', consentimentos_vigentes: 2, total_rodadas: 1, total_participantes: 1, acerto_medio: 0.75,
        itens: [{ participante: 'P-1a2b3c4d', ficha: 12, tipo_exame: 'tomografia', total_lesoes: 4, encontradas: 3, palpites: 5, acerto: 0.75, versao_tcle: '0-teste-local', data: '2026-11-30T12:00:00Z' }],
      },
    },
  })
  montarTela(<ResultadosDesafio />)
  expect(await screen.findByText('P-1a2b3c4d')).toBeTruthy()
  expect(screen.getByTestId('situacao-desafio').textContent).toContain('Registro ligado')
  expect(screen.getByText(/Versão de TESTE/)).toBeTruthy()
  expect(screen.getByText('3/4')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Baixar CSV' }).getAttribute('href')).toMatch(/\/desafio\/resultados\?formato=csv$/)
})
