// @vitest-environment jsdom
//
// CALIBRAR MEDIDAS na Estacao (06/12/2026, BUG-02): todos veem de onde vem a
// escala; so curador/administrador calibram; a conta pela distancia medida.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CalibrarMedidas from '../../../../frontend/src/components/estacao/CalibrarMedidas'
import { montarTela, servidorFalso } from './apoio/montar'

afterEach(() => cleanup())

const CONFERENCIA = { medido_mm: 20.4, real_mm: 20, estrutura: 'régua', conferido_por: 'Beto', conferido_em: '2026-12-23T15:04:00Z' }
const distancia = { uid: 'd1', tipo: 'distancia', plano: 'axial' as const, texto: '28,00 mm', valorMm: 28 }

it('estudante ve a origem da escala e nao ve o botao de calibrar', () => {
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar={false} confirmada={false} calibracao={null} pixelArquivoMm={1} mmEmUso={1} medidas={[]} />)
  // P1-04 (22/12/2026): escala do arquivo, não conferida -> ressalva de medida provisória
  expect(screen.getByText(/Medida provisória: escala vinda do arquivo \(pixel de 1,000 mm\)/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Calibrar medidas/ })).toBeNull()
})

it('curador calibra pela distancia medida: grava na API e recarrega', async () => {
  const servidor = servidorFalso({ 'PUT /calibracao/serie/1.2.3': { corpo: { calibracao: { mm_por_pixel: 0.30357 } } } })
  const aoMudar = vi.fn()
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar confirmada={false} calibracao={null} pixelArquivoMm={1} mmEmUso={1} medidas={[distancia]} aoMudar={aoMudar} />)
  fireEvent.click(screen.getByRole('button', { name: /Calibrar medidas/ }))
  expect(screen.getByText(/Última distância medida: 28,00 mm \(não calibrado\)/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/Tamanho real/), { target: { value: '8,5' } })
  fireEvent.change(screen.getByLabelText(/O que foi medido/), { target: { value: 'coroa do 11' } })
  expect(screen.getByText(/Novo tamanho do pixel: 0,304 mm/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Salvar calibração' }))
  await waitFor(() => expect(aoMudar).toHaveBeenCalled())
  const pedido = servidor.pedidos.find((p) => p.metodo === 'PUT')!
  expect(pedido.corpo).toEqual({ mm_por_pixel: 0.30357, pixel_arquivo_mm: 1, metodo: 'linha', referencia_mm: 8.5, estrutura: 'coroa do 11', referencia_uid: 'd1' })
})

it('sem distancia medida, pede para medir antes; calibrada mostra quem fez e permite desfazer', async () => {
  const servidor = servidorFalso({ 'DELETE /calibracao/serie/1.2.3': { corpo: { calibracao: null } } })
  const aoMudar = vi.fn()
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar confirmada pixelArquivoMm={1} mmEmUso={0.3} medidas={[]} aoMudar={aoMudar}
    calibracao={{ mm_por_pixel: 0.3, pixel_arquivo_mm: 1, metodo: 'linha', referencia_mm: 8.5, estrutura: 'coroa do 11', calibrado_por: 'Curadora', calibrado_em: null, conferencia: CONFERENCIA }} />)
  expect(screen.getByText(/calibrada pelo curador: pixel de 0,300 mm \(Curadora\)/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Calibrar medidas/ }))
  expect(screen.getByText(/Primeiro meça uma estrutura/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Desfazer calibração/ }))
  await waitFor(() => expect(aoMudar).toHaveBeenCalled())
  expect(servidor.pedidos.some((p) => p.metodo === 'DELETE')).toBe(true)
})

it.each([[false, 'mm', 'mm (não calibrado)'], [null, 'mm', 'mm'], [true, 'mm', 'mm'], [false, 'px', 'px']])('N1-04: última distância com a escala confirmada=%s, em %s', (confirmada, unidade, texto) => {
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar confirmada={confirmada} calibracao={null} pixelArquivoMm={1} mmEmUso={1} medidas={[distancia]} unidade={unidade} />)
  fireEvent.click(screen.getByRole('button', { name: /Calibrar medidas/ }))
  expect(screen.getByText(/^Última distância medida/).textContent).toContain(`28,00 ${texto}`)
  expect(screen.getByText(/^Última distância medida/).textContent!.includes('não calibrado')).toBe(texto.includes('não'))
})

