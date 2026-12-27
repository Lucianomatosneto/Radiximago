/**
 * LINHA ESCUDO (RDX-157): a conta de onde da para pintar. A pessoa desenha no axial uma
 * linha fechada em volta da estrutura, que vale de um corte a outro: um tubo no exame.
 *
 * O servidor faz a mesma conta (backend/app/modules/segmentacoes_escudo.py) e recusa o
 * que passar. As operacoes, e a ordem delas, sao as mesmas nos dois lugares: um ponto da
 * borda nao pode valer para um e nao para o outro. backend/tests/dados/linha_escudo.json
 * confere as duas. Funcoes puras: sem tela, sem rede.
 */
import type { Mascara } from './pinturaAlgoritmos'

export type PlanoDoCorte = 'axial' | 'sagital' | 'coronal'
/** x e y em fracao (0 a 1) da imagem axial */
export type PontoDaLinha = [number, number]
export interface Tubo {
  pontos: PontoDaLinha[]
  /** cortes axiais, a partir de 0; os dois valem */
  corte_inicial: number
  corte_final: number
  /** tamanho do exame */
  cortes: number
  linhas: number
  colunas: number
}

/** [ys, xs]: conta as voltas da linha em torno de cada ponto. Se as pontas do desenho se
 *  cruzam, a sobra tambem e dentro, e nao vira um furo. Em cada fileira, um trecho conta
 *  para os pontos a esquerda dele; onde essa parte acaba e achado por busca. `xs` em ordem. */
function dentroDoContorno(pontos: PontoDaLinha[], xs: number[], ys: number[]): Uint8Array {
  const passo = xs.length + 1
  const voltas = new Int32Array(passo * ys.length)
  pontos.forEach(([x1, y1], i) => {
    const [x2, y2] = pontos[(i + 1) % pontos.length]
    ys.forEach((y, j) => {
      const sinal = y1 <= y && y2 > y ? 1 : y1 > y && y2 <= y ? -1 : 0
      if (sinal === 0) return
      let [de, ate] = [0, xs.length]
      while (de < ate) {
        const meio = (de + ate) >> 1
        if (((x2 - x1) * (y - y1) - (xs[meio] - x1) * (y2 - y1)) * sinal > 0) de = meio + 1
        else ate = meio
      }
      voltas[j * passo] += sinal
      voltas[j * passo + de] -= sinal
    })
  })
  const m = new Uint8Array(xs.length * ys.length)
  for (let j = 0; j < ys.length; j++) {
    for (let k = 0, soma = 0; k < xs.length; k++) {
      soma += voltas[j * passo + k]
      if (soma !== 0) m[j * xs.length + k] = 1
    }
  }
  return m
}

/** o meio de cada ponto da imagem, em fracao */
const meios = (total: number) => Array.from({ length: total }, (_, i) => (i + 0.5) / total)

/** 1 = da para pintar neste ponto do corte. O sagital e o coronal sao mostrados com o
 *  corte axial de cima primeiro. */
export function tuboNoCorte(t: Tubo, plano: PlanoDoCorte, corte: number, largura: number, altura: number): Mascara {
  if (plano === 'axial') {
    if (corte < t.corte_inicial || corte > t.corte_final) return new Uint8Array(largura * altura)
    return dentroDoContorno(t.pontos, meios(largura), meios(altura))
  }
  const fila = plano === 'sagital'
    ? dentroDoContorno(t.pontos, [(corte + 0.5) / t.colunas], meios(largura))
    : dentroDoContorno(t.pontos, meios(largura), [(corte + 0.5) / t.linhas])
  const m = new Uint8Array(largura * altura)
  for (let j = 0; j < altura; j++) {
    const z = t.cortes - 1 - Math.floor(((j + 0.5) * t.cortes) / altura)
    if (z >= t.corte_inicial && z <= t.corte_final) m.set(fila, j * largura)
  }
  return m
}
