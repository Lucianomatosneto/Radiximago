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
  /** a estrutura e um dente: ele tem um tamanho, e longe dos pontos de dentro ja e outra coisa */
  dente?: boolean
}
/** O tipo nao fica guardado: vale o nome que o sistema sugere, nos 4 idiomas, com ou sem o
 *  numero. O campo `dente` nao serve, porque lesao e canal tambem o trazem. */
export const ehDente = (nome: string) => /^(dente|tooth|diente|dent)(\s+\d+)?$/i.test(nome.trim())
export interface Regiao3d {
  caixa: Caixa3d
  /** 1 = dentro da estrutura */
  mascara: Uint8Array
  voxels: number
  /** chegou longe demais: pela ponta, pode estar cortada; pelos lados, deve ter vazado */
  aviso: 'cortada' | 'vazou' | null
}

/** folga em volta dos pontos: o quanto a estrutura pode passar deles. Com voxel muito
 *  pequeno a conta nao caberia na memoria, e a folga diminui */
const FOLGAS_MM = [8, 4, 2]
/** acima disto a conta passaria de alguns segundos e pesaria na memoria */
export const MAX_VOXELS = 12_000_000

type Mm = [number, number, number]
const emMm = (p: Omit<Ponto3d, 'dentro'>, e: Mm): Mm => [p.coluna * e[0], p.linha * e[1], p.corte * e[2]]
const distancia = (a: Mm, b: Mm) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const deDentro = (pontos: Ponto3d[], e: Mm) => pontos.filter((p) => p.dentro).map((p) => emMm(p, e))

/** Ate onde um dente vai, a partir da linha que liga os pontos de dentro (RDX-136). A
 *  segunda conta usa a distancia entre os pontos, e nao o mm do arquivo: no exame em que
 *  a semente vazou, o arquivo dizia pixel de 1 mm, e 7 mm seriam so 7 pixels. */
const ALCANCE_MM = 7
const ALCANCE_DO_COMPRIMENTO = 0.35
/** pontos de dentro mais juntos que isto nao dizem o tamanho do dente: fica a conta sem a regra */
const COMPRIMENTO_MINIMO_MM = 10
/** null = a regra do tamanho nao vale para estes pontos */
function alcanceDoDente(pontos: Ponto3d[], espacamento: Mm): number | null {
  const d = deDentro(pontos, espacamento)
  const comprimento = Math.max(0, ...d.flatMap((a) => d.map((b) => distancia(a, b))))
  return comprimento < COMPRIMENTO_MINIMO_MM ? null : Math.max(ALCANCE_MM, ALCANCE_DO_COMPRIMENTO * comprimento)
}

