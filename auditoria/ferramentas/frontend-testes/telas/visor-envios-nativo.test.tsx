// @vitest-environment jsdom
//
// VISOR NATIVO DAS "IMAGENS ENVIADAS POR MIM"
// (frontend/src/components/envios/VisorEnviosNativo.tsx).
// Abre o visor nativo do Radix a partir do estudo do Orthanc (viewer_url),
// navega entre as selecionadas e, para tomografia (volume) ou sem estudo,
// oferece a ponte para o OHIF. O visor 2D em si e simulado.
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VisorEnviosNativo, { type ItemEnvioVisor } from '../../../../frontend/src/components/envios/VisorEnviosNativo'
import { montarTela } from './apoio/montar'

vi.mock('../../../../frontend/src/components/visualizador/VisualizadorNativo2D', () => ({
  default: ({ estudo }: { estudo: string }) => <div data-testid="nativo">nativo estudo {estudo}</div>,
}))

const url = (uid: string) => `http://ohif.teste/viewer?StudyInstanceUIDs=${uid}`
const ITENS: ItemEnvioVisor[] = [
  { id: 1, numero: 1, viewer_url: url('1.2.1'), tipo_radiografia: 'periapical' },
  { id: 2, numero: 2, viewer_url: url('1.2.2'), tipo_radiografia: 'periapical' },
  { id: 3, numero: 3, viewer_url: url('1.2.3'), tipo_radiografia: 'tomografia' },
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

  it('tomografia: oferece abrir no OHIF em vez do visor nativo 2D', async () => {
    const abrirJanela = vi.spyOn(window, 'open').mockImplementation(() => null)
    montarTela(<VisorEnviosNativo itens={ITENS} indiceInicial={2} onFechar={() => {}} />)
    expect(screen.queryByTestId('nativo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Abrir no OHIF' }))
    expect(abrirJanela).toHaveBeenCalledWith(url('1.2.3'), '_blank', 'noopener,noreferrer')
    abrirJanela.mockRestore()
  })

  it('o X fecha o visor', async () => {
    const usuario = userEvent.setup()
    const aoFechar = vi.fn()
    montarTela(<VisorEnviosNativo itens={ITENS} indiceInicial={0} onFechar={aoFechar} />)
    await usuario.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(aoFechar).toHaveBeenCalledOnce()
  })
})
