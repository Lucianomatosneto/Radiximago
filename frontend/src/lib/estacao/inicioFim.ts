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
  /** o corte ORIGINAL do exame que esta no quadro (Cena.corteGravado); null = plano girado ou de outra direcao */
  gravado: number | null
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

/* ------------------------------------------------------------------
 * QUANTIDADE ou ESPESSURA (05/12/2026, pedido do Luciano): depois de marcar
 * Inicio e Fim, a pessoa escolhe SO UMA coisa e o resto e calculado:
 *  - por quantidade: "quero N imagens" -> a distancia entre elas sai sozinha;
 *  - por espessura: "quero fatias de E mm" (uma encostada na outra) -> o
 *    numero de imagens sai sozinho.
 * Os limites sao os mesmos do servidor (backend/app/modules/reconstrucao/motor.py).
 * ------------------------------------------------------------------ */
export const LIMITES_FAIXA = { intervaloMin: 0.2, intervaloMax: 10, maxCortes: 400, espessuraMax: 20 } as const

export type ModoFaixa = 'quantidade' | 'espessura'

/** espessura (mm) digitada a mao: ignora texto invalido/negativo (vira 0 = fino),
 *  limita ao maximo permitido e arredonda a 0,1 mm. 11/12/2026 (pedido do Luciano:
 *  "deve ter a opcao de colocar a espessura manualmente"). */
export function limitarEspessuraManual(mm: number): number {
  if (!Number.isFinite(mm) || mm <= 0) return 0
  const limitado = Math.min(mm, LIMITES_FAIXA.espessuraMax)
  return Math.round(limitado * 10) / 10
}

/** distancia entre as imagens para caberem N do Inicio ao Fim (as duas pontas
 *  incluidas). Arredonda PARA BAIXO em milesimos de mm: assim o servidor, que
 *  conta "quantas cabem", chega exatamente em N (nunca N-1). */
export function intervaloPorQuantidade(distanciaMm: number, imagens: number): number {
  const d = Math.abs(distanciaMm)
  if (!(imagens >= 2) || !(d > 0)) return 0
  return Math.floor((d / (imagens - 1)) * 1000) / 1000
}

/** quantas imagens de E mm (encostadas) cabem do Inicio ao Fim */
export function cortesPorEspessura(distanciaMm: number, espessuraMm: number): number {
  const d = Math.abs(distanciaMm)
  if (!(espessuraMm > 0) || !Number.isFinite(d)) return 0
  return Math.floor(d / espessuraMm + 1e-9) + 1
}

/** o que impede gerar (ou null se esta tudo dentro dos limites) */
export function problemaDaFaixa(intervaloMm: number, cortes: number): 'semDistancia' | 'perto' | 'longe' | 'demais' | null {
  if (!(intervaloMm > 0) || cortes < 2) return 'semDistancia'
  if (intervaloMm < LIMITES_FAIXA.intervaloMin) return 'perto'
  if (intervaloMm > LIMITES_FAIXA.intervaloMax) return 'longe'
  if (cortes > LIMITES_FAIXA.maxCortes) return 'demais'
  return null
}

/** os 2 planos que deixam no 3D so o trecho entre Inicio e Fim (normais
 *  apontando PARA DENTRO do trecho, como a caixa de recorte do 3D) */
export function planosDaFaixa(inicio: MarcaCorte, fim: MarcaCorte): { origem: number[]; normal: number[] }[] {
  const d = distanciaMm(inicio, fim)
  const sinal = d < 0 ? -1 : 1
  const n = inicio.normal.map((v) => v * sinal)
  const pontoFim = inicio.centro.map((v, i) => v + (inicio.normal[i] ?? 0) * d)
  return [
    { origem: [...inicio.centro], normal: n },
    { origem: pontoFim, normal: n.map((v) => -v) },
  ]
}
