/**
 * DENSIDADE NA SUPERFICIE DO 3D (RDX-362, pedido do Luciano de 01/01/2027).
 *
 * A cor compara cada ponto com o PROPRIO dente (ou estrutura): o tom medio logo abaixo da superficie,
 * em porcentagem do tom tipico do miolo. Nao depende de o aparelho dar HU calibrado, mas nao compara
 * exames nem aparelhos, e nao diz o que e a regiao: menos denso pode ser polpa, canal, perda de
 * estrutura ou tinta que pegou fora do dente. Metodo e ensaio no Projeto.
 */
type Trio = [number, number, number]

/** de quanto a quanto abaixo da superficie se le, em mm */
const PROFUNDIDADES_MM = [0.4, 0.6, 0.8]
/** alisa o ruido, so com pontos de dentro da tinta: o ar de fora nao vira "menos denso" */
const SIGMA_MM = 0.35
/** o miolo, de onde sai o 100%, comeca a esta distancia da borda */
const MIOLO_MM = 0.6
/** abaixo disto (HU ou estimativa) a porcentagem nao quer dizer nada: canal, seio, tecido mole */
export const REFERENCIA_MINIMA = 300
/** entre estes dois, a cor do dente: diferenca pequena e ruido */
export const NEUTRO: [number, number] = [88, 125]

export interface MapaDeDensidade {
  /** o tom do miolo que vale 100% (HU ou estimativa) */
  referencia: number
  /** tom alisado em cada voxel; 0 fora da tinta */
  tom: Float32Array
  /** o mesmo tom, continuado um pouco para fora da tinta (so para a cor nao mudar na borda) */
  emVolta: Float32Array
  dimensoes: Trio
  espacamento: Trio
  origem: Trio
  tinta: Uint8Array
}

/** os tons vem so dos voxels pintados, na ordem da caixa (x mais rapido) */
export function desempacotarTons(base64: string): Int16Array {
  const bin = atob(base64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1)
}

function gaussiana(v: Float32Array, n: Trio, sigmas: number[]): Float32Array {
  let de = v
  const passos = [1, n[0], n[0] * n[1]]
  for (const eixo of [0, 1, 2]) {
    const sigma = sigmas[eixo]
    if (sigma < 0.2) continue // corte grosso: nao mistura vizinhos
    const pesos = Array.from({ length: Math.ceil(3 * sigma) + 1 }, (_, d) => Math.exp(-(d * d) / (2 * sigma * sigma)))
    const para = new Float32Array(v.length)
    const [a, b] = [0, 1, 2].filter((i) => i !== eixo)
    for (let j = 0; j < n[b]; j++) for (let i = 0; i < n[a]; i++) {
      const base = i * passos[a] + j * passos[b]
      for (let k = 0; k < n[eixo]; k++) {
        let soma = de[base + k * passos[eixo]] * pesos[0]
        for (let d = 1; d < pesos.length; d++) {
          if (k >= d) soma += de[base + (k - d) * passos[eixo]] * pesos[d]
          if (k + d < n[eixo]) soma += de[base + (k + d) * passos[eixo]] * pesos[d]
        }
        para[base + k * passos[eixo]] = soma
      }
    }
    de = para
  }
  return de
}

const mediana = (v: number[]) => { v.sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2 }

