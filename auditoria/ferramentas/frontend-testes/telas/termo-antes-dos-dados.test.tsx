// @vitest-environment jsdom
//
// AS TELAS SO PEDEM DADOS DEPOIS DO ACEITE DOS TERMOS (decisao D11 do
// responsavel, 07/12/2026; reconferencia de 06/12, achado N-5).
//
// O defeito: logo depois do login, antes de a pessoa aceitar o termo de
// ciencia (ou os Termos de Uso), as telas, o menu e o convite pendente ja
// pediam os seus dados. O servidor recusava (403 "termo pendente"), como
// deve, e cada recusa virava uma linha "Acesso negado" na Auditoria: ruido a
// cada login, de toda pessoa, que esconde as recusas de verdade.
//
// A regra nas telas: enquanto /auth/me disser que falta aceitar um termo,
// - a tela NAO recebe a sessao e NAO pede dado nenhum;
// - o menu, a barra do topo e as pecas que dependem de quem entrou tambem nao;
// - quando o aceite acontece (aviso "radix-termos-aceitos"), todos conferem a
//   sessao de novo e seguem. (O aceite do termo de ciencia recarrega a pagina,
//   como ja fazia.)
// O servidor continua recusando tudo sem o aceite: a protecao e dele. Isto so
// tira o ruido da Auditoria.
// Simulados: menu, barra do topo e pecas pesadas de desenho nas telas (o menu
// e a barra do topo de verdade tem bloco proprio). Dados inventados.
import { Suspense, useState as useEstado, type ReactElement } from 'react'
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AcessoNegadoPage from '../../../../frontend/src/app/acesso-negado/page'
import AparelhosPage from '../../../../frontend/src/app/aparelhos/page'
import AuditoriaPage from '../../../../frontend/src/app/auditoria/page'
import BancoImagensPage from '../../../../frontend/src/app/banco-imagens/page'
import CompartilhadasPage from '../../../../frontend/src/app/compartilhadas-comigo/page'
import ConfiguracoesPage from '../../../../frontend/src/app/configuracoes/page'
import CuradoriaPage from '../../../../frontend/src/app/curadoria/page'
import TriagemPage from '../../../../frontend/src/app/curadoria/triagem/page'
import DashboardPage from '../../../../frontend/src/app/dashboard/page'
import EnviarImagemPage from '../../../../frontend/src/app/enviar-imagem/page'
import GruposPage from '../../../../frontend/src/app/grupos/page'
import AulaGrupoPage from '../../../../frontend/src/app/grupos/aula/page'
import EntrarNoGrupoPage from '../../../../frontend/src/app/grupos/entrar/page'
import ImagensPage from '../../../../frontend/src/app/imagens/page'
import InstituicoesPage from '../../../../frontend/src/app/instituicoes/page'
import IntegracoesPage from '../../../../frontend/src/app/integracoes/page'
import TerminologiasPage from '../../../../frontend/src/app/integracoes/terminologias/page'
import MacrosPage from '../../../../frontend/src/app/macros/page'
import MeusAcessosPage from '../../../../frontend/src/app/meus-acessos/page'
import MinhaInstituicaoPage from '../../../../frontend/src/app/minha-instituicao/page'
import MinhasImagensPage from '../../../../frontend/src/app/minhas-imagens/page'
import PainelAdminPage from '../../../../frontend/src/app/painel-admin/page'
import PesquisaPage from '../../../../frontend/src/app/pesquisa/page'
import RelatoriosPage from '../../../../frontend/src/app/relatorios/page'
import SegundaOpiniaoPage from '../../../../frontend/src/app/segunda-opiniao/page'
import SugestoesPage from '../../../../frontend/src/app/sugestoes/page'
import UsuariosPage from '../../../../frontend/src/app/usuarios/page'
import VisualizarPage from '../../../../frontend/src/app/visualizar/[id]/page'
import VocabularioPage from '../../../../frontend/src/app/vocabulario/page'
import LigacoesPage from '../../../../frontend/src/app/vocabulario/ligacoes/page'
import Topbar from '../../../../frontend/src/components/Topbar'
import Sidebar from '../../../../frontend/src/components/Sidebar'
import TermoCiencia from '../../../../frontend/src/components/TermoCiencia'
import ConvitePendente from '../../../../frontend/src/components/convites/ConvitePendente'
import BotaoEditarCuradoria from '../../../../frontend/src/components/curadoria/BotaoEditarCuradoria'
import SeletorPessoasGrupos from '../../../../frontend/src/components/envios/SeletorPessoasGrupos'
import { guardarConviteDaUrl, lerConvitePendente, esquecerConvitePendente } from '../../../../frontend/src/lib/convitePendente'
import { EVENTO_TERMOS_ACEITOS, avisarTermosAceitos, faltaAceitarTermo, type SessaoUsuario } from '../../../../frontend/src/lib/sessao'
import { useSessaoAtual, useVerificarSessao } from '../../../../frontend/src/lib/useVerificarSessao'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/teste', useSearchParams: () => new URLSearchParams() }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))
const D = '../../../../frontend/src/components'
vi.mock('../../../../frontend/src/components/curadoria/PainelVisualizador', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/curadoria/MarcadorAchado', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/segmentacao/PintorSegmentacao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/curadoria/ControleOrientacao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/curadoria/PainelVoz', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/segundaOpiniao/VisualizadorRevisao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/VisualizadorSequencial', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/fundo/FundoAplicacao', () => ({ default: () => null }))
vi.mock('../../../../frontend/src/components/termos/AceiteTermosUso', () => ({
  default: ({ termos, onAceito }: { termos: { versao: string }; onAceito: () => void }) => (
    <div role="dialog" aria-label="Termos de Uso">
      versão {termos.versao}
      <button type="button" onClick={onAceito}>
        aceitei os termos
      </button>
    </div>
  ),
}))

