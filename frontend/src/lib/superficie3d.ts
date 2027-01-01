/**
 * SUPERFICIE LISA DA ESTRUTURA PINTADA (RDX-310, pedido do Luciano de 31/12/2026).
 *
 * A tinta entra no 3D como 0 ou 1 por voxel, e o degrau dos voxels aparece na superficie, mesmo com
 * a pintura perfeita. Aqui o volume 0/1 vira um campo continuo, em que o meio do caminho (0,5) passa
 * sem degrau pela borda da pintura:
 *   - onde a estrutura e grossa, media gaussiana de SIGMA lados do menor voxel;
 *   - onde ela e fina (pino, ponta da raiz, canal), a tinta fica como esta: a media a faria encolher,
 *     sumir ou, no caso do canal, fechar;
 *   - a parte grossa e deslocada um pouco, ate o volume da malha pronta ser o pintado.
 * So muda o desenho (tela, foto e STL). A pintura guardada e o volume calculado nao mudam.
 */
export interface Campo3d {
  valores: Float32Array
  dimensoes: [number, number, number]
  /** quantos voxels de folga entraram de cada lado (a origem recua isso) */
  folga: number
}

const SIGMA = 1.2
/** em lados do menor voxel: o que nao cabe numa bola deste raio e fino */
const RAIO_GROSSO = 3.5
/** degrau dos voxels que ainda conta como grosso (canto de parede curva) */
const SOBRA = 1
/** voxels: ate onde a tinta fica intacta em volta do fino, e a passagem dali ate a media inteira */
const PERTO = 1
const PASSAGEM = 3
/** diferenca aceita entre o volume da malha e o pintado (o criterio e 1%) */
const ERRO = 0.005
/** deslocar mais que isso mudaria a forma */
const DESVIO_MAXIMO = 0.1
const FOLGA = 4
/** acima disso a conta pesaria na tela: fica a superficie de antes */
const MAXIMO = 2_000_000

/** media ponderada ao longo de um eixo (passo = distancia entre vizinhos no vetor) */
function suavizarEixo(de: Float32Array, para: Float32Array, n: [number, number, number], eixo: 0 | 1 | 2, pesos: number[]) {
  const passos = [1, n[0], n[0] * n[1]]
  const passo = passos[eixo]
  const [a, b] = ([0, 1, 2] as const).filter((i) => i !== eixo)
  const r = pesos.length - 1
  for (let j = 0; j < n[b]; j++) for (let i = 0; i < n[a]; i++) {
    const base = i * passos[a] + j * passos[b]
    for (let k = 0; k < n[eixo]; k++) {
      let soma = de[base + k * passo] * pesos[0]
      for (let d = 1; d <= r; d++) {
        if (k - d >= 0) soma += de[base + (k - d) * passo] * pesos[d]
        if (k + d < n[eixo]) soma += de[base + (k + d) * passo] * pesos[d]
      }
      para[base + k * passo] = soma
    }
  }
}

function gaussiana(v: Float32Array, n: [number, number, number], sigmas: number[]): Float32Array {
  const pesos = sigmas.map((sigma) => {
    const p = Array.from({ length: Math.ceil(3 * sigma) + 1 }, (_, d) => Math.exp(-(d * d) / (2 * sigma * sigma)))
    const total = p[0] + 2 * p.slice(1).reduce((s, x) => s + x, 0)
    return p.map((x) => x / total)
  })
  const [x, y] = [new Float32Array(v.length), new Float32Array(v.length)]
  suavizarEixo(v, x, n, 0, pesos[0])
  suavizarEixo(x, y, n, 1, pesos[1])
  suavizarEixo(y, x, n, 2, pesos[2])
  return x
}

/** quadrado da distancia, em lados do menor voxel, ate o voxel mais perto com `alvo` (Felzenszwalb e Huttenlocher, 2012) */
function distancia2(alvo: (i: number) => boolean, n: [number, number, number], lado: number[]): Float32Array {
  const total = n[0] * n[1] * n[2]
  const d = new Float32Array(total)
  for (let i = 0; i < total; i++) d[i] = alvo(i) ? 0 : 1e9
  const passos = [1, n[0], n[0] * n[1]]
  const maior = Math.max(...n)
  const [f, v, z] = [new Float64Array(maior), new Int32Array(maior), new Float64Array(maior + 1)]
  for (const eixo of [0, 1, 2] as const) {
    const [a, b] = ([0, 1, 2] as const).filter((i) => i !== eixo)
    const [m, passo, l2] = [n[eixo], passos[eixo], lado[eixo] ** 2]
    for (let j = 0; j < n[b]; j++) for (let i = 0; i < n[a]; i++) {
      const base = i * passos[a] + j * passos[b]
      for (let q = 0; q < m; q++) f[q] = d[base + q * passo] / l2
      let k = 0
      v[0] = 0
      z[0] = -Infinity
      z[1] = Infinity
      for (let q = 1; q < m; q++) {
        let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])
        while (s <= z[k]) {
          k--
          s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k])
        }
        k++
        v[k] = q
        z[k] = s
        z[k + 1] = Infinity
      }
      k = 0
      for (let q = 0; q < m; q++) {
        while (z[k + 1] < q) k++
        d[base + q * passo] = ((q - v[k]) ** 2 + f[v[k]]) * l2
      }
    }
  }
  return d
}

