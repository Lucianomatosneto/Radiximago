// @vitest-environment jsdom
//
// TEMA VISUAL (frontend/src/lib/visual.ts) - a logica que decide entre o
// visual "classico" (padrao) e o "novo", DIMENSAO SEPARADA do claro/escuro.
// Aqui so testamos as regras puras (sem montar tela): o que fica salvo no
// navegador, qual e o padrao lido do <html>, qual tema aparece, a ordem do
// botao e o script que roda antes da 1a pintura. jsdom da localStorage e
// document de verdade.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  SCRIPT_VISUAL_INICIAL,
  aplicarVisual,
  preferenciaVisualSalva,
  proximaPreferenciaVisual,
  salvarVisual,
  visualEfetivo,
  visualPadrao,
} from '../../../../frontend/src/lib/visual'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-visual')
  document.documentElement.removeAttribute('data-visual-padrao')
})
afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-visual')
  document.documentElement.removeAttribute('data-visual-padrao')
})

describe('preferencia salva no navegador', () => {
  it('sem escolha: segue o padrao', () => {
    expect(preferenciaVisualSalva()).toBe('padrao')
  })
  it('le a escolha valida salva', () => {
    localStorage.setItem('visual', 'novo')
    expect(preferenciaVisualSalva()).toBe('novo')
    localStorage.setItem('visual', 'classico')
    expect(preferenciaVisualSalva()).toBe('classico')
  })
  it('valor invalido salvo vira "padrao" (protege contra lixo)', () => {
    localStorage.setItem('visual', 'arco-iris')
    expect(preferenciaVisualSalva()).toBe('padrao')
  })
  it('salvar "padrao" apaga a chave; salvar um tema grava', () => {
    salvarVisual('novo')
    expect(localStorage.getItem('visual')).toBe('novo')
    salvarVisual('padrao')
    expect(localStorage.getItem('visual')).toBeNull()
  })
})

describe('padrao do sistema (lido do <html>)', () => {
  it('sem o atributo: classico', () => {
    expect(visualPadrao()).toBe('classico')
  })
  it('le data-visual-padrao quando presente', () => {
    document.documentElement.setAttribute('data-visual-padrao', 'novo')
    expect(visualPadrao()).toBe('novo')
  })
  it('atributo invalido: cai para classico', () => {
    document.documentElement.setAttribute('data-visual-padrao', 'xyz')
    expect(visualPadrao()).toBe('classico')
  })
})

describe('tema efetivo', () => {
  it('"padrao" usa o padrao do sistema', () => {
    expect(visualEfetivo('padrao', 'classico')).toBe('classico')
    expect(visualEfetivo('padrao', 'novo')).toBe('novo')
  })
  it('escolha explicita vence o padrao', () => {
    expect(visualEfetivo('novo', 'classico')).toBe('novo')
    expect(visualEfetivo('classico', 'novo')).toBe('classico')
  })
})

describe('aplicar no <html>', () => {
  it('poe o atributo data-visual', () => {
    aplicarVisual('novo')
    expect(document.documentElement.getAttribute('data-visual')).toBe('novo')
  })
  it('nao repete se ja esta igual (idempotente)', () => {
    document.documentElement.setAttribute('data-visual', 'classico')
    aplicarVisual('classico')
    expect(document.documentElement.getAttribute('data-visual')).toBe('classico')
  })
})

describe('ordem do botao (proxima escolha)', () => {
  it('padrao classico: padrao -> novo -> classico(fixo) -> padrao', () => {
    expect(proximaPreferenciaVisual('padrao', 'classico')).toBe('novo')
    expect(proximaPreferenciaVisual('novo', 'classico')).toBe('classico')
    expect(proximaPreferenciaVisual('classico', 'classico')).toBe('padrao')
  })
  it('padrao novo: padrao -> classico -> novo(fixo) -> padrao', () => {
    expect(proximaPreferenciaVisual('padrao', 'novo')).toBe('classico')
    expect(proximaPreferenciaVisual('classico', 'novo')).toBe('novo')
    expect(proximaPreferenciaVisual('novo', 'novo')).toBe('padrao')
  })
})

describe('script de pre-pintura', () => {
  it('a escolha salva vence o padrao', () => {
    // o React deixou so o data-visual-padrao; o script define o data-visual
    document.documentElement.setAttribute('data-visual-padrao', 'classico')
    localStorage.setItem('visual', 'novo')
    // roda o mesmo script que vai no <head> (lib/visual.ts)
    new Function(SCRIPT_VISUAL_INICIAL)()
    expect(document.documentElement.getAttribute('data-visual')).toBe('novo')
  })
  it('sem escolha salva: usa o padrao do servidor (classico)', () => {
    document.documentElement.setAttribute('data-visual-padrao', 'classico')
    new Function(SCRIPT_VISUAL_INICIAL)()
    expect(document.documentElement.getAttribute('data-visual')).toBe('classico')
  })
  it('sem escolha salva e padrao novo: usa novo', () => {
    document.documentElement.setAttribute('data-visual-padrao', 'novo')
    new Function(SCRIPT_VISUAL_INICIAL)()
    expect(document.documentElement.getAttribute('data-visual')).toBe('novo')
  })
  it('sem padrao definido: cai para classico', () => {
    new Function(SCRIPT_VISUAL_INICIAL)()
    expect(document.documentElement.getAttribute('data-visual')).toBe('classico')
  })
})
