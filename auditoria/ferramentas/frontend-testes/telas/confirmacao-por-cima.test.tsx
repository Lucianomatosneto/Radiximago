// @vitest-environment jsdom
//
// PERGUNTAS DE CONFIRMACAO SEMPRE POR CIMA (07/12/2026). Reconferencia de
// 06/12, itens B-5 (achado N-1) e C-2:
// - na Estacao, a pergunta ("Gerar a aquisicao em rotacao?", "Apagar da sua
//   pasta?") era desenhada DENTRO do painel da direita, que tem rolagem: com o
//   botao no meio do painel, ela abria fora da vista e parecia que nada tinha
//   acontecido;
// - no visualizador, a pergunta do giro ficava POR BAIXO do quadro "Curadoria
//   da imagem" (camada 250): o botao "Gravar para todos" ficava escondido;
// - a pergunta das anotacoes ia para o fim da pagina: em tela cheia o
//   navegador nao mostra o que fica fora do elemento em tela cheia.
// Regra unica, no proprio useConfirmacao: a pergunta e pendurada no fim da
// pagina - ou dentro do elemento em tela cheia - numa camada acima dos
// quadros e dos menus.
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { useConfirmacao } from '../../../../frontend/src/components/useConfirmacao'

function Painel({ classe }: { classe?: string }) {
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao(classe ? { classe } : undefined)
  return (
    <aside data-testid="painel" style={{ overflow: 'auto' }}>
      <button type="button" onClick={() => void pedirConfirmacao({ titulo: 'Apagar?', texto: 'Sai de vez.', botao: 'Apagar', cancelar: 'Cancelar' })}>
        pedir
      </button>
      {quadroConfirmacao}
    </aside>
  )
}

function porEmTelaCheia(el: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el })
  act(() => {
    document.dispatchEvent(new Event('fullscreenchange'))
  })
}

/** numero da camada (z-index) escrito na classe: "z-[350]" -> 350 */
function camada(el: Element): number {
  const achado = /(?:^|\s)z-\[?(\d+)\]?/.exec(el.className)
  return achado ? Number(achado[1]) : 0
}

afterEach(() => {
  cleanup()
  delete (document as unknown as Record<string, unknown>).fullscreenElement
})

describe('onde a pergunta e desenhada', () => {
  it('fora de quem pediu: no fim da pagina, e nao dentro do painel com rolagem', async () => {
    const usuario = userEvent.setup()
    render(<Painel />)
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    const pergunta = screen.getByRole('alertdialog', { name: 'Apagar?' })
    expect(screen.getByTestId('painel').contains(pergunta)).toBe(false)
    expect(pergunta.parentElement).toBe(document.body)
  })

  it('em tela cheia: dentro do elemento em tela cheia (senao o navegador nao mostra)', async () => {
    const usuario = userEvent.setup()
    const { container } = render(<Painel />)
    porEmTelaCheia(container)
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    const pergunta = screen.getByRole('alertdialog', { name: 'Apagar?' })
    expect(pergunta.parentElement).toBe(container)
    expect(screen.getByTestId('painel').contains(pergunta)).toBe(false)
    // sair da tela cheia com a pergunta aberta: ela volta para o fim da pagina
    porEmTelaCheia(null)
    expect(screen.getByRole('alertdialog', { name: 'Apagar?' }).parentElement).toBe(document.body)
  })

  it('a pagina INTEIRA em tela cheia (Curadoria): continua no fim da pagina', async () => {
    const usuario = userEvent.setup()
    render(<Painel />)
    porEmTelaCheia(document.documentElement)
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    expect(screen.getByRole('alertdialog', { name: 'Apagar?' }).parentElement).toBe(document.body)
  })

  it('camada: acima do quadro (250) e dos menus (300); abaixo do aviso de sessao (400)', async () => {
    const usuario = userEvent.setup()
    render(<Painel />)
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    const z = camada(screen.getByRole('alertdialog', { name: 'Apagar?' }))
    expect(z).toBeGreaterThan(300)
    expect(z).toBeLessThan(400)
  })

  it('a Estacao e sempre escura: a pergunta leva a classe do tema pedida', async () => {
    const usuario = userEvent.setup()
    render(<Painel classe="tela-estacao" />)
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    expect(screen.getByRole('alertdialog', { name: 'Apagar?' }).classList.contains('tela-estacao')).toBe(true)
  })
})

describe('o que ja valia continua valendo', () => {
  it('Cancelar e Esc respondem "nao"; o botao da acao responde "sim"; a pergunta some', async () => {
    const usuario = userEvent.setup()
    const respostas: boolean[] = []
    function Tela() {
      const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()
      return (
        <div>
          <button type="button" onClick={async () => respostas.push(await pedirConfirmacao({ titulo: 'Apagar?', texto: 't', botao: 'Apagar', cancelar: 'Cancelar' }))}>
            pedir
          </button>
          {quadroConfirmacao}
        </div>
      )
    }
    render(<Tela />)
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    expect(document.activeElement?.textContent).toBe('Cancelar') // Enter nao confirma sem querer
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await usuario.click(screen.getByRole('button', { name: 'pedir' }))
    await usuario.click(screen.getByRole('button', { name: 'Apagar' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(respostas).toEqual([false, true])
  })
})
