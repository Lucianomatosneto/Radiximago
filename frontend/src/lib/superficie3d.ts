// A FORMA DA ESTRUTURA PINTADA, ANTES DE VIRAR SUPERFICIE (RDX-176).
//
// O volume pintado e de sim ou nao. Direto dele, o 3D sai com degraus (os contornos de cada
// corte nao casam) e com nervuras (a pintura de um plano passa 1 ou 2 voxels da de outro, e
// sobra uma lamina). Aqui, em tres passos:
//   1. tira as laminas e pontas coladas no corpo da estrutura, e os farelos soltos;
//   2. borra o volume: bastante onde a estrutura e grossa, quase nada onde ela e fina (raiz,
//      canal) ou onde ha um vao estreito entre duas partes;
//   3. escolhe o limite em que a superficie guarda o MESMO volume da pintura.
// So muda o desenho; a pintura e o volume informado continuam os mesmos.
import { desempacotarVoxels, type Estrutura3d } from './segmentacao3d'

export interface Forma3d {
  valores: Uint8Array | Float32Array
  dimensoes: [number, number, number]
  /** o 1o voxel, em mm, no sistema de `origem_mm` */
  origem: [number, number, number]
  /** a superficie passa por este valor */
  limite: number
  /** o volume pintado, em mm3 (sem o arredondamento do que vem do servidor) */
  volume: number
  /** false = o volume cru: pediram assim, ou a estrutura e grande demais para esta conta */
  liso: boolean
}

type Dim = [number, number, number]

// tamanhos em voxels do lado menor
const BORRAO_GROSSO = 2
const BORRAO_FINO = 0.7
/** corpo com menos que o dobro disto (mais 1) de largura e fino */
const MEIA_LARGURA_FINA = 3
/** o mesmo para o vao entre duas partes */
const MEIO_VAO = 2
/** lamina: a parte fina que tem pelo menos isto dos voxels encostados no corpo. A ponta de uma raiz so encosta pela base */
const ENCOSTO_DE_LAMINA = 0.2
/** farelo solto: menos que 1% do total e que isto */
const FARELO = 64
const FOLGA = 5
/** acima disto a conta prenderia a pagina por muitos segundos */
const MAX_VOXELS = 8_000_000

/** uma folga vazia em volta: sem ela, estrutura que encosta na beira do exame sai aberta */
function comFolga(v: Uint8Array, [nx, ny, nz]: Dim, f: number): { v: Uint8Array; dim: Dim } {
  const dim: Dim = [nx + 2 * f, ny + 2 * f, nz + 2 * f]
  const saida = new Uint8Array(dim[0] * dim[1] * dim[2])
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    const de = nx * (y + ny * z)
    saida.set(v.subarray(de, de + nx), f + dim[0] * (y + f + dim[1] * (z + f)))
  }
  return { v: saida, dim }
}

/** chama `f` com o comeco de cada fileira do eixo, o passo entre vizinhos e o tamanho */
function porFileira(dim: Dim, eixo: number, f: (inicio: number, passo: number, n: number) => void) {
  const passos = [1, dim[0], dim[0] * dim[1]]
  const [a, b] = [0, 1, 2].filter((e) => e !== eixo)
  for (let j = 0; j < dim[b]; j++) for (let i = 0; i < dim[a]; i++) f(i * passos[a] + j * passos[b], passos[eixo], dim[eixo])
}

/** engorda (`valor` 1) ou emagrece (`valor` 0) com um bloco de meia largura `r[eixo]`; fora do volume nao conta */
function espalhar(v: Uint8Array, dim: Dim, r: Dim, valor: 0 | 1): Uint8Array {
  let atual = v
  for (let eixo = 0; eixo < 3; eixo++) {
    if (!r[eixo]) continue
    const saida = new Uint8Array(atual)
    porFileira(dim, eixo, (ini, passo, n) => {
      let ate = -1 // ja escrito ate aqui
      for (let k = 0; k < n; k++) if (atual[ini + k * passo] === valor) {
        const fim = Math.min(n - 1, k + r[eixo])
        for (let q = Math.max(ate + 1, k - r[eixo]); q <= fim; q++) saida[ini + q * passo] = valor
        ate = Math.max(ate, fim)
      }
    })
    atual = saida
  }
  return atual
}
/** o que sobra onde cabe um bloco de meia largura `r` */
const ondeCabe = (v: Uint8Array, dim: Dim, r: Dim) => espalhar(espalhar(v, dim, r, 0), dim, r, 1)

