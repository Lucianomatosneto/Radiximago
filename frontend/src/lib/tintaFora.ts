/**
 * TINTA QUE PARECE FORA DO DENTE (RDX-364, pedido do Luciano de 01/01/2027). Sem IA: so densidade e largura.
 *
 * Do que esta pintado, fica o que tem ao menos TOM_MINIMO do tom tipico do miolo E e mais largo que duas vezes
 * RAIO_MM. O que sobra, em pedacos de mais de PEDACO_MM3, vira sugestao. O que o dente cerca no corte axial (canal,
 * polpa) conta como dente. Isto so APONTA: o sulco entre as raizes ou uma parte menos densa do dente tambem podem ser apontados, e por isso quem tira e a pessoa.
 * A ideia da largura minima vem do efeito Local Threshold (SlicerSegmentEditorExtraEffects, BSD-3); o codigo e
 * nosso. Metodo, ajuste e prova no Projeto (ENSAIO_sugestao_tinta_fora_do_dente).
 */
import { distancia2 } from './superficie3d'

export type Trio = [number, number, number]

const TOM_MINIMO = 60
const RAIO_MM = 0.85
/** a borda do que e largo volta a ser dente ate esta folga */
const FOLGA_MM = 0.15
const PEDACO_MM3 = 1.5
/** o miolo, de onde sai o 100%, comeca a esta profundidade */
export const MIOLO_MM = 0.9
export const MIOLO_MINIMO = 50
/** parte larga menor que isto da maior nao conta como dente */
const PARTE_DO_MAIOR = 0.1
/** metal e ar nao podem puxar a conta: a faixa do ajuste, em HU */
export const FAIXA_HU = [-500, 3000]
/** suaviza o ruido, em voxels: pesos da gaussiana de 0,5 */
const PESOS = [0, 1, 2].map((d) => Math.exp(-2 * d * d))
/** a conta nao cabe na tela: estrutura muito maior que um dente */
export const MAXIMO_DE_VOXELS = 3_000_000
/** mais que isto ja nao e sugestao: a pintura, ou a densidade do exame, e que nao serve para a conta */
export const MAXIMO_DE_PEDACOS = 6

export interface Pedaco {
  /** posicoes na caixa (x mais rapido) */
  voxels: Int32Array
  /** um voxel do pedaco, perto do meio dele, na caixa: x, y, z */
  centro: Trio
}
export interface Sugestoes {
  pedacos: Pedaco[]
  /** quantos ficaram de fora, alem dos MAXIMO_DE_PEDACOS maiores */
  aMais: number
}

export function suave(v: Float32Array, n: Trio): Float32Array {
  const soma = PESOS[0] + 2 * (PESOS[1] + PESOS[2])
  const [p0, p1, p2] = PESOS.map((p) => p / soma)
  let de = v
  const passos = [1, n[0], n[0] * n[1]]
  for (const e of [0, 1, 2]) {
    const para = new Float32Array(de.length)
    const [passo, total] = [passos[e], n[e]]
    // na beira da caixa, espelha (como o ndimage, com que o metodo foi ajustado)
    const em = (k: number) => { let q = k; while (q < 0 || q >= total) q = q < 0 ? -q - 1 : 2 * total - 1 - q; return q }
    for (let i = 0; i < de.length; i++) {
      const k = Math.floor(i / passo) % total
      const base = i - k * passo
      if (k >= 2 && k < total - 2) para[i] = p0 * de[i] + p1 * (de[i - passo] + de[i + passo]) + p2 * (de[i - 2 * passo] + de[i + 2 * passo])
      else para[i] = p0 * de[i] + p1 * (de[base + em(k - 1) * passo] + de[base + em(k + 1) * passo]) + p2 * (de[base + em(k - 2) * passo] + de[base + em(k + 2) * passo])
    }
    de = para
  }
  return de
}

/** para cada voxel com `pode`, chama `visita` nos vizinhos de face */
export function vizinhos(i: number, n: Trio, visita: (j: number) => void) {
  const [nx, ny, nz] = n
  const x = i % nx
  const y = Math.floor(i / nx) % ny
  const z = Math.floor(i / (nx * ny))
  if (x > 0) visita(i - 1)
  if (x < nx - 1) visita(i + 1)
  if (y > 0) visita(i - nx)
  if (y < ny - 1) visita(i + nx)
  if (z > 0) visita(i - nx * ny)
  if (z < nz - 1) visita(i + nx * ny)
}

/** os pedacos ligados por face, na ordem em que aparecem */
export function partes(m: Uint8Array, n: Trio): Int32Array[] {
  const visto = new Uint8Array(m.length)
  const fila = new Int32Array(m.length)
  const saida: Int32Array[] = []
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || visto[s]) continue
    let [ini, fim] = [0, 1]
    fila[0] = s
    visto[s] = 1
    while (ini < fim) vizinhos(fila[ini++], n, (j) => { if (m[j] && !visto[j]) { visto[j] = 1; fila[fim++] = j } })
    saida.push(fila.slice(0, fim))
  }
  return saida
}

