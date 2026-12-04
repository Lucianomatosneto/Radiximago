// PANORAMICA A PARTIR DO VOLUME (Estacao de trabalho, 04/12/2026).
//
// A pessoa clica pontos no MEIO da arcada, no corte axial, de um lado ao
// outro. O servidor (o mesmo da Curadoria) traca uma curva suave por eles e
// monta a panoramica e os cortes transversais. Aqui ficam as contas sem
// WebGL, para poder testar: os limites, a conversao para os pixels da serie e
// o desenho da previa da curva (a mesma ideia de curva suave do servidor).

/** o mesmo limite do servidor (PedidoReconstrucao.pontos_px) */
export const MIN_PONTOS = 3
export const MAX_PONTOS = 60

/** os mesmos limites do servidor (reconstrucao/motor.py) */
export const LIMITES = {
  espessura: { min: 0.5, max: 40, padrao: 10 },
  intervalo: { min: 0.2, max: 10, padrao: 1 },
  largura: { min: 5, max: 80, padrao: 40 },
} as const

export type Parametro = keyof typeof LIMITES

export function limitar(nome: Parametro, valor: number): number {
  const { min, max, padrao } = LIMITES[nome]
  return Number.isFinite(valor) ? Math.min(max, Math.max(min, valor)) : padrao
}

/** um ponto da arcada: onde fica no mundo (mm) e na grade da serie (pixel) */
export interface PontoArcada {
  mundo: number[]
  /** coluna e linha do corte axial ORIGINAL da serie (o que o servidor usa) */
  px: [number, number]
}

/**
 * Indice do volume (i = coluna, j = linha, k = corte) -> ponto da arcada. O
 * servidor so usa coluna e linha: a curva vale para todos os cortes.
 * Fora da imagem: null.
 */
export function pixelDoIndice(indice: number[], colunas: number, linhas: number): [number, number] | null {
  const [i, j] = indice
  if (!Number.isFinite(i) || !Number.isFinite(j)) return null
  if (i < -0.5 || j < -0.5 || i > colunas - 0.5 || j > linhas - 0.5) return null
  const arredondar = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)) * 100) / 100
  return [arredondar(i, colunas - 1), arredondar(j, linhas - 1)]
}

/**
 * Previa da curva suave (Catmull-Rom convertida em Bezier) passando por todos
 * os pontos, para o atributo `d` de um <path> SVG. Com 2 pontos, uma reta.
 */
export function caminhoSuave(pontos: [number, number][]): string {
  if (pontos.length === 0) return ''
  const f = (n: number) => Math.round(n * 10) / 10
  let d = `M ${f(pontos[0][0])} ${f(pontos[0][1])}`
  if (pontos.length === 1) return d
  if (pontos.length === 2) return `${d} L ${f(pontos[1][0])} ${f(pontos[1][1])}`
  for (let i = 0; i < pontos.length - 1; i += 1) {
    const p0 = pontos[Math.max(0, i - 1)]
    const p1 = pontos[i]
    const p2 = pontos[i + 1]
    const p3 = pontos[Math.min(pontos.length - 1, i + 2)]
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C ${f(c1[0])} ${f(c1[1])}, ${f(c2[0])} ${f(c2[1])}, ${f(p2[0])} ${f(p2[1])}`
  }
  return d
}

/** comprimento aproximado da curva (mm), pelos pontos no mundo */
export function comprimentoMm(pontos: PontoArcada[]): number {
  let total = 0
  for (let i = 1; i < pontos.length; i += 1) {
    const a = pontos[i - 1].mundo
    const b = pontos[i].mundo
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  }
  return total
}

/** quantos cortes transversais saem (estimativa para mostrar antes de gerar) */
export function cortesEstimados(pontos: PontoArcada[], intervalo: number): number {
  if (pontos.length < MIN_PONTOS) return 0
  return Math.floor(comprimentoMm(pontos) / limitar('intervalo', intervalo)) + 1
}
