// @vitest-environment jsdom
//
// COMPLETAR A TINTA QUE FALTA (RDX-366), na janela 3D da estrutura: o Radix propoe, em previa, e a pessoa acrescenta ou nao.
// A cena e falsa (a de verdade esta em estacao-real/completar-tinta.spec.ts). Exame artificial.
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Estrutura3d from '../../../../frontend/src/components/segmentacao/Estrutura3d'
import { completarTinta } from '../../../../frontend/src/lib/completarTinta'
import { desempacotarVoxels, empacotarVoxels } from '../../../../frontend/src/lib/segmentacao3d'
import { distancia2 } from '../../../../frontend/src/lib/superficie3d'
import { exame } from '../vitest/denteDePintura'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const cena = vi.hoisted(() => ({
  mostrar: vi.fn(() => ({ triangulos: 1234, tamanhoMm: [20, 24, 30] })),
  opacidade: vi.fn(), cor: vi.fn(), vista: vi.fn(), densidade: vi.fn(), porDentro: vi.fn(() => true), ler: vi.fn(() => null), tirarMarca: vi.fn(),
  destacar: vi.fn((_p: unknown) => undefined), girar: vi.fn(), redimensionar: vi.fn(), foto: vi.fn(), stl: vi.fn(), destruir: vi.fn(),
}))
vi.mock('../../../../frontend/src/components/segmentacao/cena3dEstrutura', () => ({ criarCena3dEstrutura: () => cena }))

beforeEach(() => vi.clearAllMocks())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const DO_3D = 'GET /segmentacoes/ficha/1/estrutura3d?nome=Dente+11&interpolar=false&pessoal=true&tons_da_caixa=true'
const BUSCA = `${DO_3D}&ocupados=true`
const POR = 'POST /segmentacoes/ficha/1/estrutura-acrescentar'
const TIRAR = 'POST /segmentacoes/ficha/1/estrutura-tirar'
const DESFAZER = `${TIRAR}/desfazer`

/** um dente pintado 0,5 mm para dentro, com a metade direita em volta ocupada por outra estrutura */
function cenario({ inteiro = false, borrao = false } = {}) {
  const e = exame({ borrao: borrao ? [4.6, 0, 1] : null })
  const fundo = distancia2((i) => !e.dente[i], e.dimensoes, [1, 1, 1])
  const tinta = inteiro || borrao ? e.tinta : e.dente.map((d, i) => (d && Math.sqrt(fundo[i]) * 0.3 > 0.5 ? 1 : 0))
  const ocupados = tinta.map((t, i) => (!t && i % e.dimensoes[0] > e.dimensoes[0] / 2 ? 1 : 0))
  return { ...e, tinta, ocupados }
}
type Cenario = ReturnType<typeof cenario>
function dados(e: Cenario, extra: object = {}) {
  let texto = ''
  new Uint8Array(e.tons.buffer).forEach((b) => { texto += String.fromCharCode(b) })
  return {
    curation_id: 1, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 60 }, interpolado: false, dimensoes: e.dimensoes, espacamento_mm: e.espacamento,
    origem_mm: [30, 15, 6], voxels_pintados: e.tinta.reduce((s, v) => s + v, 0), volume_mm3: 500, calibrado: false, dados: empacotarVoxels(e.tinta), tons_da_caixa: btoa(texto), tons_em_hu: false, ocupados: empacotarVoxels(e.ocupados), ...extra,
  }
}
async function abrir(e: Cenario, rotas: Record<string, Rota> = {}, extra = {}) {
  const s = servidorFalso({ [BUSCA]: { corpo: dados(e, extra) }, [DO_3D]: { corpo: dados(e) }, 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: dados(e) }, ...rotas })
  montarTela(<Estrutura3d curationId={1} nome="Dente 11" pessoal onFechar={() => {}} mudarTinta={(pedir) => pedir()} />)
  await screen.findByText('Superfície com 1234 triângulos')
  return s
}
const botao = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const corte = (id: number, versao: string, anterior: string) => ({ id, versao, anterior })
/** como o servidor responde: com a versao que o corte tinha */
const mudou = (id: number, versao: string, anterior: string, versao_antes: string | null = 'v0') => ({ ...corte(id, versao, anterior), versao_antes })
const destacado = () => cena.destacar.mock.lastCall![0] as { voxels: Uint8Array } | null

