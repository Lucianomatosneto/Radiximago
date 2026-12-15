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

// ------------------------------------------------------------------ etapa 1c (3D avancado)
import {
  CAMERA_DA_VISTA, PREDEFINICOES_3D, SEM_RECORTE, VISTAS_3D, caixaDaTela, caixaParaRecorte, limiarPadrao, normalizarRecorte, planosDoRecorte, semRecorte, transferencia,
} from '../../../../frontend/src/lib/estacao/transferencia'
import { limiarAcima } from '../../../../frontend/src/lib/estacao/escala'

describe('3D: predefinicoes', () => {
  const hu = { a: 1, b: 0, emHu: true }
  const faixa: [number, number] = [-1000, 3000]
  it('limiar automatico de cada uma', () => {
    expect(limiarPadrao('osso', hu, 300, 1200)).toBe(300)
    expect(limiarPadrao('dentes', hu, 300, 1500)).toBe(1500)
    expect(limiarPadrao('dentes', hu, 300, null)).toBe(1200)
    expect(limiarPadrao('pele', hu, 300, null)).toBe(-500)
    expect(limiarPadrao('viasAereas', hu, 300, null)).toBe(-450)
    expect(limiarPadrao('mip', hu, 300, null)).toBe(300)
    // escala do aparelho: convertida
    expect(limiarPadrao('pele', { a: 1, b: 1000, emHu: false }, 0, null)).toBe(500)
  })
  it('osso/dentes/pele: invisivel abaixo do limiar, visivel acima', () => {
    for (const p of ['osso', 'dentes', 'pele'] as const) {
      const tf = transferencia(p, 400, faixa)
      expect(tf.mip).toBe(false)
      const abaixo = tf.opacidade.filter(([x]) => x <= 400)
      expect(abaixo.every(([, y]) => y === 0)).toBe(true)
      expect(tf.opacidade.at(-1)![1]).toBeGreaterThan(0.8)
      // cores crescentes no valor
      expect(tf.cor.map(([x]) => x)).toEqual([...tf.cor.map(([x]) => x)].sort((a, b) => a - b))
    }
  })
  it('vias aereas: o contrario (so o ar aparece, em azul)', () => {
    const tf = transferencia('viasAereas', -450, faixa)
    expect(tf.opacidade[0][1]).toBeGreaterThan(0)
    expect(tf.opacidade.filter(([x]) => x >= -450).every(([, y]) => y === 0)).toBe(true)
    expect(tf.cor[0][3]).toBe(1) // azul
  })
  it('MIP 3D: projecao de maxima intensidade em cinza', () => {
    const tf = transferencia('mip', 400, faixa)
    expect(tf.mip).toBe(true)
    expect(tf.opacidade.at(-1)).toEqual([3000, 1])
    expect(tf.cor.at(-1)).toEqual([3000, 1, 1, 1])
    expect(transferencia('mip', 5000, faixa).opacidade[1][0]).toBe(2999) // limiar acima do topo: preso
  })
  it('lista das predefinicoes e vistas', () => {
    expect(PREDEFINICOES_3D).toEqual(['osso', 'dentes', 'pele', 'viasAereas', 'mip'])
    expect(VISTAS_3D).toHaveLength(6)
    // normal e "cima" perpendiculares em todas as vistas
    for (const v of VISTAS_3D) {
      const { normal, cima } = CAMERA_DA_VISTA[v]
      expect(normal.reduce((s, x, i) => s + x * cima[i], 0)).toBe(0)
    }
  })
  it('limiar dos dentes: Otsu acima do osso', () => {
    const v: number[] = []
    for (let i = 0; i < 3000; i++) v.push(1500 + (i % 50)) // osso
    for (let i = 0; i < 1000; i++) v.push(2800 + (i % 50)) // dentes
    const ordenada = amostrar(v)
    const corte = limiarAcima(ordenada, 1400)!
    expect(corte).toBeGreaterThan(1550)
    expect(corte).toBeLessThan(2800)
    expect(limiarAcima(ordenada, 5000)).toBeNull()
  })
})

