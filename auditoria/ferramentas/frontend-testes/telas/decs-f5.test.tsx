// @vitest-environment jsdom
//
// DeCS 2026 - FASE F5 (telas, 07/12/2026). Dados INVENTADOS (codigos D9xxxxx).
// 1) imagem aberta: o "?" do achado mostra o termo do DeCS (codigo, nomes
//    nos outros idiomas, definicao oficial, credito e aviso de ensino);
// 2) busca: sugestoes achadas pelo DeCS em outro idioma e a caixa "Por que
//    estas imagens apareceram";
// 3) curadoria das ligacoes: lista com contagens, escolher, corrigir nome,
//    validar (PUT do nome + POST da decisao) e rejeitar;
// 4) Terminologias: edicao, licenca, conteudo por idioma e historico.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TextoDefinicao, useDefinicaoAchado } from '../../../../frontend/src/components/visualizador/DefinicaoAchado'
import ExplicacaoBuscaDecs from '../../../../frontend/src/components/pesquisa/ExplicacaoBuscaDecs'
import BuscaTermos from '../../../../frontend/src/components/pesquisa/BuscaTermos'
import type { TermoBusca } from '../../../../frontend/src/lib/catalogoTermos'
import LigacoesDecsPage from '../../../../frontend/src/app/vocabulario/ligacoes/page'
import TerminologiasPage from '../../../../frontend/src/app/integracoes/terminologias/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/vocabulario/ligacoes' }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))

// Idioma da interface (next-intl). O teste controla `idiomaTela.atual`; padrao
// "pt" (igual ao montarTela). Mantem useTranslations real (mensagens pt.json),
// so troca useLocale - e assim verifica que a tela usa o idioma escolhido.
const idiomaTela = vi.hoisted(() => ({ atual: 'pt' }))
vi.mock('next-intl', async (importarReal) => {
  const real = await importarReal<typeof import('next-intl')>()
  return { ...real, useLocale: () => idiomaTela.atual }
})

const sessao = (perfil: string) => ({ id: 1, nome: 'Pessoa Teste', email: 'pessoa@exemplo.test', perfil, foto_perfil_url: null })
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  idiomaTela.atual = 'pt'
})

// ---------------------------------------------------------------- 1) "?"
let alternarRef: ReturnType<typeof useDefinicaoAchado>['alternar'] = async () => {}
function TelaDefinicao() {
  const { abertas, alternar } = useDefinicaoAchado()
  alternarRef = alternar
  return abertas.m1 ? <TextoDefinicao achado="Lesão X" resultado={abertas.m1} /> : null
}
const DECS = {
  termo: 'Lesão Fictícia', descritor: 'D900001', tipo: 'exactMatch', situacao: 'a_conferir',
  nomes: [{ idioma: 'en', nome: 'Fictional Lesion', situacao: 'a_conferir' }, { idioma: 'fr', nome: 'Lésion fictive', situacao: 'validado' }],
  definicao: 'Definição inventada do DeCS.', definicao_idioma: 'pt', fonte: 'DeCS 2026', detentor: 'BIREME/OPAS/OMS',
  licenca: 'BIR-DIR-317/26', url_fonte: 'https://decs.bvsalud.org', url_mesh: 'https://meshb.nlm.nih.gov/record/ui?ui=D900001',
}