// Os componentes de verdade (barra do topo e menu) para o bloco proprio
const reais = vi.hoisted(() => ({ Topbar: null as unknown, Sidebar: null as unknown }))

const ADMIN = { id: 1, nome: 'Admin Teste', email: 'admin@exemplo.test', perfil: 'administrador', foto_perfil_url: null }
const EM_DIA = { ...ADMIN, termos_uso_pendentes: false, termo_ciencia_pendente: false }
const FALTA_CIENCIA = { ...ADMIN, termos_uso_pendentes: false, termo_ciencia_pendente: true }
const FALTA_TERMOS = { ...ADMIN, termos_uso_pendentes: true, termo_ciencia_pendente: true }
const PENDENCIAS: [string, typeof ADMIN][] = [
  ['falta o termo de ciência', FALTA_CIENCIA],
  ['faltam os Termos de Uso', FALTA_TERMOS],
]

type Tela = { nome: string; montar: () => ReactElement }
const TELAS: Tela[] = [
  { nome: 'Acesso negado', montar: () => <AcessoNegadoPage /> },
  { nome: 'Aparelhos da rede', montar: () => <AparelhosPage /> },
  { nome: 'Auditoria', montar: () => <AuditoriaPage /> },
  { nome: 'Banco de imagens', montar: () => <BancoImagensPage /> },
  { nome: 'Compartilhadas comigo', montar: () => <CompartilhadasPage /> },
  { nome: 'Configurações', montar: () => <ConfiguracoesPage /> },
  { nome: 'Curadoria', montar: () => <CuradoriaPage /> },
  { nome: 'Início (dashboard)', montar: () => <DashboardPage /> },
  { nome: 'Enviar imagem', montar: () => <EnviarImagemPage /> },
  { nome: 'Grupos', montar: () => <GruposPage /> },
  { nome: 'Imagens recebidas', montar: () => <ImagensPage /> },
  { nome: 'Integrações', montar: () => <IntegracoesPage /> },
  { nome: 'Macros', montar: () => <MacrosPage /> },
  { nome: 'Meus acessos', montar: () => <MeusAcessosPage /> },
  { nome: 'Minhas imagens', montar: () => <MinhasImagensPage /> },
  { nome: 'Painel administrativo', montar: () => <PainelAdminPage /> },
  { nome: 'Pesquisa', montar: () => <PesquisaPage /> },
  { nome: 'Relatórios', montar: () => <RelatoriosPage /> },
  { nome: 'Segunda opinião', montar: () => <SegundaOpiniaoPage /> },
  { nome: 'Sugestões', montar: () => <SugestoesPage /> },
  { nome: 'Usuários', montar: () => <UsuariosPage /> },
  {
    nome: 'Detalhes da imagem',
    montar: () => (
      <Suspense fallback={null}>
        <VisualizarPage params={Promise.resolve({ id: '5' })} />
      </Suspense>
    ),
  },
  { nome: 'Vocabulário', montar: () => <VocabularioPage /> },
  { nome: 'Preparar aula', montar: () => <AulaGrupoPage /> },
  { nome: 'Triagem da curadoria', montar: () => <TriagemPage /> },
  { nome: 'Entrar no grupo', montar: () => <EntrarNoGrupoPage /> },
  { nome: 'Instituições', montar: () => <InstituicoesPage /> },
  { nome: 'Minha instituição', montar: () => <MinhaInstituicaoPage /> },
  { nome: 'Terminologias', montar: () => <TerminologiasPage /> },
  { nome: 'Ligações do vocabulário', montar: () => <LigacoesPage /> },
]

