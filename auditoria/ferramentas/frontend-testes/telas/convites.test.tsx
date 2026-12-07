// @vitest-environment jsdom
//
// CONVITE PARA QUEM AINDA NAO TEM CADASTRO (05/12/2026, Documento Mestre 8.2/8.3)
// - ConvidarPessoa: gera o link (so cadastro), copia, lista, autoriza e revoga;
// - ConvitePendente: depois do login envia o convite guardado e avisa (so com
//   a sessao confirmada e os termos aceitos - decisao D11, 07/12/2026; os
//   casos "falta o termo" estao em termo-antes-dos-dados.test.tsx);
// - lib/convitePendente: guarda so codigos no formato certo.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ConvidarPessoa from '../../../../frontend/src/components/convites/ConvidarPessoa'
import ConvitePendente from '../../../../frontend/src/components/convites/ConvitePendente'
import { esquecerConvitePendente, guardarConviteDaUrl, lerConvitePendente } from '../../../../frontend/src/lib/convitePendente'
import { montarTela, servidorFalso } from './apoio/montar'

const caminho = { atual: '/dashboard' }
vi.mock('next/navigation', () => ({ usePathname: () => caminho.atual }))

const CODIGO = 'a'.repeat(43)
// quem entrou, com os termos aceitos (GET /auth/me)
const LOGADA = { corpo: { id: 9, nome: 'Ana Convidada', email: 'ana@exemplo.test', perfil: 'estudante', foto_perfil_url: null, termos_uso_pendentes: false, termo_ciencia_pendente: false } }
const ACEITO = { id: 7, total_imagens: 2, situacao: 'aceito', expira_em: '2026-12-12T10:00:00Z', convidado: 'Ana' }
const PENDENTE = { id: 8, total_imagens: 1, situacao: 'pendente', expira_em: '2026-12-12T10:00:00Z', convidado: null }

beforeEach(() => {
  localStorage.clear()
  caminho.atual = '/dashboard'
})
afterEach(() => cleanup())

it('lib: guarda so codigo valido e apaga', () => {
  expect(guardarConviteDaUrl('?convite=curto')).toBe(false)
  expect(guardarConviteDaUrl('?outra=1')).toBe(false)
  expect(lerConvitePendente()).toBeNull()
  expect(guardarConviteDaUrl(`?convite=${CODIGO}`)).toBe(true)
  expect(lerConvitePendente()).toBe(CODIGO)
  esquecerConvitePendente()
  expect(lerConvitePendente()).toBeNull()
})

it('gera o link, copia e mostra a validade; lista convites com autorizar e revogar', async () => {
  const usuario = userEvent.setup()
  const escrever = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: escrever }, configurable: true })
  let lista = [ACEITO, PENDENTE, { ...PENDENTE, id: 9, situacao: 'vencido' }]
  const servidor = servidorFalso({
    'GET /convites/meus': () => ({ corpo: { itens: lista } }),
    'POST /convites': { status: 201, corpo: { id: 10, link: 'http://app/solicitar-acesso?convite=xyz', expira_em: '2026-12-12T10:00:00Z' } },
    'POST /convites/7/compartilhar': () => {
      lista = [PENDENTE]
      return { corpo: {} }
    },
    'DELETE /convites/8': () => {
      lista = []
      return { corpo: {} }
    },
  })
  montarTela(<ConvidarPessoa curationIds={[1, 2]} />)
  expect(await screen.findByText('Ana aceitou')).toBeTruthy()
  expect(screen.queryAllByRole('listitem')).toHaveLength(2) // o vencido nao aparece

  await usuario.click(screen.getByRole('button', { name: 'Gerar link de convite' }))
  const campo = (await screen.findByRole('textbox', { name: 'Link do convite' })) as HTMLInputElement
  expect(campo.value).toBe('http://app/solicitar-acesso?convite=xyz')
  expect(servidor.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/convites', corpo: { curation_ids: [1, 2] } })
  expect(screen.getByText(/Válido até 12\/12/)).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: 'Copiar link' }))
  expect(escrever).toHaveBeenCalledWith('http://app/solicitar-acesso?convite=xyz')

  await usuario.click(screen.getByRole('button', { name: /Autorizar/ }))
  await waitFor(() => expect(screen.queryByText('Ana aceitou')).toBeNull())
  await usuario.click(screen.getByRole('button', { name: 'Revogar convite' }))
  await waitFor(() => expect(screen.queryAllByRole('listitem')).toHaveLength(0))
})

