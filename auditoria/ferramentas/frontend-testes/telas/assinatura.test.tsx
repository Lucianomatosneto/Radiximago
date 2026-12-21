// @vitest-environment jsdom
//
// TELA "Assinatura" (frontend/src/app/assinatura/page.tsx) — Fluxo de Acesso v6.
// Mostra os planos (Gratuito, Individual, Estudante institucional, Institucional)
// com precos vindos do backend (GET /planos/info) e o aviso de preco promocional.
// O botao "Assinar" fica em "pagamento em configuracao" ate o Mercado Pago (PR 2).
// Dados inventados.
import { cleanup, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AssinaturaPage from '../../../../frontend/src/app/assinatura/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/assinatura' }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))

const sessao = (perfil = 'estudante') => ({ id: 1, nome: 'Pessoa Teste', email: 'pessoa@exemplo.test', perfil, foto_perfil_url: null })
const INFO = (meu_plano = 'pago') => ({
  promocional: true,
  moeda: 'BRL',
  meu_plano,
  individual: { preco_mensal: 29.9 },
  workstation: { preco_mensal: 120, preco_parceira: 60, sou_parceiro: false, meu_preco: 120 },
  estudante_institucional: { preco_mensal: 14.9, preco_anual: 178.8, ciclo: 'anual' },
  institucional: { contato: 'contato@radiximago.com.br' },
  cota_free: { img_2d_mes: 10, tcrm_mes1: 3, tcrm_demais: 2 },
})

function rotas(meu_plano = 'pago', extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: sessao() },
    'GET /planos/info': { corpo: INFO(meu_plano) },
    ...extra,
  }
}

async function abrir(meu_plano = 'pago') {
  servidorFalso(rotas(meu_plano))
  montarTela(<AssinaturaPage />)
  await screen.findByRole('heading', { name: /Planos e assinatura/i })
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup())

describe('tela de assinatura', () => {
  it('sem sessao mostra "Carregando..."', () => {
    servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<AssinaturaPage />)
    expect(screen.getByText('Carregando...')).toBeTruthy()
  })

  it('mostra os precos (individual e estudante) e o aviso promocional', async () => {
    await abrir()
    expect(await screen.findByText(/R\$\s*29,90/)).toBeTruthy()
    expect(screen.getByText(/R\$\s*14,90/)).toBeTruthy()
    expect(screen.getAllByText('Preço promocional de lançamento').length).toBeGreaterThan(0)
  })

  it('mostra o plano Workstation com R$ 120 e o desconto de parceira (R$ 60)', async () => {
    await abrir()
    expect(await screen.findByRole('heading', { name: 'Workstation' })).toBeTruthy()
    expect(screen.getByText(/R\$\s*120,00/)).toBeTruthy()
    expect(screen.getByText(/R\$\s*60,00/)).toBeTruthy()
  })

  it('para quem ja e pago, avisa que tem acesso total', async () => {
    await abrir('pago')
    expect(await screen.findByText(/já tem acesso total/i)).toBeTruthy()
  })

  it('o botao Assinar fica desabilitado, com aviso de pagamento em configuracao', async () => {
    await abrir()
    const botoes = await screen.findAllByRole('button', { name: 'Assinar' })
    expect(botoes.length).toBeGreaterThan(0)
    botoes.forEach((b) => expect((b as HTMLButtonElement).disabled).toBe(true))
    expect(screen.getAllByText('Pagamento em configuração').length).toBeGreaterThan(0)
  })

  it('institucional tem o e-mail de contato como link mailto', async () => {
    await abrir()
    const link = await screen.findByRole('link', { name: 'contato@radiximago.com.br' })
    expect(link.getAttribute('href')).toBe('mailto:contato@radiximago.com.br')
  })
})