const esperar = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const pedidosDeSessao = (servidor: ReturnType<typeof servidorFalso>) => servidor.pedidos.filter((p) => p.caminho === '/auth/me').length
/** tudo o que foi pedido ao servidor alem de "quem esta logado?" */
const pedidosDeDados = (servidor: ReturnType<typeof servidorFalso>) => servidor.pedidos.map((p) => `${p.metodo} ${p.caminho}`).filter((p) => p !== 'GET /auth/me')
const aceitar = () => act(() => avisarTermosAceitos())

async function abrir(tela: Tela, sessao: () => typeof ADMIN) {
  const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao() }) })
  await act(async () => {
    montarTela(tela.montar())
  })
  return servidor
}

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/teste')
})
afterEach(() => cleanup())

describe('faltaAceitarTermo: o que /auth/me informa', () => {
  it.each([
    ['tudo em dia', EM_DIA, false],
    ['falta o termo de ciência', FALTA_CIENCIA, true],
    ['faltam os Termos de Uso', { ...ADMIN, termos_uso_pendentes: true, termo_ciencia_pendente: false }, true],
    ['faltam os dois', FALTA_TERMOS, true],
    ['servidor antigo, sem os campos: vale como em dia', ADMIN, false],
  ])('%s', (_n, sessao, esperado) => {
    expect(faltaAceitarTermo(sessao as SessaoUsuario)).toBe(esperado)
  })
})

describe.each(TELAS)('$nome', (tela) => {
  it.each(PENDENCIAS)('%s: so a pergunta da sessao vai ao servidor; a pessoa fica na tela', async (_n, pendente) => {
    const servidor = await abrir(tela, () => pendente)
    await esperar(40)
    expect(pedidosDeSessao(servidor)).toBeGreaterThan(0)
    expect(pedidosDeDados(servidor)).toEqual([])
    expect(roteador.push).not.toHaveBeenCalled() // nao vai ao login: a pessoa esta logada
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull() // nem e "sem conexao"
  })

  it('depois do aceite: confere a sessao de novo, sozinha', async () => {
    let sessao = FALTA_CIENCIA
    const servidor = await abrir(tela, () => sessao)
    // espera a 1a checagem de sessao (componentes montados e ja ouvindo o aviso
    // de aceite) em vez de um tempo fixo, que sob carga disparava o aceite cedo
    await waitFor(() => expect(pedidosDeSessao(servidor)).toBeGreaterThan(0))
    const antes = pedidosDeSessao(servidor)
    sessao = EM_DIA
    aceitar()
    await waitFor(() => expect(pedidosDeSessao(servidor)).toBeGreaterThan(antes))
  })

  it('aviso de aceite com outro termo ainda pendente: continua sem pedir dados', async () => {
    let sessao = FALTA_TERMOS
    const servidor = await abrir(tela, () => sessao)
    // espera a 1a checagem de sessao (componentes montados e ja ouvindo o aviso
    // de aceite) em vez de um tempo fixo, que sob carga disparava o aceite cedo
    await waitFor(() => expect(pedidosDeSessao(servidor)).toBeGreaterThan(0))
    const antes = pedidosDeSessao(servidor)
    sessao = FALTA_CIENCIA // aceitou os Termos de Uso; falta o termo de ciencia
    aceitar()
    await waitFor(() => expect(pedidosDeSessao(servidor)).toBeGreaterThan(antes))
    await esperar(20)
    expect(pedidosDeDados(servidor)).toEqual([])
  })
})

