// RDX-364: tinta que parece fora do dente. Exames artificiais. Os tamanhos em `REFERENCIA` sao os da conta do ensaio
// (Python, com o scipy.ndimage), nos mesmos exames: a da tela tem de apontar os mesmos pedacos.
import { describe, expect, it } from 'vitest'
import { empacotarVoxels, desempacotarVoxels } from '../../../../frontend/src/lib/segmentacao3d'
import { sugerirTintaFora } from '../../../../frontend/src/lib/tintaFora'
import { exame, type Opcoes, type Trio } from './denteDePintura'

const sugerir = (e: ReturnType<typeof exame>) => sugerirTintaFora(e.tinta, e.tons, e.dimensoes, e.espacamento)

const REFERENCIA: [string, Opcoes, number[]][] = [
  ['borrao no osso', { borrao: [4.6, 0, 1] }, [380]],
  ['com ruido', { borrao: [4.6, 0, 1], ruido: 150 }, [380]],
  ['borrao tao denso quanto o dente', { borrao: [0, 4.9, -3], ponte: true, raioDoBorrao: 1.1, ruido: 80 }, [206]],
  ['aba fina e densa', { aba: true }, [340]],
  ['ponto de 0,2 mm', { espacamento: [0.2, 0.2, 0.2], borrao: [-4.4, 0.5, 4], ruido: 100 }, [905]],
  ['corte mais grosso, com canal', { espacamento: [0.25, 0.25, 0.5], borrao: [3.4, 1, -6], canal: true, ruido: 100 }, [328]],
]

describe('tinta fora do dente', () => {
  it.each(REFERENCIA)('%s: os mesmos pedacos da conta do ensaio', (_nome, opcoes, tamanhos) => {
    expect(sugerir(exame(opcoes))!.pedacos.map((p) => p.voxels.length)).toEqual(tamanhos)
  })

  it('dente bem pintado: nenhuma sugestao, com ruido, e tambem com canal', () => {
    for (const o of [{}, { ruido: 250 }, { canal: true }, { canal: true, ruido: 250 }, { espacamento: [0.2, 0.2, 0.2] as Trio }]) expect(sugerir(exame(o)), JSON.stringify(o)).toEqual({ pedacos: [], aMais: 0 })
  })

  it('RDX-381: canal pintado que sai pela ponta da raiz nao e apontado, com a escala certa ou errada; o borrao continua sendo', () => {
    for (const raio of [0.5, 0.9]) for (const borrao of [null, [4.6, 0, 1]] as (Trio | null)[]) {
      const e = exame({ borrao, ruido: 100 })
      const [nx, ny] = e.dimensoes
      e.tons.forEach((_, i) => {
        const p = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))].map((c, k) => (c - e.dimensoes[k] / 2) * 0.3)
        if (e.dente[i] && Math.hypot(p[0], p[1]) < raio && p[2] < 4) e.tons[i] -= 1200
      })
      for (const mm of [0.3, 1]) {
        const { pedacos } = sugerirTintaFora(e.tinta, e.tons, e.dimensoes, [mm, mm, mm])!
        const doDente = pedacos.filter((p) => p.voxels.reduce((a, i) => a + e.dente[i], 0) > p.voxels.length / 2)
        expect([pedacos.length, doDente.length], `canal ${raio}, ponto ${mm}`).toEqual([borrao ? 1 : 0, 0])
      }
    }
  })

  it('o borrao no osso e apontado, e quase nada do dente vai junto; o meio dele fica nele', () => {
    const e = exame({ borrao: [4.6, 0, 1], ruido: 150 })
    const { pedacos } = sugerir(e)!
    expect(pedacos).toHaveLength(1)
    const [p] = pedacos
    expect([...p.voxels].filter((i) => e.dente[i]).length / p.voxels.length).toBeLessThan(0.1)
    expect([...p.voxels]).toContain(p.centro[0] + e.dimensoes[0] * (p.centro[1] + e.dimensoes[1] * p.centro[2]))
    expect(p.centro[0]).toBeGreaterThan(e.dimensoes[0] / 2)
  })

  it('so aponta: a pintura recebida nao muda', () => {
    const e = exame({ borrao: [4.6, 0, 1] })
    const antes = e.tinta.slice()
    sugerir(e)
    expect(e.tinta).toEqual(antes)
  })

  it('pintura fina demais, sem tom, ou tons que nao combinam: nao sugere nada', () => {
    const e = exame()
    const fina = e.tinta.map((t, i) => (t && i % e.dimensoes[0] === Math.round(e.dimensoes[0] / 2) ? 1 : 0))
    expect(sugerirTintaFora(fina, e.tons, e.dimensoes, e.espacamento)).toBeNull()
    expect(sugerirTintaFora(new Uint8Array(e.tinta.length), e.tons, e.dimensoes, e.espacamento)).toBeNull()
    expect(sugerirTintaFora(e.tinta, e.tons.map(() => -800), e.dimensoes, e.espacamento)).toBeNull()
    expect(sugerirTintaFora(e.tinta, e.tons.slice(1), e.dimensoes, e.espacamento)).toBeNull()
  })

  it('mostra no maximo 6, os maiores, e diz quantos ficaram', () => {
    const e = exame()
    const [nx, ny] = e.dimensoes
    for (let k = 0; k < 8; k++) for (let z = 0; z < 5 + k; z++) for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) e.tinta[x + 1 + (k % 2) * (nx - 7) + nx * (y + 1 + (k & 2 ? ny - 7 : 0) + ny * (z + 2 + (k & 4 ? 40 : 0)))] = 1
    const r = sugerir(e)!
    expect(r.aMais).toBe(2)
    const t = r.pedacos.map((p) => p.voxels.length)
    expect(t).toHaveLength(6)
    expect(t).toEqual([...t].sort((a, b) => b - a))
  })

  it('o pedaco vai ao servidor no formato em que a pintura vem', () => {
    const v = Uint8Array.from({ length: 70_001 }, (_, i) => (i % 3 === 0 || i % 7 === 0 ? 1 : 0))
    expect(desempacotarVoxels(empacotarVoxels(v), v.length)).toEqual(v)
  })
})
