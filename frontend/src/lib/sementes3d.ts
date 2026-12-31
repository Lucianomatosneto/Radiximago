/**
 * SEMENTE EM 3D (R-04 / RDX-042, 24/12/2026).
 * A pessoa marca pontos dentro e fora da estrutura, em qualquer dos tres planos, e
 * a conta cresce no volume inteiro. Sem inteligencia artificial: e a mesma regra das
 * sementes de um corte (GrowCut). Cada voxel fica com o lado (dentro ou fora) que
 * chega a ele pelo caminho em que o tom menos muda.
 *
 * Em 3D, repetir passadas ate nada mudar levaria minutos. O resultado final delas
 * e um problema de menor caminho, que se resolve visitando cada voxel uma vez so
 * ("Fast GrowCut", Zhu et al., MICCAI 2014; e o metodo do 3D Slicer).
 *
 * Funcoes puras: sem tela, sem rede. Numeros de voxel como os do servidor: coluna,
 * linha e corte, este de baixo para cima, todos a partir de 0.
 */
export interface Ponto3d { coluna: number; linha: number; corte: number; dentro: boolean }
export interface Tamanho3d { colunas: number; linhas: number; cortes: number }
/** um pedaco do exame; os voxels vao coluna a coluna, depois linha, depois corte */
export interface Caixa3d extends Tamanho3d { coluna: number; linha: number; corte: number }
export interface Pedido3d {
  valores: Float32Array
  caixa: Caixa3d
  exame: Tamanho3d
  /** mm entre colunas, linhas e cortes */
  espacamento: [number, number, number]
  pontos: Ponto3d[]
  /** a estrutura e um dente de uma raiz: longe demais dos pontos de dentro ja e outra coisa */
  umaRaiz?: boolean
}
/** Dente de uma raiz: incisivos, caninos e pre-molares (nos de leite, ate o canino). O tipo da
 *  estrutura nao fica guardado, e lesao e canal tambem trazem o numero do dente: vale o nome
 *  que o sistema sugere, nos 4 idiomas. Molar fica de fora: e largo, e a regra o cortava. */
export function denteDeUmaRaiz(nome: string): boolean {
  const [, quadrante, dente] = /^(?:dente|tooth|diente|dent)\s+([1-8])([1-8])$/i.exec(nome.trim()) ?? []
  return !!dente && Number(dente) <= (Number(quadrante) > 4 ? 3 : 5)
}
export interface Regiao3d {
  caixa: Caixa3d
  /** 1 = dentro da estrutura */
  mascara: Uint8Array
  voxels: number
  /** chegou longe demais: pela ponta, pode estar cortada; pelos lados, deve ter vazado.
   *  `tirou`: conteve um vazamento sem ter certeza de que lado esta a coroa (RDX-136) */
  aviso: 'cortada' | 'vazou' | 'tirou' | 'semDirecao' | null
}

/** folga em volta dos pontos: o quanto a estrutura pode passar deles. Com voxel muito
 *  pequeno a conta nao caberia na memoria, e a folga diminui */
const FOLGAS_MM = [8, 4, 2]
/** acima disto a conta passaria de alguns segundos e pesaria na memoria */
export const MAX_VOXELS = 12_000_000

type Mm = [number, number, number]
type Trecho = [Mm, Mm]
const emMm = (p: Omit<Ponto3d, 'dentro'>, e: Mm): Mm => [p.coluna * e[0], p.linha * e[1], p.corte * e[2]]
const distancia = (a: Mm, b: Mm) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const deDentro = (pontos: Ponto3d[], e: Mm) => pontos.filter((p) => p.dentro).map((p) => emMm(p, e))

/** Ate onde um dente de uma raiz vai, a partir da linha que liga os pontos de dentro (RDX-136) */
const ALCANCE_MM = 7
const ALCANCE_DO_COMPRIMENTO = 0.35
/** pontos de dentro mais juntos que isto nao dizem o tamanho do dente: a regra nao vale */
const COMPRIMENTO_MINIMO_MM = 10

