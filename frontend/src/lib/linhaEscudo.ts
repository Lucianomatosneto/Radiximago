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
 *  cruzam, a sobra tambem e dentro, e nao vira um furo. */
function dentroDoContorno(pontos: PontoDaLinha[], xs: number[], ys: number[]): Uint8Array {
  const voltas = new Int16Array(xs.length * ys.length)
  pontos.forEach(([x1, y1], i) => {
    const [x2, y2] = pontos[(i + 1) % pontos.length]
    ys.forEach((y, j) => {
      const sinal = y1 <= y && y2 > y ? 1 : y1 > y && y2 <= y ? -1 : 0
      if (sinal === 0) return
      for (let k = 0; k < xs.length; k++) {
        const lado = (x2 - x1) * (y - y1) - (xs[k] - x1) * (y2 - y1)
        if (lado * sinal > 0) voltas[j * xs.length + k] += sinal
      }
    })
  })
  return Uint8Array.from(voltas, (v) => (v === 0 ? 0 : 1))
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
