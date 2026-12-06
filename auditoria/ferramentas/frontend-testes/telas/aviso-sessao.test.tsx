// @vitest-environment jsdom
//
// BUG-34 (06/12/2026): aviso 5 min antes de a sessao vencer; "Continuar
// conectado" renova (/auth/me); perto do limite de 12 h, pede para entrar de novo.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import AvisoSessao from '../../../../frontend/src/components/AvisoSessao'
import { montarTela, servidorFalso } from './apoio/montar'

const roteador = { push: vi.fn() }
let caminho = '/curadoria'
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => caminho }))

afterEach(() => {
  cleanup()
  caminho = '/curadoria'
  roteador.push.mockReset()
})

it('faltando menos de 5 min avisa; "Continuar conectado" renova e o aviso some', async () => {
  let vezes = 0
  const servidor = servidorFalso({
    'GET /auth/sessao': () => ({ corpo: (vezes++ === 0 ? { agora: 1000, expira_em: 1200, limite_em: 50000 } : { agora: 1000, expira_em: 4600, limite_em: 50000 }) }),
    'GET /auth/me': { corpo: { id: 1 } },
  })
  montarTela(<AvisoSessao />)
  expect(await screen.findByText(/Sua sessão termina em 3:20/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Continuar conectado' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(servidor.pedidos.map((p) => p.caminho)).toEqual(['/auth/sessao', '/auth/me', '/auth/sessao'])
})

it('com tempo de sobra nao avisa; tela publica nem pergunta', async () => {
  const servidor = servidorFalso({ 'GET /auth/sessao': { corpo: { agora: 1000, expira_em: 4600, limite_em: null } } })
  montarTela(<AvisoSessao />)
  await waitFor(() => expect(servidor.pedidos).toHaveLength(1))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  cleanup()
  caminho = '/login'
  const outro = servidorFalso({})
  montarTela(<AvisoSessao />)
  await new Promise((r) => setTimeout(r, 20))
  expect(outro.pedidos).toHaveLength(0)
})

it('perto do limite de 12 h: pede para entrar de novo', async () => {
  servidorFalso({ 'GET /auth/sessao': { corpo: { agora: 1000, expira_em: 4600, limite_em: 1100 } } })
  montarTela(<AvisoSessao />)
  expect(await screen.findByText(/depois de 12 horas é preciso entrar de novo/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Entrar de novo' }))
  expect(roteador.push).toHaveBeenCalledWith('/login')
})
