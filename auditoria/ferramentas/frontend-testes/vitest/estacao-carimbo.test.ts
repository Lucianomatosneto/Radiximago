/**
 * METROLOGIA M2 — carimbo do rodapé da exportação (código REAL do Radix).
 *
 * desenharCarimbos é usado pela foto e pelo vídeo: garante que os dois formatos
 * levam a marca d'água E a escala. Aqui usamos um ctx falso que registra as
 * chamadas de fillText.
 */
import { describe, it, expect } from 'vitest'
import { desenharCarimbos } from '../../../../frontend/src/lib/estacao/carimbo'

function ctxFalso() {
  const textos: string[] = []
  const ctx = {
    font: '', textAlign: 'start' as CanvasTextAlign, textBaseline: 'alphabetic' as CanvasTextBaseline,
    fillStyle: '' as string, fillText: (t: string) => textos.push(t),
  }
  return { ctx, textos }
}

describe('desenharCarimbos', () => {
  it('carimba a marca d\'água (direita) e a escala (esquerda)', () => {
    const { ctx, textos } = ctxFalso()
    desenharCarimbos(ctx, 800, 600, 'pixel do exame: 0,30 × 0,30 mm', 'Rádix Imago · uso educacional')
    // cada texto é desenhado 2x (sombra + claro)
    expect(textos.filter((t) => t === 'pixel do exame: 0,30 × 0,30 mm')).toHaveLength(2)
    expect(textos.filter((t) => t === 'Rádix Imago · uso educacional')).toHaveLength(2)
  })

  it('escala desconhecida também é carimbada (nunca some)', () => {
    const { ctx, textos } = ctxFalso()
    desenharCarimbos(ctx, 800, 600, 'escala desconhecida', 'marca')
    expect(textos).toContain('escala desconhecida')
    expect(textos.some((t) => t.includes('mm'))).toBe(false)
  })
})
