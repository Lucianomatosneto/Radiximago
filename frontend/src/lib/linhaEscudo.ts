/**
 * LINHA ESCUDO (RDX-157): a conta de onde da para pintar. A pessoa desenha no axial uma
 * linha fechada em volta da estrutura, que vale de um corte a outro: um tubo no exame.
 * RDX-205: tambem no sagital e no coronal. So se pinta onde todas as linhas deixam.
 *
 * O servidor faz a mesma conta (backend/app/modules/segmentacoes_escudo.py) e recusa o
 * que passar. As operacoes, e a ordem delas, sao as mesmas nos dois lugares: um ponto da
 * borda nao pode valer para um e nao para o outro. backend/tests/dados/linha_escudo.json
 * confere as duas. Funcoes puras: sem tela, sem rede.
 */
import type { Mascara } from './pinturaAlgoritmos'
import type { Caixa3d, Regiao3d, Tamanho3d } from './sementes3d'

export type PlanoDoCorte = 'axial' | 'sagital' | 'coronal'
/** x e y em fracao (0 a 1) da imagem axial */
export type PontoDaLinha = [number, number]
export interface Tubo {
  /** a do axial; `INTEIRA` = nao foi desenhada */
  pontos: PontoDaLinha[]
  /** as dos outros planos, em fracao da imagem deles (o corte axial de cima vem primeiro) */
  sagital?: PontoDaLinha[] | null
  coronal?: PontoDaLinha[] | null
  /** cortes axiais, a partir de 0; os dois valem */
  corte_inicial: number
  corte_final: number
  /** tamanho do exame */
  cortes: number
  linhas: number
  colunas: number
}

/** [ys, xs]: conta as voltas da linha em torno de cada ponto. Se as pontas do desenho se
 *  cruzam, a sobra tambem e dentro, e nao vira um furo. Em cada fileira, um trecho conta
 *  para os pontos a esquerda dele; onde essa parte acaba e achado por busca. `xs` em ordem. */
function dentroDoContorno(pontos: PontoDaLinha[], xs: number[], ys: number[]): Uint8Array {
  const passo = xs.length + 1
  const voltas = new Int32Array(passo * ys.length)
  pontos.forEach(([x1, y1], i) => {
    const [x2, y2] = pontos[(i + 1) % pontos.length]
    ys.forEach((y, j) => {
      const sinal = y1 <= y && y2 > y ? 1 : y1 > y && y2 <= y ? -1 : 0
      if (sinal === 0) return
      let [de, ate] = [0, xs.length]
      while (de < ate) {
        const meio = (de + ate) >> 1
        if (((x2 - x1) * (y - y1) - (xs[meio] - x1) * (y2 - y1)) * sinal > 0) de = meio + 1
        else ate = meio
      }
      voltas[j * passo] += sinal
      voltas[j * passo + de] -= sinal
    })
  })
  const m = new Uint8Array(xs.length * ys.length)
  for (let j = 0; j < ys.length; j++) {
    for (let k = 0, soma = 0; k < xs.length; k++) {
      soma += voltas[j * passo + k]
      if (soma !== 0) m[j * xs.length + k] = 1
    }
  }
  return m
}

/** o meio de cada ponto da imagem, em fracao */
const meios = (total: number) => Array.from({ length: total }, (_, i) => (i + 0.5) / total)

/** quem comeca pelo sagital ou pelo coronal: no axial vale a imagem toda */
export const INTEIRA: PontoDaLinha[] = [[0, 0], [1, 0], [1, 1], [0, 1]]
export const semAxial = (t: Tubo) => JSON.stringify(t.pontos) === JSON.stringify(INTEIRA)
/** a linha desenhada neste plano, se houver */
export const linhaDoPlano = (t: Tubo, plano: PlanoDoCorte): PontoDaLinha[] | null =>
  plano !== 'axial' ? t[plano] ?? null : semAxial(t) ? null : t.pontos
/** a altura de um corte axial, em fracao da imagem do sagital e do coronal */
const alturaDo = (t: Tubo, corte: number) => (t.cortes - 1 - corte + 0.5) / t.cortes

