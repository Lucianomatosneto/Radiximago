// @vitest-environment jsdom
//
// TELA "Curadoria" (frontend/src/app/curadoria/page.tsx) - Fase 1.
// Confere o que a TELA decide: quem entra, a fila, abrir a imagem (cria a
// ficha), salvar, a conferencia antes de aprovar, aprovar, descartar e pedir
// segunda opiniao (com motivo), o modo professor (sugestao) e as segundas
// opinioes "Aguardando sua decisao".
//
// Ficam SIMULADOS (tem teste proprio na Fase 2 ou dependem do navegador
// real): o visor da imagem, a marcacao/pintura (canvas), a voz
// (microfone), o giro da imagem e a COLUNA DA FICHA (ColunaFichaCuradoria),
// trocada por uma ficha simplificada com os campos que a conferencia usa.
// Dados inventados; nenhuma imagem real.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CuradoriaPage from '../../../../frontend/src/app/curadoria/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

type Giro = (graus: number, naTela: boolean) => void
type Fila = (tarefa: () => Promise<void>) => Promise<void>
const giros = vi.hoisted(() => [] as Giro[])
const filas = vi.hoisted(() => [] as Fila[])
const voz = vi.hoisted(() => [] as { fichaId: number; onSalvar: () => void; onEtapa: (e: string) => void; onNadaRegistrar: (s?: string) => void; etapaAtiva: string; emEspera?: boolean }[])
const acoesDoGiro = vi.hoisted(() => ({ ref: null as null | { current: unknown } }))
const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/curadoria' }))
vi.mock('../../../../frontend/src/components/curadoria/PainelVisualizador', () => ({
  default: ({ viewerInfo, onAlternarMarcacao, onAlternarAjustar, onImagemResolvida }: { viewerInfo: { study_instance_uid?: string | null } | null; onAlternarMarcacao?: () => void; onAlternarAjustar?: () => void; onImagemResolvida?: () => void }) => (
    <>
      <button type="button" onClick={onImagemResolvida}>a imagem apareceu</button>
      <button type="button" onClick={onAlternarAjustar}>ampliar a imagem</button>
      <div data-testid="visualizador">{viewerInfo?.study_instance_uid ?? 'sem imagem'}</div>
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
// 05/12/2026: tomografia na Curadoria abre na Estacao (motor 3D real nao roda aqui)
vi.mock('../../../../frontend/src/components/estacao/EstacaoTrabalho', () => ({
  default: (p: { estudo: string; serieInicial: string | null; embutida?: boolean; curationId?: number; podeGerarSerie?: boolean }) => (
    <div data-testid="estacao-falsa" data-estudo={p.estudo} data-serie={p.serieInicial ?? ''} data-embutida={String(!!p.embutida)}
      data-ficha={String(p.curationId)} data-gerar={String(!!p.podeGerarSerie)} />
  ),
}))
vi.mock('../../../../frontend/src/components/segmentacao/PintorSegmentacao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/curadoria/ControleOrientacao', () => ({
  default: ({ onGirou, naFila, acoesRef }: { onGirou: Giro; naFila: Fila; acoesRef: { current: unknown } }) => { acoesDoGiro.ref = acoesRef; giros.push(onGirou); filas.push(naFila); return <button type="button" onClick={() => onGirou(90, true)}>girou 90</button> },
}))
vi.mock('../../../../frontend/src/components/curadoria/PainelVoz', () => ({
  // so a fileira de botoes que a TELA poe ao lado da voz
  default: (p: (typeof voz)[number] & { aoLado?: React.ReactNode }) => { voz.push(p); return <div aria-label="barra da voz">{p.aoLado}</div> },
}))
type Form = Record<string, unknown> & { anonimizacao_validada: boolean; genero: string; qualidade_tecnica: string; descricao_didatica: string; tipo_radiografia: string }
vi.mock('../../../../frontend/src/components/curadoria/ColunaFichaCuradoria', async (original) => ({
  ...(await original<object>()), // ListaConferencia (lista da conferencia) e a de verdade
  default: (p: { form: Form; onChange: (f: Form) => void; erro: string; rascunhoSalvo: boolean; topo: React.ReactNode; acoesFinais: React.ReactNode; horizontal?: boolean }) => (
    <section aria-label="ficha simplificada">
      {p.topo}
      {p.horizontal && <p>ficha em colunas</p>}
      <p>tipo: {p.form.tipo_radiografia}</p>
      <label>
        <input type="checkbox" checked={p.form.anonimizacao_validada} onChange={(e) => p.onChange({ ...p.form, anonimizacao_validada: e.target.checked })} />
        Anonimização validada
      </label>
      <label>
        Gênero
        <select value={p.form.genero} onChange={(e) => p.onChange({ ...p.form, genero: e.target.value })}>
          <option value="">—</option>
          <option value="feminino">feminino</option>
        </select>
      </label>
      <label>
        Qualidade
        <select value={p.form.qualidade_tecnica} onChange={(e) => p.onChange({ ...p.form, qualidade_tecnica: e.target.value })}>
          <option value="">—</option>
          <option value="boa">boa</option>
        </select>
      </label>
      <label>
        Descrição didática
        <textarea value={p.form.descricao_didatica} onChange={(e) => p.onChange({ ...p.form, descricao_didatica: e.target.value })} />
      </label>
      {p.erro && <p role="alert">{p.erro}</p>}
      {p.rascunhoSalvo && <p>rascunho salvo</p>}
      {p.acoesFinais}
    </section>
  ),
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
const RESPONDIDA = {
  id: 90,
  motivo: 'Dúvida no tipo do exame.',
  primeiro_parecer: null,
  criado_em: '2026-11-10T10:00:00Z',
  curation: { id: 800, achado_principal: 'carie', tipo_radiografia: 'interproximal' },
  orthanc_reference: { id: 1800, orthanc_id: 'sintetico-1800' },
}
const FILA = 'GET /curation/pending?skip=0&limit=50'
const RESPONDIDAS = 'GET /curation/reviews/answered'

function rotasPadrao(extra: Record<string, Rota> = {}): Record<string, Rota> {
  return {
    'GET /auth/me': { corpo: CURADOR },
    [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2, aguardando_recorte: 1 } },
    [RESPONDIDAS]: { corpo: { itens: [] } },
    'GET /macros': { corpo: { macros: [] } },
    'GET /voz/frases': { corpo: { frases: [] } },
    'POST /curation/301': { status: 201, corpo: { curation_id: 501 } },
    'POST /curation/302': { status: 201, corpo: { curation_id: 502 } },
    'GET /curation/501': { corpo: ficha(501) },
    'GET /curation/502': { corpo: ficha(502) },
    'GET /curation/301/viewer-url': { corpo: { abrivel: true, study_instance_uid: '1.1' } },
    'GET /curation/302/viewer-url': { corpo: { abrivel: true, study_instance_uid: '2.2' } },
    'PATCH /curation/501': { corpo: {} },
    'PATCH /curation/502': { corpo: {} },
    ...extra,
  }
}
async function abrir(rotas: Record<string, Rota>) {
  const servidor = servidorFalso(rotas)
  montarTela(<CuradoriaPage />)
  await screen.findByRole('heading', { level: 1, name: 'Curadoria' })
  return servidor
}
/** espera a 1a imagem da fila abrir sozinha (ficha criada e carregada) */
async function abrirComFicha(rotas: Record<string, Rota>) {
  const servidor = await abrir(rotas)
  await screen.findByRole('region', { name: 'ficha simplificada' })
  return servidor
}
const ficha_ = () => screen.getByRole('region', { name: 'ficha simplificada' })
const botao = (nome: string | RegExp) => within(ficha_()).getByRole('button', { name: nome })
async function preencherObrigatorios(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.click(within(ficha_()).getByRole('checkbox', { name: 'Anonimização validada' }))
  await usuario.selectOptions(within(ficha_()).getByRole('combobox', { name: 'Gênero' }), 'feminino')
  await usuario.selectOptions(within(ficha_()).getByRole('combobox', { name: 'Qualidade' }), 'boa')
  await usuario.type(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), 'Imagem normal, sem alterações.')
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.setItem('radix-guia-laudo-visto', '1') // o guia "Como laudar" ja foi visto
  window.history.replaceState(null, '', '/curadoria')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('permissao por perfil', () => {
  it('sem login: vai para o login sem pedir a fila', async () => {
    const servidor = servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<CuradoriaPage />)
    expect(screen.getByText('Carregando...')).toBeTruthy()
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/login'))
    expect(servidor.pedidos.map((p) => p.caminho)).toEqual(['/auth/me'])
  })

  it.each(['estudante', 'pesquisador', 'suporte'])('%s: vai para "acesso negado" sem pedir a fila', async (perfil) => {
    const servidor = servidorFalso({ 'GET /auth/me': { corpo: { ...CURADOR, perfil } } })
    montarTela(<CuradoriaPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/curadoria'))
    expect(servidor.pedidos.map((p) => p.caminho)).toEqual(['/auth/me'])
  })

  it.each(['curador', 'administrador'])('%s: a 1a imagem da fila abre sozinha (cria a ficha) e a posicao aparece', async (perfil) => {
    const servidor = await abrirComFicha(rotasPadrao({ 'GET /auth/me': { corpo: { ...CURADOR, perfil } } }))
    expect(servidor.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/curation/301', corpo: {} })
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    expect((await screen.findByTestId('visualizador')).textContent).toBe('1.1')
    expect(within(ficha_()).getByText('tipo: periapical')).toBeTruthy()
    // curador/admin: pede as segundas opinioes respondidas; tem Aprovar
    expect(servidor.pedidos.some((p) => p.caminho === '/curation/reviews/answered')).toBe(true)
    expect(botao('✓ Aprovar')).toBeTruthy()
    expect(within(ficha_()).queryByRole('button', { name: 'Enviar ao curador' })).toBeNull()
  })

  it('professor: so a fila dele, aviso do modo professor e "Enviar ao curador" no lugar de Aprovar', async () => {
    const servidor = await abrirComFicha(
      rotasPadrao({
        'GET /auth/me': { corpo: { ...CURADOR, perfil: 'professor' } },
        'GET /curation/professor/fila': { corpo: { itens: [IMAGEM(301)], total_pendentes: 1 } },
      })
    )
    expect(servidor.pedidos.some((p) => p.caminho.startsWith('/curation/pending'))).toBe(false)
    expect(servidor.pedidos.some((p) => p.caminho === '/curation/reviews/answered')).toBe(false)
    expect(screen.getByText(/Você está marcando as imagens que você enviou/)).toBeTruthy()
    expect(botao('Enviar ao curador')).toBeTruthy()
    expect(botao('Guardar em Minhas imagens')).toBeTruthy()
    expect(within(ficha_()).queryByRole('button', { name: '✓ Aprovar' })).toBeNull()
  })
})

describe('ciência do texto na imagem (RDX-338)', () => {
  const aviso = () => screen.queryByRole('dialog', { name: 'Confira a imagem antes de validar.' })
  it('segura a voz até a pessoa marcar e continuar; ampliar a imagem não pergunta de novo; a próxima imagem pergunta', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { texto_na_imagem: 'tarjado', texto_regioes: 2 }) }, 'GET /curation/502': { corpo: ficha(502, { texto_na_imagem: null }) } }))
    expect(aviso()).toBeTruthy()
    expect(voz.at(-1)!.emEspera).toBe(true)
    await usuario.click(screen.getByRole('checkbox', { name: /Estou ciente/ }))
    await usuario.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(aviso()).toBeNull()
    expect(voz.at(-1)!.emEspera).toBe(false)
    await usuario.click(screen.getByRole('button', { name: 'ampliar a imagem' }))
    expect(aviso()).toBeNull()
    await usuario.click(screen.getByRole('button', { name: 'ampliar a imagem' }))
    expect(aviso()).toBeNull()
    await usuario.click(screen.getAllByRole('button', { name: /Próxima imagem/ })[0])
    await waitFor(() => expect(aviso()).toBeTruthy())
    expect((screen.getByRole('checkbox', { name: /Estou ciente/ }) as HTMLInputElement).checked).toBe(false)
  })

  it('imagem sem texto: o aviso não aparece em nenhum momento da abertura', async () => {
    let apareceu = false
    const vigia = new MutationObserver(() => { apareceu ||= !!aviso() })
    vigia.observe(document.body, { childList: true, subtree: true })
    await abrirComFicha(rotasPadrao())
    await screen.findByTestId('visualizador')
    vigia.disconnect()
    expect(apareceu).toBe(false)
    expect(voz.at(-1)!.emEspera).toBe(false)
  })
})

describe('fila', () => {
  it('fila vazia: "Nenhuma imagem pendente." e nenhuma ficha aberta', async () => {
    const servidor = await abrir(rotasPadrao({ [FILA]: { corpo: { itens: [], total_pendentes: 0 } } }))
    expect(await screen.findByText('Nenhuma imagem pendente.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull()
    expect(servidor.alteracoes()).toEqual([])
  })

  it.each([
    ['recusa com motivo', { status: 500, corpo: { detail: 'Orthanc indisponível.' } }, 'Orthanc indisponível.'],
    ['sem conexao', 'SEM_CONEXAO' as const, 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'],
  ])('erro ao carregar a fila (%s): mostra na fila, sem mandar para o login', async (_caso, resposta, mensagem) => {
    await abrir(rotasPadrao({ [FILA]: resposta }))
    expect((await screen.findByRole('alert')).textContent).toBe(mensagem)
    expect(roteador.push).not.toHaveBeenCalled()
  })

  it('sessao expirada (401) na fila: vai para o login', async () => {
    servidorFalso(rotasPadrao({ [FILA]: { status: 401 } }))
    montarTela(<CuradoriaPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/login'))
  })

  it('a imagem nao abre (recusa ao criar a ficha): mostra o motivo e a fila continua', async () => {
    await abrir(rotasPadrao({ 'POST /curation/301': { status: 409, corpo: { detail: 'Imagem já tem ficha aberta por outra pessoa.' } } }))
    expect((await screen.findByRole('alert')).textContent).toBe('Imagem já tem ficha aberta por outra pessoa.')
    expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull()
  })

  it('a ficha criada nao carrega: avisa', async () => {
    await abrir(rotasPadrao({ 'GET /curation/501': { status: 500 } }))
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível carregar a ficha criada.')
  })

  it('endereco ?editar=&ref= (editar depois do envio) abre ESSA ficha, sem criar outra', async () => {
    window.history.replaceState(null, '', '/curadoria?editar=777&ref=1777')
    const servidor = await abrir(rotasPadrao({
      'GET /curation/777': { corpo: ficha(777, { status: 'aprovada', genero: 'feminino', idade_min: 20, idade_max: 30, regioes_imagem: ['periapice'] }) },
      'GET /curation/1777/viewer-url': { corpo: { abrivel: true, study_instance_uid: '7.7' } },
    }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    expect((within(ficha_()).getByRole('combobox', { name: 'Gênero' }) as HTMLSelectElement).value).toBe('feminino')
    expect(servidor.alteracoes()).toEqual([]) // nao criou ficha nova
    expect((await screen.findByTestId('visualizador')).textContent).toContain('7.7')
  })
})

describe('salvar e aprovar', () => {
  it('"Salvar" grava a ficha (o que esta na tela) e passa para a proxima imagem', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao())
    await usuario.click(within(ficha_()).getByRole('checkbox', { name: 'Anonimização validada' }))
    await usuario.type(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), 'Texto de teste.')
    await usuario.click(botao('Salvar'))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    const patch = servidor.alteracoes().find((p) => p.metodo === 'PATCH')
    expect(patch?.caminho).toBe('/curation/501')
    expect(patch?.corpo).toMatchObject({ tipo_radiografia: 'periapical', descricao_didatica: 'Texto de teste.', anonimizacao_validada: true, marcacoes: [], achados: [] })
    expect(patch?.corpo).toMatchObject({ genero: null, idade_min: null, qualidade_tecnica: null }) // vazio vai como null: e assim que se apaga (RDX-269)
    expect(servidor.alteracoes().some((p) => p.metodo === 'POST' && p.caminho === '/curation/302')).toBe(true)
  })

  it('denticao, odontograma de situacao e estruturas vao e voltam do servidor (panoramica)', async () => {
    const usuario = userEvent.setup()
    const extra = { tipo_radiografia: 'panoramica', denticao: 'mista', situacao_dentes: { '55': ['carie'] }, estruturas_extradentais: ['sialolito'] }
    const servidor = await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, extra) } }))
    await usuario.click(botao('Salvar'))
    await waitFor(() => expect(servidor.alteracoes().some((p) => p.metodo === 'PATCH')).toBe(true))
    const patch = servidor.alteracoes().find((p) => p.metodo === 'PATCH')
    expect(patch?.corpo).toMatchObject({ denticao: 'mista', situacao_dentes: { '55': ['carie'] }, estruturas_extradentais: ['sialolito'] })
  })

  it('fora da panoramica as estruturas vao vazias (o servidor so aceita na panoramica)', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { estruturas_extradentais: ['sialolito'] }) } }))
    await usuario.click(botao('Salvar'))
    await waitFor(() => expect(servidor.alteracoes().some((p) => p.metodo === 'PATCH')).toBe(true))
    const patch = servidor.alteracoes().find((p) => p.metodo === 'PATCH')
    expect(patch?.corpo).toMatchObject({ estruturas_extradentais: [], situacao_dentes: {} })
    expect(patch?.corpo).toMatchObject({ denticao: null })
  })

  it('erro de validacao (422) ao salvar: mostra o campo recusado e fica na mesma imagem', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({
      'PATCH /curation/501': { status: 422, corpo: { detail: [{ loc: ['body', 'idade_min'], msg: 'Value error, idade inválida' }] } },
    }))
    await usuario.click(botao('Salvar'))
    expect((await within(ficha_()).findByRole('alert')).textContent).toBe('Não foi possível salvar o rascunho. (idade_min) idade inválida')
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
  })

  it('servidor fora do ar ao salvar: avisa que nao respondeu', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({ 'PATCH /curation/501': 'SEM_CONEXAO' }))
    await usuario.click(botao('Salvar'))
    expect((await within(ficha_()).findByRole('alert')).textContent).toMatch(/^Não foi possível salvar o rascunho\. O servidor não respondeu/)
  })

  it('aprovar sem a anonimizacao validada: a conferencia BLOQUEIA e nada e enviado', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao())
    await usuario.click(botao('✓ Aprovar'))
    const conferencia = screen.getByRole('dialog', { name: 'Conferência antes de aprovar' })
    expect(within(conferencia).getByText('Há itens obrigatórios pendentes. Corrija para poder aprovar.')).toBeTruthy()
    expect(within(conferencia).getByText('Anonimização não validada.')).toBeTruthy()
    expect((within(conferencia).getByRole('button', { name: 'Aprovar mesmo assim' }) as HTMLButtonElement).disabled).toBe(true)
    await usuario.click(within(conferencia).getByRole('button', { name: 'Voltar e revisar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(servidor.alteracoes().filter((p) => p.caminho.includes('approve'))).toEqual([])
  })

  it('so avisos na conferencia: "Aprovar mesmo assim" salva, aprova e passa para a proxima', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao({ 'POST /curation/501/approve': { corpo: { status: 'aprovada' } } }))
    await preencherObrigatorios(usuario)
    await usuario.click(botao('✓ Aprovar'))
    const conferencia = screen.getByRole('dialog', { name: 'Conferência antes de aprovar' })
    expect(within(conferencia).getByText(/Encontramos pontos que podem estar faltando/)).toBeTruthy()
    expect(within(conferencia).queryByText('OBRIGATÓRIO')).toBeNull()
    await usuario.click(within(conferencia).getByRole('button', { name: 'Aprovar mesmo assim' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    const ordem = servidor.alteracoes().map((p) => `${p.metodo} ${p.caminho}`)
    expect(ordem.indexOf('PATCH /curation/501')).toBeLessThan(ordem.indexOf('POST /curation/501/approve'))
    expect(servidor.alteracoes().find((p) => p.caminho === '/curation/501/approve')?.corpo).toEqual({ anonimizacao_validada: true })
  })

  it('o servidor recusa a aprovacao: mostra o motivo e fica na mesma imagem', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({ 'POST /curation/501/approve': { status: 400, corpo: { detail: 'Ficha sem tipo de exame.' } } }))
    await preencherObrigatorios(usuario)
    await usuario.click(botao('✓ Aprovar'))
    await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aprovar mesmo assim' }))
    expect((await within(ficha_()).findByRole('alert')).textContent).toBe('Ficha sem tipo de exame.')
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
  })

  it('ultima imagem aprovada: a ficha fecha e a fila e pedida de novo', async () => {
    const usuario = userEvent.setup()
    const rotas = rotasPadrao({
      [FILA]: { corpo: { itens: [IMAGEM(301)], total_pendentes: 1 } },
      'POST /curation/501/approve': { corpo: {} },
    })
    const servidor = await abrirComFicha(rotas)
    await preencherObrigatorios(usuario)
    rotas[FILA] = { corpo: { itens: [], total_pendentes: 0 } }
    await usuario.click(botao('✓ Aprovar'))
    await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aprovar mesmo assim' }))
    expect(await screen.findByText('Nenhuma imagem pendente.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull()
    expect(servidor.pedidos.filter((p) => p.caminho === '/curation/pending?skip=0&limit=50')).toHaveLength(2)
  })

  it('setas: "Proxima imagem" abre a seguinte e "Imagem anterior" fica travada sem pendentes antes', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao())
    expect((screen.getByRole('button', { name: 'Imagem anterior' }) as HTMLButtonElement).disabled).toBe(true)
    await usuario.click(screen.getByRole('button', { name: 'Próxima imagem' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    expect((screen.getByRole('button', { name: 'Próxima imagem' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('"Imagem anterior" volta para a imagem aberta antes, e nao para uma ja aprovada (RDX-279)', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({ 'POST /curation/501/approve': { corpo: {} } }))
    const anterior = () => screen.getByRole('button', { name: 'Imagem anterior' }) as HTMLButtonElement
    await usuario.click(screen.getByRole('button', { name: 'Próxima imagem' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    expect(anterior().disabled).toBe(false)
    await usuario.click(anterior())
    await waitFor(() => expect(screen.getByText('Imagem 1 de 2')).toBeTruthy())
    await preencherObrigatorios(usuario)
    await usuario.click(botao('✓ Aprovar'))
    await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aprovar mesmo assim' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    expect(anterior().disabled).toBe(true)
  })

  it('voltar logo para uma imagem nunca salva espera o servidor solta-la, para nao perder a ficha reaberta (RDX-279)', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({ 'POST /curation/501/soltar': { status: 204 } }))
    const ordem: string[] = []
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => {
      if (String(u).endsWith('/501/soltar')) { await new Promise((r) => setTimeout(r, 400)); ordem.push('soltou') }
      if (String(u).endsWith('/curation/301')) ordem.push('reabriu')
      return direto(u, i)
    }))
    await usuario.click(screen.getByRole('button', { name: 'Próxima imagem' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    await usuario.click(screen.getByRole('button', { name: 'Imagem anterior' }))
    await waitFor(() => expect(screen.getByText('Imagem 1 de 2')).toBeTruthy(), { timeout: 3000 })
    expect(ordem.slice(0, 2)).toEqual(['soltou', 'reabriu'])
  })

  it('imagem que o servidor recusa (409) sai do alcance das setas (RDX-279)', async () => {
    const usuario = userEvent.setup()
    const rotas = rotasPadrao({ 'POST /curation/501/soltar': { status: 204 } })
    await abrirComFicha(rotas)
    await usuario.click(screen.getByRole('button', { name: 'Próxima imagem' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    rotas['POST /curation/301'] = { status: 409, corpo: { detail: 'Reservada por outro curador.' } }
    await usuario.click(screen.getByRole('button', { name: 'Imagem anterior' }))
    expect(await screen.findByText('Reservada por outro curador.')).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('button', { name: 'Imagem anterior' }) as HTMLButtonElement).disabled).toBe(true))
  })
})

// desde 23/11/2026 "Descartar" fica na linha do titulo (fora da ficha)
describe('descartar e pedir segunda opiniao (motivo obrigatorio)', () => {
  it.each([
    ['Descartar', 'Descartar ficha', 'discard'],
    ['Solicitar segunda opinião', 'Solicitar segunda opinião', 'request-review'],
  ])('"%s": exige o motivo, envia e passa para a proxima', async (botaoNome, titulo, rota) => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao({ [`POST /curation/501/${rota}`]: { corpo: {} } }))
    await usuario.click(screen.getAllByRole('button', { name: botaoNome })[0])
    const janela = screen.getByRole('heading', { name: titulo }).closest('div') as HTMLElement
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    expect(within(janela).getByRole('alert').textContent).toBe('Informe um motivo.')
    await usuario.type(within(janela).getByRole('textbox'), '  Imagem duplicada.  ')
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    expect(servidor.alteracoes().find((p) => p.caminho === `/curation/501/${rota}`)?.corpo).toEqual({ motivo: 'Imagem duplicada.' })
  })

  it('erro ao descartar: o motivo do servidor aparece na janela; "Cancelar" fecha', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({ 'POST /curation/501/discard': { status: 403, corpo: { detail: 'Só o curador da ficha pode descartar.' } } }))
    await usuario.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
    const janela = screen.getByRole('heading', { name: 'Descartar ficha' }).closest('div') as HTMLElement
    await usuario.type(within(janela).getByRole('textbox'), 'Teste.')
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    expect((await within(janela).findByRole('alert')).textContent).toBe('Só o curador da ficha pode descartar.')
    await usuario.click(within(janela).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('heading', { name: 'Descartar ficha' })).toBeNull()
  })
})

describe('professor: sugestao ao curador', () => {
  const rotasProfessor = (extra: Record<string, Rota> = {}) =>
    rotasPadrao({
      'GET /auth/me': { corpo: { ...CURADOR, perfil: 'professor' } },
      'GET /curation/professor/fila': { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2 } },
      ...extra,
    })

  it.each([
    ['Enviar ao curador', 'enviar-sugestao', /Enviada ao curador/],
    ['Guardar em Minhas imagens', 'guardar-para-mim', /Guardada em Minhas imagens/],
  ])('"%s": salva, envia e avisa', async (nome, acao, aviso) => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasProfessor({ [`POST /curation/501/${acao}`]: { corpo: {} } }))
    await usuario.click(botao(nome))
    expect((await screen.findByRole('status')).textContent).toMatch(aviso)
    const ordem = servidor.alteracoes().map((p) => `${p.metodo} ${p.caminho}`)
    expect(ordem).toContain('PATCH /curation/501')
    expect(ordem.indexOf('PATCH /curation/501')).toBeLessThan(ordem.indexOf(`POST /curation/501/${acao}`))
  })

  it('erro ao enviar a sugestao: avisa na ficha', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasProfessor({ 'POST /curation/501/enviar-sugestao': { status: 500, corpo: {} } }))
    await usuario.click(botao('Enviar ao curador'))
    expect((await within(ficha_()).findByRole('alert')).textContent).toBe('Não foi possível concluir. Tente de novo.')
  })
})