/** volume de uma malha fechada, pelos triangulos (formato do vtk: 3, a, b, c) */
export function volumeDaMalha(p: ArrayLike<number>, t: ArrayLike<number>): number {
  let soma = 0
  for (let k = 0; k < t.length; k += 4) {
    const [a, b, c] = [3 * t[k + 1], 3 * t[k + 2], 3 * t[k + 3]]
    soma += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])
  }
  return Math.abs(soma) / 6
}

/**
 * O campo continuo da estrutura. `volumePronto` monta a malha que vai para a tela e devolve o volume
 * dela: e por ele que o campo e ajustado. null = grande demais ou so parte fina ou sem
 * chegar ao volume pintado (vale a superficie de antes).
 */
export function campoLiso(voxels: Uint8Array, dimensoes: [number, number, number], espacamento: [number, number, number], volumePronto: (c: Campo3d) => number): Campo3d | null {
  // tudo em lados do menor voxel: corte grosso (z de 1 mm) nao espalha a tinta para o corte vizinho
  const menor = Math.min(...espacamento)
  const lado = espacamento.map((e) => e / menor)
  const n = dimensoes.map((d) => d + 2 * FOLGA) as [number, number, number]
  const total = n[0] * n[1] * n[2]
  if (total > MAXIMO) return null
  const tinta = new Float32Array(total)
  let pintados = 0
  for (let z = 0, i = 0; z < dimensoes[2]; z++) for (let y = 0; y < dimensoes[1]; y++) for (let x = 0; x < dimensoes[0]; x++, i++) {
    if (!voxels[i]) continue
    tinta[x + FOLGA + n[0] * (y + FOLGA + n[1] * (z + FOLGA))] = 1
    pintados++
  }
  // fino = tinta (ou vao, como o canal) onde uma bola de raio RAIO_GROSSO nao passa
  const fino = new Uint8Array(total)
  let temGrosso = false
  for (const dentro of [1, 0]) {
    const ateOutro = distancia2((i) => tinta[i] !== dentro, n, lado)
    const ateMiolo = distancia2((i) => ateOutro[i] > RAIO_GROSSO * RAIO_GROSSO, n, lado)
    for (let i = 0; i < total; i++) {
      if (tinta[i] !== dentro) continue
      if (ateMiolo[i] > (RAIO_GROSSO + SOBRA) ** 2) fino[i] = 1
      else if (dentro) temGrosso = true
    }
  }
  if (!temGrosso) return null
  // 0 colado no fino, 1 longe dele: a passagem e gradual, para nao aparecer emenda
  const ateFino = distancia2((i) => fino[i] === 1, n, lado)
  const peso = ateFino.map((d) => Math.min(1, Math.max(0, (Math.sqrt(d) - PERTO) / PASSAGEM)))
  // 2 x media - media da media: alisa sem encolher o que e curvo nem estreitar o canal
  const sigmas = lado.map((l) => SIGMA / l)
  const uma = gaussiana(tinta, n, sigmas)
  const media = gaussiana(uma, n, sigmas).map((duas, i) => Math.min(1, Math.max(0, 2 * uma[i] - duas)))
  const ajuste = new Float32Array(total)
  let porDesvio = 0
  for (let i = 0; i < total; i++) {
    // so perto da borda: longe dela fica exatamente 0 ou 1, sem casca solta
    ajuste[i] = peso[i] * 4 * media[i] * (1 - media[i])
    porDesvio += 1.1 * ajuste[i]
  }
  // desloca a parte grossa ate a malha pronta ter o volume pintado (secante: 2 ou 3 malhas)
  const voxel = espacamento[0] * espacamento[1] * espacamento[2]
  let [desvio, antes] = [0, null as [number, number] | null]
  for (let k = 0; k < 4; k++) {
    const campo: Campo3d = { valores: new Float32Array(total), dimensoes: n, folga: FOLGA }
    for (let i = 0; i < total; i++) campo.valores[i] = peso[i] * media[i] + (1 - peso[i]) * tinta[i] + desvio * ajuste[i]
    const falta = pintados - volumePronto(campo) / voxel
    if (Math.abs(falta) <= pintados * ERRO) return campo
    if (antes && antes[1] !== falta && desvio !== antes[0]) porDesvio = (antes[1] - falta) / (desvio - antes[0])
    antes = [desvio, falta]
    desvio += falta / porDesvio
    if (!(Math.abs(desvio) <= DESVIO_MAXIMO)) return null
  }
  return null
}