/** 1 = da para pintar neste ponto do corte. O sagital e o coronal sao mostrados com o
 *  corte axial de cima primeiro. */
export function tuboNoCorte(t: Tubo, plano: PlanoDoCorte, corte: number, largura: number, altura: number): Mascara {
  const m = peloAxial(t, plano, corte, largura, altura)
  if (!t.sagital && !t.coronal) return m
  // a altura de cada fileira e a do corte axial dela: senao, a borda seria uma em cada plano
  const alturas = plano === 'axial' ? [alturaDo(t, corte)] : Array.from({ length: altura }, (_, j) => (Math.floor(((j + 0.5) * t.cortes) / altura) + 0.5) / t.cortes)
  /** tira da mascara o que a linha de outro plano, ou a deste, nao deixa */
  const cortar = (linha: PontoDaLinha[], xs: number[], onde: (x: number, y: number) => number) => {
    const d = dentroDoContorno(linha, xs, alturas)
    for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) if (!d[onde(x, y)]) m[y * largura + x] = 0
  }
  if (t.sagital) {
    if (plano === 'axial') cortar(t.sagital, meios(altura), (_x, y) => y)
    else if (plano === 'sagital') cortar(t.sagital, meios(largura), (x, y) => y * largura + x)
    else cortar(t.sagital, [(corte + 0.5) / t.linhas], (_x, y) => y)
  }
  if (t.coronal) {
    if (plano === 'axial') cortar(t.coronal, meios(largura), (x) => x)
    else if (plano === 'coronal') cortar(t.coronal, meios(largura), (x, y) => y * largura + x)
    else cortar(t.coronal, [(corte + 0.5) / t.colunas], (_x, y) => y)
  }
  return m
}

/** Num pedaco do exame, voxel a voxel: 1 = dentro de todas as linhas. */
export function tuboNaCaixa(t: Tubo, exame: Tamanho3d, c: Caixa3d): Uint8Array {
  const { colunas: nx, linhas: ny, cortes: nz } = c
  const trecho = (de: number, quantos: number, total: number) => meios(total).slice(de, de + quantos)
  const [xs, ys] = [trecho(c.coluna, nx, exame.colunas), trecho(c.linha, ny, exame.linhas)]
  const alturas = Array.from({ length: nz }, (_, k) => alturaDo(t, c.corte + k))
  const [axial, sagital, coronal] = [dentroDoContorno(t.pontos, xs, ys), t.sagital && dentroDoContorno(t.sagital, ys, alturas), t.coronal && dentroDoContorno(t.coronal, xs, alturas)]
  const m = new Uint8Array(nx * ny * nz)
  for (let k = 0, i = 0; k < nz; k++) {
    const vale = c.corte + k >= t.corte_inicial && c.corte + k <= t.corte_final
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
      if (vale && axial[y * nx + x] && (!sagital || sagital[k * ny + y]) && (!coronal || coronal[k * nx + x])) m[i] = 1
    }
  }
  return m
}

/** A volta do que da para pintar, em pontos da imagem: cada lista e um pedaco, fechado. Com linhas em
 *  mais de um plano, o limite que vale num corte nao e o desenho de nenhuma delas. */
export function bordaDaMascara(m: Mascara, largura: number, altura: number): [number, number][][] {
  const passo = largura + 1
  const em = (x: number, y: number) => x >= 0 && y >= 0 && x < largura && y < altura && m[y * largura + x] === 1
  /** de cada canto, para onde a borda segue com o lado de dentro a direita */
  const segue = new Map<number, number[]>()
  const ligar = (x1: number, y1: number, x2: number, y2: number) => { const de = y1 * passo + x1; segue.set(de, [...(segue.get(de) ?? []), y2 * passo + x2]) }
  for (let y = 0; y < altura; y++) for (let x = 0; x < largura; x++) {
    if (!m[y * largura + x]) continue
    if (!em(x, y - 1)) ligar(x, y, x + 1, y)
    if (!em(x + 1, y)) ligar(x + 1, y, x + 1, y + 1)
    if (!em(x, y + 1)) ligar(x + 1, y + 1, x, y + 1)
    if (!em(x - 1, y)) ligar(x, y + 1, x, y)
  }
  const voltas: [number, number][][] = []
  for (const inicio of segue.keys()) {
    while (segue.get(inicio)?.length) {
      const volta: number[] = []
      for (let p = inicio; segue.get(p)?.length; ) { volta.push(p); p = segue.get(p)!.pop()! }
      // so os cantos: numa reta, os do meio nao dizem nada
      const cantos = volta.filter((p, i) => p - volta.at(i - 1)! !== volta[(i + 1) % volta.length] - p)
      voltas.push(cantos.map((p) => [p % passo, Math.floor(p / passo)]))
    }
  }
  return voltas
}

