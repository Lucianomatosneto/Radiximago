// @vitest-environment jsdom
//
// MINIATURA DAS IMAGENS SEM FICHA (frontend/src/components/MiniaturaFila.tsx), RDX-303:
// a que saiu da tela para de baixar, senao a lista do grupo novo espera por ela.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MiniaturaFila from '../../../../frontend/src/components/MiniaturaFila'
import { useMiniaturasGuardadas } from '../../../../frontend/src/lib/miniaturasGuardadas'

const pedidos: { url: string; sinal?: AbortSignal | null }[] = []
beforeEach(() => {
  pedidos.length = 0
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private avisar: (e: { isIntersecting: boolean }[]) => void) {}
    observe() { this.avisar([{ isIntersecting: true }]) }
    disconnect() {}
  })
  vi.stubGlobal('fetch', vi.fn((url: string, opcoes?: RequestInit) => {
    pedidos.push({ url, sinal: opcoes?.signal })
    return new Promise<Response>(() => {}) // ainda baixando
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('miniatura da fila', () => {
  it('sai da tela no meio do download: o download para', async () => {
    const { unmount } = render(<MiniaturaFila orthancReferenceId={11} alt="Imagem 11" />)
    await waitFor(() => expect(pedidos).toHaveLength(1))
    expect(pedidos[0].sinal?.aborted).toBe(false)
    unmount()
    expect(pedidos[0].sinal?.aborted).toBe(true)
  })

  it('pede a versao leve so quando a tela diz', async () => {
    render(<><MiniaturaFila orthancReferenceId={11} alt="" tamanho="ampliada" /><MiniaturaFila orthancReferenceId={12} alt="" /></>)
    await waitFor(() => expect(pedidos).toHaveLength(2))
    expect(pedidos.map((p) => p.url.replace(/^.*\/curation/, ''))).toEqual(['/11/preview?tamanho=ampliada', '/12/preview'])
  })
})

// RDX-380: a rede de seguranca de 4 s baixava todas, tambem as que estavam longe da tela
describe('miniatura longe da area visivel', () => {
  afterEach(() => vi.useRealTimers())
  it.each([['avisou que esta longe', [false], 0], ['nunca avisou: aba em segundo plano', [], 1]])('o navegador %s: pedidos depois de 5 s', async (_caso, avisos, pedidosDepois) => {
    vi.useFakeTimers()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private avisar: (e: { isIntersecting: boolean }[]) => void) {}
      observe() { avisos.forEach((isIntersecting) => this.avisar([{ isIntersecting }])) }
      disconnect() {}
    })
    render(<MiniaturaFila orthancReferenceId={11} alt="" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(pedidos).toHaveLength(pedidosDepois)
  })
})

// RDX-316: voltar a um grupo ja visto pedia todas as miniaturas outra vez
describe('miniaturas guardadas enquanto a pagina esta aberta', () => {
  const soltas: string[] = []
  beforeEach(() => {
    soltas.length = 0
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:${++n}`)
    URL.revokeObjectURL = vi.fn((url: string) => { soltas.push(url) })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { pedidos.push({ url }); return { ok: true, blob: async () => new Blob(['x']) } }))
  })
  function Pagina({ grupo }: { grupo: number[] }) {
    const guardadas = useMiniaturasGuardadas()
    return <>{grupo.map((id) => <MiniaturaFila key={id} orthancReferenceId={id} alt={`Imagem ${id}`} tamanho="ampliada" guardadas={guardadas} />)}</>
  }
  const imagem = (id: number) => screen.findByRole('img', { name: `Imagem ${id}` })

  it('a que volta a tela aparece na hora, sem novo pedido; ao sair da pagina, todas sao soltas', async () => {
    const { rerender, unmount } = render(<Pagina grupo={[11, 12]} />)
    const url = (await imagem(11) as HTMLImageElement).src
    await imagem(12)
    rerender(<Pagina grupo={[21]} />)
    await imagem(21)
    expect(soltas).toEqual([])
    rerender(<Pagina grupo={[11, 12]} />)
    expect((screen.getByRole('img', { name: 'Imagem 11' }) as HTMLImageElement).src).toBe(url) // ja no primeiro desenho
    await new Promise((ok) => setTimeout(ok, 20))
    expect(pedidos).toHaveLength(3)
    unmount()
    expect(soltas.sort()).toEqual(['blob:1', 'blob:2', 'blob:3'])
  })

  it('a que falhou nao fica guardada: e pedida de novo', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { pedidos.push({ url }); return new Response(null, { status: 502 }) }))
    const { rerender } = render(<Pagina grupo={[11]} />)
    await waitFor(() => expect(pedidos).toHaveLength(1))
    rerender(<Pagina grupo={[21]} />)
    rerender(<Pagina grupo={[11]} />)
    await waitFor(() => expect(pedidos).toHaveLength(3))
  })

  it('sem guardar (as outras telas): a imagem e solta ao sair', async () => {
    const { unmount } = render(<MiniaturaFila orthancReferenceId={11} alt="Imagem 11" />)
    await imagem(11)
    unmount()
    expect(soltas).toEqual(['blob:1'])
  })
})
