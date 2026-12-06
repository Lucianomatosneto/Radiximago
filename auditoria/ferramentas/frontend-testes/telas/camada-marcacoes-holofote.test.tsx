// @vitest-environment jsdom
//
// BUG-30 (relatorio de 06/12/2026): ligado pelo botao, sem marcacao em
// destaque, o holofote nao escurecia nada. Agora escurece fora de TODAS as
// marcacoes visiveis (com uma em destaque, so fora dela).
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CamadaMarcacoes from '../../../../frontend/src/components/detalhe/CamadaMarcacoes'
import { montarTela } from './apoio/montar'

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { constructor(private cb: () => void) {} observe() { this.cb() } disconnect() {} })
  HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const marcas = [
  { tipo: 'oval', x: 0.1, y: 0.1, largura: 0.2, altura: 0.2 },
  { tipo: 'retangulo', x: 0.6, y: 0.5, largura: 0.2, altura: 0.2 },
] as never[]

it('holofote ligado sem destaque escurece fora de todas as marcacoes', () => {
  const { container } = montarTela(<CamadaMarcacoes marcacoes={marcas} holofoteLigado />)
  const mascara = container.querySelector('mask')
  expect(mascara).not.toBeNull()
  // um buraco claro para cada marcacao
  expect(mascara!.querySelectorAll('path[fill="black"]').length).toBe(2)
  expect(container.querySelector('rect[mask]')).not.toBeNull()
})

it('holofote desligado nao escurece', () => {
  const { container } = montarTela(<CamadaMarcacoes marcacoes={marcas} holofoteLigado={false} />)
  expect(container.querySelector('rect[mask]')).toBeNull()
})