/** a linha entre os dois pontos de dentro mais distantes */
function maiorLinha(pontos: Mm[]): { a: Mm; b: Mm; comprimento: number } {
  let r = { a: pontos[0], b: pontos[0], comprimento: 0 }
  for (const a of pontos) for (const b of pontos) if (distancia(a, b) > r.comprimento) r = { a, b, comprimento: distancia(a, b) }
  return r
}
/** O mesmo alcance, em voxels. O mm do arquivo pode estar errado, ate num eixo so (sem tamanho
 *  de pixel, vale 1 mm); na tomografia de feixe conico, o voxel e igual nos tres eixos */
const alcanceEmVoxels = (pontos: Ponto3d[]) => ALCANCE_DO_COMPRIMENTO * maiorLinha(deDentro(pontos, [1, 1, 1])).comprimento
/** null = os pontos nao dizem o tamanho do dente */
function alcanceDoDente(pontos: Ponto3d[], espacamento: Mm): number | null {
  const { comprimento } = maiorLinha(deDentro(pontos, espacamento))
  return comprimento < COMPRIMENTO_MINIMO_MM ? null : Math.max(ALCANCE_MM, ALCANCE_DO_COMPRIMENTO * comprimento)
}

/** Os trechos retos que ligam os pontos de dentro, cada um ao mais perto. */
function ligarPontos(pontos: Ponto3d[], espacamento: Mm): Trecho[] {
  const [primeiro, ...faltam] = deDentro(pontos, espacamento)
  const ligados = [primeiro]
  const trechos: Trecho[] = []
  while (faltam.length > 0) {
    let melhor = { mm: Infinity, de: primeiro, i: 0 }
    for (const de of ligados) faltam.forEach((p, i) => { const mm = distancia(de, p); if (mm < melhor.mm) melhor = { mm, de, i } })
    const [novo] = faltam.splice(melhor.i, 1)
    trechos.push([melhor.de, novo])
    ligados.push(novo)
  }
  return trechos.length > 0 ? trechos : [[primeiro, primeiro]]
}

/** Quao longe o ponto esta da linha, e se e alem da ponta dela (e nao ao lado). */
function longeDaLinha(p: Mm, trechos: Trecho[]): { mm2: number; naPonta: boolean } {
  let r = { mm2: Infinity, naPonta: false }
  for (const [a, b] of trechos) {
    const [vx, vy, vz, wx, wy, wz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], p[0] - a[0], p[1] - a[1], p[2] - a[2]]
    const vv = vx * vx + vy * vy + vz * vz
    const t = vv > 0 ? (vx * wx + vy * wy + vz * wz) / vv : 0.5
    const f = Math.max(0, Math.min(1, t))
    const mm2 = (wx - f * vx) ** 2 + (wy - f * vy) ** 2 + (wz - f * vz) ** 2
    // alem da ponta: o que sobra ao longo da linha passa do que sobra para o lado
    if (mm2 < r.mm2) r = { mm2, naPonta: vv === 0 || (t - f) ** 2 * vv * 2 > mm2 }
  }
  return r
}

/** O pedaco do exame em que a conta e feita. null = pontos espalhados demais. */
export function caixaDosPontos(pontos: Ponto3d[], exame: Tamanho3d, espacamento: Mm, umaRaiz = false): Caixa3d | null {
  const alcance = umaRaiz ? alcanceDoDente(pontos, espacamento) : null
  const doDente = alcance ? [Math.max(FOLGAS_MM[0], alcance + Math.max(...espacamento))] : []
  for (const [i, folgaMm] of [...doDente, ...FOLGAS_MM].entries()) {
    // a primeira tentativa, de um dente, tem de caber o alcance: senao, a caixa esconde o vazamento
    const c = caixaComFolga(folgaMm, pontos, exame, espacamento, i < doDente.length ? alcanceEmVoxels(pontos) + 1 : 0)
    if (c.colunas * c.linhas * c.cortes <= MAX_VOXELS) return c
  }
  return null
}
function caixaComFolga(folgaMm: number, pontos: Ponto3d[], exame: Tamanho3d, espacamento: Mm, minimo: number): Caixa3d {
  const faixa = (v: number[], total: number, mm: number) => {
    const folga = Math.ceil(Math.max(folgaMm / mm, minimo))
    const de = Math.max(0, Math.min(...v) - folga)
    return [de, Math.min(total, Math.max(...v) + folga + 1) - de]
  }
  const [coluna, colunas] = faixa(pontos.map((p) => p.coluna), exame.colunas, espacamento[0])
  const [linha, linhas] = faixa(pontos.map((p) => p.linha), exame.linhas, espacamento[1])
  const [corte, cortes] = faixa(pontos.map((p) => p.corte), exame.cortes, espacamento[2])
  return { coluna, linha, corte, colunas, linhas, cortes }
}

