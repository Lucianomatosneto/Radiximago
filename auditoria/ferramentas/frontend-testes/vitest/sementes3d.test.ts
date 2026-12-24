// SEMENTE EM 3D (R-04 / RDX-042). Meta do Luciano: um dente com Dice de 0,90 ou mais
// no exame sintetico, com pontos dentro e fora.
import { describe, expect, it } from 'vitest'
import { caixaDosPontos, crescer3d, lugarNoPlano, noPlano, voxelDoPlano, type Ponto3d, type Regiao3d, type Tamanho3d } from '../../../../frontend/src/lib/sementes3d'
import { arcada, DENTES, EXAME, MM, pontosDoDente } from './apoio-arcada-sintetica'

const ESPACAMENTO: [number, number, number] = [MM, MM, MM]
const recortar = <T extends Float32Array | Uint8Array>(de: T, para: T, c: { coluna: number; linha: number; corte: number } & Tamanho3d): T => {
  let i = 0
  for (let z = 0; z < c.cortes; z++) for (let y = 0; y < c.linhas; y++) for (let x = 0; x < c.colunas; x++) {
    para[i++] = de[x + c.coluna + EXAME.colunas * (y + c.linha + EXAME.linhas * (z + c.corte))]
  }
  return para
}
function dice(exame: ReturnType<typeof arcada>, dente: number, pontos: Ponto3d[]) {
  const caixa = caixaDosPontos(pontos, EXAME, ESPACAMENTO)!
  const n = caixa.colunas * caixa.linhas * caixa.cortes
  const r = crescer3d({ valores: recortar(exame.valores, new Float32Array(n), caixa), caixa, exame: EXAME, espacamento: ESPACAMENTO, pontos })
  const certo = recortar(exame.dente, new Uint8Array(n), caixa)
  // o dente inteiro, e nao so o que coube na caixa
  const total = exame.dente.reduce((s, v) => s + (v === dente + 1 ? 1 : 0), 0)
  const comum = certo.reduce((s, v, i) => s + (v === dente + 1 && r.mascara[i] ? 1 : 0), 0)
  return { dice: (2 * comum) / (total + r.voxels), r }
}