describe('completar a tinta, na janela 3D', () => {
  it('propoe sem gravar nada: a previa aparece no 3D e nos tres cortes; "Deixar como está" a tira', async () => {
    const usuario = userEvent.setup()
    const e = cenario()
    const s = await abrir(e)
    await usuario.click(botao('Completar a tinta que falta'))
    expect(await screen.findByText(/^Em rosa, a tinta proposta: [\d,.]+ mm³ \(não calibrado\)/)).toBeTruthy()
    expect(destacado()!.voxels).toEqual(completarTinta(e))
    expect(destacado()!.voxels.some((v, i) => v && e.ocupados[i])).toBe(false)
    for (const plano of ['axial', 'sagital', 'coronal']) expect(screen.getByRole('img', { name: `Corte ${plano} no meio do pedaço` })).toBeTruthy()
    await usuario.click(botao('Deixar como está'))
    await waitFor(() => expect(destacado()).toBeNull())
    expect(screen.queryByText(/^Em rosa/)).toBeNull()
    expect(s.alteracoes()).toEqual([])
  })

  it('acrescentar manda a previa, no lugar certo; depois de tirar um pedaco, um desfazer so volta as duas mudancas', async () => {
    const usuario = userEvent.setup()
    const e = cenario()
    const s = await abrir(e, {
      [DO_3D]: { corpo: dados(cenario({ borrao: true })) },
      [POR]: { corpo: { itens: [mudou(7, 'v1', 'antes-7'), mudou(9, 'v1', 'vazio', null)], pixels: 9 } },
      [TIRAR]: { corpo: { itens: [mudou(7, 'v2', 'meio-7', 'v1')], pixels: 9 } },
      [DESFAZER]: { corpo: { desfeitos: 2 } },
    })
    await usuario.click(botao('Completar a tinta que falta'))
    await usuario.click(await screen.findByRole('button', { name: 'Acrescentar' }))
    expect(await screen.findByText('Tinta acrescentada.')).toBeTruthy()
    const pedido = s.alteracoes()[0].corpo as { nome: string; pessoal: boolean; dimensoes: number[]; inicio: number[]; dados: string }
    expect([pedido.nome, pedido.pessoal, pedido.dimensoes, pedido.inicio]).toEqual(['Dente 11', true, e.dimensoes, [100, 50, 20]])
    expect(desempacotarVoxels(pedido.dados, e.tinta.length)).toEqual(completarTinta(e))
    await waitFor(() => expect(s.pedidos.filter((p) => p.caminho.includes('interpolar=true'))).toHaveLength(2)) // o 3D foi refeito
    expect(destacado()).toBeNull()

    await usuario.click(botao('Procurar tinta fora do dente'))
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    await screen.findByText('tirado')
    await usuario.click(botao('Desfazer: voltar a pintura a como estava'))
    expect(await screen.findByText('A pintura voltou a ser a de antes.')).toBeTruthy()
    expect(s.alteracoes().at(-1)!.corpo).toEqual({ nome: 'Dente 11', pessoal: true, itens: [corte(7, 'v2', 'antes-7'), corte(9, 'v1', 'vazio')] })
  })

  it('alguem pinta entre as duas mudancas: o desfazer volta so a ultima, e a tela avisa', async () => {
    const usuario = userEvent.setup()
    const s = await abrir(cenario(), {
      [DO_3D]: { corpo: dados(cenario({ borrao: true })) },
      [TIRAR]: { corpo: { itens: [mudou(7, 'v1', 'antes-7'), mudou(8, 'v1', 'antes-8')], pixels: 9 } },
      [POR]: { corpo: { itens: [mudou(7, 'v3', 'com-o-traco-da-outra-aba', 'v2')], pixels: 9 } },
      [DESFAZER]: { corpo: { desfeitos: 1 } },
    })
    await usuario.click(botao('Procurar tinta fora do dente'))
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    await screen.findByText('tirado')
    await usuario.click(botao('Completar a tinta que falta'))
    await usuario.click(await screen.findByRole('button', { name: 'Acrescentar' }))
    expect(await screen.findByText(/^Alguém pintou num destes cortes entre as duas mudanças/)).toBeTruthy()
    await usuario.click(botao(/^Desfazer/))
    await screen.findByText('A pintura voltou a ser a de antes.')
    expect((s.alteracoes().at(-1)!.corpo as { itens: unknown }).itens).toEqual([corte(7, 'v3', 'com-o-traco-da-outra-aba')])
  })

  it('pelo teclado, o foco volta ao botao que abriu a proposta', async () => {
    const usuario = userEvent.setup()
    await abrir(cenario(), { [POR]: { corpo: { itens: [mudou(7, 'v1', 'x')], pixels: 9 } } })
    for (const resposta of ['Deixar como está', 'Acrescentar']) {
      await usuario.click(botao('Completar a tinta que falta'))
      await screen.findByText(/^Em rosa/)
      botao(resposta).focus()
      await usuario.keyboard('{Enter}')
      await waitFor(() => expect(document.activeElement).toBe(botao('Completar a tinta que falta')))
    }
  })

  it('a resposta se perde: diz que falhou, refaz o 3D e deixa tentar de novo; se ja tinha entrado, diz', async () => {
    const usuario = userEvent.setup()
    let vez = 0
    const s = await abrir(cenario(), { [POR]: () => (vez++ === 0 ? 'SEM_CONEXAO' : { corpo: { itens: [], pixels: 0 } }) })
    await usuario.click(botao('Completar a tinta que falta'))
    await usuario.click(await screen.findByRole('button', { name: 'Acrescentar' }))
    await screen.findByRole('alert')
    await waitFor(() => expect(s.pedidos.filter((p) => p.caminho.includes('interpolar=true'))).toHaveLength(2))
    await usuario.click(botao('Acrescentar'))
    expect(await screen.findByText(/^Nada mudou: esta tinta já tinha entrado/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull()
  })

  it('pintura que ja acompanha a imagem: nada a propor; e uma procura tira a previa da outra', async () => {
    const usuario = userEvent.setup()
    await abrir(cenario({ inteiro: true }))
    await usuario.click(botao('Completar a tinta que falta'))
    expect(await screen.findByText(/^Nenhuma tinta a propor/)).toBeTruthy()
    cleanup()
    await abrir(cenario())
    await usuario.click(botao('Completar a tinta que falta'))
    await screen.findByText(/^Em rosa/)
    await usuario.click(botao('Procurar tinta fora do dente'))
    await screen.findByText('Nenhum pedaço parece estar fora do dente.')
    expect(screen.queryByText(/^Em rosa/)).toBeNull()
    expect(destacado()).toBeNull()
  })

  it('exame sem o tamanho do pixel: conta em pontos da imagem, como no ajuste, e avisa', async () => {
    const usuario = userEvent.setup()
    const e = cenario()
    await abrir(e, {}, { espacamento_mm: [1, 1, 1], pixel_provisorio: true })
    await usuario.click(botao('Completar a tinta que falta'))
    expect(await screen.findByText(/a distância foi contada em pontos da imagem/)).toBeTruthy()
    expect(destacado()!.voxels).toEqual(completarTinta(e))
  })

  it('RDX-383: exame nao calibrado em que o dente passaria de 70 mm: conta em pontos da imagem e avisa, com ou sem o que propor', async () => {
    const usuario = userEvent.setup()
    const e = cenario()
    await abrir(e, {}, { espacamento_mm: [1, 1, 1] })
    await usuario.click(botao('Completar a tinta que falta'))
    expect(await screen.findByText(/não combina com um dente: a distância foi contada em pontos/)).toBeTruthy()
    expect(destacado()!.voxels).toEqual(completarTinta(e))
    await usuario.click(botao('Deixar como está'))
    expect(screen.queryByText(/contada em pontos/)).toBeNull()
    cleanup()
    await abrir(cenario({ inteiro: true }), {}, { espacamento_mm: [1, 1, 1] })
    await usuario.click(botao('Completar a tinta que falta'))
    expect(await screen.findByText(/^Nenhuma tinta a propor/)).toBeTruthy()
    expect(screen.getByText(/contada em pontos/)).toBeTruthy()
  })

  it('falta um corte no meio da pintura: pede para completar antes', async () => {
    const usuario = userEvent.setup()
    const e = cenario()
    const plano = e.dimensoes[0] * e.dimensoes[1]
    e.tinta.fill(0, 40 * plano, 41 * plano)
    await abrir(e)
    await usuario.click(botao('Completar a tinta que falta'))
    expect(await screen.findByText(/^Há cortes sem pintura no meio/)).toBeTruthy()
  })
})