/** 0 a 254 entre o tom mais escuro e o mais claro do pedaco, sem os extremos: um
 *  ponto de metal nao pode achatar a diferenca entre dente e osso. */
export function paraTons(valores: Float32Array): Uint8Array {
  const passo = Math.max(1, Math.floor(valores.length / 50_000))
  const amostra = Float32Array.from({ length: Math.ceil(valores.length / passo) }, (_, k) => valores[k * passo]).sort()
  const [menor, maior] = [amostra[Math.floor(amostra.length * 0.005)], amostra[Math.floor((amostra.length - 1) * 0.995)]]
  const escala = 254 / Math.max(1e-6, maior - menor)
  const tons = new Uint8Array(valores.length)
  for (let i = 0; i < tons.length; i++) tons[i] = Math.max(0, Math.min(254, Math.round((valores[i] - menor) * escala)))
  return tons
}

/** Media de cada voxel com os dois vizinhos (1-2-1) nas tres direcoes: tira o grao da imagem. */
export function alisar(v: Float32Array, c: Caixa3d): Float32Array {
  let de = v
  for (const [passo, total] of [[1, c.colunas], [c.colunas, c.linhas], [c.colunas * c.linhas, c.cortes]]) {
    const para = new Float32Array(de.length)
    for (let i = 0, lugar = 0; i < de.length; lugar = lugar === total - 1 ? 0 : lugar + 1) {
      const [antes, depois] = [lugar > 0 ? passo : 0, lugar < total - 1 ? passo : 0]
      for (const ate = i + passo; i < ate; i++) para[i] = (2 * de[i] + de[i - antes] + de[i + depois]) / 4
    }
    de = para
  }
  return de
}

export const DENTRO = 1
export const FORA = 2
/** Quanto pesa passar de um tom a outro. A regra original do GrowCut quase nao separa
 *  o grao da imagem de uma borda e, em caminho longo, vazava para o osso (Dice de 0,75 a
 *  0,85 na arcada sintetica). Esta deu de 0,95 a 0,97, com pouco ou muito grao e com
 *  poucos pontos. Escolhida por tentativa em exame sintetico, nao em exame real. */
const PESO = 1.5
const CUSTO_MAXIMO = 2000
/** a distancia entre dois voxels vizinhos, na menor direcao */
const PASSO = 4

/**
 * QUANDO A CONTA VAZA PARA O OSSO (RDX-136). Osso de tom parecido com a raiz quase nao tem
 * borda, e quem chega primeiro leva: poucos pontos de fora perdiam para os de dentro. Num
 * dente de uma raiz, se a conta foi longe demais, ela e refeita com pontos de fora postos
 * no osso alem do alcance. Se ainda assim foi longe demais, o vazamento segue por uma lamina
 * fina e clara como a raiz (a casca do osso, a cortical, no exame de 25/12): ai o que passou
 * da raiz tambem vira fora. Se nao foi longe, nada muda.
 */
const PARTE_LONGE = 0.05
/** so vale como fora o tom parecido com o dos pontos de dentro, longe de qualquer borda:
 *  pela borda e pelo esmalte, o "fora" entrava na coroa */
