/**
 * SUPERFICIE LISA DA ESTRUTURA PINTADA (RDX-310, pedido do Luciano de 31/12/2026).
 *
 * A tinta entra no 3D como 0 ou 1 por voxel, e o degrau dos voxels aparece na superficie, mesmo com
 * a pintura perfeita. Aqui o volume 0/1 vira um campo continuo, em que o meio do caminho (0,5) passa
 * sem degrau pela borda da pintura:
 *   - onde a estrutura e grossa, media gaussiana de SIGMA lados do menor voxel;
 *   - onde ela e fina (pino, ponta da raiz, canal), a tinta fica como esta: a media a faria encolher,
 *     sumir ou, no caso do canal, fechar;
 *   - a parte grossa e deslocada um pouco, para o volume continuar o que foi pintado.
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
const RAIO_GROSSO = 3
/** degrau dos voxels que ainda conta como grosso (canto de parede curva) */
const SOBRA = 1
/** voxels: ate onde a tinta fica intacta em volta do fino, e a passagem dali ate a media inteira */
const PERTO = 1
const PASSAGEM = 3
const FOLGA = 4
/** acima disso a conta pesaria na tela: fica a superficie de antes */
const MAXIMO = 3_000_000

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

/** quanto do voxel fica dentro da superficie de nivel 0,5, pela inclinacao do campo ali */
function volumeDentro(f: Float32Array, ajuste: Float32Array, desvio: number, n: [number, number, number]): number {
  const [, py, pz] = [1, n[0], n[0] * n[1]]
  const em = (i: number) => f[i] + desvio * ajuste[i]
  let soma = 0
  for (let z = 1; z < n[2] - 1; z++) for (let y = 1; y < n[1] - 1; y++) for (let x = 1; x < n[0] - 1; x++) {
    const i = x + y * py + z * pz
    const v = em(i) - 0.5
    if (v <= -0.499 || v >= 0.499) { if (v > 0) soma++; continue }
    const inclinacao = (Math.abs(em(i + 1) - em(i - 1)) + Math.abs(em(i + py) - em(i - py)) + Math.abs(em(i + pz) - em(i - pz))) / 2
    soma += Math.min(1, Math.max(0, 0.5 + v / Math.max(inclinacao, 1e-3)))
  }
  return soma
}

/** O campo continuo da estrutura; null = grande demais ou so parte fina (vale a superficie de antes). */
export function campoLiso(voxels: Uint8Array, dimensoes: [number, number, number], espacamento: [number, number, number]): Campo3d | null {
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
  const media = gaussiana(tinta, n, lado.map((l) => SIGMA / l))
  const valores = new Float32Array(total)
  const ajuste = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    valores[i] = peso[i] * media[i] + (1 - peso[i]) * tinta[i]
    // so perto da borda: longe dela fica exatamente 0 ou 1, sem casca solta
    ajuste[i] = peso[i] * 4 * media[i] * (1 - media[i])
  }
  // a media encolhe o que e curvo: desloca a parte grossa ate o volume voltar ao pintado
  let [menos, mais] = [-0.2, 0.2]
  for (let k = 0; k < 10; k++) {
    const meio = (menos + mais) / 2
    if (volumeDentro(valores, ajuste, meio, n) < pintados) menos = meio
    else mais = meio
  }
  // nao chegou ao volume pintado (1%): nao arrisca mudar a forma
  if (Math.abs(volumeDentro(valores, ajuste, menos, n) - pintados) > pintados / 100) return null
  for (let i = 0; i < total; i++) valores[i] += menos * ajuste[i]
  return { valores, dimensoes: n, folga: FOLGA }
}
