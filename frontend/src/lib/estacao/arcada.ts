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

// -------------------------------------------------------------------------
// FAIXA LATERAL DA CURVA (11/12/2026, pedido do Luciano): desenhar sobre o
// axial o quanto a reconstrução pega à ESQUERDA e à DIREITA da linha traçada
// (a "largura" dos cortes transversais, metade para cada lado). Contas puras
// em pixels de TELA, para poder testar sem WebGL.

/** px de tela por mm, estimado por dois pontos da arcada (mundo x tela). */
export function escalaTelaPorMm(mundoA: number[], mundoB: number[], telaA: [number, number], telaB: [number, number]): number {
  const mm = Math.hypot(mundoB[0] - mundoA[0], mundoB[1] - mundoA[1], mundoB[2] - mundoA[2])
  if (!(mm > 0)) return 0
  return Math.hypot(telaB[0] - telaA[0], telaB[1] - telaA[1]) / mm
}

/** normal unitária (perpendicular) de cada vértice de uma polilinha 2D, pela
 *  média das direções dos segmentos vizinhos. Vértices colados herdam a normal
 *  anterior (evita divisão por zero). */
function normaisPorVertice(pts: [number, number][]): [number, number][] {
  const normais: [number, number][] = []
  let ultima: [number, number] = [0, -1]
  for (let i = 0; i < pts.length; i += 1) {
    const ant = pts[Math.max(0, i - 1)]
    const prox = pts[Math.min(pts.length - 1, i + 1)]
    const tx = prox[0] - ant[0]
    const ty = prox[1] - ant[1]
    const comp = Math.hypot(tx, ty)
    if (comp > 1e-6) {
      // normal = tangente girada 90°
      ultima = [-ty / comp, tx / comp]
    }
    normais.push(ultima)
  }
  return normais
}

const arred1 = (n: number) => Math.round(n * 10) / 10

/**
 * Largura (mm) resultante de arrastar o ponteiro a partir do centro da linha:
 * projeta o vetor (ponteiro - centro) na normal e converte px -> mm. Como a
 * faixa é simétrica, a largura total é o dobro da distância perpendicular.
 * Devolve 0 se a escala for inválida (sem divisão por zero).
 */
export function larguraArrastada(
  centro: [number, number],
  normal: [number, number],
  ponteiro: [number, number],
  escalaPxPorMm: number,
): number {
  if (!(escalaPxPorMm > 0)) return 0
  const dx = ponteiro[0] - centro[0]
  const dy = ponteiro[1] - centro[1]
  const distPx = Math.abs(dx * normal[0] + dy * normal[1])
  return (2 * distPx) / escalaPxPorMm
}

/**
 * Caminhos SVG da faixa lateral: a borda à esquerda, a borda à direita (cada
 * uma a `meiaLarguraPx` da curva) e a banda preenchida entre elas. Com menos de
 * 2 pontos ou largura não-positiva, devolve tudo vazio.
 */
/** centro e normal no VÉRTICE do meio da curva (para pôr o handle de arrasto). */
export function meioDaCurva(tela: [number, number][]): { centro: [number, number]; normal: [number, number] } | null {
  if (tela.length < 2) return null
  const i = Math.floor(tela.length / 2)
  return { centro: tela[i], normal: normaisPorVertice(tela)[i] }
}

export function faixasLaterais(
  tela: [number, number][],
  meiaLarguraPx: number,
): { esquerda: string; direita: string; banda: string } {
  const vazio = { esquerda: '', direita: '', banda: '' }
  if (tela.length < 2 || !(meiaLarguraPx > 0)) return vazio
  const n = normaisPorVertice(tela)
  const esq = tela.map((p, i): [number, number] => [p[0] + n[i][0] * meiaLarguraPx, p[1] + n[i][1] * meiaLarguraPx])
  const dir = tela.map((p, i): [number, number] => [p[0] - n[i][0] * meiaLarguraPx, p[1] - n[i][1] * meiaLarguraPx])
  // banda = polígono fechado: borda esquerda e volta pela direita (segmentos
  // retos bastam para o preenchimento translúcido; as bordas suaves vão por cima)
  let banda = `M ${arred1(esq[0][0])} ${arred1(esq[0][1])}`
  for (let i = 1; i < esq.length; i += 1) banda += ` L ${arred1(esq[i][0])} ${arred1(esq[i][1])}`
  for (let i = dir.length - 1; i >= 0; i -= 1) banda += ` L ${arred1(dir[i][0])} ${arred1(dir[i][1])}`
  banda += ' Z'
  return { esquerda: caminhoSuave(esq), direita: caminhoSuave(dir), banda }
}
