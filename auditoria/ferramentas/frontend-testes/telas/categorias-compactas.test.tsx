// @vitest-environment jsdom
//
// BANCO DE IMAGENS - ponto 04 do relatorio (29/11/2026): os 5 cartoes de tipo
// de radiografia ficam como estavam; as 8 categorias de baixo (achados + alta
// qualidade) ficam compactas, num painel ao lado de Tomografia, com a
// descricao ao lado do nome e o link para a pesquisa ja filtrada.
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import GradeCategoriasImagens from '../../../../frontend/src/components/GradeCategoriasImagens'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(() => cleanup())

describe('categorias compactas do Banco de imagens', () => {
  it('5 cartoes de tipo + painel com as 8 categorias, nome e descricao lado a lado', () => {
    servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<GradeCategoriasImagens contagens={null} />)
    const tipos = screen.getByRole('region', { name: 'Tipo de radiografia' })
    const painel = within(tipos).getByRole('region', { name: 'Achados e qualidade' })
    const compactos = within(painel).getAllByRole('link')
    expect(compactos.map((l) => l.textContent)).toEqual([
      'Anatomia normal estruturas sem alterações, referência anatômica—',
      'Cárie em esmalte, em dentina e secundária—',
      'Lesões periapicais alterações na região do ápice da raiz—',
      'Perda óssea perda horizontal e vertical da crista óssea—',
      'Dentes inclusos dentes retidos, que não irromperam—',
      'Tratamento endodôntico canais obturados, núcleos e falhas—',
      'Erros técnicos posicionamento, exposição e processamento—',
      'Imagens de alta qualidade didática qualidade técnica ótima para o ensino—',
    ])
    expect(compactos[1].getAttribute('href')).toBe('/pesquisa?termos=grupo:carie')
    expect(compactos[7].getAttribute('href')).toBe('/pesquisa?qualidade_tecnica=otima')
    // os 5 cartoes grandes continuam (fora do painel)
    const grandes = within(tipos).getAllByRole('link').filter((l) => !painel.contains(l))
    expect(grandes.map((l) => l.getAttribute('href'))).toEqual([
      '/pesquisa?tipo_radiografia=periapical',
      '/pesquisa?tipo_radiografia=panoramica',
      '/pesquisa?tipo_radiografia=interproximal',
      '/pesquisa?tipo_radiografia=oclusal',
      '/pesquisa?tipo_radiografia=tomografia',
    ])
  })
})
