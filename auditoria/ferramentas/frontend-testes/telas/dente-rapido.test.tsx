// @vitest-environment jsdom
//
// DENTE RAPIDO nas telas (RDX-178): frontend/src/components/estacao/useDenteRapido.tsx.
// A tela pede um ponto de cada vez; no ultimo, calcula, grava e abre o 3D. Arrastar ou
// acrescentar um ponto refaz; um Ctrl+Z desfaz tudo.
//
// A conta e a REAL, na boca sintetica. SIMULADO: o motor de imagem (so entrega os voxels), a
// janela 3D e o PNG da mascara (vira "m" + quantos pontos). O clique de verdade nos quadros
// esta em estacao-real/dente-rapido.spec.ts.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { useDenteRapido } from '../../../../frontend/src/components/estacao/useDenteRapido'
import type { Cena, Plano2d } from '../../../../frontend/src/lib/estacao/cena'
import type { Voxel } from '../../../../frontend/src/lib/denteRapido'
import { useComumDaPintura, type Comum, type DenteRapido } from '../../../../frontend/src/lib/pinturaNoQuadro'
import { lugarNoPlano, type Caixa3d } from '../../../../frontend/src/lib/sementes3d'
import { boca, type Boca } from '../vitest/apoio-dentes-rapidos'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

vi.mock('../../../../frontend/src/components/segmentacao/Estrutura3d', () => ({
  default: ({ nome, onFechar }: { nome: string; onFechar: () => void }) => <div role="dialog" aria-label={`3D de ${nome}`}><button type="button" onClick={onFechar}>fechar 3D</button></div>,
}))
vi.mock('../../../../frontend/src/lib/mascaraPng', () => ({ codificar: (m: Uint8Array) => `m${m.reduce((s, v) => s + v, 0)}`, decodificarOuNulo: async () => null }))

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
function Bancada({ nome, numero, comLinha }: { nome: string; numero: number | null; comLinha: boolean }) {
  comum = useComumDaPintura()
  dente = useDenteRapido({ cena: () => cena, curationId: 1, comum })
  const { mudar } = comum
  useEffect(() => {
    mudar('ferramenta', 'dente', 'pincel')
    mudar('estrutura', { nome, dente: numero, cor: '#56b4e9' }, null)
    mudar('escudos', comLinha ? [{ ...b.tubo, nome, ligada: true, atualizado_em: null }] : [], [])
  }, [nome, numero, comLinha, mudar])
  return (
    <>
      <div data-testid="painel">{dente.controles}{dente.resultado}</div>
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

let gravadas = 0
const aceita: Rota = (p) => { gravadas += 1; return { corpo: { itens: (p.corpo as { cortes: unknown[] }).cortes.map((_, i) => ({ id: gravadas * 1000 + i, versao: 'v1', anterior: null })) } } }
function abrir({ nome = 'Dente 11', numero = 11 as number | null, comLinha = true, rotas = {} as Record<string, Rota> } = {}) {
  const s = servidorFalso({ 'GET /segmentacoes-pessoais/ficha/1': { corpo: { itens: [] } }, 'POST /segmentacoes-pessoais/ficha/1/lote': aceita, 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': { corpo: { desfeitos: 9 } }, ...rotas })
  const tela = montarTela(<Bancada nome={nome} numero={numero} comLinha={comLinha} />)
  return { ...s, tela, feitos: () => s.alteracoes().map((p) => p.caminho.replace('/segmentacoes-pessoais/ficha/1/', '')) }
}
const janela = () => screen.queryByRole('dialog', { name: /^3D de/ })
async function denteProntoEFechado() {
  for (const v of seis()) await clicar(v)
  await waitFor(() => expect(janela()).toBeTruthy())
  fireEvent.click(botao('fechar 3D'))
}

beforeEach(() => { b = incisivo; gravadas = 0; irParaCorte.mockClear(); vista = { axial: 0, sagital: 0, coronal: 0 } })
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
    expect(cortes.reduce((t, c) => t + Number(c.mascara.slice(1)), 0) / b.voxels).toBeGreaterThan(0.95)
    expect(screen.getByText(/“Dente 11” gravada em \d+ cortes/)).toBeTruthy()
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
    expect((s.alteracoes()[1].corpo as { itens: { id: number }[] }).itens[0].id).toBe(1000) // a primeira gravacao
    expect(janela()).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver em 3D' }))
    expect(janela()).toBeTruthy()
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

  it('um Ctrl+Z tira a gravação inteira; os pontos ficam, e o próximo tira o último ponto', async () => {
    const s = abrir()
    await denteProntoEFechado()
    await act(async () => { expect(dente.voltar()).toBe(true) })
    await waitFor(() => expect(screen.getByText('“Dente 11” voltou ao que era antes.')).toBeTruthy())
    expect(s.feitos()).toEqual(['lote', 'lote/desfazer'])
    expect(botao('Calcular o dente').disabled).toBe(false)
    await act(async () => { expect(dente.voltar()).toBe(true) })
    expect(pedido()).toMatch(/Ponto 6 de 6/)
    for (let i = 0; i < 5; i++) await act(async () => { expect(dente.voltar()).toBe(true) })
    expect(dente.voltar()).toBe(false) // nada mais: o Ctrl+Z volta a ser da pintura
    expect(s.feitos()).toHaveLength(2)
  })

  it('a pessoa pintou por cima depois: refazer é recusado, e nada é gravado', async () => {
    const s = abrir({ rotas: { 'POST /segmentacoes-pessoais/ficha/1/lote/desfazer': { status: 409, corpo: { detail: 'A pintura mudou depois.' } } } })
    await denteProntoEFechado()
    const m = b.marcas.mesial
    await arrastar(m, { ...m, coluna: m.coluna + 2 })
    expect(await screen.findByText('A pintura mudou depois.')).toBeTruthy()
    expect(s.feitos()).toEqual(['lote', 'lote/desfazer'])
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
    expect(botao(/^Desfazer “Dente 11”/)).toBeTruthy() // o botao diz de quem e
  })

  it('mudou a linha escudo: o dente era o da linha anterior, e a tela oferece calcular de novo', async () => {
    const s = abrir()
    await denteProntoEFechado()
    await act(async () => { comum.mudar('escudos', (l) => l.map((e) => ({ ...e, corte_final: e.corte_final - 1 })), []) })
    fireEvent.click(botao('Calcular o dente'))
    await waitFor(() => expect(s.feitos()).toEqual(['lote', 'lote/desfazer', 'lote']))
  })
})
