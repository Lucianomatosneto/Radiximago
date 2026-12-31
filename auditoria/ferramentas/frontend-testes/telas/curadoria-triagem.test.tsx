// @vitest-environment jsdom
//
// TRIAGEM DA MODALIDADE (frontend/src/app/curadoria/triagem/page.tsx) -
// pedido do Luciano, 23/11/2026: o sistema so reconhece sozinho tomografia
// e panoramica; periapical, interproximal e oclusal (mesmo DICOM) ficam como
// "intraoral". Aqui o curador ve as miniaturas, seleciona varias e diz o tipo
// de uma vez. Dados inventados; miniaturas trocadas por <img> simples.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TriagemPage from '../../../../frontend/src/app/curadoria/triagem/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/curadoria/triagem' }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/MiniaturaFila', () => ({
  default: ({ orthancReferenceId, alt, tamanho = 'original' }: { orthancReferenceId: number; alt: string; tamanho?: string }) => <img src={`mini-${orthancReferenceId}`} alt={alt} data-tamanho={tamanho} />,
}))

const CURADOR = { id: 7, nome: 'Curador Teste', email: 'curador@exemplo.test', perfil: 'curador', foto_perfil_url: null }
const ITEM = (id: number) => ({ orthanc_reference_id: id, orthanc_id: `sint-${id}`, tipo_preliminar: 'intraoral' })
const LISTA = 'GET /curation/pending?skip=0&limit=60&tipo=intraoral'
const POR_TIPO = { intraoral: 3, panoramica: 1 }

function rotas(extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: CURADOR },
    [LISTA]: { corpo: { itens: [ITEM(11), ITEM(12), ITEM(13)], total_pendentes: 3, por_tipo: POR_TIPO } },
    ...extra,
  }
}
async function abrir(r: Record<string, Rota>) {
  const servidor = servidorFalso(r)
  montarTela(<TriagemPage />)
  await screen.findByRole('heading', { level: 1, name: /Triagem da modalidade/ })
  return servidor
}
const cartao = (id: number) => screen.getByRole('button', { name: `Imagem ${id}` })

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/curadoria/triagem')
})
afterEach(() => cleanup())