function peloAxial(t: Tubo, plano: PlanoDoCorte, corte: number, largura: number, altura: number): Mascara {
  if (plano === 'axial') {
    if (corte < t.corte_inicial || corte > t.corte_final) return new Uint8Array(largura * altura)
    return dentroDoContorno(t.pontos, meios(largura), meios(altura))
  }
  const fila = plano === 'sagital'
    ? dentroDoContorno(t.pontos, [(corte + 0.5) / t.colunas], meios(largura))
    : dentroDoContorno(t.pontos, meios(largura), [(corte + 0.5) / t.linhas])
  const m = new Uint8Array(largura * altura)
  for (let j = 0; j < altura; j++) {
    const z = t.cortes - 1 - Math.floor(((j + 0.5) * t.cortes) / altura)
    if (z >= t.corte_inicial && z <= t.corte_final) m.set(fila, j * largura)
  }
  return m
}

/** Os pedacos do corte em que da para pintar, para desenhar o limite: [x, y, largura, altura],
 *  em pontos da imagem. No axial o limite e a propria linha. */
export function faixasNoCorte(t: Tubo, plano: 'sagital' | 'coronal', corte: number, largura: number, altura: number): [number, number, number, number][] {
  const porCorte = altura / t.cortes
  const fila = plano === 'sagital'
    ? dentroDoContorno(t.pontos, [(corte + 0.5) / t.colunas], meios(largura))
    : dentroDoContorno(t.pontos, meios(largura), [(corte + 0.5) / t.linhas])
  const faixas: [number, number, number, number][] = []
  for (let x = 0; x < largura; x++) {
    if (!fila[x]) continue
    const de = x
    while (x < largura && fila[x]) x++
    faixas.push([de, (t.cortes - 1 - t.corte_final) * porCorte, x - de, (t.corte_final - t.corte_inicial + 1) * porCorte])
  }
  return faixas
}

const MAX_PONTOS = 200
const PASSO_MINIMO = 0.002
const LADO_MINIMO = 0.01
const naImagem = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1e6) / 1e6))

/** O desenho feito a mao, pronto para guardar. null = nao fecha area nenhuma. */
export function linhaDoDesenho(desenho: PontoDaLinha[]): PontoDaLinha[] | null {
  const pontos: PontoDaLinha[] = []
  for (const [x, y] of desenho) {
    const [p, ultimo] = [[naImagem(x), naImagem(y)] as PontoDaLinha, pontos.at(-1)]
    if (!ultimo || Math.hypot(p[0] - ultimo[0], p[1] - ultimo[1]) >= PASSO_MINIMO) pontos.push(p)
  }
  const lado = (eixo: 0 | 1) => Math.max(...pontos.map((p) => p[eixo])) - Math.min(...pontos.map((p) => p[eixo]))
  if (pontos.length < 3 || lado(0) < LADO_MINIMO || lado(1) < LADO_MINIMO) return null
  const passo = Math.max(1, pontos.length / MAX_PONTOS)
  return Array.from({ length: Math.ceil(pontos.length / passo) }, (_, i) => pontos[Math.floor(i * passo)])
}

/** Uma linha em volta do que ja esta pintado neste corte axial, com `folga` (em pontos da
 *  imagem) de sobra: serve a quem nao desenha com o mouse. null = nada pintado. */
