// @vitest-environment jsdom
// RDX-281: uma fala por entender nao pode entrar na ficha de outra imagem depois que o painel de voz sai da tela.
// A TELA da Curadoria inteira, com o painel de voz e o interpretador de verdade. Simulados: o microfone, a
// transcricao, o visualizador, o marcador, o giro e a coluna da ficha. Dados inventados.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CuradoriaPage from '../../../../frontend/src/app/curadoria/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/curadoria' }))
vi.mock('../../../../frontend/src/components/curadoria/PainelVisualizador', () => ({
  default: ({ viewerInfo, onAlternarMarcacao }: { viewerInfo: { viewer_url: string | null } | null; onAlternarMarcacao?: () => void }) => (
    <>
      <div data-testid="visualizador">{viewerInfo?.viewer_url ?? 'sem imagem'}</div>
      {onAlternarMarcacao ? <span data-testid="pode-marcar" /> : null}
    </>
  ),
}))
// guarda, como o de verdade, as marcacoes de quando foi montado, para o "Desfazer"
vi.mock('../../../../frontend/src/components/curadoria/MarcadorAchado', async () => {
  const { useState } = await import('react')
  return {
    default: ({ marcacoes, onMarcar }: { marcacoes: unknown[]; onMarcar: (m: unknown[]) => void }) => {
      const [antes] = useState(marcacoes)
      return <button type="button" onClick={() => onMarcar(antes)}>desfazer do marcador</button>
    },
  }
})
vi.mock('../../../../frontend/src/components/segmentacao/PintorSegmentacao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/curadoria/ControleOrientacao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/curadoria/ColunaFichaCuradoria', async (original) => ({
  ...(await original<object>()),
  default: (p: { form: { descricao_didatica: string; dentes: number[] }; acoesFinais: React.ReactNode }) => (
    <section aria-label="ficha simplificada"><p>descrição: {p.form.descricao_didatica}</p><p>dentes: {p.form.dentes.join(',')}</p>{p.acoesFinais}</section>
  ),
}))
const escuta = vi.hoisted(() => ({ atual: null as null | { onTrecho: (b: Blob) => void } }))
vi.mock('../../../../frontend/src/lib/escutaContinua', () => ({
  EscutaContinua: class {
    ativa = false
    onTrecho: (b: Blob) => void
    constructor(op: { onTrecho: (b: Blob) => void }) { this.onTrecho = op.onTrecho; escuta.atual = this }
    async iniciar() { this.ativa = true; return null }
    pausar() {}
    parar() {}
  },
}))

// ---- dados inventados ----
const CURADOR = { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }
const IMAGEM = (ref: number) => ({ orthanc_reference_id: ref, orthanc_id: `sintetico-${ref}`, resource_type: 'instance', dicomweb_url: null })
function ficha(id: number, extra: object = {}) {
  return {
    id,
    status: 'em_analise',
    tipo_radiografia: 'periapical',
    dentes: [],
    idade_min: null,
    idade_max: null,
    genero: null,
    marcacoes: [],
    achados_detalhe: null,
    alteracoes_observadas: [],
    qualidade_tecnica: null,
    descricao_didatica: null,
    observacoes_internas: null,
    anonimizacao_validada: false,
    texto_na_imagem: 'sem_texto',
    ...extra,
  }
}

const GUARDADO = { salvo_em: new Date().toISOString(), descricao_didatica: 'Da imagem 1.', achados_detalhe: 'Só da imagem 1' }
function rotas(): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: CURADOR },
    'GET /curation/pending?skip=0&limit=50': { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2 } },
    'GET /curation/reviews/answered': { corpo: { itens: [] } },
    'GET /macros': { corpo: { macros: [] } },
    'GET /voz/frases': { corpo: { frases: [] } },
    'GET /voz/saude': { corpo: { disponivel: true } },
    'GET /vocabulario': { corpo: { termos: [] } },
    'POST /voz/aquecer': { corpo: {} },
    'POST /voz/transcrever': { corpo: { texto: 'dente 36' } },
    'POST /curation/301': { status: 201, corpo: { curation_id: 501 } },
    'POST /curation/302': { status: 500, corpo: {} }, // a proxima nao abre: a tela volta para a lista, e o painel sai
    'GET /curation/501': { corpo: ficha(501, GUARDADO) },
    'GET /curation/502': { corpo: ficha(502) },
    'GET /curation/301/viewer-url': { corpo: { abrivel: true, viewer_url: 'http://ohif.teste/?StudyInstanceUIDs=1.1' } },
    'GET /curation/302/viewer-url': { corpo: { abrivel: true, viewer_url: 'http://ohif.teste/?StudyInstanceUIDs=2.2' } },
    'PATCH /curation/501': { corpo: {} },
    'PATCH /curation/502': { corpo: {} },
    'POST /curation/501/desistir': { status: 204 },
  }
}

beforeEach(() => {
  window.localStorage.setItem('radix-guia-laudo-visto', '1')
  window.history.replaceState(null, '', '/curadoria')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('fala por entender quando o painel de voz sai da tela', () => {
  it('nao entra na ficha aberta depois, e a tela diz quantas falas se perderam', async () => {
    const todas = rotas()
    const servidor = servidorFalso(todas)
    montarTela(<CuradoriaPage />)
    await screen.findByText('descrição: Da imagem 1.')
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho === '/voz/saude')).toBe(true))
    await act(async () => {})
    fireEvent.keyDown(document, { key: ' ' })
    await waitFor(() => expect(screen.getByRole('button', { name: /microfone \(Alt\+V\)/ }).getAttribute('aria-pressed')).toBe('true'))
    // o servico de voz demora
    const presos: (() => void)[] = []
    const direto = globalThis.fetch
    let abre302 = false
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      if (String(u).endsWith('/voz/transcrever')) await new Promise<void>((ok) => presos.push(ok))
      if (abre302 && String(u).endsWith('/curation/302')) return new Response(JSON.stringify({ curation_id: 502 }), { status: 201 })
      return direto(u, i)
    })
    await act(async () => { for (const x of ['a', 'b']) escuta.atual!.onTrecho(new Blob([x], { type: 'audio/webm' })) })
    expect(presos).toHaveLength(1)
    // a ficha 501 sai da tela, com o painel de voz
    fireEvent.click(screen.getByRole('button', { name: 'Desistir do rascunho' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar o rascunho' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull())
    const aviso = await screen.findByText(/^2 falas não foram usadas: a tela mudou/)
    expect(aviso.closest('[role="alert"]')).toBeTruthy()
    // abre a 502 pela lista, e so entao a transcricao chega
    abre302 = true
    const lista = screen.getByRole('region', { name: 'Fila de curadoria' })
    fireEvent.click([...lista.querySelectorAll('button[style*="height"]:not([aria-label])')].at(-1)!)
    await screen.findByText('descrição:')
    await act(async () => { presos.forEach((ok) => ok()); await new Promise((ok) => setTimeout(ok, 100)) })
    expect(within(screen.getByRole('region', { name: 'ficha simplificada' })).getByText('dentes:')).toBeTruthy()
    expect(servidor.alteracoes().filter((p) => p.caminho === '/curation/502')).toEqual([])
    expect(presos).toHaveLength(1) // a segunda fala nem ocupou o servico
    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))
    expect(screen.queryByText(/falas não foram usadas/)).toBeNull()
  })
})
