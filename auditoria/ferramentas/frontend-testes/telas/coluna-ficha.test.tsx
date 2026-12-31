// @vitest-environment jsdom
//
// COMPONENTE "Coluna da ficha" da Curadoria (Fase 2, 13/11/2026):
// frontend/src/components/curadoria/ColunaFichaCuradoria.tsx e as partes de
// verdade que ele monta: PainelDadosSobrepostos (dados da imagem),
// PainelAchadosFicha (achado de cada marcacao) e PainelErrosTecnicosFicha.
// Confere o HOLOFOTE (o item aceso anda com Tab/↑/↓, ←/→ trocam a opcao,
// Enter confirma), os cliques e o que vai para a ficha.
// Fica de fora: "Informacoes adicionais"/anexos (envio de arquivos - outro componente).
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import mensagensEn from '../../../../frontend/messages/en.json'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ColunaFichaCuradoria from '../../../../frontend/src/components/curadoria/ColunaFichaCuradoria'
import { FORM_VAZIO, type FormularioFicha } from '../../../../frontend/src/components/curadoria/FichaCuradoriaForm'
import type { EtapaFicha, SecaoFicha } from '../../../../frontend/src/lib/secoesCuradoria'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

vi.mock('../../../../frontend/src/components/anexos/AnexosCuradoria', async (original) => ({
  ...(await original<object>()),
  InformacoesAdicionaisFicha: () => null,
}))

// o "dono" da ficha (como a tela da Curadoria): guarda o formulario e o item aceso
const estado: { form: FormularioFicha; etapa: EtapaFicha } = { form: FORM_VAZIO, etapa: 'anonimizacao' }
const abrirMarcacao = vi.fn()
function Dono({ inicial, teclasAtivas = true, erro = '', salvo = false, horizontal = false, modo = 'completa' }: { inicial: Partial<FormularioFicha>; teclasAtivas?: boolean; erro?: string; salvo?: boolean; horizontal?: boolean; modo?: 'completa' | 'metadados' }) {
  const [form, setForm] = useState<FormularioFicha>({ ...FORM_VAZIO, ...inicial })
  const [etapa, setEtapa] = useState<EtapaFicha>('anonimizacao')
  const [revisadas, setRevisadas] = useState<SecaoFicha[]>([])
  estado.form = form
  estado.etapa = etapa
  return (
    <ColunaFichaCuradoria
      modo={modo}
      form={form}
      onChange={setForm}
      curationId={1}
      erro={erro}
      rascunhoSalvo={salvo}
      etapaAtiva={etapa}
      onEtapa={setEtapa}
      marcacaoAberta={false}
      onAlternarMarcacao={abrirMarcacao}
      teclasAtivas={teclasAtivas}
      revisadas={revisadas}
      onNadaRegistrar={(s) => setRevisadas((r) => (r.includes(s) ? r.filter((x) => x !== s) : [...r, s]))}
      topo={<p>painel da voz</p>}
      acoesFinais={<button type="button">✓ Aprovar</button>}
      horizontal={horizontal}
    />
  )
}

