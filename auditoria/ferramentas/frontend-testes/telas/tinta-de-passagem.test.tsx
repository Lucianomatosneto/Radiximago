// @vitest-environment jsdom
//
// RDX-216: enquanto os cortes passam, o quadro mostra a tinta e a linha escudo que a tela ja conhece do corte
// aberto, ou diz que esta carregando. O tempo e a imagem de verdade estao em estacao-real/tinta-na-troca.spec.ts.
import { act, cleanup, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TintaDePassagem from '../../../../frontend/src/components/segmentacao/TintaDePassagem'
import AvisoDaTinta from '../../../../frontend/src/components/segmentacao/AvisoDaTinta'
import { useComumDaPintura, type Comum, type ValoresComuns } from '../../../../frontend/src/lib/pinturaNoQuadro'
import { avisarLoteGravado, contadorDeCriadas, contadorDeSalvas, salvarPintura } from '../../../../frontend/src/lib/pinturaPendente'
import type { Encaixe } from '../../../../frontend/src/lib/estacao/cena'
import type { Escudo, Segmentacao } from '../../../../frontend/src/lib/segmentacoes'
import { montarTela } from './apoio/montar'

const NO_LUGAR: Encaixe = { origem: [10, 20], x: [200, 0], y: [0, 100] }
const pintura = (corte: number, mais: Partial<Segmentacao> = {}) => ({ id: corte, curation_id: 1, nome: 'Dente 11', dente: 11, cor: '#e69f00', largura: 100, altura: 50, mascara: `data:m${corte}`, atualizado_em: null, plano: 'axial', corte, pixels: 9, ...mais }) as Segmentacao
const LINHA = { nome: 'dente 11', pontos: [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9]], corte_inicial: 3, corte_final: 8, cortes: 20, linhas: 50, colunas: 100, ligada: true } as unknown as Escudo

let mudar: (v: { corte?: number; encaixe?: Encaixe | null }) => void
let comum: Comum
const desde = { current: null as number | null }
const DONO = { usuario: 7, ficha: 1, camada: 'pessoal' as const }
function Quadro({ valores, comSecoes }: { valores: Partial<ValoresComuns>; comSecoes: boolean }) {
  const base = useComumDaPintura()
  const [v, setV] = useState<{ corte: number; encaixe: Encaixe | null }>({ corte: 5, encaixe: NO_LUGAR })
  mudar = (n) => act(() => setV((a) => ({ ...a, ...n })))
  comum = { ...base, valores }
  base.tamanhos.set('axial', { largura: 100, altura: 50 })
  if (base.listaDe.gravacoes === -1) Object.assign(base.listaDe, { gravacoes: contadorDeCriadas(), salvas: contadorDeSalvas(), dono: DONO })
  return <TintaDePassagem curationId={1} plano="axial" corte={v.corte} encaixe={v.encaixe} comum={comum} comSecoes={comSecoes} semTintaDesde={desde} />
}
const montar = (valores: Partial<ValoresComuns> = {}, comSecoes = true) => montarTela(<Quadro comSecoes={comSecoes} valores={{ todasTc: [pintura(5), pintura(6)], escudos: [LINHA], estrutura: { nome: 'Dente 11', dente: 11, cor: '#e69f00' }, ...valores }} />)
const mascaras = () => [...document.querySelectorAll<HTMLElement>('[data-previa-da-tinta]')].map((e) => e.style.maskImage || e.style.webkitMaskImage)
const linha = () => document.querySelector('[data-linha-escudo] polygon')
const aviso = () => screen.queryByText('Carregando a pintura…')
const passar = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

describe('a tinta enquanto os cortes passam', () => {
  beforeEach(() => { vi.useFakeTimers(); desde.current = null })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('troca com o corte, no lugar da imagem, com a linha só onde ela vale', () => {
    montar()
    expect(mascaras()).toEqual([expect.stringContaining('data:m5')])
    expect((document.querySelector('[data-tinta-de-passagem] .origin-top-left') as HTMLElement).style.transform).toBe('matrix(2, 0, 0, 2, 10, 20)')
    expect(linha()).toBeTruthy()
    mudar({ corte: 6 })
    expect(mascaras()).toEqual([expect.stringContaining('data:m6')])
    mudar({ corte: 9 })
    expect(mascaras()).toEqual([])
    expect(linha()).toBeNull()
  })

  it('avisa 300 ms depois de a tinta faltar, e não recomeça a cada corte; com tinta, o aviso sai', () => {
    montar()
    passar(1000)
    expect(aviso()).toBeNull()
    for (const corte of [9, 10, 11]) { mudar({ corte }); passar(90) }
    expect(aviso()).toBeNull()
    mudar({ corte: 12 })
    passar(60)
    expect(aviso()).toBeTruthy()
    mudar({ corte: 5 })
    expect(aviso()).toBeNull()
    mudar({ corte: 9 })
    passar(250)
    expect(aviso()).toBeNull() // outra espera, outra conta
  })

  it('o pintor que abre no meio da espera continua a mesma conta', () => {
    desde.current = performance.now()
    passar(280)
    montarTela(<AvisoDaTinta falta desde={desde} texto="espera" />)
    expect(screen.queryByText('espera')).toBeNull()
    passar(30)
    expect(screen.queryByText('espera')).toBeTruthy()
  })

  it('gravação em lote depois da lista: não mostra a tinta de antes, e avisa', () => {
    montar()
    act(() => { avisarLoteGravado({ ficha: 1, camada: 'pessoal' }, true, 'dente') })
    mudar({ corte: 6 })
    passar(310)
    expect(mascaras()).toEqual([])
    expect(aviso()).toBeTruthy()
  })

  it('traço salvo depois da lista, sem passar por ela (o reenvio automático): mostra o desenho novo', async () => {
    montar()
    await act(async () => { await salvarPintura({ ...DONO, id: 6 }, 'data:novo', { confirmada: null, versao: null }, async () => pintura(6, { mascara: 'data:novo' })) })
    mudar({ corte: 6 })
    expect(mascaras()).toEqual([expect.stringContaining('data:novo')])
  })

  it('sem as seções, corte que a lista mostra sem pintura não faz avisar', () => {
    montar({}, false)
    mudar({ corte: 9 })
    passar(400)
    expect(aviso()).toBeNull()
  })

  it('estrutura escondida não aparece nem faz avisar; de outro plano ou apagada no corte, também não aparece', () => {
    const { unmount } = montar({ ocultas: ['dente 11'] })
    passar(400)
    expect([mascaras(), aviso()]).toEqual([[], null])
    unmount()
    montar({ todasTc: [pintura(5, { plano: 'sagital' }), pintura(5, { pixels: 0 })] })
    expect(mascaras()).toEqual([])
  })

  it('com as linhas giradas não mostra nada, nem diz que está carregando', () => {
    montar()
    mudar({ encaixe: null })
    passar(400)
    expect([mascaras(), linha(), aviso()]).toEqual([[], null, null])
  })

  it('no Contorno, a pintura cheia não aparece no lugar da borda', () => {
    montar({ contorno: true })
    expect(mascaras()).toEqual([])
  })
})
