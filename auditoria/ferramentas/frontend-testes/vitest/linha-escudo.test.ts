// RDX-157: a linha escudo, na tela e no servidor, tem de dar o mesmo resultado ponto por
// ponto: senao, a tela mostraria um traco que o servidor recusa.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tuboNoCorte, type PlanoDoCorte, type Tubo } from '../../../../frontend/src/lib/linhaEscudo'

interface Caso { escudo: Tubo; plano: PlanoDoCorte; corte: number; largura: number; altura: number; pontos_dentro: number; sha256: string }
const { casos } = JSON.parse(readFileSync(resolve(__dirname, '../../../../backend/tests/dados/linha_escudo.json'), 'utf8')) as { casos: Caso[] }

describe('linha escudo', () => {
  it('ha casos dos tres planos', () => {
    expect(new Set(casos.map((c) => c.plano))).toEqual(new Set(['axial', 'sagital', 'coronal']))
  })
  it.each(casos.map((c, i) => [`${i + 1}: ${c.plano}, ${c.largura} x ${c.altura}`, c] as const))('igual ao servidor, caso %s', (_, c) => {
    const m = tuboNoCorte(c.escudo, c.plano, c.corte, c.largura, c.altura)
    expect(m.reduce((a, v) => a + v, 0)).toBe(c.pontos_dentro)
    expect(createHash('sha256').update(m).digest('hex')).toBe(c.sha256)
  })
  it('fora dos cortes marcados nao pinta nada; as pontas valem', () => {
    const t: Tubo = { pontos: [[0.25, 0.25], [0.5, 0.25], [0.5, 0.75], [0.25, 0.75]], corte_inicial: 3, corte_final: 20, cortes: 30, linhas: 20, colunas: 40 }
    const quantos = [2, 3, 20, 21].map((z) => tuboNoCorte(t, 'axial', z, 40, 20).reduce((a, v) => a + v, 0))
    expect(quantos).toEqual([0, 100, 100, 0])
  })
})
