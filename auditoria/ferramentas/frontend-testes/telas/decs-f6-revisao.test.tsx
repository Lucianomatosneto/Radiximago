// @vitest-environment jsdom
//
// DeCS 2026 - FASE F6 (07/12/2026): revisao independente (cega) das
// ligacoes e concordancia (kappa) para o administrador. Dados INVENTADOS.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RevisaoIndependentePage from '../../../../frontend/src/app/vocabulario/revisao-independente/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/vocabulario/revisao-independente' }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))

const sessao = (perfil: string) => ({ id: 1, nome: 'Pessoa Teste', email: 'p@exemplo.test', perfil, foto_perfil_url: null })
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const LISTA = {
  edicao: 'DeCS 2026', total_geral: 381, respondidas: 10, total: 2,
  itens: [
    { id: 7, termo: 'Lesão F', descritor: 'D900001', nome_oficial: { pt: 'Lesão Dentária Fictícia', en: 'Fictional Tooth Lesion' }, meu_parecer: null },
    { id: 8, termo: 'Sinal F', descritor: 'D900002', nome_oficial: { pt: 'Sinal Ósseo Fictício' }, meu_parecer: null },
  ],
}
function rotas(perfil: string, extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: sessao(perfil) },
    'GET /vocabulario/revisao-independente?*': { corpo: LISTA },
    'PUT /vocabulario/revisao-independente/7': { corpo: { id: 7, categoria: 'closeMatch' } },
    ...extra,
  }
}

describe('revisao independente (cega)', () => {
  it('mostra uma ligacao por vez, sem tipo nem decisao; tecla escolhe, salvar avanca', async () => {
    const servidor = servidorFalso(rotas('curador'))
    montarTela(<RevisaoIndependentePage />)
    const item = await screen.findByRole('region', { name: 'Ligação em revisão' })
    expect(screen.getByText('Você respondeu 10 de 381')).toBeTruthy()
    expect(within(item).getByText('Lesão F')).toBeTruthy()
    expect(within(item).getByText('D900001')).toBeTruthy()
    expect(within(item).queryByText(/a conferir|validad/i)).toBeNull()
    const salvar = within(item).getByRole('button', { name: 'Salvar e ir para a próxima' })
    expect(salvar.hasAttribute('disabled')).toBe(true)
    await userEvent.keyboard('2') // Proximo
    expect((within(item).getByLabelText(/Próximo \(quase o mesmo\)/) as HTMLInputElement).checked).toBe(true)
    await userEvent.type(within(item).getByLabelText('Comentário (opcional)'), 'nome parecido')
    await userEvent.click(salvar)
    await waitFor(() => expect(screen.getByText('Sinal F')).toBeTruthy())
    expect(servidor.pedidos.find((p) => p.metodo === 'PUT')).toEqual({
      metodo: 'PUT', caminho: '/vocabulario/revisao-independente/7', corpo: { categoria: 'closeMatch', comentario: 'nome parecido' },
    })
    expect(screen.getByText('Você respondeu 11 de 381')).toBeTruthy()
    // curador nao ve a concordancia
    expect(servidor.pedidos.some((p) => p.caminho.includes('concordancia'))).toBe(false)
  })

  it('administrador ve o kappa por par, com a leitura de Landis & Koch', async () => {
    servidorFalso(
      rotas('administrador', {
        'GET /vocabulario/revisao-independente/concordancia': {
          corpo: {
            edicao: 'DeCS 2026', ligacoes: 381, categorias: [],
            revisores: [{ nome: 'Ana', respondidas: 381 }, { nome: 'Bia', respondidas: 200 }],
            pares: [{ revisor_a: 'Ana', revisor_b: 'Bia',
              seis_categorias: { itens: 200, concordancia: 0.8, kappa: 0.71, leitura: 'moderada' },
              aceitar_ou_rejeitar: { itens: 200, concordancia: 0.95, kappa: 0.86, leitura: 'quase_perfeita' } }],
          },
        },
      }),
    )
    montarTela(<RevisaoIndependentePage />)
    const caixa = await screen.findByText('Concordância entre revisores (só o administrador vê)')
    const secao = caixa.closest('section') as HTMLElement
    expect(within(secao).getByText('Bia: 200 de 381 respondidas')).toBeTruthy()
    const linha = within(secao).getByText('Ana × Bia').closest('tr') as HTMLElement
    expect(linha.textContent).toBe('Ana × Bia2000.71(moderada)0.86(quase perfeita)')
  })

  it('estudante vai para acesso negado', async () => {
    servidorFalso({ 'GET /auth/me': { corpo: sessao('estudante') } })
    montarTela(<RevisaoIndependentePage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/vocabulario/revisao-independente'))
  })
})
