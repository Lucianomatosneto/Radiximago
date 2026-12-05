// Protocolos de 1 clique (05/12/2026): dados coerentes com o resto da Estacao
import { describe, expect, it } from 'vitest'
import { PROTOCOLOS } from '../../../../frontend/src/lib/estacao/protocolos'
import { JANELAS } from '../../../../frontend/src/lib/estacao/escala'
import { PREDEFINICOES_3D } from '../../../../frontend/src/lib/estacao/transferencia'

describe('protocolos', () => {
  it('cada protocolo usa janela, predefinicao 3D e espessura que existem', () => {
    const janelas = JANELAS.map((j) => j.chave as string)
    expect(new Set(PROTOCOLOS.map((p) => p.chave)).size).toBe(PROTOCOLOS.length)
    for (const p of PROTOCOLOS) {
      expect(janelas).toContain(p.janela)
      expect(PREDEFINICOES_3D).toContain(p.predefinicao3d)
      expect(p.espessuraMm).toBeGreaterThanOrEqual(0)
      expect(p.espessuraMm).toBeLessThanOrEqual(20)
      expect(['quatro', 'principal', 'tres', 'um']).toContain(p.layout)
    }
  })
})