const TOM_PARECIDO = 30
const LONGE_DA_BORDA = 3
/** a coroa e mais larga que a raiz: dali em diante, medindo da ponta da raiz, a regra nao age */
const ATE_A_COROA = 0.65
/** o esmalte e mais claro que a raiz e que a casca do osso: a ponta mais clara e a coroa.
 *  Compara o tom que so os 5% mais claros em volta de cada ponta passam */
const MAIS_CLAROS = 0.05
const TOM_DO_ESMALTE = 20
const MAIS_CLARO_QUE_OS_PONTOS = 40
/** no segundo refazer: metade da largura da raiz, com folga, em partes do comprimento marcado */
const ALCANCE_DA_RAIZ = 0.4
/** passou pouco: pode nem ser vazamento, e sim uma coroa larga com o ponto marcado no canto.
 *  Se refazer custa mais que PERDA_NA_COROA da coroa, vale a conta de antes */
const POUCO_LONGE = 0.12
const PERDA_NA_COROA = 0.15
/** dali em diante so ha coroa: antes, o que se perde pode ser o proprio vazamento */
const ACIMA_DO_OSSO = 0.9

interface Regra {
  /** voxels a por como "fora" (vazio = nao foi longe demais, ou nao da para saber) e quanto da estrutura passou */
  fora: (r: Regiao3d, vez: number) => { fora: number[]; parte: number }
  /** quantos voxels pintados estao na parte da coroa, sem o que foi longe demais */
  naCoroa: (r: Regiao3d) => number
  /** as duas pontas tem tom parecido: o lado da coroa pode estar trocado, e ela, cortada */
  ladoIncerto: () => boolean
}

