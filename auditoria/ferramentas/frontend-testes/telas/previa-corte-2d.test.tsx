// @vitest-environment jsdom
//
// PREVIA DO CORTE (14/12/2026): enquanto o volume 3D baixa, a Estacao mostra o
// corte do MEIO como imagem 2D para o usuario ver mais rapido. Aqui a camada de
// dados (pilha2d) e o motor (motor2d) sao SIMULADOS: confere-se que a previa
// abre no corte do meio e que e desmontada (libera o motor) ao sair.
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const visorFake = { aplicarFerramenta: vi.fn(), girar: vi.fn(), destruir: vi.fn() }

vi.mock('../../../../frontend/src/lib/estacao/pilha2d', () => ({ carregarPilha2d: vi.fn() }))
vi.mock('../../../../frontend/src/lib/estacao/motor2d', () => ({ montarVisor2d: vi.fn() }))

import PreviaCorte2d from '../../../../frontend/src/components/estacao/PreviaCorte2d'
import { carregarPilha2d } from '../../../../frontend/src/lib/estacao/pilha2d'
import { montarVisor2d } from '../../../../frontend/src/lib/estacao/motor2d'
import { montarTela } from './apoio/montar'

const mPilha = carregarPilha2d as unknown as ReturnType<typeof vi.fn>
const mMontar = montarVisor2d as unknown as ReturnType<typeof vi.fn>

beforeEach(() => {
  mPilha.mockReset()
  mMontar.mockReset()
  visorFake.destruir.mockReset()
  mMontar.mockResolvedValue(visorFake)
})
afterEach(() => cleanup())

describe('PreviaCorte2d', () => {
  it('monta a previa no corte do meio (5 cortes -> indice 2)', async () => {
    mPilha.mockResolvedValue(['a', 'b', 'c', 'd', 'e'])
    montarTela(<PreviaCorte2d estudo="1.2.est" serie="1.2.serie" />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    expect(mPilha).toHaveBeenCalledWith('1.2.est', '1.2.serie')
    // 3o argumento = corte inicial = meio = floor(5/2) = 2
    expect(mMontar.mock.calls[0][2]).toBe(2)
    expect(screen.getByTestId('previa-corte-2d')).toBeTruthy()
  })

  it('libera o motor (destruir) ao desmontar', async () => {
    mPilha.mockResolvedValue(['a', 'b'])
    const { unmount } = montarTela(<PreviaCorte2d estudo="1.2.est" serie={null} />)
    await waitFor(() => expect(mMontar).toHaveBeenCalled())
    unmount()
    await waitFor(() => expect(visorFake.destruir).toHaveBeenCalled())
  })

  it('exame que abre em instantes (já na memória): a prévia nem pede a área de desenho (RDX-103)', async () => {
    mPilha.mockResolvedValue(['a', 'b'])
    const { unmount } = montarTela(<PreviaCorte2d estudo="1.2.est" serie="1.2.serie" />)
    await new Promise((ok) => setTimeout(ok, 100))
    unmount()
    await new Promise((ok) => setTimeout(ok, 350))
    expect(mMontar).not.toHaveBeenCalled()
  })

  it('se a serie falha ao carregar, nao mostra a previa (o MPR aparece normalmente)', async () => {
    mPilha.mockRejectedValue(new Error('rede'))
    montarTela(<PreviaCorte2d estudo="1.2.est" serie="1.2.serie" />)
    await waitFor(() => expect(screen.queryByTestId('previa-corte-2d')).toBeNull())
    expect(mMontar).not.toHaveBeenCalled()
  })
})