function borrar(v: Float32Array, dim: Dim, raios: Dim): Float32Array {
  let atual = v
  for (let eixo = 0; eixo < 3; eixo++) {
    const raio = raios[eixo]
    if (raio < 0.2) continue
    const alcance = Math.ceil(raio * 3)
    const peso = Array.from({ length: alcance + 1 }, (_, i) => Math.exp(-(i * i) / (2 * raio * raio)))
    const soma = peso.reduce((s, p, i) => s + (i ? 2 * p : p), 0)
    const saida = new Float32Array(atual.length)
    porFileira(dim, eixo, (ini, passo, n) => {
      for (let k = 0; k < n; k++) {
        const c = atual[ini + k * passo] / soma
        if (c === 0) continue
        for (let q = Math.max(0, k - alcance); q <= Math.min(n - 1, k + alcance); q++) saida[ini + q * passo] += c * peso[Math.abs(q - k)]
      }
    })
    atual = saida
  }
  return atual
}

/** os pedacos ligados pelas faces, um por vez */
function porPedaco(v: Uint8Array, [nx, ny, nz]: Dim, f: (indices: Int32Array) => void) {
  const visto = new Uint8Array(v.length)
  const fila = new Int32Array(v.length)
  const plano = nx * ny
  for (let i = 0; i < v.length; i++) {
    if (visto[i] || !v[i]) continue
    let [ini, fim] = [0, 1]
    fila[0] = i
    visto[i] = 1
    const ir = (k: number) => { if (v[k] && !visto[k]) { visto[k] = 1; fila[fim++] = k } }
    while (ini < fim) {
      const j = fila[ini++]
      const [x, y, z] = [j % nx, Math.floor(j / nx) % ny, Math.floor(j / plano)]
      if (x > 0) ir(j - 1)
      if (x < nx - 1) ir(j + 1)
      if (y > 0) ir(j - nx)
      if (y < ny - 1) ir(j + nx)
      if (z > 0) ir(j - plano)
      if (z < nz - 1) ir(j + plano)
    }
    f(fila.subarray(0, fim))
  }
}

/** passo 1. A folga em volta garante que os vizinhos existem */
function semLaminas(v: Uint8Array, dim: Dim, total: number): Uint8Array {
  const corpo = ondeCabe(v, dim, [1, 1, 1])
  const saida = new Uint8Array(v)
  const vizinhos = [1, -1, dim[0], -dim[0], dim[0] * dim[1], -dim[0] * dim[1]]
  porPedaco(v.map((x, i) => (x && !corpo[i] ? 1 : 0)), dim, (p) => {
    let encostados = 0
    for (const i of p) if (vizinhos.some((d) => corpo[i + d])) encostados++
    if (encostados >= p.length * ENCOSTO_DE_LAMINA) for (const i of p) saida[i] = 0
  })
  let maior = 0
  porPedaco(saida, dim, (p) => { maior = Math.max(maior, p.length) })
  porPedaco(new Uint8Array(saida), dim, (p) => { if (p.length < maior && p.length < FARELO && p.length < total * 0.01) for (const i of p) saida[i] = 0 })
  return saida
}

/**
 * passo 3: o limite em que a superficie guarda `total` voxels. Quanto de cada voxel da borda fica
 * dentro sai da inclinacao do borrao ali; contar voxels inteiros errava muito em raiz e canal.
 * E uma estimativa: quem monta a superficie confere (`acertarVolume`).
 */
function limiteDoVolume(f: Float32Array, dim: Dim, total: number): number {
  const passos = [1, dim[0], dim[0] * dim[1]]
  const [valores, rampas]: [number[], number[]] = [[], []]
  let cheios = 0
  for (let i = passos[2]; i < f.length - passos[2]; i++) {
    if (f[i] < 0.001) continue
    let rampa = 0
    for (const p of passos) rampa = Math.max(rampa, Math.abs(f[i + p] - f[i - p]) / 2)
    if (f[i] > 0.999 && rampa < 0.001) { cheios++; continue }
    valores.push(f[i])
    rampas.push(Math.max(rampa, 0.001))
  }
  let [baixo, alto] = [0.02, 0.98]
  for (let vez = 0; vez < 14; vez++) {
    const c = (baixo + alto) / 2
    let soma = cheios
    for (let i = 0; i < valores.length; i++) soma += Math.min(1, Math.max(0, 0.5 + (valores[i] - c) / rampas[i]))
    if (soma > total) baixo = c
    else alto = c
  }
  return (baixo + alto) / 2
}