// RDX-274: a recusa que chega com outra ficha ja aberta aparecia nela, como se fosse dela
describe('erro que chega depois de trocar de imagem', () => {
  const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  const PRONTA = { salvo_em: '2026-12-30T13:54:22Z', genero: 'feminino', anonimizacao_validada: true, qualidade_tecnica: 'boa' }
  const PROFESSOR = {
    'GET /auth/me': { corpo: { ...CURADOR, perfil: 'professor' } },
    'GET /curation/professor/fila': { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2 } },
  }
  /** o servidor demora 500 ms no pedido `lento`, e nesse meio tempo a pessoa vai para a imagem 2 */
  async function sairNoMeio(lento: string, extra: Record<string, Rota>, clicar: () => void | Promise<void>, abrirDemora = 0) {
    const avisar = vi.fn()
    vi.stubGlobal('alert', avisar)
    const servidor = await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, PRONTA) }, ...extra }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith(lento) && i?.method !== undefined && i.method !== 'GET') await esperar(500); if (abrirDemora && u.endsWith('/curation/302')) await esperar(abrirDemora); return direto(u, i) }))
    await clicar()
    await waitFor(() => expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.some(([u]) => String(u).endsWith(lento))).toBe(true))
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    await waitFor(() => expect(avisar).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(within(ficha_()).queryByRole('alert')).toBeNull()
    return { aviso: avisar.mock.calls[0][0] as string, servidor }
  }
  const aprovar = () => {
    fireEvent.click(botao(/aprovar/i))
    const mesmoAssim = screen.queryByRole('button', { name: 'Aprovar mesmo assim' })
    if (mesmoAssim) fireEvent.click(mesmoAssim)
  }

  it('aprovacao recusada: a janela diz de qual imagem e', async () => {
    const { aviso } = await sairNoMeio('/501/approve', { 'POST /curation/501/approve': { status: 409, corpo: { detail: 'A ficha já foi finalizada.' } } }, aprovar)
    expect(aviso).toBe('Sobre a imagem 1: A ficha já foi finalizada. Abra essa imagem de novo e confira.')
  })

  it('aprovacao sem resposta do servidor', async () => {
    const { aviso } = await sairNoMeio('/501/approve', { 'POST /curation/501/approve': 'SEM_CONEXAO' }, aprovar)
    expect(aviso).toMatch(/^Sobre a imagem 1: Não foi possível aprovar a ficha\. O servidor não respondeu/)
  })

  it.each([['recusada', { status: 500, corpo: {} } as Rota], ['sem resposta', 'SEM_CONEXAO' as Rota]])('sugestao do professor %s', async (_nome, rota) => {
    const { aviso } = await sairNoMeio('/501/enviar-sugestao', { ...PROFESSOR, 'POST /curation/501/enviar-sugestao': rota }, () => fireEvent.click(botao('Enviar ao curador')))
    expect(aviso).toBe('Sobre a imagem 1: Não foi possível concluir. Tente de novo. ' + (rota === 'SEM_CONEXAO' ? 'O pedido pode ter sido concluído mesmo assim: confira antes de repetir. ' : '') + 'Abra essa imagem de novo e confira.')
  })

  it('a recusa que chega enquanto a outra imagem ainda abre nao some', async () => {
    const { aviso } = await sairNoMeio('/501/approve', { 'POST /curation/501/approve': { status: 409, corpo: { detail: 'Recusada.' } } }, aprovar, 1200)
    expect(aviso).toBe('Sobre a imagem 1: Recusada. Abra essa imagem de novo e confira.')
  })

  it('modo de curadoria recusado', async () => {
    const { aviso } = await sairNoMeio('/curation/501', { 'PATCH /curation/501': { status: 422, corpo: { detail: 'Modo recusado.' } } }, () => fireEvent.click(screen.getByRole('button', { name: 'Só anonimização e região' })))
    expect(aviso).toBe('Sobre a imagem 1: Modo recusado. Abra essa imagem de novo e confira.')
  })

  const descartar = async () => {
    const usuario = userEvent.setup()
    await usuario.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
    const janela = await screen.findByRole('dialog')
    await usuario.type(within(janela).getByRole('textbox'), 'Da 501.')
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    fireEvent.click(within(janela).getByRole('button', { name: 'Cancelar' }))
  }
  it('descarte recusado depois de cancelar a janela e trocar de imagem', async () => {
    const { aviso } = await sairNoMeio('/501/discard', { 'POST /curation/501/discard': { status: 403, corpo: { detail: 'Descarte recusado.' } } }, descartar)
    expect(aviso).toBe('Sobre a imagem 1: Descarte recusado. Abra essa imagem de novo e confira.')
  })

  it('descarte recusado enquanto a outra imagem ainda abre', async () => {
    const { aviso } = await sairNoMeio('/501/discard', { 'POST /curation/501/discard': { status: 403, corpo: { detail: 'Descarte recusado.' } } }, descartar, 1200)
    expect(aviso).toBe('Sobre a imagem 1: Descarte recusado. Abra essa imagem de novo e confira.')
  })

  it('descarte recusado depois de cancelar, sem sair da imagem: o motivo aparece na ficha', async () => {
    await abrirComFicha(rotasPadrao({ 'POST /curation/501/discard': { status: 403, corpo: { detail: 'Descarte recusado.' } } }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/discard')) await esperar(200); return direto(u, i) }))
    await descartar()
    expect((await within(ficha_()).findByRole('alert')).textContent).toBe('Descarte recusado.')
  })

  it.each([[true], [false]])('janela de motivo da 501 (confirmada: %s) nao fica aberta sobre a 502', async (confirmar) => {
    const servidor = await abrirComFicha(rotasPadrao({ 'POST /curation/501/discard': { corpo: {} }, 'POST /curation/502/discard': { corpo: {} } }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/curation/302')) await esperar(600); if (u.endsWith('/discard')) await esperar(1000); return direto(u, i) }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
    const janela = await screen.findByRole('dialog')
    fireEvent.change(within(janela).getByRole('textbox'), { target: { value: 'Da 501.' } })
    if (confirmar) fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await esperar(1200)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(servidor.alteracoes().filter((x) => x.caminho.endsWith('/discard')).map((x) => x.caminho)).toEqual(confirmar ? ['/curation/501/discard'] : [])
    expect(screen.getByText('Imagem 2 de 2')).toBeTruthy()
  })

  it('"Aprovar mesmo assim" da 501 nao fica aberto sobre a 502', async () => {
    await abrirComFicha(rotasPadrao())
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/curation/302')) await esperar(500); return direto(u, i) }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    fireEvent.click(botao(/aprovar/i))
    expect(screen.getByRole('button', { name: 'Aprovar mesmo assim' })).toBeTruthy()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Aprovar mesmo assim' })).toBeNull())
  })

  it('duas recusas durante a abertura: a janela diz as duas', async () => {
    const avisar = vi.fn()
    vi.stubGlobal('alert', avisar)
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, PRONTA) }, 'POST /curation/501/approve': { status: 409, corpo: { detail: 'Aprovação recusada.' } }, 'POST /curation/501/discard': { status: 403, corpo: { detail: 'Descarte recusado.' } } }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/curation/302')) await esperar(1500); if (/approve|discard/.test(u)) await esperar(500); return direto(u, i) }))
    aprovar()
    await descartar()
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await waitFor(() => expect(avisar).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(avisar.mock.calls[0][0]).toMatch(/recusad[ao]\.[^]*recusad[ao]\./)
  })

  it('descarte da 501 que termina com a janela da 502 aberta: a janela e o motivo da 502 ficam', async () => {
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, PRONTA) }, 'POST /curation/501/discard': { corpo: {} } }))
    const direto = globalThis.fetch
    let respondeu = false
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/discard')) { await esperar(1000); respondeu = true } return direto(u, i) }))
    await descartar()
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    fireEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
    fireEvent.change(within(await screen.findByRole('dialog')).getByRole('textbox'), { target: { value: 'Da 502.' } })
    await waitFor(() => expect(respondeu).toBe(true), { timeout: 3000 })
    await esperar(100)
    expect((within(screen.getByRole('dialog')).getByRole('textbox') as HTMLTextAreaElement).value).toBe('Da 502.')
  })

  it('o numero e o do clique, mesmo que o filtro mude a fila antes da recusa', async () => {
    const avisar = vi.fn()
    vi.stubGlobal('alert', avisar)
    const por_tipo = { panoramica: 2, periapical: 1 }
    await abrir(rotasPadrao({
      [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2, por_tipo } },
      'GET /curation/pending?skip=0&limit=50&tipo=panoramica': { corpo: { itens: [IMAGEM(302), IMAGEM(301)], total_pendentes: 2, por_tipo } },
      'GET /curation/501': { corpo: ficha(501, PRONTA) },
      'POST /curation/501/approve': { status: 409, corpo: { detail: 'Recusada.' } },
    }))
    fireEvent.click(await screen.findByRole('button', { name: /^Todas/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    const direto = globalThis.fetch
    const filtro = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/approve')) await esperar(1500); if (u.includes('tipo=panoramica')) filtro(); return direto(u, i) }))
    aprovar()
    await esperar(200)
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    fireEvent.change(screen.getByRole('combobox', { name: 'Modalidade' }), { target: { value: 'panoramica' } })
    await waitFor(() => expect(filtro).toHaveBeenCalled())
    await waitFor(() => expect(avisar).toHaveBeenCalledWith('Sobre a imagem 1: Recusada. Abra essa imagem de novo e confira.'), { timeout: 3000 })
    window.history.replaceState(null, '', '/curadoria')
  })

  it('aprovacao recusada sem sair: continua na ficha, sem janela', async () => {
    const avisar = vi.fn()
    vi.stubGlobal('alert', avisar)
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, PRONTA) }, 'POST /curation/501/approve': { status: 409, corpo: { detail: 'Recusada.' } } }))
    aprovar()
    expect((await within(ficha_()).findByRole('alert')).textContent).toBe('Recusada.')
    expect(avisar).not.toHaveBeenCalled()
  })

  it('dois envios seguidos do professor: vale um', async () => {
    const servidor = await abrirComFicha(rotasPadrao({ ...PROFESSOR, 'GET /curation/501': { corpo: ficha(501, PRONTA) }, 'POST /curation/501/enviar-sugestao': { corpo: {} }, 'POST /curation/501/guardar-para-mim': { corpo: {} } }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'PATCH') await esperar(100); return direto(u, i) }))
    fireEvent.click(botao('Enviar ao curador'))
    fireEvent.click(within(ficha_()).getAllByRole('button').find((b) => /Guardar em Minhas imagens/.test(b.textContent ?? ''))!)
    await esperar(1200)
    expect(servidor.alteracoes().filter((p) => /enviar-sugestao|guardar-para-mim/.test(p.caminho)).map((p) => p.caminho)).toEqual(['/curation/501/enviar-sugestao'])
  })

  it.each([['aprovar', '/approve', aprovar], ['enviar a sugestao', '/enviar-sugestao', () => fireEvent.click(botao('Enviar ao curador'))], ['descartar', '/discard', descartar]] as const)('%s tem limite de tempo: sem ele, os botoes ficavam presos', async (_nome, caminho, clicar) => {
    await abrirComFicha(rotasPadrao({ ...(caminho === '/enviar-sugestao' ? PROFESSOR : {}), 'GET /curation/501': { corpo: ficha(501, PRONTA) }, [`POST /curation/501${caminho}`]: { corpo: {} } }))
    const direto = globalThis.fetch
    const sinais: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith(caminho)) sinais.push(i?.signal); return direto(u, i) }))
    await clicar()
    await waitFor(() => expect(sinais).toHaveLength(1))
    expect(sinais[0]).toBeInstanceOf(AbortSignal)
  })
})

