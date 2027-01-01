// @vitest-environment jsdom
//
// TELA "Pesquisa avancada" (frontend/src/app/pesquisa/page.tsx) - Fase 1.
// Qualquer pessoa LOGADA pesquisa (estudante, professor, curador, admin).
// Confere: os filtros viram o endereco certo da pesquisa, o resumo
// "Pesquisando por", a grade de resultados, a selecao, "Salvar em Minhas
// imagens", os erros (servidor ocupado repete sozinho; sem conexao) e os
// filtros vindos no endereco (links do Banco de imagens).
// Ficam de fora (teste proprio / navegador): miniaturas (imagem real),
// visualizador em sequencia, menus de imprimir e salvar arquivo.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PesquisaPage from '../../../../frontend/src/app/pesquisa/page'
import { esquecerSessao } from '../../../../frontend/src/lib/sessao'
import { anotarVista, pedirVoltaDaPesquisa } from '../../../../frontend/src/lib/ultimaPesquisa'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const nav = vi.hoisted(() => ({
  roteador: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
  endereco: new URLSearchParams(),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => nav.roteador,
  usePathname: () => '/pesquisa',
  useSearchParams: () => nav.endereco,
}))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))
vi.mock('../../../../frontend/src/components/MiniaturaImagem', () => ({
  default: ({ alt, onProporcao }: { alt: string; onProporcao?: (r: number) => void }) => {
    onProporcao?.(1.5)
    return <img alt={alt} />
  },
}))
vi.mock('../../../../frontend/src/components/VisualizadorSequencial', () => ({
  default: ({ itens, indiceInicial, onFechar }: { itens: { numero: number }[]; indiceInicial: number; onFechar: () => void }) => (
    <div role="dialog" aria-label="visualizador em sequência">
      imagens {itens.map((i) => i.numero).join(',')} desde {indiceInicial}
      <button type="button" onClick={onFechar}>fechar visualizador</button>
    </div>
  ),
}))
vi.mock('../../../../frontend/src/components/impressao/MenuImpressao', () => ({ default: () => null }))
// 22/11/2026: "Enviar para um grupo" (teste proprio); aqui so se aparece e com quais imagens
vi.mock('../../../../frontend/src/components/envios/EnviarParaGrupo', () => ({
  default: ({ curationIds }: { curationIds: number[] }) => <span data-teste="enviar-grupo">{curationIds.join(',')}</span>,
}))

// ---- dados inventados ----
const ESTUDANTE = { id: 9, nome: 'Estudante Teste', email: 'estudante@exemplo.test', perfil: 'estudante', foto_perfil_url: null }
function resultado(id: number, extra: object = {}) {
  return {
    curation_id: id,
    orthanc_reference_id: id + 1000,
    orthanc_id: `sintetico-${id}`,
    modalidade: 'IO',
    tipo_radiografia: 'periapical',
    dentes: [36],
    achado_principal: 'carie',
    achados_detalhe: null,
    alteracoes_observadas: [],
    marcacoes: [],
    qualidade_tecnica: 'boa',
    dificuldade: null,
    origem: 'externa',
    descricao_didatica: `Ficha ${id} de teste.`,
    study_instance_uid: null,
    ...extra,
  }
}
const ACHADOS = [resultado(11), resultado(12, { marcacoes_exibicao: [{ tipo: 'circulo', x: 0.5, y: 0.5, raio: 0.1 }], total_marcacoes: 1 }), resultado(13)]
const PESQUISA = 'GET /search?*'

function rotasPadrao(extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: ESTUDANTE },
    'GET /vocabulario': { corpo: { termos: [{ id: 5, termo: 'Nódulo pulpar', categoria: 'achado', sinonimos: [{ id: 51, sinonimo: 'pedra pulpar' }] }] } },
    'GET /search/counts': { corpo: { total: 42 } },
    [PESQUISA]: { corpo: { itens: ACHADOS, total: 3 } },
    ...extra,
  }
}
async function abrir(rotas: Record<string, Rota>) {
  const servidor = servidorFalso(rotas)
  montarTela(<PesquisaPage />)
  await screen.findByRole('heading', { level: 1, name: /Pesquisa\s+avançada|Resultados\s+da busca/ })
  return servidor
}
/** os parametros da ULTIMA pesquisa enviada ao servidor */
function ultimaPesquisa(servidor: { pedidos: { caminho: string }[] }) {
  const pedidos = servidor.pedidos.filter((p) => p.caminho.startsWith('/search?'))
  return new URLSearchParams(pedidos[pedidos.length - 1].caminho.split('?')[1])
}

