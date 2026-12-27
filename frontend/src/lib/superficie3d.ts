// A FORMA DA ESTRUTURA PINTADA, ANTES DE VIRAR SUPERFICIE (RDX-176).
//
// O volume pintado e de sim ou nao. Direto dele, o 3D sai com degraus (os contornos de cada
// corte nao casam) e com nervuras (a pintura de um plano passa 1 ou 2 voxels da de outro, e
// sobra uma lamina). Aqui, em tres passos:
//   1. sai o que o servidor diz que sobrou de outro plano (`sobras`). Nada e adivinhado pela
//      forma: uma raiz fina parece uma lamina, e a ponta dela, um farelo;
//   2. o volume e borrado so onde a estrutura e grossa, e tanto mais quanto mais grossa. Raiz
//      fina, canal, ponta e vao estreito entre duas partes ficam como foram pintados;
//   3. quem monta a superficie acerta o limite para ela guardar o volume da pintura.
// So muda o desenho; a pintura e o volume informado continuam os mesmos.
import { desempacotarVoxels, type Estrutura3d } from './segmentacao3d'

export interface Forma3d {
  valores: Uint8Array | Float32Array
  dimensoes: [number, number, number]
  /** o 1o voxel, em mm, no sistema de `origem_mm` */
  origem: [number, number, number]
  /** a superficie passa por este valor */
  limite: number
  /** o volume que a superficie deve ter, em mm3 */
  volume: number
  /** false = o volume cru: pediram assim, ou a estrutura e grande demais para esta conta */
  liso: boolean
}

type Dim = [number, number, number]

/** em voxels do lado menor: quem tem ao menos `largura` em todas as direcoes recebe `borrao` */
const NIVEIS = [{ largura: 7, borrao: 1 }, { largura: 13, borrao: 2 }]
/** entre duas partes, vao mais estreito que isto nao e borrado: elas se juntariam */
const VAO = 5
/** ate onde o borrao vale em volta da parte grossa: a pele dela */
const AO_REDOR = 2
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

export function formaDaEstrutura(e: Pick<Estrutura3d, 'dados' | 'sobras' | 'dimensoes' | 'espacamento_mm' | 'origem_mm'>, suavizar: boolean): Forma3d {
  const quantos = e.dimensoes[0] * e.dimensoes[1] * e.dimensoes[2]
  const liso = suavizar && quantos <= MAX_VOXELS
  const folga = liso ? FOLGA : 1
  const abrir = (dados: string) => comFolga(desempacotarVoxels(dados, quantos), e.dimensoes, folga)
  const { v, dim } = abrir(e.dados)
  const origem = e.origem_mm.map((o, i) => o - folga * e.espacamento_mm[i]) as Dim
  let total = 0
  for (const x of v) total += x
  const vox = e.espacamento_mm[0] * e.espacamento_mm[1] * e.espacamento_mm[2]
  if (!liso || !total) return { valores: v, dimensoes: dim, origem, limite: 0.5, volume: total * vox, liso: false }
  // o mesmo tamanho em mm nos tres eixos
  const menor = Math.min(...e.espacamento_mm)
  const emMm = (voxels: number) => e.espacamento_mm.map((x) => (voxels * menor) / x) as Dim
  const meia = (largura: number) => emMm((largura - 1) / 2).map(Math.round) as Dim
  const sobras = e.sobras ? abrir(e.sobras).v : null
  const limpo = sobras ? v.map((x, i) => (x && !sobras[i] ? 1 : 0)) : v
  let restou = 0
  for (const x of limpo) restou += x
  // o volume pintado; se sairam muitas sobras, a forma nao incha para devolve-las
  const alvo = Math.max(restou, Math.min(total * 0.99, restou * 1.05))
  const aberto = espalhar(ondeCabe(limpo.map((x) => 1 - x), dim, meia(VAO)), dim, emMm(1).map(Math.round) as Dim, 1)
  const base = Float32Array.from(limpo)
  const f = new Float32Array(base)
  for (const { largura, borrao } of NIVEIS) {
    const grosso = espalhar(ondeCabe(limpo, dim, meia(largura)), dim, emMm(AO_REDOR).map(Math.round) as Dim, 1)
    // a passagem de um nivel para o outro e gradual: sem costura
    const quanto = borrar(Float32Array.from(grosso, (x, i) => x & (aberto[i] | limpo[i])), dim, emMm(1.5))
    const borrado = borrar(base, dim, emMm(borrao))
    for (let i = 0; i < f.length; i++) f[i] += quanto[i] * (borrado[i] - f[i])
  }
  return { valores: f, dimensoes: dim, origem, limite: limiteDoVolume(f, dim, alvo), volume: alvo * vox, liso: true }
}

