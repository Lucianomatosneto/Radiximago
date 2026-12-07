// @vitest-environment jsdom
//
// MENU "MACROS" DA CURADORIA E A TECLA ESC (07/12/2026).
// Reconferencia de 06/12, achado N-3: o menu Macros nao fechava com Esc; e a
// tecla, sem dono, seguia para a tela de tras (no visualizador fora da tela
// cheia, Esc fecha o visualizador inteiro).
import { cleanup, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MenuMacros from '../../../../frontend/src/components/curadoria/MenuMacros'
import type { MacroVoz } from '../../../../frontend/src/lib/vozCuradoria'
import { montarTela } from './apoio/montar'

const MACROS = [{ id: 1, nome: 'Cárie proximal', conteudo: { descricao_didatica: 'Área radiolúcida na face proximal.' } }] as unknown as MacroVoz[]

/** Um "ouvinte da tela de tras": anota as teclas que chegam ao resto da pagina. */
function ouvirAPagina() {
  const teclas: string[] = []
  const ouvinte = (e: KeyboardEvent) => teclas.push(e.key)
  window.addEventListener('keydown', ouvinte)
  return { teclas, parar: () => window.removeEventListener('keydown', ouvinte) }
}

function montar() {
  return montarTela(<MenuMacros macros={MACROS} onAplicar={vi.fn()} onCriar={vi.fn(async () => null)} />)
}

const botao = () => screen.getByRole('button', { name: /Macros/ })

afterEach(() => cleanup())

describe('menu Macros: tecla Esc', () => {
  it('Esc fecha o menu e devolve o foco ao botao', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(botao())
    expect(screen.getByRole('dialog', { name: 'Macros' })).toBeTruthy()
    await usuario.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Macros' })).toBeNull()
    expect(botao().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(botao())
  })

  it('Esc com o menu aberto NAO chega a tela de tras (nao fecha o visualizador)', async () => {
    const usuario = userEvent.setup()
    montar()
    const pagina = ouvirAPagina()
    await usuario.click(botao())
    await usuario.keyboard('{Escape}')
    pagina.parar()
    expect(pagina.teclas).not.toContain('Escape')
  })

  it('Esc fecha mesmo quando o foco saiu do campo (clique numa area vazia do menu)', async () => {
    const usuario = userEvent.setup()
    montar()
    const pagina = ouvirAPagina()
    await usuario.click(botao())
    ;(document.activeElement as HTMLElement).blur() // o foco vai para a pagina, como num clique em area vazia
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    pagina.parar()
    expect(screen.queryByRole('dialog', { name: 'Macros' })).toBeNull()
    expect(pagina.teclas).not.toContain('Escape')
  })

  it('com o menu FECHADO, Esc segue normalmente para a tela', async () => {
    const usuario = userEvent.setup()
    montar()
    const pagina = ouvirAPagina()
    await usuario.keyboard('{Escape}')
    pagina.parar()
    expect(pagina.teclas).toContain('Escape')
  })

  it('digitar na busca continua sem acionar os atalhos da tela de tras (como antes)', async () => {
    const usuario = userEvent.setup()
    montar()
    const pagina = ouvirAPagina()
    await usuario.click(botao())
    await usuario.keyboard('car')
    pagina.parar()
    expect((screen.getByPlaceholderText('Procurar macro…') as HTMLInputElement).value).toBe('car')
    expect(pagina.teclas).toEqual([])
  })

  it('depois de fechar com Esc, o menu abre de novo e uma segunda tecla Esc na tela nao e engolida', async () => {
    const usuario = userEvent.setup()
    montar()
    await usuario.click(botao())
    await usuario.keyboard('{Escape}')
    const pagina = ouvirAPagina()
    await usuario.keyboard('{Escape}') // menu ja fechado: a tecla e da tela
    pagina.parar()
    expect(pagina.teclas).toEqual(['Escape'])
    await usuario.click(botao())
    expect(screen.getByRole('dialog', { name: 'Macros' })).toBeTruthy()
  })
})
