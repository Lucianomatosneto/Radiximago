// @vitest-environment jsdom
//
// DENTE RAPIDO nas telas (RDX-178): frontend/src/components/estacao/useDenteRapido.tsx.
// A tela pede um ponto de cada vez; no ultimo, calcula, grava e abre o 3D. Arrastar ou
// acrescentar um ponto refaz; um Ctrl+Z desfaz tudo.
//
// A conta e a REAL, na boca sintetica. SIMULADO: o motor de imagem (so entrega os voxels), a
// janela 3D, o PNG da mascara (vira "m" + os lugares pintados) e o servidor (soma o que chega
// a cada corte, como o de verdade, que tem teste em test_pintura_em_lote.py). O clique de verdade nos quadros
// esta em estacao-real/dente-rapido.spec.ts.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { useDenteRapido } from '../../../../frontend/src/components/estacao/useDenteRapido'
import { useSementes3d } from '../../../../frontend/src/components/estacao/useSementes3d'
import type { Cena, Plano2d } from '../../../../frontend/src/lib/estacao/cena'
import type { Voxel } from '../../../../frontend/src/lib/denteRapido'
import { avisarGravadaPorFora, esquecerPendentesDaMemoria, gravadaPorFora, ouvirMudouNoServidor, segurarSaida } from '../../../../frontend/src/lib/pinturaPendente'
import { useComumDaPintura, type Comum, type DenteRapido } from '../../../../frontend/src/lib/pinturaNoQuadro'
import { lugarNoPlano, type Caixa3d } from '../../../../frontend/src/lib/sementes3d'
import { boca, type Boca } from '../vitest/apoio-dentes-rapidos'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

/** o que a janela 3D manda fazer com a pintura parada (RDX-364), e como terminou */
const noServidor = vi.hoisted(() => ({ tirar: vi.fn(async () => undefined), fim: vi.fn() }))
vi.mock('../../../../frontend/src/components/segmentacao/Estrutura3d', () => ({
  default: ({ nome, onFechar, mudarTinta }: { nome: string; onFechar: () => void; mudarTinta?: <T>(pedir: () => Promise<T>) => Promise<T> }) => (
    <div role="dialog" aria-label={`3D de ${nome}`}>
      <button type="button" onClick={onFechar}>fechar 3D</button>
      <button type="button" onClick={() => { mudarTinta!(noServidor.tirar).then(() => noServidor.fim('certo'), (e: Error) => noServidor.fim(e.message)) }}>tirar pelo 3D</button>
    </div>
  ),
}))
vi.mock('../../../../frontend/src/lib/mascaraPng', () => ({
  codificar: (m: Uint8Array) => `m${Array.from(m.keys()).filter((i) => m[i]).join(',')}`,
  decodificarOuNulo: async (texto: string, l: number, a: number) => { const m = new Uint8Array(l * a); for (const i of lugares(texto)) m[i] = 1; return m },
}))
/** o numero do dente em cada conta pedida; a conta continua a de verdade */
const { numeros } = vi.hoisted(() => ({ numeros: [] as (number | null | undefined)[] }))
vi.mock('../../../../frontend/src/lib/sementesEmSegundoPlano', async (original) => {
  const real = await original<typeof import('../../../../frontend/src/lib/sementesEmSegundoPlano')>()
  return { ...real, calcularDenteEmSegundoPlano: (...a: Parameters<typeof real.calcularDenteEmSegundoPlano>) => { numeros.push(a[0].marcas.dente); return real.calcularDenteEmSegundoPlano(...a) } }
})
const lugares = (mascara: string) => mascara.slice(1).split(',').filter(Boolean).map(Number)

const incisivo = boca('incisivoSuperior', { erro: 0 })
let b: Boca = incisivo
const irParaCorte = vi.fn()
const cena = {
  tamanhoDoExame: () => ({ exame: b.exame, espacamento: b.espacamento }),
  lerCaixa: (c: Caixa3d) => {
    const v = new Float32Array(c.colunas * c.linhas * c.cortes)
    let i = 0
    for (let z = 0; z < c.cortes; z++) for (let y = 0; y < c.linhas; y++) for (let x = 0; x < c.colunas; x++) v[i++] = b.valores[x + c.coluna + b.exame.colunas * (y + c.linha + b.exame.linhas * (z + c.corte))]
    return v
  },
  irParaCorte,
} as unknown as Cena

let comum: Comum
let dente: DenteRapido
let sementes: ReturnType<typeof useSementes3d>
function Bancada({ nome, numero, comLinha, mostra }: { nome: string; numero: number | null; comLinha: boolean; mostra?: Record<Plano2d, Plano2d> }) {
  comum = useComumDaPintura()
  dente = useDenteRapido({ cena: () => cena, curationId: 1, comum, mostra })
  sementes = useSementes3d({ cena: () => cena, curationId: 1, comum })
  const { mudar } = comum
  useEffect(() => {
    mudar('ferramenta', 'dente', 'pincel')
    mudar('estrutura', { nome, dente: numero, cor: '#56b4e9' }, null)
    mudar('escudos', comLinha ? [{ ...b.tubo, nome, ligada: true, atualizado_em: null }] : [], [])
  }, [nome, numero, comLinha, mudar])
  return (
    <>
      <div data-testid="painel">{dente.controles}{dente.resultado}</div>
      <div data-testid="recusa">{dente.recusa && `${dente.recusa.plano}: ${dente.recusa.texto}`}</div>
      <div data-testid="sementes">{sementes.controles}</div>
      {dente.janela}
      {(['axial', 'sagital', 'coronal'] as const).map((plano) => <div key={plano} data-testid={plano}>{Array.from({ length: 1 }, () => dente.camada({ plano, corte: vista[plano], largura: 100, altura: 100, porPonto: 1 }))}</div>)}
    </>
  )
}
let vista: Record<Plano2d, number> = { axial: 0, sagital: 0, coronal: 0 }
const naTela = { largura: 1000, altura: 1000 }
/** onde o voxel aparece no plano, em fracao da imagem */
function lugar(v: Voxel, plano: Plano2d) {
  const { corte, u, v: y } = lugarNoPlano(plano, v, b.exame)
  return [plano, corte, (u + 0.5) / (plano === 'sagital' ? b.exame.linhas : b.exame.colunas), (y + 0.5) / (plano === 'axial' ? b.exame.linhas : b.exame.cortes)] as const
}
const clicar = async (v: Voxel, plano: Plano2d = 'axial') => { await act(async () => { dente.pressionar(...lugar(v, plano), naTela); dente.soltar(false) }) }
async function arrastar(de: Voxel, para: Voxel, plano: Plano2d = 'axial', cancelou = false) {
  await act(async () => { expect(dente.pressionar(...lugar(de, plano), naTela)).toBe(true) })
  await act(async () => { const [p, , x, y] = lugar(para, plano); dente.arrastar(p, lugar(de, plano)[1], x, y) })
  await act(async () => { dente.soltar(cancelou) })
}
const seis = () => [b.marcas.coroa, ...b.marcas.apices, b.marcas.mesial, b.marcas.distal, b.marcas.vestibular, b.marcas.lingual]
const pedido = () => document.querySelector('[data-pedido]')?.textContent ?? ''
const botao = (nome: string | RegExp) => screen.getByRole('button', { name: nome }) as HTMLButtonElement