describe('imagem aberta: termo do DeCS no "?"', () => {
  it('mostra codigo, nomes, definicao do DeCS (no lugar da do Vocabulario), credito e aviso', async () => {
    const servidor = servidorFalso({
      'GET /descritores/ficha?texto=Les%C3%A3o%20X': { status: 404 },
      'GET /vocabulario/definicao?texto=Les%C3%A3o%20X&idioma=pt': {
        corpo: { termo: 'Lesão X', definicao: 'Definição antiga em inglês.', fonte: 'MeSH', idioma_definicao: 'en', origem: 'antiga' },
      },
      'GET /vocabulario/descritor-do-achado?texto=Les%C3%A3o%20X&idioma=pt': { corpo: DECS },
    })
    montarTela(<TelaDefinicao />)
    await act(async () => alternarRef('m1', 'Lesão X'))
    const bloco = await screen.findByText('Lesão Fictícia')
    const secao = bloco.closest('[data-teste="termo-decs"]') as HTMLElement
    expect(within(secao).getByText('D900001')).toBeTruthy()
    expect(within(secao).getByText('ligação a conferir')).toBeTruthy()
    expect(within(secao).getByText('Inglês')).toBeTruthy()
    expect(within(secao).getByText('Fictional Lesion')).toBeTruthy()
    expect(within(secao).getByText('Lésion fictive').getAttribute('lang')).toBe('fr')
    expect(within(secao).getByText('Definição inventada do DeCS.')).toBeTruthy()
    expect(screen.queryByText('Definição antiga em inglês.')).toBeNull()
    expect(within(secao).getByText(/Fonte: DeCS 2026 – BIREME\/OPAS\/OMS/)).toBeTruthy()
    expect(within(secao).getByRole('link', { name: 'Ver no MeSH (NLM)' }).getAttribute('href')).toBe(DECS.url_mesh)
    expect(within(secao).getByText('Material de ensino. Não é laudo nem diagnóstico.')).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho.startsWith('/vocabulario/descritor-do-achado'))).toBe(true)
  })

  it('07/12/2026: definicao da equipe no idioma do site vem antes da do DeCS', async () => {
    servidorFalso({
      'GET /descritores/ficha?texto=Les%C3%A3o%20X': { status: 404 },
      'GET /vocabulario/definicao?texto=Les%C3%A3o%20X&idioma=pt': {
        corpo: { termo: 'Lesão X', definicao: 'Texto da equipe em português.', fonte: 'Curadoria', idioma_definicao: 'pt', origem: 'equipe' },
      },
      'GET /vocabulario/descritor-do-achado?texto=Les%C3%A3o%20X&idioma=pt': { corpo: DECS },
    })
    montarTela(<TelaDefinicao />)
    await act(async () => alternarRef('m1', 'Lesão X'))
    expect(await screen.findByText('Texto da equipe em português.')).toBeTruthy()
    // o DeCS continua com codigo e nomes, mas sem repetir a definicao
    const secao = (await screen.findByText('Lesão Fictícia')).closest('[data-teste="termo-decs"]') as HTMLElement
    expect(within(secao).queryByText('Definição inventada do DeCS.')).toBeNull()
  })

  it('sem ligacao ao DeCS (404): tudo como antes', async () => {
    servidorFalso({
      'GET /descritores/ficha?texto=Les%C3%A3o%20X': { status: 404 },
      'GET /vocabulario/definicao?texto=Les%C3%A3o%20X&idioma=pt': { corpo: { termo: 'Lesão X', definicao: 'Definição do vocabulário.', fonte: null } },
    })
    montarTela(<TelaDefinicao />)
    await act(async () => alternarRef('m1', 'Lesão X'))
    expect(await screen.findByText('Definição do vocabulário.')).toBeTruthy()
    expect(document.querySelector('[data-teste="termo-decs"]')).toBeNull()
  })
})