describe('Início (dashboard): os numeros so sao pedidos depois do aceite', () => {
  it('antes do aceite nao pede /admin/stats; depois, pede', async () => {
    let sessao = FALTA_CIENCIA
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }), 'GET /admin/stats': { status: 500 } })
    await act(async () => {
      montarTela(<DashboardPage />)
    })
    await esperar(40)
    expect(servidor.pedidos.some((p) => p.caminho === '/admin/stats')).toBe(false)
    sessao = EM_DIA
    aceitar()
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho === '/admin/stats')).toBe(true))
  })
})

// Tela de mentira que usa o mesmo caminho das telas de verdade
function TelaProtegida({ aoValida }: { aoValida: (s: SessaoUsuario) => void }) {
  const [nome, setNome] = useEstado('')
  useVerificarSessao((s) => {
    aoValida(s)
    setNome(s.nome)
  })
  return nome ? <h1>conteúdo restrito de {nome}</h1> : <p>Carregando...</p>
}
function QuemEntrou() {
  const sessao = useSessaoAtual()
  return <p>{sessao ? `entrou: ${sessao.nome}` : 'ninguém ainda'}</p>
}

describe('useVerificarSessao e useSessaoAtual', () => {
  it.each(PENDENCIAS)('%s: a tela nao recebe a sessao', async (_n, pendente) => {
    const aoValida = vi.fn()
    servidorFalso({ 'GET /auth/me': { corpo: pendente } })
    montarTela(<TelaProtegida aoValida={aoValida} />)
    await esperar(30)
    expect(aoValida).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading')).toBeNull()
    expect(roteador.push).not.toHaveBeenCalled()
  })

  it('aviso de aceite: confere de novo e entrega a sessao uma vez so', async () => {
    const aoValida = vi.fn()
    let sessao = FALTA_CIENCIA
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }) })
    montarTela(<TelaProtegida aoValida={aoValida} />)
    await esperar(20)
    sessao = EM_DIA
    aceitar()
    expect(await screen.findByRole('heading', { name: 'conteúdo restrito de Admin Teste' })).toBeTruthy()
    expect(aoValida).toHaveBeenCalledTimes(1)
    expect(pedidosDeSessao(servidor)).toBe(2)
    // com tudo em dia, um aviso repetido nao refaz nada
    aceitar()
    await esperar(20)
    expect(aoValida).toHaveBeenCalledTimes(1)
    expect(pedidosDeSessao(servidor)).toBe(2)
  })

  it('RDX-080: aviso repetido no instante em que a sessao e entregue nao confere de novo', async () => {
    let sessao = FALTA_CIENCIA
    // avisa DENTRO da entrega: a tela ainda nao se redesenhou
    const aoValida = vi.fn(() => {
      if (aoValida.mock.calls.length === 1) queueMicrotask(() => window.dispatchEvent(new Event(EVENTO_TERMOS_ACEITOS)))
    })
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }) })
    montarTela(<TelaProtegida aoValida={aoValida} />)
    await esperar(20)
    sessao = EM_DIA
    aceitar()
    await esperar(60)
    expect(aoValida).toHaveBeenCalledTimes(1)
    expect(pedidosDeSessao(servidor)).toBe(2)
  })

  it('aviso de aceite e o servidor recusa a sessao (401): vai ao login, como sempre', async () => {
    let rota: Rota = { corpo: FALTA_CIENCIA }
    servidorFalso({ 'GET /auth/me': () => rota as Exclude<Rota, (...a: never[]) => unknown> })
    montarTela(<TelaProtegida aoValida={vi.fn()} />)
    await esperar(20)
    rota = { status: 401 }
    aceitar()
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/login'))
  })

  it('servidor antigo (sem os campos dos termos): a sessao vale como antes', async () => {
    const aoValida = vi.fn()
    servidorFalso({ 'GET /auth/me': { corpo: ADMIN } })
    montarTela(<TelaProtegida aoValida={aoValida} />)
    expect(await screen.findByRole('heading', { name: 'conteúdo restrito de Admin Teste' })).toBeTruthy()
    expect(aoValida).toHaveBeenCalledTimes(1)
  })

  it('useSessaoAtual: ninguem enquanto falta o termo; quem entrou depois do aceite', async () => {
    let sessao = FALTA_TERMOS
    servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }) })
    montarTela(<QuemEntrou />)
    await esperar(30)
    expect(screen.getByText('ninguém ainda')).toBeTruthy()
    sessao = EM_DIA
    aceitar()
    expect(await screen.findByText('entrou: Admin Teste')).toBeTruthy()
  })
})

