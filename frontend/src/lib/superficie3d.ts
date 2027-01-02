/**
 * SUPERFICIE LISA DA ESTRUTURA PINTADA (RDX-310; refeita na RDX-360, pedido do Luciano de 01/01/2027).
 *
 * A tinta entra no 3D como 0 ou 1 por voxel, e o degrau dos voxels aparece na superficie. Aqui a pintura
 * vira a DISTANCIA ate a borda dela, que e lisa por natureza:
 *   - a distancia passa por uma media, sem se afastar da borda pintada mais do que SOLTO_MM;
 *   - o canal, e o que some com essa media (ponta fina, pino), ficam com uma media menor e, se ainda
 *     sumirem, como foram pintados;
 *   - o resultado e calculado tambem ENTRE os voxels (grade mais fina), e dali saem os triangulos;
 *   - a borda inteira anda um pouco, ate o volume da malha pronta ser o pintado.
 * So muda o desenho (tela, foto e STL). A pintura guardada e o volume calculado nao mudam.
 */
type Trio = [number, number, number]
export interface Campo3d {
  /** 0,5 na superficie, maior dentro */
  valores: Float32Array
  dimensoes: Trio
  /** da grade fina, em mm */
  espacamento: Trio
  /** quanto a origem recua, em mm: entraram voxels de folga em volta */
  recuo: Trio
}

// medidas em lados do menor voxel, quando nao dizem mm
const SIGMA_FORTE = 1.3
const SIGMA_FIM = 1
const SIGMA_LEVE = 0.7
/** a media nao leva a borda mais longe que isto */
const SOLTO_MM = 0.3
const SOLTO = 1
/** menos que meio voxel: nenhum voxel pintado sai, nenhum vazio entra */
const PRESO = 0.45
/** tinta (ou vao) a mais que isto da que restou: sumiu */
const SUMIU_MM = 0.6
const SUMIU = [1.2, 2]
/** vao onde uma bola deste raio nao passa, e longe de onde ela passa: canal, que nao pode estreitar */
const RAIO_CANAL = 3.5
const FUNDO = 2
const CANAL_DE_UM = 0.8
/** tubo: ate este raio, com tinta a no maximo estes voxels, menos nas saidas */
const TUBO_RAIO = 3
const TUBO_ALCANCE = 8
const TUBO_SAIDAS = 3
const TUBO_COMPRIDO = 7
const BOCA = 8
/** em volta do que sumiu a media menor vale inteira, e dali passa aos poucos para a forte */
const PERTO = 2
const PASSAGEM = 3
/** diferenca aceita entre o volume da malha e o pintado (o criterio e 1%) */
const ERRO = 0.005
/** deslocar a borda mais que isto mudaria a forma */
const DESVIO_MAXIMO = 0.4
const FOLGA = 4
/** acima disso a conta pesaria na tela: fica a superficie de antes */
const MAXIMO = 2_000_000
/** acima disso os triangulos saem da grade de sempre, e nao da fina */
const MAXIMO_FINO = 8_000_000