// RDX-277: a imagem e o numero trocavam antes da ficha, e Descartar nesse intervalo valia para a imagem que ja nao se via
describe('enquanto a proxima imagem abre', () => {
  const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  const atrasar = (demora: (u: string, metodo: string) => number) => {
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { const ms = demora(u, i?.method ?? 'GET'); if (ms) await esperar(ms); return direto(u, i) }))
  }
  const proxima = () => fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
  const imagem = () => screen.getByTestId('visualizador').textContent
  const DUAS = {
    'GET /curation/501': { corpo: ficha(501, { descricao_didatica: 'Da 501.' }) },
    'GET /curation/502': { corpo: ficha(502, { descricao_didatica: 'Da 502.' }) },
    'POST /curation/501/soltar': { status: 204 },
  } as Record<string, Rota>

  it('numero, imagem e ficha continuam os da 501, e trocam juntos', async () => {
    await abrirComFicha(rotasPadrao(DUAS))
    await waitFor(() => expect(imagem()).toMatch(/1\.1$/))
    atrasar((u) => (u.endsWith('/curation/502') ? 800 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    await esperar(400)
    expect([screen.queryByText('Imagem 1 de 2') !== null, /1\.1$/.test(imagem()!), within(ficha_()).queryByText('Da 501.') !== null]).toEqual([true, true, true])
    await waitFor(() => expect(within(ficha_()).getByText('Da 502.')).toBeTruthy())
    expect(screen.getByText('Imagem 2 de 2')).toBeTruthy()
    await waitFor(() => expect(imagem()).toMatch(/2\.2$/))
    expect(screen.queryByText(/Abrindo a imagem/)).toBeNull()
  })

  it.each([['POST', '/curation/302'], ['GET', '/curation/502']])('se a abertura falha (%s %s), a 501 continua inteira, nao e solta, e a tela diz', async (metodo, caminho) => {
    const servidor = await abrirComFicha(rotasPadrao({ ...DUAS, [`${metodo} ${caminho}`]: { status: 500, corpo: {} } }))
    await waitFor(() => expect(imagem()).toMatch(/1\.1$/))
    proxima()
    expect((await screen.findAllByRole('alert')).some((a) => /Não foi possível (abrir|carregar)/.test(a.textContent ?? ''))).toBe(true)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    expect(imagem()).toMatch(/1\.1$/)
    expect(within(ficha_()).getByText('Da 501.')).toBeTruthy()
    expect(servidor.alteracoes().some((p) => p.caminho.endsWith('/soltar'))).toBe(false)
    expect((screen.getAllByRole('button', { name: 'Próxima imagem' })[0] as HTMLButtonElement).disabled).toBe(false) // da para tentar de novo
  })

  it('ficha nunca salva: e solta quando a outra abre', async () => {
    const servidor = await abrirComFicha(rotasPadrao(DUAS))
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    await waitFor(() => expect(servidor.alteracoes().map((p) => p.caminho)).toContain('/curation/501/soltar'))
  })

  it('nunca salva, e o Salvar falha enquanto a outra abre: fica nela, e quem volta para a fila e a outra', async () => {
    const servidor = await abrirComFicha(rotasPadrao({ ...DUAS, 'PATCH /curation/501': { status: 503, corpo: {} }, 'POST /curation/502/soltar': { status: 204 } }))
    atrasar((u) => (u.endsWith('/curation/302') ? 400 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    fireEvent.change(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), { target: { value: 'Trabalho.' } })
    fireEvent.click(botao('Salvar'))
    await waitFor(() => expect(servidor.alteracoes().map((p) => p.caminho)).toContain('/curation/502/soltar'), { timeout: 3000 })
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    expect(within(ficha_()).getByText('Trabalho.')).toBeTruthy()
    expect(within(ficha_()).getByRole('alert').textContent).toMatch(/Para sair assim mesmo, repita/)
    expect(servidor.alteracoes().map((p) => p.caminho)).not.toContain('/curation/501/soltar')
  })

  it('giro que falha enquanto a outra abre: fica na imagem e diz; repetir sai', async () => {
    await abrirComFicha(rotasPadrao(DUAS))
    atrasar((u) => (u.endsWith('/curation/302') ? 300 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    void filas.at(-1)!(async () => { await esperar(600); return false as unknown as void })
    expect((await within(ficha_()).findByRole('alert', {}, { timeout: 3000 })).textContent).toMatch(/Não foi possível girar/)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
  })

  // RDX-278, das revisoes do PR 849
  const miniaturas = (lista: HTMLElement) => Array.from(lista.querySelectorAll<HTMLButtonElement>('button[style*="height"]:not([aria-label])'))
  const SALVA = { ...DUAS, 'GET /curation/501': { corpo: ficha(501, { descricao_didatica: 'Da 501.', salvo_em: '2026-12-30T13:54:22Z' }) } } as Record<string, Rota>
  const giro = (ms: number, ok: boolean) => void filas.at(-1)!(async () => { await esperar(ms); return ok as unknown as void })
  const mudarDescricao = (texto: string) => fireEvent.change(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), { target: { value: texto } })

  it('giro falhou, e a pessoa repete logo: a mudanca que ainda nao tinha ido e gravada antes de sair', async () => {
    const servidor = await abrirComFicha(rotasPadrao(SALVA))
    atrasar((u) => (u.endsWith('/curation/302') ? 300 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    giro(500, false)
    mudarDescricao('Mudei.')
    await within(ficha_()).findByRole('alert', {}, { timeout: 3000 })
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    expect(servidor.alteracoes().filter((p) => p.caminho === '/curation/501' && p.metodo === 'PATCH').map((p) => (p.corpo as { descricao_didatica: string }).descricao_didatica)).toEqual(['Mudei.'])
  })

  it('giro que falha e depois da certo nao segura a troca', async () => {
    await abrirComFicha(rotasPadrao(SALVA))
    atrasar((u) => (u.endsWith('/curation/302') ? 600 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    giro(100, false)
    giro(100, true)
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    expect(within(ficha_()).queryByRole('alert')).toBeNull()
  })

  it('so da para repetir depois que a ficha que ia abrir foi solta', async () => {
    const servidor = await abrirComFicha(rotasPadrao({ ...SALVA, 'POST /curation/502/soltar': { status: 204 } }))
    atrasar((u) => (u.endsWith('/curation/302') ? 200 : u.endsWith('/502/soltar') ? 600 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    giro(300, false)
    await within(ficha_()).findByRole('alert', {}, { timeout: 3000 })
    proxima() // ainda soltando: nao vale
    await esperar(900)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    const caminhos = servidor.alteracoes().map((p) => p.caminho)
    expect(caminhos.filter((c) => c.endsWith('/502/soltar'))).toHaveLength(1)
    expect(caminhos.lastIndexOf('/curation/302')).toBeGreaterThan(caminhos.indexOf('/curation/502/soltar'))
  })

  it.each([[{ status: 409, corpo: { detail: 'Reservada por outro curador.' } } as Rota, 'Reservada por outro curador.'], ['SEM_CONEXAO' as Rota, 'Não foi possível abrir esta imagem para curadoria.']])('aprovou, e a proxima nao abriu: volta a lista com o motivo, e da para tentar de novo', async (rota, motivo) => {
    const servidor = await abrirComFicha(rotasPadrao({
      'GET /curation/501': { corpo: ficha(501, { salvo_em: '2026-12-30T13:54:22Z', genero: 'feminino', anonimizacao_validada: true, qualidade_tecnica: 'boa' }) },
      'POST /curation/501/approve': { corpo: {} },
      'POST /curation/302': rota,
    }))
    fireEvent.click(botao(/aprovar/i))
    const mesmoAssim = screen.queryByRole('button', { name: 'Aprovar mesmo assim' })
    if (mesmoAssim) fireEvent.click(mesmoAssim)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull(), { timeout: 3000 })
    expect(await screen.findByText(motivo)).toBeTruthy()
    const lista = await screen.findByRole('region', { name: 'Fila de curadoria' })
    const tentativas = () => servidor.alteracoes().filter((p) => p.caminho === '/curation/302').length
    const antes = tentativas()
    await waitFor(() => expect(miniaturas(lista)).toHaveLength(2))
    fireEvent.click(miniaturas(lista)[1])
    await waitFor(() => expect(tentativas()).toBe(antes + 1))
    expect(servidor.alteracoes().some((p) => p.caminho.endsWith('/soltar'))).toBe(false)
  })

  it('ultima da fila: o giro falhou com a Anterior abrindo, e Salvar nao apaga essa falha', async () => {
    await abrir(rotasPadrao({
      ...DUAS, 'POST /curation/301': { status: 500, corpo: {} },
      'GET /curation/502': { corpo: ficha(502, { descricao_didatica: 'Da 502.', salvo_em: '2026-12-30T13:54:22Z' }) }, 'POST /curation/501/soltar': { status: 204 },
    })) // a 1a nao abre: a pessoa comeca pela 2a
    const lista = await screen.findByRole('region', { name: 'Fila de curadoria' })
    await waitFor(() => expect(miniaturas(lista)[1]?.disabled).toBe(false))
    fireEvent.click(miniaturas(lista)[1])
    await waitFor(() => expect(within(ficha_()).getByText('Da 502.')).toBeTruthy())
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => {
      if (u.endsWith('/curation/301')) { await esperar(700); return new Response(JSON.stringify({ curation_id: 501 }), { status: 201 }) }
      return direto(u, i)
    }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Imagem anterior' })[0])
    await screen.findByText('Abrindo a imagem 1…')
    giro(50, false)
    fireEvent.click(botao('Salvar'))
    expect((await within(ficha_()).findByRole('alert', {}, { timeout: 3000 })).textContent).toMatch(/Não foi possível girar/)
    expect(within(ficha_()).getByText('Da 502.')).toBeTruthy()
  }, 12_000)

  it('filtro trocado com uma imagem aberta: o numero e o da fila nova', async () => {
    const por_tipo = { panoramica: 1, periapical: 2 }
    await abrir(rotasPadrao({
      ...DUAS,
      [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 3, por_tipo } },
      'GET /curation/pending?skip=0&limit=50&tipo=panoramica': { corpo: { itens: [IMAGEM(302)], total_pendentes: 1, por_tipo } },
      'GET /curation/pending?skip=0&limit=50&tipo=periapical': { corpo: { itens: [IMAGEM(303), IMAGEM(304)], total_pendentes: 2, por_tipo } },
      'POST /curation/303': { status: 201, corpo: { curation_id: 503 } },
      'GET /curation/503': { corpo: ficha(503, { descricao_didatica: 'Da 503.' }) },
      'GET /curation/303/viewer-url': { corpo: { abrivel: false } },
      'POST /curation/502/soltar': { status: 204 },
    }))
    fireEvent.click(await screen.findByRole('button', { name: /^Todas/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 3')).toBeTruthy())
    const filtrar = (tipo: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Modalidade' }), { target: { value: tipo } })
    filtrar('panoramica')
    await waitFor(() => expect(screen.getByText('Imagem 1 de 1')).toBeTruthy())
    filtrar('periapical') // a aberta nao esta nesta fila
    await waitFor(() => expect(screen.queryByText(/^Imagem \d de \d$/)).toBeNull())
    proxima()
    await waitFor(() => expect(within(ficha_()).getByText('Da 503.')).toBeTruthy())
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    window.history.replaceState(null, '', '/curadoria')
  })

  describe('modalidade trocada com uma imagem aberta (RDX-349)', () => {
    const por_tipo = { panoramica: 1, periapical: 2 }
    const DE_ANTES = /^Esta imagem é a de antes da troca/
    const PERIAPICAL = 'GET /curation/pending?skip=0&limit=50&tipo=periapical'
    const PANORAMICA = 'GET /curation/pending?skip=0&limit=50&tipo=panoramica'
    const filtrar = (tipo: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Modalidade' }), { target: { value: tipo } })
    async function comTodas(extra: Record<string, Rota> = {}) {
      const servidor = await abrir(rotasPadrao({
        ...DUAS,
        [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 3, por_tipo } },
        [PANORAMICA]: { corpo: { itens: [IMAGEM(301)], total_pendentes: 1, por_tipo } },
        [PERIAPICAL]: { corpo: { itens: [IMAGEM(303), IMAGEM(304)], total_pendentes: 2, por_tipo } },
        'GET /curation/pending?skip=0&limit=50&tipo=oclusal': { corpo: { itens: [], total_pendentes: 0, por_tipo } },
        'POST /curation/303': { status: 201, corpo: { curation_id: 503 } },
        'GET /curation/503': { corpo: ficha(503, { descricao_didatica: 'Da 503.' }) },
        'GET /curation/303/viewer-url': { corpo: { abrivel: false } },
        'POST /curation/501/soltar': { status: 204 },
        ...extra,
      }))
      fireEvent.click(await screen.findByRole('button', { name: /^Todas/ }))
      await screen.findByRole('region', { name: 'ficha simplificada' })
      return servidor
    }

    it('a aberta continua, a tela diz que ela e a de antes, e o botao abre a 1a da escolhida', async () => {
      const servidor = await comTodas({ 'GET /curation/501': { corpo: ficha(501, { salvo_em: '2026-12-30T13:54:22Z', descricao_didatica: 'Da 501.' }) } })
      expect(screen.queryByText(DE_ANTES)).toBeNull()
      const descricao = within(ficha_()).getByRole('textbox', { name: 'Descrição didática' })
      fireEvent.change(descricao, { target: { value: 'Mudei agora.' } })
      filtrar('periapical')
      expect(await screen.findByText(DE_ANTES)).toBeTruthy()
      expect((within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }) as HTMLTextAreaElement).value).toBe('Mudei agora.')
      fireEvent.click(screen.getByRole('button', { name: 'Abrir a primeira de Periapical' }))
      await waitFor(() => expect(within(ficha_()).getByText('Da 503.')).toBeTruthy())
      expect(screen.queryByText(DE_ANTES)).toBeNull()
      // o que foi escrito na 501 foi gravado antes de sair dela
      const gravada = servidor.alteracoes().find((p) => p.metodo === 'PATCH' && p.caminho === '/curation/501')
      expect((gravada?.corpo as { descricao_didatica: string }).descricao_didatica).toBe('Mudei agora.')
    })

    it('a aberta tambem e da escolhida: sem aviso', async () => {
      await comTodas()
      filtrar('panoramica')
      await waitFor(() => expect(screen.getByText('Imagem 1 de 1')).toBeTruthy())
      expect(screen.queryByText(DE_ANTES)).toBeNull()
    })

    it('escolhida sem imagens: avisa, sem botao; voltar para Todas tira o aviso', async () => {
      await comTodas()
      filtrar('oclusal')
      expect((await screen.findByText(DE_ANTES)).textContent).toContain('Não há imagem de Oclusal na fila.')
      expect(screen.queryByRole('button', { name: /^Abrir a primeira/ })).toBeNull()
      filtrar('')
      await waitFor(() => expect(screen.queryByText(DE_ANTES)).toBeNull())
    })

    it('trocou enquanto outra imagem ainda abria: ela abre, e a tela avisa', async () => {
      await comTodas()
      atrasar((u) => (u.endsWith('/curation/302') ? 400 : 0))
      proxima()
      await screen.findByText('Abrindo a imagem 2…')
      filtrar('periapical')
      await waitFor(() => expect(within(ficha_()).getByText('Da 502.')).toBeTruthy())
      expect(await screen.findByText(DE_ANTES)).toBeTruthy()
    })

    it('trocou enquanto a primeira ainda abria: o mesmo', async () => {
      await abrir(rotasPadrao({
        ...DUAS,
        [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 3, por_tipo } },
        [PERIAPICAL]: { corpo: { itens: [IMAGEM(303)], total_pendentes: 1, por_tipo } },
      }))
      let abrindo = false
      atrasar((u) => { if (!u.endsWith('/curation/301')) return 0; abrindo = true; return 400 })
      fireEvent.click(await screen.findByRole('button', { name: /^Todas/ }))
      await waitFor(() => expect(abrindo).toBe(true))
      filtrar('periapical')
      await screen.findByRole('region', { name: 'ficha simplificada' })
      expect(await screen.findByText(DE_ANTES)).toBeTruthy()
    })

    it('trocou enquanto a Proxima buscava mais imagens: nao pula a 1a da escolhida', async () => {
      const servidor = await comTodas({
        [FILA]: { corpo: { itens: [IMAGEM(301)], total_pendentes: 3, por_tipo } },
        'GET /curation/pending?skip=1&limit=50': { corpo: { itens: [IMAGEM(302)], total_pendentes: 3, por_tipo } },
      })
      atrasar((u) => (u.includes('skip=1') ? 400 : 0))
      proxima()
      filtrar('periapical')
      expect(await screen.findByText(DE_ANTES)).toBeTruthy()
      await esperar(600)
      expect(servidor.alteracoes().map((p) => p.caminho)).toEqual(['/curation/301'])
      expect(within(ficha_()).getByText('Da 501.')).toBeTruthy()
    })

    it.each([['aprovou', 'approve'], ['descartou', 'discard']])('%s, e trocou enquanto a proxima era buscada: a ficha concluida nao fica na tela', async (_o, rota) => {
      const servidor = await comTodas({
        [FILA]: { corpo: { itens: [IMAGEM(301)], total_pendentes: 3, por_tipo } },
        'GET /curation/pending?skip=1&limit=50': { corpo: { itens: [IMAGEM(302)], total_pendentes: 3, por_tipo } },
        'GET /curation/501': { corpo: ficha(501, { anonimizacao_validada: true, genero: 'feminino', qualidade_tecnica: 'boa', descricao_didatica: 'Da 501.' }) },
        [`POST /curation/501/${rota}`]: { corpo: {} },
      })
      let buscando = false
      atrasar((u) => { if (!u.includes('skip=1')) return 0; buscando = true; return 500 })
      if (rota === 'approve') {
        fireEvent.click(botao(/aprovar/i))
        const mesmoAssim = screen.queryByRole('button', { name: 'Aprovar mesmo assim' })
        if (mesmoAssim) fireEvent.click(mesmoAssim)
      } else {
        fireEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
        const janela = await screen.findByRole('dialog')
        fireEvent.change(within(janela).getByRole('textbox'), { target: { value: 'motivo' } })
        fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar' }))
      }
      await waitFor(() => expect(buscando).toBe(true))
      filtrar('periapical')
      await waitFor(() => expect(screen.queryByText('Da 501.')).toBeNull())
      expect(servidor.alteracoes().some((p) => p.caminho.endsWith('/soltar'))).toBe(false)
    })

    it('aberta pelo endereco (?editar=): tambem avisa e abre a 1a da escolhida', async () => {
      window.history.replaceState(null, '', '/curadoria?editar=501&ref=301')
      await abrirComFicha(rotasPadrao({
        ...DUAS,
        [FILA]: { corpo: { itens: [IMAGEM(302)], total_pendentes: 3, por_tipo } },
        [PERIAPICAL]: { corpo: { itens: [IMAGEM(302)], total_pendentes: 1, por_tipo } },
      }))
      filtrar('periapical')
      expect(await screen.findByText(DE_ANTES)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Abrir a primeira de Periapical' }))
      await waitFor(() => expect(within(ficha_()).getByText('Da 502.')).toBeTruthy())
    })

    it('duas trocas seguidas: a resposta atrasada da primeira nao toma o lugar da fila escolhida', async () => {
      await comTodas()
      atrasar((u) => (u.includes('tipo=panoramica') ? 500 : 0))
      filtrar('panoramica')
      filtrar('periapical')
      expect(await screen.findByText(DE_ANTES)).toBeTruthy()
      await esperar(700)
      expect(screen.getByText(DE_ANTES)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Abrir a primeira de Periapical' }))
      await waitFor(() => expect(within(ficha_()).getByText('Da 503.')).toBeTruthy())
      expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    })
  })

  it('Salvar que entra atras de um giro, com a outra ja carregada: a ficha nunca salva nao e solta', async () => {
    const servidor = await abrirComFicha(rotasPadrao(DUAS))
    atrasar((u) => (u.endsWith('/curation/302') ? 200 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    void filas.at(-1)!(async () => { await esperar(700); return true as unknown as void })
    await esperar(400)
    fireEvent.click(botao('Salvar'))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    await esperar(200)
    expect(servidor.alteracoes().filter((p) => /501/.test(p.caminho)).map((p) => p.metodo)).toEqual(['PATCH'])
  })

  it('"Desfazer" do marcador na 502 nao traz as marcacoes da 501', async () => {
    const marca = (id: string) => [{ id, tipo: 'oval', x: 0.1, y: 0.2, largura: 0.3, altura: 0.1 }]
    const servidor = await abrirComFicha(rotasPadrao({
      'GET /curation/501': { corpo: ficha(501, { salvo_em: '2026-12-30T13:54:22Z', marcacoes: marca('da-501') }) },
      'GET /curation/502': { corpo: ficha(502, { salvo_em: '2026-12-30T13:54:22Z', marcacoes: marca('da-502') }) },
    }))
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'desfazer do marcador', hidden: true }))
    fireEvent.click(botao('Salvar'))
    await waitFor(() => expect(servidor.alteracoes().some((p) => p.metodo === 'PATCH')).toBe(true))
    expect(servidor.alteracoes().filter((p) => p.metodo === 'PATCH').map((p) => [p.caminho, (p.corpo as { marcacoes: { id: string }[] }).marcacoes[0].id])).toEqual([['/curation/502', 'da-502']])
  })

  it('salva enquanto a outra abre: nao e mais solta', async () => {
    const servidor = await abrirComFicha(rotasPadrao(DUAS))
    atrasar((u, metodo) => (u.endsWith('/curation/302') ? 400 : metodo === 'PATCH' ? 700 : 0))
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    fireEvent.click(botao('Salvar'))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 4000 })
    await esperar(200)
    expect(servidor.alteracoes().filter((p) => /501/.test(p.caminho)).map((p) => p.metodo)).toEqual(['PATCH'])
  })

  it('endereco da imagem que chega depois da ficha: a imagem antiga nao fica com a ficha nova', async () => {
    await abrirComFicha(rotasPadrao(DUAS))
    await waitFor(() => expect(imagem()).toMatch(/1\.1$/))
    atrasar((u) => (u.endsWith('/302/viewer-url') ? 700 : 0))
    proxima()
    await waitFor(() => expect(within(ficha_()).getByText('Da 502.')).toBeTruthy())
    expect(imagem()).toBe('sem imagem')
    await waitFor(() => expect(imagem()).toMatch(/2\.2$/), { timeout: 3000 })
  })

  it('recusa que chega durante a busca da pagina seguinte da fila nao some', async () => {
    const avisar = vi.fn()
    vi.stubGlobal('alert', avisar)
    await abrirComFicha(rotasPadrao({
      ...DUAS,
      [FILA]: { corpo: { itens: [IMAGEM(301)], total_pendentes: 2 } },
      'GET /curation/pending?skip=1&limit=50': { corpo: { itens: [IMAGEM(302)], total_pendentes: 2 } },
      'POST /curation/501/discard': { status: 403, corpo: { detail: 'Descarte recusado.' } },
    }))
    atrasar((u) => (u.includes('skip=1') ? 1000 : u.endsWith('/discard') ? 500 : 0))
    fireEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
    const janela = await screen.findByRole('dialog')
    fireEvent.change(within(janela).getByRole('textbox'), { target: { value: 'Da 501.' } })
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    fireEvent.click(within(janela).getByRole('button', { name: 'Cancelar' }))
    proxima()
    await waitFor(() => expect(avisar).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(avisar.mock.calls[0][0]).toMatch(/^Sobre a imagem 1: Descarte recusado\./)
  })

  it('segunda opiniao cancelada com o rascunho recusado: a ficha diz que o pedido nao saiu', async () => {
    await abrirComFicha(rotasPadrao({ 'PATCH /curation/501': { status: 500, corpo: {} } }))
    atrasar((_u, metodo) => (metodo === 'PATCH' ? 300 : 0))
    fireEvent.change(within(ficha_()).getByRole('combobox', { name: 'Gênero' }), { target: { value: 'feminino' } })
    fireEvent.click(botao(/segunda opinião/i))
    const janela = await screen.findByRole('dialog')
    fireEvent.change(within(janela).getByRole('textbox'), { target: { value: 'Dúvida.' } })
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    fireEvent.click(within(janela).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(within(ficha_()).getByRole('alert').textContent).toMatch(/Não foi possível concluir.*salvar o rascunho/))
  })
})

// RDX-261: a tela dizia so "Salvo há 0 s", e nao havia como voltar atras sem descartar a imagem
describe('rascunho: dizer que e, e desistir dele', () => {
  const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  const GUARDADO = { salvo_em: new Date().toISOString(), descricao_didatica: 'Do ditado.' }
  const rotas = (extra: Record<string, Rota> = {}) => rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, GUARDADO) }, 'POST /curation/501/desistir': { status: 204 }, ...extra })
  const pedir = async () => {
    fireEvent.click(botao('Desistir do rascunho'))
    return screen.findByRole('button', { name: 'Apagar o rascunho' })
  }
  const caminhos = (s: { alteracoes: () => { caminho: string }[] }) => s.alteracoes().map((p) => p.caminho)

  it('ficha nunca salva nao tem do que desistir; a guardada diz que e rascunho', async () => {
    await abrirComFicha(rotasPadrao())
    expect(within(ficha_()).queryByRole('button', { name: 'Desistir do rascunho' })).toBeNull()
    cleanup()
    await abrirComFicha(rotas())
    expect(within(ficha_()).getByText(/Rascunho guardado há \d+ (s|min)/)).toBeTruthy()
    expect(botao('Desistir do rascunho')).toBeTruthy()
  })

  it.each([[30, 'há 30 s'], [59 * 60 + 40, 'há 59 min'], [3600, 'há 1 h'], [47 * 3600, 'há 47 h'], [20542 * 60, 'há 14 dias']])('guardado ha %i s: a tela diz "%s" (RDX-282)', async (segundos, texto) => {
    const salvo_em = new Date(Date.now() - segundos * 1000).toISOString()
    await abrirComFicha(rotas({ 'GET /curation/501': { corpo: ficha(501, { ...GUARDADO, salvo_em }) } }))
    expect(within(ficha_()).getByText(new RegExp(`Rascunho guardado ${texto}$`))).toBeTruthy()
  })

  it('a tela mostra o numero da ficha e o da imagem aberta (RDX-282)', async () => {
    await abrirComFicha(rotas())
    expect(screen.getByText('Ficha nº 501 · imagem nº 301')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    expect(await screen.findByText('Ficha nº 502 · imagem nº 302')).toBeTruthy()
  })

  it('pergunta antes; "Continuar na ficha" nao apaga nada', async () => {
    const servidor = await abrirComFicha(rotas())
    await pedir()
    fireEvent.click(screen.getAllByRole('button', { name: 'Continuar na ficha' }).at(-1)!)
    await esperar(100)
    expect(caminhos(servidor)).not.toContain('/curation/501/desistir')
    expect(within(ficha_()).getByText('Do ditado.')).toBeTruthy()
  })

  it('confirmado: apaga, avisa e abre a proxima, sem gravar nem soltar a apagada', async () => {
    const servidor = await abrirComFicha(rotas())
    fireEvent.change(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), { target: { value: 'Mudei e desisti.' } })
    fireEvent.click(await pedir())
    expect((await screen.findByRole('status')).textContent).toMatch(/Rascunho apagado\. A imagem voltou para a fila\./)
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    await esperar(2500)
    expect(caminhos(servidor).filter((c) => /501/.test(c))).toEqual(['/curation/501/desistir'])
  }, 10_000)

  it.each([
    ['recusado', { status: 409, corpo: { detail: 'Esta ficha tem pintura.' } } as Rota, /^Esta ficha tem pintura\.$/],
    ['sem resposta', 'SEM_CONEXAO' as Rota, /Não foi possível apagar o rascunho.*confira antes de repetir/],
  ])('%s: continua na ficha, com o motivo, e o que se muda depois ainda e guardado', async (_nome, rota, motivo) => {
    const servidor = await abrirComFicha(rotas({ 'POST /curation/501/desistir': rota }))
    fireEvent.click(await pedir())
    expect((await within(ficha_()).findByRole('alert')).textContent).toMatch(motivo)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    fireEvent.change(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), { target: { value: 'Segue.' } })
    await waitFor(() => expect(caminhos(servidor)).toContain('/curation/501'), { timeout: 4000 })
  }, 10_000)

  it('recusado com uma mudanca ainda por guardar: ela e guardada, sem precisar mexer de novo', async () => {
    const servidor = await abrirComFicha(rotas({ 'POST /curation/501/desistir': { status: 409, corpo: { detail: 'Esta ficha tem pintura.' } } }))
    const direto = globalThis.fetch // a resposta demora mais que a espera do salvamento automatico
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/desistir')) await esperar(2500); return direto(u, i) }))
    fireEvent.change(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), { target: { value: 'Mudei antes.' } })
    fireEvent.click(await pedir())
    await within(ficha_()).findByRole('alert', {}, { timeout: 4000 })
    await waitFor(() => expect(servidor.alteracoes().filter((p) => p.caminho === '/curation/501').at(-1)?.corpo).toMatchObject({ descricao_didatica: 'Mudei antes.' }), { timeout: 4000 })
  }, 10_000)

  it('com a pergunta aberta, a tecla M nao troca a tela por tras', async () => {
    await abrirComFicha(rotas())
    const marcando = () => screen.getByTestId('visualizador').closest('.opacity-0') !== null
    await pedir()
    fireEvent.keyDown(document, { key: 'm' })
    await esperar(50)
    expect(marcando()).toBe(false)
    fireEvent.click(screen.getAllByRole('button', { name: 'Continuar na ficha' }).at(-1)!)
    await esperar(50)
    fireEvent.keyDown(document, { key: 'm' })
    await waitFor(() => expect(marcando()).toBe(true))
  })

  it('ficha que o servidor diz que nao pode ser apagada: o botao nem aparece', async () => {
    await abrirComFicha(rotas({ 'GET /curation/501': { corpo: ficha(501, { ...GUARDADO, pode_desistir: false }) } }))
    expect(within(ficha_()).getByText(/Rascunho guardado há/)).toBeTruthy()
    expect(within(ficha_()).queryByRole('button', { name: 'Desistir do rascunho' })).toBeNull()
  })

  it('apagado, e a proxima nao abre: volta a lista, sem a ficha apagada', async () => {
    await abrirComFicha(rotas({ 'POST /curation/302': { status: 500, corpo: {} } }))
    fireEvent.click(await pedir())
    await waitFor(() => expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull())
    expect(await screen.findByText('Não foi possível abrir esta imagem para curadoria.')).toBeTruthy()
  })

  it('a pergunta aberta na 501 nao apaga a 502, se ela abrir no meio', async () => {
    const servidor = await abrirComFicha(rotas({ 'GET /curation/502': { corpo: ficha(502, GUARDADO) } }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (u.endsWith('/curation/302')) await esperar(400); return direto(u, i) }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    const apagar = await pedir()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    if (apagar.isConnected) fireEvent.click(apagar)
    await esperar(200)
    expect(caminhos(servidor).some((c) => c.endsWith('/desistir'))).toBe(false)
  })

  it('apagado, e a rede cai por completo: os avisos aparecem e as imagens da lista continuam', async () => {
    await abrirComFicha(rotas())
    const direto = globalThis.fetch
    let caiu = false
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (caiu) throw new Error('rede'); const r = await direto(u, i); if (u.endsWith('/desistir')) caiu = true; return r }))
    fireEvent.click(await pedir())
    await waitFor(() => expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull())
    const lista = await screen.findByRole('region', { name: 'Fila de curadoria' })
    expect((await within(lista).findByRole('alert')).textContent).toMatch(/conectar ao servidor/)
    expect(lista.querySelectorAll('button[style*="height"]:not([aria-label])')).toHaveLength(1) // a 302, que faltava abrir
  })

  it('trocar a modalidade tira o aviso de uma imagem que nao abriu', async () => {
    const por_tipo = { panoramica: 1, periapical: 1 }
    await abrir(rotas({
      [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2, por_tipo } },
      'GET /curation/pending?skip=0&limit=50&tipo=oclusal': { corpo: { itens: [], total_pendentes: 0, por_tipo } },
      'POST /curation/302': { status: 409, corpo: { detail: 'Reservada.' } },
    }))
    fireEvent.click(await screen.findByRole('button', { name: /^Todas/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await screen.findByText('Reservada.')
    fireEvent.change(screen.getByRole('combobox', { name: 'Modalidade' }), { target: { value: 'oclusal' } })
    await waitFor(() => expect(screen.queryByText('Reservada.')).toBeNull())
    window.history.replaceState(null, '', '/curadoria')
  })
})

// RDX-312: as miniaturas esperavam o "load" da moldura do OHIF, que com o visor do Radix nunca vinha
it('imagem ampliada: as miniaturas da fila carregam depois que a imagem aparece', async () => {
  // cada miniatura se acha a vista na hora: so a espera pela imagem as segura
  vi.stubGlobal('IntersectionObserver', class { constructor(private avisar: (e: object[]) => void) {} observe() { this.avisar([{ isIntersecting: true }]) } disconnect() {} })
  const servidor = await abrirComFicha(rotasPadrao())
  const miniaturas = () => servidor.pedidos.filter((p) => p.caminho.startsWith('/curation/302/preview')).length
  fireEvent.click(screen.getByRole('button', { name: 'ampliar a imagem' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull())
  await new Promise((ok) => setTimeout(ok, 50))
  expect(miniaturas()).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: 'a imagem apareceu' }))
  await waitFor(() => expect(miniaturas()).toBeGreaterThan(0))
  vi.unstubAllGlobals()
})

