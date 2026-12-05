// @vitest-environment jsdom
//
// CABECALHO PADRAO DAS TELAS (05/12/2026, Documento Mestre 11):
// frontend/src/components/layout/CabecalhoTela.tsx - icone da secao (o mesmo
// do menu), titulo com destaque, subtitulo, acoes e o que vem abaixo (abas).
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Star } from '../../../../frontend/node_modules/lucide-react'
import CabecalhoTela from '../../../../frontend/src/components/layout/CabecalhoTela'
import { montarTela } from './apoio/montar'

afterEach(() => cleanup())

describe('cabecalho das telas', () => {
  it('titulo com destaque, subtitulo, acoes e abas', () => {
    montarTela(
      <CabecalhoTela icone={Star} titulo="Minhas" destaque="imagens" subtitulo="Imagens que você salvou." acoes={<button type="button">Novo</button>}>
        <div role="tablist" aria-label="abas" />
      </CabecalhoTela>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Minhas imagens' })).toBeTruthy()
    expect(screen.getByText('imagens').className).toContain('text-teal-600')
    expect(screen.getByText('Imagens que você salvou.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Novo' })).toBeTruthy()
    expect(screen.getByRole('tablist', { name: 'abas' })).toBeTruthy()
  })

  it('so o titulo: sem subtitulo nem acoes; icone escondido do leitor de tela', () => {
    const { container } = montarTela(<CabecalhoTela icone={Star} titulo="Grupos" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Grupos' })).toBeTruthy()
    expect(container.querySelectorAll('p')).toHaveLength(0)
    expect(container.querySelector('[aria-hidden="true"] svg')).toBeTruthy()
  })
})