function regraDaRaiz(tons: Uint8Array, { caixa: c, espacamento, pontos }: Pedido3d): Regra | null {
  const alcance = alcanceDoDente(pontos, espacamento)
  if (!alcance) return null
  const saltos = [1, c.colunas, c.colunas * c.linhas]
  const total = [c.colunas, c.linhas, c.cortes]
  const lugar = (i: number) => ({ coluna: c.coluna + (i % c.colunas), linha: c.linha + (Math.floor(i / c.colunas) % c.linhas), corte: c.corte + Math.floor(i / saltos[2]) })
  // longe e o que passa do alcance nas duas contas, em mm e em voxels. Roda milhoes de
  // vezes: sem criar listas a cada voxel
  const alem = (limites: [Mm, number][]) => {
    const medidas = limites.map(([e, limite]) => ({
      e,
      limite2: limite ** 2,
      trechos: ligarPontos(pontos, e).map(([a, b]) => { const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return { a, v, vv: v[0] ** 2 + v[1] ** 2 + v[2] ** 2 } }),
    }))
    return (i: number) => {
      const [x, y, z] = [c.coluna + (i % c.colunas), c.linha + (Math.floor(i / c.colunas) % c.linhas), c.corte + Math.floor(i / saltos[2])]
      for (const { e, limite2, trechos } of medidas) for (const { a, v, vv } of trechos) {
        const [wx, wy, wz] = [x * e[0] - a[0], y * e[1] - a[1], z * e[2] - a[2]]
        const f = vv > 0 ? Math.max(0, Math.min(1, (v[0] * wx + v[1] * wy + v[2] * wz) / vv)) : 0
        if ((wx - f * v[0]) ** 2 + (wy - f * v[1]) ** 2 + (wz - f * v[2]) ** 2 <= limite2) return false
      }
      return true
    }
  }
  const longe = alem([[espacamento, alcance], [[1, 1, 1], alcanceEmVoxels(pontos)]])
  const linha = maiorLinha(deDentro(pontos, espacamento))
  const foraDaRaiz = alem([[espacamento, ALCANCE_DA_RAIZ * linha.comprimento], [[1, 1, 1], (ALCANCE_DA_RAIZ / ALCANCE_DO_COMPRIMENTO) * alcanceEmVoxels(pontos)]])
  let incerto = false

  const tomDosPontos = pontos.filter((p) => p.dentro).map((p) => tons[p.coluna - c.coluna + saltos[1] * (p.linha - c.linha) + saltos[2] * (p.corte - c.corte)])
  /** pontas de tom parecido (dente sem esmalte, osso denso ou metal na ponta da raiz): a coroa
   *  e o lado com mais voxels mais claros que os pontos de dentro */
  const porQuantidade = (): [Mm, Mm] | null => {
    const claro = Math.min(...tomDosPontos) + MAIS_CLARO_QUE_OS_PONTOS
    let [emA, emB] = [0, 0]
    for (let i = 0; i < tons.length; i++) {
      if (tons[i] < claro) continue
      const p = emMm(lugar(i), espacamento)
      const [a, b] = [distancia(p, linha.a), distancia(p, linha.b)]
      if (a < alcance && a < b) emA++
      else if (b < alcance) emB++
    }
    if (Math.max(emA, emB) < 2 * Math.min(emA, emB)) return null
    // nada claro em nenhuma das duas (todos os dentes sem esmalte): vale o primeiro ponto como raiz
    return emA > emB ? [linha.b, linha.a] : [linha.a, linha.b]
  }
  /** de que lado esta a coroa: na ponta com o tom mais claro em volta */
  const daRaizParaACoroa = (): [Mm, Mm] | null => {
    const raio = alcance / 2
    const maisClaro = [linha.a, linha.b].map((ponta) => {
      const quantos = new Uint32Array(256)
      let todos = 0
      const [x, y, z] = [0, 1, 2].map((eixo) => {
        const inicio = [c.coluna, c.linha, c.corte][eixo]
        return [Math.max(0, Math.ceil((ponta[eixo] - raio) / espacamento[eixo]) - inicio), Math.min(total[eixo] - 1, Math.floor((ponta[eixo] + raio) / espacamento[eixo]) - inicio)]
      })
      for (let k = z[0]; k <= z[1]; k++) for (let j = y[0]; j <= y[1]; j++) for (let i = x[0]; i <= x[1]; i++) {
        const v = i + saltos[1] * j + saltos[2] * k
        if (distancia(emMm(lugar(v), espacamento), ponta) < raio) { quantos[tons[v]]++; todos++ }
      }
      let [tom, sobram] = [255, todos * MAIS_CLAROS]
      while (tom > 0 && (sobram -= quantos[tom]) > 0) tom--
      return tom
    })
    incerto = Math.abs(maisClaro[0] - maisClaro[1]) < 2 * TOM_DO_ESMALTE
    if (Math.abs(maisClaro[0] - maisClaro[1]) < TOM_DO_ESMALTE) return porQuantidade()
    return maisClaro[1] > maisClaro[0] ? [linha.a, linha.b] : [linha.b, linha.a]
  }
  let pontas: [Mm, Mm] | null | undefined
  /** o lugar ao longo do dente e antes desta parte do comprimento? 0 = ponta da raiz, 1 = coroa */
  const antesDe = (parte: number, i: number) => {
    const [raiz, coroa] = pontas!
    const [x, y, z] = [c.coluna + (i % c.colunas), c.linha + (Math.floor(i / c.colunas) % c.linhas), c.corte + Math.floor(i / saltos[2])]
    return (x * espacamento[0] - raiz[0]) * (coroa[0] - raiz[0]) + (y * espacamento[1] - raiz[1]) * (coroa[1] - raiz[1]) + (z * espacamento[2] - raiz[2]) * (coroa[2] - raiz[2])
      < parte * linha.comprimento ** 2
  }

  const parecido = new Uint8Array(256)
  for (const tom of tomDosPontos) parecido.fill(1, Math.max(0, tom - TOM_PARECIDO), Math.min(256, tom + TOM_PARECIDO + 1))
  const semBorda = (i: number) => {
    for (let eixo = 0; eixo < 3; eixo++) {
      const onde = Math.floor(i / saltos[eixo]) % total[eixo]
      for (let k = 1; k <= LONGE_DA_BORDA; k++) {
        if (onde >= k && !parecido[tons[i - k * saltos[eixo]]]) return false
        if (onde + k < total[eixo] && !parecido[tons[i + k * saltos[eixo]]]) return false
      }
    }
    return true
  }

  return {
    fora: ({ mascara, voxels }, vez) => {
      let passou = 0
      for (let i = 0; i < mascara.length; i++) if (mascara[i] && longe(i)) passou++
      const parte = passou / voxels
      const fora: number[] = []
      if (parte < PARTE_LONGE) return { fora, parte }
      if (pontas === undefined) pontas = daRaizParaACoroa()
      if (!pontas) return { fora, parte }
      for (let i = 0; i < tons.length; i++) {
        if (!antesDe(ATE_A_COROA, i)) continue
        if ((parecido[tons[i]] && semBorda(i) && longe(i)) || (vez > 1 && mascara[i] && foraDaRaiz(i))) fora.push(i)
      }
      return { fora, parte }
    },
    naCoroa: ({ mascara }) => {
      let quantos = 0
      for (let i = 0; i < mascara.length; i++) if (mascara[i] && !antesDe(ACIMA_DO_OSSO, i) && !longe(i)) quantos++
      return quantos
    },
    ladoIncerto: () => incerto,
  }
}

