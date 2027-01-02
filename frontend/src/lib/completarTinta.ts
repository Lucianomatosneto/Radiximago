/**
 * COMPLETAR A TINTA QUE FALTA NA BORDA DO DENTE (RDX-366, pedido do Luciano de 01/01/2027). Sem IA.
 *
 * O fundo da tinta e "dente"; o que esta longe dela, ou e pouco denso e fica fora dela, e "fora". Cada voxel da faixa entre
 * os dois vai para o lado a que se chega mais facil andando pela imagem, sem cruzar borda (random walker: L. Grady, 2006).
 * Entra so o que esta perto da tinta, ligado a ela. Isto so PROPOE: quem aceita e a pessoa.
 * A conta e a do `random_walker` do scikit-image (BSD-3), com que o metodo foi ajustado e provado; o codigo e nosso.
 * Metodo e prova no Projeto (ENSAIO_completar_tinta).
 */
import { distancia2 } from './superficie3d'
import { FAIXA_HU, MIOLO_MINIMO, MIOLO_MM, mediana, partes, semBuracos, suave, vizinhos, type Trio } from './tintaFora'

/** mais fundo que isto na tinta, e dente com certeza */
const FUNDO_MM = 0.45
/** mais longe que isto da tinta, e fora com certeza */
const LONGE_MM = 1.4
/** fora da tinta, com menos que isto do tom do miolo, tambem e fora */
const TOM_DE_FORA = 55
/** ate onde a tinta pode crescer */
export const ALCANCE_MM = 0.7
/** acima disto, metal e esmalte sao iguais */
const TOM_MAXIMO = 160
/** quanto a borda da imagem segura a caminhada */
const BETA = 100
const TOLERANCIA = 0.01
const MAXIMO_DE_VOLTAS = 2000
/** exame sem o tamanho do pixel: a conta usa pontos da imagem, como se cada um tivesse o tamanho dos do ajuste */
export const PONTO_DO_AJUSTE: Trio = [0.3, 0.3, 0.3]

/** a chance de cada voxel com `marca` 0 chegar antes a um de marca 1 do que a um de marca 2; gradiente conjugado, com a diagonal */
function caminhar(tom: Float32Array, marca: Uint8Array, n: Trio): Float64Array {
  const total = tom.length
  let [soma, soma2] = [0, 0]
  for (let i = 0; i < total; i++) { soma += tom[i]; soma2 += tom[i] * tom[i] }
  const desvio = Math.sqrt(Math.max(0, soma2 / total - (soma / total) ** 2)) || 1
  const fator = -BETA / (10 * desvio)

  const lugar = new Int32Array(total).fill(-1)
  const livres: number[] = []
  for (let i = 0; i < total; i++) if (!marca[i]) { lugar[i] = livres.length; livres.push(i) }
  const m = livres.length
  const [quem, peso] = [new Int32Array(6 * m).fill(-1), new Float64Array(6 * m)]
  const [diagonal, b] = [new Float64Array(m), new Float64Array(m)]
  livres.forEach((i, k) => {
    let v = 6 * k
    vizinhos(i, n, (j) => {
      const w = Math.exp(fator * (tom[i] - tom[j]) ** 2) + 1e-10
      diagonal[k] += w
      if (marca[j] === 1) b[k] += w
      else if (!marca[j]) { quem[v] = lugar[j]; peso[v++] = w }
    })
  })
  const x = new Float64Array(m)
  const r = b.slice()
  const p = new Float64Array(m)
  const q = new Float64Array(m)
  const norma = (a: Float64Array) => { let s = 0; for (let k = 0; k < m; k++) s += a[k] * a[k]; return Math.sqrt(s) }
  const alvo = TOLERANCIA * norma(b)
  let antes = 0
  for (let volta = 0; volta < MAXIMO_DE_VOLTAS && norma(r) > alvo; volta++) {
    let rz = 0
    for (let k = 0; k < m; k++) rz += (r[k] * r[k]) / diagonal[k]
    const beta = volta ? rz / antes : 0
    for (let k = 0; k < m; k++) p[k] = r[k] / diagonal[k] + beta * p[k]
    let pq = 0
    for (let k = 0; k < m; k++) {
      let s = diagonal[k] * p[k]
      for (let v = 6 * k; v < 6 * k + 6 && quem[v] >= 0; v++) s -= peso[v] * p[quem[v]]
      q[k] = s
      pq += p[k] * s
    }
    const alfa = rz / pq
    for (let k = 0; k < m; k++) { x[k] += alfa * p[k]; r[k] -= alfa * q[k] }
    antes = rz
  }
  const chance = new Float64Array(total)
  livres.forEach((i, k) => { chance[i] = x[k] })
  return chance
}