const VOCABULARIO = { termos: [{ id: 5, termo: 'Nódulo pulpar', categoria: 'achado', ativo: true, nas_curadorias: true, sinonimos: [{ id: 1, sinonimo: 'pedra pulpar' }] }] }
function abrir(inicial: Partial<FormularioFicha> = {}, extra: Record<string, Rota> = {}, props: { teclasAtivas?: boolean; erro?: string; salvo?: boolean; horizontal?: boolean } = {}) {
  const servidor = servidorFalso({ 'GET /vocabulario?com_nomes=true': { corpo: VOCABULARIO }, ...extra })
  montarTela(<Dono inicial={inicial} {...props} />)
  return servidor
}
const item = (etapa: string) => document.querySelector(`[data-etapa="${etapa}"]`) as HTMLElement
const aceso = () => document.querySelector('[aria-current="step"]')?.getAttribute('data-etapa')
const tecla = (key: string, extra: object = {}) => fireEvent.keyDown(document, { key, ...extra })
const MARCACOES = [
  { id: 'm1', tipo: 'circulo', x: 0.4, y: 0.5, raio: 0.1 },
  { id: 'm2', tipo: 'seta', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3 },
] as FormularioFicha['marcacoes']

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// 15/12/2026 (Etapa 3 lote 3a, item #22): em vez de so campos apagados, uma
// faixa explica a trava e leva para a etapa de anonimizacao.
describe('faixa de anonimizacao', () => {
  it('aparece ate validar a anonimizacao, com botao para ir ate ela', () => {
    abrir({ anonimizacao_validada: false })
    expect(screen.getByText('Valide a anonimização para liberar a ficha')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ir para anonimização' })).toBeTruthy()
  })
  it('some quando a anonimizacao ja foi validada', () => {
    abrir({ anonimizacao_validada: true })
    expect(screen.queryByText('Valide a anonimização para liberar a ficha')).toBeNull()
  })
})

// 16/12/2026 (Etapa 3 lote 3b): indice das secoes fixo no topo.
describe('índice das seções', () => {
  it('lista as seções e clicar leva/acende a seção', async () => {
    const usuario = userEvent.setup()
    abrir({ anonimizacao_validada: true })
    const indice = screen.getByRole('navigation', { name: 'Índice da ficha' })
    const chip = within(indice).getByRole('button', { name: /Descrição/ })
    expect(chip).toBeTruthy()
    await usuario.click(chip)
    // clicar no indice acende a propria secao (aria-current="step" com data-etapa)
    expect(aceso()).toBe('descricao')
  })

  it('"Recolher ficha" esconde o corpo das seções inativas, mantendo o cabeçalho', async () => {
    const usuario = userEvent.setup()
    abrir({ anonimizacao_validada: true })
    const obs = document.querySelector('[data-secao="observacoes"]') as HTMLElement
    const cabecalho = () => obs.querySelector('header') as HTMLElement
    const corpo = () => Array.from(obs.children).find((el) => el.tagName === 'DIV') as HTMLElement
    // começa expandida: corpo visível
    expect(corpo().classList.contains('hidden')).toBe(false)
    // recolher: cabeçalho continua, corpo fica escondido
    await usuario.click(screen.getByRole('button', { name: /Recolher ficha/i }))
    expect(cabecalho()).toBeTruthy()
    expect(corpo().classList.contains('hidden')).toBe(true)
    // expandir de novo
    await usuario.click(screen.getByRole('button', { name: /Expandir ficha/i }))
    expect(corpo().classList.contains('hidden')).toBe(false)
  })
})

describe('holofote pelo teclado', () => {
  it('comeca em "Anonimização"; Enter valida e passa para "Tipo"', () => {
    abrir()
    expect(aceso()).toBe('anonimizacao')
    tecla('Enter')
    expect(estado.form.anonimizacao_validada).toBe(true)
    expect(aceso()).toBe('tipo')
  })

  // P1-05 (22/12/2026, LGPD): um Enter solto, com o foco FORA da ficha (ex.: o
  // curador clicou no visor), NÃO pode marcar "anonimização validada".
  it('Enter com foco fora da ficha não valida a anonimização', () => {
    abrir()
    expect(aceso()).toBe('anonimizacao')
    ;(document.activeElement as HTMLElement | null)?.blur() // foco sai da ficha (vai para o body)
    tecla('Enter')
    expect(estado.form.anonimizacao_validada).not.toBe(true)
    expect(aceso()).toBe('anonimizacao') // continua na anonimização
  })

  it('←/→ trocam o tipo; Enter confirma e vai para a idade; um numero ja escreve a idade; Enter na idade passa adiante', () => {
    abrir()
    tecla('Tab')
    expect(aceso()).toBe('tipo')
    tecla('ArrowRight')
    expect(estado.form.tipo_radiografia).toBe('interproximal')
    tecla('ArrowLeft')
    tecla('ArrowLeft')
    expect(estado.form.tipo_radiografia).toBe('tomografia') // volta pelo fim
    tecla('Enter')
    expect(aceso()).toBe('idade')
    tecla('4')
    expect(estado.form.idade_min).toBe('4')
    const caixa = screen.getByRole('spinbutton', { name: 'Idade' })
    expect(document.activeElement).toBe(caixa)
    fireEvent.keyDown(caixa, { key: 'Enter' })
    expect(aceso()).toBe('genero')
    tecla('ArrowRight')
    expect(estado.form.genero).toBe('masculino')
  })

  it('Tab/↓ avancam, Shift+Tab/↑ voltam; com as teclas desligadas (janela aberta) nada muda', () => {
    abrir()
    tecla('ArrowDown')
    tecla('Tab')
    expect(aceso()).toBe('idade')
    tecla('Tab', { shiftKey: true })
    tecla('ArrowUp')
    expect(aceso()).toBe('anonimizacao')
    tecla('ArrowUp') // no primeiro, nao volta alem
    expect(aceso()).toBe('anonimizacao')
    cleanup()
    abrir({}, {}, { teclasAtivas: false })
    tecla('Tab')
    tecla('Enter')
    expect(aceso()).toBe('anonimizacao')
    expect(estado.form.anonimizacao_validada).toBe(false)
  })

  it('dentes: ←/→ andam pelo odontograma e Enter marca/desmarca o dente do cursor, sem sair do item', () => {
    abrir()
    for (let i = 0; i < 4; i++) tecla('Tab')
    expect(aceso()).toBe('dentes')
    tecla('ArrowRight') // 18 -> 17
    tecla('Enter')
    expect(estado.form.dentes).toEqual([17])
    tecla('Enter')
    expect(estado.form.dentes).toEqual([])
    expect(aceso()).toBe('dentes')
    tecla('ArrowLeft')
    tecla('ArrowLeft') // 18 -> ultimo (38)
    tecla('Enter')
    expect(estado.form.dentes).toEqual([38])
  })

  it('chegando em "Descrição" pelo teclado, a caixa de texto ja fica pronta para escrever', async () => {
    abrir({ anonimizacao_validada: true })
    for (let i = 0; i < 9; i++) tecla('Tab')
    expect(aceso()).toBe('descricao')
    const descricao = screen.getByRole('textbox', { name: 'Descrição didática' })
    await waitFor(() => expect(document.activeElement).toBe(descricao))
  })
})

describe('cliques', () => {
  it('item apagado: um clique so ja escolhe a opcao e acende o item; no item aceso, escolher passa adiante (RDX-279)', async () => {
    const usuario = userEvent.setup()
    abrir()
    expect(aceso()).not.toBe('tipo')
    const oclusal = within(item('tipo')).getByRole('button', { name: /Oclusal/ })
    // apertar o botao do mouse ainda nao acende: o item cresceria e a opcao sairia debaixo do ponteiro
    await usuario.pointer({ keys: '[MouseLeft>]', target: oclusal })
    expect(aceso()).not.toBe('tipo')
    await usuario.pointer({ keys: '[/MouseLeft]', target: oclusal })
    expect(estado.form.tipo_radiografia).toBe('oclusal')
    expect(aceso()).toBe('tipo')
    await usuario.click(within(item('tipo')).getByRole('button', { name: /Interproximal/ }))
    expect(estado.form.tipo_radiografia).toBe('interproximal')
    expect(aceso()).toBe('idade')
  })

  it('clique duplo num item apagado: o segundo, logo depois, nao escolhe outra opcao (RDX-279)', () => {
    abrir()
    const opcao = (nome: RegExp) => within(item('tipo')).getByRole('button', { name: nome })
    fireEvent.click(opcao(/Oclusal/), { detail: 1 })
    fireEvent.click(opcao(/Interproximal/), { detail: 2 })
    expect(estado.form.tipo_radiografia).toBe('oclusal')
    expect(aceso()).toBe('tipo')
  })

  it('clique duplo no item ja aceso: o destaque passa adiante, e o segundo clique nao marca nada no seguinte (RDX-283)', async () => {
    abrir()
    fireEvent.click(item('tipo'))
    expect(aceso()).toBe('tipo')
    await new Promise((ok) => setTimeout(ok, 450))
    const opcao = within(item('tipo')).getByRole('button', { name: /Interproximal/ })
    fireEvent.click(opcao, { detail: 1 })
    expect(aceso()).toBe('idade')
    const erro = document.querySelector('[data-secao="erro_tecnico"]')!
    fireEvent.click(within(erro as HTMLElement).getByRole('button', { name: /Distorção/ }), { detail: 2 })
    expect(estado.form.erros_tecnicos).toEqual([])
    expect(aceso()).toBe('idade')
    // passado o tempo, dois cliques seguidos em lugares da pessoa voltam a valer
    await new Promise((ok) => setTimeout(ok, 450))
    fireEvent.click(within(erro as HTMLElement).getByRole('button', { name: /Distorção/ }), { detail: 2 })
    expect(estado.form.erros_tecnicos).toEqual(['distorcao'])
  })

  it('em cartoes, Salvar e Aprovar ficam no ultimo: um botao leva ate la (RDX-282)', async () => {
    const usuario = userEvent.setup()
    abrir({ tipo_radiografia: 'oclusal' }, {}, { horizontal: true })
    const cartao = () => document.querySelector('[data-cartao="aprovar"]')!.getAttribute('data-visivel')
    expect(cartao()).toBe('false')
    await usuario.click(screen.getByRole('button', { name: 'Ir para Salvar e concluir' }))
    expect(cartao()).toBe('true')
    expect(screen.queryByRole('button', { name: 'Ir para Salvar e concluir' })).toBeNull()
  })

  it('um clique num campo de Achados apagado acende a secao e o campo continua com o foco (RDX-279)', async () => {
    const usuario = userEvent.setup()
    abrir({ marcacoes: MARCACOES.slice(0, 1), achados: [{ tipo: 'lesao_periapical', dentes: [], regiao: '', marcacoes: ['m1'] }] })
    const campo = screen.getByRole('combobox', { name: 'Região' })
    await usuario.click(campo)
    expect(aceso()).toBe('achados')
    expect(document.activeElement).toBe(campo)
  })

  it('pelo teclado, o item acende quando o foco entra nele', () => {
    abrir()
    act(() => within(item('qualidade')).getAllByRole('button')[0].focus())
    expect(aceso()).toBe('qualidade')
  })

  it('trocar para panoramica tira o erro tecnico que nao vale para ela (corte de cone)', async () => {
    const usuario = userEvent.setup()
    abrir({ erros_tecnicos: ['corte_cone', 'distorcao'] })
    fireEvent.click(item('tipo'))
    await usuario.click(within(item('tipo')).getByRole('button', { name: /Panorâmica/ }))
    expect(estado.form.erros_tecnicos).toEqual(['distorcao'])
  })

  it('odontograma: clicar marca e desmarca o dente', async () => {
    const usuario = userEvent.setup()
    abrir()
    fireEvent.click(item('dentes'))
    const d36 = within(item('dentes')).getByRole('button', { name: '36' })
    await usuario.click(d36)
    expect(d36.getAttribute('aria-pressed')).toBe('true')
    expect(estado.form.dentes).toEqual([36])
    await usuario.click(d36)
    expect(estado.form.dentes).toEqual([])
  })

  it('"Abrir marcação" avisa a tela', async () => {
    const usuario = userEvent.setup()
    abrir()
    await usuario.click(screen.getByRole('button', { name: /Abrir marcação/ }))
    expect(abrirMarcacao).toHaveBeenCalledTimes(1)
  })

  it('mostra o painel da voz em cima, as acoes no fim, o erro e o "rascunho salvo"', () => {
    abrir({}, {}, { erro: 'Não foi possível salvar o rascunho.', salvo: true })
    expect(screen.getByText('painel da voz')).toBeTruthy()
    expect(screen.getByRole('button', { name: '✓ Aprovar' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Não foi possível salvar o rascunho.')
    expect(screen.getByText(/Rascunho salvo/i)).toBeTruthy()
  })

  it('pedido do video (22/11): "Regiões que a imagem mostra" nao aparece mais na curadoria', () => {
    abrir({ tipo_radiografia: 'panoramica', regioes_imagem: ['maxila'] })
    expect(screen.queryByText('Regiões que a imagem mostra')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Regiões que a imagem mostra' })).toBeNull()
  })
})

describe('achados das marcacoes', () => {
  it('sem marcacao: "Imagem sem alterações (normal)" marca e desmarca', async () => {
    const usuario = userEvent.setup()
    abrir()
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const normal = screen.getByRole('button', { name: /Imagem sem alterações \(normal\)/ })
    await usuario.click(normal)
    expect(estado.form.sem_alteracoes).toBe(true)
    expect(normal.getAttribute('aria-pressed')).toBe('true')
    await usuario.click(normal)
    expect(estado.form.sem_alteracoes).toBe(false)
  })

  it('cada marcacao recebe um achado: digitar as iniciais e escolher (ate pelo sinonimo do vocabulario)', async () => {
    const usuario = userEvent.setup()
    abrir({ marcacoes: MARCACOES })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const primeira = screen.getByPlaceholderText(/achado da marcação 1/)
    await usuario.click(primeira)
    await usuario.type(primeira, 'periap')
    await usuario.click(within(screen.getByRole('listbox')).getByRole('button', { name: 'Lesão periapical' }))
    expect(estado.form.achados).toEqual([expect.objectContaining({ tipo: 'lesao_periapical', marcacoes: ['m1'] })])
    expect(estado.form.alteracoes_observadas).toContain('lesao_periapical')

    const segunda = screen.getByPlaceholderText(/achado da marcação 2/)
    await usuario.click(segunda)
    await usuario.type(segunda, 'pedra')
    await usuario.keyboard('{Enter}')
    expect(estado.form.achados.find((a) => a.marcacoes.includes('m2'))).toEqual(expect.objectContaining({ tipo: 'outro', termo_id: 5, rotulo: 'Nódulo pulpar' }))
    expect(estado.form.termos).toContain(5)
  })

  it('07/12/2026: a lista mostra o descritor oficial do DeCS e acha pelo nome oficial em outro idioma', async () => {
    const usuario = userEvent.setup()
    abrir({ marcacoes: MARCACOES.slice(0, 1) }, {
      'GET /vocabulario/descritores-ligados': {
        corpo: {
          edicao: 'DeCS 2026',
          termos: [
            { termo_id: 5, termo: 'Nódulo pulpar', termo_normalizado: 'nodulo pulpar', descritor: 'D900077', situacao: 'a_conferir',
              nomes: { pt: 'Calcificações da Polpa Fictícias', en: 'Fictional Pulp Stones' } },
          ],
        },
      },
    })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const campo = screen.getByPlaceholderText(/achado da marcação 1/)
    await usuario.click(campo)
    await usuario.type(campo, 'fictional pulp')
    const lista = screen.getByRole('listbox')
    const opcao = await within(lista).findByRole('button', { name: /Nódulo pulpar/ })
    const decs = within(opcao).getByText('D900077').closest('[data-teste="descritor-oficial"]') as HTMLElement
    expect(decs.textContent).toBe('D900077DeCS: Calcificações da Polpa Fictícias· a conferir')
    await usuario.click(opcao)
    expect(estado.form.achados).toEqual([expect.objectContaining({ tipo: 'outro', termo_id: 5 })])
  })

  it('07/12/2026: um achado por vez, so os sinonimos do idioma do site; setas andam e o globo mostra os outros idiomas', async () => {
    const usuario = userEvent.setup()
    const MISTO = {
      termos: [
        { id: 5, termo: 'Nódulo pulpar', categoria: 'achado', ativo: true, nas_curadorias: true, nomes: { en: 'Pulp stone' },
          sinonimos: [{ id: 1, sinonimo: 'pedra pulpar', idioma: 'pt' }, { id: 2, sinonimo: 'denticle', idioma: 'en' }] },
      ],
    }
    abrir({ marcacoes: MARCACOES.slice(0, 1) }, { 'GET /vocabulario?com_nomes=true': { corpo: MISTO } })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const campo = screen.getByPlaceholderText(/achado da marcação 1/)
    await usuario.click(campo)
    await usuario.type(campo, 'nodulo')
    const lista = screen.getByRole('listbox')
    const atual = await within(lista).findByRole('button', { name: /Nódulo pulpar/ })
    expect(atual.textContent).toContain('Sinônimos: pedra pulpar')
    expect(atual.textContent).not.toContain('denticle')
    expect(within(lista).getByText('1 de 1')).toBeTruthy()
    await usuario.click(within(lista).getByRole('button', { name: 'Outros idiomas' }))
    const painel = lista.querySelector('[data-teste="painel-outros-idiomas"]') as HTMLElement
    expect(within(painel).getByText('Pulp stone')).toBeTruthy()
    expect(within(painel).getByText('Sinônimos: denticle')).toBeTruthy()
    // sem texto: todos, um por vez, em ordem alfabetica
    await usuario.clear(campo)
    expect(within(lista).getByText(/^1 de \d+$/)).toBeTruthy()
    const primeiro = within(lista).getByRole('button', { name: /^Agenesia dentária/ })
    expect(primeiro).toBeTruthy()
    await usuario.click(within(lista).getByRole('button', { name: 'Próximo' }))
    expect(within(lista).getByText(/^2 de \d+$/)).toBeTruthy()
    expect(within(lista).queryByRole('button', { name: /^Agenesia dentária/ })).toBeNull()
  })

  it('07/12/2026: site em ingles mostra o nome em ingles, mas a ficha guarda o termo do Radix', async () => {
    const usuario = userEvent.setup()
    servidorFalso({
      'GET /vocabulario?com_nomes=true': {
        corpo: { termos: [{ id: 5, termo: 'Nódulo pulpar', categoria: 'achado', ativo: true, nas_curadorias: true, nomes: { en: 'Pulp stone' },
          sinonimos: [{ id: 1, sinonimo: 'pedra pulpar', idioma: 'pt' }, { id: 2, sinonimo: 'denticle', idioma: 'en' }] }] },
      },
    })
    render(
      <NextIntlClientProvider locale="en" messages={mensagensEn} timeZone="America/Sao_Paulo">
        <Dono inicial={{ marcacoes: MARCACOES.slice(0, 1) }} />
      </NextIntlClientProvider>,
    )
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const campo = screen.getByPlaceholderText(/finding for marking 1/i)
    await usuario.click(campo)
    await usuario.type(campo, 'denticle')
    const atual = await within(screen.getByRole('listbox')).findByRole('button', { name: /Pulp stone/ })
    expect(atual.textContent).toContain('Synonyms: denticle')
    expect(atual.textContent).not.toContain('pedra pulpar')
    await usuario.click(atual)
    expect(estado.form.achados).toEqual([expect.objectContaining({ tipo: 'outro', termo_id: 5, rotulo: 'Nódulo pulpar' })])
    expect((campo as HTMLInputElement).value).toBe('Pulp stone')
  })

  it('o achado escolhido ganha dente e regiao', async () => {
    const usuario = userEvent.setup()
    abrir({ marcacoes: MARCACOES.slice(0, 1), achados: [{ tipo: 'lesao_periapical', dentes: [], regiao: '', marcacoes: ['m1'] }] })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Adicionar dente' }), '36')
    expect(estado.form.achados[0].dentes).toEqual([36])
    expect(estado.form.dentes).toContain(36)
    await usuario.click(screen.getByRole('button', { name: 'Remover dente 36' }))
    expect(estado.form.achados[0].dentes).toEqual([])
    const regiao = screen.getByRole('combobox', { name: 'Região' }) as HTMLSelectElement
    await usuario.selectOptions(regiao, regiao.options[2].value)
    expect(estado.form.achados[0].regiao).toBe(regiao.options[2].value)
  })

  // 30/11/2026 (VTRI, origem da regiao): a regiao deduzida do achado aparece
  // como "sugerida" e o curador confirma com um clique
  it('regiao sugerida pelo sistema: botao "sugerida · confirmar" a torna escolha do curador', async () => {
    const usuario = userEvent.setup()
    abrir({ marcacoes: MARCACOES.slice(0, 1), achados: [{ tipo: 'lesao_periapical', dentes: [], regiao: '', marcacoes: ['m1'] }] })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    expect((screen.getByRole('combobox', { name: 'Região' }) as HTMLSelectElement).value).toBe('regiao_periapical')
    await usuario.click(screen.getByRole('button', { name: 'Confirmar a região sugerida: Região periapical' }))
    expect(estado.form.achados[0].regiao).toBe('regiao_periapical')
    expect(screen.queryByRole('button', { name: /Confirmar a região sugerida/ })).toBeNull()
  })

  it('"Outros": acrescenta um termo novo ao vocabulario e liga a marcacao', async () => {
    const usuario = userEvent.setup()
    const servidor = abrir({ marcacoes: MARCACOES.slice(0, 1) }, {
      'POST /vocabulario/termos': { status: 201, corpo: { id: 9, termo: 'Pérola de esmalte', categoria: 'achado' } },
    })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const campo = screen.getByPlaceholderText(/achado da marcação 1/)
    await usuario.click(campo)
    await usuario.type(campo, 'Pérola de esmalte')
    await usuario.click(screen.getByRole('button', { name: /Outros: acrescentar “Pérola de esmalte”/ }))
    expect((screen.getByRole('textbox', { name: 'Nome do termo' }) as HTMLInputElement).value).toBe('Pérola de esmalte')
    await usuario.click(screen.getByRole('checkbox', { name: 'Aparecer como opção na Pesquisa avançada' }))
    await usuario.click(screen.getByRole('button', { name: 'Acrescentar' }))
    await waitFor(() => expect(estado.form.achados[0]).toEqual(expect.objectContaining({ termo_id: 9, rotulo: 'Pérola de esmalte' })))
    expect(servidor.alteracoes()[0].corpo).toEqual({ termo: 'Pérola de esmalte', categoria: 'achado', na_busca: false, nas_curadorias: true })
    expect(screen.queryByRole('textbox', { name: 'Nome do termo' })).toBeNull()
  })

  it.each([
    ['recusa com motivo', { status: 409, corpo: { detail: 'Termo já existe.' } }, 'Termo já existe.'],
    ['sem conexao', 'SEM_CONEXAO' as const, 'Não foi possível acrescentar o termo. Tente de novo.'],
  ])('"Outros" com erro (%s): avisa e o formulario continua aberto', async (_caso, resposta, mensagem) => {
    const usuario = userEvent.setup()
    abrir({ marcacoes: MARCACOES.slice(0, 1) }, { 'POST /vocabulario/termos': resposta })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    const campo = screen.getByPlaceholderText(/achado da marcação 1/)
    await usuario.click(campo)
    await usuario.type(campo, 'xx')
    await usuario.keyboard('{ArrowDown}{Enter}') // "Outros" e a ultima opcao
    await usuario.click(screen.getByRole('button', { name: 'Acrescentar' }))
    expect((await screen.findByRole('alert')).textContent).toBe(mensagem)
    expect(screen.getByRole('textbox', { name: 'Nome do termo' })).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('textbox', { name: 'Nome do termo' })).toBeNull()
  })

  it('fichas antigas: achado sem marcacao, termo sem marcacao e texto livre continuam visiveis e editaveis', async () => {
    const usuario = userEvent.setup()
    abrir({
      achados: [{ tipo: 'carie_dentina', dentes: [16], regiao: '', marcacoes: [] }],
      termos: [5],
      achados_detalhe: 'Texto antigo do achado.',
    })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    expect(await screen.findByText('Cárie em dentina')).toBeTruthy()
    expect(await screen.findByText('Nódulo pulpar')).toBeTruthy()
    expect((screen.getByDisplayValue('Texto antigo do achado.') as HTMLTextAreaElement).tagName).toBe('TEXTAREA')
    await usuario.click(screen.getByRole('button', { name: 'Tirar Nódulo pulpar' }))
    expect(estado.form.termos).toEqual([])
    await usuario.click(screen.getByRole('button', { name: 'Remover achado' }))
    expect(estado.form.achados).toEqual([])
  })
})

describe('erro tecnico, textos e "nada a registrar"', () => {
  it('erros tecnicos do tipo do exame: clicar marca/desmarca; ←/→ e Enter tambem', async () => {
    const usuario = userEvent.setup()
    abrir()
    fireEvent.click(document.querySelector('[data-secao="erro_tecnico"]') as HTMLElement)
    expect(screen.getByText('Erros possíveis para Periapical:')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Distorção' }))
    expect(estado.form.erros_tecnicos).toEqual(['distorcao'])
    tecla('Enter') // cursor no 1o (Magnificação)
    expect(estado.form.erros_tecnicos).toEqual(['distorcao', 'magnificacao'])
  })

  it('"Nada a registrar" numa secao opcional vazia fica anotado ("Sem erro técnico")', async () => {
    const usuario = userEvent.setup()
    abrir()
    fireEvent.click(document.querySelector('[data-secao="erro_tecnico"]') as HTMLElement)
    await usuario.click(screen.getByRole('button', { name: 'Nada a registrar nesta seção' }))
    expect(screen.getByText('Sem erro técnico')).toBeTruthy()
    expect(screen.getByRole('button', { name: '✓ Revisada — nada a registrar' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('descricao e observacoes vao para a ficha', async () => {
    const usuario = userEvent.setup()
    abrir()
    fireEvent.click(document.querySelector('[data-secao="descricao"]') as HTMLElement)
    await usuario.type(screen.getByRole('textbox', { name: 'Descrição didática' }), 'Imagem de teste.')
    fireEvent.click(document.querySelector('[data-secao="observacoes"]') as HTMLElement)
    await usuario.type(screen.getByRole('textbox', { name: 'Observações internas' }), 'Só para a equipe.')
    expect(estado.form.descricao_didatica).toBe('Imagem de teste.')
    expect(estado.form.observacoes_internas).toBe('Só para a equipe.')
  })
})

// IMAGEM EM CIMA, FICHA EMBAIXO EM CARTOES (pedido do Luciano, 23/11/2026):
// oclusal, panoramica e tomografia. Os cartoes sao BAIXOS (40% da altura da
// 1a versao) e nao rolam - o que nao cabia virou mais cartoes (dentes
// deciduos, odontograma superior/inferior, erros gerais/do exame,
// observacoes e aprovar separados). So 3 aparecem por vez.
// Teclado (decisao do Luciano): TAB avanca para o proximo item (Shift+Tab
// volta) e as SETAS ← → passam pelas opcoes do item aceso; ↑ ↓ nao fazem
// nada (confundiam).
const CARTOES_PANORAMICA = [
  'anonimizacao_tipo', 'idade_sexo', 'dentes', 'qualidade_origem', 'odontograma_superior', 'odontograma_inferior',
  'achados', 'estruturas', 'erro_gerais', 'erro_do_exame', 'descricao', 'observacoes', 'aprovar',
]
const cartoes = () => Array.from(document.querySelectorAll('[data-cartao]')) as HTMLElement[]
const nomesCartoes = () => cartoes().map((c) => c.getAttribute('data-cartao'))
const visiveis = () => cartoes().filter((c) => c.getAttribute('data-visivel') === 'true').map((c) => c.getAttribute('data-cartao'))
const cartao = (nome: string) => document.querySelector(`[data-cartao="${nome}"]`) as HTMLElement

describe('ficha em cartoes (oclusal, panoramica e tomografia)', () => {
  it('panoramica: 13 cartoes baixos; so 3 aparecem e nenhum rola (so os achados, se forem muitos)', () => {
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    expect(nomesCartoes()).toEqual(CARTOES_PANORAMICA)
    expect(visiveis()).toEqual(['anonimizacao_tipo', 'idade_sexo', 'dentes'])
    for (const c of cartoes()) {
      if (c.getAttribute('data-cartao') === 'achados') continue
      expect(c.className).toContain('overflow-hidden')
      expect(c.className).not.toContain('overflow-y-auto')
    }
    expect(cartao('observacoes').querySelector('[data-campo-texto="observacoes"]')).toBeTruthy()
    expect(within(cartao('aprovar')).getByRole('button', { name: '✓ Aprovar' })).toBeTruthy()
    // cada cartao tem so os seus itens
    expect(within(cartao('anonimizacao_tipo')).queryByText('Idade')).toBeNull()
    expect(cartao('idade_sexo').querySelector('[data-etapa="idade"]')).toBeTruthy()
  })

  it('dentição mista: os decíduos ganham um cartão proprio, logo depois dos dentes', () => {
    abrir({ tipo_radiografia: 'panoramica', denticao: 'mista' }, {}, { horizontal: true })
    expect(nomesCartoes().slice(2, 4)).toEqual(['dentes', 'deciduos'])
    expect(within(cartao('deciduos')).getByRole('button', { name: '55' })).toBeTruthy()
    expect(within(cartao('dentes')).queryByRole('button', { name: '55' })).toBeNull()
  })

  it('odontograma dividido: superior (com 16 e 55) e inferior (com 38)', () => {
    abrir({ tipo_radiografia: 'panoramica', denticao: 'mista' }, {}, { horizontal: true })
    expect(within(cartao('odontograma_superior')).getByRole('button', { name: 'Dente 16' })).toBeTruthy()
    expect(within(cartao('odontograma_superior')).getByRole('button', { name: 'Dente 55' })).toBeTruthy()
    expect(within(cartao('odontograma_superior')).queryByRole('button', { name: 'Dente 38' })).toBeNull()
    expect(within(cartao('odontograma_inferior')).getByRole('button', { name: 'Dente 38' })).toBeTruthy()
  })

  it('erro tecnico dividido: gerais e os do exame (panoramica)', () => {
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    expect(within(cartao('erro_gerais')).getByRole('button', { name: 'Subexposição' })).toBeTruthy()
    expect(within(cartao('erro_gerais')).queryByRole('button', { name: 'Imagem fantasma' })).toBeNull()
    expect(within(cartao('erro_do_exame')).getByRole('button', { name: 'Imagem fantasma' })).toBeTruthy()
  })

  it('oclusal: sem odontograma, estruturas e erros "do exame"', () => {
    abrir({ tipo_radiografia: 'oclusal' }, {}, { horizontal: true })
    expect(nomesCartoes()).toEqual([
      'anonimizacao_tipo', 'idade_sexo', 'dentes', 'qualidade_origem', 'achados', 'erro_gerais', 'descricao', 'observacoes', 'aprovar',
    ])
  })

  it('tomografia: erros gerais e os da tomografia', () => {
    abrir({ tipo_radiografia: 'tomografia' }, {}, { horizontal: true })
    expect(nomesCartoes()).toEqual([
      'anonimizacao_tipo', 'idade_sexo', 'dentes', 'qualidade_origem', 'achados', 'erro_gerais', 'erro_do_exame', 'descricao', 'observacoes', 'aprovar',
    ])
  })

  it('normal (vertical): sem cartoes', () => {
    abrir({ tipo_radiografia: 'periapical' })
    expect(cartoes()).toHaveLength(0)
  })

  it('Tab avanca e Shift+Tab volta pelos itens; os cartoes visiveis acompanham', () => {
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    expect(aceso()).toBe('anonimizacao')
    tecla('Tab')
    expect(aceso()).toBe('tipo')
    tecla('Tab')
    tecla('Tab')
    tecla('Tab')
    tecla('Tab')
    expect(aceso()).toBe('qualidade')
    // o cartao do item aceso fica no meio
    expect(visiveis()).toEqual(['dentes', 'qualidade_origem', 'odontograma_superior'])
    tecla('Tab', { shiftKey: true })
    expect(aceso()).toBe('dentes')
    expect(visiveis()).toEqual(['idade_sexo', 'dentes', 'qualidade_origem'])
  })

  it('as setas ← → passam pelas opcoes do item aceso; ↑ ↓ nao mudam nada', () => {
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    tecla('Tab') // tipo
    tecla('Tab') // idade
    tecla('Tab') // genero
    expect(aceso()).toBe('genero')
    tecla('ArrowRight')
    expect(estado.form.genero).not.toBe('')
    expect(aceso()).toBe('genero')
    const antes = estado.form.genero
    tecla('ArrowDown')
    tecla('ArrowUp')
    expect(aceso()).toBe('genero')
    expect(estado.form.genero).toBe(antes)
  })

  it('no fim: descricao, observacoes e aprovar', () => {
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    for (let i = 0; i < 20; i++) tecla('Tab')
    expect(estado.etapa).toBe('aprovar')
    expect(visiveis()).toEqual(['descricao', 'observacoes', 'aprovar'])
  })

  it('a linha de baixo explica as teclas', () => {
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    expect(screen.getByText(/Tab avança, Shift\+Tab volta, ← → escolhem a opção/)).toBeTruthy()
  })
})

// DENTICAO, DECIDUOS, ODONTOGRAMA DE SITUACAO E ESTRUTURAS (pedido do Luciano,
// 23/11/2026): denticao e deciduos em todos os tipos; odontograma de situacao
// e estruturas fora dos dentes so na panoramica.
describe('denticao, deciduos e odontograma de situacao', () => {
  const dados = () => item('dentes')

  it('denticao mista mostra os deciduos (55-85) para marcar; permanente esconde', async () => {
    const usuario = userEvent.setup()
    abrir({ tipo_radiografia: 'periapical' })
    expect(within(dados()).queryByRole('button', { name: '55' })).toBeNull()
    await usuario.click(within(dados()).getByRole('button', { name: 'Mista' }))
    expect(estado.form.denticao).toBe('mista')
    await usuario.click(within(dados()).getByRole('button', { name: '55' }))
    await usuario.click(within(dados()).getByRole('button', { name: '85' }))
    expect(estado.form.dentes).toEqual([55, 85])
    await usuario.click(within(dados()).getByRole('button', { name: 'Permanente' }))
    expect(estado.form.denticao).toBe('permanente')
    // decíduo não combina com dentição permanente: sai da ficha
    expect(estado.form.dentes).toEqual([])
    expect(within(dados()).queryByRole('button', { name: '55' })).toBeNull()
  })

  it('panoramica: clicar no dente do odontograma escolhe a situacao (pode ter mais de uma)', async () => {
    const usuario = userEvent.setup()
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    const odonto = cartao('odontograma_superior')
    await usuario.click(within(odonto).getByRole('button', { name: 'Dente 16' }))
    const situacao = within(odonto).getByRole('group', { name: 'Situação do dente 16' })
    await usuario.click(within(situacao).getByRole('button', { name: 'Restaurado' }))
    await usuario.click(within(situacao).getByRole('button', { name: 'Tratamento endodôntico' }))
    expect(estado.form.situacao_dentes).toEqual({ '16': ['restaurado', 'endodontia'] })
    // desmarcar
    await usuario.click(within(situacao).getByRole('button', { name: 'Restaurado' }))
    expect(estado.form.situacao_dentes).toEqual({ '16': ['endodontia'] })
    await usuario.click(within(situacao).getByRole('button', { name: 'Tratamento endodôntico' }))
    expect(estado.form.situacao_dentes).toEqual({})
  })

  it('odontograma mostra os deciduos com denticao mista; trocar para permanente limpa a situacao deles', async () => {
    const usuario = userEvent.setup()
    abrir({ tipo_radiografia: 'panoramica', denticao: 'mista', situacao_dentes: { '55': ['carie'], '16': ['ausente'] } }, {}, { horizontal: true })
    const odonto = cartao('odontograma_superior')
    expect(within(odonto).getByRole('button', { name: /Dente 55/ })).toBeTruthy()
    await usuario.click(within(dados()).getByRole('button', { name: 'Permanente' }))
    expect(estado.form.situacao_dentes).toEqual({ '16': ['ausente'] })
    expect(within(odonto).queryByRole('button', { name: /Dente 55/ })).toBeNull()
  })

  it('panoramica: estruturas e achados fora dos dentes tem o seu cartao', async () => {
    const usuario = userEvent.setup()
    abrir({ tipo_radiografia: 'panoramica' }, {}, { horizontal: true })
    const grupo = within(cartao('estruturas')).getByRole('group', { name: 'Estruturas e achados fora dos dentes' })
    await usuario.click(within(grupo).getByRole('checkbox', { name: 'Ateroma carotídeo' }))
    await usuario.click(within(grupo).getByRole('checkbox', { name: 'Seios maxilares' }))
    expect(estado.form.estruturas_extradentais).toEqual(['ateroma_carotideo', 'seio_maxilar'])
  })

  it('outros tipos: sem odontograma de situacao e sem estruturas', () => {
    abrir({ tipo_radiografia: 'periapical' })
    expect(screen.queryByRole('button', { name: 'Dente 16' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Estruturas e achados fora dos dentes' })).toBeNull()
  })
})

// DECIDUOS NOS ACHADOS (23/11/2026): com denticao mista ou decidua, o dente
// de cada achado tambem pode ser um deciduo (51-85).
describe('deciduos no dente de cada achado', () => {
  const abrirComAchado = (denticao: string) => {
    abrir({ denticao, marcacoes: MARCACOES.slice(0, 1), achados: [{ tipo: 'lesao_periapical', dentes: [], regiao: '', marcacoes: ['m1'] }] })
    fireEvent.click(document.querySelector('[data-secao="achados"]') as HTMLElement)
    return screen.getByRole('combobox', { name: 'Adicionar dente' }) as HTMLSelectElement
  }

  it('denticao mista: o deciduo aparece na lista e vai para o achado', async () => {
    const usuario = userEvent.setup()
    const lista = abrirComAchado('mista')
    expect(Array.from(lista.options).map((o) => o.value)).toContain('55')
    await usuario.selectOptions(lista, '55')
    expect(estado.form.achados[0].dentes).toEqual([55])
  })

  it('sem denticao (ou permanente): so os permanentes', () => {
    const lista = abrirComAchado('')
    expect(Array.from(lista.options).map((o) => o.value)).not.toContain('55')
  })
})

describe('P7 (13/12/2026): duas situações de curadoria', () => {
  it('modo "metadados" esconde achados, erro técnico e descrição didática; mantém os metadados', () => {
    servidorFalso({ 'GET /vocabulario?com_nomes=true': { corpo: VOCABULARIO } })
    montarTela(<Dono inicial={{ tipo_radiografia: 'periapical' }} modo="metadados" />)
    expect(document.querySelector('[data-secao="achados"]')).toBeNull()
    expect(document.querySelector('[data-secao="descricao"]')).toBeNull()
    expect(document.querySelector('[data-secao="erro_tecnico"]')).toBeNull()
    // os metadados (anonimização, idade, sexo, tipo, dentes) e as observações continuam
    expect(document.querySelector('[data-secao="dados"]')).toBeTruthy()
    expect(document.querySelector('[data-secao="observacoes"]')).toBeTruthy()
  })

  it('modo "completa" (padrão) mostra achados e descrição', () => {
    servidorFalso({ 'GET /vocabulario?com_nomes=true': { corpo: VOCABULARIO } })
    montarTela(<Dono inicial={{ tipo_radiografia: 'periapical' }} />)
    expect(document.querySelector('[data-secao="achados"]')).toBeTruthy()
    expect(document.querySelector('[data-secao="descricao"]')).toBeTruthy()
  })
})
