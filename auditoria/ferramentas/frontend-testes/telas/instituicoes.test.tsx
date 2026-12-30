// @vitest-environment jsdom
//
// INSTITUICOES, ETAPA 2 (telas) - 30/11/2026. Especificacao de 18/11/2026.
//   - "Cadastre sua instituicao" e a confirmacao pelo link do e-mail (publicas);
//   - "Pedir acesso" com a lista de instituicoes com busca (decisao I8);
//   - tela "Instituicoes" (so o administrador do Radix);
//   - tela "Minha instituicao" (so o administrador da instituicao);
//   - "Usuarios" para o administrador da instituicao (sem criar, editar,
//     excluir, ver excluidos nem encerrar o acesso de todos).
// A protecao de verdade esta no servidor (backend/tests/test_instituicoes.py);
// aqui se confere o que a tela mostra e o que ela envia. Dados inventados.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CadastroInstituicaoPage from '../../../../frontend/src/app/instituicao/cadastro/page'
import ConfirmarInstituicaoPage from '../../../../frontend/src/app/instituicao/confirmar/page'
import InstituicoesPage from '../../../../frontend/src/app/instituicoes/page'
import MinhaInstituicaoPage from '../../../../frontend/src/app/minha-instituicao/page'
import SolicitarAcessoPage from '../../../../frontend/src/app/solicitar-acesso/page'
import UsuariosPage from '../../../../frontend/src/app/usuarios/page'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const roteador = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => roteador, usePathname: () => '/instituicoes' }))
vi.mock('../../../../frontend/src/components/Sidebar', () => ({ default: () => <nav aria-label="menu lateral" /> }))
vi.mock('../../../../frontend/src/components/Topbar', () => ({ default: () => <header aria-label="barra do topo" /> }))

const sessao = (perfil: string, id = 1) => ({ corpo: { id, nome: 'Pessoa Teste', email: 'pessoa@exemplo.test', perfil, foto_perfil_url: null } })
const enderecoCom = (caminho: string) => window.history.replaceState(null, '', caminho)

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  enderecoCom('/')
})