// ------------------------------------------------------------ RDX-037: passo 2, o segundo objeto
const CALIBRADA = { mm_por_pixel: 0.3, pixel_arquivo_mm: 1, metodo: 'linha' as const, referencia_mm: 8.5, estrutura: 'coroa do 11', calibrado_por: 'Curadora', calibrado_em: null, referencia_uid: 'd1', conferencia: null }
const segunda = { uid: 'd2', tipo: 'distancia', plano: 'axial' as const, texto: '20,40 mm', valorMm: 20.4 }

it('calibrada e nao conferida: avisa a todos; a mesma medida nao serve; outra que bate confirma', async () => {
  const servidor = servidorFalso({ 'POST /calibracao/serie/1.2.3/conferencia': { corpo: { calibracao: CALIBRADA } } })
  const aoMudar = vi.fn()
  const props = { serie: '1.2.3', podeCalibrar: true, confirmada: false, calibracao: CALIBRADA, pixelArquivoMm: 1, mmEmUso: 0.3, aoMudar }
  montarTela(<CalibrarMedidas {...props} medidas={[distancia]} />)
  expect(screen.getByRole('note').textContent).toMatch(/calibrada pelo curador.*Falta conferir em um segundo objeto/)
  fireEvent.click(screen.getByRole('button', { name: 'Conferir em um segundo objeto' }))
  expect(screen.getByText(/A última distância é a que foi usada para calibrar/)).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Confirmar escala' }) as HTMLButtonElement).disabled).toBe(true)
  cleanup()
  montarTela(<CalibrarMedidas {...props} medidas={[distancia, segunda]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Conferir em um segundo objeto' }))
  expect(screen.getByText('Última distância medida: 20,40 mm (não calibrado).')).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/Tamanho real/), { target: { value: '20' } })
  expect(screen.getByRole('status').textContent).toBe('Diferença: 2,0%.')
  const confirmar = screen.getByRole('button', { name: 'Confirmar escala' }) as HTMLButtonElement
  expect(confirmar.disabled).toBe(true) // falta dizer o que foi medido
  fireEvent.change(screen.getByLabelText(/O que foi medido/), { target: { value: ' régua ' } })
  fireEvent.click(confirmar)
  await waitFor(() => expect(aoMudar).toHaveBeenCalled())
  expect(servidor.pedidos.find((p) => p.metodo === 'POST')!.corpo).toEqual({ mm_por_pixel: 0.3, medido_mm: 20.4, real_mm: 20, estrutura: 'régua', medida_uid: 'd2' })
})

it('a que nao bate mostra o motivo do servidor, e da para refazer a calibracao', async () => {
  servidorFalso({ 'POST /calibracao/serie/1.2.3/conferencia': { status: 422, corpo: { detail: 'A medida ficou 36,0% diferente do tamanho real.' } } })
  const aoMudar = vi.fn()
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar confirmada={false} calibracao={CALIBRADA} pixelArquivoMm={1} mmEmUso={0.3} medidas={[segunda]} aoMudar={aoMudar} />)
  fireEvent.click(screen.getByRole('button', { name: 'Conferir em um segundo objeto' }))
  fireEvent.change(screen.getByLabelText(/Tamanho real/), { target: { value: '15' } })
  fireEvent.change(screen.getByLabelText(/O que foi medido/), { target: { value: 'régua' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar escala' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/36,0% diferente/)
  expect(aoMudar).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Refazer a calibração' }))
  expect(screen.getByText('Passo 1 de 2: calibrar')).toBeTruthy()
  expect(screen.getByRole('button', { name: /Desfazer calibração/ })).toBeTruthy()
})

it('estudante ve que falta conferir e, depois, quem conferiu; nunca ve o botao', () => {
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar={false} confirmada={false} calibracao={CALIBRADA} pixelArquivoMm={1} mmEmUso={0.3} medidas={[]} />)
  expect(screen.getByText(/Falta conferir em um segundo objeto/)).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  cleanup()
  montarTela(<CalibrarMedidas serie="1.2.3" podeCalibrar={false} confirmada calibracao={{ ...CALIBRADA, conferencia: CONFERENCIA }} pixelArquivoMm={1} mmEmUso={0.3} medidas={[]} />)
  expect(screen.getByRole('note').textContent).toMatch(/Conferida por Beto em .*: régua, medido 20,40 mm, real 20,00 mm\./)
})