// ---------------------------------------------------------------- 2) busca
describe('busca do estudante com o DeCS', () => {
  it('a caixa "Por que estas imagens apareceram" conta o caminho e avisa a ligacao a conferir', () => {
    montarTela(
      <ExplicacaoBuscaDecs
        explicacoes={[
          {
            consulta: 'fictional lesion',
            pelo_decs: [
              { descritor: 'D900001', via: 'termo_decs', idioma: 'en', texto: 'Fictional Lesion', relacao: 'nome_preferido', termo_id: 5, termo: 'Lesão Fictícia', tipo_ligacao: 'exactMatch', situacao_ligacao: 'a_conferir' },
              { descritor: 'D900002', via: 'codigo', idioma: null, texto: null, relacao: 'codigo', termo_id: 6, termo: 'Sinal Fictício', tipo_ligacao: 'closeMatch', situacao_ligacao: 'validado' },
            ],
          },
        ]}
      />,
    )
    const caixa = screen.getByRole('region', { name: 'Por que estas imagens apareceram' })
    const itens = within(caixa).getAllByRole('listitem').map((li) => li.textContent)
    expect(itens[0]).toBe(
      'Você buscou “Fictional Lesion” (inglês). No DeCS isso é o nome oficial de D900001, que no Rádix é o termo Lesão Fictícia.Ligação ainda a conferir pela curadoria',
    )
    expect(itens[1]).toBe('Você buscou o código D900002 do DeCS, que no Rádix é o termo Sinal Fictício.')
    expect(within(caixa).getByText(/DeCS – BIREME\/OPAS\/OMS/)).toBeTruthy()
  })

  it('a caixa de termos sugere pelo DeCS e manda o idioma do site para filtrar (pt)', async () => {
    // 08/12/2026: a Pesquisa avancada passa a pedir so os termos do idioma da
    // tela. Com o site em portugues, a chamada leva idioma=pt.
    const servidor = servidorFalso({
      'GET /vocabulario/sugestoes-multilingue?q=fictio&idioma=pt': {
        corpo: { sugestoes: [{ termo_id: 5, termo: 'Lesão Fictícia', token: 'vocab:5', descritor: 'D900001', texto_digitado_bateu_com: 'Lesão Fictícia', idioma: 'pt', situacao_ligacao: 'validado' }] },
      },
    })
    let escolhidos: TermoBusca[] = []
    function Caixa() {
      const [sel, setSel] = useState<TermoBusca[]>([])
      escolhidos = sel
      return <BuscaTermos catalogo={[]} selecionados={sel} onChange={setSel} multilingue rotuloCampo="Termos" placeholder="Digite" />
    }
    montarTela(<Caixa />)
    await userEvent.type(screen.getByRole('combobox'), 'fictio')
    const opcao = await screen.findByText('encontrado por “Lesão Fictícia” · português')
    expect(screen.getByText('Lesão Fictícia')).toBeTruthy()
    await userEvent.click(opcao)
    expect(escolhidos).toEqual([{ tipo: 'vocab', valor: '5', rotulo: 'Lesão Fictícia' }])
    const pedido = servidor.pedidos.find((p) => p.caminho.startsWith('/vocabulario/sugestoes-multilingue'))
    expect(pedido?.caminho).toContain('idioma=pt')
    expect(servidor.pedidos.filter((p) => p.caminho.startsWith('/vocabulario/sugestoes-multilingue')).length).toBe(1)
  })

  it('com o site em inglês, pede as sugestões só em inglês (idioma=en)', async () => {
    // prova que o filtro segue o idioma da interface, nao um valor fixo
    idiomaTela.atual = 'en'
    const servidor = servidorFalso({
      'GET /vocabulario/sugestoes-multilingue?q=fictio&idioma=en': {
        corpo: { sugestoes: [{ termo_id: 5, termo: 'Fictional Lesion', token: 'vocab:5', descritor: 'D900001', texto_digitado_bateu_com: 'Fictional Lesion', idioma: 'en', situacao_ligacao: 'validado' }] },
      },
    })
    montarTela(<BuscaTermos catalogo={[]} selecionados={[]} onChange={() => {}} multilingue rotuloCampo="Termos" placeholder="Digite" />)
    await userEvent.type(screen.getByRole('combobox'), 'fictio')
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho.startsWith('/vocabulario/sugestoes-multilingue'))).toBe(true))
    const pedido = servidor.pedidos.find((p) => p.caminho.startsWith('/vocabulario/sugestoes-multilingue'))
    expect(pedido?.caminho).toContain('idioma=en')
    expect(pedido?.caminho).not.toContain('idioma=pt')
  })

  it('sem a opcao multilingue (curadoria) nada vai ao servidor', async () => {
    const servidor = servidorFalso({})
    montarTela(<BuscaTermos catalogo={[]} selecionados={[]} onChange={() => {}} rotuloCampo="Termos" placeholder="Digite" />)
    await userEvent.type(screen.getByRole('combobox'), 'fictio')
    await new Promise((r) => setTimeout(r, 300))
    expect(servidor.pedidos.length).toBe(0)
  })
})