export interface PedidoDeCompletar { tinta: Uint8Array; tons: Int16Array; ocupados: Uint8Array | null; dimensoes: Trio; espacamento: Trio }

/**
 * Os voxels a acrescentar (0/1), ou null quando a pintura nao serve para a conta (muito fina, sem tom).
 * `tinta`: 0/1 por voxel; `tons`: a densidade de TODOS os voxels da caixa, com folga em volta da tinta;
 * `ocupados`: a tinta das outras estruturas, em que nao se entra.
 */
export function completarTinta({ tinta, tons, ocupados, dimensoes, espacamento }: PedidoDeCompletar): Uint8Array | null {
  const total = tinta.length
  if (tons.length !== total || (ocupados && ocupados.length !== total)) return null
  const menor = Math.min(...espacamento)
  const lado = espacamento.map((e) => e / menor)
  const emVoxels2 = (mm: number) => (mm / menor) ** 2
  const li = suave(Float32Array.from(tons, (v) => Math.min(FAIXA_HU[1], Math.max(FAIXA_HU[0], v))), dimensoes)
  const fundo = distancia2((i) => !tinta[i], dimensoes, lado)
  const longe = distancia2((i) => tinta[i] === 1, dimensoes, lado)
  const [doMiolo, todos]: number[][] = [[], []]
  for (let i = 0; i < total; i++) if (tinta[i]) { todos.push(li[i]); if (fundo[i] > emVoxels2(MIOLO_MM)) doMiolo.push(li[i]) }
  if (!todos.length) return null
  const tipico = mediana(doMiolo.length > MIOLO_MINIMO ? doMiolo : todos)
  if (!(tipico > 0)) return null

  const marca = new Uint8Array(total)
  let [temFundo, temFora] = [false, false]
  for (let i = 0; i < total; i++) {
    if (tinta[i]) { if (fundo[i] > emVoxels2(FUNDO_MM)) { marca[i] = 1; temFundo = true } }
    else if (ocupados?.[i] || longe[i] > emVoxels2(LONGE_MM) || (li[i] / tipico) * 100 < TOM_DE_FORA) { marca[i] = 2; temFora = true }
  }
  if (!temFundo || !temFora) return null // sem um dos lados, tudo iria para o outro
  const chance = caminhar(li.map((v) => Math.min(TOM_MAXIMO, Math.max(0, (v / tipico) * 100)) / 100), marca, dimensoes)

  // canal e cavidade ja cercados de tinta: quem os deixou vazios foi a pessoa
  const cercado = semBuracos(tinta, dimensoes)
  const pode = (i: number) => !cercado[i] && !ocupados?.[i] && longe[i] < emVoxels2(ALCANCE_MM)
  const junto = partes(tinta.map((t, i) => (t || (chance[i] > 0.5 && pode(i)) ? 1 : 0)), dimensoes).filter((p) => p.some((i) => tinta[i]))
  const cheio = new Uint8Array(total)
  for (const p of junto) p.forEach((i) => { cheio[i] = 1 })
  return semBuracos(cheio, dimensoes).map((c, i) => (c && !tinta[i] && pode(i) ? 1 : 0))
}
