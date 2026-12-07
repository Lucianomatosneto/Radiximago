// BUG-45 (06/12/2026): topo, menu e tela perguntavam a sessao ao mesmo tempo
// (3 pedidos iguais). Perguntas simultaneas dividem UM pedido.
//
// D-8 da reconferencia de 06/12 (07/12/2026): na producao cada tela ainda fazia
// 2 pedidos a /auth/me - o segundo saia meio segundo depois, quando a tela
// montava ja com a resposta do primeiro. Agora a resposta VALIDA vale por 2
// segundos: quem pergunta logo em seguida reaproveita. So a valida e so por
// esse instante: sessao recusada e falta de conexao perguntam sempre de novo.
//
// D11 (07/12/2026): quando a sessao muda sem recarregar a pagina (entrar no
// sistema, aceitar um termo), esquecerSessao() descarta tambem a pergunta que
// estiver NO AR: a resposta dela e de antes da mudanca e nao pode ser
// entregue, nem guardada, para quem pergunta depois.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { esquecerSessao, obterSessaoAtual } from '../../../../frontend/src/lib/sessao'

const valida = () => new Response(JSON.stringify({ id: 1, perfil: 'curador', nome: 'A', email: 'a@x.test', foto_perfil_url: null }), { status: 200 })

function passar(ms: number) {
  vi.setSystemTime(Date.now() + ms)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }) // so o relogio; as promessas seguem normais
  esquecerSessao()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('perguntas ao mesmo tempo fazem um pedido so', async () => {
  const pedir = vi.fn(async () => valida())
  vi.stubGlobal('fetch', pedir)
  const [a, b, c] = await Promise.all([obterSessaoAtual(), obterSessaoAtual(), obterSessaoAtual()])
  expect(pedir).toHaveBeenCalledTimes(1)
  expect(a).toEqual(b)
  expect(c.estado).toBe('valida')
})

it('D-8: a tela que monta meio segundo depois reaproveita a resposta - continua UM pedido', async () => {
  const pedir = vi.fn(async () => valida())
  vi.stubGlobal('fetch', pedir)
  const primeira = await obterSessaoAtual()
  passar(550) // o intervalo medido na producao (0,74 s -> 1,29 s)
  const segunda = await obterSessaoAtual()
  expect(pedir).toHaveBeenCalledTimes(1)
  expect(segunda).toEqual(primeira)
})

it('passados 2 segundos, pergunta de novo ao servidor (nada fica guardado alem disso)', async () => {
  const pedir = vi.fn(async () => valida())
  vi.stubGlobal('fetch', pedir)
  await obterSessaoAtual()
  passar(1900)
  await obterSessaoAtual()
  expect(pedir).toHaveBeenCalledTimes(1)
  passar(200) // 2,1 s depois da resposta
  await obterSessaoAtual()
  expect(pedir).toHaveBeenCalledTimes(2)
})

it('sessao recusada (401) nunca e reaproveitada', async () => {
  const pedir = vi.fn(async () => new Response('{}', { status: 401 }))
  vi.stubGlobal('fetch', pedir)
  expect((await obterSessaoAtual()).estado).toBe('invalida')
  passar(100)
  expect((await obterSessaoAtual()).estado).toBe('invalida')
  expect(pedir).toHaveBeenCalledTimes(2)
})

it('sem conexao nunca e reaproveitada: a tentativa seguinte vai ao servidor e pode dar certo', async () => {
  const pedir = vi.fn()
  pedir.mockRejectedValueOnce(new TypeError('rede fora'))
  pedir.mockResolvedValueOnce(valida())
  vi.stubGlobal('fetch', pedir)
  expect((await obterSessaoAtual()).estado).toBe('sem_conexao')
  passar(100)
  expect((await obterSessaoAtual()).estado).toBe('valida')
  expect(pedir).toHaveBeenCalledTimes(2)
})

it('uma resposta que deixa de ser valida apaga a guardada', async () => {
  const pedir = vi.fn()
  pedir.mockResolvedValueOnce(valida())
  pedir.mockResolvedValueOnce(new Response('{}', { status: 401 }))
  pedir.mockResolvedValueOnce(new Response('{}', { status: 401 }))
  vi.stubGlobal('fetch', pedir)
  expect((await obterSessaoAtual()).estado).toBe('valida')
  passar(2100)
  expect((await obterSessaoAtual()).estado).toBe('invalida')
  passar(10)
  expect((await obterSessaoAtual()).estado).toBe('invalida') // nao volta a "valida" de antes
  expect(pedir).toHaveBeenCalledTimes(3)
})

it('esquecerSessao() descarta a resposta guardada (usado ao entrar no sistema)', async () => {
  const pedir = vi.fn(async () => valida())
  vi.stubGlobal('fetch', pedir)
  await obterSessaoAtual()
  esquecerSessao()
  await obterSessaoAtual()
  expect(pedir).toHaveBeenCalledTimes(2)
})

it('D11: a pergunta que estava no ar quando a sessao mudou nao serve para quem pergunta depois', async () => {
  const sessao = (falta: boolean) =>
    new Response(JSON.stringify({ id: 1, perfil: 'curador', nome: 'A', email: 'a@x.test', foto_perfil_url: null, termos_uso_pendentes: false, termo_ciencia_pendente: falta }), { status: 200 })
  let soltar: (resposta: Response) => void = () => {}
  const pedir = vi.fn()
  pedir.mockImplementationOnce(() => new Promise<Response>((resolver) => (soltar = resolver))) // fica presa no caminho
  pedir.mockResolvedValueOnce(sessao(false))
  vi.stubGlobal('fetch', pedir)

  const antiga = obterSessaoAtual() // perguntou antes do aceite: ainda no ar
  esquecerSessao() // o termo foi aceito
  const nova = await obterSessaoAtual() // pergunta de novo, nao espera a antiga
  expect(pedir).toHaveBeenCalledTimes(2)
  expect(nova).toMatchObject({ estado: 'valida', sessao: { termo_ciencia_pendente: false } })

  soltar(sessao(true)) // a resposta antiga chega atrasada, dizendo "falta aceitar"
  expect(await antiga).toMatchObject({ estado: 'valida', sessao: { termo_ciencia_pendente: true } })
  // ...e nao passa por cima da nova
  expect(await obterSessaoAtual()).toEqual(nova)
  expect(pedir).toHaveBeenCalledTimes(2)
})