// ---------------------------------------------------------------- 3) curadoria
const LIGACAO = {
  id: 11, termo_id: 5, termo: 'Panorâmica F', descritor: 'D900010', nome_oficial: { pt: 'Radiografia Fictícia', en: 'Fictional X-ray' },
  tipo: 'closeMatch', situacao: 'a_conferir', justificativa: null, decidido_por: null, decidido_em: null,
  rotulos: [
    { id: 101, idioma: 'pt', rotulo: 'Panorâmica F', origem: 'radix', situacao: 'a_conferir' },
    { id: 102, idioma: 'en', rotulo: 'Fictional X-ray', origem: 'decs', situacao: 'a_conferir' },
    { id: 103, idioma: 'fr', rotulo: 'Radio fictive', origem: 'decs', situacao: 'a_conferir' },
  ],
  sinonimos: [
    { id: 1, sinonimo: 'panorâmica fictícia', idioma: 'pt' },
    { id: 2, sinonimo: 'fictional panoramic', idioma: 'en' },
  ],
}
function rotasLigacoes(perfil: string, extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: sessao(perfil) },
    'GET /vocabulario/ligacoes?*': {
      corpo: { edicao: 'DeCS 2026', total: 1, contagens: { a_conferir: 381, nome_diferente: 26, validado: 0, rejeitado: 0 }, itens: [LIGACAO] },
    },
    ...extra,
  }
}