it('com a imagem ampliada ha um painel de voz so: o Alt+V ligava os dois (RDX-284)', async () => {
  await abrirComFicha(rotasPadrao())
  const antes = voz.at(-1)!
  fireEvent.click(screen.getByRole('button', { name: 'ampliar a imagem' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull())
  expect(screen.getAllByLabelText('barra da voz')).toHaveLength(1)
  expect(voz.at(-1)!.fichaId).toBe(antes.fichaId)
})

it('professor no ultimo passo: Enter e setas nao abrem a conferencia de aprovar, que nao e dele (RDX-285)', async () => {
  const servidor = await abrirComFicha(rotasPadrao({
    'GET /auth/me': { corpo: { ...CURADOR, perfil: 'professor' } },
    'GET /curation/professor/fila': { corpo: { itens: [IMAGEM(301)], total_pendentes: 1 } },
  }))
  act(() => voz.at(-1)!.onEtapa('aprovar'))
  for (const key of ['Enter', 'ArrowRight', 'Enter', 'ArrowLeft', 'ArrowLeft', 'Enter']) fireEvent.keyDown(document, { key })
  await new Promise((ok) => setTimeout(ok, 100))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(servidor.alteracoes().map((p) => p.caminho)).toEqual(['/curation/301'])
})

it('professor no ultimo passo: as setas levam o foco pelos botoes dele, dando a volta (RDX-286)', async () => {
  await abrirComFicha(rotasPadrao({
    'GET /auth/me': { corpo: { ...CURADOR, perfil: 'professor' } },
    'GET /curation/professor/fila': { corpo: { itens: [IMAGEM(301)], total_pendentes: 1 } },
  }))
  act(() => voz.at(-1)!.onEtapa('aprovar'))
  const seta = (key: string) => { fireEvent.keyDown(document, { key }); return document.activeElement?.textContent }
  expect(seta('ArrowRight')).toBe('Salvar')
  expect(seta('ArrowRight')).toBe('Enviar ao curador')
  expect(seta('ArrowLeft')).toBe('Salvar')
  expect(seta('ArrowLeft')).not.toBe('Salvar')
  expect(seta('ArrowRight')).toBe('Salvar')
})

it('voz: "salvar", "proximo campo" e "nada a registrar" ditos para a imagem anterior nao agem na que abriu (RDX-283)', async () => {
  voz.length = 0
  const servidor = await abrirComFicha(rotasPadrao())
  fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
  await waitFor(() => expect(voz.at(-1)?.fichaId).toBe(502))
  const antes = voz.filter((p) => p.fichaId === 501).at(-1)!
  const aceso = voz.at(-1)!.etapaAtiva
  antes.onSalvar()
  antes.onEtapa('qualidade')
  antes.onNadaRegistrar('achados')
  await new Promise((ok) => setTimeout(ok, 100))
  expect(servidor.alteracoes().filter((p) => p.caminho === '/curation/502')).toEqual([])
  expect(voz.at(-1)!.etapaAtiva).toBe(aceso)
})

describe('segundas opinioes "Aguardando sua decisao"', () => {
  const comRespondida = (extra: Record<string, Rota> = {}) =>
    rotasPadrao({
      [RESPONDIDAS]: { corpo: { itens: [RESPONDIDA] } },
      'GET /curation/800/reviews': { corpo: { itens: [{ id: 90, concordancia: 'discorda', parecer_revisor: 'É uma panorâmica recortada.', decisao_final: null }] } },
      ...extra,
    })
  async function abrirPainel(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.click(await screen.findByRole('button', { name: /Aguardando sua decisão \(1\)/ }))
    return screen.getByRole('heading', { name: 'Segundas opiniões respondidas' }).parentElement as HTMLElement
  }

  it('mostra o parecer do revisor e o link para o parecer completo', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(comRespondida())
    const painel = await abrirPainel(usuario)
    expect(within(painel).getByText('Discordou do curador')).toBeTruthy()
    expect(within(painel).getByText('É uma panorâmica recortada.')).toBeTruthy()
    expect(within(painel).getByText('Dúvida no tipo do exame.')).toBeTruthy()
    expect(within(painel).getByText(/Interproximal · Cárie/)).toBeTruthy()
    expect(within(painel).getByRole('link', { name: /Ver anotações/ }).getAttribute('href')).toBe('/segunda-opiniao?aba=devolvidas&review=90')
  })

  it('aprovar so libera depois de confirmar a anonimizacao; envia e o item sai', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(comRespondida({ 'POST /curation/800/apply-review-decision': { corpo: {} } }))
    const painel = await abrirPainel(usuario)
    const aprovar = within(painel).getByRole('button', { name: 'Aprovar' }) as HTMLButtonElement
    expect(aprovar.disabled).toBe(true)
    await usuario.click(within(painel).getByRole('checkbox', { name: 'Confirmo que a anonimização foi validada' }))
    await usuario.click(aprovar)
    await waitFor(() => expect(screen.queryByRole('button', { name: /Aguardando sua decisão/ })).toBeNull())
    expect(servidor.alteracoes().find((p) => p.caminho === '/curation/800/apply-review-decision')?.corpo).toEqual({ decisao: 'aprovar', anonimizacao_validada: true })
  })

  it('erro ao aprovar: aparece no item', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(comRespondida({ 'POST /curation/800/apply-review-decision': { status: 409, corpo: { detail: 'Decisão já aplicada.' } } }))
    const painel = await abrirPainel(usuario)
    await usuario.click(within(painel).getByRole('checkbox', { name: 'Confirmo que a anonimização foi validada' }))
    await usuario.click(within(painel).getByRole('button', { name: 'Aprovar' }))
    expect((await within(painel).findByRole('alert')).textContent).toBe('Decisão já aplicada.')
  })

  it('descartar: pede o motivo (obrigatorio) e envia a decisao', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(comRespondida({ 'POST /curation/800/apply-review-decision': { corpo: {} } }))
    const painel = await abrirPainel(usuario)
    await usuario.click(within(painel).getByRole('button', { name: 'Descartar' }))
    const janela = screen.getByRole('heading', { name: 'Descartar ficha' }).closest('div') as HTMLElement
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    expect(within(janela).getByRole('alert').textContent).toBe('Informe um motivo.')
    await usuario.type(within(janela).getByRole('textbox'), 'Imagem de baixa qualidade.')
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Descartar ficha' })).toBeNull())
    expect(servidor.alteracoes().find((p) => p.caminho === '/curation/800/apply-review-decision')?.corpo).toEqual({ decisao: 'descartar', motivo: 'Imagem de baixa qualidade.' })
  })

  it('erro ao carregar as respondidas: avisa no cabecalho', async () => {
    await abrirComFicha(rotasPadrao({ [RESPONDIDAS]: { status: 500, corpo: {} } }))
    expect(screen.getByText('Não foi possível carregar as segundas opiniões respondidas.')).toBeTruthy()
  })
})

