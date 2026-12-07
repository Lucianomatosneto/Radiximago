// @vitest-environment jsdom
//
// "?" DA MARCACAO COM A FICHA DO ACHADO (29/11/2026 - pedido do Luciano):
// marcou carie -> o "?" mostra imagem ilustrativa (com aviso), nome,
// definicao em portugues e "Principais achados radiograficos", junto com a
// anatomia do dente. Sem ficha aprovada: fica a definicao do Vocabulario.
import { act, cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TextoDefinicao, useDefinicaoAchado } from '../../../../frontend/src/components/visualizador/DefinicaoAchado'
import { montarTela, servidorFalso, type Rota } from './apoio/montar'

const FICHA = {
  codigo: 'carie_dentina', origem: 'carie', nome: 'Cárie Dental', imagem: 'carie',
  definicao: 'Doença crônica, multifatorial.', achados_radiograficos: ['Radiolucidez oclusal.', 'Perda de continuidade do esmalte.'],
  fonte: 'Material do responsável',
}

let alternarRef: ReturnType<typeof useDefinicaoAchado>['alternar'] = async () => {}
function Tela() {
  const { abertas, alternar } = useDefinicaoAchado()
  alternarRef = alternar
  const r = abertas.m1
  return r ? <TextoDefinicao achado="Cárie" resultado={r} /> : null
}

async function abrir(rotas: Record<string, Rota>) {
  const servidor = servidorFalso(rotas)
  montarTela(<Tela />)
  await act(async () => alternarRef('m1', 'Cárie', [16], 'Cárie em dentina'))
  return servidor
}
afterEach(() => cleanup())

describe('ficha do achado no "?"', () => {
  it('com ficha: imagem com aviso, nome, definicao e principais achados; pede pelo nome especifico', async () => {
    const servidor = await abrir({
      'GET /descritores/ficha?texto=C%C3%A1rie%20em%20dentina': { corpo: FICHA },
      'GET /vocabulario/definicao?texto=C%C3%A1rie%20em%20dentina&idioma=pt': { status: 404 },
      'GET /vocabulario/definicao?texto=C%C3%A1rie&idioma=pt': { corpo: { termo: 'Cárie Dentária', definicao: 'Localized destruction…', fonte: 'MeSH' } },
      'GET /anatomia/dentes/16': { corpo: { dente: 16, descricao: null, fonte: null, tem_imagem: true } },
    })
    expect(await screen.findByText('Cárie Dental')).toBeTruthy()
    expect(screen.getByText('Doença crônica, multifatorial.')).toBeTruthy()
    expect(screen.getByText('Principais achados radiográficos')).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Radiolucidez oclusal.', 'Perda de continuidade do esmalte.'])
    const img = screen.getByRole('img', { name: 'Ilustração do achado: Cárie Dental' })
    expect(img.getAttribute('src')).toBe('http://api.teste/descritores/imagem/carie')
    expect(screen.getAllByText('Ilustração didática — não é um exame real.').length).toBe(2) // dente + achado
    expect(screen.queryByText('Localized destruction…')).toBeNull() // a ficha em portugues substitui a do MeSH
    expect(servidor.pedidos.some((p) => p.caminho.startsWith('/descritores/ficha'))).toBe(true)
  })

  it('sem ficha aprovada: mostra a definicao do Vocabulario, como antes', async () => {
    await abrir({
      'GET /descritores/ficha?texto=C%C3%A1rie%20em%20dentina': { status: 404 },
      'GET /descritores/ficha?texto=C%C3%A1rie': { status: 404 },
      'GET /vocabulario/definicao?texto=C%C3%A1rie%20em%20dentina&idioma=pt': { status: 404 },
      'GET /vocabulario/definicao?texto=C%C3%A1rie&idioma=pt': { corpo: { termo: 'Cárie', definicao: 'Definição do vocabulário.', fonte: 'Fonte X' } },
      'GET /anatomia/dentes/16': { corpo: { dente: 16, descricao: null, fonte: null, tem_imagem: false } },
    })
    expect(await screen.findByText('Definição do vocabulário.')).toBeTruthy()
    expect(screen.queryByText('Principais achados radiográficos')).toBeNull()
  })
})