describe('3D: recorte', () => {
  it('normaliza: ordem, limites 0..1 e espessura minima', () => {
    expect(normalizarRecorte({ x: [0.8, 0.2], y: [-1, 2], z: [0.5, 0.5] })).toEqual({ x: [0.2, 0.8], y: [0, 1], z: [0.5, 0.52] })
    expect(normalizarRecorte({ x: [1, 1], y: [Number.NaN, Number.NaN], z: [0, 1] })).toEqual({ x: [0.98, 1], y: [0, 1], z: [0, 1] })
    expect(semRecorte(SEM_RECORTE)).toBe(true)
    expect(semRecorte({ ...SEM_RECORTE, z: [0.1, 1] })).toBe(false)
  })
  it('seis planos com a normal para dentro da caixa', () => {
    const planos = planosDoRecorte({ x: [0.25, 0.75], y: [0, 1], z: [0, 0.5] }, [11, 21, 5], (i) => i.map((v) => v * 2), {
      x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1],
    })
    expect(planos).toHaveLength(6)
    expect(planos[0]).toEqual({ origem: [5, 20, 2], normal: [1, 0, 0] })
    expect(planos[1]).toEqual({ origem: [15, 20, 2], normal: [-1, -0, -0] })
    expect(planos[5].origem[2]).toBe(4) // z: metade de 4 indices x 2 mm
    expect(planos[5].normal).toEqual([-0, -0, -1])
  })

  describe('caixaParaRecorte (caixa arrastada, Fase 2)', () => {
    const dims: [number, number, number] = [100, 200, 50]
    it('mexe so nos eixos com espessura (os do plano); o perpendicular mantem o atual', () => {
      // arrasto no axial: i e j variam, k fica quase igual (plano) -> so x e y mudam
      const r = caixaParaRecorte([20, 40, 25], [60, 160, 25], dims, SEM_RECORTE)
      expect(r.x).toEqual([0.2, 0.6])   // 20/100 .. 60/100
      expect(r.y).toEqual([0.2, 0.8])   // 40/200 .. 160/200
      expect(r.z).toEqual([0, 1])       // k nao variou -> mantem o atual
    })
    it('min/max resolve o espelho (arrastar em qualquer sentido)', () => {
      const r = caixaParaRecorte([60, 160, 25], [20, 40, 25], dims, SEM_RECORTE)
      expect(r.x).toEqual([0.2, 0.6])
      expect(r.y).toEqual([0.2, 0.8])
    })
    it('preserva o eixo nao arrastado a partir de um recorte ja existente', () => {
      const atual = { x: [0, 1], y: [0, 1], z: [0.3, 0.7] } as const
      // arrasto no coronal: i (x) e k (z) variam, j (y) fica -> y mantem o atual
      const r = caixaParaRecorte([10, 100, 10], [90, 100, 40], dims, atual)
      expect(r.x).toEqual([0.1, 0.9])
      expect(r.z).toEqual([0.2, 0.8])
      expect(r.y).toEqual([0, 1])
    })
    it('limites e espessura minima via normalizarRecorte', () => {
      const r = caixaParaRecorte([-10, 0, 25], [120, 10, 25], dims, SEM_RECORTE)
      expect(r.x).toEqual([0, 1])       // recortado a 0..1
      expect(r.y[0]).toBeGreaterThanOrEqual(0)
    })
    it('dimensao zero nao divide por zero (usa 1)', () => {
      const r = caixaParaRecorte([2, 40, 25], [8, 160, 25], [0, 200, 50], SEM_RECORTE)
      expect(r.y).toEqual([0.2, 0.8])   // eixo y normal
      expect(r.x).toEqual([0, 1])       // dim x = 0: nao atualiza (sem span util), mantem atual
    })
    it('arrasto sem span em nenhum eixo mantem o recorte atual', () => {
      const atual = { x: [0.1, 0.9], y: [0.2, 0.8], z: [0.3, 0.7] } as const
      const r = caixaParaRecorte([50, 100, 25], [50, 100, 25], dims, atual)
      expect(r).toEqual(normalizarRecorte(atual))
    })
    it('sagital: so Y e Z mudam (X perpendicular mantem o atual)', () => {
      const atual = { x: [0.25, 0.75], y: [0, 1], z: [0, 1] } as const
      const r = caixaParaRecorte([30, 20, 5], [30, 180, 45], dims, atual)
      expect(r.x).toEqual([0.25, 0.75]) // X perpendicular: mantem
      expect(r.y).toEqual([0.1, 0.9])
      expect(r.z).toEqual([0.1, 0.9])
    })
  })

  describe('caixaDaTela (conversao tela->recorte)', () => {
    const vol = {
      dimensions: [100, 200, 50] as [number, number, number],
      // tela -> mundo: identidade; mundo -> indice: identidade (para o teste)
      imageData: { worldToIndex: (p: number[]) => p },
    }
    const vp = { canvasToWorld: (p: [number, number]) => [p[0], p[1], 25] }
    it('converte os cantos e monta o recorte', () => {
      const r = caixaDaTela(vp, vol, 20, 40, 60, 160, SEM_RECORTE)
      expect(r).toEqual({ x: [0.2, 0.6], y: [0.2, 0.8], z: [0, 1] })
    })
    it('sem viewport ou sem volume devolve null', () => {
      expect(caixaDaTela(null, vol, 0, 0, 1, 1, SEM_RECORTE)).toBeNull()
      expect(caixaDaTela({}, vol, 0, 0, 1, 1, SEM_RECORTE)).toBeNull()
      expect(caixaDaTela(vp, null, 0, 0, 1, 1, SEM_RECORTE)).toBeNull()
      expect(caixaDaTela(vp, { dimensions: [1, 1, 1], imageData: undefined as never }, 0, 0, 1, 1, SEM_RECORTE)).toBeNull()
    })
    it('se a conversao lanca erro, devolve null', () => {
      const ruim = { dimensions: [100, 200, 50] as [number, number, number], imageData: { worldToIndex: () => { throw new Error('fora do volume') } } }
      expect(caixaDaTela(vp, ruim, 20, 40, 60, 160, SEM_RECORTE)).toBeNull()
    })
  })
})