beforeEach(() => {
  vi.clearAllMocks()
  nav.endereco = new URLSearchParams()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('permissao por perfil e abertura', () => {
  it('sem login: vai para o login e nao pesquisa nada', async () => {
    const servidor = servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<PesquisaPage />)
    expect(screen.getByText('Carregando...')).toBeTruthy()
    await waitFor(() => expect(nav.roteador.push).toHaveBeenCalledWith('/login'))
    expect(servidor.pedidos.map((p) => p.caminho)).toEqual(['/auth/me'])
  })

  it.each(['estudante', 'professor', 'curador', 'administrador'])('%s: entra, ve o total disponivel e o convite para filtrar', async (perfil) => {
    await abrir(rotasPadrao({ 'GET /auth/me': { corpo: { ...ESTUDANTE, perfil } } }))
    expect(nav.roteador.push).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByText(/imagens disponíveis no total/).textContent).toMatch(/\b42 imagens disponíveis no total\./))
    expect(screen.getByText('Use os filtros acima para buscar imagens')).toBeTruthy()
    expect(screen.getByRole('search', { name: 'Busca avançada' })).toBeTruthy()
  })

  it('sem o total e sem o vocabulario (servidor falhou) a tela continua funcionando', async () => {
    const servidor = await abrir(rotasPadrao({ 'GET /search/counts': 'SEM_CONEXAO', 'GET /vocabulario': { status: 500 } }))
    expect(screen.queryByText(/disponíveis no total/)).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: /Pesquisar/ }))
    expect(await screen.findByText(/^3 imagens encontradas/)).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho.startsWith('/search?'))).toBe(true)
  })
})