/** Cresce a estrutura entre os pontos de dentro e os de fora. */
export function crescer3d(pedido: Pedido3d): Regiao3d {
  const tons = paraTons(alisar(pedido.valores, pedido.caixa))
  const primeira = crescer(tons, pedido)
  let regiao = primeira
  const regra = pedido.umaRaiz ? regraDaRaiz(tons, pedido) : null
  for (const vez of [1, 2]) {
    if (!regra) break
    const { fora, parte } = regra.fora(regiao, vez)
    if (fora.length === 0) break
    const nova = crescer(tons, pedido, fora)
    if (parte < POUCO_LONGE && regra.naCoroa(nova) < (1 - PERDA_NA_COROA) * regra.naCoroa(regiao)) break
    regiao = nova
  }
  return regiao !== primeira && !regiao.aviso && regra!.ladoIncerto() ? { ...regiao, aviso: 'tirou' } : regiao
}

/**
 * A conta da semente: a partir dos voxels que ja tem lado (DENTRO ou FORA em `sementes`), da um
 * lado a cada voxel. `aoAndar` recebe de 0 a 1.
 */
export function inundar(tons: Uint8Array, { colunas: nx, linhas: ny, cortes: nz }: Tamanho3d, espacamento: Mm, sementes: Uint8Array, aoAndar?: (parte: number) => void): Uint8Array {
  const n = nx * ny * nz
  const custo = Int32Array.from({ length: 256 }, (_, d) => Math.min(CUSTO_MAXIMO, Math.round(d ** PESO)))

  // vizinhos: os 26 em volta
  const menorMm = Math.min(...espacamento)
  // em listas de numeros, e nao de objetos: sao lidos centenas de milhoes de vezes
  const [saltos, distancias, passos]: number[][] = [[], [], []]
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy && !dz) continue
    const mm = Math.hypot(dx * espacamento[0], dy * espacamento[1], dz * espacamento[2])
    saltos.push(dx + nx * (dy + ny * dz))
    distancias.push(Math.max(1, Math.min(64, Math.round((PASSO * mm) / menorMm))))
    passos.push(dx, dy, dz)
  }
  const [salto, longe, passo] = [saltos, distancias, passos].map((v) => Int32Array.from(v))
  const naCaixa = (x: number, y: number, z: number, v: number) => {
    const [a, b, d] = [x + passo[3 * v], y + passo[3 * v + 1], z + passo[3 * v + 2]]
    return a >= 0 && a < nx && b >= 0 && b < ny && d >= 0 && d < nz
  }

  // fila de prioridade: uma lista de voxels para cada custo (custos inteiros e limitados)
  const gavetas = 1 + custo[255] + 64
  const primeiro = new Int32Array(gavetas).fill(-1)
  const ultimo = new Int32Array(gavetas).fill(-1)
  const seguinte = new Int32Array(n).fill(-1)
  const anterior = new Int32Array(n).fill(-1)
  const total = new Int32Array(n).fill(0x7fffffff)
  const lado = new Uint8Array(n)
  const pronto = new Uint8Array(n)
  let naFila = 0
  const por = (i: number) => {
    const g = total[i] % gavetas
    anterior[i] = ultimo[g]
    seguinte[i] = -1
    if (ultimo[g] >= 0) seguinte[ultimo[g]] = i
    else primeiro[g] = i
    ultimo[g] = i
    naFila++
  }
  const tirar = (i: number) => {
    const g = total[i] % gavetas
    if (anterior[i] >= 0) seguinte[anterior[i]] = seguinte[i]
    else primeiro[g] = seguinte[i]
    if (seguinte[i] >= 0) anterior[seguinte[i]] = anterior[i]
    else ultimo[g] = anterior[i]
    naFila--
  }

  // a semente cercada de sementes nao da o lado dela a ninguem: nem entra na fila
  let cercada = sementes.map((v) => (v ? 1 : 0))
  for (const [passo, quantos] of [[1, nx], [nx, ny], [nx * ny, nz]]) {
    const para = new Uint8Array(n)
    for (let i = 0, lugar = 0; i < n; lugar = lugar === quantos - 1 ? 0 : lugar + 1) {
      const [antes, depois] = [lugar > 0 ? passo : 0, lugar < quantos - 1 ? passo : 0]
      for (const ate = i + passo; i < ate; i++) para[i] = cercada[i] & cercada[i - antes] & cercada[i + depois]
    }
    cercada = para
  }
  const aviso = Math.ceil(n / 20)
  let prontos = 0
  for (let i = 0; i < n; i++) {
    if (!sementes[i]) continue
    total[i] = 0
    lado[i] = sementes[i]
    if (cercada[i]) { pronto[i] = 1; prontos++ }
    else por(i)
  }
  for (let agora = 0; naFila > 0; agora++) {
    const g = agora % gavetas
    for (let i = primeiro[g]; i >= 0; i = primeiro[g]) {
      tirar(i)
      pronto[i] = 1
      if (++prontos % aviso === 0) aoAndar?.(prontos / n)
      const x = i % nx
      const y = Math.floor(i / nx) % ny
      const z = Math.floor(i / (nx * ny))
      const noMeio = x > 0 && x < nx - 1 && y > 0 && y < ny - 1 && z > 0 && z < nz - 1
      const tom = tons[i]
      for (let v = 0; v < 26; v++) {
        if (!noMeio && !naCaixa(x, y, z, v)) continue
        const k = i + salto[v]
        if (pronto[k]) continue
        const novo = agora + longe[v] + custo[Math.abs(tom - tons[k])]
        if (novo >= total[k]) continue
        if (lado[k]) tirar(k)
        total[k] = novo
        lado[k] = lado[i]
        por(k)
      }
    }
  }

  return lado
}

