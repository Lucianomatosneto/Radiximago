// @vitest-environment node
//
// MOTOR 2D (13/12/2026): monta uma serie numa pilha (StackViewport) do
// Cornerstone. Aqui o Cornerstone e SIMULADO (o motor de verdade precisa de
// canvas/WebGL): confere-se que a pilha e montada, que trocar a ferramenta
// ativa o botao esquerdo e que destruir desliga grupo e motor.
import { describe, it, expect, vi, beforeEach } from 'vitest'

// vi.mock e icado para o topo do arquivo; por isso os dublês do Cornerstone
// precisam nascer dentro de vi.hoisted (que roda antes), senao o mock nao os ve.
const h = vi.hoisted(() => {
  const chamadas = {
    enableElement: [] as { type: string }[],
    setStack: [] as { ids: string[]; i?: number }[],
    ativadas: [] as { nome: string; bind: unknown[] }[],
    passivas: [] as string[],
    grupoDestruido: [] as string[],
    motorDestruido: 0,
    rot: 0,
    rotacoes: [] as number[],
  }
  const vpFake = {
    setStack: async (ids: string[], i?: number) => { chamadas.setStack.push({ ids, i }) },
    render: () => {},
    getRotation: () => chamadas.rot,
    setRotation: (g: number) => { chamadas.rot = g; chamadas.rotacoes.push(g) },
  }
  const grupoFake = {
    addViewport: () => {},
    addTool: () => {},
    setToolActive: (nome: string, opc: { bindings: unknown[] }) => chamadas.ativadas.push({ nome, bind: opc.bindings }),
    setToolPassive: (nome: string) => chamadas.passivas.push(nome),
  }
  class RenderingEngineFake {
    enableElement(opc: { type: string }) { chamadas.enableElement.push(opc) }
    getViewport() { return vpFake }
    destroy() { chamadas.motorDestruido += 1 }
  }
  return { chamadas, grupoFake, RenderingEngineFake }
})

vi.mock('../../../../frontend/src/lib/estacao/motor', () => ({
  iniciarMotor: async () => {},
  core: { RenderingEngine: h.RenderingEngineFake, Enums: { ViewportType: { STACK: 'stack' } } },
  tools: {
    Enums: { MouseBindings: { Primary: 1, Secondary: 2, Auxiliary: 4, Wheel: 'wheel' } },
    ToolGroupManager: {
      createToolGroup: () => h.grupoFake,
      destroyToolGroup: (id: string) => h.chamadas.grupoDestruido.push(id),
    },
  },
  FERRAMENTAS: { janela: 'WindowLevel', mover: 'Pan', zoom: 'Zoom', cortes: 'StackScroll', distancia: 'Length', angulo: 'Angle' },
}))

import { montarVisor2d } from '../../../../frontend/src/lib/estacao/motor2d'

const elemento = {} as unknown as HTMLDivElement
const c = h.chamadas

describe('montarVisor2d', () => {
  beforeEach(() => {
    c.enableElement.length = 0
    c.setStack.length = 0
    c.ativadas.length = 0
    c.passivas.length = 0
    c.grupoDestruido.length = 0
    c.motorDestruido = 0
    c.rot = 0
    c.rotacoes.length = 0
  })

  it('monta a pilha e deixa a janela (brilho/contraste) no botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a', 'b'])
    expect(c.enableElement[0].type).toBe('stack')
    expect(c.setStack[0]).toEqual({ ids: ['a', 'b'], i: 0 })
    const janela = c.ativadas.find((a) => a.nome === 'WindowLevel')
    expect(janela?.bind).toEqual([{ mouseButton: 1 }])
    const cortes = c.ativadas.find((a) => a.nome === 'StackScroll')
    expect(cortes?.bind).toEqual([{ mouseButton: 'wheel' }])
    visor.destruir()
  })

  it('aplicarFerramenta(zoom) poe o zoom no botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.ativadas.length = 0
    visor.aplicarFerramenta('zoom')
    const zoom = c.ativadas.find((a) => a.nome === 'Zoom')
    expect(zoom?.bind).toEqual([{ mouseButton: 1 }])
    visor.destruir()
  })

  it('aplicarFerramenta(cortes) mantem a roda e ganha o botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.ativadas.length = 0
    visor.aplicarFerramenta('cortes')
    const cortes = c.ativadas.find((a) => a.nome === 'StackScroll')
    expect(cortes?.bind).toEqual([{ mouseButton: 1 }, { mouseButton: 'wheel' }])
    visor.destruir()
  })

  it('regua e angulo viram as ferramentas Length/Angle no botao esquerdo', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.ativadas.length = 0
    visor.aplicarFerramenta('regua')
    expect(c.ativadas.find((a) => a.nome === 'Length')?.bind).toEqual([{ mouseButton: 1 }])
    c.ativadas.length = 0
    visor.aplicarFerramenta('angulo')
    expect(c.ativadas.find((a) => a.nome === 'Angle')?.bind).toEqual([{ mouseButton: 1 }])
    visor.destruir()
  })

  it('girar soma ao giro atual e aplica no viewport', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    c.rotacoes.length = 0
    visor.girar(90)
    expect(c.rotacoes.at(-1)).toBe(90)
    visor.girar(90)
    expect(c.rotacoes.at(-1)).toBe(180)
    visor.girar(270) // (180 + 270) % 360 = 90
    expect(c.rotacoes.at(-1)).toBe(90)
    visor.destruir()
  })

  it('destruir desliga o grupo de ferramentas e o motor', async () => {
    const visor = await montarVisor2d(elemento, ['a'])
    visor.destruir()
    expect(c.grupoDestruido).toHaveLength(1)
    expect(c.motorDestruido).toBe(1)
  })
})
