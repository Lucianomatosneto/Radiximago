// @vitest-environment jsdom
//
// ESCALA DA RADIOGRAFIA 2D NA CURADORIA (06/12/2026, BUG-16): a regua do
// OHIF avisa a distancia em px; o curador digita o tamanho real e a
// calibracao (mm por pixel = real / px) vai para a API; o visualizador recarrega.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { createRef } from 'react'
import CalibracaoRadiografia from '../../../../frontend/src/components/curadoria/CalibracaoRadiografia'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(() => cleanup())

const VIEWER = 'http://viewer.teste/viewer?StudyInstanceUIDs=1.2'

function medir(valor: number, unidade: string, origin = 'http://viewer.teste', serie = '1.2.3') {
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { origin, data: { tipo: 'radix-medida', serie, valor, unidade } }))
  })
}

it('mede em px na regua, digita o real e grava mm por pixel = real / px', async () => {
  const servidor = servidorFalso({
    'GET /calibracao/serie/1.2.3': { corpo: { calibracao: null } },
    'PUT /calibracao/serie/1.2.3': { corpo: { calibracao: { mm_por_pixel: 0.085 } } },
  })
  const ref = createRef<HTMLIFrameElement>()
  montarTela(<><iframe ref={ref} src="http://viewer.teste/x" title="ohif" /><CalibracaoRadiografia serie="1.2.3" viewerUrl={VIEWER} iframeRef={ref} /></>)
  fireEvent.click(await screen.findByRole('button', { name: /Escala: não calibrada \(px\)/ }))
  expect(screen.getByText(/Primeiro meça uma estrutura/)).toBeTruthy()
  medir(999, 'px', 'http://intruso.teste') // outra origem: ignorada
  medir(100, 'px')
  expect(screen.getByText(/Última distância medida: 100,00 px/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/Tamanho real/), { target: { value: '8,5' } })
  expect(screen.getByText(/Novo tamanho do pixel: 0,085 mm/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Salvar calibração' }))
  await waitFor(() => expect(servidor.pedidos.some((p) => p.metodo === 'PUT')).toBe(true))
  expect(servidor.pedidos.find((p) => p.metodo === 'PUT')!.corpo).toMatchObject({ mm_por_pixel: 0.085, metodo: 'linha', referencia_mm: 8.5 })
})