interface Linha { id: number; nome: string; plano: string; corte: number; mascara: string; atualizado_em: string; pixels: number }
let banco: Linha[] = []
let ultimoEnvio: Lote['cortes'] = []
let versao = 0
/** os pontos guardados no servidor (RDX-207), e a pintura como cada gravacao a deixou */
let dentes: { nome: string; pontos: unknown[]; raizes: number; cortes: { corte: number; mascara: string; anterior: string | null }[] }[] = []
const noBanco = () => banco.reduce((t, l) => t + lugares(l.mascara).length, 0)
type Lote = { nome: string; cortes: { plano: string; corte: number; mascara: string }[]; dente_rapido?: { pontos: unknown[]; raizes: number }; trocar?: boolean }
/** soma cada corte ao que havia, e devolve o que havia antes */
function gravar({ nome, cortes, dente_rapido, trocar }: Lote) {
  ultimoEnvio = cortes
  if (trocar) banco = banco.filter((l) => l.nome !== nome)
  const itens = cortes.map((c) => {
    const era = banco.find((l) => l.nome === nome && l.corte === c.corte && l.plano === c.plano)
    const soma = [...new Set([...lugares(era?.mascara ?? 'm'), ...lugares(c.mascara)])].sort((x, y) => x - y)
    const nova = { id: era?.id ?? ++versao, nome, plano: c.plano, corte: c.corte, mascara: `m${soma.join(',')}`, atualizado_em: `v${++versao}`, pixels: soma.length }
    banco = [...banco.filter((l) => l !== era), nova]
    return { id: nova.id, versao: nova.atualizado_em, anterior: era?.mascara ?? null }
  })
  if (dente_rapido) dentes = [...dentes.filter((d) => d.nome !== nome), { nome, ...dente_rapido, cortes: itens.map((i) => { const l = banco.find((x) => x.id === i.id)!; return { corte: l.corte, mascara: l.mascara, anterior: i.anterior } }) }]
  return itens
}
/** como o servidor: nulo quando a pintura ja nao e a que a conta deixou */
const guardados: Rota = () => ({ corpo: { itens: dentes.filter((d) => banco.some((l) => l.nome === d.nome)).map(({ nome, pontos, raizes, cortes }) => {
  const atuais = cortes.map((c) => ({ c, l: banco.find((l) => l.nome === nome && l.corte === c.corte && l.mascara === c.mascara) }))
  return { nome, pontos, raizes, itens: atuais.every((a) => a.l) ? atuais.map(({ c, l }) => ({ id: l!.id, versao: l!.atualizado_em, anterior: c.anterior })) : null }
}) } })
const aceita: Rota = (p) => ({ corpo: { itens: gravar(p.corpo as Lote) } })
const desfaz: Rota = (p) => {
  const { itens } = p.corpo as { itens: { id: number; versao: string; anterior: string | null }[] }
  if (!itens.every((i) => banco.some((l) => l.id === i.id && l.atualizado_em === i.versao))) return { status: 409, corpo: { detail: 'A pintura mudou depois. Nada foi desfeito.' } }
  dentes = dentes.map((d) => (itens.some((i) => banco.some((l) => l.id === i.id && l.nome === d.nome)) ? { ...d, cortes: [] } : d))
  for (const i of itens) banco = i.anterior === null ? banco.filter((l) => l.id !== i.id) : banco.map((l) => (l.id === i.id ? { ...l, mascara: i.anterior!, atualizado_em: `v${++versao}` } : l))
  return { corpo: { desfeitos: itens.length } }
}
/** a pessoa apaga com o pincel metade de um corte */
function comOPincel() {
  const l = banco[40]
  const restou = lugares(l.mascara).slice(0, 50)
  banco[40] = { ...l, mascara: `m${restou.join(',')}`, pixels: 50, atualizado_em: `v${++versao}` }
}
function abrir({ nome = 'Dente 11', numero = 11 as number | null, comLinha = true, rotas = {} as Record<string, Rota>, mostra = undefined as Record<Plano2d, Plano2d> | undefined } = {}) {
  const s = servidorFalso({ 'GET /segmentacoes-pessoais/ficha/1': () => ({ corpo: { itens: banco } }), 'GET /segmentacoes-pessoais/ficha/1/dentes-rapidos': guardados, 'POST /segmentacoes-pessoais/ficha/1/lote': aceita, 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': desfaz, ...rotas })
  const tela = montarTela(<Bancada nome={nome} numero={numero} comLinha={comLinha} mostra={mostra} />)
  return { ...s, tela, feitos: () => s.alteracoes().map((p) => p.caminho.replace('/segmentacoes-pessoais/ficha/1/', '')) }
}
const janela = () => screen.queryByRole('dialog', { name: /^3D de/ })
async function denteProntoEFechado() {
  for (const v of seis()) await clicar(v)
  await waitFor(() => expect(janela()).toBeTruthy())
  fireEvent.click(botao('fechar 3D'))
}

beforeEach(() => { esquecerPendentesDaMemoria(); b = incisivo; banco = []; dentes = []; versao = 0; numeros.length = 0; irParaCorte.mockClear(); vista = { axial: 0, sagital: 0, coronal: 0 } })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Dente rápido nas telas', () => {
  it('pede um ponto por vez, com o nome certo; no último, calcula, grava uma vez e abre o 3D', async () => {
    const s = abrir()
    const nomes = [/Ponto 1 de 6: borda da coroa.*Dente de cima: a coroa fica embaixo.*sagital/, /Ponto 2 de 6: ponta da raiz.*aponta para cima/, /3 de 6: mesial.*axial/, /4 de 6: distal/, /5 de 6: vestibular/, /6 de 6: palatino/]
    for (const [i, v] of seis().entries()) {
      expect(pedido()).toMatch(nomes[i])
      expect(s.feitos()).toEqual([])
      await clicar(v, i < 2 ? 'sagital' : 'axial')
    }
    await waitFor(() => expect(janela()).toBeTruthy())
    expect(s.feitos()).toEqual(['lote'])
    const { nome, dente: numero, cortes } = s.alteracoes()[0].corpo as { nome: string; dente: number; cortes: { plano: string; corte: number; mascara: string }[] }
    expect([nome, numero]).toEqual(['Dente 11', 11])
    expect(cortes.every((c) => c.plano === 'axial')).toBe(true)
    // o dente inteiro: cada corte com a area do gabarito, e o volume dele
    expect(cortes.length).toBeGreaterThan(70)
    expect(cortes.reduce((t, c) => t + lugares(c.mascara).length, 0) / b.voxels).toBeGreaterThan(0.95)
    expect(screen.getByText(/“Dente 11” gravada em \d+ cortes/)).toBeTruthy()
  })

  it('RDX-302: apagada a estrutura inteira, o "Desfazer" dela sai; apagada outra, ele fica; gravada de novo, ele volta', async () => {
    const s = abrir()
    await denteProntoEFechado()
    const apagar = (nome: string) => act(async () => {
      banco = banco.filter((l) => l.nome.toLowerCase() !== nome)
      comum.mudar('inteiraApagada', { chave: nome }, null)
      if (nome === 'dente 11') comum.mudar('estrutura', null, null) // como na lixeira
    })
    await apagar('canal')
    expect(botao(/^Desfazer “Dente 11”/)).toBeTruthy()
    await apagar('dente 11')
    expect(screen.queryByRole('button', { name: /^Desfazer “/ })).toBeNull()
    expect(screen.queryByText(/“Dente 11” gravada em/)).toBeNull()
    expect(s.feitos()).toEqual(['lote']) // nada foi pedido ao servidor
    // o mesmo dente, de novo
    await act(async () => { comum.mudar('estrutura', { nome: 'Dente 11', dente: 11, cor: '#56b4e9' }, null) })
    if (pedido()) for (const v of seis()) await clicar(v)
    else fireEvent.click(botao('Calcular o dente'))
    await waitFor(() => expect(botao(/^Desfazer “Dente 11”/)).toBeTruthy())
    expect(noBanco()).toBeGreaterThan(0)
  })

  it('RDX-302: apagar um dente não esconde por que o outro não foi gravado', async () => {
    let recusar = false
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (recusar ? { status: 422, corpo: { detail: 'Não coube.' } } : aceita(p)) } })
    await denteProntoEFechado()
    recusar = true
    await act(async () => {
      comum.mudar('escudos', (l: Escudo[]) => [...l, { ...l[0], nome: 'Dente 12' }], [])
      comum.mudar('estrutura', { nome: 'Dente 12', dente: 12, cor: '#56b4e9' }, null)
    })
    for (const v of seis()) await clicar(v)
    await waitFor(() => expect(screen.getByText(/Não coube\./)).toBeTruthy())
    await act(async () => { banco = []; comum.mudar('inteiraApagada', { chave: 'dente 11' }, null) })
    expect(screen.getByText(/Não coube\./)).toBeTruthy()
  })

  it('depois da coroa e da raiz, o axial vai para a altura dos quatro lados', async () => {
    abrir()
    await clicar(b.marcas.coroa, 'coronal')
    expect(irParaCorte).not.toHaveBeenCalled()
    await clicar(b.marcas.apices[0], 'coronal')
    const { corte } = b.marcas.coroa
    expect(irParaCorte.mock.calls).toEqual([['axial', Math.round(corte + (b.marcas.apices[0].corte - corte) / 4) + 1]])
  })

  it('o ponto marcado num plano aparece nos três', async () => {
    const m = b.marcas.coroa
    vista = { axial: m.corte, sagital: m.coluna, coronal: m.linha }
    abrir()
    await clicar(m, 'sagital')
    for (const plano of ['axial', 'sagital', 'coronal'] as const) {
      const c = screen.getByTestId(plano).querySelector('[data-ponto-dente="coroa"] circle')!
      const [, , x, y] = lugar(m, plano)
      expect(Number(c.getAttribute('cx')), plano).toBeCloseTo(x * 100, 5)
      expect(Number(c.getAttribute('cy')), plano).toBeCloseTo(y * 100, 5)
    }
  })

  it('dente de baixo com duas raízes: um ápice por raiz, e lingual no lugar de palatino; dá para mudar o número de raízes', async () => {
    b = boca('molarInferior', { erro: 0 })
    abrir({ nome: 'Dente 46', numero: 46 })
    expect(pedido()).toMatch(/Ponto 1 de 7: ponta da cúspide.*Dente de baixo: a coroa fica em cima.*coronal/)
    fireEvent.click(botao('3'))
    expect(pedido()).toMatch(/Ponto 1 de 8/)
    fireEvent.click(botao('2'))
    await clicar(b.marcas.coroa)
    expect(pedido()).toMatch(/Ponto 2 de 7: ponta da raiz 1 de 2/)
    await clicar(b.marcas.apices[0])
    expect(pedido()).toMatch(/Ponto 3 de 7: ponta da raiz 2 de 2/)
    expect(botao('1').disabled).toBe(true) // ja marcou uma raiz
    for (const v of seis().slice(2)) await clicar(v)
    await waitFor(() => expect(janela()?.getAttribute('aria-label')).toBe('3D de Dente 46'))
  })

  it('arrastar um ponto refaz: a gravação anterior sai, a nova entra, e o 3D não abre por cima', async () => {
    const s = abrir()
    await denteProntoEFechado()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
    // o que ficou e so o dente novo
    const novo = (s.alteracoes()[2].corpo as Lote).cortes
    await waitFor(() => expect(noBanco()).toBe(novo.reduce((t, c) => t + lugares(c.mascara).length, 0)))
    expect(janela()).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver em 3D' }))
    expect(janela()).toBeTruthy()
  })

  it('o 3D do dente tira um pedaço: com a pintura parada, e os quadros releem, também quando falha (RDX-364)', async () => {
    abrir()
    await denteProntoEFechado()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver em 3D' }))
    const reler = vi.fn()
    const parar = ouvirMudouNoServidor(reler)
    noServidor.fim.mockClear()
    const parado: unknown[] = []
    noServidor.tirar.mockImplementation(async () => { parado.push(comum.valores.mudandoInteira); return undefined })
    const soltar = segurarSaida() // um traço a caminho
    fireEvent.click(botao('tirar pelo 3D'))
    await new Promise((ok) => setTimeout(ok, 400))
    expect(parado).toEqual([])
    soltar()
    await waitFor(() => expect(noServidor.fim).toHaveBeenLastCalledWith('certo'))
    expect(parado).toEqual([true])
    expect(reler).toHaveBeenCalledTimes(1)
    expect([comum.valores.mudandoInteira, comum.valores.apagada]).toEqual([false, { chave: 'dente 11' }])
    noServidor.tirar.mockRejectedValueOnce(new Error('Sem conexão.'))
    fireEvent.click(botao('tirar pelo 3D'))
    await waitFor(() => expect(noServidor.fim).toHaveBeenLastCalledWith('Sem conexão.'))
    expect(reler).toHaveBeenCalledTimes(2)
    // no meio de outra mudança, recusa sem mandar nada
    act(() => comum.mudar('mudandoInteira', true, false))
    fireEvent.click(botao('tirar pelo 3D'))
    await waitFor(() => expect(noServidor.fim).toHaveBeenCalledTimes(3))
    expect(parado).toHaveLength(1)
    parar()
  })

  it('clicar num ponto sem arrastar, ou arrastar e o aparelho interromper, não refaz nada', async () => {
    const s = abrir()
    await denteProntoEFechado()
    const m = b.marcas.distal
    await clicar(m)
    await arrastar(m, { ...m, coluna: m.coluna - 3 }, 'axial', true)
    expect(s.feitos()).toEqual(['lote'])
    vista = { ...vista, axial: m.corte }
    await act(async () => { comum.mudar('semDentro', false, true) })
    expect(Number(screen.getByTestId('axial').querySelector('[data-ponto-dente="distal"] circle')!.getAttribute('cx'))).toBeCloseTo(lugar(m, 'axial')[2] * 100, 5)
  })

  it('um ponto a mais refaz; o que a conta não atende, a tela diz', async () => {
    const s = abrir()
    await denteProntoEFechado()
    fireEvent.click(botao(/Fora$/))
    const { mesial, distal, vestibular, lingual } = b.marcas
    await clicar({ coluna: Math.round((mesial.coluna + distal.coluna) / 2), linha: Math.round((vestibular.linha + lingual.linha) / 2), corte: mesial.corte })
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
    expect(await screen.findByText(/^1 ponto a mais não pôde ser atendido/)).toBeTruthy()
  })

  it('raiz sem borda na imagem: diz em quais cortes o contorno foi estimado', async () => {
    b = boca('incisivoSuperior', { osso: 'parecido', erro: 0 })
    abrir()
    await denteProntoEFechado()
    expect(screen.getByText(/^Nos cortes axiais \d+ a \d+, quase não há borda/)).toBeTruthy()
  })

  // teste do Luciano na v216: o Ctrl+Z tirava o dente inteiro, deixava o ponto no lugar novo e dizia que "voltou ao que era antes"
  it('RDX-242: depois de arrastar um ponto e marcar outro, cada Ctrl+Z volta um ajuste, com a pintura dele; o último tira o dente', async () => {
    const s = abrir()
    await denteProntoEFechado()
    const pintura = () => { const lotes = s.alteracoes().filter((c) => c.caminho.endsWith('/lote')); return lotes[lotes.length - 1].corpo as { cortes: unknown; dente_rapido: { pontos: unknown[] } } }
    const primeira = pintura()
    const { mesial: m, distal, vestibular, lingual } = b.marcas
    await arrastar(m, { ...m, coluna: m.coluna - 3 })
    await waitFor(() => expect(s.feitos()).toHaveLength(3))
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    const segunda = pintura()
    expect(segunda.dente_rapido.pontos).not.toEqual(primeira.dente_rapido.pontos)
    await clicar({ coluna: Math.round((m.coluna + distal.coluna) / 2), linha: Math.round((vestibular.linha + lingual.linha) / 2), corte: m.corte })
    await waitFor(() => expect(s.feitos()).toHaveLength(5))
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    expect(pintura().dente_rapido.pontos).toHaveLength(7)
    for (const [era, pedidos] of [[segunda, 7], [primeira, 9]] as const) {
      await act(async () => { expect(dente.voltar()).toBe(true) })
      expect(await screen.findByText('Ajuste desfeito: “Dente 11” voltou aos pontos de antes. Para tirar o dente, desfaça de novo.')).toBeTruthy()
      expect(s.feitos()).toHaveLength(pedidos)
      expect(pintura()).toEqual(era)
    }
    await act(async () => { expect(dente.voltar()).toBe(true) })
    expect(await screen.findByText('“Dente 11” voltou ao que era antes.')).toBeTruthy()
    expect(s.feitos().slice(9)).toEqual(['lote/desfazer'])
  })

  // revisao do PR 879: sequencias em que a lista de ajustes ficava velha ou incompleta
  describe('RDX-242: a lista de ajustes acompanha o dente pintado', () => {
    const pronto = () => waitFor(() => expect(botao('Ver em 3D').disabled).toBe(false))
    const coluna = () => dentes[0].pontos.find((p) => p.papel === 'mesial')!.coluna
    const mover = async (d: number) => {
      const { mesial: m } = b.marcas
      const de = dentes[0] ? coluna() : m.coluna
      const era = dentes
      await arrastar({ ...m, coluna: de }, { ...m, coluna: de + d })
      await waitFor(() => expect(dentes).not.toBe(era))
      await pronto()
    }
    const desfazerAjuste = async () => {
      await act(async () => { expect(dente.voltar()).toBe(true) })
      await screen.findByText(/^Ajuste desfeito/)
      await pronto()
    }

    it('o dente saiu pelo botão "Desfazer": o Ctrl+Z do dente seguinte não traz os pontos do primeiro', async () => {
      abrir()
      await denteProntoEFechado()
      await mover(-3)
      fireEvent.click(botao(/^Desfazer/))
      await waitFor(() => expect(botao('Calcular o dente').disabled).toBe(false))
      for (let i = 0; i < 4; i++) await act(async () => { dente.voltar() })
      expect(pedido()).toMatch(/Ponto 3 de 6/)
      for (const v of seis().slice(2)) await clicar(v)
      await waitFor(() => expect(janela()).toBeTruthy())
      fireEvent.click(botao('fechar 3D'))
      await act(async () => { dente.voltar() })
      expect(await screen.findByText('“Dente 11” voltou ao que era antes.')).toBeTruthy()
      expect(banco).toEqual([])
    })

    it('Ctrl+Z cancelado, ou sem resposta, não perde o ajuste: o seguinte continua dali', async () => {
      let falhas = 0
      abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (falhas-- > 0 ? { status: 422, corpo: { detail: 'Não coube.' } } : aceita(p) as { corpo: unknown }) } })
      await denteProntoEFechado()
      const inicial = coluna()
      await mover(-3)
      const deVerdade = globalThis.Worker
      vi.stubGlobal('Worker', function Worker() { return { onmessage: null, postMessage: () => undefined, terminate: vi.fn() } })
      await act(async () => { dente.voltar() })
      fireEvent.click(botao('Cancelar'))
      vi.stubGlobal('Worker', deVerdade)
      const { mesial: m } = b.marcas
      const era = dentes
      await arrastar({ ...m, coluna: inicial }, { ...m, coluna: inicial - 2 }) // da posicao a que o Ctrl+Z levou
      await waitFor(() => expect(dentes).not.toBe(era))
      await pronto()
      falhas = 1
      await act(async () => { dente.voltar() })
      expect(await screen.findByText(/Não coube\./)).toBeTruthy()
      await desfazerAjuste() // repete a volta que falhou
      expect(coluna()).toBe(inicial - 3)
      await desfazerAjuste()
      expect(coluna()).toBe(inicial)
    })

    it('mudou a linha escudo, e depois um ponto: o Ctrl+Z devolve o ponto', async () => {
      abrir()
      await denteProntoEFechado()
      const inicial = coluna()
      await act(async () => { comum.mudar('escudos', (l: Escudo[]) => l.map((e) => ({ ...e, corte_final: e.corte_final - 1 })), []) })
      await mover(-3)
      await desfazerAjuste()
      expect(coluna()).toBe(inicial)
    })

    it('dente de outra visita, ponto levado para fora da linha: o Ctrl+Z devolve o ponto', async () => {
      const s = abrir()
      await denteProntoEFechado()
      const inicial = coluna()
      s.tela.unmount()
      abrir()
      await pronto()
      const { mesial: m } = b.marcas
      await arrastar(m, { ...m, coluna: 2 })
      expect(botao('Calcular o dente')).toBeTruthy() // a conta recusou, e o dente pintado e o de antes
      await desfazerAjuste()
      expect(coluna()).toBe(inicial)
      expect(screen.queryByRole('button', { name: 'Calcular o dente' })).toBeNull()
    })

    it.each(['antes', 'depois'])('trocou o nome do dente %s do ajuste: o Ctrl+Z ainda devolve o ponto', async (quando) => {
      abrir()
      await denteProntoEFechado()
      const inicial = coluna()
      const trocarNome = () => act(async () => {
        banco = banco.map((l) => ({ ...l, nome: 'Incisivo' }))
        dentes = dentes.map((d) => ({ ...d, nome: 'Incisivo' }))
        comum.mudar('estrutura', (e) => e && { ...e, nome: 'Incisivo' }, null)
        comum.mudar('escudos', (lista) => lista.map((e) => ({ ...e, nome: 'Incisivo' })), [])
        comum.mudar('nomeTrocado', { de: 'dente 11', para: 'Incisivo' }, null)
      })
      if (quando === 'antes') await trocarNome()
      await mover(-3)
      if (quando === 'depois') await trocarNome()
      await desfazerAjuste()
      expect(coluna()).toBe(inicial)
      expect(noBanco()).toBeGreaterThan(0)
    })

    it('os pontos de antes não cabem mais na linha escudo: a tela diz, e o Ctrl+Z seguinte tira o dente', async () => {
      abrir()
      await denteProntoEFechado()
      await mover(-3)
      await act(async () => { comum.mudar('escudos', (l: Escudo[]) => l.map((e) => ({ ...e, ligada: false })), []) })
      await act(async () => { dente.voltar() })
      expect(noBanco()).toBeGreaterThan(0)
      await act(async () => { dente.voltar() })
      expect(await screen.findByText('“Dente 11” voltou ao que era antes.')).toBeTruthy()
      expect(banco).toEqual([])
    })

    it('dente de outra visita, só a linha escudo mudou: o Ctrl+Z não mexe nele', async () => {
      const s = abrir()
      await denteProntoEFechado()
      s.tela.unmount()
      abrir()
      await pronto()
      await act(async () => { comum.mudar('escudos', (l: Escudo[]) => l.map((e) => ({ ...e, corte_final: e.corte_final - 1 })), []) })
      const pintura = banco
      for (let i = 0; i < 3; i++) await act(async () => { expect(dente.voltar()).toBe(false) })
      expect(banco).toBe(pintura)
      expect(dentes[0].pontos).toHaveLength(6)
    })

    it('o número de raízes acompanha os pontos: dente de 1 raiz refeito com 2 não volta pela metade', async () => {
      abrir()
      await denteProntoEFechado()
      await mover(-3)
      fireEvent.click(botao(/^Desfazer/))
      // o botao acende antes de a gravacao acabar, e ate la voltar() nao faz nada: em maquina lenta, falhava (RDX-346)
      await screen.findByText('“Dente 11” voltou ao que era antes.')
      await waitFor(() => expect(dente.gravando).toBe(false))
      expect(botao('Calcular o dente').disabled).toBe(false)
      for (let i = 0; i < 5; i++) await act(async () => { dente.voltar() })
      expect(pedido()).toMatch(/Ponto 2 de 6/)
      fireEvent.click(botao('2'))
      const [, apice, ...lados] = seis()
      const era = dentes
      for (const v of [apice, { ...apice, coluna: apice.coluna + 6 }, ...lados]) await clicar(v)
      await waitFor(() => expect(dentes).not.toBe(era))
      expect(dentes[0].raizes).toBe(2)
      await waitFor(() => expect(janela()).toBeTruthy())
      fireEvent.click(botao('fechar 3D'))
      await act(async () => { dente.voltar() })
      expect(await screen.findByText('“Dente 11” voltou ao que era antes.')).toBeTruthy()
      expect(banco).toEqual([])
    })
  })

  it('um Ctrl+Z tira a gravação inteira; os pontos ficam, e o próximo tira o último ponto', async () => {
    const s = abrir()
    await denteProntoEFechado()
    await act(async () => { expect(dente.voltar()).toBe(true) })
    await waitFor(() => expect(screen.getByText('“Dente 11” voltou ao que era antes.')).toBeTruthy())
    await waitFor(() => expect(dente.gravando).toBe(false)) // o recado sai antes de a gravacao acabar
    expect(s.feitos()).toEqual(['lote', 'lote/desfazer'])
    expect(botao('Calcular o dente').disabled).toBe(false)
    await act(async () => { expect(dente.voltar()).toBe(true) })
    expect(pedido()).toMatch(/Ponto 6 de 6/)
    for (let i = 0; i < 5; i++) await act(async () => { expect(dente.voltar()).toBe(true) })
    expect(dente.voltar()).toBe(false) // nada mais: o Ctrl+Z volta a ser da pintura
    expect(s.feitos()).toHaveLength(2)
  })

  // Revisao do PR 763: so a primeira vez era recusada; a segunda somava o dente novo ao antigo
  it.each([['arrastando de novo', false], ['depois de um Ctrl+Z recusado', true]])('a pessoa corrigiu com o pincel depois: refazer é recusado sempre (%s), e a correção fica', async (_c, comCtrlZ) => {
    const s = abrir()
    await denteProntoEFechado()
    comOPincel()
    const guardado = JSON.stringify(banco)
    if (comCtrlZ) {
      await act(async () => { dente.voltar() })
      expect(await screen.findByText('A pintura mudou depois. Nada foi desfeito.')).toBeTruthy()
    }
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    expect((await screen.findByText(/^Há pintura neste dente/)).textContent).not.toMatch(/Não deu para confirmar/) // RDX-187: uma frase desmentia a outra
    fireEvent.click(botao('Deixar como está'))
    fireEvent.click(botao('Calcular o dente'))
    expect(await screen.findByText(/^Há pintura neste dente/)).toBeTruthy()
    await arrastar({ ...m, coluna: m.coluna + 2 }, m)
    await waitFor(() => expect(botao('Recomeçar').disabled).toBe(false))
    expect(screen.getByText(/^Há pintura neste dente/)).toBeTruthy()
    expect(s.feitos()).toEqual(['lote', 'lote/desfazer'])
    expect(JSON.stringify(banco)).toBe(guardado)
    // apagou a estrutura na lixeira: nao ha mais o que preservar
    banco = []
    fireEvent.click(botao('Deixar como está'))
    fireEvent.click(botao('Calcular o dente'))
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
  })

  it.each([['a gravação entrou', true], ['a gravação não entrou', false]])('sem resposta do servidor, e %s: arrastar um ponto deixa só o dente novo', async (_c, entrou) => {
    let falhas = 3
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => {
      const itens = falhas > 0 && !entrou ? [] : gravar(p.corpo as Lote)
      return falhas-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : { corpo: { itens } }
    } } })
    // ja havia pintura da pessoa num dos cortes: ela tem de continuar
    gravar({ nome: 'Dente 11', cortes: [{ plano: 'axial', corte: b.marcas.mesial.corte, mascara: 'm3,4,5' }] })
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Somar' }))
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote', 'lote', ...(entrou ? ['lote/desfazer'] : []), 'lote']))
    const novo = (s.alteracoes().at(-1)!.corpo as Lote).cortes
    await waitFor(() => expect(noBanco()).toBe(3 + novo.reduce((t, c) => t + lugares(c.mascara).length, 0)))
  }, 30_000)

  // Revisao do PR 763: a repeticao entrou, e a leitura que confere o que havia antes falhou
  it('a gravação entrou na segunda tentativa, e a conferência falhou: refazer deixa só o dente novo', async () => {
    let [envios, leiturasRuins] = [0, 0]
    abrir({ rotas: {
      'POST /segmentacoes-pessoais/ficha/1/lote': (p) => {
        const itens = gravar(p.corpo as Lote)
        envios += 1
        if (envios === 1) return { status: 503, corpo: { detail: 'Servidor ocupado.' } }
        if (envios === 2) leiturasRuins = 3
        return { corpo: { itens } }
      },
      'GET /segmentacoes-pessoais/ficha/1': () => (leiturasRuins-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : { corpo: { itens: banco } }),
    } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 3 })
    await waitFor(() => expect(botao('Ver em 3D').disabled).toBe(false))
    expect(noBanco()).toBe(ultimoEnvio.reduce((t, c) => t + lugares(c.mascara).length, 0))
  }, 30_000)

  it('sem resposta, e a pessoa corrigiu com o pincel: nem "Tentar de novo" nem arrastar mexem na correção', async () => {
    let falhas = 3
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => { gravar(p.corpo as Lote); return falhas-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : { corpo: { itens: [] } } } } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    comOPincel()
    const guardado = JSON.stringify(banco)
    fireEvent.click(botao('Tentar de novo'))
    expect(await screen.findByText(/^Há pintura neste dente/)).toBeTruthy()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    await waitFor(() => expect(botao('Recomeçar').disabled).toBe(false))
    expect(s.feitos()).toEqual(['lote', 'lote', 'lote'])
    expect(JSON.stringify(banco)).toBe(guardado)
  }, 30_000)

  // ---- RDX-187: achados menores das revisoes dos PRs 762 e 763
  const OCUPADO = { status: 503, corpo: { detail: 'Servidor ocupado.' } }
  const somaDoEnvio = () => ultimoEnvio.reduce((t, c) => t + lugares(c.mascara).length, 0)

  it('sem resposta, mas entrou; a nova tentativa é recusada (422): o que entrou já saiu, e refazer deixa só o dente novo', async () => {
    let envios = 0
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => {
      envios += 1
      if (envios === 4) return { status: 422, corpo: { detail: 'Não coube.' } }
      const itens = gravar(p.corpo as Lote)
      return envios < 4 ? OCUPADO : { corpo: { itens } }
    } } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    fireEvent.click(botao('Tentar de novo'))
    expect(await screen.findByText(/^Não coube\. O dente calculado antes já tinha sido retirado/)).toBeTruthy()
    expect(noBanco()).toBe(0)
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote', 'lote', 'lote/desfazer', 'lote', 'lote']))
    await waitFor(() => expect(noBanco()).toBe(somaDoEnvio()))
  }, 30_000)

  it('"Desfazer" sem resposta num dente não muda a recusa de outro', async () => {
    let falhas = 0
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': (p) => (falhas-- > 0 ? OCUPADO : (desfaz as (q: typeof p) => { corpo: unknown })(p)) } })
    const escolher = (nome: string, numero: number) => act(async () => { comum.mudar('estrutura', { nome, dente: numero, cor: '#fff' }, null); comum.mudar('escudos', [{ ...b.tubo, nome, ligada: true, atualizado_em: null }], []) })
    await escolher('Dente 21', 21)
    await denteProntoEFechado()
    await escolher('Dente 11', 11)
    await denteProntoEFechado()
    falhas = 3
    await act(async () => { dente.voltar() })
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    // o 21 mudou depois: refazer e recusado logo, sem procurar uma resposta perdida que nao e dele
    const i = banco.findIndex((l) => l.nome === 'Dente 21')
    banco[i] = { ...banco[i], atualizado_em: 'outra' }
    await escolher('Dente 21', 21)
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy()) // os pontos dele voltaram (RDX-207)
    fireEvent.click(botao('Recomeçar'))
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/^Há pintura neste dente/)).toBeTruthy()
    const ordem = s.pedidos.filter((p) => !p.caminho.endsWith('dentes-rapidos')).map((p) => (p.metodo === 'GET' ? 'ler' : p.caminho.split('/').at(-1)))
    expect(ordem.slice(ordem.lastIndexOf('desfazer') + 1).filter((o) => o === 'ler')).toHaveLength(1)
  }, 30_000)

  it('o anterior saiu e a leitura seguinte falhou: a tela também diz que ele saiu', async () => {
    let ruins = 0
    abrir({ rotas: {
      'GET /segmentacoes-pessoais/ficha/1': () => (ruins-- > 0 ? OCUPADO : { corpo: { itens: banco } }),
      'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': (p) => { ruins = 3; return (desfaz as (q: typeof p) => { corpo: unknown })(p) },
    } })
    await denteProntoEFechado()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    expect(await screen.findByText(/O dente calculado antes já tinha sido retirado/, {}, { timeout: 15_000 })).toBeTruthy()
    expect(noBanco()).toBe(0)
  }, 30_000)

  it.each([['entrou: sai o dente inteiro', true], ['não entrou: a tela diz, e nada muda', false]])('Ctrl+Z depois de uma gravação sem resposta que %s; os pontos ficam', async (_c, entrou) => {
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => { if (entrou) gravar(p.corpo as Lote); return OCUPADO } } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    await act(async () => { expect(dente.voltar()).toBe(true) })
    expect(await screen.findByText(entrou ? '“Dente 11” voltou ao que era antes.' : 'Não há gravação de “Dente 11” para desfazer.')).toBeTruthy()
    expect(noBanco()).toBe(0)
    expect(s.feitos()).toEqual(['lote', 'lote', 'lote', ...(entrou ? ['lote/desfazer'] : [])])
    expect(pedido()).toBe('') // os seis continuam marcados
    await waitFor(() => expect(botao('Calcular o dente').disabled).toBe(false))
    expect(gravadaPorFora({ ficha: 1, camada: 'pessoal' })?.certo).not.toBe(false)
  }, 30_000)

  // revisao do PR 780
  it('entrou na 1ª tentativa, e a repetição automática foi recusada (422): refazer deixa só o dente novo', async () => {
    let envios = 0
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => {
      envios += 1
      if (envios === 2) return { status: 422, corpo: { detail: 'Não coube.' } }
      const itens = gravar(p.corpo as Lote)
      return envios === 1 ? OCUPADO : { corpo: { itens } }
    } } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/^Não coube/, {}, { timeout: 10_000 })).toBeTruthy()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    await waitFor(() => expect(envios).toBe(3))
    await waitFor(() => expect(noBanco()).toBe(somaDoEnvio()))
  }, 30_000)

  it('gravação e Ctrl+Z sem resposta, e os dois valeram: o Ctrl+Z seguinte diz que voltou, e o selo não fica em falha', async () => {
    abrir({ rotas: {
      'POST /segmentacoes-pessoais/ficha/1/lote': (p) => { gravar(p.corpo as Lote); return OCUPADO },
      'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': (p) => { (desfaz as (q: typeof p) => unknown)(p); return OCUPADO },
    } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText(/Não deu para confirmar/, {}, { timeout: 15_000 })).toBeTruthy()
    const livre = () => waitFor(() => expect(botao('Recomeçar').disabled).toBe(false), { timeout: 15_000 })
    await livre()
    await act(async () => { dente.voltar() })
    await livre()
    expect(noBanco()).toBe(0)
    expect(gravadaPorFora({ ficha: 1, camada: 'pessoal' })?.certo).toBe(false)
    await act(async () => { dente.voltar() })
    expect(await screen.findByText('“Dente 11” voltou ao que era antes.')).toBeTruthy()
    expect(gravadaPorFora({ ficha: 1, camada: 'pessoal' })?.certo).toBe(true)
  }, 40_000)

  /** o que a tela faz ao trocar o nome: o servidor muda a versao de cada corte */
  const trocarNome = (de: string, para: string) => act(async () => {
    banco = banco.map((l) => (l.nome === de ? { ...l, nome: para, atualizado_em: `v${++versao}` } : l))
    comum.mudar('estrutura', (e) => e && { ...e, nome: para }, null)
    comum.mudar('escudos', (lista) => lista.map((e) => ({ ...e, nome: para })), [])
    comum.mudar('nomeTrocado', { de: de.toLowerCase(), para }, null)
  })

  it.each([['arrastar um ponto refaz', false], ['um Ctrl+Z tira o dente', true]])('a estrutura mudou de nome: os pontos ficam, e %s', async (_c, comCtrlZ) => {
    const s = abrir()
    await denteProntoEFechado()
    await trocarNome('Dente 11', 'Incisivo')
    expect(botao('Ver em 3D').disabled).toBe(false)
    if (comCtrlZ) {
      await act(async () => { dente.voltar() })
      expect(await screen.findByText('“Incisivo” voltou ao que era antes.')).toBeTruthy()
      expect(noBanco()).toBe(0)
      return
    }
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
    expect((s.alteracoes().at(-1)!.corpo as Lote).nome).toBe('Incisivo')
    await waitFor(() => expect(noBanco()).toBe(somaDoEnvio()))
  })

  it('trocou o nome e apagou um corte inteiro: refazer e desfazer recusam, sem pintar o corte de novo', async () => {
    abrir()
    await denteProntoEFechado()
    await trocarNome('Dente 11', 'Incisivo')
    banco = banco.filter((_, i) => i !== 40)
    const guardado = JSON.stringify(banco)
    await act(async () => { dente.voltar() })
    expect(await screen.findByText('A pintura mudou depois. Nada foi desfeito.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    expect(await screen.findByText(/^Há pintura neste dente/)).toBeTruthy()
    expect(JSON.stringify(banco)).toBe(guardado)
  })

  it('a troca de nome não leva os pontos para outra estrutura escolhida depois', async () => {
    abrir()
    await denteProntoEFechado()
    await trocarNome('Dente 11', 'Incisivo')
    const escolher = (nome: string) => act(async () => { comum.mudar('estrutura', { nome, dente: 11, cor: '#fff' }, null); comum.mudar('escudos', [{ ...b.tubo, nome, ligada: true, atualizado_em: null }], []) })
    await escolher('Dente 11') // criada de novo, com o nome antigo
    expect(pedido()).toMatch(/Ponto 1 de 6/)
    await clicar(b.marcas.coroa)
    await escolher('Incisivo')
    expect(pedido()).toMatch(/Ponto 1 de 6/)
  })

  it('voltar a um dente já calculado, depois de outro, e marcar de novo: refaz, sem somar', async () => {
    const s = abrir()
    await denteProntoEFechado()
    const escolher = (nome: string, numero: number) => act(async () => { comum.mudar('estrutura', { nome, dente: numero, cor: '#fff' }, null); comum.mudar('escudos', [{ ...b.tubo, nome, ligada: true, atualizado_em: null }], []) })
    await escolher('Dente 21', 21)
    await denteProntoEFechado()
    await escolher('Dente 11', 11)
    for (const v of seis()) await clicar(v === b.marcas.mesial ? { ...v, coluna: v.coluna + 2 } : v)
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote', 'lote/desfazer', 'lote']))
    await waitFor(() => expect(banco.filter((l) => l.nome === 'Dente 11').reduce((t, l) => t + lugares(l.mascara).length, 0)).toBe(ultimoEnvio.reduce((t, c) => t + lugares(c.mascara).length, 0)))
  })

  it('a estrutura foi apagada durante a conta, e isso terminou antes dela: o resultado não a cria de novo', async () => {
    let t: { onmessage: ((ev: { data: unknown }) => void) | null; postMessage: () => void; terminate: ReturnType<typeof vi.fn> }
    vi.stubGlobal('Worker', function Worker() { t = { onmessage: null, postMessage: () => undefined, terminate: vi.fn() }; return t })
    const s = abrir()
    for (const v of seis()) await clicar(v)
    await act(async () => { comum.mudar('mudandoInteira', true, false) })
    await act(async () => { comum.mudar('mudandoInteira', false, false) })
    await act(async () => { t.onmessage!({ data: { caixa: { coluna: 0, linha: 0, corte: 0, colunas: 2, linhas: 2, cortes: 2 }, mascara: new Uint8Array(8).fill(1), voxels: 8, aviso: null, estimados: [], ignorados: [] } }) })
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    expect(s.feitos()).toEqual([])
    expect(botao('Calcular o dente').disabled).toBe(false)
  })

  it('o dente anterior saiu, e o novo não entrou: a tela diz', async () => {
    let vez = 0
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (vez++ === 1 ? { status: 422, corpo: { detail: 'Não coube.' } } : { corpo: { itens: gravar(p.corpo as Lote) } }) } })
    await denteProntoEFechado()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    expect(await screen.findByText('Não coube. O dente calculado antes já tinha sido retirado. Clique em Tentar de novo.')).toBeTruthy()
    expect(noBanco()).toBe(0)
    fireEvent.click(botao('Tentar de novo'))
    await waitFor(() => expect(noBanco()).toBeGreaterThan(1000))
  })

  it.each(['conflitos', 'mudandoInteira'] as const)('durante a conta, a pintura entrou em %s: o resultado não é gravado sozinho', async (qual) => {
    let t: { onmessage: ((ev: { data: unknown }) => void) | null; postMessage: (p: unknown) => void; terminate: () => void }
    vi.stubGlobal('Worker', function Worker() { t = { onmessage: null, postMessage: () => undefined, terminate: () => undefined }; return t })
    const s = abrir()
    for (const v of seis()) await clicar(v)
    await act(async () => { if (qual === 'conflitos') comum.mudar('conflitos', [{ id: 1, nome: 'Dente 11' } as never], []); else comum.mudar('mudandoInteira', true, false) })
    const caixa = { coluna: 0, linha: 0, corte: 0, colunas: 2, linhas: 2, cortes: 2 }
    await act(async () => { t.onmessage!({ data: { caixa, mascara: new Uint8Array(8).fill(1), voxels: 8, aviso: null, estimados: [], ignorados: [] } }) })
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)) })
    expect(s.feitos()).toEqual([])
  })

  it('o servidor recusou a gravação: "Tentar de novo" grava o mesmo dente, sem outra conta', async () => {
    let vez = 0
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (vez++ === 0 ? { status: 422, corpo: { detail: 'Não coube.' } } : (aceita as (q: typeof p) => { corpo: unknown })(p)) } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText('Não coube.')).toBeTruthy()
    expect(janela()).toBeNull()
    fireEvent.click(botao('Tentar de novo'))
    await waitFor(() => expect(janela()).toBeTruthy())
    expect(s.alteracoes()[1].corpo).toEqual(s.alteracoes()[0].corpo)
  })

  // RDX-146: o selo "Nao foi salvo" vale ate cada ferramenta resolver o lote DELA
  const lote = () => gravadaPorFora({ ficha: 1, camada: 'pessoal' })
  const naSemente = (nome: string) => within(screen.getByTestId('sementes')).getByRole('button', { name: nome }) as HTMLButtonElement
  async function crescerSemente() {
    const [c, a] = [b.marcas.coroa, b.marcas.apices[0]]
    const meio = { coluna: Math.round((c.coluna + a.coluna) / 2), linha: Math.round((c.linha + a.linha) / 2), corte: Math.round((c.corte + a.corte) / 2) }
    for (const [v, dentro] of [[meio, true], [{ ...meio, coluna: 1 }, false]] as const) await act(async () => { sementes.marcar(...lugar(v, 'axial'), dentro) })
    fireEvent.click(naSemente('Crescer em 3D'))
    await waitFor(() => expect(sementes.temPrevia).toBe(true), { timeout: 20_000 })
  }

  it('RDX-146: o servidor recusou e a pessoa recomeça: não há mais o que salvar', async () => {
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Não coube.' } } } })
    for (const v of seis()) await clicar(v)
    expect(await screen.findByText('Não coube.')).toBeTruthy()
    expect(lote()).toMatchObject({ certo: false, parado: true })
    fireEvent.click(botao(/^Recomeçar/))
    expect(lote()).toBeNull()
  })

  it('RDX-146: desistir de uma ferramenta não esconde a falha da outra, nem gravar por fora', async () => {
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Não coube.' } } } })
    for (const v of seis()) await clicar(v)
    await screen.findByText('Não coube.')
    await crescerSemente() // nunca foi enviada
    fireEvent.click(naSemente('Cancelar'))
    expect(lote()?.certo).toBe(false)
    act(() => avisarGravadaPorFora({ ficha: 1, camada: 'pessoal' })) // Propagar
    expect(lote()?.certo).toBe(false)
    // agora as duas falharam: recomecar o dente deixa a da semente
    await crescerSemente()
    fireEvent.click(naSemente('Aceitar'))
    await waitFor(() => expect(s.feitos()).toHaveLength(2))
    await waitFor(() => expect(naSemente('Cancelar').disabled).toBe(false))
    fireEvent.click(botao(/^Recomeçar/))
    expect(lote()?.certo).toBe(false)
    fireEvent.click(naSemente('Cancelar'))
    expect(lote()?.certo).toBe(true) // resta o que Propagar gravou
  }, 40_000)

  it('RDX-146: ao refazer, o anterior saiu e o novo não entrou: quem recomeça vê a hora em que ele saiu', async () => {
    let vez = 0
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (vez++ === 1 ? { status: 422, corpo: { detail: 'Não coube.' } } : { corpo: { itens: gravar(p.corpo as Lote) } }) } })
    await denteProntoEFechado()
    const gravou = lote()!
    await act(async () => { await new Promise((ok) => setTimeout(ok, 20)) })
    await arrastar(b.marcas.mesial, { ...b.marcas.mesial, coluna: b.marcas.mesial.coluna + 2 })
    await screen.findByText(/Não coube\. O dente/)
    fireEvent.click(botao(/^Recomeçar/))
    expect(noBanco()).toBe(0)
    expect(lote()!.certo).toBe(true)
    expect(lote()!.em).toBeGreaterThan(gravou.em)
  })

  it.each([['trocou de estrutura', false], ['fechou a tela', true]])('RDX-146: %s com a gravação a caminho, e ela falha depois: o selo não fica preso', async (_c, fechou) => {
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Não coube.' } } } })
    let soltar!: () => void
    const espera = new Promise<void>((ok) => { soltar = ok })
    const direto = globalThis.fetch
    let saiu = false
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { if (init?.method === 'POST') { saiu = true; await espera } return direto(url, init) }))
    for (const v of seis()) await clicar(v)
    await waitFor(() => expect(saiu).toBe(true))
    if (fechou) s.tela.unmount()
    else act(() => comum.mudar('estrutura', { nome: 'Osso', dente: null, cor: '#ff0000' }, null))
    await act(async () => { soltar(); await new Promise((ok) => setTimeout(ok, 100)) })
    expect(lote()?.certo).toBe(false) // falhou, e a tela diz
    act(() => avisarGravadaPorFora({ ficha: 1, camada: 'pessoal' }))
    expect(lote()?.certo).toBe(true) // ninguem mais segura aquele lote: vale o que veio depois
  })

  it('RDX-146: fechar as ferramentas larga o lote que não entrou', async () => {
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Não coube.' } } } })
    for (const v of seis()) await clicar(v)
    await screen.findByText('Não coube.')
    s.tela.unmount()
    expect(lote()).toBeNull()
  })

  it('sem a linha escudo, ou sem o número do dente, explica e não marca', async () => {
    const s = abrir({ comLinha: false })
    expect(screen.getByText(/^Antes, desenhe a linha escudo/)).toBeTruthy()
    await clicar(b.marcas.coroa)
    expect(document.querySelector('[data-ponto-dente]')).toBeNull()
    fireEvent.click(botao('Desenhar a linha'))
    expect(comum.valores.desenhandoEscudo).toBe(true)
    s.tela.unmount()
    abrir({ nome: 'Osso', numero: null })
    expect(screen.getByText(/^O Dente rápido precisa do número/)).toBeTruthy()
  })

  // RDX-233, teste do Luciano na v215 (dente 46): um clique para marcar a raiz se perdeu, e nada foi dito
  const recusa = () => screen.getByTestId('recusa').textContent
  /** passa o tempo de um clique duplo */
  const depois = () => { const agora = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(agora + 2000) }
  it('clique que não vale diz por quê, no quadro em que foi: em cima de outro ponto, fora da imagem, trocando de corte, sem linha escudo', async () => {
    const s = abrir()
    await clicar(b.marcas.coroa)
    expect(recusa()).toBe('')
    const aoLado = { ...b.marcas.coroa, corte: b.marcas.coroa.corte + 2 }
    await clicar(aoLado) // o segundo clique de um duplo: o ponto entrou, e nao ha o que dizer
    expect(recusa()).toBe('')
    depois()
    await clicar(aoLado) // 2 cortes ao lado: pega o ponto que ja existe
    expect(recusa()).toMatch(/^axial: Nenhum ponto novo: aqui já há um \(borda da coroa\).*Para marcar ponta da raiz/)
    expect(pedido()).toContain('Ponto 2 de 6')
    await act(async () => { dente.pressionar('coronal', 10, 1.2, 0.5, naTela) })
    expect(recusa()).toBe('coronal: O clique não valeu: foi fora da imagem do exame.')
    await act(async () => { dente.recusar('sagital', 'trocandoCorte') })
    expect(recusa()).toMatch(/^sagital: .*ainda estava trocando de corte/)
    await clicar(b.marcas.apices[0])
    expect(recusa()).toBe('') // o clique seguinte, certo, limpa
    await clicar({ ...b.marcas.mesial, coluna: 2 }) // aceito, para arrastar, mas ja avisado
    expect(recusa()).toMatch(/^axial: Há ponto fora da linha escudo/)
    await clicar(b.marcas.distal)
    expect(recusa()).toBe('')
    expect(pedido()).toMatch(/Ponto 5 de 6.*Há ponto fora da linha escudo/) // o painel lembra enquanto ele estiver la
    await arrastar({ ...b.marcas.mesial, coluna: 2 }, b.marcas.mesial)
    expect(pedido()).not.toContain('fora da linha escudo')
    expect(recusa()).toBe('')
    s.tela.unmount()
    abrir({ comLinha: false })
    await clicar(b.marcas.coroa)
    expect(recusa()).toMatch(/^axial: Antes, desenhe a linha escudo/)
  })

  it('RDX-298: o segundo clique de um duplo não avisa nem tira o aviso do primeiro; em cima de outro ponto, avisa', async () => {
    abrir()
    await clicar(b.marcas.coroa)
    await act(async () => { dente.recusar('axial', 'trocandoCorte') }) // o primeiro levou o axial a outro corte
    expect(recusa()).toBe('')
    await clicar(b.marcas.apices[0])
    await clicar(b.marcas.coroa) // depressa, mas em outro ponto
    expect(recusa()).toMatch(/^axial: Nenhum ponto novo: aqui já há um \(borda da coroa\)/)
    const fora = { ...b.marcas.mesial, coluna: 2 }
    await clicar(fora)
    await clicar(fora)
    expect(recusa()).toMatch(/^axial: Há ponto fora da linha escudo/)
  })

  it('RDX-298: o aviso sai ao desenhar a linha escudo e ao trocar de estrutura', async () => {
    abrir({ comLinha: false })
    const avisado = async () => { await clicar(b.marcas.coroa); expect(recusa()).toMatch(/Antes, desenhe a linha escudo/) }
    await avisado()
    await act(async () => { comum.mudar('desenhandoEscudo', true, false) })
    expect(recusa()).toBe('')
    await avisado()
    await act(async () => { comum.mudar('estrutura', { nome: 'Dente 21', dente: 21, cor: '#fff' }, null) })
    expect(recusa()).toBe('')
  })

  it('clique recusado não apaga o erro da gravação, e "espere a conta" sai quando ela para', async () => {
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': { status: 422, corpo: { detail: 'Não coube.' } } } })
    for (const v of seis()) await clicar(v)
    await screen.findByText('Não coube.')
    depois()
    await clicar(b.marcas.lingual)
    expect(recusa()).toMatch(/^axial: Aqui já há um ponto \(palatino\)/)
    expect(screen.getByText('Não coube.')).toBeTruthy()
    vi.stubGlobal('Worker', function Worker() { return { onmessage: null, postMessage: () => undefined, terminate: vi.fn() } })
    await arrastar(b.marcas.mesial, { ...b.marcas.mesial, coluna: b.marcas.mesial.coluna + 1 })
    await clicar(b.marcas.coroa)
    expect(recusa()).toBe('axial: O clique não valeu: espere a conta terminar.')
    fireEvent.click(botao('Cancelar'))
    expect(recusa()).toBe('')
  })

  it('ponto fora da linha escudo: diz o que fazer, e corrigir o ponto calcula', async () => {
    const s = abrir()
    const longe = { ...b.marcas.mesial, coluna: 2 }
    for (const v of seis().map((x) => (x === b.marcas.mesial ? longe : x))) await clicar(v)
    expect(await screen.findByText(/^Há ponto fora da linha escudo/)).toBeTruthy()
    expect(s.feitos()).toEqual([])
    await arrastar(longe, b.marcas.mesial)
    await waitFor(() => expect(s.feitos()).toEqual(['lote']))
  })

  it('andamento e Cancelar: a conta para, os pontos ficam, e nada é gravado', async () => {
    let t: { onmessage: ((ev: { data: unknown }) => void) | null; postMessage: () => void; terminate: ReturnType<typeof vi.fn> }
    vi.stubGlobal('Worker', function Worker() { t = { onmessage: null, postMessage: () => undefined, terminate: vi.fn() }; return t })
    const s = abrir()
    for (const v of seis()) await clicar(v)
    await act(async () => { t.onmessage!({ data: { andamento: 0.4 } }) })
    expect((screen.getByRole('progressbar', { name: 'Andamento do cálculo' }) as HTMLProgressElement).value).toBeCloseTo(0.4)
    await clicar({ ...b.marcas.coroa, coluna: b.marcas.coroa.coluna + 20 }) // durante a conta, nada muda
    fireEvent.click(botao('Cancelar'))
    await waitFor(() => expect(t.terminate).toHaveBeenCalled())
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(botao('Calcular o dente').disabled).toBe(false)
    expect(document.querySelector('[data-pedido]')).toBeNull() // os 6 pontos continuam
    expect(s.feitos()).toEqual([])
  })

  it('outra estrutura: começa do zero, e Ctrl+Z não mexe no dente anterior', async () => {
    const s = abrir()
    await denteProntoEFechado()
    await act(async () => { comum.mudar('estrutura', { nome: 'Dente 21', dente: 21, cor: '#fff' }, null); comum.mudar('escudos', (l) => [...l, { ...b.tubo, nome: 'Dente 21', ligada: true, atualizado_em: null }], []) })
    expect(pedido()).toMatch(/Ponto 1 de 6/)
    expect(dente.voltar()).toBe(false)
    expect(s.feitos()).toEqual(['lote'])
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull() // o do 11 volta com ele (RDX-208)
  })

  it('mudou a linha escudo: o dente era o da linha anterior, e a tela oferece calcular de novo', async () => {
    const s = abrir()
    await denteProntoEFechado()
    await act(async () => { comum.mudar('escudos', (l) => l.map((e) => ({ ...e, corte_final: e.corte_final - 1 })), []) })
    fireEvent.click(botao('Calcular o dente'))
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
  })

  it('RDX-205: antes do primeiro ponto, sugere a linha no plano do comprimento do dente; com as duas, não', async () => {
    abrir()
    const dica = () => document.querySelector('[data-sugere-linha]')?.getAttribute('data-sugere-linha')
    expect(dica()).toBe('sagital')
    fireEvent.click(botao('Desenhar ou refazer uma linha'))
    expect(comum.valores.desenhandoEscudo).toBe(true)
    const contorno: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]
    const linhas = (mais: object) => act(async () => { comum.mudar('escudos', [{ ...b.tubo, nome: 'Dente 11', ligada: true, atualizado_em: null, ...mais }], []) })
    await linhas({ sagital: contorno })
    expect(dica()).toBeUndefined()
    await linhas({ sagital: contorno, pontos: contorno })
    expect(dica()).toBe('axial')
    await linhas({})
    await clicar(b.marcas.coroa)
    expect(dica()).toBeUndefined()
  })

  // o melhor plano e o da anatomia; muda so o quadro que o mostra
  it.each([
    ['coronal', { axial: 'coronal', sagital: 'sagital', coronal: 'axial' }, 'Dente 11', 11, 'sagital', 'sagital'],
    ['coronal', { axial: 'coronal', sagital: 'sagital', coronal: 'axial' }, 'Dente 16', 16, 'coronal', 'pontos'],
    ['sagital', { axial: 'sagital', sagital: 'coronal', coronal: 'axial' }, 'Dente 11', 11, 'sagital', 'pontos'],
    ['sagital', { axial: 'sagital', sagital: 'coronal', coronal: 'axial' }, 'Dente 16', 16, 'coronal', 'sagital'],
  ] as const)('RDX-211: série gravada em %s: a dica diz o plano certo e some depois da linha no quadro que o mostra (%#)', async (_s, mostra, nome, numero, comprimento, ondeFica) => {
    abrir({ mostra, nome, numero })
    const contorno: [number, number][] = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]]
    const inteira: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]
    const linhas = (mais: object) => act(async () => { comum.mudar('escudos', [{ ...b.tubo, nome, ligada: true, atualizado_em: null, pontos: inteira, ...mais }], []) })
    const dica = () => document.querySelector('[data-sugere-linha]')
    await linhas({ coronal: contorno }) // o quadro que mostra o axial
    expect(dica()?.textContent).toContain(`desenhe a linha também no ${comprimento},`)
    await linhas({ coronal: contorno, [ondeFica]: contorno })
    expect(dica()).toBeNull()
    await linhas({ [ondeFica]: contorno })
    expect(dica()?.textContent).toContain('desenhe a linha também no axial.')
    await linhas({ coronal: contorno })
    expect(pedido()).toContain(`Melhor plano: ${comprimento}.`)
  })

  it('RDX-208: "Desfazer" é só da estrutura aberta, e volta com ela; "Recomeçar" mantém três raízes', async () => {
    abrir()
    await denteProntoEFechado()
    expect(botao(/^Desfazer/)).toBeTruthy()
    const escolher = (nome: string, numero: number) => act(async () => { comum.mudar('estrutura', { nome, dente: numero, cor: '#fff' }, null); comum.mudar('escudos', [{ ...b.tubo, nome, ligada: true, atualizado_em: null }], []) })
    await escolher('Dente 46', 46)
    expect(screen.queryByRole('button', { name: /^Desfazer/ })).toBeNull()
    fireEvent.click(botao('3'))
    await clicar(b.marcas.coroa)
    await clicar(b.marcas.apices[0])
    fireEvent.click(botao('Recomeçar'))
    expect(botao('3').getAttribute('aria-pressed')).toBe('true')
    expect(pedido()).toContain('Ponto 1 de 8')
    await escolher('Dente 11', 11)
    expect(botao(/^Desfazer/)).toBeTruthy()
  })

  // ------------------------------------------------------------------ RDX-207: reabrir o exame
  /** fecha a pagina e abre de novo: so o servidor lembra */
  async function reabrir(opcoes: Parameters<typeof abrir>[0] = {}) {
    cleanup()
    esquecerPendentesDaMemoria()
    const t = abrir(opcoes)
    await waitFor(() => expect(screen.queryByText(/Procurando os pontos/)).toBeNull())
    return t
  }

  // RDX-202: a proporcao da raiz depende do dente. Sem isto, a conta usaria a dos outros dentes, sem ninguem ver
  it('o número do dente chega à conta: no primeiro cálculo, ao arrastar depois de reabrir e ao trocar de dente', async () => {
    abrir({ nome: 'Dente 41', numero: 41 })
    await denteProntoEFechado()
    expect(numeros).toEqual([41])
    await reabrir({ nome: 'Dente 41', numero: 41 })
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 2 })
    await waitFor(() => expect(numeros).toEqual([41, 41]))
    await waitFor(() => expect(botao('Ver em 3D').disabled).toBe(false))
    await act(async () => { comum.mudar('estrutura', { nome: 'Dente 11', dente: 11, cor: '#fff' }, null); comum.mudar('escudos', [{ ...b.tubo, nome: 'Dente 11', ligada: true, atualizado_em: null }], []) })
    for (const v of seis()) await clicar(v)
    await waitFor(() => expect(numeros).toEqual([41, 41, 11]))
    await waitFor(() => expect(janela()).toBeTruthy())
  }, 40_000)

  it('reabrir o exame: os pontos e as raízes voltam, e arrastar um deles troca a pintura, sem sobra', async () => {
    abrir()
    await denteProntoEFechado()
    const antes = noBanco()
    const t = await reabrir()
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    expect(pedido()).toBe('')
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    await waitFor(() => expect(t.feitos()).toEqual(['lote/desfazer', 'lote']))
    // so o dente novo: nem um ponto do antigo ficou por baixo
    await waitFor(() => expect(noBanco()).toBe(ultimoEnvio.reduce((n, c) => n + lugares(c.mascara).length, 0)))
    expect(noBanco()).not.toBe(antes)
  })

  it('reabrir: três raízes continuam três, e Ctrl+Z não tira ponto do dente que já estava pronto', async () => {
    b = boca('molarInferior', { erro: 0 })
    abrir({ nome: 'Dente 46', numero: 46 })
    fireEvent.click(botao('3'))
    const [a1, a2] = b.marcas.apices
    for (const v of [b.marcas.coroa, a1, a2, { ...a2, linha: a2.linha + 3 }, b.marcas.mesial, b.marcas.distal, b.marcas.vestibular, b.marcas.lingual]) await clicar(v)
    await waitFor(() => expect(janela()).toBeTruthy())
    await reabrir({ nome: 'Dente 46', numero: 46 })
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    expect(botao('3').getAttribute('aria-pressed')).toBe('true')
    await act(async () => { expect(dente.voltar()).toBe(false) })
    expect(pedido()).toBe('')
  })

  it('retocou com o pincel e reabriu: pergunta antes, "Deixar como está" não muda nada, e "Trocar" põe só o dente novo', async () => {
    abrir()
    await denteProntoEFechado()
    comOPincel()
    const [retocado, t] = [JSON.stringify(banco), await reabrir()]
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    await waitFor(() => expect(botao('Trocar a pintura')).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Somar' })).toBeNull()
    fireEvent.click(botao('Deixar como está'))
    expect(t.feitos()).toEqual([])
    expect(JSON.stringify(banco)).toBe(retocado)
    fireEvent.click(botao('Calcular o dente'))
    await waitFor(() => expect(botao('Trocar a pintura')).toBeTruthy())
    fireEvent.click(botao('Trocar a pintura'))
    await waitFor(() => expect(t.feitos()).toEqual(['lote']))
    await waitFor(() => expect(noBanco()).toBe(ultimoEnvio.reduce((n, c) => n + lugares(c.mascara).length, 0)))
    expect((t.alteracoes().at(-1)!.corpo as Lote).trocar).toBe(true)
  })

  it('a estrutura já tinha pintura de outra ferramenta: pergunta, e "Somar" mantém as duas', async () => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    const t = abrir()
    for (const v of seis()) await clicar(v)
    await waitFor(() => expect(botao('Somar')).toBeTruthy())
    expect(t.feitos()).toEqual([])
    fireEvent.click(botao('Somar'))
    await waitFor(() => expect(janela()).toBeTruthy())
    expect(banco.find((l) => l.id === 900)?.mascara).toBe('m1,2,3')
    fireEvent.click(botao('fechar 3D'))
    // ja escolheu: refazer nao pergunta de novo, e a pintura dela continua
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    await waitFor(() => expect(t.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
    expect(banco.find((l) => l.id === 900)?.mascara).toBe('m1,2,3')
  })

  // RDX-219, teste do Luciano na v214: dizia "voltou ao que era antes", com a estrutura vazia
  it('RDX-219: Ctrl+Z depois de "Trocar" diz onde está a pintura de antes; sem troca, a mensagem é a de sempre', async () => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    abrir()
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar a pintura' }))
    await waitFor(() => expect(janela()).toBeTruthy())
    fireEvent.click(botao('fechar 3D'))
    // recalcular por cima do dente novo nao traz o antigo de volta
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    await waitFor(() => expect(botao(/^Desfazer/).disabled).toBe(false))
    await act(async () => { expect(dente.voltar()).toBe(true) }) // RDX-242: o primeiro volta o ajuste
    await screen.findByText(/^Ajuste desfeito/)
    await act(async () => { expect(dente.voltar()).toBe(true) })
    await waitFor(() => expect(screen.getByText(/A pintura de antes está em “Estruturas apagadas”/)).toBeTruthy())
    expect(noBanco()).toBe(0)
    fireEvent.click(botao('Calcular o dente'))
    await waitFor(() => expect(botao(/^Desfazer/).disabled).toBe(false))
    await act(async () => { expect(dente.voltar()).toBe(true) })
    await waitFor(() => expect(screen.getByText('“Dente 11” voltou ao que era antes.')).toBeTruthy())
  }, 20_000)

  // Revisao do PR 796
  it('RDX-219: a troca não entrou, e a pessoa somou: desfazer não manda procurar nas apagadas', async () => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    let falhas = 3
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (falhas-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : aceita(p) as { corpo: unknown }) } })
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar a pintura' }))
    await waitFor(() => expect(botao('Tentar de novo').disabled).toBe(false), { timeout: 15_000 })
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    fireEvent.click(await screen.findByRole('button', { name: 'Somar' }))
    await waitFor(() => expect(janela()).toBeTruthy())
    fireEvent.click(botao('fechar 3D'))
    await act(async () => { expect(dente.voltar()).toBe(true) })
    await waitFor(() => expect(screen.getByText('“Dente 11” voltou ao que era antes.')).toBeTruthy())
    expect(banco.find((l) => l.id === 900)?.mascara).toBe('m1,2,3')
  }, 40_000)
  it.each([[false, /A pintura de antes está em “Estruturas apagadas”/], [true, '“Dente 11” voltou ao que era antes.']])('RDX-219: depois da troca, recuperar das apagadas (deu certo: %s) muda o que o Ctrl+Z diz', async (certo, texto) => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    abrir()
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar a pintura' }))
    await waitFor(() => expect(janela()).toBeTruthy())
    fireEvent.click(botao('fechar 3D'))
    await act(async () => { comum.mudar('recuperada', { chave: 'dente 11', certo }, null) })
    await act(async () => { expect(dente.voltar()).toBe(true) })
    await waitFor(() => expect(screen.getByText(texto)).toBeTruthy())
  }, 20_000)

  // Revisao do PR 789: "Tentar de novo" somava, sem dizer
  it('"Trocar" com o servidor fora do ar: tentar de novo ainda troca, e um dente recalculado pergunta outra vez', async () => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    let falhas = 3
    const t = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (falhas-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : aceita(p) as { corpo: unknown }) } })
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar a pintura' }))
    await waitFor(() => expect(botao('Tentar de novo').disabled).toBe(false), { timeout: 15_000 })
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    await waitFor(() => expect(botao('Trocar a pintura')).toBeTruthy())
    falhas = 3
    fireEvent.click(botao('Trocar a pintura'))
    await waitFor(() => expect(botao('Tentar de novo').disabled).toBe(false), { timeout: 15_000 })
    fireEvent.click(botao('Tentar de novo'))
    await waitFor(() => expect(janela()).toBeTruthy())
    expect(t.alteracoes().every((p) => (p.corpo as Lote).trocar === true)).toBe(true)
    expect(banco.some((l) => l.id === 900)).toBe(false)
  }, 40_000)

  // 2a revisao do PR 789
  it.each([['retocou o dente novo', true], ['não mexeu em nada', false]])('"Trocar" entrou, mas a resposta se perdeu, e a pessoa %s: só pergunta de novo se houver retoque', async (_c, retocou) => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    let falhas = 3
    const t = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => { const itens = gravar(p.corpo as Lote); return falhas-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : { corpo: { itens } } } } })
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar a pintura' }))
    await waitFor(() => expect(botao('Tentar de novo').disabled).toBe(false), { timeout: 15_000 })
    if (retocou) comOPincel()
    const era = JSON.stringify(banco)
    fireEvent.click(botao('Tentar de novo'))
    if (!retocou) { await waitFor(() => expect(janela()).toBeTruthy()); return }
    await waitFor(() => expect(botao('Trocar a pintura')).toBeTruthy())
    expect(t.alteracoes()).toHaveLength(3)
    expect(JSON.stringify(banco)).toBe(era)
    // agora sabendo do retoque
    fireEvent.click(botao('Trocar a pintura'))
    await waitFor(() => expect(janela()).toBeTruthy())
    expect(noBanco()).toBe(ultimoEnvio.reduce((n, c) => n + lugares(c.mascara).length, 0))
  }, 40_000)

  it('RDX-211: "Trocar" não entrou, e a pessoa apagou a estrutura: tentar de novo grava, sem perguntar', async () => {
    banco = [{ id: 900, nome: 'Dente 11', plano: 'axial', corte: 2, mascara: 'm1,2,3', atualizado_em: 'v0', pixels: 3 }]
    let falhas = 3
    abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote': (p) => (falhas-- > 0 ? { status: 503, corpo: { detail: 'Servidor ocupado.' } } : aceita(p) as { corpo: unknown }) } })
    for (const v of seis()) await clicar(v)
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar a pintura' }))
    await waitFor(() => expect(botao('Tentar de novo').disabled).toBe(false), { timeout: 15_000 })
    banco = []
    fireEvent.click(botao('Tentar de novo'))
    await waitFor(() => expect(janela()).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Trocar a pintura' })).toBeNull()
  }, 40_000)

  it('RDX-211: a estrutura voltou das apagadas: valem os pontos que voltaram com ela, e não os da tela', async () => {
    abrir()
    await denteProntoEFechado()
    const [antigos, pintura] = [dentes, banco]
    const { mesial } = b.marcas
    await arrastar(mesial, { ...mesial, coluna: mesial.coluna + 5 })
    await waitFor(() => expect(dentes).not.toBe(antigos))
    await waitFor(() => expect(botao('Ver em 3D').disabled).toBe(false))
    fireEvent.click(botao(/^Desfazer/)) // o botao tira a gravacao inteira; o Ctrl+Z voltaria so o ajuste (RDX-242)
    await waitFor(() => expect(banco).toEqual([]))
    // o servidor devolve a pintura e os pontos de antes
    dentes = [{ ...antigos[0], raizes: 1 }]
    banco = pintura
    vista = { ...vista, axial: mesial.corte }
    await act(async () => { comum.mudar('recuperada', { chave: 'outra' }, null) })
    expect(botao('Calcular o dente')).toBeTruthy() // de outra estrutura: nada muda
    const voltaram = dentes
    dentes = []
    await act(async () => { comum.mudar('recuperada', { chave: 'dente 11' }, null) })
    expect(document.querySelectorAll('[data-testid="axial"] [data-ponto-dente="mesial"]')).toHaveLength(1) // a que voltou nao tinha pontos: ficam os da tela
    dentes = voltaram
    await act(async () => { comum.mudar('recuperada', { chave: 'dente 11' }, null) })
    await waitFor(() => expect(botao('Ver em 3D')).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Calcular o dente' })).toBeNull()
    expect(document.querySelector('[data-testid="axial"] [data-ponto-dente="mesial"] circle')?.getAttribute('cx')).toBe(String(((mesial.coluna + 0.5) * 100) / b.exame.colunas))
  })

  it('os pontos guardados não chegaram: marca de novo, e o dente antigo sai', async () => {
    abrir()
    await denteProntoEFechado()
    let falhas = 1
    const t = await reabrir({ rotas: { 'GET /segmentacoes-pessoais/ficha/1/dentes-rapidos': (p) => (falhas-- > 0 ? { status: 500, corpo: { detail: 'erro' } } : guardados(p)) } })
    expect(pedido()).toContain('Ponto 1 de 6')
    for (const v of seis().map((p, i) => (i === 2 ? { ...p, coluna: p.coluna + 5 } : p))) await clicar(v)
    await waitFor(() => expect(t.feitos()).toEqual(['lote/desfazer', 'lote']))
    await waitFor(() => expect(noBanco()).toBe(ultimoEnvio.reduce((n, c) => n + lugares(c.mascara).length, 0)))
  })
})
