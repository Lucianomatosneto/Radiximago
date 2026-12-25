// @vitest-environment jsdom
//
// N1-03 na CURADORIA (22/12/2026): ao trocar de plano, a imagem anterior nao
// fica na tela com o rotulo do plano novo (quem marcasse nesse intervalo
// marcaria no corte errado). Aqui com o MarcadorAchado de verdade.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import MarcadorTomografia from '../../../../frontend/src/components/curadoria/MarcadorTomografia'
import { montarTela } from './apoio/montar'

const GEOMETRIA = { cortes: 20, linhas: 40, colunas: 50, espacamento_mm: [0.3, 0.3, 0.3], altura_mm: 6, limites: { espessura_mm: [0.5, 40], intervalo_mm: [0.2, 10], largura_mm: [5, 80] } }
const ImagemOriginal = globalThis.Image
let pedidos: { url: string; responder: (ok: boolean) => void }[] = []

beforeEach(() => {
  pedidos = []
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (url.includes('/geometria')) return Promise.resolve(new Response(JSON.stringify(GEOMETRIA), { status: 200 }))
    return new Promise<Response>((ok) => pedidos.push({ url, responder: (certo) => ok({ ok: certo, blob: async () => new Blob(['x']) } as Response) }))
  }))
  URL.createObjectURL = vi.fn(() => 'blob:corte')
  URL.revokeObjectURL = vi.fn()
  // o jsdom nao decodifica imagem: esta avisa que carregou
  vi.stubGlobal('Image', class {
    onload: (() => void) | null = null
    naturalWidth = 50
    naturalHeight = 40
    set src(_: string) { queueMicrotask(() => this.onload?.()) }
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); globalThis.Image = ImagemOriginal })

const ultimo = () => pedidos.filter((p) => p.url.includes('/plano.png')).at(-1)!
const imagem = () => document.querySelector('img[src="blob:corte"]')
const escondida = () => imagem()?.closest('.invisible') !== null

it('trocar de plano esconde a imagem anterior ate a nova chegar; uma falha nao trava os cortes seguintes', async () => {
  montarTela(<MarcadorTomografia orthancReferenceId={55} marcacoes={[]} onMarcar={vi.fn()} />)
  await waitFor(() => expect(ultimo()?.url).toContain('plano=axial'))
  await act(async () => ultimo().responder(true))
  await waitFor(() => expect(imagem()).toBeTruthy())
  expect(escondida()).toBe(false)

  fireEvent.click(screen.getByRole('button', { name: 'Coronal' }))
  expect(screen.getByText('Carregando Coronal…')).toBeTruthy()
  expect(escondida()).toBe(true)
  await act(async () => ultimo().responder(true))
  await waitFor(() => expect(escondida()).toBe(false))
  expect(screen.queryByText('Carregando Coronal…')).toBeNull()

  // um corte falha; o seguinte aparece normalmente
  fireEvent.click(screen.getByRole('button', { name: 'Sagital' }))
  await act(async () => ultimo().responder(false))
  await waitFor(() => expect(imagem()).toBeNull())
  expect(screen.queryByText(/^Carregando/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Axial' }))
  await act(async () => ultimo().responder(true))
  await waitFor(() => expect(imagem()).toBeTruthy())
  expect(escondida()).toBe(false)
})

// N2-07 (RDX-031): o ponto do exame acompanha a troca de plano e a outra tela
const corteAberto = (n: number, total: number) => screen.findByText(`Corte ${n} de ${total}`)
const comSerie = () => {
  const antes = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('/geometria')
    ? Promise.resolve(new Response(JSON.stringify({ ...GEOMETRIA, serie_uid: '1.2.3.1' }), { status: 200 }))
    : antes(url))))
}

it('trocar de plano continua no mesmo ponto, e nao volta ao corte do meio', async () => {
  montarTela(<MarcadorTomografia orthancReferenceId={55} marcacoes={[]} onMarcar={vi.fn()} />)
  await corteAberto(11, 20)
  const barra = () => screen.getByRole('slider', { name: 'Corte' })
  fireEvent.change(barra(), { target: { value: '3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sagital' }))
  await corteAberto(26, 50)
  fireEvent.change(barra(), { target: { value: '7' } })
  fireEvent.click(screen.getByRole('button', { name: 'Axial' }))
  await corteAberto(4, 20)
  fireEvent.click(screen.getByRole('button', { name: 'Sagital' }))
  await corteAberto(8, 50)
})

it('abre no ponto da outra tela e avisa onde parou; ponto fora do exame para no ultimo corte', async () => {
  comSerie()
  const avisar = vi.fn()
  montarTela(<MarcadorTomografia orthancReferenceId={55} posicaoInicial={{ serie: '1.2.3.1', cursor: { coluna: 5, linha: 999, corte: 2 } }} aoMudarPosicao={avisar} />)
  await corteAberto(3, 20)
  // o aviso sai logo depois do desenho: em maquina lenta, o texto aparece antes dele
  await waitFor(() => expect(avisar).toHaveBeenLastCalledWith({ serie: '1.2.3.1', cursor: { coluna: 5, linha: 39, corte: 2 } }))
  fireEvent.click(screen.getByRole('button', { name: 'Coronal' }))
  await corteAberto(40, 40)
  fireEvent.change(screen.getByRole('slider', { name: 'Corte' }), { target: { value: '10' } })
  await waitFor(() => expect(avisar).toHaveBeenLastCalledWith({ serie: '1.2.3.1', cursor: { coluna: 5, linha: 10, corte: 2 } }))
})

it('ponto de outra serie nao vale: abre no meio', async () => {
  comSerie()
  montarTela(<MarcadorTomografia orthancReferenceId={55} posicaoInicial={{ serie: 'outra', cursor: { coluna: 5, linha: 6, corte: 2 } }} />)
  await corteAberto(11, 20)
})