function crescer(tons: Uint8Array, { caixa, exame, espacamento, pontos }: Pedido3d, foraDoDente: number[] = []): Regiao3d {
  const trechos = ligarPontos(pontos, espacamento)
  const { colunas: nx, linhas: ny, cortes: nz } = caixa
  const n = nx * ny * nz
  const sementes = new Uint8Array(n)
  for (const i of foraDoDente) sementes[i] = FORA
  for (const p of pontos) {
    const [x, y, z] = [p.coluna - caixa.coluna, p.linha - caixa.linha, p.corte - caixa.corte]
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue
    sementes[x + nx * (y + ny * z)] = p.dentro ? DENTRO : FORA
  }
  const lado = inundar(tons, caixa, espacamento, sementes)

  let voxels = 0
  const chegou = { ponta: 0, lados: 0 }
  const mascara = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (lado[i] !== DENTRO) continue
    mascara[i] = 1
    voxels++
    const [x, y, z] = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
    // na beira do exame nao ha mais nada alem: so conta o lado que foi cortado pela caixa
    const noLimite = (x === 0 && caixa.coluna > 0) || (y === 0 && caixa.linha > 0) || (z === 0 && caixa.corte > 0)
      || (x === nx - 1 && caixa.coluna + nx < exame.colunas) || (y === ny - 1 && caixa.linha + ny < exame.linhas) || (z === nz - 1 && caixa.corte + nz < exame.cortes)
    if (!noLimite) continue
    const { naPonta } = longeDaLinha(emMm({ coluna: x + caixa.coluna, linha: y + caixa.linha, corte: z + caixa.corte }, espacamento), trechos)
    chegou[naPonta ? 'ponta' : 'lados']++
  }
  // com um so ponto dentro nao ha linha: ponta e lado sao a mesma coisa (RDX-146)
  const semDirecao = trechos.every(([a, b]) => distancia(a, b) === 0) && chegou.ponta + chegou.lados > 0
  const aviso = semDirecao ? 'semDirecao' : chegou.lados > chegou.ponta ? 'vazou' : chegou.ponta > 0 ? 'cortada' : null
  return { caixa, mascara, voxels, aviso }
}

