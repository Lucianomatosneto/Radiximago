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
    // o que a voz escreve (juntarTexto)
    ['Cisto radicular', ''],
    ['Cisto radicular; Raiz curta', 'Raiz curta'],
    ['Raiz curta. Cisto radicular', 'Raiz curta.'],
    ['Raiz curta, Cisto radicular', 'Raiz curta,'],
    ['Raiz curta; Cisto radicular; Outra', 'Raiz curta; Outra'],
    ['Linha um.\n\nLinha dois.\n- item a;\n- item b; Cisto radicular', 'Linha um.\n\nLinha dois.\n- item a;\n- item b'],
    // o que e da pessoa fica, letra por letra
    ['Imagem sugestiva de cisto radicular no 36.', 'Imagem sugestiva de cisto radicular no 36.'],
    ['Cisto radicular? Avaliar com TC.', 'Cisto radicular? Avaliar com TC.'],
    ['Hipótese de dx. Cisto radicular. Rever', 'Hipótese de dx. Cisto radicular. Rever'],
    ['Não há: granuloma; cisto radicular; abscesso.', 'Não há: granuloma; cisto radicular; abscesso.'],
    ['Cisto radicular no 36; Cisto radicular', 'Cisto radicular no 36'],
    ['  Raiz curta \n Outra ', '  Raiz curta \n Outra '],
  ])('%j vira %j', (texto, resultado) => {
    expect(tirarNomeDoTexto(texto, 'Cisto radicular')).toBe(resultado)
  })

  it.each([
    ['Raiz curta; Lesão cl. II (grau 1); Outra', 'Lesão cl. II (grau 1)', 'Raiz curta; Outra'],
    ['Displasia sp. Outra', 'Displasia sp.', 'Outra'],
    ['Raiz curta; Displasia sp.', 'Displasia sp.', 'Raiz curta'],
  ])('nome com pontuacao: %j sem %j', (texto, nome, resultado) => {
    expect(tirarNomeDoTexto(texto, nome)).toBe(resultado)
  })

  it('termo que a tela ainda nao conhece (#id): sai so o termo, e o texto fica', async () => {
    servidorFalso({ 'GET /vocabulario?com_nomes=true': { corpo: { termos: [] } } })
    const mudou = vi.fn()
    montarTela(<PainelAchadosFicha form={{ ...FORM_VAZIO, termos: [7], achados_detalhe: 'Cisto radicular' }} onChange={mudou} />)
    fireEvent.click(await screen.findByRole('button', { name: /#7/ }))
    expect(mudou.mock.calls[0][0]).toMatchObject({ termos: [], achados_detalhe: 'Cisto radicular' })
  })
})