/** null = tons que nao combinam com a tinta */
export function mapaDeDensidade(tinta: Uint8Array, tons: Int16Array, dimensoes: Trio, espacamento: Trio, origem: Trio): MapaDeDensidade | null {
  const total = tinta.length
  const valor = new Float32Array(total)
  const dentro = new Float32Array(total)
  let k = 0
  for (let i = 0; i < total; i++) if (tinta[i]) { valor[i] = tons[k++] ?? 0; dentro[i] = 1 }
  if (!k || k !== tons.length) return null
  const sigmas = espacamento.map((e) => SIGMA_MM / e)
  const [soma, peso] = [gaussiana(valor, dimensoes, sigmas), gaussiana(dentro, dimensoes, sigmas)]
  const tom = soma.map((s, i) => (tinta[i] ? s / peso[i] : 0))
  const emVolta = soma.map((s, i) => (peso[i] > 1e-4 ? s / peso[i] : 0))
  // miolo: todos os vizinhos ate MIOLO_MM tambem pintados, nos tres sentidos e nas diagonais
  const passos = [1, dimensoes[0], dimensoes[0] * dimensoes[1]]
  const alcance = espacamento.map((e) => Math.max(1, Math.round(MIOLO_MM / e)))
  const miolo: number[] = []
  for (let z = 0, i = 0; z < dimensoes[2]; z++) for (let y = 0; y < dimensoes[1]; y++) for (let x = 0; x < dimensoes[0]; x++, i++) {
    if (!tinta[i]) continue
    const p = [x, y, z]
    if (p.some((c, e) => c < alcance[e] || c + alcance[e] >= dimensoes[e])) continue
    let cheio = true
    for (let d = 0; d < 27 && cheio; d++) cheio = tinta[i + ((d % 3) - 1) * alcance[0] * passos[0] + ((Math.floor(d / 3) % 3) - 1) * alcance[1] * passos[1] + (Math.floor(d / 9) - 1) * alcance[2] * passos[2]] === 1
    if (cheio) miolo.push(tom[i])
  }
  // estrutura fina, sem miolo: vale ela inteira
  const referencia = mediana(miolo.length >= 20 ? miolo : Array.from(tom).filter((_, i) => tinta[i]))
  return { referencia, tom, emVolta, dimensoes, espacamento, origem, tinta }
}

/** tom no ponto (mm), entre os voxels pintados em volta; null fora da tinta */
function tomEm(m: MapaDeDensidade, p: number[]): number | null {
  const q = p.map((c, i) => (c - m.origem[i]) / m.espacamento[i])
  const b = q.map(Math.floor)
  let [soma, peso] = [0, 0]
  for (let d = 0; d < 8; d++) {
    const v = [b[0] + (d & 1), b[1] + ((d >> 1) & 1), b[2] + (d >> 2)]
    if (v.some((c, i) => c < 0 || c >= m.dimensoes[i])) continue
    const i = v[0] + m.dimensoes[0] * (v[1] + m.dimensoes[1] * v[2])
    if (!m.tinta[i]) continue
    const w = v.reduce((s, c, e) => s * (1 - Math.abs(q[e] - c)), 1)
    soma += w * m.tom[i]
    peso += w
  }
  return peso > 0.05 ? soma / peso : null
}

/** tom medio logo abaixo da superficie; `fora` aponta para fora dela. null = nao ha tinta ali embaixo */
export function tomSobASuperficie(m: MapaDeDensidade, p: number[], fora: number[]): number | null {
  const lidos = PROFUNDIDADES_MM.map((r) => tomEm(m, p.map((c, i) => c - fora[i] * r))).filter((v): v is number => v !== null)
  // estrutura fina: o que houver de tinta no proprio ponto
  return lidos.length ? lidos.reduce((s, v) => s + v, 0) / lidos.length : tomEm(m, p)
}

export const porcentagem = (m: MapaDeDensidade, tom: number) => (100 * tom) / m.referencia