/** o volume cercado pelos triangulos, na unidade dos pontos; `perto` = um ponto deles */
export function volumeDosTriangulos(pontos: ArrayLike<number>, faces: ArrayLike<number>, perto = 0): number {
  if (faces.length === 0) return 0
  // longe do zero, a soma perderia precisao: conta a partir de um ponto
  const [ox, oy, oz] = [pontos[perto * 3], pontos[perto * 3 + 1], pontos[perto * 3 + 2]]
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

/** os triangulos sem os pedacos soltos menores que meio voxel: sao o resto de uma lamina que o borrao
 *  desfez, ou um voxel sozinho, que a suavizacao ja reduziu a um ponto. O que tem corpo fica. */
export function semPoeira(pontos: ArrayLike<number>, faces: ArrayLike<number>, voxel: number): Uint32Array {
  const pai = Uint32Array.from({ length: pontos.length / 3 }, (_, i) => i)
  const raiz = (i: number) => {
    while (pai[i] !== i) i = pai[i] = pai[pai[i]]
    return i
  }
  for (let i = 0; i < faces.length; i += 4) {
    pai[raiz(faces[i + 1])] = raiz(faces[i + 2])
    pai[raiz(faces[i + 2])] = raiz(faces[i + 3])
  }
  const pedacos = new Map<number, number[]>()
  for (let i = 0; i < faces.length; i += 4) {
    const r = raiz(faces[i + 1])
    const lista = pedacos.get(r) ?? []
    if (!lista.length) pedacos.set(r, lista)
    lista.push(3, faces[i + 1], faces[i + 2], faces[i + 3])
  }
  const ficam = [...pedacos.values()].filter((p) => volumeDosTriangulos(pontos, p, p[1]) >= voxel / 2)
  if (!ficam.length) return Uint32Array.from(faces)
  const saida = new Uint32Array(ficam.reduce((n, p) => n + p.length, 0))
  let em = 0
  for (const p of ficam) { saida.set(p, em); em += p.length }
  return saida
}

/** a pagina fica presa enquanto isto roda: passado este tempo, vale o melhor ate ali */
const PRAZO_MS = 1500
/** acerta o limite ate a superficie ter o volume pedido, com ate 1,5% de diferenca; false = nao deu.
 *  `medir` = monta a superficie com um limite e devolve o volume; a ultima montada e a melhor. */
export function acertarVolume(limite: number, alvo: number, medir: (limite: number) => number): boolean {
  const comeco = performance.now()
  let [baixo, alto, c] = [0.02, 0.98, limite]
  let melhor = { c, erro: Infinity }
  for (let vez = 0; vez < 7; vez++) {
    const volume = medir(c)
    const erro = Math.abs(volume - alvo)
    if (erro < melhor.erro) melhor = { c, erro }
    if (erro <= alvo * 0.015) return true
    if (performance.now() - comeco > PRAZO_MS) break
    if (volume > alvo) baixo = c // limite maior = menos volume
    else alto = c
    c = (baixo + alto) / 2
  }
  if (melhor.c !== c) medir(melhor.c)
  return false
}