describe('guia "Como laudar"', () => {
  it('abre sozinho na primeira ficha deste navegador; o botao "Como laudar" reabre depois de fechar', async () => {
    const usuario = userEvent.setup()
    window.localStorage.clear()
    await abrir(rotasPadrao())
    const guia = await screen.findByRole('dialog', { name: 'Como laudar no Rádix Imago — passo a passo' })
    await usuario.click(within(guia).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(window.localStorage.getItem('radix-guia-laudo-visto')).toBe('1') // nao abre sozinho de novo
    await usuario.click(screen.getByRole('button', { name: /Como laudar/ }))
    expect(screen.getByRole('dialog', { name: 'Como laudar no Rádix Imago — passo a passo' })).toBeTruthy()
  })
})

describe('correcao de 13/11/2026: acessibilidade da janela de motivo (defeito 2)', () => {
  it.each(['Descartar', 'Solicitar segunda opinião'])('"%s": a caixa do motivo e encontrada pelo rotulo "Motivo"', async (nome) => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao())
    await usuario.click(screen.getAllByRole('button', { name: nome })[0])
    const motivo = screen.getByLabelText('Motivo')
    expect(motivo.tagName).toBe('TEXTAREA')
    await usuario.type(motivo, 'Teste')
    expect((motivo as HTMLTextAreaElement).value).toBe('Teste')
  })

  it.each([
    ['Descartar', 'Descartar ficha'],
    ['Solicitar segunda opinião', 'Solicitar segunda opinião'],
  ])('PR 3a: "%s" abre uma janela (dialog) com o nome do titulo, e o motivo fica dentro dela', async (botao, titulo) => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao())
    await usuario.click(screen.getAllByRole('button', { name: botao })[0])
    const janela = screen.getByRole('dialog', { name: titulo })
    expect(janela.getAttribute('aria-modal')).toBe('true')
    expect(within(janela).getByLabelText('Motivo').tagName).toBe('TEXTAREA')
    await usuario.click(within(janela).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog', { name: titulo })).toBeNull()
  })
})

