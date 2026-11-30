// @vitest-environment jsdom
//
// BOTAO "INICIO" das telas sem barra lateral (Curadoria, Segunda opiniao).
// 29/11/2026 (relatorio, ponto 23 - "Inicio demora muito"): vai DIRETO para
// a tela inicial do perfil (antes passava por /dashboard, que conferia a
// sessao de novo e redirecionava), pre-carrega o destino e mostra que esta
// indo.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BotaoInicio from '../../../../frontend/src/components/BotaoInicio'
import { montarTela, servidorFalso } from './apoio/montar'

const nav = vi.hoisted(() => ({ roteador: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() } }))
vi.mock('next/navigation', () => ({ useRouter: () => nav.roteador, usePathname: () => '/curadoria' }))

beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup())

const sessao = (perfil: string) => ({ id: 1, nome: 'Ana', email: 'ana@exemplo.test', perfil, foto_perfil_url: null })

describe('Inicio direto', () => {
  it.each([
    ['curador', '/banco-imagens'],
    ['administrador', '/dashboard'],
  ])('%s: pre-carrega e vai direto para %s', async (perfil, destino) => {
    const usuario = userEvent.setup()
    servidorFalso({ 'GET /auth/me': { corpo: sessao(perfil) } })
    montarTela(<BotaoInicio rotulo="Início" />)
    await waitFor(() => expect(nav.roteador.prefetch).toHaveBeenCalledWith(destino))
    const botao = screen.getByRole('button', { name: 'Início' })
    await usuario.click(botao)
    expect(nav.roteador.push).toHaveBeenCalledWith(destino)
    expect(nav.roteador.push).not.toHaveBeenCalledWith('/dashboard' === destino ? '/banco-imagens' : '/dashboard')
    expect(botao.getAttribute('aria-busy')).toBe('true')
  })
})