export function linhaEmVolta(m: Mascara, largura: number, altura: number, folga: number): PontoDaLinha[] | null {
  const cantos: PontoDaLinha[] = []
  for (let y = 0; y < altura; y++) {
    const fila = m.subarray(y * largura, (y + 1) * largura)
    const de = fila.indexOf(1)
    if (de < 0) continue
    const ate = fila.lastIndexOf(1) + 1
    cantos.push([de, y], [de, y + 1], [ate, y], [ate, y + 1])
  }
  if (cantos.length === 0) return null
  cantos.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const metade = (lista: PontoDaLinha[]) => {
    const r: PontoDaLinha[] = []
    for (const p of lista) {
      for (let [a, b] = [r.at(-2), r.at(-1)]; a && b && (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0; [a, b] = [r.at(-2), r.at(-1)]) r.pop()
      r.push(p)
    }
    return r.slice(0, -1)
  }
  const volta = [...metade(cantos), ...metade([...cantos].reverse())]
  const meio = [0, 1].map((eixo) => volta.reduce((s, p) => s + p[eixo], 0) / volta.length)
  const pontos = volta.map(([x, y]): PontoDaLinha => {
    const longe = Math.hypot(x - meio[0], y - meio[1])
    const mais = (longe + folga) / longe
    return [naImagem((meio[0] + (x - meio[0]) * mais) / largura), naImagem((meio[1] + (y - meio[1]) * mais) / altura)]
  })
  const passo = Math.max(1, pontos.length / MAX_PONTOS)
  return Array.from({ length: Math.ceil(pontos.length / passo) }, (_, i) => pontos[Math.floor(i * passo)])
}

/** Tira da mascara o que esta fora e nao estava em `antes`. Devolve se tirou algo. */
export function tirarNovosDeFora(m: Mascara, tubo: Mascara, antes: Mascara | undefined, caixa?: { x0: number; y0: number; x1: number; y1: number }, largura = 0): boolean {
  let tirou = false
  const conferir = (i: number) => { if (m[i] && !tubo[i] && !antes?.[i]) { m[i] = 0; tirou = true } }
  if (!caixa) for (let i = 0; i < m.length; i++) conferir(i)
  else for (let y = Math.max(0, caixa.y0); y <= caixa.y1; y++) for (let x = Math.max(0, caixa.x0); x <= Math.min(largura - 1, caixa.x1); x++) conferir(y * largura + x)
  return tirou
}

/** Tira da semente em 3D o que passou da linha; devolve quantos voxels sairam. */
export function segurarRegiao(r: Regiao3d, t: Tubo, exame: Tamanho3d): number {
  const { mascara } = r
  const tubo = tuboNaCaixa(t, exame, r.caixa)
  let tirados = 0
  for (let i = 0; i < mascara.length; i++) {
    if (!mascara[i] || tubo[i]) continue
    mascara[i] = 0
    tirados++
  }
  r.voxels -= tirados
  // o que passou dos lados ficou de fora: os avisos de vazamento ja nao valem
  if (tirados > 0 && r.aviso !== 'cortada') r.aviso = null
  return tirados
}

// ---- RDX-236: ajustar o limite arrastando os cantos e os lados dele

/** em fracao da imagem do plano */
export interface Limite { x0: number; y0: number; x1: number; y1: number }
/** ate onde se pinta neste corte. null = nada */
export function limiteNoCorte(m: Mascara, largura: number, altura: number): Limite | null {
  let [x0, y0, x1, y1] = [largura, altura, -1, -1]
  for (let y = 0; y < altura; y++) {
    const fila = m.subarray(y * largura, (y + 1) * largura)
    const de = fila.indexOf(1)
    if (de < 0) continue
    x0 = Math.min(x0, de)
    x1 = Math.max(x1, fila.lastIndexOf(1))
    y0 = Math.min(y0, y)
    y1 = y
  }
  return x1 < 0 ? null : { x0: x0 / largura, y0: y0 / altura, x1: (x1 + 1) / largura, y1: (y1 + 1) / altura }
}

/** O limite `de` deste corte passa a ser `para`. O lado que andou anda por inteiro, em todos os cortes, e em todas
 *  as linhas que o seguram: com a de outro plano parada, aumentar nao mudaria nada. O lado que nao andou fica.
 *  Devolve so o que mudou, como o servidor espera (RDX-211). */
export function ajustarLimite(t: Tubo, plano: PlanoDoCorte, de: Limite, para: Limite): Partial<Pick<Tubo, 'pontos' | 'sagital' | 'coronal' | 'corte_inicial' | 'corte_final'>> {
  type Trecho = [number, number]
  /** antes e depois, em cada direcao do exame */
  const eixo = (qual: 'x' | 'y') => {
    const [antes, novo]: Trecho[] = [[de[`${qual}0`], de[`${qual}1`]], [para[`${qual}0`], para[`${qual}1`]]]
    if (antes[0] === novo[0] && antes[1] === novo[1]) return null
    // nunca menor que o menor desenho que vale
    const [a, b] = novo[1] - novo[0] >= 2 * LADO_MINIMO ? novo : novo[0] !== antes[0] ? [novo[1] - 2 * LADO_MINIMO, novo[1]] : [novo[0], novo[0] + 2 * LADO_MINIMO]
    const [ini, fim] = [Math.max(0, Math.min(1 - 2 * LADO_MINIMO, a)), Math.min(1, Math.max(2 * LADO_MINIMO, b))]
    const leva = (v: number) => naImagem(v <= antes[0] ? v + ini - antes[0] : v >= antes[1] ? v + fim - antes[1] : ini + ((v - antes[0]) * (fim - ini)) / (antes[1] - antes[0]))
    return { antes, novo: [ini, fim] as Trecho, leva }
  }
  const [x, y] = [eixo('x'), eixo('y')]
  const coluna = plano === 'sagital' ? null : x
  const linha = plano === 'axial' ? y : plano === 'sagital' ? x : null
  const altura = plano === 'axial' ? null : y
  const levar = (pontos: PontoDaLinha[], h: typeof x, v: typeof x) => pontos.map(([a, b]): PontoDaLinha => [h ? h.leva(a) : a, v ? v.leva(b) : b])
  const mudou: ReturnType<typeof ajustarLimite> = {}
  // sem linha no axial, ela so nasce se nenhuma outra segura aquele lado
  const [colunaAqui, linhaAqui] = semAxial(t) ? [t.coronal ? null : coluna, t.sagital ? null : linha] : [coluna, linha]
  if (colunaAqui || linhaAqui) {
    mudou.pontos = levar(t.pontos, colunaAqui, linhaAqui)
    // a imagem inteira, sozinha, seria "sem linha", e o servidor recusa. Um milionesimo a separa
    if (!t.sagital && !t.coronal && semAxial({ ...t, pontos: mudou.pontos })) mudou.pontos[0] = [1e-6, 0]
  }
  if (t.sagital && (linha || altura)) mudou.sagital = levar(t.sagital, linha, altura)
  if (t.coronal && (coluna || altura)) mudou.coronal = levar(t.coronal, coluna, altura)
  if (altura) {
    const n = t.cortes
    /** os cortes so mudam se eram eles que seguravam, ou se barrariam o aumento */
    const [cima, baixo] = [(n - 1 - t.corte_final) / n, (n - t.corte_inicial) / n]
    const novoCima = Math.abs(cima - altura.antes[0]) <= 1 / n ? altura.novo[0] : Math.min(cima, altura.novo[0])
    const novoBaixo = Math.abs(baixo - altura.antes[1]) <= 1 / n ? altura.novo[1] : Math.max(baixo, altura.novo[1])
    const [ini, fim] = [Math.round(n - novoBaixo * n), Math.round(n - novoCima * n) - 1].map((c) => Math.max(0, Math.min(n - 1, c)))
    const [inicial, final] = altura.antes[0] === altura.novo[0] ? [Math.min(ini, t.corte_final), t.corte_final] : altura.antes[1] === altura.novo[1] ? [t.corte_inicial, Math.max(fim, t.corte_inicial)] : [Math.min(ini, fim), Math.max(ini, fim)]
    if (inicial !== t.corte_inicial) mudou.corte_inicial = inicial
    if (final !== t.corte_final) mudou.corte_final = final
  }
  return mudou
}
