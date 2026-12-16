// @vitest-environment jsdom
//
// BANCO DE IMAGENS (08/12/2026, pedido do Luciano): no topo so TRES categorias
// - Raio-X, Tomografia e Ressonancia (imagens odontologicas). "Raio-X" e um
// botao que abre os quatro subtipos (panoramicas, periapicais, interproximais,
// oclusais). O bloco de "achados e qualidade" foi removido.
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import GradeCategoriasImagens from '../../../../frontend/src/components/GradeCategoriasImagens'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(() => cleanup())

describe('categorias do Banco de imagens', () => {
  it('mostra 3 categorias no topo (Raio-X, Tomografia, Ressonância) e nenhum atalho de achados', () => {
    servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<GradeCategoriasImagens contagens={null} />)
    const tipos = screen.getByRole('region', { name: 'Tipo de radiografia' })

    // Raio-X é um BOTÃO (abre os subtipos, não vai direto para a pesquisa)
    expect(within(tipos).getByRole('button', { name: /Raio-X/ })).toBeTruthy()
    // Tomografia e Ressonância vão direto para a pesquisa filtrada
    const links = within(tipos).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/pesquisa?tipo_radiografia=tomografia',
      '/pesquisa?tipo_radiografia=ressonancia',
    ])
    // o bloco "Achados e qualidade" não existe mais
    expect(within(tipos).queryByRole('region', { name: 'Achados e qualidade' })).toBeNull()
    expect(screen.queryByText('Anatomia normal')).toBeNull()
  })

  it('clicar em Raio-X abre os quatro subtipos, com "Voltar aos tipos"', async () => {
    const usuario = userEvent.setup()
    servidorFalso({ 'GET /auth/me': { status: 401 } })
    montarTela(<GradeCategoriasImagens contagens={null} />)

    await usuario.click(screen.getByRole('button', { name: /Raio-X/ }))

    const tipos = screen.getByRole('region', { name: 'Tipo de radiografia' })
    const subtipos = within(tipos).getAllByRole('link')
    expect(subtipos.map((l) => l.getAttribute('href'))).toEqual([
      '/pesquisa?tipo_radiografia=panoramica',
      '/pesquisa?tipo_radiografia=periapical',
      '/pesquisa?tipo_radiografia=interproximal',
      '/pesquisa?tipo_radiografia=oclusal',
    ])
    expect(screen.getByRole('button', { name: /Voltar aos tipos/ })).toBeTruthy()

    // "Voltar aos tipos" leva de volta aos três cartões do topo
    await usuario.click(screen.getByRole('button', { name: /Voltar aos tipos/ }))
    expect(screen.getByRole('button', { name: /Raio-X/ })).toBeTruthy()
  })

  it('16/12 (#24): categoria com 0 imagens mostra "Sem imagens" e não é clicável', () => {
    servidorFalso({})
    const contagens = {
      total: 15,
      por_tipo_radiografia: { panoramica: 10, tomografia: 5, ressonancia: 0 },
      por_achado_principal: {},
      por_qualidade_tecnica: {},
    } as unknown as Parameters<typeof GradeCategoriasImagens>[0]['contagens']
    montarTela(<GradeCategoriasImagens contagens={contagens} />)
    expect(screen.getAllByText('Sem imagens').length).toBeGreaterThanOrEqual(1)
    // a Ressonância (0 imagens) deixa de ser um link para a pesquisa vazia
    expect(screen.queryByRole('link', { name: /Ressonância/i })).toBeNull()
    // Tomografia (com imagens) segue como link normal
    expect(screen.getByRole('link', { name: /Tomografia/i })).toBeTruthy()
  })
})
