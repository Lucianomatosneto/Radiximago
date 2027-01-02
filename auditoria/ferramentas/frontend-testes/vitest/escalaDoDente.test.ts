// RDX-383 e RDX-381: exame nao calibrado que declara o ponto maior do que e (o 2411: 1,00 mm no lugar de 0,27). Exames artificiais.
import { describe, expect, it } from 'vitest'
import { completarTinta } from '../../../../frontend/src/lib/completarTinta'
import { escalaDaConta, escalaEstranha, tamanhoDaTinta } from '../../../../frontend/src/lib/escalaDoDente'
import { distancia2 } from '../../../../frontend/src/lib/superficie3d'
import { sugerirTintaFora } from '../../../../frontend/src/lib/tintaFora'
import { exame, type Opcoes, type Trio } from './denteDePintura'

const REAL: Trio = [0.27, 0.27, 0.27]
const UM: Trio = [1, 1, 1]
const declara = (e: ReturnType<typeof exame>, espacamento_mm: Trio, calibrado: boolean | null = false) => ({ calibrado, espacamento_mm, dimensoes: e.dimensoes })
const real = (o: Opcoes = {}) => exame({ ...o, espacamento: REAL })
const quantos = (v: Uint8Array) => v.reduce((a, b) => a + b, 0)

describe('a escala do exame serve para um dente?', () => {
  it('ponto de 1,00 mm, nao calibrado: a conta vai em pontos, e faz o que faria com o tamanho certo', () => {
    const aba = real({ aba: true })
    const escala = escalaDaConta(declara(aba, UM), aba.tinta)
    expect(escala).toEqual({ espacamento: [0.3, 0.3, 0.3], emPontos: 'escalaEstranha' })
    const fora = (mm: Trio) => sugerirTintaFora(aba.tinta, aba.tons, aba.dimensoes, mm)!.pedacos.map((p) => p.voxels.length)
    expect(fora(UM)).toEqual([]) // o defeito: a aba fina passava sem aviso
    expect(fora(escala.espacamento)).toEqual(fora(REAL))

    const e = real()
    const fundo = distancia2((i) => !e.dente[i], e.dimensoes, [1, 1, 1])
    const pedido = { ...e, ocupados: null, tinta: e.dente.map((d, i) => (d && Math.sqrt(fundo[i]) * 0.27 > 0.5 ? 1 : 0)) }
    const novos = (espacamento: Trio) => completarTinta({ ...pedido, espacamento })
    expect(quantos(novos(UM) ?? new Uint8Array())).toBe(0) // o defeito: nada a propor
    const certo = novos(escalaDaConta(declara(e, UM), pedido.tinta).espacamento)!
    expect(quantos(certo)).toBeGreaterThan(0.9 * quantos(novos(REAL)!))
    expect(certo.some((v, i) => v && !e.dente[i])).toBe(false)
  })

  it('calibrado, sem saber, ou com tamanho de dente: fica em milimetros, como antes', () => {
    const e = real()
    for (const [mm, calibrado] of [[UM, true], [UM, null], [REAL, false], [[0.5, 0.5, 0.5], false], [[0.15, 0.15, 0.15], false]] as [Trio, boolean | null][]) {
      expect(escalaDaConta(declara(e, mm, calibrado), e.tinta), `${mm} ${calibrado}`).toEqual({ espacamento: mm, emPontos: null })
    }
  })

  it('um pedaco pequeno do dente nao engana: ponto maior que o alcance da conta tambem vai em pontos', () => {
    const e = real()
    const coroa = e.tinta.map((t, i) => (t && Math.floor(i / (e.dimensoes[0] * e.dimensoes[1])) > 70 ? 1 : 0))
    expect(Math.max(...tamanhoDaTinta(coroa, e.dimensoes, UM))).toBeLessThan(40)
    expect(escalaDaConta(declara(e, UM), coroa).emPontos).toBe('escalaEstranha')
    expect(escalaEstranha({ calibrado: false, espacamento_mm: [0.6, 0.6, 0.6] }, [20, 9, 9])).toBe(false)
    expect(escalaEstranha({ calibrado: false, espacamento_mm: [0.6, 0.6, 0.6] }, [41, 9, 9])).toBe(true)
  })

  it('tinta respingada longe, em exame de ponto fino, nao muda a escala', () => {
    expect(escalaEstranha({ calibrado: false, espacamento_mm: [0.2, 0.2, 0.2] }, [60, 9, 9])).toBe(false)
  })

  it('corte mais grosso que o ponto: a proporcao continua; sem o tamanho do pixel: pontos, com o motivo certo', () => {
    const e = real()
    const grosso = escalaDaConta(declara(e, [1, 1, 2]), e.tinta).espacamento
    grosso.forEach((v, k) => expect(v).toBeCloseTo([0.3, 0.3, 0.6][k]))
    expect(escalaDaConta({ ...declara(e, UM), pixel_provisorio: true }, e.tinta)).toEqual({ espacamento: [0.3, 0.3, 0.3], emPontos: 'semTamanho' })
  })

  it('o tamanho da tinta e de ponta a ponta; sem tinta, zero', () => {
    const t = new Uint8Array(60)
    t[0] = 1
    t[59] = 1
    expect(tamanhoDaTinta(t, [3, 4, 5], [1, 2, 0.5])).toEqual([3, 8, 2.5])
    expect(tamanhoDaTinta(new Uint8Array(60), [3, 4, 5], UM)).toEqual([0, 0, 0])
  })
})