describe('curadoria das ligacoes ao DeCS', () => {
  it('lista com contagens; validar corrige o nome mudado e grava a decisao com o tipo escolhido', async () => {
    const servidor = servidorFalso(
      rotasLigacoes('curador', {
        'PUT /vocabulario/rotulos/103': { corpo: { id: 103 } },
        'POST /vocabulario/ligacoes/11/decisao': { corpo: { id: 11, situacao: 'validado', tipo: 'exactMatch', rotulos_validados: 2 } },
      }),
    )
    montarTela(<LigacoesDecsPage />)
    expect(await screen.findByRole('heading', { name: 'Curadoria das ligações ao DeCS' })).toBeTruthy()
    expect((await screen.findByRole('tab', { name: 'A conferir · 381' })).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Nome diferente do DeCS · 26' })).toBeTruthy()
    // 07/12/2026: uma ligacao por vez, ja aberta; so os sinonimos em portugues
    expect(await screen.findByRole('heading', { level: 2, name: 'Panorâmica F' })).toBeTruthy()
    const painel = screen.getByRole('region', { name: 'Ligação selecionada' })
    expect(within(painel).getByText('1 de 1')).toBeTruthy()
    expect(within(painel).getByText('Nome oficial: Radiografia Fictícia')).toBeTruthy()
    const sinonimos = painel.querySelector('[data-teste="sinonimos-idioma"]') as HTMLElement
    expect(sinonimos.textContent).toBe('panorâmica fictícia')
    expect(servidor.pedidos.find((p) => p.caminho.startsWith('/vocabulario/ligacoes'))?.caminho).toContain('idioma=pt')
    await userEvent.click(within(painel).getByLabelText('Igual (mesmo assunto)'))
    // os nomes em outros idiomas ficam atras do globo
    expect(within(painel).queryByLabelText('Nome em Francês')).toBeNull()
    await userEvent.click(within(painel).getByRole('button', { name: 'Outros idiomas' }))
    expect(within(painel).getByText('Sinônimos: fictional panoramic')).toBeTruthy()
    const fr = within(painel).getByLabelText('Nome em francês')
    await userEvent.clear(fr)
    await userEvent.type(fr, 'Radiographie fictive')
    await userEvent.type(within(painel).getByLabelText('Justificativa (opcional)'), 'Mesmo assunto.')
    await userEvent.click(within(painel).getByRole('button', { name: 'Validar ligação e nomes' }))
    expect(await screen.findByText('Ligação de “Panorâmica F” validada.')).toBeTruthy()
    const put = servidor.pedidos.find((p) => p.metodo === 'PUT')
    expect(put).toEqual({ metodo: 'PUT', caminho: '/vocabulario/rotulos/103', corpo: { rotulo: 'Radiographie fictive', validar: true } })
    expect(servidor.pedidos.filter((p) => p.metodo === 'PUT').length).toBe(1) // o ingles nao mudou
    const post = servidor.pedidos.find((p) => p.metodo === 'POST')
    expect(post?.corpo).toEqual({ acao: 'validar', tipo: 'exactMatch', justificativa: 'Mesmo assunto.' })
  })

  it('rejeitar manda so a decisao; trocar o filtro pede a lista filtrada', async () => {
    const servidor = servidorFalso(
      rotasLigacoes('administrador', {
        'POST /vocabulario/ligacoes/11/decisao': { corpo: { id: 11, situacao: 'rejeitado', tipo: 'closeMatch', rotulos_validados: 0 } },
      }),
    )
    montarTela(<LigacoesDecsPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Rejeitar' }))
    expect(await screen.findByText('Ligação de “Panorâmica F” rejeitada: saiu da busca.')).toBeTruthy()
    expect(servidor.pedidos.find((p) => p.metodo === 'POST')?.corpo).toEqual({ acao: 'rejeitar' })
    expect(servidor.pedidos.some((p) => p.metodo === 'PUT')).toBe(false)
    await userEvent.click(screen.getByRole('tab', { name: 'Nome diferente do DeCS · 26' }))
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho.includes('filtro=nome_diferente'))).toBe(true))
  })

  it('setas passam uma por uma; no fim da pagina a seta pede a pagina seguinte; a caixa procura no servidor', async () => {
    const itens = (inicio: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...LIGACAO, id: 1000 + inicio + i, termo: `Termo ${String(inicio + i).padStart(2, '0')}` }))
    const servidor = servidorFalso(
      rotasLigacoes('curador', {
        'GET /vocabulario/ligacoes?*': (p) => {
          const busca = new URLSearchParams(p.caminho.split('?')[1])
          const skip = Number(busca.get('skip'))
          const q = busca.get('q')
          const lista = q ? itens(7, 1) : skip === 0 ? itens(0, 50) : itens(50, 2)
          return { corpo: { edicao: 'DeCS 2026', total: q ? 1 : 52, contagens: { a_conferir: 52 }, itens: lista } }
        },
      }),
    )
    montarTela(<LigacoesDecsPage />)
    expect(await screen.findByRole('heading', { level: 2, name: 'Termo 00' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Termo 01' })).toBeTruthy()
    expect(screen.getByText('2 de 52')).toBeTruthy()
    // vai ate a ultima da pagina e passa para a seguinte
    for (let i = 0; i < 48; i++) await userEvent.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Termo 49' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Termo 50' })).toBeTruthy()
    expect(screen.getByText('51 de 52')).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho.includes('skip=50'))).toBe(true)
    // a caixa procura (no servidor) um descritor especifico
    await userEvent.type(screen.getByRole('searchbox', { name: /Achar um descritor/ }), 'Termo 07{Enter}')
    expect(await screen.findByRole('heading', { level: 2, name: 'Termo 07' })).toBeTruthy()
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho.includes('q=Termo+07'))).toBe(true))
  })

  it('suporte so consulta; estudante vai para acesso negado', async () => {
    servidorFalso(rotasLigacoes('suporte'))
    montarTela(<LigacoesDecsPage />)
    expect(await screen.findByText('Seu perfil só pode consultar.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Validar ligação e nomes' })).toBeNull()
    cleanup()
    servidorFalso(rotasLigacoes('estudante'))
    montarTela(<LigacoesDecsPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/vocabulario/ligacoes'))
  })
})