// PEDIDO DO LUCIANO (23/11/2026): "as imagens abrem sem dar a possibilidade
// de escolha". Com mais de uma modalidade na fila, a Curadoria PERGUNTA qual
// o curador quer curar antes de abrir (e criar) qualquer ficha; a caixa
// "Modalidade" no alto troca depois. Com uma so modalidade, nada muda.
describe('escolher a modalidade', () => {
  const POR_TIPO = { panoramica: 3, periapical: 1, intraoral: 2, nao_informado: 1 }
  const FILA_PANORAMICA = 'GET /curation/pending?skip=0&limit=50&tipo=panoramica'
  const varias = (extra: Record<string, Rota> = {}) =>
    rotasPadrao({
      [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 7, aguardando_recorte: 0, por_tipo: POR_TIPO } },
      [FILA_PANORAMICA]: { corpo: { itens: [IMAGEM(302)], total_pendentes: 3, aguardando_recorte: 0, por_tipo: POR_TIPO } },
      ...extra,
    })

  it('varias modalidades: pergunta antes de abrir; nenhuma ficha e criada', async () => {
    const servidor = await abrir(varias())
    const escolha = await screen.findByRole('group', { name: 'Qual modalidade você quer curar agora?' })
    expect(within(escolha).getAllByRole('button').map((b) => b.textContent)).toEqual([
      // 29/11/2026 (ponto 21): as 5 modalidades principais sempre aparecem
      'Periapical1',
      'Interproximalnenhuma na fila0',
      'Oclusalnenhuma na fila0',
      'Panorâmica3',
      'Tomografianenhuma na fila0',
      'Intraoral (tipo não informado)2',
      'Não informado1',
      'Todas7',
    ])
    expect(servidor.alteracoes()).toEqual([])
    expect(screen.queryByRole('region', { name: 'ficha simplificada' })).toBeNull()
  })

  // 23/11/2026 (tela do Luciano): enquanto pergunta, as miniaturas da fila
  // apareciam como caixas vazias (so carregam com uma imagem aberta) e
  // pareciam "imagens que nao carregam". A fila so aparece depois da escolha.
  it('enquanto pergunta, a fila de miniaturas nao aparece', async () => {
    const usuario = userEvent.setup()
    await abrir(varias())
    await screen.findByRole('group', { name: 'Qual modalidade você quer curar agora?' })
    expect(screen.queryByRole('region', { name: 'Fila de curadoria' })).toBeNull()
    await usuario.click(screen.getByRole('button', { name: /^Panorâmica/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
  })

  it('escolher "Panorâmica": pede a fila so dela, abre a 1a e guarda no endereco', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(varias())
    const escolha = await screen.findByRole('group', { name: 'Qual modalidade você quer curar agora?' })
    await usuario.click(within(escolha).getByRole('button', { name: /^Panorâmica/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    expect(servidor.pedidos.some((p) => p.caminho === '/curation/pending?skip=0&limit=50&tipo=panoramica')).toBe(true)
    expect(servidor.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/curation/302', corpo: {} })
    expect(window.location.search).toBe('?tipo=panoramica')
    expect((screen.getByRole('combobox', { name: 'Modalidade' }) as HTMLSelectElement).value).toBe('panoramica')
    expect(screen.queryByRole('group', { name: 'Qual modalidade você quer curar agora?' })).toBeNull()
  })

  it('com intraorais na fila, oferece a triagem para separar periapical, interproximal e oclusal', async () => {
    await abrir(varias())
    const link = await screen.findByRole('link', { name: /Separar as intraorais por tipo/ })
    expect(link.getAttribute('href')).toBe('/curadoria/triagem?tipo=intraoral')
  })

  // 23/11/2026: curando uma modalidade, o curador acha imagens que nao sao
  // dela - um atalho leva a triagem daquela modalidade para corrigi-las
  it('com uma modalidade escolhida, "Corrigir modalidade" leva a triagem dela', async () => {
    const usuario = userEvent.setup()
    await abrir(varias())
    await usuario.click(await screen.findByRole('button', { name: /^Panorâmica/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    const link = screen.getByRole('link', { name: 'Corrigir modalidade' })
    expect(link.getAttribute('href')).toBe('/curadoria/triagem?tipo=panoramica')
  })

  it('em "Todas" nao ha atalho de corrigir (nao ha uma modalidade so)', async () => {
    const usuario = userEvent.setup()
    await abrir(varias())
    await usuario.click(await screen.findByRole('button', { name: /^Todas/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    expect(screen.queryByRole('link', { name: 'Corrigir modalidade' })).toBeNull()
  })

  it('"Todas": abre a 1a da fila inteira, como antes', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(varias())
    await usuario.click(await screen.findByRole('button', { name: /^Todas/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    expect(servidor.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/curation/301', corpo: {} })
    expect(window.location.search).toBe('')
  })

  it('a caixa "Modalidade" troca a fila depois (mostra quantas ha de cada)', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrir(varias())
    await usuario.click(await screen.findByRole('button', { name: /^Todas/ }))
    await screen.findByRole('region', { name: 'ficha simplificada' })
    const caixa = screen.getByRole('combobox', { name: 'Modalidade' }) as HTMLSelectElement
    expect(Array.from(caixa.options).map((o) => o.textContent)).toEqual([
      'Todas (7)',
      'Periapical (1)',
      'Interproximal (0)',
      'Oclusal (0)',
      'Panorâmica (3)',
      'Tomografia (0)',
      'Intraoral (tipo não informado) (2)',
      'Não informado (1)',
    ])
    await usuario.selectOptions(caixa, 'panoramica')
    await waitFor(() =>
      expect(servidor.pedidos.some((p) => p.caminho === '/curation/pending?skip=0&limit=50&tipo=panoramica')).toBe(true),
    )
    expect(window.location.search).toBe('?tipo=panoramica')
  })

  it('endereco com ?tipo= ja abre filtrado, sem perguntar', async () => {
    window.history.replaceState(null, '', '/curadoria?tipo=panoramica')
    const servidor = await abrirComFicha(varias())
    expect(servidor.pedidos.filter((p) => p.caminho.startsWith('/curation/pending')).map((p) => p.caminho)).toEqual([
      '/curation/pending?skip=0&limit=50&tipo=panoramica',
    ])
    expect(servidor.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/curation/302', corpo: {} })
  })

  // 29/11/2026 (ponto 21): antes, com uma so modalidade, abria sozinha; agora
  // a tela inicial mostra SEMPRE as 5 modalidades (nenhuma ficha e criada)
  it('uma so modalidade na fila: tambem mostra as 5 modalidades antes de abrir', async () => {
    const servidor = await abrir(
      rotasPadrao({ [FILA]: { corpo: { itens: [IMAGEM(301), IMAGEM(302)], total_pendentes: 2, aguardando_recorte: 0, por_tipo: { periapical: 2 } } } }),
    )
    const escolha = await screen.findByRole('group', { name: 'Qual modalidade você quer curar agora?' })
    expect(within(escolha).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Periapical2',
      'Interproximalnenhuma na fila0',
      'Oclusalnenhuma na fila0',
      'Panorâmicanenhuma na fila0',
      'Tomografianenhuma na fila0',
      'Todas2',
    ])
    expect(servidor.alteracoes()).toEqual([])
  })
})

// PANORAMICA (pedido do Luciano, 23/11/2026): imagem nos 2/3 de cima (largura
// toda) e a ficha no 1/3 de baixo, em colunas. Os outros tipos nao mudam.
describe('layout da panoramica', () => {
  // 23/11/2026: oclusal e tomografia tambem (imagem em cima, ficha baixa)
  it.each([['panoramica'], ['oclusal'], ['tomografia']])('ficha de %s: imagem em cima, ficha embaixo em cartoes', async (tipo) => {
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { tipo_radiografia: tipo }) } }))
    expect(document.querySelector('[data-layout]')?.getAttribute('data-layout')).toBe('imagem-em-cima')
    expect(screen.getByText('ficha em colunas')).toBeTruthy()
  })

  // 05/12/2026 (decisao do Luciano): a tomografia abre na ESTACAO dentro da
  // Curadoria, no lugar do visor; as telas antigas de MPR e de Reconstrucao
  // panoramica e seus botoes sairam
  it('tomografia: a Estacao abre embutida no lugar do visor, com o estudo e a serie da ficha; sem MPR nem Reconstrucao antigos', async () => {
    await abrirComFicha(rotasPadrao({
      'GET /curation/501': { corpo: ficha(501, { tipo_radiografia: 'tomografia', cortes: 120 }) },
      'GET /curation/301/viewer-url': { corpo: { abrivel: true, study_instance_uid: '1.1', series_instance_uid: '1.1.5' } },
    }))
    const estacao = await screen.findByTestId('estacao-falsa')
    expect(estacao.dataset).toMatchObject({ estudo: '1.1', serie: '1.1.5', embutida: 'true', ficha: '501', gerar: 'true' })
    expect(screen.queryByTestId('visualizador')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Reconstrução panorâmica' })).toBeNull()
    expect(screen.queryByRole('button', { name: /MPR/ })).toBeNull()
  })

  it('radiografia (1 corte): continua no visor, sem a Estacao', async () => {
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { tipo_radiografia: 'periapical' }) } }))
    expect(screen.queryByTestId('estacao-falsa')).toBeNull()
    expect(await screen.findByTestId('visualizador')).toBeTruthy()
  })

  it('panoramica: sem o atalho da reconstrucao', async () => {
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { tipo_radiografia: 'panoramica' }) } }))
    expect(screen.queryByRole('link', { name: 'Reconstrução panorâmica' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^⊞ MPR$|^MPR$/ })).toBeNull()
  })

  it.each([['periapical'], ['interproximal']])('%s: continua lado a lado, ficha em uma coluna', async (tipo) => {
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { tipo_radiografia: tipo }) } }))
    expect(document.querySelector('[data-layout]')?.getAttribute('data-layout')).toBe('lado-a-lado')
    expect(screen.queryByText('ficha em colunas')).toBeNull()
  })
  // 23/11/2026: tudo numa linha so no alto da tela, em TODOS os tipos (a
  // imagem ganha a altura que sobra)
  it.each([['periapical'], ['panoramica']])('%s: voz, Como laudar, Macros, Descartar, Imagem X de Y e Modalidade na linha do titulo', async (tipo) => {
    await abrirComFicha(rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, { tipo_radiografia: tipo }) } }))
    const linha = document.querySelector('[data-linha-titulo]') as HTMLElement
    expect(within(linha).getByRole('heading', { level: 1, name: 'Curadoria' })).toBeTruthy()
    expect(within(linha).getByLabelText('barra da voz')).toBeTruthy()
    // 15/12/2026 (Etapa 3 lote 2): a posicao na fila saiu da barra de voz para o
    // grupo da esquerda (ao lado de Inicio), mas segue na linha do titulo
    expect(within(linha).getByText('Imagem 1 de 2')).toBeTruthy()
    expect(within(linha).getByRole('button', { name: 'Descartar' })).toBeTruthy()
    expect(linha.className).toContain('flex-wrap')
    // a ficha nao repete a barra
    expect(within(screen.getByRole('region', { name: 'ficha simplificada' })).queryByLabelText('barra da voz')).toBeNull()
  })
})

