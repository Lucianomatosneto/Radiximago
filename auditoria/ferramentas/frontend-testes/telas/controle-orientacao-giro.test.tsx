// @vitest-environment jsdom
// RDX-272: girar e sair da imagem em menos de 0,6 s (a pausa que junta os cliques) perdia o giro sem aviso.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControleOrientacao, { type AcoesDoGiro } from '../../../../frontend/src/components/curadoria/ControleOrientacao'
import pt from '../../../../frontend/messages/pt.json'

const pedidos: { url: string; graus: number }[] = []
let responder: () => Promise<{ ok: boolean; json: () => Promise<unknown> }>
const avisar = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  pedidos.length = 0
  avisar.mockReset()
  responder = async () => ({ ok: true, json: async () => ({}) })
  vi.stubGlobal('alert', avisar)
  vi.stubGlobal('fetch', vi.fn((url: string, i: RequestInit) => { pedidos.push({ url, graus: JSON.parse(String(i.body)).graus }); return responder() }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

function montar() {
  const acoes = createRef<AcoesDoGiro>()
  const naTela = vi.fn(() => true)
  const girou = vi.fn()
  const tela = render(
    <NextIntlClientProvider locale="pt" messages={pt}>
      <ControleOrientacao orthancReferenceId={301} dentes={[]} tipoRadiografia="periapical" giroAtual={0} onGirarNaTela={naTela} onGirou={girou} acoesRef={acoes} />
    </NextIntlClientProvider>,
  )
  return { ...tela, acoes, naTela, girou }
}
const direita = () => fireEvent.click(screen.getByRole('button', { name: 'Girar 90° no sentido horário' }))
const passar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe('giro ainda nao gravado', () => {
  it('cliques seguidos continuam virando um pedido so, depois da pausa', async () => {
    const { girou } = montar()
    direita(); direita()
    await passar(500)
    expect(pedidos).toHaveLength(0)
    await passar(200)
    expect(pedidos.map((p) => p.graus)).toEqual([180])
    expect(girou).toHaveBeenCalledWith(180, true)
  })

  it('com uma pergunta aberta por cima, a tecla R nao gira a imagem de tras (RDX-261)', async () => {
    montar()
    const pergunta = document.createElement('div')
    pergunta.setAttribute('role', 'alertdialog')
    pergunta.setAttribute('aria-modal', 'true')
    document.body.append(pergunta)
    fireEvent.keyDown(window, { key: 'r' })
    await passar(2000)
    expect(pedidos).toHaveLength(0)
    pergunta.remove()
    fireEvent.keyDown(window, { key: 'r' })
    await passar(2000)
    expect(pedidos.map((p) => p.graus)).toEqual([90])
  })

  it('o controle sai da tela antes da pausa: o giro e gravado assim mesmo, uma vez so', async () => {
    const { unmount } = montar()
    direita()
    unmount()
    await passar(2000)
    expect(pedidos).toHaveLength(1)
    expect(pedidos[0].url).toMatch(/\/curation\/imagem\/301\/girar$/)
    expect(avisar).not.toHaveBeenCalled()
  })

  it('e, se o servidor recusar depois de ele sair, a pessoa e avisada', async () => {
    responder = async () => ({ ok: false, json: async () => ({}) })
    const { unmount } = montar()
    direita()
    unmount()
    await passar(2000)
    expect(avisar).toHaveBeenCalledWith('Não foi possível girar a imagem. Tente de novo.')
  })

  it('sair sem giro nenhum nao grava nada', async () => {
    const { unmount } = montar()
    unmount()
    await passar(2000)
    expect(pedidos).toHaveLength(0)
  })

  it('a tela pode mandar gravar ja, e sabe quando terminou', async () => {
    const { acoes } = montar()
    expect(acoes.current!.pendente()).toBe(false)
    direita()
    expect(acoes.current!.pendente()).toBe(true)
    let resultado: boolean | undefined
    await act(async () => { resultado = await acoes.current!.gravar() })
    expect([resultado, acoes.current!.pendente(), pedidos.length]).toEqual([true, false, 1])
    await passar(2000)
    expect(pedidos).toHaveLength(1)
  })

  it('servidor fora do ar: devolve false e a imagem volta na tela', async () => {
    responder = async () => { throw new Error('rede') }
    const { acoes, naTela } = montar()
    direita()
    let resultado: boolean | undefined
    await act(async () => { resultado = await acoes.current!.gravar() })
    expect(resultado).toBe(false)
    expect(naTela).toHaveBeenLastCalledWith(270)
    expect(acoes.current!.pendente()).toBe(false)
  })

  it('clique durante a gravacao: vai em seguida, e quem espera so segue depois dos dois', async () => {
    const soltar: (() => void)[] = []
    responder = () => new Promise((ok) => soltar.push(() => ok({ ok: true, json: async () => ({}) })))
    const { acoes } = montar()
    direita()
    await passar(700)
    direita()
    let pronto = false
    void acoes.current!.gravar().then(() => { pronto = true })
    await act(async () => soltar[0]())
    expect([pedidos.length, pronto]).toEqual([2, false])
    await act(async () => soltar[1]())
    expect(pronto).toBe(true)
  })
})
