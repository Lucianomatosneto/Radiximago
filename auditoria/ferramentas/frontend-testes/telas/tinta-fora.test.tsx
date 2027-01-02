// @vitest-environment jsdom
//
// TINTA FORA DO DENTE (RDX-364), na janela 3D da estrutura: o Radix aponta, e a pessoa tira ou mantem.
// A cena e falsa (a de verdade esta em estacao-real/tinta-fora.spec.ts). Exame artificial.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { corteDoPedaco } from '../../../../frontend/src/components/segmentacao/CortesDoPedaco'
import Estrutura3d from '../../../../frontend/src/components/segmentacao/Estrutura3d'
import type { MudarTinta } from '../../../../frontend/src/components/segmentacao/ProcurarTintaFora'
import { desempacotarVoxels, empacotarVoxels } from '../../../../frontend/src/lib/segmentacao3d'
import { exame, type Opcoes } from '../vitest/denteDePintura'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const cena = vi.hoisted(() => ({
  mostrar: vi.fn(() => ({ triangulos: 1234, tamanhoMm: [20, 24, 30] })),
  opacidade: vi.fn(), cor: vi.fn(), vista: vi.fn(), densidade: vi.fn(), porDentro: vi.fn(() => true), ler: vi.fn(() => null), tirarMarca: vi.fn(),
  destacar: vi.fn((_p: unknown) => undefined), girar: vi.fn(), redimensionar: vi.fn(), foto: vi.fn(), stl: vi.fn(), destruir: vi.fn(),
}))
vi.mock('../../../../frontend/src/components/segmentacao/cena3dEstrutura', () => ({ criarCena3dEstrutura: () => cena }))

beforeEach(() => vi.clearAllMocks())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const BUSCA = 'GET /segmentacoes/ficha/1/estrutura3d?nome=Dente+11&interpolar=false&pessoal=true&tons_da_caixa=true'
const TIRAR = 'POST /segmentacoes/ficha/1/estrutura-tirar'
const DESFAZER = `${TIRAR}/desfazer`

function dados(e: ReturnType<typeof exame>, extra: object = {}) {
  const bytes = new Uint8Array(e.tons.buffer)
  let texto = ''
  bytes.forEach((b) => { texto += String.fromCharCode(b) })
  return {
    curation_id: 1, nome: 'Dente 11', dente: 11, cor: '#e69f00', cortes_pintados: { axial: 60 }, interpolado: false, dimensoes: e.dimensoes, espacamento_mm: e.espacamento,
    origem_mm: [30, 15, 6], voxels_pintados: e.tinta.reduce((s, v) => s + v, 0), volume_mm3: 500, calibrado: false, dados: empacotarVoxels(e.tinta), tons_da_caixa: btoa(texto), tons_em_hu: false, ...extra,
  }
}
/** dois borroes: um de cada lado do dente */
function comDois() {
  const [e, outro] = [exame({ borrao: [4.6, 0, 1] }), exame({ borrao: [-4, 0, -4], raioDoBorrao: 1.1 })]
  return { ...e, tinta: e.tinta.map((t, i) => t | outro.tinta[i]) }
}
const mudarTinta: MudarTinta = (pedir) => pedir()
async function abrir(e: ReturnType<typeof exame>, rotas: Record<string, Rota> = {}, { mudar = mudarTinta as MudarTinta | null, nome = 'Dente 11', extra = {} } = {}) {
  const s = servidorFalso({ [BUSCA]: { corpo: dados(e) }, 'GET /segmentacoes/ficha/1/estrutura3d?*': { corpo: dados(e, { nome, ...extra }) }, ...rotas })
  montarTela(<Estrutura3d curationId={1} nome="Dente 11" pessoal onFechar={() => {}} mudarTinta={mudar ?? undefined} />)
  await screen.findByText('Superfície com 1234 triângulos')
  return s
}
const procurar = (usuario: ReturnType<typeof userEvent.setup>) => usuario.click(screen.getByRole('button', { name: 'Procurar tinta fora do dente' }))
const corte = (id: number, versao: string, anterior: string) => ({ id, versao, anterior })
/** como o servidor responde: com a versao que o corte tinha */
const mudou = (id: number, versao: string, anterior: string, versao_antes: string | null = 'v0') => ({ ...corte(id, versao, anterior), versao_antes })

