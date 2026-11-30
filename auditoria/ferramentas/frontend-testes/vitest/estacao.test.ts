// Testes das funcoes puras da ESTACAO DE TRABALHO (30/11/2026, etapa 1a):
// escala do exame (conversao para HU), limiar automatico do osso (Otsu),
// janelas e letras de orientacao das bordas. Dados 100% sinteticos.
import { describe, expect, it } from 'vitest'
import {
  JANELAS,
  amostrar,
  escalaDoExame,
  faixaDaJanela,
  limiarOsso,
  paraExame,
  paraHu,
} from '../../../../frontend/src/lib/estacao/escala'
import { letraDoVetor, letrasDasBordas, produtoVetorial } from '../../../../frontend/src/lib/estacao/orientacao'

// volume sintetico "de aparelho" (0..4095): 30% ar, 50% partes moles, 20% osso
function volumeAparelho(): number[] {
  const v: number[] = []
  for (let i = 0; i < 30000; i++) v.push(i % 7) // ar ~ 0
  for (let i = 0; i < 50000; i++) v.push(1000 + (i % 41) - 20) // partes moles ~ 1000
  for (let i = 0; i < 20000; i++) v.push(2600 + (i % 201) - 100) // osso ~ 2600
  return v
}

describe('amostrar', () => {
  it('devolve os valores ordenados e ignora NaN', () => {
    expect(amostrar([3, Number.NaN, 1, 2])).toEqual([1, 2, 3])
  })
  it('limita o tamanho da amostra', () => {
    const grande = new Float32Array(1_000_000)
    expect(amostrar(grande, 1000).length).toBeLessThanOrEqual(1000)
  })
})

describe('escalaDoExame', () => {
  it('volume vazio ou plano = sem escala (ainda carregando)', () => {
    expect(escalaDoExame([])).toBeNull()
    expect(escalaDoExame(new Array(100).fill(5))).toBeNull()
  })
  it('exame ja em HU (ar perto de -1000) nao converte', () => {
    const hu = amostrar([...new Array(500).fill(-1000), ...new Array(500).fill(40), ...new Array(200).fill(1200)])
    expect(escalaDoExame(hu)).toEqual({ a: 1, b: 0, emHu: true })
  })
  it('exame do aparelho: ar vira -1000 HU e partes moles ~40 HU', () => {
    const e = escalaDoExame(amostrar(volumeAparelho()))
    expect(e).not.toBeNull()
    expect(e!.emHu).toBe(false)
    expect(paraHu(e!, 0)).toBeCloseTo(-1000, -1)
    expect(Math.abs(paraHu(e!, 1000) - 40)).toBeLessThan(60)
  })
  it('paraExame e paraHu sao inversas', () => {
    const e = { a: 0.9, b: 950, emHu: false }
    expect(paraHu(e, paraExame(e, 700))).toBeCloseTo(700)
  })
})

describe('limiarOsso (Otsu)', () => {
  it('fica entre as partes moles e o osso', () => {
    const ordenada = amostrar(volumeAparelho())
    const e = escalaDoExame(ordenada)!
    const limiar = limiarOsso(ordenada, e)
    // partes moles vao ate 1020 e o osso comeca em 2500
    expect(limiar).toBeGreaterThan(1020)
    expect(limiar).toBeLessThan(2500)
  })
  it('sem osso no exame cai no padrao de 400 HU', () => {
    const e = { a: 1, b: 0, emHu: true }
    expect(limiarOsso(amostrar(new Array(1000).fill(0)), e)).toBe(400)
  })
})

describe('janelas', () => {
  it('as quatro janelas padrao existem', () => {
    expect(JANELAS.map((j) => j.chave)).toEqual(['osso', 'partesMoles', 'dentes', 'implante'])
  })
  it('em HU a faixa e nivel +- largura/2', () => {
    expect(faixaDaJanela({ a: 1, b: 0, emHu: true }, 3000, 900)).toEqual({ lower: -600, upper: 2400 })
  })
  it('na escala do aparelho a faixa e convertida', () => {
    const e = { a: 1, b: 1000, emHu: false }
    expect(faixaDaJanela(e, 1000, 150)).toEqual({ lower: 650, upper: 1650 })
  })
})

describe('letras de orientacao', () => {
  it('eixos do paciente (LPS) em portugues e ingles', () => {
    expect(letraDoVetor([1, 0, 0])).toBe('E')
    expect(letraDoVetor([-1, 0, 0])).toBe('D')
    expect(letraDoVetor([0, -1, 0])).toBe('A')
    expect(letraDoVetor([0, 0, 1])).toBe('S')
    expect(letraDoVetor([1, 0, 0], 'en')).toBe('L')
    expect(letraDoVetor([-1, 0, 0], 'en')).toBe('R')
  })
  it('vetor obliquo usa o eixo dominante', () => {
    expect(letraDoVetor([0.3, 0.2, -0.9])).toBe('I')
  })
  it('produto vetorial', () => {
    expect(produtoVetorial([1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1])
  })
  it('axial em convencao radiologica: direita do paciente a esquerda da tela', () => {
    // camera axial do cornerstone: viewUp = -y (anterior), normal = -z
    const b = letrasDasBordas([0, -1, 0], [0, 0, -1])
    expect(b).toEqual({ cima: 'A', baixo: 'P', esquerda: 'D', direita: 'E' })
  })
  it('coronal: superior em cima', () => {
    const b = letrasDasBordas([0, 0, 1], [0, -1, 0])
    expect(b).toEqual({ cima: 'S', baixo: 'I', esquerda: 'D', direita: 'E' })
  })
})