/** media ponderada ao longo de um eixo (passo = distancia entre vizinhos no vetor) */
function suavizarEixo(de: Float32Array, para: Float32Array, n: Trio, eixo: 0 | 1 | 2, pesos: number[]) {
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

function gaussiana(v: Float32Array, n: Trio, sigmas: number[]): Float32Array {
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
export function distancia2(alvo: (i: number) => boolean, n: Trio, lado: number[]): Float32Array {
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

/** entre dois pontos do mesmo lado da borda (0,5), a curva nao passa para o outro: tamparia a boca de um canal */
function ladoCerto(p1: number, p2: number, v: number): number {
  const perto = Math.min(Math.abs(p1 - 0.5), Math.abs(p2 - 0.5)) / 2
  if (p1 > 0.5 && p2 > 0.5) return Math.max(v, 0.5 + perto)
  return p1 < 0.5 && p2 < 0.5 ? Math.min(v, 0.5 - perto) : v
}

/** interpolacao cubica entre pontos da grade (Catmull-Rom), `vezes` pontos novos por intervalo de um eixo */
function refinarEixo(de: Float32Array, n: Trio, eixo: 0 | 1 | 2, vezes: number): [Float32Array, Trio] {
  if (vezes === 1) return [de, n]
  const m = [...n] as Trio
  m[eixo] = (n[eixo] - 1) * vezes + 1
  const para = new Float32Array(m[0] * m[1] * m[2])
  const [pn, pm] = [[1, n[0], n[0] * n[1]], [1, m[0], m[0] * m[1]]]
  const [a, b] = ([0, 1, 2] as const).filter((i) => i !== eixo)
  const pesos = Array.from({ length: vezes }, (_, k) => {
    const t = k / vezes
    return [(-t + 2 * t * t - t ** 3) / 2, (2 - 5 * t * t + 3 * t ** 3) / 2, (t + 4 * t * t - 3 * t ** 3) / 2, (t ** 3 - t * t) / 2]
  })
  const ultimo = n[eixo] - 1
  for (let j = 0; j < n[b]; j++) for (let i = 0; i < n[a]; i++) {
    const [bn, bm] = [i * pn[a] + j * pn[b], i * pm[a] + j * pm[b]]
    const em = (q: number) => de[bn + Math.min(ultimo, Math.max(0, q)) * pn[eixo]]
    for (let q = 0; q < ultimo; q++) {
      const [p0, p1, p2, p3] = [em(q - 1), em(q), em(q + 1), em(q + 2)]
      for (let k = 0; k < vezes; k++) { const w = pesos[k]; para[bm + (q * vezes + k) * pm[eixo]] = ladoCerto(p1, p2, w[0] * p0 + w[1] * p1 + w[2] * p2 + w[3] * p3) }
    }
    para[bm + ultimo * vezes * pm[eixo]] = em(ultimo)
  }
  return [para, m]
}

/**
 * O campo da estrutura. `volumePronto` monta a malha que vai para a tela e devolve o volume dela: e por
 * ele que a borda e acertada. null = grande demais, vazia ou sem chegar ao volume pintado (vale a
 * superficie de antes).
 */
export function campoLiso(voxels: Uint8Array, dimensoes: Trio, espacamento: Trio, volumePronto: (c: Campo3d) => number): Campo3d | null {
  // tudo em lados do menor voxel: corte grosso (z de 1 mm) nao espalha a tinta para o corte vizinho
  const menor = Math.min(...espacamento)
  const lado = espacamento.map((e) => e / menor)
  const n = dimensoes.map((d) => d + 2 * FOLGA) as Trio
  const total = n[0] * n[1] * n[2]
  if (total > MAXIMO) return null
  const tinta = new Uint8Array(total)
  let pintados = 0
  for (let z = 0, i = 0; z < dimensoes[2]; z++) for (let y = 0; y < dimensoes[1]; y++) for (let x = 0; x < dimensoes[0]; x++, i++) {
    if (!voxels[i]) continue
    tinta[x + FOLGA + n[0] * (y + FOLGA + n[1] * (z + FOLGA))] = 1
    pintados++
  }
  if (!pintados) return null
  // distancia ate a borda: negativa dentro
  const pintada = new Float32Array(total)
  for (const dentro of [1, 0]) {
    const d2 = distancia2((i) => tinta[i] !== dentro, n, lado)
    for (let i = 0; i < total; i++) if (tinta[i] === dentro) pintada[i] = (dentro ? -1 : 1) * (Math.sqrt(d2[i]) - 0.5)
  }
  const livre = distancia2((i) => tinta[i] === 0 && pintada[i] > RAIO_CANAL - 0.5, n, lado)
  const canal = (i: number, fundo: number) => tinta[i] === 0 && livre[i] > (RAIO_CANAL + fundo) ** 2
  // tubo: vao cercado de tinta em quase todas as 26 direcoes. O vao entre duas raizes, aberto dos lados, nao e
  const tubo = new Uint8Array(total)
  const direcoes = Array.from({ length: 27 }, (_, k) => [(k % 3) - 1, (Math.floor(k / 3) % 3) - 1, Math.floor(k / 9) - 1]).filter((d) => d.some(Boolean))
  for (let z = 0, i = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) {
    if (pintada[i] > TUBO_RAIO || !canal(i, 1)) continue
    let saidas = 0
    for (const [dx, dy, dz] of direcoes) {
      let bateu = false
      for (let k = 1; k <= TUBO_ALCANCE && !bateu; k++) {
        const [a, b, c] = [x + k * dx, y + k * dy, z + k * dz]
        if (a < 0 || b < 0 || c < 0 || a >= n[0] || b >= n[1] || c >= n[2]) break
        bateu = tinta[a + n[0] * (b + n[1] * c)] === 1
      }
      if (!bateu && ++saidas > TUBO_SAIDAS) break
    }
    if (saidas <= TUBO_SAIDAS) tubo[i] = 1
  }
  // canal = tubo comprido (o curto e buraco da pintura irregular), mais o resto do vao dele ate a boca, onde a parede ja acaba
  const aberto = new Uint8Array(total)
  const vizinhos = direcoes.map(([x, y, z]) => x + n[0] * (y + n[1] * z))
  const juntar = (de: number[], entra: (i: number) => boolean) => { for (let k = 0; k < de.length; k++) for (const v of vizinhos) if (entra(de[k] + v)) de.push(de[k] + v) }
  for (let i = 0; i < total; i++) {
    if (tubo[i] !== 1) continue
    const pedaco = [i]
    tubo[i] = 2
    juntar(pedaco, (v) => tubo[v] === 1 && (tubo[v] = 2) === 2)
    const tamanho = [1, n[0], n[0] * n[1]].map((p, e) => { let [a, b] = [Infinity, 0]; for (const v of pedaco) { const c = Math.floor(v / p) % n[e]; a = Math.min(a, c); b = Math.max(b, c) } return b - a + 1 })
    if (Math.max(...tamanho) >= TUBO_COMPRIDO) for (const v of pedaco) aberto[v] = 1
  }
  const temCanal = aberto.includes(1)
  const ateTubo = temCanal ? distancia2((i) => aberto[i] === 1, n, lado) : aberto
  juntar(Array.from(aberto.keys()).filter((i) => aberto[i]), (v) => !aberto[v] && canal(v, 0.5) && ateTubo[v] <= BOCA * BOCA && (aberto[v] = 1) === 1)
  const passar = (v: Float32Array, sigma: number) => gaussiana(v, n, lado.map((l) => sigma / l))
  // 2 x media - media da media: alisa sem encolher o que e curvo nem estreitar o canal
  const alisar = (v: Float32Array, sigma: number, solto: number) => {
    const uma = passar(v, sigma)
    const duas = passar(uma, sigma)
    return uma.map((u, i) => Math.min(pintada[i] + solto, Math.max(pintada[i] - solto, 2 * u - duas[i])))
  }
  const solto = Math.max(PRESO, Math.min(SOLTO, SOLTO_MM / menor))
  let borda: Float32Array = alisar(alisar(alisar(pintada, SIGMA_FORTE, solto), SIGMA_FORTE, solto), SIGMA_FIM, Infinity)
  const sumiu2 = Math.max(SUMIU[0], Math.min(SUMIU[1], SUMIU_MM / menor)) ** 2
  for (const menos of [Infinity, PRESO]) {
    const some = new Uint8Array(total)
    let algum = false
    // a media menor ainda pode tampar a boca do canal: ali, nenhum voxel vazio pode ter virado dente
    for (let i = 0; i < total; i++) if (menos === Infinity ? canal(i, FUNDO) : borda[i] < 0 && aberto[i]) { some[i] = 1; algum = true }
    for (const dentro of [1, 0]) {
      const ate = distancia2((i) => (borda[i] < 0 ? 1 : 0) === dentro, n, lado)
      for (let i = 0; i < total; i++) if (tinta[i] === dentro && ate[i] > sumiu2) { some[i] = 1; algum = true }
    }
    if (!algum) break
    const [ate, leve] = [distancia2((i) => some[i] === 1, n, lado), alisar(pintada, SIGMA_LEVE, menos)]
    borda = borda.map((v, i) => {
      const p = Math.min(1, Math.max(0, (Math.sqrt(ate[i]) - PERTO) / PASSAGEM))
      return p * v + (1 - p) * leve[i]
    })
  }
  // canal de um voxel: um pouco mais largo, para nao se partir onde anda na diagonal. E a boca fica aberta
  const ateCanal = temCanal ? distancia2((i) => aberto[i] === 1, n, lado) : null
  const passos = [1, n[0], n[0] * n[1]]
  if (ateCanal) for (let i = 0; i < total; i++) {
    if (tinta[i] || ateCanal[i] > PERTO * PERTO) continue
    const estreito = aberto[i] && passos.reduce((c, q) => c + (1 - tinta[i - q]) + (1 - tinta[i + q]), 0) <= 2
    borda[i] = Math.max(borda[i], estreito ? CANAL_DE_UM : 0.3)
  }
  let vezes = lado.map((l) => Math.min(4, Math.round(2 * l))) as Trio
  if (total * vezes[0] * vezes[1] * vezes[2] > MAXIMO_FINO) vezes = [1, 1, 1]
  // anda com a borda inteira ate a malha pronta ter o volume pintado (secante: 1 a 3 malhas)
  const voxel = espacamento[0] * espacamento[1] * espacamento[2]
  let porDesvio = 0
  for (let i = 0; i < total; i++) if (Math.abs(borda[i]) < 0.5) porDesvio += 1
  let [desvio, antes] = [0, null as [number, number] | null]
  for (let k = 0; k < 4; k++) {
    let valores: Float32Array = borda.map((v) => 0.5 - v + desvio)
    let d = n
    for (const eixo of [0, 1, 2] as const) [valores, d] = refinarEixo(valores, d, eixo, vezes[eixo])
    const campo: Campo3d = { valores, dimensoes: d, espacamento: espacamento.map((e, i) => e / vezes[i]) as Trio, recuo: espacamento.map((e) => e * FOLGA) as Trio }
    const falta = pintados - volumePronto(campo) / voxel
    if (Math.abs(falta) <= pintados * ERRO) return campo
    if (antes && antes[1] !== falta && desvio !== antes[0]) porDesvio = (antes[1] - falta) / (desvio - antes[0])
    antes = [desvio, falta]
    desvio += falta / porDesvio
    if (!(Math.abs(desvio) <= DESVIO_MAXIMO)) return null
  }
  return null
}
