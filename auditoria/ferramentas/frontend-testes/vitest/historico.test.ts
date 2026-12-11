// Histórico de desfazer/refazer (11/12/2026): lógica pura da pilha, sem o motor.
import { describe, expect, it } from 'vitest'
import { Historico } from '../../../../frontend/src/lib/estacao/historico'

describe('Historico (desfazer/refazer)', () => {
  it('começa vazio: nada a desfazer nem refazer', () => {
    const h = new Historico<string>()
    expect(h.estado).toEqual({ podeDesfazer: false, podeRefazer: false })
    expect(h.desfazer()).toBeNull()
    expect(h.refazer()).toBeNull()
  })

  it('iniciar guarda a base só na 1ª vez', () => {
    const h = new Historico<string>()
    h.iniciar('a')
    h.iniciar('b') // a 2ª chamada não troca a base
    h.registrar('c')
    expect(h.estado).toEqual({ podeDesfazer: true, podeRefazer: false })
    expect(h.desfazer()).toBe('a') // volta para a base 'a', não 'b'
  })

  it('registrar, desfazer e refazer andam na pilha', () => {
    const h = new Historico<string>()
    h.iniciar('base')
    h.registrar('1')
    h.registrar('2')
    expect(h.estado).toEqual({ podeDesfazer: true, podeRefazer: false })
    expect(h.desfazer()).toBe('1')
    expect(h.desfazer()).toBe('base')
    expect(h.desfazer()).toBeNull() // já na base
    expect(h.estado).toEqual({ podeDesfazer: false, podeRefazer: true })
    expect(h.refazer()).toBe('1')
    expect(h.refazer()).toBe('2')
    expect(h.refazer()).toBeNull()
  })

  it('uma ação nova depois de desfazer descarta o refazer pendente', () => {
    const h = new Historico<string>()
    h.iniciar('base')
    h.registrar('1')
    h.registrar('2')
    h.desfazer() // volta para '1'
    h.registrar('3') // ramo novo: descarta o '2'
    expect(h.estado).toEqual({ podeDesfazer: true, podeRefazer: false })
    expect(h.refazer()).toBeNull()
    expect(h.desfazer()).toBe('1')
  })
})
