// @vitest-environment jsdom
//
// CAMADA DE MARCACOES do visor 2D nativo (13/12/2026):
// frontend/src/components/visualizador/CamadaMarcacoesNativo.tsx. Desenha as
// marcacoes (curador + sugeridas) usando a MESMA geometria do Radix, com o
// `paraTela` vindo do visor (aqui, um visor FALSO que projeta 0-1 -> 0-100).
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import CamadaMarcacoesNativo from '../../../../frontend/src/components/visualizador/CamadaMarcacoesNativo'
import type { Marcacao } from '../../../../frontend/src/lib/marcacoes'
import type { Visor2d, VistaVisor2d } from '../../../../frontend/src/lib/estacao/motor2d'

function visorFalso(vista: VistaVisor2d | null): Visor2d {
  return {
    vista: () => vista,
    assinarVista: () => () => {},
    aplicarFerramenta: () => {},
    girar: () => {},
    destruir: () => {},
  } as Visor2d
}
const VISTA: VistaVisor2d = {
  paraTela: (rx, ry) => [rx * 100, ry * 100],
  telaParaImagem: (x, y) => [x / 100, y / 100],
  largura: 100,
  altura: 100,
}
const OVAL: Marcacao = { id: 'c1', tipo: 'oval', x: 0.1, y: 0.1, largura: 0.2, altura: 0.2, achado: 'carie' }
const SETA: Marcacao = { id: 's1', tipo: 'seta', x1: 0.4, y1: 0.4, x2: 0.5, y2: 0.5 }

afterEach(() => cleanup())

describe('CamadaMarcacoesNativo', () => {
  it('desenha curador + sugeridas quando mostrar=true (um selo por marcacao)', () => {
    const { container } = render(
      <CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[OVAL]} sugeridas={[SETA]} mostrar />,
    )
    expect(container.querySelector('svg')).toBeTruthy()
    expect(container.querySelectorAll('circle').length).toBe(2)
  })

  it('holofote: escurece fora da marcacao (mascara + retangulo escuro) so com holofote=true', () => {
    const semHolo = render(<CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[OVAL]} mostrar />)
    expect(semHolo.container.querySelector('mask')).toBeNull()
    cleanup()
    const comHolo = render(<CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[OVAL]} mostrar holofote />)
    expect(comHolo.container.querySelector('mask')).toBeTruthy()
    const temRetEscuro = Array.from(comHolo.container.querySelectorAll('rect')).some((r) => r.getAttribute('mask'))
    expect(temRetEscuro).toBe(true)
  })

  it('pessoais: desenha em ambar e aparece mesmo com mostrar=false (com descritor na dica)', () => {
    const PESS: Marcacao = { id: 'p1', tipo: 'oval', x: 0.6, y: 0.6, largura: 0.2, altura: 0.2, achado_rotulo: 'Cárie em dentina' }
    const { container } = render(
      <CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[OVAL]} pessoais={[PESS]} mostrar={false} />,
    )
    // curador escondido (mostrar=false); a pessoal aparece => 1 selo, em ambar
    const circulos = [...container.querySelectorAll('circle')]
    expect(circulos.length).toBe(1)
    expect(circulos[0].getAttribute('fill')).toBe('#FBBF24')
    // a dica (tooltip) traz o descritor
    expect([...container.querySelectorAll('title')].some((t) => (t.textContent ?? '').includes('Cárie em dentina'))).toBe(true)
  })

  it('mostrar=false: esconde as do curador, mantem as sugeridas (tracejadas)', () => {
    const { container } = render(
      <CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[OVAL]} sugeridas={[SETA]} mostrar={false} />,
    )
    expect(container.querySelectorAll('circle').length).toBe(1)
    const tracejada = [...container.querySelectorAll('path')].some((p) => p.getAttribute('stroke-dasharray'))
    expect(tracejada).toBe(true)
  })

  it('hover: cada marcação ganha um <title> com o descritor usado (achado_rotulo)', () => {
    const comRotulo: Marcacao = { ...OVAL, achado_rotulo: 'Cárie em dentina' }
    const { container } = render(
      <CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[comRotulo]} mostrar />,
    )
    const titulos = Array.from(container.querySelectorAll('title')).map((el) => el.textContent)
    expect(titulos.some((texto) => texto?.includes('Cárie em dentina'))).toBe(true)
    // o grupo da marcação recebe o mouse (pointer-events) para o tooltip funcionar
    const grupo = container.querySelector('title')?.parentElement as unknown as SVGGElement
    expect((grupo as unknown as HTMLElement).style.pointerEvents).toBe('auto')
  })

  it('sem vista (visor vazio): nao desenha nada', () => {
    const { container } = render(
      <CamadaMarcacoesNativo visor={visorFalso(null)} marcacoes={[OVAL]} sugeridas={[]} mostrar />,
    )
    expect(container.querySelector('svg')).toBeNull()
  })
})
