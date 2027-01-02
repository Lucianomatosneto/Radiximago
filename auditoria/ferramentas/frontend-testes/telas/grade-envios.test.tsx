// @vitest-environment jsdom
//
// "IMAGENS ENVIADAS POR MIM" EM GRADE (pedido do video, 22/11/2026):
// frontend/src/components/envios/GradeEnvios.tsx, usada em Minhas imagens.
// Mesmo padrao das outras telas: quadrados numerados com a situacao, caixa de
// selecao, "i" com as informacoes e lupa (abrir no visualizador); barra com
// selecao e as acoes alinhadas ao lado de "Ver selecionadas":
// - equipe (professor, curador, administrador): Enviar a pessoas ou grupos;
// - quem tem imagem "so para mim"/devolvida: Enviar para analise e Retirar;
// - Ver selecionadas: abre o visualizador com as selecionadas juntas.
// Filtro por tipo vem da tela (prop filtroTipo).
// Simulados: miniatura (imagem real) e seletor de pessoas (teste proprio).
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GradeEnvios from '../../../../frontend/src/components/envios/GradeEnvios'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

vi.mock('../../../../frontend/src/components/MiniaturaFila', () => ({ default: ({ alt }: { alt: string }) => <img alt={alt} /> }))
// visor nativo das selecionadas (testado no proprio VisorEnviosNativo): aqui
// so confirmamos que ele abre com as imagens certas e no indice certo
vi.mock('../../../../frontend/src/components/envios/VisorEnviosNativo', () => ({
  default: ({ itens, indiceInicial }: { itens: { id: number; study_instance_uid: string | null; em_volume?: boolean }[]; indiceInicial: number }) => (
    <div role="dialog" aria-label="Imagens enviadas">visor nativo: {itens.map((i) => i.id).join(',')} ({itens.map((i) => i.study_instance_uid).join(',')}) @ {indiceInicial} volumes: {itens.filter((i) => i.em_volume).map((i) => i.id).join(',')}</div>
  ),
}))
// barra de ações comum (salvar como / imprimir / e-mail / compartilhar com
// pessoas e grupos) - testada no próprio AcoesSelecao; aqui só confirmamos que
// a grade a monta com as imagens selecionadas
vi.mock('../../../../frontend/src/components/pesquisa/AcoesSelecao', () => ({
  default: ({ itens }: { itens: { curation_id: number }[] }) => (
    <div data-acoes={itens.map((i) => i.curation_id).join(',')}>ações da seleção</div>
  ),
}))
vi.mock('../../../../frontend/src/components/segundaOpiniao/PedirSegundaOpiniaoLote', () => ({
  default: ({ curationIds }: { curationIds: number[] }) => (
    <button type="button">pedir 2ª opinião ({curationIds.length})</button>
  ),
}))

const item = (id: number, situacao: string, extra: object = {}) => ({
  id,
  situacao,
  enviado_em: '2026-11-10T12:00:00Z',
  enviado_por: null,
  analista: null,
  analise_nota: null,
  devolucao_nota: null,
  curation_id: null,
  study_instance_uid: `1.2.${id}`,
  tipo_radiografia: 'periapical',
  ...extra,
})
const ITENS = [
  item(1, 'so_para_mim'),
  item(2, 'devolvida', { devolucao_nota: 'Imagem cortada', tipo_radiografia: 'oclusal' }),
  item(3, 'na_fila', { enviada_para: 2, tipo_radiografia: null }),
  item(4, 'so_para_mim', { em_volume: true, cortes: 120, tipo_radiografia: 'tomografia' }),
]
const ANALISTAS = { pessoas: [{ id: 21, nome: 'Prof. Teste', perfil: 'professor' }] }
const rotas = (extra: Record<string, Rota> = {}): Record<string, Rota> => ({
  'GET /envios/meus': { corpo: { itens: ITENS } },
  'GET /envios/analistas': { corpo: ANALISTAS },
  ...extra,
})
function abrir(r: Record<string, Rota>, { podeCurar = false, filtroTipo = null as string | null } = {}) {
  const servidor = servidorFalso(r)
  montarTela(<GradeEnvios filtroTipo={filtroTipo} podeCurar={podeCurar} />)
  return servidor
}
const acoesSelecao = () => document.querySelector('[data-acoes]')
const quadrado = (id: number) => screen.getByRole('img', { name: `Imagem nº ${id}` }).closest('[data-cartao-envio]') as HTMLElement
const marcar = (id: number) => fireEvent.click(within(quadrado(id)).getByRole('checkbox'))

afterEach(() => cleanup())

