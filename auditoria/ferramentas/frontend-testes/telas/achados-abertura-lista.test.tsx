// @vitest-environment jsdom
//
// 16/12/2026: no layout com a ficha EMBAIXO da tela (oclusal/panorâmica/
// tomografia), a lista de achados precisa abrir PARA CIMA, senão sairia pela
// parte de baixo da tela. Aqui conferimos a direção pela classe do listbox.
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import PainelAchadosFicha from '../../../../frontend/src/components/curadoria/PainelAchadosFicha'
import { FORM_VAZIO, type FormularioFicha } from '../../../../frontend/src/components/curadoria/FichaCuradoriaForm'
import { montarTela, servidorFalso } from './apoio/montar'

const MARCACOES = [{ id: 'm1', tipo: 'circulo', x: 0.4, y: 0.5, raio: 0.1 }] as FormularioFicha['marcacoes']

function montar(abrirParaCima: boolean) {
  servidorFalso({ 'GET /vocabulario?com_nomes=true': { corpo: { termos: [] } } })
  montarTela(<PainelAchadosFicha form={{ ...FORM_VAZIO, marcacoes: MARCACOES }} onChange={() => undefined} abrirParaCima={abrirParaCima} />)
}

afterEach(() => cleanup())

describe('lista de achados: direção de abertura', () => {
  it('padrão: abre para baixo (top-full)', async () => {
    const usuario = userEvent.setup()
    montar(false)
    await usuario.click(screen.getByPlaceholderText(/achado da marcação 1/))
    const lista = screen.getByRole('listbox')
    expect(lista.className).toContain('top-full')
    expect(lista.className).not.toContain('bottom-full')
  })

  it('abrirParaCima (ficha embaixo da tela): abre para cima (bottom-full)', async () => {
    const usuario = userEvent.setup()
    montar(true)
    await usuario.click(screen.getByPlaceholderText(/achado da marcação 1/))
    const lista = screen.getByRole('listbox')
    expect(lista.className).toContain('bottom-full')
    expect(lista.className).not.toContain('top-full')
  })
})
