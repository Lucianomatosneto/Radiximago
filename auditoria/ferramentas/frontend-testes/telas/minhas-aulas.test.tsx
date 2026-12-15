// @vitest-environment jsdom
//
// TELA "Minhas aulas" (frontend/src/app/aulas/page.tsx) - itens 7 e 8.3
// (08/12/2026). Lista TODAS as aulas do dono com data, turmas (grupos) e
// descricao. Confere: sem sessao vai ao login; lista com descricao, data,
// turma e contagem; aula sem turma mostra "ainda nao compartilhada"; vazio;
// apagar (confirma, vai ao servidor, some da lista). Menu e topo simulados.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MinhasAulasPage from '../../../../frontend/src/app/aulas/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/aulas' }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))

const sessao = { id: 1, nome: 'Prof Teste', email: 'prof@exemplo.test', perfil: 'professor', foto_perfil_url: null }
const AULAS = [
  { id: 7, titulo: 'Canal mandibular', descricao: 'Caso de canal', serie_uid: 's1', criado_em: '2026-12-01T10:00:00Z', atualizado_em: '2026-12-02T10:00:00Z', turmas: [{ id: 3, nome: 'Turma A' }], total_passos: 4, total_perguntas: 2 },
  { id: 8, titulo: 'Sem turma ainda', descricao: '', serie_uid: 's2', criado_em: '2026-12-03T10:00:00Z', atualizado_em: null, turmas: [], total_passos: 1, total_perguntas: 0 },
]

async function abrir(extra: Record<string, Rota> = {}) {
  const servidor = servidorFalso({ 'GET /auth/me': { corpo: sessao }, 'GET /aulas/minhas': { corpo: { aulas: AULAS } }, ...extra })
  montarTela(<MinhasAulasPage />)
  await screen.findByRole('heading', { name: 'Minhas aulas' })
  return servidor
}
const linha = (texto: string) => screen.getByText(texto, { exact: false }).closest('li') as HTMLElement

beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup())

describe('Minhas aulas', () => {
  it('sem sessão vai ao login e não pede a lista', async () => {
    const servidor = servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<MinhasAulasPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/login'))
    expect(servidor.pedidos.some((p) => p.caminho === '/aulas/minhas')).toBe(false)
  })

  it('lista com descrição, data, turma e contagem; aula sem turma avisa', async () => {
    await abrir()
    const a7 = linha('Canal mandibular')
    expect(within(a7).getByText('Caso de canal')).toBeTruthy()
    expect(within(a7).getByText(/4 passos/)).toBeTruthy()
    expect(within(a7).getByText(/2 perguntas/)).toBeTruthy()
    expect(within(a7).getByText('Turma A')).toBeTruthy()
    const a8 = linha('Sem turma ainda')
    expect(within(a8).getByText('ainda não compartilhada')).toBeTruthy()
  })

  it('vazio mostra o aviso de nenhuma aula', async () => {
    const servidor = servidorFalso({ 'GET /auth/me': { corpo: sessao }, 'GET /aulas/minhas': { corpo: { aulas: [] } } })
    montarTela(<MinhasAulasPage />)
    expect(await screen.findByText(/ainda não criou nenhuma aula/)).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho === '/aulas/minhas')).toBe(true)
  })

  it('apagar: confirma, vai ao servidor (DELETE) e some da lista', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir({ 'DELETE /aulas/7': { status: 204 } })
    const a7 = linha('Canal mandibular')
    await usuario.click(within(a7).getByRole('button', { name: 'Apagar' }))
    // confirma no quadro de confirmação
    await usuario.click(await screen.findByRole('button', { name: 'Sim, apagar' }))
    await waitFor(() => expect(servidor.pedidos.some((p) => p.metodo === 'DELETE' && p.caminho === '/aulas/7')).toBe(true))
    await waitFor(() => expect(screen.queryByText('Canal mandibular')).toBeNull())
  })
})
