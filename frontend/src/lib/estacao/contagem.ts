/**
 * PARA QUE LADO OS CORTES SAO CONTADOS (RDX-075): de baixo para cima (z). Em serie
 * adquirida em coronal ou sagital a altura quase nao muda de um corte para o outro:
 * ai vale a direcao linha x coluna da propria imagem. `linha`, `coluna` e `passo`
 * apontam para a coluna, a linha e o corte seguintes. A mesma regra do servidor
 * (de_baixo_para_cima, em reconstrucao/fonte.py). true = na ordem em que estao guardados.
 */
export function contaParaFrente(linha: number[], coluna: number[], passo: number[]): boolean {
  if (Math.abs(passo[2]) > 0.05 * Math.hypot(...passo)) return passo[2] > 0
  const n = [linha[1] * coluna[2] - linha[2] * coluna[1], linha[2] * coluna[0] - linha[0] * coluna[2], linha[0] * coluna[1] - linha[1] * coluna[0]]
  return n[0] * passo[0] + n[1] * passo[1] + n[2] * passo[2] >= 0
}