describe('quem pode', () => {
  it.each(['estudante', 'professor', 'suporte', 'pesquisador'])('%s vai para acesso negado', async (perfil) => {
    servidorFalso({ 'GET /auth/me': { corpo: { ...CURADOR, perfil } } })
    montarTela(<TriagemPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/curadoria/triagem'))
  })
})

describe('triagem', () => {
  it('mostra as intraorais da fila e explica', async () => {
    await abrir(rotas())
    expect(await screen.findByRole('img', { name: 'Imagem 11' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Imagem 11' }).dataset.tamanho).toBe('ampliada') // leve, para a lista abrir logo (RDX-303)
    expect(screen.getAllByRole('button', { name: /^Imagem \d+$/ })).toHaveLength(3)
    expect(screen.getByText(/periapical, interproximal e oclusal/)).toBeTruthy()
    expect((screen.getByRole('combobox', { name: 'Mostrar' }) as HTMLSelectElement).value).toBe('intraoral')
  })

  it('seleciona, marca como Oclusal e as marcadas saem da lista', async () => {
    const usuario = userEvent.setup()
    let vez = 0
    const servidor = await abrir(
      rotas({
        [LISTA]: () => ({
          corpo: vez++ === 0
            ? { itens: [ITEM(11), ITEM(12), ITEM(13)], total_pendentes: 3, por_tipo: POR_TIPO }
            : { itens: [ITEM(12)], total_pendentes: 1, por_tipo: { intraoral: 1, oclusal: 2 } },
        }),
        'POST /curation/triagem': { corpo: { alteradas: 2, ignoradas: 0 } },
      }),
    )
    await screen.findByRole('img', { name: 'Imagem 11' })
    const acoes = screen.getByRole('group', { name: 'Marcar as selecionadas como' })
    expect((within(acoes).getByRole('button', { name: 'Oclusal' }) as HTMLButtonElement).disabled).toBe(true)
    await usuario.click(cartao(11))
    await usuario.click(cartao(13))
    expect(cartao(11).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('2 selecionadas')).toBeTruthy()
    await usuario.click(within(acoes).getByRole('button', { name: 'Oclusal' }))
    expect(await screen.findByRole('status')).toHaveProperty('textContent', '2 imagens marcadas como Oclusal.')
    expect(servidor.alteracoes()).toEqual([
      { metodo: 'POST', caminho: '/curation/triagem', corpo: { orthanc_reference_ids: [11, 13], tipo: 'oclusal' } },
    ])
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Imagem \d+$/ })).toHaveLength(1))
  })

  it('"Selecionar todas" e "Limpar seleção"', async () => {
    const usuario = userEvent.setup()
    await abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem 11' })
    await usuario.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    expect(screen.getByText('3 selecionadas')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(screen.queryByText(/selecionadas/)).toBeNull()
  })

  it('"Ampliar" abre a imagem grande para decidir; Esc fecha', async () => {
    const usuario = userEvent.setup()
    await abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem 11' })
    await usuario.click(screen.getByRole('button', { name: 'Ampliar imagem 12' }))
    const janela = screen.getByRole('dialog', { name: 'Imagem 12' })
    expect(within(janela).getByRole('img', { name: 'Imagem 12 ampliada' })).toBeTruthy()
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('trocar "Mostrar" pede a lista do outro grupo e guarda no endereco', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(
      rotas({ 'GET /curation/pending?skip=0&limit=60&tipo=nao_informado': { corpo: { itens: [], total_pendentes: 0, por_tipo: POR_TIPO } } }),
    )
    await screen.findByRole('img', { name: 'Imagem 11' })
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Mostrar' }), 'nao_informado')
    expect(await screen.findByText('Nenhuma imagem deste grupo na fila.')).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho === '/curation/pending?skip=0&limit=60&tipo=nao_informado')).toBe(true)
    expect(window.location.search).toBe('?tipo=nao_informado')
  })

  it('erro ao marcar: mostra o motivo e mantem a selecao', async () => {
    const usuario = userEvent.setup()
    await abrir(rotas({ 'POST /curation/triagem': { status: 422, corpo: { detail: 'Tipo invalido.' } } }))
    await screen.findByRole('img', { name: 'Imagem 11' })
    await usuario.click(cartao(11))
    await usuario.click(within(screen.getByRole('group', { name: 'Marcar as selecionadas como' })).getByRole('button', { name: 'Periapical' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Tipo invalido.')
    expect(cartao(11).getAttribute('aria-pressed')).toBe('true')
  })
})

// CORRIGIR UMA MODALIDADE (pedido do Luciano, 23/11/2026): "um curador
// classificou a imagem como interproximal mas e uma periapical, entao ele
// precisara remove-la para periapical". Em "Mostrar" escolhe-se a modalidade,
// selecionam-se as que nao sao dela e "Mover para" a certa.
describe('corrigir uma modalidade', () => {
  const LISTA_INTER = 'GET /curation/pending?skip=0&limit=60&tipo=interproximal'
  const INTER = (id: number) => ({ orthanc_reference_id: id, orthanc_id: `sint-${id}`, tipo_preliminar: 'interproximal' })

  it('abrindo uma modalidade: explica como corrigir, "Mover para" e sem o botao da propria modalidade', async () => {
    const usuario = userEvent.setup()
    window.history.replaceState(null, '', '/curadoria/triagem?tipo=interproximal')
    let vez = 0
    const servidor = await abrir(
      rotas({
        [LISTA_INTER]: () => ({
          corpo: vez++ === 0
            ? { itens: [INTER(21), INTER(22)], total_pendentes: 2, por_tipo: { interproximal: 2, periapical: 5 } }
            : { itens: [INTER(22)], total_pendentes: 1, por_tipo: { interproximal: 1, periapical: 6 } },
        }),
        'POST /curation/triagem': { corpo: { alteradas: 1, ignoradas: 0 } },
      }),
    )
    await screen.findByRole('img', { name: 'Imagem 21' })
    expect(screen.getByText(/selecione as que não são dela e mova para a modalidade certa/)).toBeTruthy()
    const acoes = screen.getByRole('group', { name: 'Marcar as selecionadas como' })
    expect(within(acoes).getByText('Mover para:')).toBeTruthy()
    expect(within(acoes).queryByRole('button', { name: 'Interproximal' })).toBeNull()
    await usuario.click(cartao(21))
    await usuario.click(within(acoes).getByRole('button', { name: 'Periapical' }))
    expect(await screen.findByRole('status')).toHaveProperty('textContent', '1 imagem movida para Periapical.')
    expect(servidor.alteracoes()).toEqual([
      { metodo: 'POST', caminho: '/curation/triagem', corpo: { orthanc_reference_ids: [21], tipo: 'periapical' } },
    ])
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Imagem \d+$/ })).toHaveLength(1))
  })

  it('em "Mostrar" aparecem todas as modalidades com imagens (para corrigir qualquer uma)', async () => {
    await abrir(rotas({ [LISTA]: { corpo: { itens: [ITEM(11)], total_pendentes: 1, por_tipo: { intraoral: 1, interproximal: 4, periapical: 3 } } } }))
    await screen.findByRole('img', { name: 'Imagem 11' })
    const opcoes = Array.from((screen.getByRole('combobox', { name: 'Mostrar' }) as HTMLSelectElement).options).map((o) => o.value)
    expect(opcoes).toEqual(expect.arrayContaining(['periapical', 'interproximal', 'intraoral']))
  })
})