// ---------------------------------------------------------------- 4) Terminologias
const FONTE = {
  edicao: {
    sigla: 'DeCS', nome: 'Descritores em Ciências da Saúde', detentor: 'BIREME/OPAS/OMS', versao: '2026', situacao: 'ativa',
    ativada_em: '2026-12-06T15:00:00Z', referencia_licenca: 'BIR-DIR-317/26', data_licenca: '2026-11-30', vencimento_licenca: null,
    aviso_copyright: 'DeCS 2026 – BIREME/OPAS/OMS. Aviso inventado.', url_oficial: 'https://decs.bvsalud.org',
  },
  conteudo: {
    descritores: 35034, termos: 740316,
    por_idioma: {
      pt: { registros: 35033, conceitos: 1, termos: 123556 },
      'es-ES': { registros: 34647, conceitos: 1, termos: 98705 },
      fr: { registros: 34779, conceitos: 1, termos: 132048 },
    },
  },
  importacoes: [{ id: 1, iniciada_em: '2026-12-06T14:00:00Z', concluida_em: '2026-12-06T14:30:00Z', executada_por: 'Luciano', situacao: 'concluida',
    arquivos: [{ idioma: 'pt', nome: 'vocab_por.xml', sha256: 'a'.repeat(64), registros: 35033 }] }],
  ligacoes: { a_conferir: 381, validado: 0, rejeitado: 0 },
}

describe('Terminologias (somente leitura)', () => {
  it('mostra edicao, licenca sem vencimento (aviso), conteudo por idioma e historico', async () => {
    servidorFalso({ 'GET /auth/me': { corpo: sessao('administrador') }, 'GET /vocabulario/fonte-oficial': { corpo: FONTE } })
    montarTela(<TerminologiasPage />)
    expect(await screen.findByRole('heading', { name: 'Terminologias' })).toBeTruthy()
    expect(screen.getByText('DeCS 2026')).toBeTruthy()
    expect(screen.getByText('BIR-DIR-317/26')).toBeTruthy()
    expect(screen.getByText('Vencimento ainda não registrado (3 anos após a assinatura).')).toBeTruthy()
    expect(screen.getByText('0 validadas · 381 a conferir · 0 rejeitadas')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Abrir a curadoria das ligações' }).getAttribute('href')).toBe('/vocabulario/ligacoes')
    const linhas = screen.getAllByRole('row').map((r) => r.textContent)
    expect(linhas).toContain('Português35.033123.556telas e busca')
    expect(linhas).toContain('Espanhol (Espanha)34.64798.705só busca')
    expect(screen.getByText('35.034 descritores · 740.316 termos')).toBeTruthy()
    expect(screen.getByText(/Nenhuma tela exporta o vocabulário/)).toBeTruthy()
  })

  it('sem edicao ativa: avisa; estudante vai para acesso negado', async () => {
    servidorFalso({ 'GET /auth/me': { corpo: sessao('curador') }, 'GET /vocabulario/fonte-oficial': { corpo: { edicao: null } } })
    montarTela(<TerminologiasPage />)
    expect(await screen.findByText('Nenhuma edição do DeCS está ativa.')).toBeTruthy()
    cleanup()
    servidorFalso({ 'GET /auth/me': { corpo: sessao('estudante') } })
    montarTela(<TerminologiasPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/integracoes/terminologias'))
  })
})
