// @vitest-environment jsdom
//
// CAMADA DE MARCACOES do visor 2D nativo (13/12/2026):
// frontend/src/components/visualizador/CamadaMarcacoesNativo.tsx. Desenha as
// marcacoes (curador + sugeridas) usando a MESMA geometria do Radix, com o
// `paraTela` vindo do visor (aqui, um visor FALSO que projeta 0-1 -> 0-100).
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

// RDX-311: o que o OHIF fazia com as marcacoes nas Imagens selecionadas
describe('destacar e isolar uma marcacao do curador', () => {
  const OUTRA: Marcacao = { ...OVAL, id: 'c2', x: 0.6 }
  const montar = (p: { mostrar?: boolean; foco?: number | null; isolada?: number | null; holofote?: boolean; aoIsolar?: (i: number) => void }) =>
    render(<CamadaMarcacoesNativo visor={visorFalso(VISTA)} marcacoes={[OVAL, OUTRA]} sugeridas={[SETA]} mostrar {...p} />).container
  const numeros = (c: HTMLElement) => [...c.querySelectorAll('text')].map((x) => x.textContent)
  const destacada = (c: HTMLElement) => c.querySelector('[data-destacada] text')?.textContent ?? null

  it('em foco: vai para a frente, as outras ficam claras, e a sugerida não muda', () => {
    const c = montar({ foco: 0 })
    expect(numeros(c)).toEqual(['2', '1', '1']) // a outra, a sugerida, e a destacada por ultimo (por cima)
    expect(destacada(c)).toBe('1')
    expect([...c.querySelectorAll('svg > g')].map((g) => g.getAttribute('opacity'))).toEqual(['0.35', null, null])
  })
  it('em foco aparece mesmo com as marcações desligadas ou isolada outra', () => {
    expect(numeros(montar({}))).toEqual(['1', '2', '1']) // sem destaque, a ordem de sempre: curador e sugeridas
    cleanup()
    expect(numeros(montar({ mostrar: false, foco: 1 }))).toEqual(['1', '2'])
    cleanup()
    const c = montar({ isolada: 0, foco: 1 })
    expect(numeros(c)).toEqual(['1', '1', '2'])
    expect(destacada(c)).toBe('2')
  })
  it('isolada: só ela; se a lista encurtou, mostra todas; o holofote clareia só a destacada', () => {
    expect(numeros(montar({ isolada: 1 }))).toEqual(['1', '2'])
    cleanup()
    expect(numeros(montar({ isolada: 7 }))).toEqual(['1', '2', '1'])
    cleanup()
    expect(montar({ holofote: true }).querySelectorAll('mask path')).toHaveLength(2)
    cleanup()
    expect(montar({ holofote: true, foco: 1 }).querySelectorAll('mask path')).toHaveLength(1)
  })
  it('clicar numa marcação do curador pede para isolar; na sugerida, não', () => {
    const aoIsolar = vi.fn()
    const c = montar({ aoIsolar })
    const [, segunda, sugerida] = c.querySelectorAll('svg > g')
    fireEvent.click(sugerida)
    expect(aoIsolar).not.toHaveBeenCalled()
    fireEvent.click(segunda)
    expect(aoIsolar).toHaveBeenCalledWith(1)
  })
})