/** O que a regiao ocupa num corte de qualquer plano, na imagem que o servidor monta para
 *  a pintura: axial = colunas x linhas; sagital = linhas x cortes; coronal = colunas x
 *  cortes, com o alto do paciente em cima. Vem no tamanho da mascara (`largura` x `altura`),
 *  que e menor que o corte quando ele passa de 1024. null = nada neste corte. */
export function noPlano(r: Regiao3d, exame: Tamanho3d, plano: 'axial' | 'sagital' | 'coronal', corte: number, largura: number, altura: number): Uint8Array | null {
  const { caixa: c, mascara } = r
  const [naLargura, naAltura] = plano === 'axial' ? [exame.colunas, exame.linhas] : [plano === 'sagital' ? exame.linhas : exame.colunas, exame.cortes]
  // os dois cantos da caixa na imagem deste plano: fora deles nao ha o que procurar
  const [a, b] = [lugarNoPlano(plano, c, exame), lugarNoPlano(plano, { coluna: c.coluna + c.colunas - 1, linha: c.linha + c.linhas - 1, corte: c.corte + c.cortes - 1 }, exame)]
  if (corte < a.corte || corte > b.corte) return null
  const [acima, abaixo] = [Math.min(a.v, b.v), Math.max(a.v, b.v)]
  const saida = new Uint8Array(largura * altura)
  let tem = false
  for (let y = 0; y < altura; y++) {
    const v = Math.floor(((y + 0.5) * naAltura) / altura)
    if (v < acima || v > abaixo) continue
    for (let x = 0; x < largura; x++) {
      const u = Math.floor(((x + 0.5) * naLargura) / largura)
      if (u < a.u || u > b.u) continue
      const p = voxelDoPlano(plano, corte, u, v, exame)
      if (!mascara[p.coluna - c.coluna + c.colunas * (p.linha - c.linha + c.linhas * (p.corte - c.corte))]) continue
      saida[y * largura + x] = 1
      tem = true
    }
  }
  return tem ? saida : null
}

/** o ponto (u, v) da imagem de um corte -> o voxel do exame */
export function voxelDoPlano(plano: 'axial' | 'sagital' | 'coronal', corte: number, u: number, v: number, exame: Tamanho3d): Omit<Ponto3d, 'dentro'> {
  if (plano === 'axial') return { coluna: u, linha: v, corte }
  const altura = exame.cortes - 1 - v
  return plano === 'sagital' ? { coluna: corte, linha: u, corte: altura } : { coluna: u, linha: corte, corte: altura }
}

/** o contrario: onde o voxel aparece na imagem daquele plano, e em qual corte */
export function lugarNoPlano(plano: 'axial' | 'sagital' | 'coronal', p: Omit<Ponto3d, 'dentro'>, exame: Tamanho3d): { corte: number; u: number; v: number } {
  if (plano === 'axial') return { corte: p.corte, u: p.coluna, v: p.linha }
  const v = exame.cortes - 1 - p.corte
  return plano === 'sagital' ? { corte: p.coluna, u: p.linha, v } : { corte: p.linha, u: p.coluna, v }
}