describe('grade das imagens enviadas por mim', () => {
  it('mostra os quadrados numerados com a situacao; sem imagens, o aviso de vazio', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    expect(within(quadrado(2)).getByText('Devolvida')).toBeTruthy()
    expect(within(quadrado(4)).getByText('TC · 120 cortes')).toBeTruthy()
    cleanup()
    abrir(rotas({ 'GET /envios/meus': { corpo: { itens: [] } } }))
    expect(await screen.findByText(/Você ainda não enviou nenhuma imagem/)).toBeTruthy()
  })

  it('o filtro por tipo esconde as de outro tipo (sem tipo so aparece em Todos)', async () => {
    abrir(rotas(), { filtroTipo: 'periapical' })
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    expect(screen.queryByRole('img', { name: 'Imagem nº 2' })).toBeNull()
    expect(screen.queryByRole('img', { name: 'Imagem nº 3' })).toBeNull()
    expect(screen.queryByRole('img', { name: 'Imagem nº 4' })).toBeNull()
  })

  it('o "i" mostra as informacoes da imagem', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 2' })
    fireEvent.click(within(quadrado(2)).getByRole('button', { name: 'Ver informações' }))
    expect(within(quadrado(2)).getByText(/Imagem cortada/)).toBeTruthy()
  })

  it('o "i" mostra a linha do tempo (histórico) da imagem enviada', async () => {
    // 20/12/2026 (v6 Seção 7): ao abrir o "i", busca /envios/{id}/historico e lista as etapas datadas
    abrir(rotas({
      'GET /envios/1/historico': { corpo: { eventos: [
        { acao: 'upload_imagem', quando: '2026-12-01T10:00:00Z' },
        { acao: 'imagem_enviada_pessoas', quando: '2026-12-02T10:00:00Z' },
      ] } },
    }))
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    fireEvent.click(within(quadrado(1)).getByRole('button', { name: 'Ver informações' }))
    expect(await within(quadrado(1)).findByText('Histórico')).toBeTruthy()
    expect(within(quadrado(1)).getByText('Enviada')).toBeTruthy()
    expect(within(quadrado(1)).getByText('Enviada a pessoas/grupos')).toBeTruthy()
  })

  it('com seleção, mostra a barra de ações completa (salvar/imprimir/compartilhar) com as imagens escolhidas', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    expect(acoesSelecao()).toBeNull() // só com seleção
    marcar(1)
    marcar(3)
    await waitFor(() => expect(acoesSelecao()).not.toBeNull())
    expect(acoesSelecao()?.getAttribute('data-acoes')).toBe('1,3')
  })

  it('"Pedir segunda opinião" só aparece para curador/administrador (podeCurar)', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    marcar(1)
    expect(screen.queryByRole('button', { name: /pedir 2ª opinião/ })).toBeNull()
    cleanup()
    abrir(rotas(), { podeCurar: true })
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    marcar(1)
    expect(screen.getByRole('button', { name: /pedir 2ª opinião/ })).toBeTruthy()
  })

  it('estudante: nao envia a pessoas; manda as selecionadas para analise com quem escolher', async () => {
    const usuario = userEvent.setup()
    const servidor = abrir(
      rotas({
        'POST /envios/1/analise': { corpo: { mensagem: 'ok' } },
        'POST /envios/2/analise': { corpo: { mensagem: 'ok' } },
      }),
    )
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    marcar(1)
    marcar(2)
    await usuario.click(screen.getByRole('button', { name: 'Enviar para a fila de curadoria' }))
    await usuario.selectOptions(screen.getByRole('combobox', { name: 'Quem vai analisar' }), '21')
    await usuario.type(screen.getByRole('textbox', { name: 'Recado (opcional)' }), 'Ajuda?')
    await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(servidor.alteracoes()).toHaveLength(2))
    expect(servidor.alteracoes()[0]).toEqual({ metodo: 'POST', caminho: '/envios/1/analise', corpo: { analista_id: 21, nota: 'Ajuda?' } })
  })

  it('"Enviar para a fila de curadoria" so aparece se todas as selecionadas ainda sao so minhas ou devolvidas; a lixeira so nas do dono', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    marcar(1)
    marcar(3) // na fila
    expect(screen.queryByRole('button', { name: 'Enviar para a fila de curadoria' })).toBeNull()
    // lixeira por imagem: aparece na "so minha" (1), nao na "na fila" (3)
    expect(within(quadrado(1)).getByRole('button', { name: 'Excluir a imagem 1' })).toBeTruthy()
    expect(within(quadrado(3)).queryByRole('button', { name: /Excluir/ })).toBeNull()
  })

  it('a lixeira de uma imagem pede confirmacao e exclui aquela imagem', async () => {
    const usuario = userEvent.setup()
    const servidor = abrir(rotas({ 'DELETE /envios/1': { corpo: { mensagem: 'ok' } } }))
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    await usuario.click(within(quadrado(1)).getByRole('button', { name: 'Excluir a imagem 1' }))
    await usuario.click(await screen.findByRole('button', { name: 'Sim, excluir' }))
    await waitFor(() => expect(servidor.alteracoes()).toHaveLength(1))
    expect(servidor.alteracoes().map((a) => `${a.metodo} ${a.caminho}`)).toEqual(['DELETE /envios/1'])
  })

  it('"Ver selecionadas" abre o visor nativo com as selecionadas', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    marcar(1)
    marcar(2)
    fireEvent.click(screen.getByRole('button', { name: /Ver 2 selecionadas/ }))
    const visor = await screen.findByRole('dialog', { name: 'Imagens enviadas' })
    expect(visor.textContent).toContain('1,2')
    expect(visor.textContent).toContain('1.2.1,1.2.2') // o visor abre pelo numero do estudo (RDX-312)
  })

  it('a lupa de uma imagem abre o visor nativo nela, no contexto das visíveis', async () => {
    abrir(rotas())
    await screen.findByRole('img', { name: 'Imagem nº 1' })
    fireEvent.click(within(quadrado(2)).getByRole('button', { name: 'Abrir no visualizador' }))
    const visor = await screen.findByRole('dialog', { name: 'Imagens enviadas' })
    // abre com todas as visíveis começando no índice da nº 2
    expect(visor.textContent).toContain('@ 1')
    expect(visor.textContent).toMatch(/volumes: 4$/) // so a tomografia ganha o caminho para a Estacao (RDX-382)
  })
})

