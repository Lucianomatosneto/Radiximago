// @vitest-environment jsdom
//
// MODO PAINT DA ESTAÇÃO — página /pintura/[id] (21/12/2026, PR-b).
// frontend/src/app/pintura/[id]/page.tsx
// Confere: libera só no plano Workstation (equipe isenta), bloqueia os demais
// com a mensagem de assinatura, e recusa parâmetros inválidos. O pintor em si
// (MarcadorTomografia) é trocado por um stub — só se confere a página.
import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PinturaPage from '../../../../frontend/src/app/pintura/[id]/page'
import { montarTela, servidorFalso } from './apoio/montar'

const nav = vi.hoisted(() => ({ id: '1', busca: 'ref=100', push: vi.fn(), back: vi.fn() }))
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: nav.id }),
  useSearchParams: () => new URLSearchParams(nav.busca),
  useRouter: () => ({ push: nav.push, back: nav.back }),
}))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))
vi.mock('../../../../frontend/src/components/curadoria/MarcadorTomografia', () => ({
  default: (p: { orthancReferenceId: number; curationId?: number; pessoal?: boolean; podePublicar?: boolean }) => (
    <div data-testid="stub-pintor" data-ref={p.orthancReferenceId} data-curation={p.curationId}
         data-pessoal={String(!!p.pessoal)} data-publicar={String(!!p.podePublicar)} />
  ),
}))

function abrir(perfil: string | null) {
  servidorFalso({ 'GET /auth/me': perfil ? { corpo: { id: 1, perfil } } : { status: 401 } })
  montarTela(<PinturaPage />)
}

beforeEach(() => { nav.id = '1'; nav.busca = 'ref=100'; nav.push.mockClear() })
afterEach(() => cleanup())

it('curador (equipe = Workstation): abre o pintor na camada pessoal', async () => {
  abrir('curador')
  const pintor = await screen.findByTestId('stub-pintor')
  expect(pintor.dataset.ref).toBe('100')
  expect(pintor.dataset.curation).toBe('1')
  expect(pintor.dataset.pessoal).toBe('true')
  expect(pintor.dataset.publicar).toBe('true') // curador pode publicar
})

it('estudante sem Workstation: bloqueia com a mensagem de assinatura', async () => {
  abrir('estudante')
  expect(await screen.findByText(/plano Workstation/i)).toBeTruthy()
  expect(screen.queryByTestId('stub-pintor')).toBeNull()
})

it('ref inválido: mostra erro e não abre o pintor', async () => {
  nav.busca = 'ref=0'
  abrir('curador')
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByTestId('stub-pintor')).toBeNull()
})
