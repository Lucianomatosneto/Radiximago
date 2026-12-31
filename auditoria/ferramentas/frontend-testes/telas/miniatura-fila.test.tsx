// @vitest-environment jsdom
//
// MINIATURA DAS IMAGENS SEM FICHA (frontend/src/components/MiniaturaFila.tsx), RDX-303:
// a que saiu da tela para de baixar, senao a lista do grupo novo espera por ela.
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MiniaturaFila from '../../../../frontend/src/components/MiniaturaFila'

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