/** fecha o que nao tem saida para fora da caixa; `noCorte`: a caixa e um corte so, e a saida e so pelos lados */
export function semBuracos(m: Uint8Array, n: Trio, noCorte = false): Uint8Array {
  const [nx, ny, nz] = n
  const fora = new Uint8Array(m.length)
  const fila = new Int32Array(m.length)
  let [ini, fim] = [0, 0]
  const entra = (i: number) => { if (!m[i] && !fora[i]) { fora[i] = 1; fila[fim++] = i } }
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
    if (x === 0 || y === 0 || x === nx - 1 || y === ny - 1 || (!noCorte && (z === 0 || z === nz - 1))) entra(i)
  }
  while (ini < fim) vizinhos(fila[ini++], n, entra)
  return fora.map((f) => (f ? 0 : 1))
}

/** fecha, em cada corte axial, o que esta cercado: o canal pintado que sai pela ponta da raiz e dente em volta (RDX-381) */
function semBuracosNosCortes(m: Uint8Array, [nx, ny, nz]: Trio): Uint8Array {
  const saida = new Uint8Array(m.length)
  for (let z = 0, plano = nx * ny; z < nz; z++) saida.set(semBuracos(m.subarray(z * plano, (z + 1) * plano), [nx, ny, 1], true), z * plano)
  return saida
}

/** tira o que tem so um voxel de espessura: encolhe e cresce um voxel, pelas faces */
function abrir(m: Uint8Array, n: Trio): Uint8Array {
  const menor = new Uint8Array(m.length)
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) continue
    let quantos = 0
    vizinhos(i, n, (j) => { quantos += m[j] })
    menor[i] = quantos === 6 ? 1 : 0 // na beira da caixa faltam vizinhos, e o voxel sai
  }
  const saida = menor.slice()
  for (let i = 0; i < m.length; i++) if (menor[i]) vizinhos(i, n, (j) => { saida[j] = 1 })
  return saida
}

export function mediana(v: number[]): number {
  v.sort((a, b) => a - b)
  const k = v.length >> 1
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2
}

/** o voxel do pedaco mais perto do meio dele: num pedaco curvo, o meio pode cair fora */
export function meioDe(voxels: Int32Array, n: Trio): Trio {
  const lugar = (i: number): Trio => [i % n[0], Math.floor(i / n[0]) % n[1], Math.floor(i / (n[0] * n[1]))]
  const meio = [0, 0, 0]
  voxels.forEach((i) => lugar(i).forEach((c, e) => { meio[e] += c / voxels.length }))
  let [melhor, menor] = [lugar(voxels[0]), Infinity]
  voxels.forEach((i) => {
    const p = lugar(i)
    const d = p.reduce((s, c, e) => s + (c - meio[e]) ** 2, 0)
    if (d < menor) { menor = d; melhor = p }
  })
  return melhor
}

/**
 * `tinta`: 0/1 por voxel; `tons`: a densidade de TODOS os voxels da caixa. null = a pintura nao tem parte
 * larga e densa o bastante para dizer o que e o dente (muito pouca tinta, canal, seio).
 */
export function sugerirTintaFora(tinta: Uint8Array, tons: Int16Array, dimensoes: Trio, espacamento: Trio): Sugestoes | null {
  const total = tinta.length
  if (tons.length !== total) return null
  const menor = Math.min(...espacamento)
  const lado = espacamento.map((e) => e / menor)
  const emVoxels2 = (mm: number) => (mm / menor) ** 2
  const voxelMm3 = espacamento[0] * espacamento[1] * espacamento[2]

  const li = suave(Float32Array.from(tons, (v) => Math.min(FAIXA_HU[1], Math.max(FAIXA_HU[0], v))), dimensoes)
  const fundo = distancia2((i) => !tinta[i], dimensoes, lado)
  const [doMiolo, todos]: number[][] = [[], []]
  for (let i = 0; i < total; i++) if (tinta[i]) { todos.push(li[i]); if (fundo[i] > emVoxels2(MIOLO_MM)) doMiolo.push(li[i]) }
  if (!todos.length) return null
  const tipico = mediana(doMiolo.length > MIOLO_MINIMO ? doMiolo : todos)
  if (!(tipico > 0)) return null

  const cheio = semBuracosNosCortes(semBuracos(tinta.map((t, i) => (t && (li[i] / tipico) * 100 >= TOM_MINIMO ? 1 : 0)), dimensoes), dimensoes)
  const denso = cheio.map((c, i) => c & tinta[i])
  const ateBorda = distancia2((i) => !denso[i], dimensoes, lado)
  const largo = partes(denso.map((d, i) => (d && ateBorda[i] > emVoxels2(RAIO_MM) ? 1 : 0)), dimensoes)
  if (!largo.length) return null
  const maior = Math.max(...largo.map((p) => p.length))
  const nucleo = new Uint8Array(total)
  for (const p of largo) if (p.length > PARTE_DO_MAIOR * maior) p.forEach((i) => { nucleo[i] = 1 })
  const ateNucleo = distancia2((i) => nucleo[i] === 1, dimensoes, lado)
  const dente = semBuracos(denso.map((d, i) => (d && ateNucleo[i] <= emVoxels2(RAIO_MM + FOLGA_MM) ? 1 : 0)), dimensoes)
  const achados = partes(abrir(tinta.map((t, i) => (t && !dente[i] ? 1 : 0)), dimensoes), dimensoes)
    .filter((p) => p.length * voxelMm3 >= PEDACO_MM3)
    .sort((a, b) => b.length - a.length)
  return {
    pedacos: achados.slice(0, MAXIMO_DE_PEDACOS).map((voxels) => ({ voxels, centro: meioDe(voxels, dimensoes) })),
    aMais: Math.max(0, achados.length - MAXIMO_DE_PEDACOS),
  }
}