describe('menu, barra do topo e pecas que dependem de quem entrou', () => {
  beforeEach(async () => {
    reais.Topbar = (await vi.importActual<{ default: unknown }>(`${D}/Topbar`)).default
    reais.Sidebar = (await vi.importActual<{ default: unknown }>(`${D}/Sidebar`)).default
  })
  const CONTADORES: Record<string, Rota> = {
    'GET /shares/recebidas/novas': { corpo: { quantidade: 2 } },
    'GET /grupos/pendencias': { corpo: { convites: 1, pedidos: 0, imagens_novas: 0 } },
  }

  it('menu: enquanto falta o termo nao pede os contadores nem mostra os itens do perfil; depois do aceite, sim', async () => {
    const SidebarReal = reais.Sidebar as typeof Sidebar
    let sessao = FALTA_CIENCIA
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }), ...CONTADORES })
    montarTela(<SidebarReal />)
    await esperar(40)
    expect(pedidosDeDados(servidor)).toEqual([])
    expect(screen.queryByRole('link', { name: 'Usuários' })).toBeNull()
    sessao = EM_DIA
    aceitar()
    expect(await screen.findByRole('link', { name: 'Usuários' })).toBeTruthy()
    await waitFor(() => expect(pedidosDeDados(servidor).sort()).toEqual(['GET /grupos/pendencias', 'GET /shares/recebidas/novas']))
  })

  it('menu com tudo em dia: pede os contadores uma vez, como antes', async () => {
    const SidebarReal = reais.Sidebar as typeof Sidebar
    const servidor = servidorFalso({ 'GET /auth/me': { corpo: EM_DIA }, ...CONTADORES })
    montarTela(<SidebarReal />)
    await waitFor(() => expect(pedidosDeDados(servidor).sort()).toEqual(['GET /grupos/pendencias', 'GET /shares/recebidas/novas']))
    await esperar(30)
    expect(pedidosDeDados(servidor)).toHaveLength(2)
  })

  it('menu sem login (401): nao pede contador nenhum', async () => {
    const SidebarReal = reais.Sidebar as typeof Sidebar
    const servidor = servidorFalso({ 'GET /auth/me': { status: 401 }, ...CONTADORES })
    montarTela(<SidebarReal />)
    await esperar(40)
    expect(pedidosDeDados(servidor)).toEqual([])
  })

  it('barra do topo: enquanto falta o termo nao mostra quem entrou nem pede nada; depois do aceite, mostra', async () => {
    const TopbarReal = reais.Topbar as typeof Topbar
    let sessao = FALTA_CIENCIA
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }) })
    montarTela(<TopbarReal />)
    await esperar(40)
    expect(screen.queryByText('Admin Teste')).toBeNull()
    expect(pedidosDeDados(servidor)).toEqual([])
    sessao = EM_DIA
    aceitar()
    expect(await screen.findByText('Admin Teste')).toBeTruthy()
  })

  it('"Editar depois do envio": escondido enquanto falta o termo; aparece depois do aceite', async () => {
    let sessao = { ...FALTA_CIENCIA, perfil: 'curador' }
    servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }) })
    montarTela(<BotaoEditarCuradoria curationId={3} />)
    await esperar(30)
    expect(screen.queryByRole('button')).toBeNull()
    sessao = { ...EM_DIA, perfil: 'curador' }
    aceitar()
    expect(await screen.findByRole('button', { name: /Editar/ })).toBeTruthy()
  })

  it('seletor de pessoas: enquanto falta o termo nao pede os grupos; depois do aceite, pede', async () => {
    let sessao = { ...FALTA_CIENCIA, perfil: 'professor' }
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }), 'GET /grupos': { corpo: { grupos: [{ id: 1, nome: 'Turma A', membros: [] }] } } })
    montarTela(<SeletorPessoasGrupos pessoas={[]} grupos={[]} aoMudar={() => {}} />)
    await esperar(30)
    expect(pedidosDeDados(servidor)).toEqual([])
    sessao = { ...EM_DIA, perfil: 'professor' }
    aceitar()
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho === '/grupos')).toBe(true))
  })
})