// ------------------------------------------------------------ cadastro publico
describe('Cadastre sua instituicao', () => {
  type Usuario = ReturnType<typeof userEvent.setup>
  async function preencher(u: Usuario, { declarar = true, aceitar = true, confirmar = 'uma frase de teste' } = {}) {
    await u.type(screen.getByLabelText(/Nome da instituição/), '  Faculdade Exemplo ')
    await u.type(screen.getByLabelText('Sigla'), 'FEX')
    await u.selectOptions(screen.getByLabelText(/^Tipo/), 'faculdade')
    await u.type(screen.getByLabelText('Cidade'), 'Florianópolis')
    await u.selectOptions(screen.getByLabelText('UF'), 'SC')
    await u.type(screen.getByLabelText(/Nome completo/), 'Admin Exemplo')
    await u.type(screen.getByLabelText(/E-mail institucional/), 'admin@exemplo.test')
    await u.type(screen.getByLabelText(/^Senha/), 'uma frase de teste')
    await u.type(screen.getByLabelText(/Confirmar senha/), confirmar)
    if (declarar) await u.click(screen.getByLabelText(/Declaro que represento/))
    if (aceitar) await u.click(screen.getByLabelText(/Termo de Adesão/))
    await u.click(screen.getByRole('button', { name: 'Enviar cadastro' }))
  }

  it.each([
    ['sem declarar que representa', { declarar: false }, 'É preciso declarar que representa a instituição e aceitar o Termo de Adesão.'],
    ['sem aceitar o termo', { aceitar: false }, 'É preciso declarar que representa a instituição e aceitar o Termo de Adesão.'],
    ['senhas diferentes', { confirmar: 'outra frase qualquer' }, 'As senhas não coincidem.'],
  ])('%s: avisa e nao envia', async (_n, opcoes, mensagem) => {
    const u = userEvent.setup()
    const servidor = servidorFalso({})
    montarTela(<CadastroInstituicaoPage />)
    await preencher(u, opcoes)
    expect(screen.getByRole('alert').textContent).toBe(mensagem)
    expect(servidor.pedidos).toEqual([])
  })

  it('envia os dados (sem espacos nas pontas) e mostra os proximos passos', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso({ 'POST /instituicoes/cadastro': { status: 201, corpo: { mensagem: 'ok' } } })
    montarTela(<CadastroInstituicaoPage />)
    await preencher(u)
    expect((await screen.findByRole('status')).textContent).toMatch(/link de confirmação/)
    expect(servidor.pedidos).toEqual([
      {
        metodo: 'POST',
        caminho: '/instituicoes/cadastro',
        corpo: {
          nome: 'Faculdade Exemplo', sigla: 'FEX', cidade: 'Florianópolis', uf: 'SC', pais: 'Brasil', tipo: 'faculdade',
          admin_nome: 'Admin Exemplo', admin_email: 'admin@exemplo.test', admin_cargo: null, admin_senha: 'uma frase de teste',
          declara_representar: true, aceita_termo_adesao: true,
        },
      },
    ])
    expect(screen.getByText(/digite a mesma senha/)).toBeTruthy()
  })

  it('mostra o aviso de que o Termo de Adesao e provisorio (texto traduzido, nao a chave)', () => {
    servidorFalso({})
    montarTela(<CadastroInstituicaoPage />)
    expect(screen.getByText(/Versão provisória do Termo de Adesão/)).toBeTruthy()
    expect(screen.queryByText(/CadastroInstituicao\./)).toBeNull()
  })

  it('senha recusada pelo servidor: mensagem traduzida', async () => {
    const u = userEvent.setup()
    servidorFalso({ 'POST /instituicoes/cadastro': { status: 422, corpo: { detail: 'Essa senha é muito comum ou fácil de adivinhar. Escolha outra (dica: uma frase curta).' } } })
    montarTela(<CadastroInstituicaoPage />)
    await preencher(u)
    expect((await screen.findByRole('alert')).textContent).toMatch(/muito comum/)
  })

  it.each([
    [429, 'Muitos pedidos para este e-mail. Se já recebeu uma mensagem do Rádix Imago, use a mais recente; senão, tente de novo daqui a uma hora.', /Muitos pedidos para este e-mail/],
    [503, 'Não foi possível enviar o e-mail de confirmação agora. Tente de novo em alguns minutos; se continuar, avise o administrador.', /não conseguimos enviar o e-mail/],
  ])('recusa %i do servidor: diz o motivo, e nao a mensagem geral (RDX-253)', async (status, detail, esperado) => {
    const u = userEvent.setup()
    servidorFalso({ 'POST /instituicoes/cadastro': { status, corpo: { detail } } })
    montarTela(<CadastroInstituicaoPage />)
    await preencher(u)
    expect((await screen.findByRole('alert')).textContent).toMatch(esperado)
  })
})

describe('Confirmar cadastro da instituicao', () => {
  it('le o codigo do link, envia com a senha e confirma', async () => {
    const u = userEvent.setup()
    enderecoCom('/instituicao/confirmar#token=codigo-xyz')
    const servidor = servidorFalso({ 'POST /instituicoes/confirmar-email': { corpo: { mensagem: 'ok' } } })
    montarTela(<ConfirmarInstituicaoPage />)
    await u.type(await screen.findByLabelText('Senha'), 'uma frase de teste')
    await u.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect((await screen.findByRole('status')).textContent).toMatch(/enviado para análise/)
    expect(servidor.pedidos[0].corpo).toEqual({ token: 'codigo-xyz', senha: 'uma frase de teste' })
  })

  it('senha errada: avisa e deixa tentar de novo', async () => {
    const u = userEvent.setup()
    enderecoCom('/instituicao/confirmar#token=codigo-xyz')
    servidorFalso({ 'POST /instituicoes/confirmar-email': { status: 401, corpo: { detail: 'Senha incorreta.' } } })
    montarTela(<ConfirmarInstituicaoPage />)
    await u.type(await screen.findByLabelText('Senha'), 'errada-123')
    await u.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Senha incorreta.')
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeTruthy()
  })

  it('sem codigo no endereco: link invalido e caminho para cadastrar de novo', async () => {
    enderecoCom('/instituicao/confirmar')
    servidorFalso({})
    montarTela(<ConfirmarInstituicaoPage />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/inválido/)
    expect(screen.getByRole('link', { name: 'Fazer o cadastro novamente' }).getAttribute('href')).toBe('/instituicao/cadastro')
  })
})

