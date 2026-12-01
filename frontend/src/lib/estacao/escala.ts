/**
 * ESCALA DO EXAME E JANELAS (30/11/2026) - funcoes puras, testaveis.
 *
 * Muitas tomografias odontologicas (TCFC) NAO vem em unidades Hounsfield
 * (HU): vem em 0..4095 ou outra escala do aparelho. As janelas e o limiar do
 * osso sao pensados em HU. Aqui o Radix acha, no proprio exame, o AR (valor
 * mais baixo) e o PICO DAS PARTES MOLES e converte: ar = -1000 HU, pico =
 * 40 HU. A mesma regra do visualizador OHIF (ohif/app-config.template.js).
 */

export interface Escala {
  /** valor do exame = b + a * HU */
  a: number
  b: number
  /** o exame ja esta em HU (sem conversao) */
  emHu: boolean
}

/** amostra ordenada dos valores do volume (no maximo ~200 mil) */
export function amostrar(valores: ArrayLike<number>, maximo = 200000): number[] {
  const passo = Math.max(1, Math.floor(valores.length / maximo))
  const amostra: number[] = []
  for (let i = 0; i < valores.length; i += passo) {
    const v = valores[i]
    if (typeof v === 'number' && !Number.isNaN(v)) amostra.push(v)
  }
  return amostra.sort((x, y) => x - y)
}

const pct = (ordenada: number[], p: number) => ordenada[Math.min(ordenada.length - 1, Math.floor(p * ordenada.length))]

/** null enquanto o volume ainda esta vazio (carregando) */
export function escalaDoExame(ordenada: number[]): Escala | null {
  if (ordenada.length < 10) return null
  const ar = pct(ordenada, 0.02)
  const topo = pct(ordenada, 0.995)
  if (!(topo > ar)) return null
  if (ar <= -500) return { a: 1, b: 0, emHu: true }
  // pico das partes moles: o ponto mais alto do histograma suavizado acima do ar
  const N = 200
  const largura = (topo - ar) / N
  const h = new Array<number>(N).fill(0)
  for (const v of ordenada) {
    const k = Math.floor((v - ar) / largura)
    if (k >= 0 && k < N) h[k] += 1
  }
  let melhor = -1
  let pico = 0
  for (let k = Math.ceil(N * 0.1); k < N; k++) {
    let soma = 0
    for (let j = Math.max(0, k - 2); j <= Math.min(N - 1, k + 2); j++) soma += h[j]
    if (soma > melhor) {
      melhor = soma
      pico = ar + (k + 0.5) * largura
    }
  }
  const a = (pico - ar) / 1040
  return a > 0 ? { a, b: ar + 1000 * a, emHu: false } : { a: 1, b: 0, emHu: true }
}

export const paraExame = (e: Escala, hu: number) => e.b + e.a * hu
export const paraHu = (e: Escala, v: number) => (v - e.b) / (e.a || 1)

/**
 * Limiar automatico do osso (metodo de Otsu) acima do pico das partes moles,
 * na escala do exame. Separa partes moles de osso no proprio exame.
 */
export function limiarOsso(ordenada: number[], e: Escala): number {
  return limiarAcima(ordenada, paraExame(e, 40)) ?? paraExame(e, 400)
}

/**
 * Metodo de Otsu so com os valores ACIMA de `piso` (escala do exame): o corte
 * que melhor separa dois grupos. null quando ha poucos valores acima.
 * Usado no osso (acima das partes moles) e nos dentes (acima do osso, 1c).
 */
export function limiarAcima(ordenada: number[], piso: number): number | null {
  const topo = pct(ordenada, 0.999)
  const acima = ordenada.filter((v) => v > piso && v <= topo)
  if (acima.length <= 20 || !(topo > piso)) return null
  const N = 128
  const largura = (topo - piso) / N
  const h = new Array<number>(N).fill(0)
  for (const v of acima) h[Math.min(N - 1, Math.floor((v - piso) / largura))] += 1
  const total = acima.length
  let somaTotal = 0
  for (let k = 0; k < N; k++) somaTotal += k * h[k]
  let pesoA = 0
  let somaA = 0
  let melhor = -1
  let corte = -1
  for (let t = 0; t < N - 1; t++) {
    pesoA += h[t]
    somaA += t * h[t]
    const pesoB = total - pesoA
    if (!pesoA || !pesoB) continue
    const mA = somaA / pesoA
    const mB = (somaTotal - somaA) / pesoB
    const entre = pesoA * pesoB * (mA - mB) * (mA - mB)
    if (entre > melhor) {
      melhor = entre
      corte = t
    }
  }
  return corte >= 0 ? piso + (corte + 1) * largura : null
}

/** janelas padrao em HU (escolha do Luciano em 23/11/2026, no TC01) */
export const JANELAS = [
  { chave: 'osso', largura: 3000, nivel: 900 },
  { chave: 'partesMoles', largura: 1000, nivel: 150 },
  { chave: 'dentes', largura: 3000, nivel: 1000 },
  { chave: 'implante', largura: 4000, nivel: 1500 },
] as const

export type ChaveJanela = (typeof JANELAS)[number]['chave'] | 'original'

/** janela em HU -> faixa de valores do exame (voiRange) */
export function faixaDaJanela(e: Escala, largura: number, nivel: number) {
  return { lower: Math.round(paraExame(e, nivel - largura / 2)), upper: Math.round(paraExame(e, nivel + largura / 2)) }
}