describe('filtros e pesquisa', () => {
  it('Fase 3b: o rotulo "Erro técnico" esta ligado a caixa de busca do filtro', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    const campo = screen.getByLabelText('Erro técnico')
    expect(campo).toBe(screen.getByRole('combobox', { name: 'Erro técnico' }))
    await usuario.type(campo, 'sub')
    await usuario.click(await screen.findByRole('option', { name: /Subexposição/ }))
    expect(screen.getByRole('button', { name: '✕ Subexposição' })).toBeTruthy()
  })

  it('filtros escolhidos viram o endereco da pesquisa e o resumo "Pesquisando por"', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    await usuario.click(within(screen.getByRole('toolbar', { name: 'Sexo' })).getByRole('button', { name: 'Feminino' }))
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de exame' }), 'Panorâmica')
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Qualidade técnica' }), 'Boa')
    await usuario.type(screen.getByRole('spinbutton', { name: 'Idade mín.' }), '18')
    await usuario.type(screen.getByRole('spinbutton', { name: 'Idade máx.' }), '60')
    const dentes = screen.getByRole('toolbar', { name: 'Dentes ou grupos de dentes (FDI)' })
    await usuario.click(within(dentes).getByRole('button', { name: '36' }))
    await usuario.click(within(dentes).getByRole('button', { name: '46' }))
    await usuario.click(screen.getByRole('radio', { name: 'Todos' }))
    expect(screen.getByText('Pesquisando por:')).toBeTruthy()
    expect(screen.getByText('Tipo de exame: Panorâmica')).toBeTruthy()
    expect(screen.getByText('Dentes 36, 46')).toBeTruthy()
    expect(screen.getByText('(Todos)')).toBeTruthy()

    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    expect(await screen.findByText(/^3 imagens encontradas/)).toBeTruthy()
    const p = ultimaPesquisa(servidor)
    expect(Object.fromEntries([...p.keys()].map((k) => [k, p.getAll(k).join(',')]))).toEqual({
      tipo_radiografia: 'panoramica',
      genero: 'feminino',
      qualidade_tecnica: 'boa',
      idade_min: '18',
      idade_max: '60',
      dentes: '36,46',
      modo_dentes: 'todos',
      limit: '200',
    })
    // a busca se recolhe para dar espaco as imagens
    expect(screen.queryByRole('search')).toBeNull()
    expect(screen.getByText('6 filtros em uso')).toBeTruthy()
  })

  it('15/12 (Etapa 3): no modo resultados, o "x" do chip remove o filtro e refaz a busca', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de exame' }), 'Panorâmica')
    await usuario.click(within(screen.getByRole('toolbar', { name: 'Sexo' })).getByRole('button', { name: 'Feminino' }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    // o chip do tipo aparece no modo resultados, com o "x" para remover
    const remover = await screen.findByRole('button', { name: 'Remover filtro Tipo de exame: Panorâmica' })
    await usuario.click(remover)
    // a busca foi refeita SEM o tipo, mantendo o genero
    await waitFor(() => {
      const p = ultimaPesquisa(servidor)
      expect(p.get('tipo_radiografia')).toBeNull()
      expect(p.get('genero')).toBe('feminino')
    })
  })

  it('15/12 (Etapa 3): escolher o genero pula o foco para o proximo campo (Idade)', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    await usuario.click(within(screen.getByRole('toolbar', { name: 'Sexo' })).getByRole('button', { name: 'Feminino' }))
    // o foco pulou para a proxima caixa do grupo "Paciente" (Idade minima)
    expect(document.activeElement).toBe(screen.getByRole('spinbutton', { name: 'Idade mín.' }))
  })

  it('15/12 (Etapa 3): o campo "Buscar por termos" ja vem focado ao abrir a tela', async () => {
    await abrir(rotasPadrao())
    // o foco vem num efeito que roda logo DEPOIS de o titulo aparecer; com o
    // computador ocupado, conferir sem esperar falhava de vez em quando (RDX-020)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Buscar por termos' })))
  })

  it('23/11: denticao, situacao do dente e estrutura fora dos dentes viram filtros da pesquisa', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Dentição' }), 'Mista')
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Situação do dente' }), 'Implante')
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Estrutura fora dos dentes' }), 'Ateroma carotídeo')
    expect(screen.getByText('Dentição: Mista')).toBeTruthy()
    expect(screen.getByText('Situação do dente: Implante')).toBeTruthy()
    expect(screen.getByText('Fora dos dentes: Ateroma carotídeo')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    const p = ultimaPesquisa(servidor)
    expect([p.get('denticao'), p.get('situacao_dente'), p.get('estrutura')]).toEqual(['mista', 'implante', 'ateroma_carotideo'])
  })

  it('30/11 (VTRI): com uma regiao escolhida, "Só regiões confirmadas pelo curador" vai na pesquisa', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    // so aparece depois de escolher a regiao
    expect(screen.queryByRole('checkbox', { name: 'Só regiões confirmadas pelo curador' })).toBeNull()
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Região anatômica' }), 'Região periapical')
    await usuario.click(screen.getByRole('checkbox', { name: 'Só regiões confirmadas pelo curador' }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    const p = ultimaPesquisa(servidor)
    expect([p.get('regiao_anatomica'), p.get('regiao_confirmada')]).toEqual(['regiao_periapical', 'true'])
  })

  it('23/11: "Decíduos" mostra os dentes 51-85 no odontograma da pesquisa', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    const dentes = screen.getByRole('toolbar', { name: 'Dentes ou grupos de dentes (FDI)' })
    expect(within(dentes).queryByRole('button', { name: '55' })).toBeNull()
    await usuario.click(within(dentes).getByRole('button', { name: 'Decíduos (51–85)' }))
    await usuario.click(within(dentes).getByRole('button', { name: '55' }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    expect(ultimaPesquisa(servidor).getAll('dentes')).toEqual(['55'])
  })

  it('um dente so: nao pergunta "qualquer um / todos" nem manda o modo', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    await usuario.click(within(screen.getByRole('toolbar', { name: 'Dentes ou grupos de dentes (FDI)' })).getByRole('button', { name: '11' }))
    expect(screen.queryByRole('radio', { name: 'Todos' })).toBeNull()
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    expect(ultimaPesquisa(servidor).getAll('dentes')).toEqual(['11'])
    expect(ultimaPesquisa(servidor).has('modo_dentes')).toBe(false)
  })

  it('busca por termos: sugere pelo comeco da palavra (inclusive sinonimo do vocabulario) e envia o termo', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    const campo = screen.getByRole('combobox', { name: 'Buscar por termos' })
    await usuario.type(campo, 'pedra pul')
    const opcao = await screen.findByRole('option', { name: /Nódulo pulpar/ })
    await usuario.click(opcao)
    expect(screen.getByText('Termos: Nódulo pulpar')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    expect(ultimaPesquisa(servidor).getAll('termos')).toEqual(['vocab:5'])
  })

  it('"Limpar filtros" zera tudo e a pesquisa vai sem filtro', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao())
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Tipo de exame' }), 'Oclusal')
    await usuario.click(within(screen.getByRole('toolbar', { name: 'Dentes ou grupos de dentes (FDI)' })).getByRole('button', { name: '21' }))
    await usuario.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(screen.queryByText('Pesquisando por:')).toBeNull()
    expect((screen.getByRole('combobox', { name: 'Tipo de exame' }) as HTMLSelectElement).value).toBe('')
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    expect([...ultimaPesquisa(servidor).keys()]).toEqual(['limit'])
  })

  it('setas ← → trocam a opcao de uma lista da busca (teclado)', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    const tipo = screen.getByRole('combobox', { name: 'Tipo de exame' }) as HTMLSelectElement
    tipo.focus()
    await usuario.keyboard('{ArrowRight}')
    expect(tipo.value).toBe('periapical')
    await usuario.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(tipo.value).toBe('tomografia') // volta pelo fim da lista
  })

  it('nenhum resultado: avisa; "Voltar a busca avancada" mostra os filtros de novo', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao({ [PESQUISA]: { corpo: { itens: [], total: 0 } } }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    expect(await screen.findByText('Nenhuma imagem encontrada com esses filtros')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Ir para busca avançada' }))
    expect(screen.getByRole('search', { name: 'Busca avançada' })).toBeTruthy()
  })

  it('com resultados: conta, mostra a grade e avisa quando so as primeiras vieram', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao({ [PESQUISA]: { corpo: { itens: ACHADOS, total: 250 } } }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    expect((await screen.findByText(/^250 imagens encontradas/)).textContent).toContain('(mostrando as primeiras 3)')
    // 15/12/2026 (erro #7): cada miniatura virou um botao que abre o visualizador
    expect(screen.getAllByRole('button', { name: /^Abrir imagem/ }).length).toBeGreaterThanOrEqual(3)
    expect(screen.getByAltText('Ficha 13 de teste.')).toBeTruthy()
  })
})

