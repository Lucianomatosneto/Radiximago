/**
 * INICIO E FIM DOS CORTES (05/12/2026, pedido do Luciano).
 *
 * Em vez de digitar "De" e "Ate" em milimetros a partir do centro, a pessoa
 * passa os cortes ate o primeiro que quer e clica em INICIO; passa ate o
 * ultimo e clica em FIM. Cada clique guarda a posicao do corte (o ponto
 * focal da camera, em mm no sistema do exame) e a direcao do plano. A serie
 * gerada vai do Inicio ao Fim, paralela ao plano marcado no Inicio.
 * Funcoes puras (testadas em vitest/estacao-inicio-fim.test.ts).
 */

export type Plano2D = 'axial' | 'sagital' | 'coronal'

export interface MarcaCorte {
  plano: Plano2D
  normal: number[]
  cima: number[]
  centro: number[]
  /** numero do corte mostrado no quadro (1 = primeiro), so para a tela */
  corte: number
  total: number
}

const produto = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0)

/** os dois cliques foram no mesmo quadro e com as linhas na mesma inclinacao? */
export function mesmoPlano(a: MarcaCorte, b: MarcaCorte): boolean {
  return a.plano === b.plano && Math.abs(produto(a.normal, b.normal)) > 0.999
}

/** distancia (mm) do Inicio ao Fim, medida na direcao do plano do Inicio */
export function distanciaMm(inicio: MarcaCorte, fim: MarcaCorte): number {
  const d = fim.centro.map((v, i) => v - (inicio.centro[i] ?? 0))
  return Math.round(produto(d, inicio.normal) * 100) / 100
}

/** o plano e a faixa que vao ao servidor (o mesmo pedido do "De/Ate") */
export function faixaDasMarcas(inicio: MarcaCorte, fim: MarcaCorte) {
  return {
    plano: { normal: inicio.normal, cima: inicio.cima, centro: inicio.centro },
    de: 0,
    ate: distanciaMm(inicio, fim),
  }
}