// 29/11/2026 (relatorio, ponto 27a): a tentativa de tela cheia dentro da
// Curadoria nao pode acontecer no meio do clique (pointerdown) - a barra de
// cima sumia, o botao subia e o clique se perdia. So depois do clique.
describe('ponto 27a: primeiro clique nao se perde', () => {
  it('pointerdown nao pede tela cheia; o clique completo pede (uma vez)', async () => {
    const pedir = vi.fn(() => Promise.reject(new Error('negado')))
    document.documentElement.requestFullscreen = pedir as unknown as typeof document.documentElement.requestFullscreen
    await abrir(rotasPadrao())
    fireEvent.pointerDown(document.body)
    expect(pedir).not.toHaveBeenCalled()
    fireEvent.click(document.body)
    expect(pedir).toHaveBeenCalledTimes(1)
    fireEvent.click(document.body)
    expect(pedir).toHaveBeenCalledTimes(1)
  })

  it('P7 (13/12/2026): escolher "Só anonimização e região" guarda o modo (PATCH)', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao({}))
    await usuario.click(screen.getByRole('button', { name: 'Só anonimização e região' }))
    await waitFor(() =>
      expect(
        servidor.alteracoes().some(
          (a) => a.caminho === '/curation/501' && a.metodo === 'PATCH'
            && (a.corpo as { modo_curadoria?: string }).modo_curadoria === 'metadados',
        ),
      ).toBe(true),
    )
  })

  it('P7: no modo "Só anonimização e região" a ferramenta de marcação some (a imagem fica)', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao({}))
    // modo completa: dá para marcar (o painel recebe onAlternarMarcacao)
    expect(screen.queryByTestId('pode-marcar')).toBeTruthy()
    // a imagem (visualizador) está presente
    expect(screen.getByTestId('visualizador')).toBeTruthy()
    await usuario.click(screen.getByRole('button', { name: 'Só anonimização e região' }))
    // metadados: a marcação some, mas a imagem continua
    await waitFor(() => expect(screen.queryByTestId('pode-marcar')).toBeNull())
    expect(screen.getByTestId('visualizador')).toBeTruthy()
  })
})

// 15/12/2026 (Etapa 3, lote 3a): indicador de progresso das secoes ao lado das
// acoes fixas. (A faixa de anonimizacao vive no ColunaFichaCuradoria, que aqui
// e mockado; o "Salvo ha N s" e do autosave silencioso - o botao Salvar avanca
// para a proxima imagem. Ambos ficam cobertos pelos testes do componente/fluxo
// proprio, nao por este arquivo.)
describe('Lote 3a: indicador de progresso das secoes', () => {
  it('mostra "N de M" e aumenta ao preencher a ficha', async () => {
    const usuario = userEvent.setup()
    await abrirComFicha(rotasPadrao())
    const ind = () => document.querySelector('[data-teste="indicadores-ficha"]') as HTMLElement | null
    expect(ind()).not.toBeNull()
    expect(ind()?.textContent).toMatch(/0 de \d+/) // comeca em 0
    await preencherObrigatorios(usuario)
    await waitFor(() => expect(ind()?.textContent).toMatch(/[1-9]\d* de \d+/)) // subiu
  })
})

// RDX-059 (22/12/2026): com pintura pendente, o navegador pergunta antes de sair e a
// pessoa pode desistir. A ficha nao salva so e solta quando a pagina sai de fato.
it('a ficha não salva é solta ao sair da página, e não quando o aviso aparece', async () => {
  const enviar = vi.fn(() => true)
  Object.defineProperty(navigator, 'sendBeacon', { value: enviar, configurable: true })
  await abrirComFicha(rotasPadrao())
  window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  expect(enviar).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('pagehide'))
  expect(enviar).toHaveBeenCalledWith('http://api.teste/curation/501/soltar')
})