describe('semente em 3D na arcada sintética', () => {
  it.each([100, 200])('cada um dos 4 dentes, encostados nos vizinhos, com grão de %i: Dice de 0,90 ou mais', (grao) => {
    const exame = arcada(grao)
    for (let d = 0; d < DENTES.length; d++) {
      const { dice: valor, r } = dice(exame, d, pontosDoDente(d))
      expect(valor, `dente ${d + 1}`).toBeGreaterThanOrEqual(0.93)
      expect(r.noLimite, `dente ${d + 1}`).toBe(false)
    }
  })

  it('com metade dos pontos ainda passa de 0,90', () => {
    const exame = arcada(150)
    const todos = pontosDoDente(1)
    // 2 dentro (coroa e ponta da raiz), 1 em cada vizinho, 1 no osso e 1 no ar
    expect(dice(exame, 1, [todos[0], todos[2], todos[3], todos[4], todos[5], todos[7]]).dice).toBeGreaterThanOrEqual(0.9)
  })

  it('corte mais espaço que o pixel: a distância é contada em mm', () => {
    // tom unico: sem borda, a divisa fica no meio do caminho, em mm
    const caixa = { coluna: 0, linha: 0, corte: 0, colunas: 21, linhas: 21, cortes: 21 }
    const pontos: Ponto3d[] = [{ coluna: 10, linha: 10, corte: 10, dentro: true }, { coluna: 20, linha: 10, corte: 10, dentro: false }, { coluna: 10, linha: 10, corte: 15, dentro: false }]
    const r = crescer3d({ valores: new Float32Array(21 ** 3), caixa, exame: caixa, espacamento: [0.5, 0.5, 1], pontos })
    const em = (x: number, y: number, z: number) => r.mascara[x + 21 * (y + 21 * z)]
    expect([em(14, 10, 10), em(16, 10, 10)]).toEqual([1, 0]) // 5 mm entre os pontos: divisa em 2,5
    expect([em(10, 10, 12), em(10, 10, 13)]).toEqual([1, 0]) // idem, com cortes de 1 mm
  })

  it('avisa quando a estrutura chega ao limite da caixa, mas não na beira do exame', () => {
    const valores = new Float32Array(1000)
    const [caixa, pontos] = [{ coluna: 0, linha: 0, corte: 0, colunas: 10, linhas: 10, cortes: 10 }, [{ coluna: 5, linha: 5, corte: 5, dentro: true }]]
    expect(crescer3d({ valores, caixa, exame: { colunas: 10, linhas: 10, cortes: 10 }, espacamento: [1, 1, 1], pontos }).noLimite).toBe(false)
    expect(crescer3d({ valores, caixa, exame: { colunas: 10, linhas: 10, cortes: 11 }, espacamento: [1, 1, 1], pontos }).noLimite).toBe(true)
  })

  it('voxel muito pequeno: a folga diminui, e um dente de 22 mm ainda cabe', () => {
    const exame = { colunas: 800, linhas: 800, cortes: 800 }
    const pontos = [{ coluna: 300, linha: 300, corte: 100, dentro: true }, { coluna: 480, linha: 420, corte: 320, dentro: false }]
    const c = caixaDosPontos(pontos, exame, [0.1, 0.1, 0.1])!
    expect(c.colunas * c.linhas * c.cortes).toBeLessThanOrEqual(12_000_000)
    expect([c.coluna, c.corte]).toEqual([280, 80]) // 2 mm de folga, e nao 8
  })

  it('pontos espalhados demais: recusa em vez de travar', () => {
    const exame = { colunas: 600, linhas: 600, cortes: 600 }
    expect(caixaDosPontos([{ coluna: 0, linha: 0, corte: 0, dentro: true }, { coluna: 599, linha: 599, corte: 599, dentro: false }], exame, [0.2, 0.2, 0.2])).toBeNull()
  })
})

describe('o mesmo voxel nos três planos', () => {
  const exame = { colunas: 6, linhas: 5, cortes: 4 }
  // um unico voxel pintado, na coluna 4, linha 1, corte 3 (o mais alto)
  const alvo = { coluna: 4, linha: 1, corte: 3 }
  const r: Regiao3d = { caixa: { coluna: 3, linha: 1, corte: 2, colunas: 2, linhas: 2, cortes: 2 }, mascara: Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0]), voxels: 1, noLimite: false }
  const pintados = (m: Uint8Array | null) => Array.from(m ?? []).flatMap((v, i) => (v ? [i] : []))

  it.each([['axial', 3, 6, 5, 1 * 6 + 4], ['sagital', 4, 5, 4, 0 * 5 + 1], ['coronal', 1, 6, 4, 0 * 6 + 4]] as const)('%s: aparece no corte %i, com o alto do paciente em cima', (plano, corte, largura, altura, i) => {
    expect(pintados(noPlano(r, exame, plano, corte, largura, altura))).toEqual([i])
    expect(noPlano(r, exame, plano, corte === 0 ? 1 : corte - 1, largura, altura)).toBeNull()
    const lugar = lugarNoPlano(plano, alvo, exame)
    expect(lugar.corte).toBe(corte)
    expect(voxelDoPlano(plano, corte, lugar.u, lugar.v, exame)).toEqual(alvo)
  })

  it('máscara menor que o corte (imagem acima de 1024): no mesmo lugar', () => {
    const grande: Regiao3d = { caixa: { coluna: 0, linha: 0, corte: 0, colunas: 3, linhas: 5, cortes: 1 }, mascara: new Uint8Array(15).fill(1), voxels: 15, noLimite: false }
    expect(pintados(noPlano(grande, exame, 'axial', 0, 2, 1))).toEqual([0]) // a metade esquerda
  })
})