// ------------------------------------------------------------ pedir acesso com a lista
describe('Pedir acesso: lista de instituicoes (I8)', () => {
  const LISTA = [{ id: 7, nome: 'Universidade Exemplo', sigla: 'UEX' }]
  async function preencherBase(u: ReturnType<typeof userEvent.setup>) {
    await u.type(screen.getByLabelText('Nome completo'), 'Ana Teste')
    await u.type(screen.getByLabelText('E-mail'), 'ana@exemplo.test')
    await u.type(screen.getByLabelText('Senha'), 'uma frase de teste')
    await u.type(screen.getByLabelText('Confirmar'), 'uma frase de teste')
    await u.click(screen.getByRole('button', { name: 'Professor' }))
  }

  it('busca pelo que foi digitado, escolhe na lista e envia o id da instituicao', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso({ 'GET /instituicoes/lista?*': { corpo: LISTA }, 'POST /auth/request-access': { status: 201, corpo: {} } })
    montarTela(<SolicitarAcessoPage />)
    await preencherBase(u)
    await u.type(screen.getByRole('combobox', { name: 'Instituição (opcional)' }), 'uex')
    await u.click(await screen.findByRole('option', { name: 'Universidade Exemplo (UEX)' }))
    expect(screen.getByText(/Instituição escolhida/)).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Enviar solicitação' }))
    await screen.findByText(/Enviamos um link de confirmação/)
    expect(servidor.pedidos.some((p) => p.caminho === '/instituicoes/lista?q=uex')).toBe(true)
    expect(servidor.alteracoes()[0].corpo).toMatchObject({ instituicao: 'Universidade Exemplo (UEX)', instituicao_id: 7 })
  })

  it('nao esta na lista: o texto vai como antes (sem id) e ha o link para cadastrar a instituicao', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso({ 'GET /instituicoes/lista?*': { corpo: [] }, 'POST /auth/request-access': { status: 201, corpo: {} } })
    montarTela(<SolicitarAcessoPage />)
    await preencherBase(u)
    await u.type(screen.getByRole('combobox', { name: 'Instituição (opcional)' }), 'Clínica Teste')
    expect(await screen.findByText(/Não encontramos esta instituição/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'cadastrar sua instituição' }).getAttribute('href')).toBe('/instituicao/cadastro')
    await u.click(screen.getByRole('button', { name: 'Enviar solicitação' }))
    await screen.findByText(/Enviamos um link de confirmação/)
    const corpo = servidor.alteracoes()[0].corpo as Record<string, unknown>
    expect(corpo.instituicao).toBe('Clínica Teste')
    expect('instituicao_id' in corpo).toBe(false)
  })

  it('escolheu e depois mudou o texto: a escolha deixa de valer', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso({ 'GET /instituicoes/lista?*': { corpo: LISTA }, 'POST /auth/request-access': { status: 201, corpo: {} } })
    montarTela(<SolicitarAcessoPage />)
    await preencherBase(u)
    const campo = screen.getByRole('combobox', { name: 'Instituição (opcional)' })
    await u.type(campo, 'uex')
    await u.click(await screen.findByRole('option', { name: 'Universidade Exemplo (UEX)' }))
    await u.type(campo, ' - campus 2')
    await u.click(screen.getByRole('button', { name: 'Enviar solicitação' }))
    await screen.findByText(/Enviamos um link de confirmação/)
    expect('instituicao_id' in (servidor.alteracoes()[0].corpo as Record<string, unknown>)).toBe(false)
  })
})

