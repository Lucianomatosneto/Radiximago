// @vitest-environment jsdom
//
// MENUS "BAIXAR" E "ENVIAR" EM TELA CHEIA, E A TECLA ESC (07/12/2026).
// Reconferencia de 06/12, itens C-4 e B-11:
// - em tela cheia o navegador so mostra o elemento que esta em tela cheia e o
//   que esta DENTRO dele. O menu era pendurado no fim da pagina (fora dele):
//   abria e nao aparecia - e o visualizador abre em tela cheia;
// - Esc com o menu aberto fechava o visualizador inteiro (fora da tela cheia)
//   ou nao fazia nada (na Estacao).
import { act, cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import BotaoEnviar from '../../../../frontend/src/components/envios/BotaoEnviar'
import { BotaoComPrancha } from '../../../../frontend/src/components/impressao/MenuPrancha'
import { montarTela, servidorFalso } from './apoio/montar'

const GRUPOS = [{ chave: 'todas', rotulo: 'Todas', itens: [{ curation_id: 1, numero: 1 }] }] as never[]

/** Faz de conta que `el` entrou em tela cheia (ou saiu, com null) e avisa a pagina, como o navegador faz. */
function porEmTelaCheia(el: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el })
  act(() => {
    document.dispatchEvent(new Event('fullscreenchange'))
  })
}

afterEach(() => {
  cleanup()
  delete (document as unknown as Record<string, unknown>).fullscreenElement
})

function montarEnviar() {
  servidorFalso({})
  return montarTela(
    <BotaoEnviar className="" grupos={GRUPOS} meuEmail={{ rotulo: 'Esta imagem', onAcao: vi.fn() }} outraPessoa={() => <p>formulario</p>} />,
  )
}

describe('onde o menu e desenhado', () => {
  it('fora da tela cheia: no fim da pagina, por cima de tudo (como antes)', async () => {
    const usuario = userEvent.setup()
    montarEnviar()
    await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(screen.getByRole('menu', { name: 'Enviar' }).parentElement).toBe(document.body)
  })

  it('em tela cheia: DENTRO do elemento que esta em tela cheia (senao o navegador nao mostra)', async () => {
    const usuario = userEvent.setup()
    const { container } = montarEnviar()
    porEmTelaCheia(container)
    await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
    const menu = screen.getByRole('menu', { name: 'Enviar' })
    expect(container.contains(menu)).toBe(true)
    expect(menu.parentElement).toBe(container)
  })

  it('a tela cheia entra e sai com o menu aberto: o menu acompanha', async () => {
    const usuario = userEvent.setup()
    const { container } = montarEnviar()
    await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(screen.getByRole('menu', { name: 'Enviar' }).parentElement).toBe(document.body)
    porEmTelaCheia(container)
    expect(screen.getByRole('menu', { name: 'Enviar' }).parentElement).toBe(container)
    porEmTelaCheia(null)
    expect(screen.getByRole('menu', { name: 'Enviar' }).parentElement).toBe(document.body)
  })

  it('o menu "Baixar" (com a prancha) segue a mesma regra', async () => {
    const usuario = userEvent.setup()
    servidorFalso({})
    const { container } = montarTela(
      <BotaoComPrancha rotulo="⬇ Baixar" rotuloAcao="Esta imagem" onAcao={vi.fn()} modo="baixar" grupos={GRUPOS} className="" />,
    )
    porEmTelaCheia(container)
    await usuario.click(screen.getByRole('button', { name: /Baixar/ }))
    const opcao = screen.getByRole('button', { name: 'Esta imagem' })
    expect(container.contains(opcao)).toBe(true)
  })
})

describe('a tecla Esc', () => {
  it('"Enviar": Esc fecha SO o menu - quem escuta a pagina (o visualizador) nao recebe a tecla - e o foco volta ao botao', async () => {
    const usuario = userEvent.setup()
    const pagina = vi.fn() // faz o papel do visualizador, que fecha com Esc
    document.addEventListener('keydown', pagina)
    try {
      montarEnviar()
      const botao = screen.getByRole('button', { name: 'Enviar' })
      await usuario.click(botao)
      expect(screen.getByRole('menu', { name: 'Enviar' })).toBeTruthy()
      await usuario.keyboard('{Escape}')
      expect(screen.queryByRole('menu')).toBeNull()
      expect(pagina).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(botao)
      // com o menu fechado, o Esc volta a chegar a pagina (o visualizador continua fechando com Esc)
      await usuario.keyboard('{Escape}')
      expect(pagina).toHaveBeenCalledTimes(1)
    } finally {
      document.removeEventListener('keydown', pagina)
    }
  })

  it('"Baixar": Esc fecha so o menu; outras teclas passam', async () => {
    const usuario = userEvent.setup()
    const pagina = vi.fn()
    document.addEventListener('keydown', pagina)
    try {
      servidorFalso({})
      montarTela(<BotaoComPrancha rotulo="⬇ Baixar" rotuloAcao="Esta imagem" onAcao={vi.fn()} modo="baixar" grupos={GRUPOS} className="" />)
      await usuario.click(screen.getByRole('button', { name: /Baixar/ }))
      await usuario.keyboard('a')
      expect(pagina).toHaveBeenCalledTimes(1) // tecla comum: nao e do menu
      expect(screen.getByRole('button', { name: 'Esta imagem' })).toBeTruthy()
      await usuario.keyboard('{Escape}')
      expect(screen.queryByRole('button', { name: 'Esta imagem' })).toBeNull()
      expect(pagina).toHaveBeenCalledTimes(1)
    } finally {
      document.removeEventListener('keydown', pagina)
    }
  })

  it('"Para outra pessoa" (painel do Enviar): Esc fecha o painel', async () => {
    const usuario = userEvent.setup()
    montarEnviar()
    await usuario.click(screen.getByRole('button', { name: 'Enviar' }))
    await usuario.click(screen.getByRole('menuitem', { name: /Escolher pessoa/ }))
    expect(screen.getByRole('dialog', { name: 'Para outra pessoa do Rádix' })).toBeTruthy()
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Para outra pessoa do Rádix' })).toBeNull()
  })
})
