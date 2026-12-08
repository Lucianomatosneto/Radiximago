// @vitest-environment jsdom
//
// Dialogo "Salvar como" da tomografia/RM (item 12, 08/12/2026). Confere: as 4
// caixinhas; o volume axial (DICOM) fica desabilitado sem ficha; Salvar chama
// aoConfirmar com os tipos marcados, na ordem fixa; Cancelar fecha.
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SalvarComoTomografia from '../../../../frontend/src/components/estacao/SalvarComoTomografia'
import { montarTela } from './apoio/montar'

afterEach(cleanup)

describe('Salvar como (tomografia/RM)', () => {
  it('sem ficha: volume axial (DICOM) desabilitado; marca 2 tipos e salva na ordem fixa', async () => {
    const usuario = userEvent.setup()
    const aoConfirmar = vi.fn()
    montarTela(<SalvarComoTomografia aberto curationId={null} onFechar={vi.fn()} aoConfirmar={aoConfirmar} />)

    const volume = screen.getByRole('checkbox', { name: /Volume axial/ }) as HTMLInputElement
    expect(volume.disabled).toBe(true)

    await usuario.click(screen.getByRole('checkbox', { name: /Melhores momentos/ }))
    await usuario.click(screen.getByRole('checkbox', { name: /Imagem marcada/ }))
    await usuario.click(screen.getByRole('button', { name: 'Salvar' }))
    // ordem fixa: marcadas antes de momentos
    expect(aoConfirmar).toHaveBeenCalledWith(['marcadas', 'momentos'], false)
  })

  it('com ficha: volume axial habilitado; Salvar começa desabilitado até marcar algo', async () => {
    const usuario = userEvent.setup()
    const aoConfirmar = vi.fn()
    montarTela(<SalvarComoTomografia aberto curationId={7} onFechar={vi.fn()} aoConfirmar={aoConfirmar} />)
    const volume = screen.getByRole('checkbox', { name: /Volume axial/ }) as HTMLInputElement
    expect(volume.disabled).toBe(false)
    const salvar = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement
    expect(salvar.disabled).toBe(true)
    await usuario.click(volume)
    expect(salvar.disabled).toBe(false)
    await usuario.click(salvar)
    expect(aoConfirmar).toHaveBeenCalledWith(['volume_axial'], false)
  })

  it('só imprimir: sem marcar nenhum download, Salvar habilita e confirma (tipos vazios, imprimir=true)', async () => {
    const usuario = userEvent.setup()
    const aoConfirmar = vi.fn()
    montarTela(<SalvarComoTomografia aberto curationId={7} onFechar={vi.fn()} aoConfirmar={aoConfirmar} />)
    const salvar = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement
    expect(salvar.disabled).toBe(true)
    await usuario.click(screen.getByRole('checkbox', { name: /Imprimir a descrição da curadoria/ }))
    expect(salvar.disabled).toBe(false)
    await usuario.click(salvar)
    expect(aoConfirmar).toHaveBeenCalledWith([], true)
  })

  it('sem ficha: a caixinha de imprimir fica desabilitada', () => {
    montarTela(<SalvarComoTomografia aberto curationId={null} onFechar={vi.fn()} aoConfirmar={vi.fn()} />)
    const imp = screen.getByRole('checkbox', { name: /Imprimir a descrição da curadoria/ }) as HTMLInputElement
    expect(imp.disabled).toBe(true)
  })

  it('Cancelar fecha sem salvar', async () => {
    const usuario = userEvent.setup()
    const onFechar = vi.fn()
    const aoConfirmar = vi.fn()
    montarTela(<SalvarComoTomografia aberto curationId={7} onFechar={onFechar} aoConfirmar={aoConfirmar} />)
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onFechar).toHaveBeenCalled()
    expect(aoConfirmar).not.toHaveBeenCalled()
  })
})