// ------------------------------------------------------------ tela Instituicoes (Radix)
describe('Instituicoes (administrador do Radix)', () => {
  const PEDIDO = {
    id: 3, nome: 'Faculdade Exemplo', sigla: null, cidade: 'Florianópolis', uf: 'SC', pais: 'Brasil', tipo: 'faculdade',
    admin_nome: 'Admin Exemplo', admin_email: 'admin@exemplo.test', admin_cargo: 'Coordenação', criado_em: '2026-11-30T12:00:00Z',
  }
  const INST = { id: 9, nome: 'Universidade Exemplo', sigla: 'UEX', cidade: null, uf: 'SC', pais: 'Brasil', tipo: 'universidade_publica', situacao: 'ativa', aprovada_em: '2026-11-01T00:00:00Z', pessoas_por_perfil: { estudante: 2, professor: 1 } }
  function rotas(extra: Record<string, Rota> = {}): Record<string, Rota> {
    return {
      'GET /auth/me': sessao('administrador'),
      'GET /instituicoes/pedidos': { corpo: [PEDIDO] },
      'GET /instituicoes': { corpo: [INST] },
      'GET /instituicoes/indicacoes': { corpo: [] },
      'GET /instituicoes/nomes-antigos': { corpo: [{ texto: 'UEX', pessoas: 3 }] },
      ...extra,
    }
  }

  it('quem nao e administrador do Radix vai para "acesso negado"', async () => {
    servidorFalso({ 'GET /auth/me': sessao('administrador_instituicao') })
    montarTela(<InstituicoesPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/instituicoes'))
  })

  it('aprova com nome e sigla ajustados, depois de confirmar', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso(rotas({ 'POST /instituicoes/pedidos/3/aprovar': { corpo: { instituicao_id: 10, administrador_id: 20 } } }))
    montarTela(<InstituicoesPage />)
    const nome = await screen.findByLabelText('Nome (pode ajustar)')
    await u.clear(nome)
    await u.type(nome, 'Faculdade Exemplo de Odontologia')
    await u.type(screen.getByLabelText('Sigla'), 'FEO')
    await u.click(screen.getByRole('button', { name: 'Aprovar' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Aprovar' }))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(servidor.alteracoes()).toEqual([
      { metodo: 'POST', caminho: '/instituicoes/pedidos/3/aprovar', corpo: { nome: 'Faculdade Exemplo de Odontologia', sigla: 'FEO' } },
    ])
  })

  it.each([
    ['aprovar', /aprovada, mas o e-mail de aviso não saiu/],
    ['recusar', /recusado, mas o e-mail de aviso não saiu/],
  ])('%s: a decisao vale e a tela diz que o e-mail nao saiu (RDX-248)', async (acao, texto) => {
    const u = userEvent.setup()
    servidorFalso(rotas({ [`POST /instituicoes/pedidos/3/${acao}`]: { corpo: { aviso_enviado: false } } }))
    montarTela(<InstituicoesPage />)
    if (acao === 'aprovar') {
      await u.click(await screen.findByRole('button', { name: 'Aprovar' }))
      await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Aprovar' }))
    } else {
      await u.click(await screen.findByRole('button', { name: 'Recusar' }))
      await u.type(screen.getByLabelText(/Motivo da recusa/), 'Dados incompletos.')
      await u.click(screen.getByRole('button', { name: 'Confirmar recusa' }))
    }
    expect((await screen.findByRole('status')).textContent).toMatch(texto)
  })

  it('recusa exige motivo', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso(rotas({ 'POST /instituicoes/pedidos/3/recusar': { corpo: {} } }))
    montarTela(<InstituicoesPage />)
    await u.click(await screen.findByRole('button', { name: 'Recusar' }))
    await u.click(screen.getByRole('button', { name: 'Confirmar recusa' }))
    expect(screen.getByRole('alert').textContent).toBe('Escreva o motivo da recusa.')
    expect(servidor.alteracoes()).toEqual([])
    await u.type(screen.getByLabelText(/Motivo da recusa/), 'Dados incompletos.')
    await u.click(screen.getByRole('button', { name: 'Confirmar recusa' }))
    await waitFor(() => expect(servidor.alteracoes()).toEqual([{ metodo: 'POST', caminho: '/instituicoes/pedidos/3/recusar', corpo: { motivo: 'Dados incompletos.' } }]))
  })

  it('abre a instituicao: pessoas, atividades e suspender (com confirmacao)', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso(rotas({
      'GET /instituicoes/9': { corpo: { ...INST, pessoas: [{ id: 30, nome: 'Estudante Um', email: 'um@exemplo.test', perfil: 'estudante', ativo: true, bloqueado: false }] } },
      'GET /instituicoes/9/atividades?limite=100': { corpo: [{ id: 1, usuario_id: 30, acao: 'login', resultado: 'sucesso', criado_em: '2026-11-30T10:00:00Z' }] },
      'PATCH /instituicoes/9': { corpo: { ...INST, situacao: 'suspensa' } },
    }))
    montarTela(<InstituicoesPage />)
    await u.click(await screen.findByRole('tab', { name: /^Instituições/ }))
    await u.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(await screen.findByText('um@exemplo.test')).toBeTruthy()
    const atividades = screen.getAllByRole('table').at(-1) as HTMLElement
    expect(within(atividades).getByText('Estudante Um')).toBeTruthy()
    await u.click(screen.getByRole('button', { name: 'Suspender' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Suspender' }))
    await waitFor(() => expect(servidor.alteracoes()).toEqual([{ metodo: 'PATCH', caminho: '/instituicoes/9', corpo: { situacao: 'suspensa' } }]))
  })

  it('nomes antigos: marca os textos, escolhe a instituicao e liga', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso(rotas({ 'POST /instituicoes/9/vincular-nomes': { corpo: { vinculadas: 3 } } }))
    montarTela(<InstituicoesPage />)
    await u.click(await screen.findByRole('tab', { name: /^Nomes antigos/ }))
    await u.click(screen.getByRole('checkbox', { name: /UEX/ }))
    await u.selectOptions(screen.getByLabelText('Ligar à instituição'), '9')
    await u.click(screen.getByRole('button', { name: 'Ligar' }))
    expect((await screen.findByRole('status')).textContent).toBe('3 contas ligadas à instituição.')
    expect(servidor.alteracoes()).toEqual([{ metodo: 'POST', caminho: '/instituicoes/9/vincular-nomes', corpo: { textos: ['UEX'] } }])
  })
})

// ------------------------------------------------------------ Minha instituicao
describe('Minha instituicao (administrador da instituicao)', () => {
  const MINHA = { id: 9, nome: 'Universidade Exemplo', sigla: 'UEX', situacao: 'ativa', pessoas_por_perfil: { estudante: 2, professor: 1 } }
  const PESSOAS = [{ id: 30, nome: 'Professora Um', email: 'um@exemplo.test', perfil: 'professor', ativo: true, bloqueado: false }]
  function rotas(extra: Record<string, Rota> = {}): Record<string, Rota> {
    return {
      'GET /auth/me': sessao('administrador_instituicao', 5),
      'GET /instituicoes/minha': { corpo: MINHA },
      'GET /users/': { corpo: PESSOAS },
      'GET /instituicoes/minha/atividades?limite=100': { corpo: [{ id: 1, usuario_id: 5, acao: 'login', resultado: 'sucesso', criado_em: null }] },
      'GET /users/access-requests?status_filtro=pendente': { corpo: [{ id: 1 }, { id: 2 }] },
      ...extra,
    }
  }

  it('outro perfil vai para "acesso negado"', async () => {
    servidorFalso({ 'GET /auth/me': sessao('administrador') })
    montarTela(<MinhaInstituicaoPage />)
    await waitFor(() => expect(roteador.push).toHaveBeenCalledWith('/acesso-negado?de=/minha-instituicao'))
  })

  it('mostra a instituicao, os pedidos pendentes e as atividades ("Você" para as proprias)', async () => {
    servidorFalso(rotas())
    montarTela(<MinhaInstituicaoPage />)
    expect(await screen.findByRole('heading', { level: 1, name: /Universidade Exemplo/ })).toBeTruthy()
    expect(screen.getByText('Pedidos de acesso').parentElement?.textContent).toContain('2')
    expect(screen.getByText('Você')).toBeTruthy()
  })

  it('indica o 2o administrador (so vale com aprovacao do Radix)', async () => {
    const u = userEvent.setup()
    const servidor = servidorFalso(rotas({ 'POST /instituicoes/minha/indicar-administrador': { status: 201, corpo: { indicacao_id: 1, situacao: 'pendente' } } }))
    montarTela(<MinhaInstituicaoPage />)
    await u.selectOptions(await screen.findByLabelText('Pessoa indicada'), '30')
    await u.click(screen.getByRole('button', { name: 'Indicar' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Indicar' }))
    expect((await screen.findByRole('status')).textContent).toMatch(/enviada para aprovação/)
    expect(servidor.alteracoes()).toEqual([{ metodo: 'POST', caminho: '/instituicoes/minha/indicar-administrador', corpo: { usuario_id: 30 } }])
  })

  it('instituicao suspensa: aviso e nada para gerenciar', async () => {
    servidorFalso({ 'GET /auth/me': sessao('administrador_instituicao', 5), 'GET /instituicoes/minha': { status: 403, corpo: { detail: 'x' } } })
    montarTela(<MinhaInstituicaoPage />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/Instituição suspensa/)
    expect(screen.queryByRole('button', { name: 'Indicar' })).toBeNull()
  })
})

// ------------------------------------------------------------ Usuarios restrita
describe('Usuarios para o administrador da instituicao', () => {
  const PESSOAS = [
    { id: 30, nome: 'Professora Um', email: 'um@exemplo.test', perfil: 'professor', instituicao: 'Universidade Exemplo', instituicao_id: 9, ativo: true, bloqueado: false },
  ]
  it('ve a instituicao dele; sem criar, editar, excluir, ver excluidos ou encerrar todos; filtro so com os 4 perfis', async () => {
    servidorFalso({
      'GET /auth/me': sessao('administrador_instituicao', 5),
      'GET /users/': { corpo: PESSOAS },
      'GET /users/access-requests?status_filtro=pendente': { corpo: [] },
      'GET /instituicoes/minha': { corpo: { nome: 'Universidade Exemplo', sigla: 'UEX' } },
    })
    montarTela(<UsuariosPage />)
    await screen.findByRole('heading', { level: 1, name: 'Usuários' })
    expect(await screen.findByText(/Pedidos de acesso e pessoas de Universidade Exemplo \(UEX\)/)).toBeTruthy()
    for (const nome of ['Novo usuário', 'Ver excluídos', 'Editar', 'Excluir', 'Encerrar acesso de todos']) {
      expect(screen.queryByRole('button', { name: nome })).toBeNull()
    }
    expect(screen.getByRole('button', { name: 'Bloquear' })).toBeTruthy()
    const filtro = screen.getAllByRole('combobox')[0] as HTMLSelectElement
    expect([...filtro.options].map((o) => o.value)).toEqual(['', 'curador', 'professor', 'estudante', 'pesquisador'])
    expect(roteador.push).not.toHaveBeenCalled()
  })

  it('administrador do Radix: filtro por instituicao', async () => {
    const u = userEvent.setup()
    servidorFalso({
      'GET /auth/me': sessao('administrador'),
      'GET /users/': { corpo: [...PESSOAS, { id: 31, nome: 'Sem Vinculo', email: 'sv@exemplo.test', perfil: 'estudante', instituicao: null, instituicao_id: null, ativo: true, bloqueado: false }] },
      'GET /users/access-requests?status_filtro=pendente': { corpo: [] },
      'GET /instituicoes': { corpo: [{ id: 9, nome: 'Universidade Exemplo', sigla: 'UEX' }] },
    })
    montarTela(<UsuariosPage />)
    const filtro = await screen.findByRole('combobox', { name: 'Filtrar por instituição' })
    await u.selectOptions(filtro, '9')
    expect(screen.queryByText('Sem Vinculo')).toBeNull()
    expect(screen.getByText('Professora Um')).toBeTruthy()
    await u.selectOptions(filtro, 'sem')
    expect(screen.queryByText('Professora Um')).toBeNull()
    expect(screen.getByText('Sem Vinculo')).toBeTruthy()
  })
})