describe('convite pendente (aceito depois do login)', () => {
  const CODIGO = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'
  beforeEach(() => {
    esquecerConvitePendente()
    guardarConviteDaUrl(`?convite=${CODIGO}`)
  })
  afterEach(() => esquecerConvitePendente())

  it('enquanto falta o termo, o convite fica guardado e nao e enviado; depois do aceite, e', async () => {
    expect(lerConvitePendente()).toBe(CODIGO)
    let sessao = FALTA_TERMOS
    const servidor = servidorFalso({ 'GET /auth/me': () => ({ corpo: sessao }), 'POST /convites/aceitar': { corpo: { mensagem: 'ok' } } })
    montarTela(<ConvitePendente />)
    await esperar(40)
    expect(servidor.alteracoes()).toEqual([])
    expect(lerConvitePendente()).toBe(CODIGO)
    sessao = EM_DIA
    aceitar()
    expect((await screen.findByRole('status')).textContent).toMatch(/Convite aceito/)
    expect(servidor.alteracoes().map((p) => p.caminho)).toEqual(['/convites/aceitar'])
    expect(lerConvitePendente()).toBeNull()
  })

  it('sem login (401): o convite fica guardado e nada e enviado', async () => {
    const servidor = servidorFalso({ 'GET /auth/me': { status: 401 }, 'POST /convites/aceitar': { corpo: { mensagem: 'ok' } } })
    montarTela(<ConvitePendente />)
    await esperar(40)
    expect(servidor.alteracoes()).toEqual([])
    expect(lerConvitePendente()).toBe(CODIGO)
  })
})

describe('janela dos termos: avisa as telas quando o ultimo aceite acontece sem recarregar a pagina', () => {
  let ouvinte: ReturnType<typeof vi.fn>
  beforeEach(() => {
    ouvinte = vi.fn()
    window.addEventListener(EVENTO_TERMOS_ACEITOS, ouvinte)
  })
  afterEach(() => window.removeEventListener(EVENTO_TERMOS_ACEITOS, ouvinte))

  it('aceitou os Termos de Uso e o termo de ciencia ja estava aceito: avisa uma vez', async () => {
    const usuario = userEvent.setup()
    let termos = { versao: '2.0', pendente: true }
    servidorFalso({ 'GET /termos/meus': () => ({ corpo: termos }), 'GET /auth/termo-ciencia': { corpo: { versao: '2026-11', pendente: false } } })
    montarTela(<TermoCiencia />)
    await screen.findByRole('dialog', { name: 'Termos de Uso' })
    expect(ouvinte).not.toHaveBeenCalled()
    termos = { versao: '2.0', pendente: false }
    await usuario.click(screen.getByRole('button', { name: 'aceitei os termos' }))
    await waitFor(() => expect(ouvinte).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('aceitou os Termos de Uso mas falta o termo de ciencia: ainda nao avisa (o aceite dele recarrega a pagina)', async () => {
    const usuario = userEvent.setup()
    let termos = { versao: '2.0', pendente: true }
    servidorFalso({ 'GET /termos/meus': () => ({ corpo: termos }), 'GET /auth/termo-ciencia': { corpo: { versao: '2026-11', pendente: true } } })
    montarTela(<TermoCiencia />)
    await screen.findByRole('dialog', { name: 'Termos de Uso' })
    termos = { versao: '2.0', pendente: false }
    await usuario.click(screen.getByRole('button', { name: 'aceitei os termos' }))
    await screen.findByRole('dialog', { name: 'Termo de ciência' })
    expect(ouvinte).not.toHaveBeenCalled()
  })

  it('abrir uma tela com tudo em dia nao dispara o aviso', async () => {
    const servidor = servidorFalso({ 'GET /termos/meus': { corpo: { versao: '2.0', pendente: false } }, 'GET /auth/termo-ciencia': { corpo: { versao: '2026-11', pendente: false } } })
    montarTela(<TermoCiencia />)
    await waitFor(() => expect(servidor.pedidos).toHaveLength(2))
    await esperar(20)
    expect(ouvinte).not.toHaveBeenCalled()
  })
})