const COR_NEUTRA = [0.93, 0.91, 0.85]
const ESCALA: [number, number[]][] = [
  [35, [0.05, 0.15, 0.6]], [60, [0.1, 0.45, 0.9]], [78, [0.55, 0.8, 0.92]], [NEUTRO[0], COR_NEUTRA],
  [NEUTRO[1], COR_NEUTRA], [150, [0.98, 0.8, 0.35]], [190, [0.95, 0.55, 0.1]],
]
/** azul: menos denso que o resto; laranja: mais denso. 0 a 255 */
export function corDaDensidade(pct: number, comLaranja = true): Trio {
  const p = comLaranja ? pct : Math.min(pct, NEUTRO[1])
  let k = ESCALA.findIndex(([v]) => p <= v)
  if (k < 0) k = ESCALA.length - 1
  const [[v1, c1], [v0, c0]] = [ESCALA[k], ESCALA[Math.max(0, k - 1)]]
  // alem do fim da escala vale a ultima cor: continuar a conta dava azul negativo, e saia rosa (RDX-369)
  const t = v1 === v0 ? 1 : Math.min(1, (p - v0) / (v1 - v0))
  return c1.map((c, i) => Math.round(255 * (c0[i] + (c - c0[i]) * t))) as Trio
}
/** faixa das cores, para a legenda: do menos ao mais denso */
export const LEGENDA: [number, number] = [35, 190]

/**
 * MODO TRANSPARENTE (RDX-363): cor e opacidade de cada voxel, para desenhar a estrutura por dentro. O miolo
 * fica quase invisivel; o que e bem menos denso (polpa, canal, falha), ate o ar, aparece em azul, e o mais denso
 * (esmalte, restauracao), claro. Em % do miolo; opacidade a cada 0,15 mm de caminho.
 */
const VER_POR_DENTRO: [number, number, number[]][] = [
  [25, 0.1, [0.1, 0.35, 1]], [55, 0.1, [0.15, 0.6, 1]], [70, 0.006, [0.85, 0.75, 0.55]],
  [105, 0.008, [0.97, 0.9, 0.7]], [127, 0.03, [0.98, 0.94, 0.82]], [160, 0.12, [1, 1, 1]],
]
export const OPACIDADE_MAXIMA = 0.12
export const PASSO_DA_OPACIDADE_MM = 0.15
export function porDentro(pct: number): { opacidade: number; cor: Trio } {
  let k = VER_POR_DENTRO.findIndex(([v]) => pct <= v)
  if (k < 0) k = VER_POR_DENTRO.length - 1
  const [[v1, o1, c1], [v0, o0, c0]] = [VER_POR_DENTRO[k], VER_POR_DENTRO[Math.max(0, k - 1)]]
  const t = v1 === v0 ? 1 : Math.min(1, (pct - v0) / (v1 - v0))
  return { opacidade: o0 + (o1 - o0) * t, cor: c1.map((c, i) => Math.round(255 * (c0[i] + (c - c0[i]) * t))) as Trio }
}

/** vermelho, verde, azul e opacidade (0 a 255 = 0 a OPACIDADE_MAXIMA) de cada voxel */
export function volumePorDentro(m: MapaDeDensidade): Uint8Array {
  const [nx, ny, nz] = m.dimensoes
  const passos = [1, nx, nx * ny]
  const saida = new Uint8Array(4 * m.tinta.length)
  // a casca da tinta mistura o dente com o ar ou o osso ao lado, e sairia azul sem ser: fica de fora
  const naCasca = (i: number, v: number[]) => v.some((c, e) => c === 0 || c === m.dimensoes[e] - 1 || !m.tinta[i - passos[e]] || !m.tinta[i + passos[e]])
  let [dentro, casca] = [0, 0]
  const daCasca = new Uint8Array(m.tinta.length)
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
    if (!m.tinta[i]) continue
    dentro++
    if (naCasca(i, [x, y, z])) { daCasca[i] = 1; casca++ }
  }
  const fina = casca > 0.8 * dentro // quase so casca: sem ela nao sobraria nada
  for (let i = 0; i < m.tinta.length; i++) {
    if (!m.emVolta[i] && !m.tinta[i]) continue
    const { opacidade, cor } = porDentro(porcentagem(m, m.emVolta[i]))
    saida.set(cor, 4 * i)
    if (m.tinta[i] && (fina || !daCasca[i])) saida[4 * i + 3] = Math.round((255 * opacidade) / OPACIDADE_MAXIMA)
  }
  return saida
}
