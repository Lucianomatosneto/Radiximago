// @vitest-environment jsdom
//
// MARCACOES LOCAIS NA RESPOSTA (29/11/2026 - relatorio, ponto 17).
// Quem recebeu a imagem abre o editor ("Marcar na imagem"), desenha e manda
// as marcacoes junto com a resposta. Sem curationId, o botao nem aparece.
// O editor real (MarcadorAchado) e trocado por um falso que "desenha" uma
// forma ao clicar. Dados inventados.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import ResponderCompartilhamento from '../../../../frontend/src/components/compartilhar/ResponderCompartilhamento'
import { montarTela, servidorFalso } from './apoio/montar'

const FORMA = { id: 'loc-1', tipo: 'oval', x: 0.2, y: 0.3, largura: 0.1, altura: 0.1, achado: 'carie' }
vi.mock('../../../../frontend/src/components/curadoria/MarcadorAchado', () => ({
  default: ({ onMarcar, urlImagem }: { onMarcar: (m: unknown[]) => void; urlImagem: string }) => (
    <button type="button" data-url={urlImagem} onClick={() => onMarcar([FORMA])}>desenhar-falso</button>
  ),
}))

afterEach(cleanup)

it('sem curationId nao oferece marcar', async () => {
  const usuario = userEvent.setup()
  montarTela(<ResponderCompartilhamento compartilhamentoId={42} remetenteNome="Prof. Teste" />)
  await usuario.click(screen.getByRole('button', { name: 'Responder a Prof. Teste' }))
  expect(screen.queryByRole('button', { name: /Marcar na imagem/ })).toBeNull()
})

it('desenha, conclui e manda as marcacoes locais junto com a resposta', async () => {
  const usuario = userEvent.setup()
  const servidor = servidorFalso({ 'POST /shares/recebidas/42/responder': { corpo: {} } })
  montarTela(<ResponderCompartilhamento compartilhamentoId={42} remetenteNome="Prof. Teste" curationId={7} />)
  await usuario.click(screen.getByRole('button', { name: 'Responder a Prof. Teste' }))
  await usuario.click(screen.getByRole('button', { name: /Marcar na imagem/ }))
  const janela = screen.getByRole('dialog', { name: /Marcações locais/ })
  expect(janela).toBeTruthy()
  const falso = screen.getByRole('button', { name: 'desenhar-falso' })
  expect(falso.getAttribute('data-url')).toMatch(/\/search\/7\/preview$/)
  await usuario.click(falso)
  await usuario.click(screen.getByRole('button', { name: 'Concluir (1)' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: /Minhas marcações locais \(1\)/ })).toBeTruthy()
  await usuario.type(screen.getByRole('textbox', { name: 'Escreva sua resposta...' }), 'Veja o que marquei')
  await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
  await waitFor(() => expect(servidor.pedidos).toHaveLength(1))
  expect(servidor.pedidos[0].corpo).toEqual({ mensagem: 'Veja o que marquei', marcacoes_locais: [FORMA] })
})

it('cancelar o editor nao guarda nada; "tirar marcações" limpa', async () => {
  const usuario = userEvent.setup()
  montarTela(<ResponderCompartilhamento compartilhamentoId={42} remetenteNome="Prof. Teste" curationId={7} />)
  await usuario.click(screen.getByRole('button', { name: 'Responder a Prof. Teste' }))
  await usuario.click(screen.getByRole('button', { name: /Marcar na imagem/ }))
  await usuario.click(screen.getByRole('button', { name: 'desenhar-falso' }))
  await usuario.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
  expect(screen.getByRole('button', { name: /Marcar na imagem/ })).toBeTruthy()
  await usuario.click(screen.getByRole('button', { name: /Marcar na imagem/ }))
  await usuario.click(screen.getByRole('button', { name: 'desenhar-falso' }))
  await usuario.click(screen.getByRole('button', { name: 'Concluir (1)' }))
  await usuario.click(screen.getByRole('button', { name: 'tirar marcações' }))
  expect(screen.getByRole('button', { name: /Marcar na imagem/ })).toBeTruthy()
})