describe('tinta fora do dente, na janela 3D', () => {
  it('aponta sem tirar nada; o pedaco escolhido aparece no 3D e nos tres cortes', async () => {
    const usuario = userEvent.setup()
    const e = comDois()
    const s = await abrir(e)
    expect(screen.getByText(/É só uma sugestão, e pode errar: canal/)).toBeTruthy()
    await procurar(usuario)
    expect(await screen.findByText(/^2 pedaços para conferir/)).toBeTruthy()
    expect(s.alteracoes()).toEqual([])
    expect(screen.getByText(/^Pedaço 1 · 10,3 mm³ \(não calibrado\)$/)).toBeTruthy()

    const destacado = () => cena.destacar.mock.lastCall![0] as { voxels: Uint8Array; origem: number[] } | null
    const quantos = () => destacado()!.voxels.reduce((a, b) => a + b, 0)
    expect(quantos()).toBe(380)
    expect(destacado()!.origem).toEqual([30, 15, 6])
    for (const plano of ['axial', 'sagital', 'coronal']) expect(screen.getByRole('img', { name: `Corte ${plano} no meio do pedaço` })).toBeTruthy()

    await usuario.click(screen.getByRole('button', { name: /^Pedaço 2/ }))
    await waitFor(() => expect(quantos()).toBeLessThan(380))
    await usuario.click(screen.getByRole('button', { name: /^Pedaço 2/ }))
    await waitFor(() => expect(destacado()).toBeNull())
    expect(screen.queryByRole('img', { name: /no meio do pedaço/ })).toBeNull()
  })

  it('RDX-383: exame nao calibrado com o ponto grande demais: aponta o que apontaria com o tamanho certo, e avisa; calibrado, nao', async () => {
    const usuario = userEvent.setup()
    const e = exame({ aba: true }) // com o ponto de 1 mm, a aba fina passava sem aviso
    await abrir(e, { [BUSCA]: { corpo: dados(e, { espacamento_mm: [1, 1, 1] }) } })
    await procurar(usuario)
    expect(await screen.findByText(/^Pedaço 1 · 340 mm³ \(não calibrado\)$/)).toBeTruthy()
    expect(screen.getByText(/não combina com um dente: a distância foi contada em pontos/)).toBeTruthy()
    cleanup()
    await abrir(e, { [BUSCA]: { corpo: dados(e, { espacamento_mm: [1, 1, 1], calibrado: true }) } })
    await procurar(usuario)
    expect(await screen.findByText(/^Nenhum pedaço parece/)).toBeTruthy()
    expect(screen.queryByText(/contada em pontos/)).toBeNull()
  })

  it('tirar manda so aquele pedaco, no lugar certo da tomografia; manter nao manda nada; desfazer devolve tudo de uma vez', async () => {
    const usuario = userEvent.setup()
    const e = comDois()
    let vez = 0
    const s = await abrir(e, {
      // o corte 7 perde tinta nas duas vezes: vale o que ele era antes da primeira, e a versao da segunda
      [TIRAR]: () => ({ corpo: { itens: vez++ === 0 ? [mudou(7, 'v1', 'antes-7'), mudou(8, 'v1', 'antes-8')] : [mudou(7, 'v2', 'meio-7', 'v1')], pixels: 9 } }),
      [DESFAZER]: { corpo: { desfeitos: 2 } },
    })
    await procurar(usuario)
    await usuario.click(await screen.findByRole('button', { name: 'Manter: Pedaço 1' }))
    expect(s.alteracoes()).toEqual([])
    expect(screen.getByText('mantido')).toBeTruthy()

    await usuario.click(screen.getByRole('button', { name: 'Tirar: Pedaço 2' }))
    expect(await screen.findByText('tirado')).toBeTruthy()
    const pedido = s.alteracoes()[0].corpo as { nome: string; pessoal: boolean; dimensoes: number[]; inicio: number[]; dados: string }
    expect([pedido.nome, pedido.pessoal, pedido.dimensoes, pedido.inicio]).toEqual(['Dente 11', true, e.dimensoes, [100, 50, 20]])
    const foi = desempacotarVoxels(pedido.dados, e.tinta.length)
    expect(foi.some((v, i) => v && !e.tinta[i])).toBe(false)
    expect([...foi.keys()].filter((i) => foi[i]).every((i) => i % e.dimensoes[0] < e.dimensoes[0] / 2)).toBe(true) // so o da esquerda
    expect(screen.getByText('Todos os pedaços têm resposta.')).toBeTruthy()
    await waitFor(() => expect(s.pedidos.filter((p) => p.caminho.includes('interpolar=true'))).toHaveLength(2)) // o 3D foi refeito

    // mudou de ideia: o mantido tambem sai
    await usuario.click(screen.getByRole('button', { name: 'Tirar: Pedaço 1' }))
    await waitFor(() => expect(screen.getAllByText('tirado')).toHaveLength(2))
    await usuario.click(screen.getByRole('button', { name: 'Desfazer: voltar a pintura a como estava' }))
    expect(await screen.findByText('A pintura voltou a ser a de antes.')).toBeTruthy()
    expect(s.alteracoes().at(-1)).toMatchObject({ caminho: '/segmentacoes/ficha/1/estrutura-tirar/desfazer', corpo: { nome: 'Dente 11', pessoal: true, itens: [corte(7, 'v2', 'antes-7'), corte(8, 'v1', 'antes-8')] } })
    expect(screen.queryByText('tirado')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull()
  })

  it('o servidor recusa: diz por que, e o pedaco continua sem resposta', async () => {
    const usuario = userEvent.setup()
    await abrir(comDois(), { [TIRAR]: { status: 404, corpo: { detail: 'Esta estrutura não existe mais neste exame.' } } })
    await procurar(usuario)
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Esta estrutura não existe mais neste exame.')
    expect(screen.queryByText('tirado')).toBeNull()
    expect((screen.getByRole('button', { name: 'Tirar: Pedaço 1' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('a resposta se perdeu e a pessoa repete: o pedaco ja tinha saido, e a tela diz como voltar', async () => {
    const usuario = userEvent.setup()
    let vez = 0
    await abrir(comDois(), { [TIRAR]: () => (vez++ === 0 ? 'SEM_CONEXAO' : { corpo: { itens: [], pixels: 0 } }) })
    await procurar(usuario)
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    await screen.findByRole('alert')
    await usuario.click(screen.getByRole('button', { name: 'Tirar: Pedaço 1' }))
    expect(await screen.findByText(/Este pedaço já tinha saído/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull()
  })

  it('a resposta se perdeu, ao tirar ou ao desfazer: o 3D e refeito, para mostrar como ficou', async () => {
    const usuario = userEvent.setup()
    let [tiros, voltas] = [0, 0]
    const s = await abrir(comDois(), {
      [TIRAR]: () => (tiros++ === 0 ? 'SEM_CONEXAO' : { corpo: { itens: [corte(7, 'v1', 'x')], pixels: 9 } }),
      [DESFAZER]: () => (voltas++ === 0 ? 'SEM_CONEXAO' : { corpo: { desfeitos: 0 } }), // a primeira tinha valido
    })
    const montagens = () => s.pedidos.filter((p) => p.caminho.includes('interpolar=true')).length
    await procurar(usuario)
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    await screen.findByRole('alert')
    await waitFor(() => expect(montagens()).toBe(2))
    await usuario.click(screen.getByRole('button', { name: 'Tirar: Pedaço 1' }))
    await usuario.click(await screen.findByRole('button', { name: /^Desfazer/ }))
    await screen.findByRole('alert')
    await waitFor(() => expect(montagens()).toBe(4))
    await usuario.click(screen.getByRole('button', { name: /^Desfazer/ }))
    expect(await screen.findByText('A pintura voltou a ser a de antes.')).toBeTruthy()
    expect(screen.queryByText('tirado')).toBeNull()
  })

  it('alguem pintou depois: desfazer recusa, diz como voltar e nao insiste', async () => {
    const usuario = userEvent.setup()
    await abrir(comDois(), { [TIRAR]: { corpo: { itens: [corte(7, 'v1', 'x')], pixels: 9 } }, [DESFAZER]: { status: 409, corpo: { detail: 'A pintura mudou depois. Nada foi desfeito.' } } })
    await procurar(usuario)
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    await usuario.click(await screen.findByRole('button', { name: /^Desfazer/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Versões anteriores/)
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull()
  })

  it('a pessoa esta no meio de outra gravacao: nada e mandado', async () => {
    const usuario = userEvent.setup()
    const s = await abrir(comDois(), {}, { mudar: () => Promise.reject(new Error('Aguarde.')) })
    await procurar(usuario)
    await usuario.click(await screen.findByRole('button', { name: 'Tirar: Pedaço 1' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Aguarde.')
    expect(s.alteracoes()).toEqual([])
  })

  it.each<[string, Opcoes, (e: ReturnType<typeof exame>) => void, RegExp]>([
    ['dente bem pintado', { ruido: 150, canal: true }, () => {}, /Nenhum pedaço parece estar fora/],
    ['falta corte no meio', { borrao: [4.6, 0, 1] }, (e) => { const plano = e.dimensoes[0] * e.dimensoes[1]; e.tinta.fill(0, 40 * plano, 41 * plano) }, /cortes sem pintura no meio/],
    ['so um risco', {}, (e) => { e.tinta.forEach((_t, i) => { if (i % e.dimensoes[0] !== 20) e.tinta[i] = 0 }) }, /Não dá para sugerir/],
  ])('%s: diz o que houve, sem lista', async (_nome, opcoes, mexer, texto) => {
    const usuario = userEvent.setup()
    const e = exame(opcoes)
    mexer(e)
    await abrir(e)
    await procurar(usuario)
    expect(await screen.findByText(texto)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Tirar/ })).toBeNull()
  })

  it('so para dente, e so para quem pinta', async () => {
    await abrir(exame(), {}, { mudar: null })
    expect(screen.queryByText('Tinta fora do dente?')).toBeNull()
    cleanup()
    await abrir(exame(), {}, { nome: 'Canal mandibular', extra: { dente: null } })
    expect(screen.queryByText('Tinta fora do dente?')).toBeNull()
  })
})

describe('os tres cortes do pedaco', () => {
  const e = exame({ borrao: [4.6, 0, 3] })
  const voxels = exame({ borrao: [4.6, 0, 3] }).tinta.map((t, i) => (t && !e.dente[i] ? 1 : 0))
  const centro: [number, number, number] = [Math.round(e.dimensoes[0] / 2 + 4.8 / 0.3), Math.round(e.dimensoes[1] / 2), Math.round(e.dimensoes[2] / 2 + 3 / 0.3)]
  const p = { no3d: { voxels, dimensoes: e.dimensoes, espacamento: e.espacamento, origem: [0, 0, 0] as [number, number, number] }, tinta: e.tinta, tons: e.tons, centro }
  const rosa = (c: ReturnType<typeof corteDoPedaco>, u: number, v: number) => {
    const k = 4 * ((c.altura - 1) / 2 + v) * c.largura + 4 * ((c.largura - 1) / 2 + u)
    return c.pontos[k] > c.pontos[k + 1] + 60
  }
  it('o pedaco fica no meio; o dente, do lado dele; e o alto do exame, em cima', () => {
    for (const plano of ['axial', 'sagital', 'coronal'] as const) expect(rosa(corteDoPedaco(p, plano), 0, 0), plano).toBe(true)
    const coronal = corteDoPedaco(p, 'coronal')
    const claro = (v: number) => { const k = 4 * (((coronal.altura - 1) / 2 + v) * coronal.largura + (coronal.largura - 1) / 2 - 16); return coronal.pontos[k] }
    expect(claro(-12)).toBeGreaterThan(claro(12)) // o esmalte, mais claro, esta acima
    expect(rosa(coronal, -16, 0)).toBe(false)
  })
  it('sagital: a frente do paciente (linha 0) a esquerda, e o alto do exame em cima', () => {
    // uma ponta so, na frente e no alto do meio
    const so = new Uint8Array(e.tinta.length)
    so[centro[0] + e.dimensoes[0] * (centro[1] - 5 + e.dimensoes[1] * (centro[2] + 9))] = 1
    const c = corteDoPedaco({ ...p, no3d: { ...p.no3d, voxels: so }, tinta: new Uint8Array(e.tinta.length) }, 'sagital')
    const onde = Array.from({ length: c.altura * c.largura }, (_, k) => k).filter((k) => c.pontos[4 * k] > c.pontos[4 * k + 1] + 60)
    expect(onde.map((k) => [k % c.largura - (c.largura - 1) / 2, Math.floor(k / c.largura) - (c.altura - 1) / 2])).toEqual([[-5, -9]])
  })
  it('fora da caixa fica preto, sem dar a volta', () => {
    const axial = corteDoPedaco(p, 'axial')
    const fim = 4 * (((axial.altura - 1) / 2) * axial.largura + axial.largura - 1)
    expect([...axial.pontos.slice(fim, fim + 4)]).toEqual([0, 0, 0, 255])
  })
})