describe('recebidas de colegas (Compartilhadas comigo, 22/11/2026)', () => {
  const RECEBIDAS = [
    item(11, 'na_fila', { enviado_por: 'Prof. Silva', nova: true }),
    item(12, 'no_banco', { enviado_por: 'Curadora Lima', tipo_radiografia: 'oclusal' }),
  ]
  const rotasRecebidas = (extra: Record<string, Rota> = {}): Record<string, Rota> => ({
    'GET /envios/recebidas': { corpo: { itens: RECEBIDAS } },
    'POST /envios/recebidas/vistas': { status: 204 },
    ...extra,
  })
  function abrirRecebidas(r: Record<string, Rota>, filtroTipo: string | null = null) {
    const servidor = servidorFalso(r)
    montarTela(<GradeEnvios modo="recebidas" filtroTipo={filtroTipo} />)
    return servidor
  }

  it('mostra quem enviou no "i", marca as novas como vistas e oferece a barra de ações + Ver selecionadas', async () => {
    const servidor = abrirRecebidas(rotasRecebidas())
    expect(await screen.findByRole('heading', { name: 'Recebidas de colegas' })).toBeTruthy()
    await screen.findByRole('img', { name: 'Imagem nº 11' })
    fireEvent.click(within(quadrado(11)).getByRole('button', { name: 'Ver informações' }))
    expect(within(quadrado(11)).getByText(/Enviada por Prof\. Silva/)).toBeTruthy()
    await waitFor(() => expect(servidor.alteracoes()).toEqual([{ metodo: 'POST', caminho: '/envios/recebidas/vistas', corpo: undefined }]))
    marcar(11)
    // agora as recebidas também têm a barra completa (salvar/imprimir/compartilhar)
    await waitFor(() => expect(acoesSelecao()).not.toBeNull())
    expect(acoesSelecao()?.getAttribute('data-acoes')).toBe('11')
    // mas não as ações de dono (análise/retirar) nem "pedir 2ª opinião"
    expect(screen.queryByRole('button', { name: /Excluir/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /pedir 2ª opinião/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Ver 1 selecionada/ })).toBeTruthy()
    expect(servidor.pedidos.some((p) => p.caminho === '/envios/analistas')).toBe(false)
  })

  it('sem nenhuma recebida: a secao nao aparece', async () => {
    const servidor = abrirRecebidas(rotasRecebidas({ 'GET /envios/recebidas': { corpo: { itens: [] } } }))
    await waitFor(() => expect(servidor.pedidos.some((p) => p.caminho === '/envios/recebidas')).toBe(true))
    expect(screen.queryByRole('heading', { name: 'Recebidas de colegas' })).toBeNull()
  })

  it('o filtro por tipo vale aqui tambem', async () => {
    abrirRecebidas(rotasRecebidas(), 'oclusal')
    await screen.findByRole('img', { name: 'Imagem nº 12' })
    expect(screen.queryByRole('img', { name: 'Imagem nº 11' })).toBeNull()
  })
})