// RDX-269, teste do Luciano na v219: o ditado guardava o rascunho na hora, mas a correcao feita a mao
// depois dele sumia sem aviso ao reabrir.
describe('mudanca feita a mao num rascunho ja guardado', () => {
  const GUARDADA = { salvo_em: '2026-12-30T13:54:22Z', genero: 'feminino', descricao_didatica: 'Do ditado.' }
  const rotas = (extra: Record<string, Rota> = {}) => rotasPadrao({ 'GET /curation/501': { corpo: ficha(501, GUARDADA) }, ...extra })
  const patches = (s: { alteracoes: () => { metodo: string; caminho: string; corpo: unknown }[] }) => s.alteracoes().filter((p) => p.metodo === 'PATCH' && p.caminho === '/curation/501')
  const tirarSexo = () => fireEvent.change(within(ficha_()).getByRole('combobox', { name: 'Gênero' }), { target: { value: '' } })
  const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

  it('e guardada sozinha, uma vez so, e a tela avisa enquanto falta', async () => {
    const servidor = await abrirComFicha(rotas())
    expect(screen.queryByText(/Mudança ainda não guardada/)).toBeNull()
    tirarSexo()
    expect(screen.getByText(/Mudança ainda não guardada/)).toBeTruthy()
    await waitFor(() => expect(patches(servidor)).toHaveLength(1), { timeout: 4000 })
    expect(patches(servidor)[0].corpo).toMatchObject({ genero: null, descricao_didatica: 'Do ditado.' })
    await waitFor(() => expect(screen.queryByText(/Mudança ainda não guardada/)).toBeNull())
    await esperar(2500)
    expect(patches(servidor)).toHaveLength(1)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
  }, 12_000)

  it('trocar de imagem logo depois guarda antes de sair', async () => {
    const servidor = await abrirComFicha(rotas())
    tirarSexo()
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    const ordem = servidor.alteracoes().map((p) => `${p.metodo} ${p.caminho}`)
    expect(ordem.indexOf('PATCH /curation/501')).toBeGreaterThan(-1)
    expect(ordem.indexOf('PATCH /curation/501')).toBeLessThan(ordem.indexOf('POST /curation/302'))
  })

  it('se a gravacao falha ao trocar de imagem, fica e avisa; repetir sai', async () => {
    await abrirComFicha(rotas({ 'PATCH /curation/501': 'SEM_CONEXAO' }))
    tirarSexo()
    const proxima = () => fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    proxima()
    expect((await within(ficha_()).findByRole('alert')).textContent).toMatch(/A última mudança não foi guardada/)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
  })

  it('dois cliques seguidos em Próxima, com a gravacao lenta e falhando: nao sai sem mostrar o aviso', async () => {
    const servidor = await abrirComFicha(rotas({ 'PATCH /curation/501': 'SEM_CONEXAO' }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'PATCH') await esperar(300); return direto(u, i) }))
    tirarSexo()
    const proxima = () => fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    proxima()
    await esperar(100)
    proxima()
    expect((await within(ficha_()).findByRole('alert')).textContent).toMatch(/A última mudança não foi guardada/)
    await esperar(500)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    expect(servidor.alteracoes().some((p) => p.caminho === '/curation/302')).toBe(false)
  })

  it('girar grava as marcacoes de novo, na posicao girada', async () => {
    const marcacoes = [{ id: 'a', tipo: 'oval', x: 0.1, y: 0.2, largura: 0.3, altura: 0.1 }]
    const servidor = await abrirComFicha(rotas({ 'GET /curation/501': { corpo: ficha(501, { ...GUARDADA, marcacoes }) } }))
    fireEvent.click(screen.getByRole('button', { name: 'girou 90' }))
    await waitFor(() => expect(patches(servidor)).toHaveLength(1), { timeout: 4000 })
    const m = (patches(servidor)[0].corpo as { marcacoes: typeof marcacoes }).marcacoes[0]
    expect([m.largura, m.altura].map((v) => v.toFixed(3))).toEqual(['0.100', '0.300'])
  }, 10_000)

  it('Próxima e logo Salvar, com a gravacao lenta: o que e da 502 nao vai para a 501', async () => {
    const servidor = await abrirComFicha(rotas({ 'GET /curation/502': { corpo: ficha(502, { ...GUARDADA, descricao_didatica: 'Da 502.' }) } }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'PATCH') await esperar(600); return direto(u, i) }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    fireEvent.click(botao('Salvar'))
    await waitFor(() => expect(within(ficha_()).getByText('Da 502.')).toBeTruthy())
    fireEvent.change(within(ficha_()).getByRole('textbox', { name: 'Descrição didática' }), { target: { value: 'Editado na 502.' } })
    const da502 = () => servidor.alteracoes().filter((p) => p.metodo === 'PATCH' && p.caminho === '/curation/502')
    await waitFor(() => expect(da502()).toHaveLength(1), { timeout: 5000 })
    expect(da502()[0].corpo).toMatchObject({ descricao_didatica: 'Editado na 502.' })
    for (const p of patches(servidor)) expect(p.corpo).toMatchObject({ descricao_didatica: 'Do ditado.' })
    expect(screen.getByText('Imagem 2 de 2')).toBeTruthy()
  }, 12_000)

  it('giro da 501 que so responde com a 502 aberta nao mexe nas marcacoes da 502', async () => {
    const marcacoes = [{ id: 'a', tipo: 'oval', x: 0.1, y: 0.2, largura: 0.3, altura: 0.1 }]
    const servidor = await abrirComFicha(rotas({ 'GET /curation/502': { corpo: ficha(502, { ...GUARDADA, marcacoes }) } }))
    const da501 = giros.at(-1)!
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    da501(90, true)
    await esperar(2500)
    expect(servidor.alteracoes().filter((p) => p.metodo === 'PATCH')).toHaveLength(0)
  }, 10_000)

  it('aprovar com o giro em andamento leva as marcacoes ja giradas', async () => {
    const usuario = userEvent.setup()
    const marcacoes = [{ id: 'a', tipo: 'oval', x: 0.1, y: 0.2, largura: 0.3, altura: 0.1 }]
    const servidor = await abrirComFicha(rotas({
      'GET /curation/501': { corpo: ficha(501, { ...GUARDADA, marcacoes, anonimizacao_validada: true, qualidade_tecnica: 'boa' }) },
      'POST /curation/501/approve': { corpo: {} },
    }))
    const [girou, naFila] = [giros.at(-1)!, filas.at(-1)!]
    void naFila(async () => { await esperar(700); girou(90, true) })
    await usuario.click(botao(/aprovar/i))
    const mesmoAssim = screen.queryByRole('button', { name: 'Aprovar mesmo assim' })
    if (mesmoAssim) await usuario.click(mesmoAssim)
    await waitFor(() => expect(servidor.alteracoes().some((p) => p.caminho === '/curation/501/approve')).toBe(true), { timeout: 4000 })
    const ultimo = patches(servidor).at(-1)!.corpo as { marcacoes: typeof marcacoes }
    expect(ultimo.marcacoes[0].altura.toFixed(3)).toBe('0.300')
  }, 10_000)

  // RDX-272
  const giroPendente = (grava: boolean) => {
    let falta = true
    const gravar = vi.fn(async () => { await esperar(300); falta = false; return grava })
    acoesDoGiro.ref!.current = { pendente: () => falta, gravar }
    return gravar
  }

  it('trocar de imagem com o giro por gravar: grava o giro antes de sair', async () => {
    const servidor = await abrirComFicha(rotas())
    const gravar = giroPendente(true)
    fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    await esperar(100)
    expect(gravar).toHaveBeenCalledTimes(1)
    expect(servidor.alteracoes().some((p) => p.caminho === '/curation/302')).toBe(false)
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
  })

  it('se o giro nao grava, a pessoa fica na imagem e ve o motivo; repetir sai', async () => {
    await abrirComFicha(rotas())
    giroPendente(false)
    const proxima = () => fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    proxima()
    expect((await within(ficha_()).findByRole('alert')).textContent).toMatch(/Não foi possível girar/)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    expect(within(ficha_()).queryByRole('alert')).toBeNull() // o aviso era da imagem 1
  })

  it('descartar com o giro que falha: descarta, e o aviso nao vai para a ficha seguinte', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotas({ 'POST /curation/501/discard': { corpo: {} } }))
    giroPendente(false)
    await usuario.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
    const janela = await screen.findByRole('dialog')
    await usuario.type(within(janela).getByRole('textbox'), 'Repetida.')
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy())
    expect(servidor.alteracoes().filter((p) => p.caminho === '/curation/501/discard')).toHaveLength(1)
    expect(within(ficha_()).queryByRole('alert')).toBeNull()
  })

  it('dois cliques em Aprovar enquanto o giro grava: uma aprovacao so', async () => {
    const servidor = await abrirComFicha(rotas({
      'GET /curation/501': { corpo: ficha(501, { ...GUARDADA, anonimizacao_validada: true, qualidade_tecnica: 'boa' }) },
      'POST /curation/501/approve': { corpo: {} },
    }))
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'PATCH') await esperar(100); return direto(u, i) }))
    giroPendente(true)
    const aprovar = () => {
      const comum = within(ficha_()).queryByRole('button', { name: /aprovar/i })
      if (comum) fireEvent.click(comum)
      const mesmoAssim = screen.queryByRole('button', { name: 'Aprovar mesmo assim' })
      if (mesmoAssim) fireEvent.click(mesmoAssim)
    }
    aprovar(); aprovar()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 3000 })
    await esperar(1000)
    expect(servidor.alteracoes().filter((p) => p.caminho === '/curation/501/approve')).toHaveLength(1)
  })

  it('Salvar com o giro por gravar: se ele falha, nao passa para a proxima imagem', async () => {
    const servidor = await abrirComFicha(rotas())
    giroPendente(false)
    fireEvent.click(botao('Salvar'))
    expect((await within(ficha_()).findByRole('alert')).textContent).toMatch(/Não foi possível girar/)
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    expect(patches(servidor)).toHaveLength(0)
  })

  it('fechar a pagina com o giro por gravar: o navegador pergunta', async () => {
    await abrirComFicha(rotas())
    giroPendente(true)
    const sair = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(sair)
    expect(sair.defaultPrevented).toBe(true)
  })

  it.each([['Salvar', () => fireEvent.click(botao('Salvar'))], ['mudar um campo', () => tirarSexo()]])('%s na 501 com a 502 abrindo, e a gravacao cai: fica na 501 e diz; repetir sai', async (_nome, mexer) => {
    await abrirComFicha(rotas())
    const direto = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { if (i?.method === 'PATCH') { await esperar(900); throw new Error('rede') } if (u.endsWith('/curation/302')) await esperar(300); return direto(u, i) }))
    const proxima = () => fireEvent.click(screen.getAllByRole('button', { name: 'Próxima imagem' })[0])
    proxima()
    await screen.findByText('Abrindo a imagem 2…')
    mexer()
    await waitFor(() => expect(screen.queryByText(/Abrindo a imagem/)).toBeNull(), { timeout: 4000 })
    expect(screen.getByText('Imagem 1 de 2')).toBeTruthy()
    expect(within(ficha_()).getByRole('alert').textContent).toMatch(/Não foi possível salvar o rascunho.*Para sair assim mesmo, repita/)
    proxima()
    await waitFor(() => expect(screen.getByText('Imagem 2 de 2')).toBeTruthy(), { timeout: 4000 })
    expect(within(ficha_()).queryByRole('alert')).toBeNull()
  }, 12_000)

  it('sair por um link do Radix: envia, e avisa se o servidor recusar', async () => {
    const avisar = vi.fn()
    vi.stubGlobal('alert', avisar)
    const servidor = await abrirComFicha(rotas({ 'PATCH /curation/501': { status: 409, corpo: {} } }))
    tirarSexo()
    cleanup()
    await waitFor(() => expect(avisar).toHaveBeenCalledWith('A última mudança na ficha não foi guardada. Abra a imagem de novo e confira.'))
    expect(patches(servidor)).toHaveLength(1)
  })

  it('recusada pelo servidor (422): avisa e nao fica repetindo', async () => {
    const servidor = await abrirComFicha(rotas({ 'PATCH /curation/501': { status: 422, corpo: { detail: 'recusado' } } }))
    tirarSexo()
    expect((await within(ficha_()).findByRole('alert', {}, { timeout: 4000 })).textContent).toMatch(/recusado/)
    await esperar(3000)
    expect(patches(servidor)).toHaveLength(1)
    expect(screen.getByText(/Mudança ainda não guardada/)).toBeTruthy()
  }, 12_000)

  it('fechar a pagina com mudanca pendente: o navegador pergunta, e ela ainda e enviada', async () => {
    const servidor = await abrirComFicha(rotas())
    const antes = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(antes)
    expect(antes.defaultPrevented).toBe(false) // nada pendente
    tirarSexo()
    const depois = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(depois)
    expect(depois.defaultPrevented).toBe(true)
    window.dispatchEvent(new Event('pagehide'))
    await waitFor(() => expect(patches(servidor)).toHaveLength(1))
    expect(patches(servidor)[0].corpo).toMatchObject({ genero: null })
  })

  it('pedir segunda opiniao grava antes o que esta na tela, mesmo na ficha nunca salva', async () => {
    const usuario = userEvent.setup()
    const servidor = await abrirComFicha(rotasPadrao({ 'POST /curation/501/request-review': { corpo: {} } }))
    fireEvent.change(within(ficha_()).getByRole('combobox', { name: 'Gênero' }), { target: { value: 'feminino' } })
    fireEvent.click(screen.getByRole('button', { name: 'girou 90' })) // girar nao pode dar a mudanca por guardada
    expect(screen.getByText(/Mudança ainda não guardada/)).toBeTruthy()
    await usuario.click(botao(/segunda opinião/i))
    const janela = await screen.findByRole('dialog')
    await usuario.type(within(janela).getByRole('textbox'), 'Dúvida.')
    await usuario.click(within(janela).getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(servidor.alteracoes().some((p) => p.caminho === '/curation/501/request-review')).toBe(true))
    const ordem = servidor.alteracoes().map((p) => `${p.metodo} ${p.caminho}`)
    expect(ordem.indexOf('PATCH /curation/501')).toBeGreaterThan(-1)
    expect(ordem.indexOf('PATCH /curation/501')).toBeLessThan(ordem.indexOf('POST /curation/501/request-review'))
  })

  it('ficha nunca salva continua sem ser guardada sozinha, mas a tela diz', async () => {
    const servidor = await abrirComFicha(rotasPadrao())
    fireEvent.change(within(ficha_()).getByRole('combobox', { name: 'Gênero' }), { target: { value: 'feminino' } })
    expect(screen.getByText(/Mudança ainda não guardada/)).toBeTruthy()
    await esperar(2600)
    expect(patches(servidor)).toHaveLength(0)
  }, 10_000)
})