export function formaDaEstrutura(e: Pick<Estrutura3d, 'dados' | 'dimensoes' | 'espacamento_mm' | 'origem_mm'>, suavizar: boolean): Forma3d {
  const cru = desempacotarVoxels(e.dados, e.dimensoes[0] * e.dimensoes[1] * e.dimensoes[2])
  const liso = suavizar && cru.length <= MAX_VOXELS
  const folga = liso ? FOLGA : 1
  const { v, dim } = comFolga(cru, e.dimensoes, folga)
  const origem = e.origem_mm.map((o, i) => o - folga * e.espacamento_mm[i]) as Dim
  let total = 0
  for (const x of v) total += x
  const volume = total * e.espacamento_mm[0] * e.espacamento_mm[1] * e.espacamento_mm[2]
  if (!liso || !total) return { valores: v, dimensoes: dim, origem, limite: 0.5, volume, liso: false }
  // o mesmo tamanho em mm nos tres eixos
  const menor = Math.min(...e.espacamento_mm)
  const emMm = (voxels: number) => e.espacamento_mm.map((x) => (voxels * menor) / x) as Dim
  const inteiro = (voxels: number) => emMm(voxels).map(Math.round) as Dim
  const limpo = semLaminas(v, dim, total)
  const grosso = espalhar(ondeCabe(limpo, dim, inteiro(MEIA_LARGURA_FINA)), dim, inteiro(3), 1)
  const aberto = espalhar(ondeCabe(limpo.map((x) => 1 - x), dim, inteiro(MEIO_VAO)), dim, inteiro(3), 1)
  const quanto = borrar(Float32Array.from(grosso, (x, i) => x & (aberto[i] | limpo[i])), dim, emMm(1.5))
  const base = Float32Array.from(limpo)
  const [forte, leve] = [borrar(base, dim, emMm(BORRAO_GROSSO)), borrar(base, dim, emMm(BORRAO_FINO))]
  for (let i = 0; i < forte.length; i++) forte[i] = quanto[i] * forte[i] + (1 - quanto[i]) * leve[i]
  return { valores: forte, dimensoes: dim, origem, limite: limiteDoVolume(forte, dim, total), volume, liso: true }
}

/** o volume cercado pelos triangulos, na unidade dos pontos */
export function volumeDosTriangulos(pontos: ArrayLike<number>, faces: ArrayLike<number>): number {
  if (faces.length === 0) return 0
  // longe do zero, a soma perderia precisao: conta a partir do 1o ponto
  const [ox, oy, oz] = [pontos[0], pontos[1], pontos[2]]
  let soma = 0
  for (let i = 0; i < faces.length; i += 4) { // 3, a, b, c
    const [a, b, c] = [faces[i + 1] * 3, faces[i + 2] * 3, faces[i + 3] * 3]
    const [ax, ay, az] = [pontos[a] - ox, pontos[a + 1] - oy, pontos[a + 2] - oz]
    const [bx, by, bz] = [pontos[b] - ox, pontos[b + 1] - oy, pontos[b + 2] - oz]
    const [cx, cy, cz] = [pontos[c] - ox, pontos[c + 1] - oy, pontos[c + 2] - oz]
    soma += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)
  }
  return Math.abs(soma) / 6
}

/** acerta o limite ate a superficie ter o volume pedido, com ate 2% de diferenca. `medir` = o volume com um limite */
export function acertarVolume(limite: number, alvo: number, medir: (limite: number) => number): void {
  let [baixo, alto, c] = [0.02, 0.98, limite]
  for (let vez = 0; vez < 7; vez++) {
    const volume = medir(c)
    if (Math.abs(volume - alvo) <= alvo * 0.02) return
    if (volume > alvo) baixo = c // limite maior = menos volume
    else alto = c
    c = (baixo + alto) / 2
  }
}