it('erros: gerar e autorizar avisam sem quebrar', async () => {
  const usuario = userEvent.setup()
  servidorFalso({
    'GET /convites/meus': { corpo: { itens: [ACEITO] } },
    'POST /convites': { status: 404, corpo: { detail: 'x' } },
    'POST /convites/7/compartilhar': 'SEM_CONEXAO',
  })
  montarTela(<ConvidarPessoa curationIds={[1]} />)
  await usuario.click(await screen.findByRole('button', { name: /Autorizar/ }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível concluir/)
  await usuario.click(screen.getByRole('button', { name: 'Gerar link de convite' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/Não foi possível gerar/)
})

it('pendente: depois do login aceita, apaga e avisa; fecha o aviso', async () => {
  const usuario = userEvent.setup()
  guardarConviteDaUrl(`?convite=${CODIGO}`)
  const servidor = servidorFalso({ 'GET /auth/me': LOGADA, 'POST /convites/aceitar': { corpo: { mensagem: 'ok' } } })
  montarTela(<ConvitePendente />)
  expect((await screen.findByRole('status')).textContent).toMatch(/Convite aceito/)
  expect(servidor.alteracoes()[0].corpo).toEqual({ token: CODIGO })
  expect(lerConvitePendente()).toBeNull()
  await usuario.click(screen.getByRole('button', { name: 'Fechar aviso' }))
  expect(screen.queryByRole('status')).toBeNull()
})

it('pendente: convite invalido avisa; sem login guarda para depois; tela publica nao envia', async () => {
  guardarConviteDaUrl(`?convite=${CODIGO}`)
  // sem login: nem chega a enviar (antes enviava e o servidor recusava)
  const semLogin = servidorFalso({ 'GET /auth/me': { status: 401 }, 'POST /convites/aceitar': { status: 401 } })
  montarTela(<ConvitePendente />)
  await waitFor(() => expect(semLogin.pedidos.map((p) => p.caminho)).toEqual(['/auth/me']))
  await new Promise((r) => setTimeout(r, 20))
  expect(semLogin.alteracoes()).toEqual([])
  expect(lerConvitePendente()).toBe(CODIGO)
  expect(screen.queryByRole('status')).toBeNull()
  cleanup()

  // a sessao caiu entre a pergunta e o envio (401 no envio): continua guardado
  servidorFalso({ 'GET /auth/me': LOGADA, 'POST /convites/aceitar': { status: 401 } })
  montarTela(<ConvitePendente />)
  await new Promise((r) => setTimeout(r, 30))
  expect(lerConvitePendente()).toBe(CODIGO)
  expect(screen.queryByRole('status')).toBeNull()
  cleanup()

  caminho.atual = '/solicitar-acesso'
  const publico = servidorFalso({})
  montarTela(<ConvitePendente />)
  expect(publico.pedidos).toHaveLength(0)
  cleanup()

  caminho.atual = '/dashboard'
  servidorFalso({ 'GET /auth/me': LOGADA, 'POST /convites/aceitar': { status: 404, corpo: { detail: 'x' } } })
  montarTela(<ConvitePendente />)
  expect((await screen.findByRole('status')).textContent).toMatch(/vencido, foi revogado/)
  expect(lerConvitePendente()).toBeNull()
})
