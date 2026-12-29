// @vitest-environment jsdom
//
// "Identificação da imagem" (frontend/src/components/visualizador/IdentificadoresImagem.tsx).
// RDX-222: o numero da ficha aparece junto do numero da imagem, que e outro.
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import IdentificadoresImagem from '../../../../frontend/src/components/visualizador/IdentificadoresImagem'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(cleanup)

it('mostra a imagem, a ficha e o ID; so a imagem e o ID, que a busca aceita, tem Copiar', async () => {
  servidorFalso({ 'GET /search/2494/identificadores': { corpo: { numero: 2411, id: 'abc-def' } } })
  montarTela(<IdentificadoresImagem curationId={2494} />)
  const quadro = await screen.findByRole('group', { name: 'Identificação da imagem' })
  expect(quadro.textContent).toContain('Nº da imagem2411')
  expect(quadro.textContent).toContain('Nº da ficha2494')
  expect(within(quadro).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Copiar Nº da imagem', 'Copiar ID'])
})

it('ficha que a pessoa nao pode ver: nao mostra nada', async () => {
  const s = servidorFalso({ 'GET /search/9/identificadores': { status: 404, corpo: {} } })
  montarTela(<IdentificadoresImagem curationId={9} />)
  await expect.poll(() => s.pedidos.length).toBe(1)
  expect(screen.queryByRole('group')).toBeNull()
})
