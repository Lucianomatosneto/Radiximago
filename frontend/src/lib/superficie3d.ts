// A FORMA DA ESTRUTURA PINTADA, ANTES DE VIRAR SUPERFICIE (RDX-176).
//
// O volume pintado e de sim ou nao. Direto dele, o 3D sai com degraus (os contornos de cada
// corte nao casam) e com nervuras (a pintura de um plano passa 1 ou 2 voxels da de outro, e
// sobra uma lamina). Aqui o volume e suavizado e o limite e escolhido para ficar com a MESMA
// quantidade de voxels: lamina fina some, a forma nao encolhe. So muda o desenho; a pintura e
// o volume informado continuam os mesmos.
import { desempacotarVoxels, type Estrutura3d } from './segmentacao3d'

export interface Forma3d {
  valores: Uint8Array | Float32Array
  dimensoes: [number, number, number]
  /** o 1o voxel, em mm, no sistema de `origem_mm` */
  origem: [number, number, number]
  /** a superficie passa por este valor */
  limite: number
  /** false = o volume cru: pediram assim, ou a estrutura e fina ou grande demais para esta conta */
  liso: boolean
}

/** raios tentados, em voxels (do lado menor): estrutura fina, como um canal, some com o maior */
const RAIOS = [2, 1.5, 1, 0.6]
/** o raio nao passa desta parte da largura: em estrutura pequena, comeria as pontas */
const PARTE_DA_LARGURA = 0.08
/** limite menor que isto = a suavizacao desmanchou a estrutura: tenta um raio menor */
const LIMITE_MINIMO = 0.35
/** pedaco solto com menos que isto do total nao e desenhado */
const PEDACO_MINIMO = 0.01
/** acima disto a conta prenderia a pagina */
const MAX_VOXELS = 12_000_000
const FAIXAS = 4096

/** uma folga vazia em volta: sem ela, estrutura que encosta na beira do exame sai aberta */
function comFolga(v: Uint8Array, [nx, ny, nz]: [number, number, number], f: number): { v: Uint8Array; dim: [number, number, number] } {
  const dim: [number, number, number] = [nx + 2 * f, ny + 2 * f, nz + 2 * f]
  const saida = new Uint8Array(dim[0] * dim[1] * dim[2])
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    const de = nx * (y + ny * z)
    saida.set(v.subarray(de, de + nx), f + dim[0] * (y + f + dim[1] * (z + f)))
  }
  return { v: saida, dim }
}

/** suaviza ao longo de um eixo (passo = distancia entre vizinhos nesse eixo) */
function borrar(v: Float32Array, n: number, passo: number, raio: number): Float32Array {
  const alcance = Math.ceil(raio * 3)
  if (raio < 0.2) return v
  const peso = Float32Array.from({ length: alcance + 1 }, (_, i) => Math.exp(-(i * i) / (2 * raio * raio)))
  const soma = peso.reduce((s, p, i) => s + (i ? 2 * p : p), 0)
  const saida = new Float32Array(v.length)
  for (let i = 0; i < v.length; i++) {
    const c = v[i]
    if (c === 0) continue
    const k = Math.floor(i / passo) % n
    saida[i] += (c * peso[0]) / soma
    for (let d = 1; d <= alcance; d++) {
      const p = (c * peso[d]) / soma
      if (k + d < n) saida[i + d * passo] += p
      if (k - d >= 0) saida[i - d * passo] += p
    }
  }
  return saida
}

/** o valor acima do qual ficam `quantos` voxels */
function limiteQueMantem(v: Float32Array, quantos: number): number {
  const conta = new Uint32Array(FAIXAS + 1)
  for (const x of v) conta[Math.min(FAIXAS, Math.floor(x * FAIXAS))]++
  let acima = 0
  for (let i = FAIXAS; i > 0; i--) {
    acima += conta[i]
    if (acima >= quantos) return i / FAIXAS
  }
  return 1 / FAIXAS
}

/** apaga os pedacos soltos pequenos (nunca o maior) */
function tirarPedacos(v: Float32Array, [nx, ny, nz]: [number, number, number], limite: number, total: number) {
  const visto = new Uint8Array(v.length)
  const fila = new Int32Array(v.length)
  const pedacos: Int32Array[] = []
  for (let i = 0; i < v.length; i++) {
    if (visto[i] || v[i] < limite) continue
    let [ini, fim] = [0, 1]
    fila[0] = i
    visto[i] = 1
    while (ini < fim) {
      const j = fila[ini++]
      const [x, y, z] = [j % nx, Math.floor(j / nx) % ny, Math.floor(j / (nx * ny))]
      const ir = (k: number) => { if (!visto[k] && v[k] >= limite) { visto[k] = 1; fila[fim++] = k } }
      if (x > 0) ir(j - 1)
      if (x < nx - 1) ir(j + 1)
      if (y > 0) ir(j - nx)
      if (y < ny - 1) ir(j + nx)
      if (z > 0) ir(j - nx * ny)
      if (z < nz - 1) ir(j + nx * ny)
    }
    pedacos.push(fila.slice(0, fim))
  }
  const maior = pedacos.reduce((m, p) => Math.max(m, p.length), 0)
  for (const p of pedacos) if (p.length < maior && p.length < total * PEDACO_MINIMO) for (const j of p) v[j] = 0
}

export function formaDaEstrutura(e: Pick<Estrutura3d, 'dados' | 'dimensoes' | 'espacamento_mm' | 'origem_mm'>, suavizar: boolean): Forma3d {
  const cru = desempacotarVoxels(e.dados, e.dimensoes[0] * e.dimensoes[1] * e.dimensoes[2])
  const liso = suavizar && cru.length <= MAX_VOXELS
  const folga = liso ? 4 : 1
  const { v, dim } = comFolga(cru, e.dimensoes, folga)
  const origem = e.origem_mm.map((o, i) => o - folga * e.espacamento_mm[i]) as [number, number, number]
  const bruta: Forma3d = { valores: v, dimensoes: dim, origem, limite: 0.5, liso: false }
  if (!liso) return bruta
  let total = 0
  for (const x of v) total += x
  if (!total) return bruta
  const menor = Math.min(...e.espacamento_mm)
  // a caixa vem do servidor com 1 voxel vazio de cada lado
  const largura = Math.min(...e.dimensoes.map((n, i) => ((n - 2) * e.espacamento_mm[i]) / menor))
  for (const raio of RAIOS) {
    if (raio > RAIOS[RAIOS.length - 1] && raio > largura * PARTE_DA_LARGURA) continue
    let f: Float32Array = Float32Array.from(v)
    // o mesmo raio em mm nos tres eixos
    f = borrar(f, dim[0], 1, (raio * menor) / e.espacamento_mm[0])
    f = borrar(f, dim[1], dim[0], (raio * menor) / e.espacamento_mm[1])
    f = borrar(f, dim[2], dim[0] * dim[1], (raio * menor) / e.espacamento_mm[2])
    const limite = limiteQueMantem(f, total)
    if (limite < LIMITE_MINIMO) continue
    tirarPedacos(f, dim, limite, total)
    return { valores: f, dimensoes: dim, origem, limite, liso: true }
  }
  return bruta
}