/** Os trechos retos que ligam os pontos de dentro, cada um ao mais perto (raizes separadas viram ramos). */
function ligarPontos(pontos: Ponto3d[], espacamento: Mm): [Mm, Mm][] {
  const [primeiro, ...faltam] = deDentro(pontos, espacamento)
  const ligados = [primeiro]
  const trechos: [Mm, Mm][] = []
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
function longeDaLinha(p: Mm, trechos: [Mm, Mm][]): { mm2: number; naPonta: boolean } {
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
export function caixaDosPontos(pontos: Ponto3d[], exame: Tamanho3d, espacamento: Mm, dente = false): Caixa3d | null {
  const alcance = dente ? alcanceDoDente(pontos, espacamento) : null
  const doDente = alcance ? [Math.max(FOLGAS_MM[0], alcance + Math.max(...espacamento))] : []
  for (const folgaMm of [...doDente, ...FOLGAS_MM]) {
    const c = caixaComFolga(folgaMm, pontos, exame, espacamento)
    if (c.colunas * c.linhas * c.cortes <= MAX_VOXELS) return c
  }
  return null
}
function caixaComFolga(folgaMm: number, pontos: Ponto3d[], exame: Tamanho3d, espacamento: [number, number, number]): Caixa3d {
  const faixa = (v: number[], total: number, mm: number) => {
    const folga = Math.ceil(folgaMm / mm)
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
function paraTons(valores: Float32Array): Uint8Array {
  const passo = Math.max(1, Math.floor(valores.length / 50_000))
  const amostra = valores.filter((_, i) => i % passo === 0).sort()
  const [menor, maior] = [amostra[Math.floor(amostra.length * 0.005)], amostra[Math.floor((amostra.length - 1) * 0.995)]]
  const escala = 254 / Math.max(1e-6, maior - menor)
  const tons = new Uint8Array(valores.length)
  for (let i = 0; i < tons.length; i++) tons[i] = Math.max(0, Math.min(254, Math.round((valores[i] - menor) * escala)))
  return tons
}

/** Media de cada voxel com os dois vizinhos (1-2-1) nas tres direcoes: tira o grao da imagem. */
function alisar(v: Float32Array, c: Caixa3d): Float32Array {
  let de = v
  for (const [passo, total] of [[1, c.colunas], [c.colunas, c.linhas], [c.colunas * c.linhas, c.cortes]]) {
    const para = new Float32Array(de.length)
    for (let i = 0; i < de.length; i++) {
      const lugar = Math.floor(i / passo) % total
      para[i] = (2 * de[i] + de[lugar > 0 ? i - passo : i] + de[lugar < total - 1 ? i + passo : i]) / 4
    }
    de = para
  }
  return de
}

const DENTRO = 1
const FORA = 2
/** Quanto pesa passar de um tom a outro. A regra original do GrowCut quase nao separa
 *  o grao da imagem de uma borda e, em caminho longo, vazava para o osso (Dice de 0,75 a
 *  0,85 na arcada sintetica). Esta deu de 0,95 a 0,97, com pouco ou muito grao e com
 *  poucos pontos. Escolhida por tentativa em exame sintetico, nao em exame real. */
const PESO = 1.5
const CUSTO_MAXIMO = 2000
/** a distancia entre dois voxels vizinhos, na menor direcao */
const PASSO = 4

/** Osso de tom parecido com a raiz quase nao tem borda, e quem chega primeiro leva: poucos
 *  pontos de fora perdiam para os de dentro (RDX-136). Num dente, o que esta fora do
 *  alcance ja comeca como "fora", quando o tom e parecido com o dos pontos de dentro.
 *  Borda e esmalte ficam de fora desta regra: por eles o "fora" entrava na coroa. */
const TOM_PARECIDO = 30
const LONGE_DA_BORDA = 3

function foraDoAlcance(tons: Uint8Array, { caixa: c, espacamento: e, pontos }: Pedido3d, trechos: [Mm, Mm][]): number[] {
  const alcance = alcanceDoDente(pontos, e)
  if (!alcance) return []
  const parecido = new Uint8Array(256)
  const saltos = [1, c.colunas, c.colunas * c.linhas]
  for (const p of pontos) {
    if (!p.dentro) continue
    const tom = tons[p.coluna - c.coluna + saltos[1] * (p.linha - c.linha) + saltos[2] * (p.corte - c.corte)]
    parecido.fill(1, Math.max(0, tom - TOM_PARECIDO), Math.min(256, tom + TOM_PARECIDO + 1))
  }
  const total = [c.colunas, c.linhas, c.cortes]
  const semBorda = (i: number, lugar: number[]) => {
    for (let k = 1; k <= LONGE_DA_BORDA; k++) for (let eixo = 0; eixo < 3; eixo++) {
      if (lugar[eixo] >= k && !parecido[tons[i - k * saltos[eixo]]]) return false
      if (lugar[eixo] + k < total[eixo] && !parecido[tons[i + k * saltos[eixo]]]) return false
    }
    return true
  }
  const longe: number[] = []
  for (let i = 0, z = 0; z < c.cortes; z++) for (let y = 0; y < c.linhas; y++) for (let x = 0; x < c.colunas; x++, i++) {
    if (!parecido[tons[i]] || !semBorda(i, [x, y, z])) continue
    if (longeDaLinha([(x + c.coluna) * e[0], (y + c.linha) * e[1], (z + c.corte) * e[2]], trechos).mm2 > alcance ** 2) longe.push(i)
  }
  return longe
}

/** Cresce a estrutura entre os pontos de dentro e os de fora. */
export function crescer3d(pedido: Pedido3d): Regiao3d {
  const { valores, caixa, exame, espacamento, pontos } = pedido
  const trechos = ligarPontos(pontos, espacamento)
  const { colunas: nx, linhas: ny, cortes: nz } = caixa
  const n = nx * ny * nz
  const tons = paraTons(alisar(valores, caixa))
  const custo = Int32Array.from({ length: 256 }, (_, d) => Math.min(CUSTO_MAXIMO, Math.round(d ** PESO)))

  // vizinhos: os 26 em volta
  const menorMm = Math.min(...espacamento)
  const viz: { dx: number; dy: number; dz: number; salto: number; distancia: number }[] = []
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy && !dz) continue
    const mm = Math.hypot(dx * espacamento[0], dy * espacamento[1], dz * espacamento[2])
    viz.push({ dx, dy, dz, salto: dx + nx * (dy + ny * dz), distancia: Math.max(1, Math.min(64, Math.round((PASSO * mm) / menorMm))) })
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

  for (const i of pedido.dente ? foraDoAlcance(tons, pedido, trechos) : []) {
    total[i] = 0
    lado[i] = FORA
    por(i)
  }
  for (const p of pontos) {
    const [x, y, z] = [p.coluna - caixa.coluna, p.linha - caixa.linha, p.corte - caixa.corte]
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue
    const i = x + nx * (y + ny * z)
    if (total[i] === 0) tirar(i)
    total[i] = 0
    lado[i] = p.dentro ? DENTRO : FORA
    por(i)
  }
  for (let agora = 0; naFila > 0; agora++) {
    const g = agora % gavetas
    for (let i = primeiro[g]; i >= 0; i = primeiro[g]) {
      tirar(i)
      pronto[i] = 1
      const x = i % nx
      const y = Math.floor(i / nx) % ny
      const z = Math.floor(i / (nx * ny))
      for (const v of viz) {
        if (x + v.dx < 0 || x + v.dx >= nx || y + v.dy < 0 || y + v.dy >= ny || z + v.dz < 0 || z + v.dz >= nz) continue
        const k = i + v.salto
        if (pronto[k]) continue
        const novo = agora + v.distancia + custo[Math.abs(tons[i] - tons[k])]
        if (novo >= total[k]) continue
        if (lado[k]) tirar(k)
        total[k] = novo
        lado[k] = lado[i]
        por(k)
      }
    }
  }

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
  const aviso = chegou.lados > chegou.ponta ? 'vazou' : chegou.ponta > 0 ? 'cortada' : null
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
