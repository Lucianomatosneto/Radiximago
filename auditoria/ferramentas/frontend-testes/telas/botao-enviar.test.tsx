// @vitest-environment jsdom
//
// BOTAO UNICO "ENVIAR" (04/12/2026): frontend/src/components/envios/BotaoEnviar.tsx
// Duas partes: "Para o meu e-mail" (esta imagem / as selecionadas e a prancha
// em PDF) e "Para outra pessoa do Radix" (formulario num painel). Substitui
// "Enviar por e-mail", "Compartilhar" e "Enviar para pessoas ou grupos".
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import BotaoEnviar from '../../../../frontend/src/components/envios/BotaoEnviar'
import { montarTela, servidorFalso } from './apoio/montar'

const GRUPOS = [{ chave: 'todas', rotulo: 'Todas', itens: [{ curation_id: 1, numero: 1 }] }] as never[]
const VAZIO = [{ chave: 'todas', rotulo: 'Todas', itens: [] }] as never[]

afterEach(() => cleanup())

it('abre o menu com as duas partes; "esta imagem" chama a acao e fecha', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  const acao = vi.fn()
  montarTela(
    <BotaoEnviar className="" grupos={GRUPOS} meuEmail={{ rotulo: 'Esta imagem', onAcao: acao }}
      outraPessoa={() => <p>formulario</p>} />,
  )
  const botao = screen.getByRole('button', { name: 'Enviar' })
  expect(botao.getAttribute('aria-expanded')).toBe('false')
  await usuario.click(botao)
  const menu = screen.getByRole('menu', { name: 'Enviar' })
  expect(menu.textContent).toMatch(/Para o meu e-mail.*Esta imagem.*Prancha com informações.*Para outra pessoa do Rádix.*Escolher pessoa/)
  await usuario.click(screen.getByRole('menuitem', { name: 'Esta imagem' }))
  expect(acao).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('menu')).toBeNull()
})

it('prancha: abre a janela da prancha no modo e-mail; "outra pessoa" abre o painel com o formulario', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(<BotaoEnviar className="" grupos={GRUPOS} outraPessoa={(fechar) => <button type="button" onClick={fechar}>fechar form</button>} />)
  await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(screen.queryByRole('menuitem', { name: 'Esta imagem' })).toBeNull() // sem envio direto: so a prancha
  await usuario.click(screen.getByRole('menuitem', { name: /Prancha com informações/ }))
  expect(screen.getByRole('dialog', { name: 'Prancha com informações' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /PDF/ })).toBeNull()
  await usuario.click(screen.getByRole('button', { name: 'Fechar' }))
  expect(screen.queryByRole('dialog', { name: 'Prancha com informações' })).toBeNull()

  await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
  await usuario.click(screen.getByRole('menuitem', { name: /Escolher pessoa/ }))
  expect(screen.getByRole('dialog', { name: 'Para outra pessoa do Rádix' })).toBeTruthy()
  // abrir o menu de novo fecha o painel
  await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(screen.queryByRole('dialog', { name: 'Para outra pessoa do Rádix' })).toBeNull()
  await usuario.click(screen.getByRole('menuitem', { name: /Escolher pessoa/ }))
  await usuario.click(screen.getByRole('button', { name: 'fechar form' }))
  expect(screen.queryByRole('dialog', { name: 'Para outra pessoa do Rádix' })).toBeNull()
})

it('sem imagens e sem formulario: opcoes desligadas com a dica; clicar fora fecha o menu', async () => {
  const usuario = userEvent.setup()
  servidorFalso({})
  montarTela(
    <div>
      <p>fora</p>
      <BotaoEnviar className="" grupos={VAZIO} meuEmail={{ rotulo: 'As 0 selecionadas', onAcao: vi.fn(), desativado: true }}
        dicaSemOutraPessoa="Selecione uma ou mais imagens primeiro" paraBaixo />
    </div>,
  )
  await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
  expect((screen.getByRole('menuitem', { name: 'As 0 selecionadas' }) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('menuitem', { name: /Prancha/ }) as HTMLButtonElement).disabled).toBe(true)
  const outra = screen.getByRole('menuitem', { name: /Escolher pessoa/ }) as HTMLButtonElement
  expect(outra.disabled).toBe(true)
  expect(outra.title).toBe('Selecione uma ou mais imagens primeiro')
  // BUG-29/42 (06/12/2026): o menu flutua por cima de tudo, preso ao botao (para baixo: "top")
  const menu = screen.getByRole('menu')
  expect(menu.parentElement).toBe(document.body)
  expect(menu.style.position).toBe('fixed')
  expect(menu.style.top).not.toBe('')
  expect(menu.className).toContain('z-[300]')
  await usuario.click(screen.getByText('fora'))
  expect(screen.queryByRole('menu')).toBeNull()
})

it('so o icone (barra rolada), rotulo proprio e desligado', async () => {
  servidorFalso({})
  montarTela(<BotaoEnviar className="" grupos={GRUPOS} soIcone rotulo="Enviando…" desativado />)
  const botao = screen.getByRole('button', { name: 'Enviando…' }) as HTMLButtonElement
  expect(botao.title).toBe('Enviando…')
  expect(botao.disabled).toBe(true)
  expect(botao.textContent).not.toContain('Enviando')
})