describe('RDX-289: sobras da Triagem no celular', () => {
  it('trocar de grupo esquece a modalidade escolhida na lista', async () => {
    const usuario = userEvent.setup()
    await abrir(rotas({ 'GET /curation/pending?skip=0&limit=60&tipo=panoramica': { corpo: { itens: [ITEM(31)], total_pendentes: 1, por_tipo: POR_TIPO } } }))
    await screen.findByRole('img', { name: 'Imagem 11' })
    await usuario.click(cartao(11))
    const lista = within(screen.getByRole('group', { name: 'Marcar as selecionadas como' })).getByRole('combobox') as HTMLSelectElement
    await usuario.selectOptions(lista, 'oclusal')
    expect(lista.value).toBe('oclusal')
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Mostrar' }), 'panoramica')
    await screen.findByRole('img', { name: 'Imagem 31' })
    await usuario.click(cartao(31))
    expect(lista.value).toBe('')
  })

  it('o foco do teclado não se perde: Limpar volta para "Selecionar todas", e marcar leva ao aviso', async () => {
    const usuario = userEvent.setup()
    await abrir(rotas({ 'POST /curation/triagem': { corpo: { alteradas: 3, ignoradas: 0 } } }))
    await screen.findByRole('img', { name: 'Imagem 11' })
    await usuario.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    await usuario.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Selecionar todas' }))
    await usuario.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    await usuario.click(within(screen.getByRole('group', { name: 'Marcar as selecionadas como' })).getByRole('button', { name: 'Periapical' }))
    expect(document.activeElement).toBe(await screen.findByRole('status'))
  })
})

describe('RDX-293: aplicar não perde o lugar de quem usou "Carregar mais"', () => {
  /** um servidor com `total` imagens no grupo, que pagina de verdade; as movidas saem */
  function servidorComMuitas(total: number) {
    let ficam = Array.from({ length: total }, (_, i) => i + 1)
    const pagina = (skip: number, limit: number) => () => ({ corpo: { itens: ficam.slice(skip, skip + limit).map(ITEM), total_pendentes: ficam.length, por_tipo: { intraoral: ficam.length } } })
    const paginas: Record<string, Rota> = {}
    for (const [skip, limit] of [[0, 60], [60, 60], [120, 60], [180, 60], [0, 120], [0, 200], [200, 40]]) paginas[`GET /curation/pending?skip=${skip}&limit=${limit}&tipo=intraoral`] = pagina(skip, limit)
    return rotas({ ...paginas, 'POST /curation/triagem': (p) => {
      const ids = (p.corpo as { orthanc_reference_ids: number[] }).orthanc_reference_ids
      ficam = ficam.filter((x) => !ids.includes(x))
      return { corpo: { alteradas: ids.length, ignoradas: 0 } }
    } })
  }
  it.each([[200, 1, ['skip=0&limit=120']], [260, 3, ['skip=0&limit=200', 'skip=200&limit=40']]])('com %i no grupo e %i vez(es) "Carregar mais"', async (total, vezes, releitura) => {
    const servidor = await abrir(servidorComMuitas(total))
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(60))
    for (let n = 1; n <= vezes; n++) {
      fireEvent.click(screen.getByRole('button', { name: /Carregar mais/ }))
      await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(60 * (n + 1)))
    }
    fireEvent.click(cartao(100))
    servidor.pedidos.length = 0
    fireEvent.click(within(screen.getByRole('group', { name: 'Marcar as selecionadas como' })).getByRole('button', { name: 'Oclusal' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Imagem 100' })).toBeNull())
    expect(screen.getAllByRole('img')).toHaveLength(60 * (vezes + 1)) // a mesma quantidade de antes
    expect(cartao(101)).toBeTruthy()
    expect(servidor.pedidos.filter((p) => p.caminho.startsWith('/curation/pending')).map((p) => p.caminho.split('?')[1].replace('&tipo=intraoral', ''))).toEqual(releitura)
  })

  it('durante o envio não dá para trocar de grupo; se a releitura falha, a imagem movida já saiu da tela', async () => {
    let soltar = () => {}
    let enviado = false
    await abrir(rotas({
      [LISTA]: () => (enviado ? { status: 500, corpo: { detail: 'Falha de ensaio.' } } : { corpo: { itens: [ITEM(11), ITEM(12), ITEM(13)], total_pendentes: 3, por_tipo: POR_TIPO } }),
      'POST /curation/triagem': { corpo: { alteradas: 1, ignoradas: 0 } },
    }))
    await screen.findByRole('img', { name: 'Imagem 11' })
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      if (i?.method === 'POST') { await new Promise<void>((ok) => { soltar = ok }); enviado = true }
      return direto(u, i)
    })
    fireEvent.click(cartao(11))
    const mostrar = screen.getByRole('combobox', { name: 'Mostrar' }) as HTMLSelectElement
    fireEvent.click(within(screen.getByRole('group', { name: 'Marcar as selecionadas como' })).getByRole('button', { name: 'Oclusal' }))
    expect(mostrar.disabled).toBe(true)
    await act(async () => soltar())
    expect((await screen.findByRole('alert')).textContent).toContain('Falha de ensaio.')
    vi.unstubAllGlobals()
    expect(mostrar.disabled).toBe(false)
    expect(screen.queryByRole('button', { name: 'Imagem 11' })).toBeNull()
    expect(cartao(12)).toBeTruthy()
  })

  it('a lista de um grupo que a pessoa já deixou não entra na do outro', async () => {
    await abrir(rotas({ 'GET /curation/pending?skip=0&limit=60&tipo=panoramica': { corpo: { itens: [ITEM(31)], total_pendentes: 1, por_tipo: POR_TIPO } } }))
    await screen.findByRole('img', { name: 'Imagem 11' })
    let soltar = () => {}
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      const r = await direto(u, i)
      if (String(u).includes('tipo=intraoral')) await new Promise<void>((ok) => { soltar = ok })
      return r
    })
    const mostrar = screen.getByRole('combobox', { name: 'Mostrar' })
    fireEvent.change(mostrar, { target: { value: 'panoramica' } })
    await screen.findByRole('img', { name: 'Imagem 31' })
    fireEvent.change(mostrar, { target: { value: 'intraoral' } })
    fireEvent.change(mostrar, { target: { value: 'panoramica' } })
    await screen.findByRole('img', { name: 'Imagem 31' })
    await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 30)) })
    vi.unstubAllGlobals()
    expect(screen.queryByRole('img', { name: 'Imagem 11' })).toBeNull()
  })
})

