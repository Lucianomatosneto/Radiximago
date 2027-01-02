// @vitest-environment jsdom
//
// VISOR NATIVO DAS "IMAGENS ENVIADAS POR MIM"
// (frontend/src/components/envios/VisorEnviosNativo.tsx).
// Abre o visor do Radix pelo numero do estudo, tambem na tomografia, e navega
// entre as selecionadas. O visor em si e simulado.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VisorEnviosNativo, { type ItemEnvioVisor } from '../../../../frontend/src/components/envios/VisorEnviosNativo'
import { listarSeries } from '../../../../frontend/src/lib/estacao/dados'
import { montarTela } from './apoio/montar'

vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', () => ({
  default: ({ estudo }: { estudo: string }) => <div data-testid="nativo">nativo estudo {estudo}</div>,
}))

// o que o exame tem, como o servidor de imagens responde
const exame = vi.hoisted(() => ({ series: [] as { modalidade: string; cortes: number }[] }))
vi.mock('../../../../frontend/src/lib/estacao/dados', async (original) => ({
  ...(await original<object>()), listarSeries: vi.fn(async () => { if (!exame.series.length) throw new Error('falha-dicomweb'); return exame.series }),
}))

const ITENS: ItemEnvioVisor[] = [
  { id: 1, numero: 1, study_instance_uid: '1.2.1' },
  { id: 2, numero: 2, study_instance_uid: '1.2.2' },
  { id: 3, numero: 3, study_instance_uid: null },
]

afterEach(() => cleanup())

describe('VisorEnviosNativo', () => {
  it('abre a imagem 2D no visor nativo e navega entre as selecionadas', async () => {
    const usuario = userEvent.setup()
    montarTela(<VisorEnviosNativo itens={ITENS} indiceInicial={0} onFechar={() => {}} />)
    const dialogo = screen.getByRole('dialog', { name: 'Imagens enviadas' })
    expect(dialogo.textContent).toContain('1 de 3')
    expect(screen.getByTestId('nativo').textContent).toContain('1.2.1')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Próxima' }))
    expect(dialogo.textContent).toContain('2 de 3')
    expect(screen.getByTestId('nativo').textContent).toContain('1.2.2')
  })

  // RDX-312: exame com varios cortes ia para o OHIF; agora todos abrem aqui
  it('sem o numero do estudo: diz o motivo, sem botao que nao resolve', () => {
    montarTela(<VisorEnviosNativo itens={ITENS} indiceInicial={2} onFechar={() => {}} />)
    expect(screen.queryByTestId('nativo')).toBeNull()
    expect(screen.getByText('Esta imagem não tem o número do estudo e não pode ser aberta.')).toBeTruthy()
    expect(screen.queryByText(/OHIF/)).toBeNull()
  })

  // RDX-382: a tomografia enviada nao tinha caminho para a Estacao
  it('tomografia: leva a Estacao e avisa que esta sem ficha; radiografia, ou sem estudo, nao mostra', async () => {
    exame.series = [{ modalidade: 'CT', cortes: 1 }, { modalidade: 'CT', cortes: 10 }]
    const usuario = userEvent.setup()
    montarTela(<VisorEnviosNativo itens={[{ ...ITENS[0], em_volume: true }, ITENS[1], { ...ITENS[2], em_volume: true }]} onFechar={() => {}} />)
    const estacao = () => screen.queryByRole('link', { name: 'Estação de trabalho', description: 'A Estação abre sem a ficha: dá para ver e medir, mas não pintar.' })
    await waitFor(() => expect(estacao()).toBeTruthy())
    expect(estacao()!.getAttribute('href')).toBe('/estacao?estudo=1.2.1')
    for (let i = 0; i < 2; i++) {
      await usuario.click(screen.getByRole('button', { name: 'Próxima' }))
      expect(estacao()).toBeNull()
      expect(screen.queryByText(/sem a ficha/)).toBeNull()
    }
  })

  it.each([['9 cortes', [{ modalidade: 'CT', cortes: 9 }]], ['ultrassom', [{ modalidade: 'US', cortes: 80 }]], ['sem resposta', []]])('a Estacao nao montaria o volume (%s): sem botao', async (_caso, series) => {
    exame.series = series
    vi.mocked(listarSeries).mockClear()
    montarTela(<VisorEnviosNativo itens={[{ ...ITENS[0], em_volume: true }]} onFechar={() => {}} />)
    await waitFor(() => expect(listarSeries).toHaveBeenCalledWith('1.2.1'))
    await new Promise((ok) => setTimeout(ok, 20))
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText(/sem a ficha/)).toBeNull()
  })

  it('o X fecha o visor', async () => {
    const usuario = userEvent.setup()
    const aoFechar = vi.fn()
    montarTela(<VisorEnviosNativo itens={ITENS} indiceInicial={0} onFechar={aoFechar} />)
    await usuario.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(aoFechar).toHaveBeenCalledOnce()
  })
})