describe('erros da pesquisa', () => {
  it('servidor ocupado (503): a tela repete sozinha 2 vezes, avisa e oferece "Tentar de novo"', async () => {
    const usuario = userEvent.setup()
    let vezes = 0
    const servidor = await abrir(rotasPadrao({ [PESQUISA]: () => (++vezes <= 3 ? { status: 503, corpo: {} } : { corpo: { itens: ACHADOS, total: 3 } }) }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    const alerta = await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(alerta.textContent).toContain('O servidor está ocupado ou reiniciando. Já tentamos de novo automaticamente.')
    expect(servidor.pedidos.filter((p) => p.caminho.startsWith('/search?'))).toHaveLength(3)
    await usuario.click(within(alerta).getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText(/^3 imagens encontradas/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  }, 10000)

  it('recusa com motivo (400): mostra o motivo, sem "Tentar de novo"', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao({ [PESQUISA]: { status: 400, corpo: { detail: 'Idade mínima maior que a máxima.' } } }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toBe('Idade mínima maior que a máxima.')
    expect(within(alerta).queryByRole('button')).toBeNull()
  })

  it('sem conexao: avisa (depois de tentar 3 vezes) e oferece "Tentar de novo"', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao({ [PESQUISA]: 'SEM_CONEXAO' }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    const alerta = await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(alerta.textContent).toContain('Sem conexão com o servidor. Verifique a internet e tente de novo.')
    expect(within(alerta).getByRole('button', { name: 'Tentar de novo' })).toBeTruthy()
  }, 10000)

  it('sessao expirada (401) na pesquisa: vai para o login', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao({ [PESQUISA]: { status: 401 } }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await waitFor(() => expect(nav.roteador.push).toHaveBeenCalledWith('/login'))
  })
})

describe('filtros vindos no endereco (links do Banco de imagens)', () => {
  it('?tipo_radiografia=...&termos=grupo:carie pesquisa sozinha com esses filtros', async () => {
    nav.endereco = new URLSearchParams('tipo_radiografia=interproximal&termos=grupo:carie&erros_tecnicos=corte_de_cone')
    const servidor = await abrir(rotasPadrao())
    expect(await screen.findByText(/^3 imagens encontradas/)).toBeTruthy()
    const p = ultimaPesquisa(servidor)
    expect(p.get('tipo_radiografia')).toBe('interproximal')
    expect(p.getAll('termos')).toEqual(['grupo:carie'])
    expect(p.getAll('erros_tecnicos')).toEqual(['corte_de_cone'])
  })

  it('parametros antigos (achado_principal, achado, termo_id, texto) viram termos', async () => {
    nav.endereco = new URLSearchParams('achado_principal=carie&achado=nodulo_pulpar&termo_id=5&texto=furca&termos=invalido:x')
    const servidor = await abrir(rotasPadrao())
    await screen.findByText(/^3 imagens encontradas/)
    expect(ultimaPesquisa(servidor).getAll('termos')).toEqual(['grupo:carie', 'achado:nodulo_pulpar', 'vocab:5', 'texto:furca'])
  })
})

describe('resultados: selecao e acoes', () => {
  async function pesquisarTudo(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
  }

  it('selecionar, "Selecionar todas", "+10", "Selecionar mais" e "Limpar selecao"', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    await pesquisarTudo(usuario)
    const caixas = () => screen.getAllByRole('checkbox', { name: /^Selecionar imagem #/ }) as HTMLInputElement[]
    const marcadas = () => caixas().flatMap((c, n) => (c.checked ? [n + 1] : []))
    await usuario.click(caixas()[1])
    expect(marcadas()).toEqual([2])
    await usuario.click(screen.getByRole('button', { name: 'Selecionar todas (3)' }))
    expect(marcadas()).toEqual([1, 2, 3])
    await usuario.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(marcadas()).toEqual([])
    const campo = screen.getByRole('spinbutton', { name: 'Selecionar mais' })
    await usuario.clear(campo)
    await usuario.type(campo, '2')
    await usuario.click(screen.getByRole('button', { name: 'Selecionar mais' }))
    expect(marcadas()).toEqual([1, 2])
    await usuario.click(screen.getByRole('button', { name: '+10' }))
    expect(marcadas()).toEqual([1, 2, 3])
    await usuario.click(caixas()[0])
    expect(marcadas()).toEqual([2, 3])
  })

  it('"Ver selecionadas" abre o visualizador com as escolhidas', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    await pesquisarTudo(usuario)
    await usuario.click(screen.getAllByRole('checkbox', { name: /^Selecionar imagem #/ })[2])
    await usuario.click(screen.getByRole('button', { name: /Ver 1 selecionada/ }))
    // 05/12/2026 (Documento Mestre 3): primeiro a nova tela de visualizacao;
    // "Trabalhar com a imagem" abre o visualizador completo e, fechando, volta
    expect(screen.getByRole('dialog', { name: 'Imagens selecionadas' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'visualizador em sequência' })).toBeNull()
    // 2D (entrada unica, 14/12): nao ha botao "Image Studio" nem visor completo
    // (tudo e inline); o visor completo so abre para tomografia. Esc fecha.
    expect(screen.queryByRole('button', { name: 'Image Studio' })).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'visualizador em sequência' })).toBeNull()
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Imagens selecionadas' })).toBeNull()
  })

  it('"Ver" com selecao so de tomografia/ressonancia abre direto a Estacao (visor completo), pulando a grade (14/12)', async () => {
    const usuario = userEvent.setup()
    const volumes = [
      resultado(21, { tipo_radiografia: 'tomografia', study_instance_uid: '1.2' }),
      resultado(22, { tipo_radiografia: 'ressonancia', study_instance_uid: '3.4' }),
    ]
    await abrir(rotasPadrao({ [PESQUISA]: { corpo: { itens: volumes, total: 2 } } }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^2 imagens encontradas/)
    await usuario.click(screen.getByRole('button', { name: 'Selecionar todas (2)' }))
    await usuario.click(screen.getByRole('button', { name: /Ver 2 selecionad/ }))
    // volumetricas (tomografia/RM): pula a grade e abre direto o visor completo,
    // que abre a Estacao sozinho; as setas entre estudos vem com >1 estudo.
    expect(screen.queryByRole('dialog', { name: 'Imagens selecionadas' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'visualizador em sequência' })).toBeTruthy()
    expect(screen.getByText(/desde 0/)).toBeTruthy()
  })

  it('"Salvar em Minhas imagens" salva as selecionadas e informa; falha parcial e avisada', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(rotasPadrao({
      'POST /saved-images/11': { status: 201, corpo: {} },
      'POST /saved-images/13': { status: 500, corpo: {} },
    }))
    await pesquisarTudo(usuario)
    const caixas = screen.getAllByRole('checkbox', { name: /^Selecionar imagem #/ })
    await usuario.click(caixas[0])
    await usuario.click(caixas[2])
    await usuario.click(screen.getByTitle(/Salva 2 imagens em Minhas imagens/))
    expect(await screen.findByText('1 imagem está em Minhas imagens.')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('1 imagem não pôde ser salva.')
    expect(servidor.alteracoes().map((p) => p.caminho).sort()).toEqual(['/saved-images/11', '/saved-images/13'])
  })

  it('icones do quadrado: marcacoes (so na que tem), "i" com a descricao e lupa', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    await pesquisarTudo(usuario)
    const marcacao = screen.getByTitle('Mostrar a marcação do curador na imagem')
    await usuario.click(marcacao)
    expect(marcacao.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /^Holofote/ })).toBeTruthy()
    await usuario.click(screen.getAllByRole('button', { name: 'Clique para abrir as informações da imagem' })[0])
    expect((await screen.findByRole('tooltip')).textContent).toContain('Ficha 11 de teste.')
    const [lupa] = screen.getAllByRole('button', { name: 'Passe o mouse para ampliar a imagem' })
    await usuario.hover(lupa)
    expect(lupa.getAttribute('aria-pressed')).toBe('true')
  })

  it('Documento Mestre 2.2/2.3 (05/12): "Resultados da busca"; acoes so com selecao; impressao em abas (Salvar como | Imprimir | Email)', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao({ 'GET /convites/meus': { corpo: { itens: [] } } }))
    await pesquisarTudo(usuario)
    expect(screen.getByRole('heading', { level: 1, name: /Resultados\s+da busca/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ir para busca avançada' }).getAttribute('title')).toBe('Ir para busca avançada')
    // antes de selecionar: nenhuma acao a vista
    expect(screen.queryByRole('button', { name: /^Imprimir$/ })).toBeNull()
    const [primeira] = screen.getAllByRole('checkbox', { name: /^Selecionar imagem/ })
    await usuario.click(primeira)
    const barra = document.querySelector('[data-acoes-selecao]') as HTMLElement
    expect(barra).toBeTruthy()
    expect(within(barra).getByRole('button', { name: /Salvar em Minhas imagens/ }).getAttribute('title')).toMatch(/Minhas imagens/)
    expect(within(barra).getByRole('button', { name: /^Compartilhar$/ }).getAttribute('title')).toMatch(/convidar/)
    // nao existe mais o menu "Salvar"; o botao de impressao chama-se "Imprimir"
    expect(within(barra).queryByRole('button', { name: /^Salvar$/ })).toBeNull()
    // "Imprimir" abre direto a prancha com as abas Salvar como | Imprimir | Enviar por email
    await usuario.click(within(barra).getByRole('button', { name: /^Imprimir$/ }))
    const prancha = screen.getByRole('dialog', { name: 'Prancha com informações' })
    expect(within(prancha).getByRole('tab', { name: 'Salvar como' })).toBeTruthy()
    expect(within(prancha).getByRole('tab', { name: 'Imprimir' })).toBeTruthy()
    expect(within(prancha).getByRole('tab', { name: 'Enviar por email' })).toBeTruthy()
    // aba Salvar como (padrao): tem o ZIP
    expect(within(prancha).getByRole('button', { name: /ZIP/ })).toBeTruthy()
    // aba Imprimir: tem o botao imprimir, sem ZIP
    await usuario.click(within(prancha).getByRole('tab', { name: 'Imprimir' }))
    expect(within(prancha).getByRole('button', { name: /Imprimir/ })).toBeTruthy()
    expect(within(prancha).queryByRole('button', { name: /ZIP/ })).toBeNull()
    // aba Enviar por email: sem ZIP
    await usuario.click(within(prancha).getByRole('tab', { name: 'Enviar por email' }))
    expect(within(prancha).queryByRole('button', { name: /ZIP/ })).toBeNull()
    await usuario.click(within(prancha).getByRole('button', { name: 'Fechar' }))
    // Compartilhar: pessoas e grupos + convite para quem nao tem cadastro
    await usuario.click(within(barra).getByRole('button', { name: /^Compartilhar$/ }))
    const painel = screen.getByRole('dialog', { name: 'Compartilhar' })
    expect(painel.textContent).toMatch(/Compartilhar 1 imagem/)
    expect(within(painel).getByRole('button', { name: 'Gerar link de convite' })).toBeTruthy()
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Compartilhar' })).toBeNull()
  })

  it('pedido do video (22/11): clicar no + deixa a imagem ampliada mesmo tirando o mouse; outro clique volta', async () => {
    const usuario = userEvent.setup()
    await abrir(rotasPadrao())
    await pesquisarTudo(usuario)
    const [lupa] = screen.getAllByRole('button', { name: 'Passe o mouse para ampliar a imagem' })
    await usuario.click(lupa) // o mouse passa por cima e clica
    expect(lupa.getAttribute('aria-pressed')).toBe('true')
    const cartao = lupa.closest('[data-cartao-imagem]') as HTMLElement
    await usuario.unhover(cartao)
    expect(lupa.getAttribute('aria-pressed')).toBe('true') // continua ampliada
    await usuario.click(lupa)
    expect(lupa.getAttribute('aria-pressed')).toBe('false')
  })
})

// RDX-321: a barra crescia ao marcar a primeira imagem, a lista descia, e o clique seguinte abria os detalhes
it('sem imagem marcada, o lugar das acoes fica guardado, sem aparecer nem receber o foco', async () => {
  const usuario = userEvent.setup()
  await abrir(rotasPadrao())
  await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
  await screen.findByText(/^3 imagens encontradas/)
  const acoes = document.querySelector<HTMLElement>('[data-acoes-selecao]')!
  expect(acoes.parentElement!.style.visibility).toBe('hidden')
  for (const nome of [/Ver 1 /, /Limpar seleção/]) expect(screen.queryByRole('button', { name: nome })).toBeNull()
  await usuario.click(screen.getAllByRole('checkbox', { name: /Selecionar imagem/ })[0])
  expect(document.querySelector('[data-acoes-selecao]')).toBe(acoes) // o mesmo bloco, agora a vista
  expect(acoes.parentElement!.style.visibility).toBe('')
  expect(screen.getByRole('button', { name: /Ver 1 / })).toBeTruthy()
})

// RDX-321: "Voltar para pesquisa", nos Detalhes da imagem
describe('voltar dos Detalhes', () => {
  let resposta: { status?: number; corpo: unknown }
  async function reabrir() {
    montarTela(<PesquisaPage />)
    await screen.findByRole('heading', { level: 1, name: /Pesquisa\s+avançada|Resultados\s+da busca/ })
  }
  async function abrirDetalhes(usuario: ReturnType<typeof userEvent.setup>) {
    // um servidor so: servidorFalso() novo e "pagina nova" e esquece a sessao e a pesquisa
    resposta = { corpo: { itens: ACHADOS, total: 3 } }
    const servidor = await abrir(rotasPadrao({ [PESQUISA]: () => resposta }))
    await usuario.click(screen.getByRole('button', { name: /Pesquisar/ }))
    await screen.findByText(/^3 imagens encontradas/)
    for (const k of [0, 2]) await usuario.click(screen.getAllByRole('checkbox', { name: /Selecionar imagem/ })[k])
    await usuario.click(document.querySelector<HTMLElement>('[data-curation="12"] [role="button"], [data-curation="12"][role="button"]')!)
    expect(nav.roteador.push).toHaveBeenLastCalledWith('/visualizar/12')
    cleanup()
    return servidor
  }
  const marcadas = () => screen.getAllByRole('checkbox', { name: /Selecionar imagem/ }).map((c) => (c as HTMLInputElement).checked)

  it('devolve a pesquisa, mesmo sem filtro, com a selecao; a que saiu do acervo nao volta marcada', async () => {
    const servidor = await abrirDetalhes(userEvent.setup())
    pedirVoltaDaPesquisa(12)
    resposta = { corpo: { itens: ACHADOS.slice(1), total: 2 } }
    await reabrir()
    await screen.findByText(/^2 imagens encontradas/)
    expect(servidor.pedidos.filter((p) => p.caminho.startsWith('/search?'))).toHaveLength(2) // pedida de novo ao servidor
    expect(marcadas()).toEqual([false, true])
  })

  it('RDX-340: pelo voltar do navegador tambem; e a troca de conta apaga', async () => {
    const aqui = window.location.href
    const voltou = (para: string) => { window.history.replaceState(null, '', para); window.dispatchEvent(new PopStateEvent('popstate')) }
    await abrirDetalhes(userEvent.setup())
    anotarVista(13)
    voltou('/banco-imagens') // voltou a outra tela: nao e a pesquisa
    await reabrir()
    expect(await screen.findByText('Use os filtros acima para buscar imagens')).toBeTruthy()
    cleanup()
    await abrirDetalhes(userEvent.setup())
    voltou('/pesquisa')
    await reabrir()
    await screen.findByText(/^3 imagens encontradas/)
    expect(marcadas()).toEqual([true, false, true])
    // a selecao mudou depois da volta: a proxima volta traz a de agora
    for (const k of [0, 1]) await userEvent.click(screen.getAllByRole('checkbox', { name: /Selecionar imagem/ })[k])
    expect(marcadas()).toEqual([false, true, true])
    cleanup()
    voltou('/pesquisa')
    await reabrir()
    await screen.findByText(/^3 imagens encontradas/)
    expect(marcadas()).toEqual([false, true, true])
    cleanup()
    await abrirDetalhes(userEvent.setup())
    esquecerSessao()
    voltou('/pesquisa')
    await reabrir()
    expect(await screen.findByText('Use os filtros acima para buscar imagens')).toBeTruthy()
    window.history.replaceState(null, '', aqui)
  })

  it('por outro caminho (o menu), a Pesquisa comeca do zero', async () => {
    await abrirDetalhes(userEvent.setup())
    await reabrir()
    expect(await screen.findByText('Use os filtros acima para buscar imagens')).toBeTruthy()
    // e a volta vale uma vez so
    pedirVoltaDaPesquisa(12)
    cleanup()
    await reabrir()
    expect(await screen.findByText('Use os filtros acima para buscar imagens')).toBeTruthy()
  })

  it('outra pessoa entra na mesma aba (sem recarregar): a pesquisa da anterior nao aparece', async () => {
    await abrirDetalhes(userEvent.setup())
    esquecerSessao() // o que a tela de entrada faz
    pedirVoltaDaPesquisa(12)
    await reabrir()
    expect(await screen.findByText('Use os filtros acima para buscar imagens')).toBeTruthy()
  })

  it('o servidor falhou na volta: "Tentar de novo" ainda devolve a selecao', async () => {
    const usuario = userEvent.setup()
    await abrirDetalhes(usuario)
    pedirVoltaDaPesquisa(12)
    resposta = { status: 503, corpo: {} }
    await reabrir()
    const alerta = await screen.findByRole('alert', {}, { timeout: 5000 })
    resposta = { corpo: { itens: ACHADOS, total: 3 } }
    await usuario.click(within(alerta).getByRole('button', { name: 'Tentar de novo' }))
    await screen.findByText(/^3 imagens encontradas/)
    expect(marcadas()).toEqual([true, false, true])
  }, 10000)

  it('depois de andar por "Proxima", a lista volta na ultima imagem vista', async () => {
    await abrirDetalhes(userEvent.setup())
    pedirVoltaDaPesquisa(13)
    const fora = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 5000, bottom: 5100, left: 0, right: 0, width: 100, height: 100, x: 0, y: 5000 } as DOMRect)
    const rolar = vi.mocked(Element.prototype.scrollIntoView)
    rolar.mockClear()
    await reabrir()
    await screen.findByText(/^3 imagens encontradas/)
    await waitFor(() => expect(rolar).toHaveBeenCalled())
    expect((rolar.mock.contexts[0] as HTMLElement).dataset.curation).toBe('13')
    fora.mockRestore()
  })
})
