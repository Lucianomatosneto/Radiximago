// @vitest-environment jsdom
// RDX-270: a voz grava o termo e o mesmo nome no texto livre; o x do termo so tirava o primeiro.
import { cleanup, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PainelAchadosFicha from '../../../../frontend/src/components/curadoria/PainelAchadosFicha'
import { FORM_VAZIO } from '../../../../frontend/src/components/curadoria/FichaCuradoriaForm'
import { tirarNomeDoTexto } from '../../../../frontend/src/lib/achadosFicha'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(() => cleanup())

describe('tirar um termo dos Achados', () => {
  it('tira tambem o texto livre igual, e so ele', async () => {
    servidorFalso({ 'GET /vocabulario?com_nomes=true': { corpo: { termos: [{ id: 7, termo: 'Cisto radicular', categoria: 'achado', sinonimos: [] }] } } })
    const mudou = vi.fn()
    montarTela(<PainelAchadosFicha form={{ ...FORM_VAZIO, termos: [7, 9], achados_detalhe: 'Raiz curta; Cisto radicular' }} onChange={mudou} />)
    fireEvent.click(await screen.findByRole('button', { name: /Cisto radicular/ }))
    await waitFor(() => expect(mudou).toHaveBeenCalled())
    expect(mudou.mock.calls[0][0]).toMatchObject({ termos: [9], achados_detalhe: 'Raiz curta' })
  })

  it.each([
    ['Cisto radicular', ''],
    ['cisto radicular.', ''],
    ['Cisto radicular; Raiz curta', 'Raiz curta'],
    ['Raiz curta. Cisto radicular', 'Raiz curta.'],
    ['Raiz curta; Cisto radicular; Outra', 'Raiz curta; Outra'],
    // escrito dentro de uma frase, e da pessoa: fica
    ['Imagem sugestiva de cisto radicular no 36.', 'Imagem sugestiva de cisto radicular no 36.'],
    ['Cárie, cisto radicular, raiz curta;', 'Cárie, cisto radicular, raiz curta;'],
    ['  Raiz curta \n Outra ', '  Raiz curta \n Outra '],
  ])('%j vira %j', (texto, resultado) => {
    expect(tirarNomeDoTexto(texto, 'Cisto Radicular')).toBe(resultado)
  })
})