it('RDX-294: ao trocar de grupo, as imagens do grupo anterior saem na hora, e a lista vazia só é dita quando a nova chega', async () => {
  let soltar = () => {}
  await abrir(rotas({ 'GET /curation/pending?skip=0&limit=60&tipo=panoramica': { corpo: { itens: [ITEM(31)], total_pendentes: 1, por_tipo: POR_TIPO } } }))
  await screen.findByRole('img', { name: 'Imagem 11' })
  const direto = globalThis.fetch
  vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => { await new Promise<void>((ok) => { soltar = ok }); return direto(u, i) })
  fireEvent.change(screen.getByRole('combobox', { name: 'Mostrar' }), { target: { value: 'panoramica' } })
  expect(screen.queryByRole('button', { name: 'Imagem 11' })).toBeNull()
  expect(screen.queryByText('Nenhuma imagem deste grupo na fila.')).toBeNull()
  expect(screen.getByRole('status').textContent).toBe('Carregando...')
  await act(async () => soltar())
  vi.unstubAllGlobals()
  expect(await screen.findByRole('img', { name: 'Imagem 31' })).toBeTruthy()
})

it('RDX-295: a carga falhou: "Tentar de novo" pede a mesma lista', async () => {
  let falhar = true
  const servidor = await abrir(rotas({ [LISTA]: () => (falhar ? { status: 500, corpo: { detail: 'Falha de ensaio.' } } : { corpo: { itens: [ITEM(11)], total_pendentes: 1, por_tipo: POR_TIPO } }) }))
  expect((await screen.findByRole('alert')).textContent).toContain('Falha de ensaio.')
  expect((screen.getByRole('button', { name: 'Selecionar todas' }) as HTMLButtonElement).disabled).toBe(true) // sem imagens, o clique so apagava o erro
  falhar = false
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByRole('img', { name: 'Imagem 11' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(servidor.pedidos.filter((p) => p.caminho === LISTA.slice(4))).toHaveLength(2)
})

it('RDX-295: "Tentar de novo" em "Carregar mais": o foco fica na última imagem da tela', async () => {
  let falhar = true
  const muitas = Array.from({ length: 70 }, (_, i) => ITEM(i + 1))
  await abrir(rotas({
    [LISTA]: { corpo: { itens: muitas.slice(0, 60), total_pendentes: 70, por_tipo: POR_TIPO } },
    'GET /curation/pending?skip=60&limit=60&tipo=intraoral': () => (falhar ? { status: 500, corpo: {} } : { corpo: { itens: muitas.slice(60), total_pendentes: 70, por_tipo: POR_TIPO } }),
  }))
  fireEvent.click(await screen.findByRole('button', { name: /Carregar mais/ }))
  const deNovo = await screen.findByRole('button', { name: 'Tentar de novo' })
  falhar = false
  fireEvent.click(deNovo)
  await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(70))
  expect(document.activeElement).toBe(cartao(60))
})
