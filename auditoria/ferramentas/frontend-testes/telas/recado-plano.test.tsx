// @vitest-environment jsdom
// AVISO DO PLANO (RDX-108): no teste do Luciano, o aviso do plano Workstation ficou na tela e
// cobriu parte do coronal. Precisa ter como fechar, sumir sozinho e ficar fora da imagem.
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BannerRecadoPlano, DURACAO_DO_RECADO_MS, useRecadoPlano } from '../../../../frontend/src/components/RecadoPlano'
import { montarTela } from './apoio/montar'

function Tela() {
  const { recado, avisar, limpar } = useRecadoPlano()
  return (
    <div data-testid="painel">
      <button type="button" onClick={() => avisar('Workstation')}>3D</button>
      <BannerRecadoPlano recado={recado} aoFechar={limpar} />
    </div>
  )
}
const aviso = () => screen.queryByRole('alert')
const passar = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => { vi.useFakeTimers(); montarTela(<Tela />) })
afterEach(() => { cleanup(); vi.useRealTimers() })

it('fecha no botão, e volta ao clicar de novo no recurso', () => {
  fireEvent.click(screen.getByText('3D'))
  expect(aviso()!.textContent).toMatch(/faz parte do plano Workstation/)
  fireEvent.click(screen.getByRole('button', { name: 'Fechar o aviso' }))
  expect(aviso()).toBeNull()
  fireEvent.click(screen.getByText('3D'))
  expect(aviso()).toBeTruthy()
})

it('some sozinho; com o mouse em cima, espera', async () => {
  fireEvent.click(screen.getByText('3D'))
  await passar(DURACAO_DO_RECADO_MS - 100)
  // jsdom nao tem PointerEvent com posicao: o de mouse leva clientX
  const mexer = (x: number) => act(() => { aviso()!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: 5 })) })
  mexer(400)
  mexer(410)
  await passar(DURACAO_DO_RECADO_MS * 2)
  expect(aviso()).toBeTruthy()
  fireEvent.pointerLeave(aviso()!)
  await passar(DURACAO_DO_RECADO_MS - 100)
  expect(aviso()).toBeTruthy()
  await passar(200)
  expect(aviso()).toBeNull()
})

it('fica no alto da janela, e não dentro do painel que o abriu', () => {
  fireEvent.click(screen.getByText('3D'))
  expect(screen.getByTestId('painel').contains(aviso())).toBe(false)
  expect(aviso()!.className).toMatch(/\btop-2\b/)
  expect(aviso()!.className).not.toMatch(/\bbottom-/)
})

it('nasce embaixo do mouse parado: some sozinho assim mesmo', async () => {
  fireEvent.click(screen.getByText('3D'))
  fireEvent.pointerEnter(aviso()!)
  for (let i = 0; i < 2; i++) act(() => { aviso()!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 900, clientY: 35 })) })
  await passar(DURACAO_DO_RECADO_MS + 100)
  expect(aviso()).toBeNull()
})

it('com o foco no botão de fechar, espera, mesmo que o mouse passe por cima', async () => {
  fireEvent.click(screen.getByText('3D'))
  act(() => screen.getByRole('button', { name: 'Fechar o aviso' }).focus())
  fireEvent.pointerLeave(aviso()!)
  await passar(DURACAO_DO_RECADO_MS * 2)
  expect(aviso()).toBeTruthy()
})
