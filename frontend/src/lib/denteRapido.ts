/**
 * DENTE RAPIDO (RDX-177, pedido do Luciano de 27/12/2026): a conta do dente inteiro a partir
 * de 6 pontos (coroa, apice de cada raiz e os quatro lados) e da linha escudo. Sem
 * inteligencia artificial.
 *
 * Os pontos montam uma FORMA ESPERADA do dente. O miolo dela e "dentro"; o que esta bem alem
 * dela, ou fora da linha escudo, e "fora". A faixa entre os dois e disputada pela mesma conta
 * da semente em 3D: onde a imagem tem borda, a divisa vai para a borda; onde nao tem (raiz e
 * osso do mesmo tom), os dois lados andam igual e se encontram no meio da faixa, que e a forma
 * esperada. Esses trechos saem em `estimados`, para a pessoa conferir.
 *
 * Funcoes puras: sem tela, sem rede. Voxels como em sementes3d.ts.
 */
import { tuboNaCaixa, type Tubo } from './linhaEscudo'
import { alisar, DENTRO, FORA, inundar, MAX_VOXELS, paraTons, type Caixa3d, type Ponto3d, type Regiao3d, type Tamanho3d } from './sementes3d'

export type Voxel = Omit<Ponto3d, 'dentro'>
export interface MarcasDoDente {
  /** borda incisal ou ponta da cuspide */
  coroa: Voxel
  /** a ponta de cada raiz */
  apices: Voxel[]
  mesial: Voxel
  distal: Voxel
  vestibular: Voxel
  lingual: Voxel
  /** pontos a mais, para corrigir */
  extras?: Ponto3d[]
  /** o numero do dente (FDI): a proporcao da raiz muda de um para outro (RDX-202) */
  dente?: number | null
}
export interface PedidoDente {
  valores: Float32Array
  caixa: Caixa3d
  exame: Tamanho3d
  /** mm entre colunas, linhas e cortes */
  espacamento: Mm
  marcas: MarcasDoDente
  tubo: Tubo
}
export interface RegiaoDoDente extends Regiao3d {
  /** faixas de cortes axiais (do exame, as duas pontas valem) em que quase nao ha borda na
   *  imagem: ali o contorno e a forma esperada, e nao o que se ve */
  estimados: [de: number, ate: number][]
  /** pontos a mais que a conta nao conseguiu atender: um "fora" no meio do dente, por exemplo */
  ignorados: Ponto3d[]
}
/** por que os pontos nao servem */
export type Recusa = 'foraDaLinha' | 'juntos' | 'grande'

type Mm = [number, number, number]
const menos = (a: Mm, b: Mm): Mm => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mais = (a: Mm, b: Mm, k = 1): Mm => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]]
const vezes = (a: Mm, b: Mm) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unitario = (a: Mm): Mm => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n] }
const media = (p: Mm[]): Mm => p.reduce((s, q) => mais(s, q, 1 / p.length), [0, 0, 0] as Mm)

/** Meia largura da raiz, em partes da largura maior do dente: 0 = na altura dos quatro lados,
 *  1 = ponta da raiz. No colo, que fica perto de 1/4, os livros de anatomia dental dao em media
 *  77% da largura no sentido mesial-distal e 87% no vestibular-lingual; dali, afina ate a ponta */
const COLO = 0.25
const afina = (v: number, noColo: number) => {
  if (v <= 0) return 1
  return v < COLO ? 1 - (1 - noColo) * (v / COLO) : Math.max(0.02, noColo * Math.sqrt(Math.max(0, 1 - v) / (1 - COLO)))
}
const MD_NO_COLO = 0.77
const VL_NO_COLO = 0.87
/** Incisivo e canino sao finos, da frente para tras, na altura em que a coroa e mais larga de
 *  lado a lado, e engrossam ate o colo. Com os quatro lados marcados num corte so, essa medida
 *  fina ia para a raiz inteira e faltava ate 70% dela (RDX-199). Por isso a espessura no colo
 *  e, no minimo, esta parte da largura maior da coroa. Valor escolhido em exame artificial */
const VL_PELA_LARGURA = 0.78
/** O incisivo de baixo e o mais estreito de lado a lado, e a raiz dele e espessa da frente para tras:
 *  no colo, uns 5,3 mm, para 5 mm de largura da coroa (de memoria dos livros: conferir antes de citar). Com a medida dos outros
 *  dentes, saia fina (RDX-202). Em exame artificial, 1,15 daria pouco mais, e pintaria mais osso */
const VL_DO_INCISIVO_DE_BAIXO = 1.06
const INCISIVOS_DE_BAIXO = [31, 32, 41, 42]
/** a raiz sozinha, da divisa do tronco (0) ate a ponta (1) */
const afinaSozinha = (v: number) => Math.max(0.02, Math.sqrt(Math.max(0, 1 - v)))
/** onde o tronco do dente de varias raizes se divide, na mesma medida */
const FURCA = 0.42
/** largura de cada raiz, em partes do tronco: no sentido em que elas se separam, e no outro */
const RAIZ_NO_SENTIDO = 0.4
const RAIZ_NO_OUTRO = 0.8
const RAIZ_DE_TRES = 0.45
/** o miolo que e "dentro" com certeza, em partes da meia largura */
const MIOLO = 0.5
/** Na coroa, no sentido do dente vizinho: chega ao esmalte. Com os dois dentes encostados, o
 *  esmalte de um continua no do outro, sem borda, e o vizinho levava o deste (RDX-206) */
const MIOLO_DO_CONTATO = 0.85
/** ate que parte da altura da coroa ha miolo: a face de cima do molar e larga; os outros dentes afinam */
const ALTURA_DO_MIOLO = 0.7
const ALTURA_DO_MIOLO_DE_VARIAS = 0.85
/** A face de cima acompanha o plano dos dentes, e nao o eixo do molar inclinado: em cortes axiais, o miolo para antes, para
 *  nao entrar no ar por cima dela, nem no dente de cima encostado (RDX-230). So com o dente em pe: num deitado, os cortes nao dizem a altura */
const CORTES_DO_MIOLO_DE_VARIAS = 0.65
/** ate onde a disputa vai para fora da forma esperada: partes da meia largura ali e, no minimo, do dente */
const FAIXA = 0.5
const FAIXA_MINIMA = 0.25
/** com varias raizes, cada uma e mais fina que o dente */
const FAIXA_MINIMA_DE_VARIAS = 0.15
/** o mesmo nas duas pontas, onde o ponto marcado costuma errar mais */
const FAIXA_DA_PONTA = 0.3
/** quanto a coroa pode subir a cada mm para o lado do ponto marcado: uns 27 graus */
const SUBIDA = 0.5
/** em volta de um ponto a mais, ate onde a forma esperada deixa de mandar */
const RAIO_DO_EXTRA = 0.6
/** O ponto a mais tambem corrige os cortes vizinhos (RDX-199): a forma esperada muda daquele lado
 *  do dente, e o efeito some aos poucos. Distancia, em partes do comprimento da raiz, em que
 *  ele cai para uns 60% */
const ALCANCE_DO_EXTRA = 0.2
/** ponto mais longe que isto do meio, em meias larguras, corrige so em volta dele: pode ser outra coisa */
const LONGE_DEMAIS = 2
/** a secao do dente e entre um oval e um retangulo de cantos redondos */
const QUINA = 2.4

/** a forma esperada: para cada lugar, em que parte da disputa ele esta */
interface Forma { lado: (p: Mm) => 0 | typeof DENTRO | typeof FORA; cantos: Mm[]; raioDoExtra: number
  /** quanto este lugar da raiz (ou do tronco) esta longe do meio dela: 0 no meio, 1 na divisa esperada; null fora da raiz */
  doMeio: (p: Mm) => number | null
  /** do meio da raiz para um lado dela, na altura `v` (0 = coroa, 1 = ponta): de onde, para onde e ate onde se espera
   *  o dente. null com varias raizes */
  raioNaRaiz: (qual: keyof Medidas, v: number) => { de: Mm; para: Mm; raio: number } | null
  /** no miolo da coroa, ou do comeco da raiz, onde ainda ha esmalte */
  noMioloDaCoroa: (p: Mm) => boolean
  /** na raiz unica: quanto longe do meio (1 = divisa esperada), para que lado (radianos) e a que altura (0 = lados, 1 = ponta); null fora dela */
  naRaiz: (p: Mm) => [q: number, lado: number, v: number] | null
  /** um ponto a mais mudou a forma deste lado do dente, perto desta altura: 1 = pediu mais tinta, -1 = menos, 0 = nada */
  corrigida: (p: Mm) => number
  /** dos quatro lados a ponta da raiz mais longa, em mm */
  comprimento: number
  /** quanto este lugar fica acima dos quatro lados, para a coroa, em mm */
  altura: (p: Mm) => number }

/** o que um ponto a mais muda na forma, no lado do dente em que ele esta */
interface Ajuste {
  dentro: boolean
  z: number
  sinal: [number, number]
  /** quanto ele vale em cada sentido: 1 no que esta mais longe do meio */
  peso: [number, number]
  /** por quanto a meia largura daquele lado se multiplica */
  largura: number
  /** ate onde vai o miolo, em partes da meia largura */
  miolo: number
  /** por quanto a faixa para fora da forma se multiplica */
  faixa: number
}

/** Quanto a raiz e mais larga (ou mais fina) que a forma esperada, medido na imagem (RDX-229): um numero por
 *  altura, da coroa (0) a ponta (1), para cada lado: mesial, distal, vestibular e lingual */
type Medidas = Record<'mesial' | 'distal' | 'vestibular' | 'lingual', number[]>
const naMedida = (v: number, lista: number[]) => {
  const t = Math.max(0, Math.min(1, v)) * (lista.length - 1)
  const i = Math.min(lista.length - 2, Math.floor(t))
  return lista[i] + (t - i) * (lista[i + 1] - lista[i])
}
/** a raiz pode ser mais espessa do que a coroa faz esperar: a caixa da conta deixa lugar */
const RAIZ_MAIS_LARGA = 1.7
/** a parte mais larga do incisivo fica perto da face da frente: ate onde ela sai do meio, em partes da meia espessura */
const LONGE_DO_MEIO = 0.7
/** Os quatro lados devem ficar onde a coroa e mais larga, a esta parte do caminho dela ate a ponta da raiz (a tela leva a 1/4).
 *  Marcados mais para baixo, perto do colo, medem um dente mais fino do que ele e: a coroa saia aberta, sem o esmalte das
 *  cuspides (RDX-249). Ai a conta sobe os lados e alarga na mesma proporcao que usa para afinar a raiz */
const LADOS_NA_COROA = 0.25
const LADOS_BAIXOS = 0.29
/** a coroa do incisivo e do canino e mais larga de lado a lado, mas nao da frente para tras: ali nada muda */
const DA_FRENTE = 3

function formaEsperada(m: MarcasDoDente, e: Mm, medidas: Medidas | null = null): Forma | null {
  const mm = (p: Voxel): Mm => [p.coluna * e[0], p.linha * e[1], p.corte * e[2]]
  const [coroa, mesial, distal, vestibular, lingual] = [m.coroa, m.mesial, m.distal, m.vestibular, m.lingual].map(mm)
  const apices = m.apices.map(mm)
  let centro = media([mesial, distal, vestibular, lingual])
  // o eixo vai da ponta da raiz para a coroa; os lados, em esquadro com ele
  const eixo = unitario(menos(centro, media(apices)))
  const emEsquadro = (v: Mm) => mais(v, eixo, -vezes(v, eixo))
  const paraMesial = unitario(emEsquadro(menos(mesial, distal)))
  const bruto = menos(vestibular, lingual)
  const paraVestibular = unitario(mais(emEsquadro(bruto), paraMesial, -vezes(bruto, paraMesial)))
  let [a, b] = [vezes(menos(mesial, distal), paraMesial) / 2, vezes(menos(vestibular, lingual), paraVestibular) / 2]
  // o meio passa a meia distancia de cada par de lados
  centro = mais(mais(centro, paraMesial, vezes(menos(media([mesial, distal]), centro), paraMesial)), paraVestibular, vezes(menos(media([vestibular, lingual]), centro), paraVestibular))
  const [acima, abaixo] = [vezes(menos(coroa, centro), eixo), vezes(menos(centro, media(apices)), eixo)]
  const baixos = acima / (acima + abaixo)
  if (!(m.dente && m.dente % 10 <= DA_FRENTE) && abaixo > 0 && baixos > LADOS_BAIXOS && baixos < 0.6) {
    const v = Math.min(COLO, (baixos - LADOS_NA_COROA) / (1 - LADOS_NA_COROA))
    centro = mais(centro, eixo, (baixos - LADOS_NA_COROA) * (acima + abaixo))
    ;[a, b] = [a / afina(v, MD_NO_COLO), b / afina(v, VL_NO_COLO)]
  }
  /** de um lugar do exame para o dente: mesial, vestibular e altura (para a coroa) */
  const noDente = (p: Mm): Mm => { const d = menos(p, centro); return [vezes(d, paraMesial), vezes(d, paraVestibular), vezes(d, eixo)] }
  const pontas = apices.map(noDente)
  const [cx, cy, alto] = noDente(coroa)
  const menor = Math.min(a, b)
  const [maisLonge, maisPerto] = [Math.max(...pontas.map((p) => -p[2])), Math.min(...pontas.map((p) => -p[2]))]
  if (!(menor > 0) || alto <= 0 || maisPerto < menor) return null
  const [minima, ponta] = [(apices.length > 1 ? FAIXA_MINIMA_DE_VARIAS : FAIXA_MINIMA) * menor, FAIXA_DA_PONTA * menor]

  const varias = pontas.length > 1
  // onde o dente e mais largo, entre a face vestibular (1) e a lingual (-1): M e D sao marcados ali
  const maisLargo = varias ? 0 : Math.max(-LONGE_DO_MEIO, Math.min(LONGE_DO_MEIO, (noDente(mesial)[1] + noDente(distal)[1]) / 2 / b))
  /** de um lugar da secao para a secao oval: cada quarto dela tem as suas meias larguras */
  const naSecao = (x: number, y: number, rx: number, ry: number, z: number): Mm => {
    const v = medidas && !varias && z < 0 ? -z / maisLonge : 0
    const f = (lado: keyof Medidas) => (v > 0 ? naMedida(v, medidas![lado]) : 1)
    const [frente, tras] = [ry * f('vestibular'), ry * f('lingual')]
    const meio = maisLargo * (maisLargo > 0 ? frente : tras)
    return [x / (rx * f(x < 0 ? 'distal' : 'mesial')), (y - meio) / (y > meio ? frente - meio : tras + meio), 0]
  }
  const redondo = (ux: number, uy: number) => (ux ** QUINA + uy ** QUINA) ** (1 / QUINA)
  const ajustes: Ajuste[] = []
  /** o que os pontos a mais mudam num lado (0 = mesial-distal, 1 = vestibular-lingual) daquela altura */
  const ajusteEm = (sentido: 0 | 1, sinal: number, z: number) => {
    let [k, pk, miolo, pm, faixa, pf] = [0, 0, 0, 0, 0, 0]
    for (const j of ajustes) {
      if (j.sinal[sentido] !== sinal) continue
      const w = j.peso[sentido] * Math.exp(-(((z - j.z) / (ALCANCE_DO_EXTRA * maisLonge)) ** 2) / 2)
      if (w < 0.01) continue
      // media em que manda o ponto mais perto; um ponto sozinho vale inteiro na altura dele
      if (j.largura !== 1) { k += w * w * (j.largura - 1); pk += w }
      // o miolo manda mais que a imagem: some bem mais depressa que a largura
      if (j.miolo !== MIOLO) { miolo += w ** 4 * (j.miolo - MIOLO); pm += w }
      if (j.faixa !== 1) { faixa += w * w * (1 - j.faixa); pf += w }
    }
    return { largura: 1 + (pk && k / pk), miolo: MIOLO + (pm && miolo / pm), faixa: 1 - (pf && faixa / pf) }
  }
  /** em que parte da disputa esta (x, y), numa secao de meias larguras rx e ry; `solta`: a raiz ja separada do tronco */
  const parte = (x: number, y: number, rx: number, ry: number, z: number, solta = false, noContato = MIOLO): 0 | typeof DENTRO | typeof FORA => {
    let [mx, my, faixa] = [MIOLO, MIOLO, 1]
    if (ajustes.length > 0 && !solta) {
      const [dx, dy] = [ajusteEm(0, x < 0 ? -1 : 1, z), ajusteEm(1, y < 0 ? -1 : 1, z)]
      ;[rx, ry, mx, my] = [rx * dx.largura, ry * dy.largura, dx.miolo, dy.miolo]
      // perto de um lado manda o ajuste dele; no canto, a media dos dois
      const [vx, vy] = [(x / rx) ** 2, (y / ry) ** 2]
      faixa = vx + vy > 0 ? (vx * dx.faixa + vy * dy.faixa) / (vx + vy) : 1
    }
    mx = Math.max(mx, noContato)
    const [sx, sy] = solta ? [x / rx, y / ry] : naSecao(x, y, rx, ry, z)
    const [ux, uy, r] = [Math.abs(sx), Math.abs(sy), Math.min(rx, ry)]
    const [maior, alcance] = [Math.max(ux, uy), Math.max(FAIXA * r, minima) * faixa]
    // roda milhoes de vezes: longe da divisa, o lado se sabe sem a potencia
    if ((maior - 1) * r > alcance) return FORA
    if (maior * 2 ** (1 / QUINA) < MIOLO) return DENTRO
    if (redondo(ux / mx, uy / my) < 1) return DENTRO
    return (redondo(ux, uy) - 1) * r > alcance ? FORA : 0
  }
  const vlNoColo = varias ? VL_NO_COLO : Math.max(VL_NO_COLO, ((INCISIVOS_DE_BAIXO.includes(m.dente ?? 0) ? VL_DO_INCISIVO_DE_BAIXO : VL_PELA_LARGURA) * a) / b)
  const raizes = pontas.map(([px, py, pz]) => {
    // para que lado esta raiz se afasta das outras
    const [ux, uy] = [px / a, py / b]
    const n = Math.hypot(ux, uy) || 1
    const lado = [ux / n, uy / n]
    const noMesial = Math.abs(lado[0]) > Math.abs(lado[1])
    const [kx, ky] = pontas.length > 2 ? [RAIZ_DE_TRES, RAIZ_DE_TRES] : noMesial ? [RAIZ_NO_SENTIDO, RAIZ_NO_OUTRO] : [RAIZ_NO_OUTRO, RAIZ_NO_SENTIDO]
    return { px, py, pz, de: [lado[0] * a * 0.5, lado[1] * b * 0.5], kx, ky }
  })
  const emPe = varias && Math.abs(coroa[2] - centro[2]) > alto / 2
  const lado = (p: Mm): 0 | typeof DENTRO | typeof FORA => {
    const [x, y, z] = noDente(p)
    // as outras cuspides, ou o dente inclinado, passam da altura do ponto marcado
    if (z > alto + ponta + SUBIDA * Math.hypot(x - cx, y - cy)) return FORA
    if (z > 0) {
      // a ponta da coroa pode ficar no eixo (cuspide de lado) ou acompanhar o ponto marcado
      // (dente inclinado): so e certo o que vale nos dois casos. A cuspide do molar fica longe do meio mesmo com
      // o dente reto, e nao diz a inclinacao: marcada a distal, tirava do miolo o esmalte mesial (RDX-230)
      const l = parte(x, y, a, b, z, false, MIOLO_DO_CONTATO)
      const k = varias ? l : parte(x - (z / alto) * cx, y - (z / alto) * cy, a, b, z, false, MIOLO_DO_CONTATO)
      if (l !== k || (l === DENTRO && z > (varias ? ALTURA_DO_MIOLO_DE_VARIAS : ALTURA_DO_MIOLO) * alto)) return 0
      if (emPe && l === DENTRO && (p[2] - centro[2]) / (coroa[2] - centro[2]) > CORTES_DO_MIOLO_DE_VARIAS) return 0
      // o incisivo afina ate um fio na borda, no sentido vestibular-lingual: o miolo afina
      // junto, para nao pegar o ar do lado. No outro sentido ha o dente vizinho, e nao
      // afina; o dente de varias raizes tem a face de cima larga, e tambem nao
      return !varias && l === DENTRO && parte(x, y, a, b * (1 - z / alto), z, false, MIOLO_DO_CONTATO) !== DENTRO ? 0 : l
    }
    if (!varias) {
      const [px, py, pz] = pontas[0]
      const v = z / pz
      if (-z > -pz + ponta) return FORA
      const l = parte(x - v * px, y - v * py, afina(v, MD_NO_COLO) * a, afina(v, vlNoColo) * b, z)
      return l === DENTRO && -z > -pz - ponta ? 0 : l
    }
    let r: 0 | typeof DENTRO | typeof FORA = FORA
    const furca = FURCA * maisPerto
    if (-z < furca + minima) {
      const l = parte(x, y, afina(-z / maisLonge, MD_NO_COLO) * a, afina(-z / maisLonge, VL_NO_COLO) * b, z)
      if (l !== FORA) r = l === DENTRO && -z > furca - minima ? 0 : l
    }
    for (const { px, py, pz, de, kx, ky } of raizes) {
      const u = (-z - furca) / (-pz - furca)
      if (u < -0.3 || -z > -pz + ponta) continue
      const v = Math.max(0, u)
      const f = afinaSozinha(v)
      const l = parte(x - de[0] - v * (px - de[0]), y - de[1] - v * (py - de[1]), f * kx * a, f * ky * b, z, true)
      if (l === DENTRO && -z <= -pz - ponta) return DENTRO
      if (l !== FORA && r === FORA) r = 0
    }
    return r
  }
  const doMeio = (p: Mm): number | null => {
    const [x, y, z] = noDente(p)
    if (z > 0 || -z >= (varias ? FURCA * maisPerto : 0.8 * maisLonge)) return null
    const v = -z / maisLonge
    const [px, py] = varias ? [0, 0] : pontas[0]
    const [sx, sy] = naSecao(x - v * px, y - v * py, afina(v, MD_NO_COLO) * a, afina(v, vlNoColo) * b, z)
    return redondo(Math.abs(sx), Math.abs(sy))
  }
  const naRaiz = (p: Mm): [number, number, number] | null => {
    const [x, y, z] = noDente(p)
    const v = -z / maisLonge
    if (varias || v <= 0 || v >= 1) return null
    const [px, py] = [x - v * pontas[0][0], y - v * pontas[0][1]]
    // o que os pontos a mais mudaram na forma vale aqui tambem: senao, alisar desfazia a correcao nos cortes vizinhos
    const [k, l] = ajustes.length > 0 ? [ajusteEm(0, px < 0 ? -1 : 1, z).largura, ajusteEm(1, py < 0 ? -1 : 1, z).largura] : [1, 1]
    const [sx, sy] = naSecao(px, py, afina(v, MD_NO_COLO) * a * k, afina(v, vlNoColo) * b * l, z)
    return [redondo(Math.abs(sx), Math.abs(sy)), Math.atan2(sy, sx), v]
  }
  const corrigida = (p: Mm): number => {
    if (ajustes.length === 0) return 0
    const [x, y, z] = noDente(p)
    const v = varias ? 0 : Math.max(0, -z / maisLonge)
    const sinais = [x < v * pontas[0][0] ? -1 : 1, y < v * pontas[0][1] ? -1 : 1]
    let [quanto, maior] = [0, 0.1]
    for (const j of ajustes) for (const k of [0, 1]) {
      const w = j.sinal[k] === sinais[k] ? j.peso[k] * Math.exp(-(((z - j.z) / (ALCANCE_DO_EXTRA * maisLonge)) ** 2) / 2) : 0
      if (w > maior) [quanto, maior] = [j.dentro ? 1 : -1, w]
    }
    return quanto
  }
  // o que cada ponto a mais pede no lado do dente em que ele esta. Nas raizes ja separadas, ele
  // corrige so em volta dele: alargar uma delas pintaria o osso ate a outra
  for (const p of m.extras ?? []) {
    const [x, y, z] = noDente(mm(p))
    if (z > alto || -z >= (varias ? FURCA * maisPerto : maisLonge)) continue
    const v = Math.max(0, -z / maisLonge)
    const [rx, ry] = [afina(v, MD_NO_COLO) * a, afina(v, vlNoColo) * b]
    // o meio do dente de uma raiz segue para a ponta dela; o do tronco, nao
    const [sx, sy] = varias ? [x, y] : [x - v * pontas[0][0], y - v * pontas[0][1]]
    // na mesma secao da forma: com o oval de antes, a raiz ja medida seria alargada duas vezes
    const [ux, uy] = (varias ? [sx / rx, sy / ry] : naSecao(sx, sy, rx, ry, z)).map(Math.abs)
    const q = redondo(ux, uy)
    // Quantas vezes a forma teria de crescer para a divisa passar no ponto. Com a parte mais larga perto da frente, ali
    // sobra pouco ate a borda, e `q` dispara com pouca distancia: o ponto seria tido como longe demais
    let escala = q
    if (!varias) {
      let [de, ate] = [0.05, 2 * LONGE_DEMAIS]
      for (let n = 0; n < 30; n++) {
        const k = (de + ate) / 2
        const [tx, ty] = naSecao(sx, sy, k * rx, k * ry, z)
        if (redondo(Math.abs(tx), Math.abs(ty)) > 1) de = k
        else ate = k
      }
      escala = ate
    }
    if (escala > LONGE_DEMAIS || (!p.dentro && q < MIOLO)) continue
    const maior = Math.max(ux, uy) || 1
    const doPonto = { z, dentro: p.dentro, sinal: [sx < 0 ? -1 : 1, sy < 0 ? -1 : 1] as [number, number], peso: [ux / maior, uy / maior] as [number, number], largura: 1, miolo: MIOLO, faixa: 1 }
    if (p.dentro) {
      // a divisa passa um pouco alem do ponto, e o miolo chega mais perto dele
      const largura = Math.max(1, escala / 0.95)
      ajustes.push({ ...doPonto, largura, miolo: Math.max(MIOLO, 0.8 * (q / largura)) })
    } else if (q < 1) ajustes.push({ ...doPonto, largura: 0.92 * escala })
    else {
      // a pintura passou da forma: a disputa daquele lado termina no ponto. O miolo cresce,
      // para os dois lados se encontrarem perto da forma onde nao ha borda
      const r = Math.min(rx, ry)
      const faixa = Math.min(1, Math.max(0.1, ((q - 1) * r) / Math.max(FAIXA * r, minima)))
      ajustes.push({ ...doPonto, miolo: Math.max(MIOLO, Math.min(0.7, 2 - q)), faixa })
    }
  }
  // os cantos de uma caixa que contem a forma e a faixa
  const largura = (1 + Math.max(FAIXA, FAIXA_MINIMA)) * Math.max(1, ...ajustes.map((j) => j.largura))
  const [mx, my] = [Math.max(...pontas.map((p) => Math.abs(p[0])), Math.abs(cx)) + a * largura, Math.max(...pontas.map((p) => Math.abs(p[1])), Math.abs(cy)) + b * Math.max(1, vlNoColo) * largura * (varias ? 1 : RAIZ_MAIS_LARGA)]
  const cantos: Mm[] = []
  const topo = alto + 2 * ponta + SUBIDA * Math.hypot(a, b) * largura
  for (const x of [-mx, mx]) for (const y of [-my, my]) for (const z of [-maisLonge - 2 * ponta, topo]) cantos.push(mais(mais(mais(centro, paraMesial, x), paraVestibular, y), eixo, z))
  const noMioloDaCoroa = (p: Mm) => noDente(p)[2] > -menor / 2 && lado(p) === DENTRO
  const raioNaRaiz = (qual: keyof Medidas, v: number) => {
    if (varias) return null
    const [rx, ry] = [afina(v, MD_NO_COLO) * a, afina(v, vlNoColo) * b]
    const noLugar = (x: number, y: number) => mais(mais(mais(centro, paraMesial, v * pontas[0][0] + x), paraVestibular, v * pontas[0][1] + y), eixo, -v * maisLonge)
    // mesial e distal, na altura em que o dente e mais largo; vestibular e lingual, no meio
    if (qual === 'mesial' || qual === 'distal') return { de: noLugar(0, maisLargo * ry), para: (qual === 'mesial' ? paraMesial : paraMesial.map((k) => -k)) as Mm, raio: rx }
    return { de: noLugar(0, 0), para: (qual === 'vestibular' ? paraVestibular : paraVestibular.map((k) => -k)) as Mm, raio: ry }
  }
  return { lado, cantos, raioNaRaiz, doMeio, noMioloDaCoroa, naRaiz, corrigida, comprimento: maisLonge, altura: (p) => noDente(p)[2], raioDoExtra: RAIO_DO_EXTRA * menor }
}

/** a caixa do exame em que a linha escudo cabe */
function caixaDoTubo(t: Tubo): { de: Mm; ate: Mm } {
  const [xs, ys] = [t.pontos.map((p) => p[0] * t.colunas), t.pontos.map((p) => p[1] * t.linhas)]
  const de: Mm = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), t.corte_inicial]
  const ate: Mm = [Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys)), t.corte_final]
  // as linhas dos outros planos tambem apertam: na largura deles, e na altura
  for (const [linha, eixo, total] of [[t.sagital, 1, t.linhas], [t.coronal, 0, t.colunas]] as const) {
    if (!linha) continue
    const [lado, altura] = [linha.map((p) => p[0] * total), linha.map((p) => (1 - p[1]) * t.cortes)]
    de[eixo] = Math.max(de[eixo], Math.floor(Math.min(...lado)))
    ate[eixo] = Math.min(ate[eixo], Math.ceil(Math.max(...lado)))
    de[2] = Math.max(de[2], Math.floor(Math.min(...altura)))
    ate[2] = Math.min(ate[2], Math.ceil(Math.max(...altura)))
  }
  return { de, ate }
}

/** O pedaco do exame em que a conta e feita, ou por que os pontos nao servem. */
export function caixaDoDente(marcas: MarcasDoDente, tubo: Tubo, exame: Tamanho3d, espacamento: Mm): Caixa3d | Recusa {
  const naLinha = (p: Voxel) => tuboNaCaixa(tubo, exame, { coluna: p.coluna, linha: p.linha, corte: p.corte, colunas: 1, linhas: 1, cortes: 1 })[0] === 1
  const { coroa, apices, mesial, distal, vestibular, lingual, extras = [] } = marcas
  if (![coroa, ...apices, mesial, distal, vestibular, lingual, ...extras.filter((p) => p.dentro)].every(naLinha)) return 'foraDaLinha'
  const forma = apices.length > 0 && formaEsperada(marcas, espacamento)
  if (!forma) return 'juntos'
  const limite = caixaDoTubo(tubo)
  const total = [exame.colunas, exame.linhas, exame.cortes]
  const [x, y, z] = [0, 1, 2].map((i) => {
    const v = [...forma.cantos.map((c) => c[i] / espacamento[i]), ...extras.map((p) => [p.coluna, p.linha, p.corte][i])]
    // um voxel alem da linha escudo: e o "fora" que a cerca
    const de = Math.max(0, Math.floor(Math.max(Math.min(...v), limite.de[i])) - 1)
    return [de, Math.min(total[i] - 1, Math.ceil(Math.min(Math.max(...v), limite.ate[i])) + 1) - de + 1]
  })
  const caixa = { coluna: x[0], linha: y[0], corte: z[0], colunas: x[1], linhas: y[1], cortes: z[1] }
  return caixa.colunas * caixa.linhas * caixa.cortes > MAX_VOXELS ? 'grande' : caixa
}

/** Diferenca de tom (0 a 254) que ja se ve como borda: acima do grao da imagem alisada */
const BORDA = 14
/** a borda borrada tem de 2 a 3 voxels */
const VEZES_NA_BORDA = 2
/** corte com menos borda que isto em volta do dente e estimado */
const PARTE_COM_BORDA = 0.6
/** trecho menor que esta parte da altura do dente e grao da imagem, e nao falta de borda */
const TRECHO_MINIMO = 0.05
/** a que distancia do fim da raiz o trecho estimado se estende ate ele, em partes do comprimento do dente: em mm, dependeria
 *  da calibracao do exame */
const PERTO_DO_FIM = 0.14
/** buraco de poucos cortes entre dois trechos estimados nao interrompe o trecho */
const CORTES_DE_FOLGA = 2

/** Marca em `visto` tudo o que se alcanca a partir de `inicio`, de face em face, sem sair de `serve`. */
function alcancar(inicio: number[], serve: (i: number) => boolean, { colunas: nx, linhas: ny, cortes: nz }: Tamanho3d): Uint8Array {
  const visto = new Uint8Array(nx * ny * nz)
  const fila = inicio.filter(serve)
  for (const i of fila) visto[i] = 1
  const ir = (k: number) => { if (!visto[k] && serve(k)) { visto[k] = 1; fila.push(k) } }
  for (let i = fila.pop(); i !== undefined; i = fila.pop()) {
    const x = i % nx
    const y = Math.floor(i / nx) % ny
    const z = Math.floor(i / (nx * ny))
    if (x > 0) ir(i - 1)
    if (x < nx - 1) ir(i + 1)
    if (y > 0) ir(i - nx)
    if (y < ny - 1) ir(i + nx)
    if (z > 0) ir(i - nx * ny)
    if (z < nz - 1) ir(i + nx * ny)
  }
  return visto
}

/** So o pedaco ligado ao miolo, sem buraco dentro (a polpa entra): o modelo sai solido. */
function solido(mascara: Uint8Array, miolo: number[], t: Tamanho3d): Uint8Array {
  const dente = alcancar(miolo, (i) => mascara[i] === 1, t)
  const naBeira: number[] = []
  for (let z = 0, i = 0; z < t.cortes; z++) for (let y = 0; y < t.linhas; y++) for (let x = 0; x < t.colunas; x++, i++) {
    if (x === 0 || y === 0 || z === 0 || x === t.colunas - 1 || y === t.linhas - 1 || z === t.cortes - 1) naBeira.push(i)
  }
  const fora = alcancar(naBeira, (i) => dente[i] === 0, t)
  return fora.map((v) => 1 - v)
}

/** A disputa deixa a divisa num dos pes da borda borrada, quase sempre no de dentro, e o dente
 *  saia ate 12% menor. Aqui cada voxel da divisa vai para o lado de tom mais proximo do seu.
 *  Sem borda ali (raiz e osso iguais), fica como esta. `noContato`: se um vale
 *  com este tom, neste lugar, e o encontro de dois esmaltes, e nao um vao. */
function acertarNaBorda(m: Uint8Array, tons: Uint8Array, sementes: Uint8Array, { colunas: nx, linhas: ny, cortes: nz }: Tamanho3d, noContato: (tom: number, x: number, y: number, z: number) => boolean): Uint8Array {
  let de = m
  const saltos = [1, -1, nx, -nx, nx * ny, -nx * ny]
  for (let vez = 0; vez < VEZES_NA_BORDA; vez++) {
    const para = Uint8Array.from(de)
    for (let z = 2; z < nz - 2; z++) for (let y = 2; y < ny - 2; y++) for (let x = 2; x < nx - 2; x++) {
      const i = x + nx * (y + ny * z)
      if (sementes[i]) continue
      let votos = 0
      for (const s of saltos) {
        // `s` aponta para fora do dente
        if (de[i] === de[i + (de[i] ? s : -s)]) continue
        const dentro = tons[i - 2 * s]
        const fora = Math.min(tons[i + s], tons[i + 2 * s])
        if (dentro - fora <= BORDA) continue
        // dois esmaltes encostados: a divisa e o fundo do vale entre eles, e nao o meio da descida
        const noVale = Math.max(tons[i + 2 * s], tons[i + 3 * s] ?? 0) > fora && noContato(fora, x, y, z)
        votos += (noVale ? tons[i] > fora : 2 * tons[i] > dentro + fora) ? 1 : -1
      }
      if (votos !== 0) para[i] = votos > 0 ? 1 : 0
    }
    de = para
  }
  return de
}

/** Cada voxel fica com o lado da maioria dos 27 em volta: tira pontas e laminas de um voxel. */
function semPontas(m: Uint8Array, c: Caixa3d): Uint8Array {
  // na beira da caixa a conta repete o ultimo voxel; a media de `alisar` pesa mais o do meio
  return Uint8Array.from(alisar(Float32Array.from(m), c), (v) => (v >= 0.5 ? 1 : 0))
}

/** A superficie da raiz e lisa, e a do osso, nao: um grumo claro encostado nela virava nodulo, e um vao escuro, sulco (RDX-300).
 *  Para cada lado e altura, quanto a divisa se afasta da forma esperada; a media com os vizinhos, sem os que destoam, e a divisa
 *  lisa. Alisar a tinta encolheria a raiz e a ponta */
const LADOS_DA_RAIZ = 48
const ALTURAS_DA_RAIZ = 64
const ATE_ONDE_ALISA = 0.92
const LONGE_DA_RAIZ = 2
/** ate onde os vizinhos contam: uns 15 graus para cada lado, e 4% do comprimento da raiz para cima e para baixo */
const VIZINHOS = [2, 2.5]
/** o que destoa mais que isto da media (em partes da meia largura) so conta ate aqui */
const DESTOA = 0.12
const VEZES_LISA = 3
// So muda onde a divisa se afasta da lisa. Raiz escavada ou triangular sem grumos se afasta pouco, e alisa-la toda
// tirava de 0,005 a 0,013 de Dice. Entre um valor e o outro a mudanca cresce aos poucos, para nao criar degrau
const FICA_COMO_ESTA = 0.05
const VAI_PARA_A_LISA = 0.1
/** `soltos`: em volta dos pontos a mais vale o que a pessoa pediu, e nada muda */
const pertoDeUmPonto = (soltos: Voxel[], forma: Forma, x: number, j: number, k: number, c: Caixa3d, e: Mm) =>
  soltos.some((p) => Math.hypot((p.coluna - c.coluna - x) * e[0], (p.linha - c.linha - j) * e[1], (p.corte - c.corte - k) * e[2]) < 2 * forma.raioDoExtra)
/** em que casa (lado e altura) da raiz cada voxel cai (-1 = nenhuma), quao longe do meio, e quantos cabem em cada uma. Nao
 *  depende da tinta: a conta alisa duas vezes, e isto se faz uma so */
interface CasasDaRaiz { casa: Int32Array; longe: Float32Array; area: Float32Array }
function casasDaRaiz(forma: Forma, soltos: Voxel[], c: Caixa3d, e: Mm): CasasDaRaiz {
  const n = c.colunas * c.linhas * c.cortes
  const area = new Float32Array(LADOS_DA_RAIZ * ALTURAS_DA_RAIZ)
  const [casa, longe] = [new Int32Array(n).fill(-1), new Float32Array(n)]
  for (let k = 0, i = 0; k < c.cortes; k++) for (let j = 0; j < c.linhas; j++) for (let x = 0; x < c.colunas; x++, i++) {
    const aqui = forma.naRaiz([(c.coluna + x) * e[0], (c.linha + j) * e[1], (c.corte + k) * e[2]])
    if (!aqui || pertoDeUmPonto(soltos, forma, x, j, k, c, e) || aqui[0] > LONGE_DA_RAIZ || aqui[2] > ATE_ONDE_ALISA) continue
    casa[i] = Math.floor(aqui[2] * ALTURAS_DA_RAIZ) * LADOS_DA_RAIZ + (Math.floor(((aqui[1] + Math.PI) / (2 * Math.PI)) * LADOS_DA_RAIZ) % LADOS_DA_RAIZ)
    longe[i] = aqui[0]
    if (aqui[0] < 1) area[casa[i]]++
  }
  return { casa, longe, area }
}
function alisarRaiz(m: Uint8Array, { casa, longe, area }: CasasDaRaiz): Uint8Array {
  const casas = LADOS_DA_RAIZ * ALTURAS_DA_RAIZ
  const pintado = new Float32Array(casas)
  for (let i = 0; i < m.length; i++) if (m[i] && casa[i] >= 0) pintado[casa[i]]++
  const espalhar = (de: Float32Array, sigmaLado: number, sigmaAltura: number) => {
    let atual = de
    for (const [sigma, lado] of [[sigmaLado, true], [sigmaAltura, false]] as const) {
      const alcance = Math.ceil(2.5 * sigma)
      const para = new Float32Array(casas)
      const pesos = Array.from({ length: 2 * alcance + 1 }, (_, k) => Math.exp(-(((k - alcance) / sigma) ** 2) / 2))
      for (let h = 0; h < ALTURAS_DA_RAIZ; h++) for (let l = 0; l < LADOS_DA_RAIZ; l++) for (let d = -alcance; d <= alcance; d++) {
        const h2 = lado ? h : h + d
        if (h2 < 0 || h2 >= ALTURAS_DA_RAIZ) continue
        para[h * LADOS_DA_RAIZ + l] += atual[h2 * LADOS_DA_RAIZ + (lado ? (l + d + LADOS_DA_RAIZ) % LADOS_DA_RAIZ : l)] * pesos[d + alcance]
      }
      atual = para
    }
    return atual
  }
  // a area pintada de cada casa, em partes da esperada, diz onde a divisa passa: ela cresce com o quadrado da distancia
  const [parte, peso] = [espalhar(pintado, 0.8, 0.8), espalhar(area, 0.8, 0.8)]
  const daqui = parte.map((v, i) => (peso[i] > 0 ? Math.sqrt(v / peso[i]) : 0))
  let lisa = new Float32Array(casas)
  const comRaiz = espalhar(area.map((v) => (v > 0 ? 1 : 0)), VIZINHOS[0], VIZINHOS[1])
  for (let vez = 0; vez < VEZES_LISA; vez++) {
    const usar = daqui.map((v, i) => (vez === 0 ? v : Math.max(lisa[i] - DESTOA, Math.min(lisa[i] + DESTOA, v))))
    lisa = espalhar(usar.map((v, i) => (area[i] > 0 ? v : 0)), VIZINHOS[0], VIZINHOS[1]).map((v, i) => (comRaiz[i] > 0 ? v / comRaiz[i] : 0))
  }
  const quanto = daqui.map((v, i) => Math.max(0, Math.min(1, (Math.abs(v - lisa[i]) - FICA_COMO_ESTA) / (VAI_PARA_A_LISA - FICA_COMO_ESTA))))
  return m.map((v, i) => (casa[i] < 0 || quanto[casa[i]] === 0 ? v : longe[i] < daqui[casa[i]] + quanto[casa[i]] * (lisa[casa[i]] - daqui[casa[i]]) ? 1 : 0))
}

/** Media em volta, com peso que cai com a distancia (`sigma`, em voxels). Na beira da caixa repete o ultimo voxel */
function borrar(v: Float32Array, c: Tamanho3d, sigma: number): Float32Array {
  const alcance = Math.ceil(2.5 * sigma)
  const pesos = Array.from({ length: alcance + 1 }, (_, k) => Math.exp(-((k / sigma) ** 2) / 2))
  const soma = pesos.reduce((s, w, k) => s + (k ? 2 * w : w), 0)
  const w = Float64Array.from(pesos, (x) => x / soma)
  // roda dezenas de vezes por dente: cada linha vai para um lugar seguido, com as beiras ja repetidas
  let de = v
  for (const [passo, total] of [[1, c.colunas], [c.colunas, c.linhas], [c.colunas * c.linhas, c.cortes]]) {
    const para = new Float32Array(de.length)
    const linha = new Float64Array(total + 2 * alcance)
    for (let bloco = 0; bloco < de.length; bloco += passo * total) for (let comeco = bloco; comeco < bloco + passo; comeco++) {
      // so de onde ha valor, mais o alcance: o resto da linha da zero
      let primeiro = -1
      let ultimo = -1
      for (let k = 0, i = comeco; k < total; k++, i += passo) { linha[k + alcance] = de[i]; if (de[i] !== 0) { if (primeiro < 0) primeiro = k; ultimo = k } }
      if (primeiro < 0) continue
      linha.fill(linha[alcance], 0, alcance)
      linha.fill(linha[alcance + total - 1], alcance + total)
      const inicio = Math.max(0, primeiro - alcance)
      const fim = Math.min(total - 1, ultimo + alcance) + alcance
      for (let k = inicio + alcance, i = comeco + inicio * passo; k <= fim; k++, i += passo) {
        let x = linha[k] * w[0]
        for (let q = 1; q <= alcance; q++) x += w[q] * (linha[k - q] + linha[k + q])
        para[i] = x
      }
    }
    de = para
  }
  return de
}

const CAMADAS = 5
/** quantos passos ha de cada voxel ate a divisa: de 1 a 5 dentro, de -1 a -5 fora; 0 = mais longe */
function camadas(m: Uint8Array, { colunas: nx, linhas: ny, cortes: nz }: Tamanho3d): Int8Array {
  const d = new Int8Array(m.length)
  let fila: number[] = []
  const nxy = nx * ny
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
    const v = m[i]
    if ((x > 0 && m[i - 1] !== v) || (x < nx - 1 && m[i + 1] !== v) || (y > 0 && m[i - nx] !== v) || (y < ny - 1 && m[i + nx] !== v) || (z > 0 && m[i - nxy] !== v) || (z < nz - 1 && m[i + nxy] !== v)) { d[i] = v ? 1 : -1; fila.push(i) }
  }
  for (let n = 2; n <= CAMADAS; n++) {
    const nova: number[] = []
    const ir = (k: number, lado: number) => { if (!d[k] && m[k] === lado) { d[k] = lado ? n : -n; nova.push(k) } }
    for (const i of fila) {
      const x = i % nx
      const y = Math.floor(i / nx) % ny
      const lado = m[i]
      if (x > 0) ir(i - 1, lado)
      if (x < nx - 1) ir(i + 1, lado)
      if (y > 0) ir(i - nx, lado)
      if (y < ny - 1) ir(i + nx, lado)
      if (i >= nxy) ir(i - nxy, lado)
      if (i < m.length - nxy) ir(i + nxy, lado)
    }
    fila = nova
  }
  return d
}

/** O tom medio dos voxels de certas camadas, em volta de cada lugar; -1 = nenhum por perto. A media muda devagar de um lugar
 *  para outro: calculada de 2 em 2 voxels, sai igual para o que se usa, e bem mais depressa */
function tomMedio(tons: Float32Array, camada: Int8Array, de: number, ate: number, c: Tamanho3d): (i: number) => number {
  const g: Tamanho3d = { colunas: Math.ceil(c.colunas / 2), linhas: Math.ceil(c.linhas / 2), cortes: Math.ceil(c.cortes / 2) }
  const naGrade = (i: number) => ((i % c.colunas) >> 1) + g.colunas * (((Math.floor(i / c.colunas) % c.linhas) >> 1) + g.linhas * (Math.floor(i / (c.colunas * c.linhas)) >> 1))
  let [soma, peso]: Float32Array[] = [new Float32Array(g.colunas * g.linhas * g.cortes), new Float32Array(g.colunas * g.linhas * g.cortes)]
  for (let i = 0; i < camada.length; i++) {
    const n = camada[i]
    if (n === 0 || n < de || n > ate) continue
    const k = naGrade(i)
    soma[k] += tons[i]
    peso[k]++
  }
  ;[soma, peso] = [borrar(soma, g, TOM_EM_VOLTA / 2), borrar(peso, g, TOM_EM_VOLTA / 2)]
  return (i) => { const k = naGrade(i); return peso[k] > 0.008 ? soma[k] / peso[k] : -1 }
}

/** Em dentes reais, cerca de metade do que a disputa deixa sem tinta tem tom de dente (RDX-306). Aqui se mede, em volta de cada
 *  lugar, o tom logo dentro e logo fora da divisa: do meio dos dois para cima, e dente. O tom sozinho seguiria o grao da imagem:
 *  a tinta em volta conta junto, e so muda o que passa do meio com folga. Tirar pede mais folga que por */
const TINTA_EM_VOLTA = 1.5
const TOM_EM_VOLTA = 3
const GRAO = 0.6
const FOLGA_PARA_POR = 0 // sem folga, a troca solta ja e recusada no fim
const FOLGA_PARA_TIRAR = 0.05
const VEZES_NO_TOM = 3
const TROCA_SOLTA = 0.1
/** De um lado ao outro da divisa, a diferenca de tom que basta para decidir. Com menos que isto, ha osso claro encostado, ou a
 *  tinta parou no meio da dentina */
const CONTRASTE = 50
const CONTRASTE_NA_COROA = 90 // o dente vizinho, encostado, tem o mesmo esmalte
/** ... e entao so entra o que e tao claro quanto o dente ali, encostado na tinta e, na raiz unica, sem passar muito da forma
 *  esperada (1 = divisa dela): mais longe, o claro pode ser a casca do osso */
const ENCOSTADO = 0.2
const PASSA_DA_FORMA = 1.15
/** Bem fora da raiz, quanto o osso e mais escuro que a dentina. Ate o primeiro valor, os dois tem quase o mesmo tom, que ai
 *  nao diz nada, e nada muda; do segundo em diante, a regra vale inteira. Entre eles, a folga cresce aos poucos: um clique
 *  um pouco diferente nao pode mudar muito o dente */
const OSSO_MAIS_ESCURO = [20, 40]
/** o que e mais escuro que esta parte da dentina e ar, e nao osso */
const AR = 0.25
/** da coroa (negativo) para a ponta (1), em partes do comprimento da raiz */
const PARTE_DO_TOM = [-0.4, 0.95]
const COMECO_DA_RAIZ = 0.05
/** o esmalte e mais claro que a dentina: conta quase como ela */
const ESMALTE_ACIMA = 10
function acertarPeloTom(m: Uint8Array, tons: Uint8Array, daDentina: number, sementes: Uint8Array, noTubo: Uint8Array, forma: Forma, soltos: Voxel[], c: Caixa3d, e: Mm): Uint8Array {
  const [COROA, RAIZ, RAIZ_LONGE] = [1, 2, 3]
  const parte = new Uint8Array(m.length) // 0 = nao mexe
  const pedido = new Uint8Array(m.length)
  const [CONTRA_POR, CONTRA_TIRAR] = [1, 2]
  const doOsso: number[] = []
  for (let k = 0, i = 0; k < c.cortes; k++) for (let j = 0; j < c.linhas; j++) for (let x = 0; x < c.colunas; x++, i++) {
    if (!noTubo[i] || sementes[i] === DENTRO) continue
    const p: Mm = [(c.coluna + x) * e[0], (c.linha + j) * e[1], (c.corte + k) * e[2]]
    const v = -forma.altura(p) / forma.comprimento
    if (sementes[i] === FORA) { if (v > COMECO_DA_RAIZ && v < PARTE_DO_TOM[1] && tons[i] > AR * daDentina) doOsso.push(tons[i]) }
    else if (v > PARTE_DO_TOM[0] && v < PARTE_DO_TOM[1] && !pertoDeUmPonto(soltos, forma, x, j, k, c, e)) {
      const pediu = forma.corrigida(p)
      if (pediu) pedido[i] = pediu > 0 ? CONTRA_TIRAR : CONTRA_POR
      parte[i] = v < COMECO_DA_RAIZ ? COROA : (forma.naRaiz(p)?.[0] ?? 0) > PASSA_DA_FORMA ? RAIZ_LONGE : RAIZ
    }
  }
  doOsso.sort((a, b) => a - b)
  const maisEscuro = daDentina - (doOsso[Math.floor(doOsso.length / 2)] ?? 0)
  const incerteza = Math.max(0, Math.min(1, (OSSO_MAIS_ESCURO[1] - maisEscuro) / (OSSO_MAIS_ESCURO[1] - OSSO_MAIS_ESCURO[0])))
  if (incerteza === 1) return m
  const semEsmalte = Float32Array.from(tons, (v) => Math.min(v, daDentina + ESMALTE_ACIMA))
  const semGrao = borrar(semEsmalte, c, GRAO)
  let atual = m
  for (let vez = 0; vez < VEZES_NO_TOM; vez++) {
    const [emVolta, d] = [borrar(Float32Array.from(atual), c, TINTA_EM_VOLTA), camadas(atual, c)]
    // o tom medio, em volta de cada lugar, entre 3 e 5 passos da divisa: mais perto, ela esta borrada
    const [dentro, fora] = [tomMedio(semEsmalte, d, 3, CAMADAS, c), tomMedio(semEsmalte, d, -CAMADAS, -3, c)]
    const nova = Uint8Array.from(atual)
    for (let i = 0; i < nova.length; i++) {
      if (!parte[i] || emVolta[i] === 0 || emVolta[i] === 1) continue // longe da divisa
      const aqui = dentro(i)
      if (aqui < 0) continue
      const osso = fora(i)
      const contraste = osso < 0 ? 0 : aqui - osso
      let muda = atual[i]
      if (contraste >= (parte[i] === COROA ? CONTRASTE_NA_COROA : CONTRASTE)) {
        const nota = emVolta[i] - 0.5 + Math.max(0, Math.min(1, (semGrao[i] - osso) / contraste)) - 0.5
        if (nota > FOLGA_PARA_POR + incerteza) muda = 1
        else if (nota < -FOLGA_PARA_TIRAR - incerteza) muda = 0
      } else if (parte[i] === RAIZ && emVolta[i] > ENCOSTADO + incerteza && semGrao[i] >= aqui) muda = 1
      if (muda !== atual[i] && pedido[i] !== (muda ? CONTRA_POR : CONTRA_TIRAR)) nova[i] = muda
    }
    atual = nova
  }
  // uma troca solta e o grao; so vale a que os lugares em volta tambem fazem
  const juntas = borrar(Float32Array.from(atual, (v, i) => v - m[i]), c, TINTA_EM_VOLTA)
  return atual.map((v, i) => (v !== m[i] && Math.abs(juntas[i]) < TROCA_SOLTA ? m[i] : v))
}

/** Em cada corte axial da caixa, a parte do contorno em que ha borda na imagem (null = sem dente). */
export function bordaPorCorte(m: Uint8Array, tons: Uint8Array, { colunas: nx, linhas: ny, cortes: nz }: Tamanho3d): (number | null)[] {
  const saltos = [1, -1, nx, -nx]
  return Array.from({ length: nz }, (_, k) => {
    let [faces, comBorda] = [0, 0]
    for (let y = 2; y < ny - 2; y++) for (let x = 2; x < nx - 2; x++) {
      const i = x + nx * (y + ny * k)
      if (!m[i]) continue
      for (const s of saltos) {
        if (m[i + s]) continue
        faces++
        // um voxel de cada lado da divisa: ela fica no meio da borda borrada
        if (Math.abs(tons[i - s] - tons[i + 2 * s]) > BORDA || Math.abs(tons[i] - tons[i + s]) > BORDA) comBorda++
      }
    }
    return faces > 0 ? comBorda / faces : null
  })
}

/** `apices`: os cortes deles. O fim da raiz e fino, e o grao da imagem ali passa por borda: se o trecho estimado chega perto
 *  da ponta (`perto`, em cortes), vai ate ela (RDX-228) */
function trechosEstimados(borda: (number | null)[], primeiro: number, apices: number[], perto: number): [number, number][] {
  const trechos: [number, number][] = []
  borda.forEach((parte, k) => {
    if (parte === null || parte >= PARTE_COM_BORDA) return
    const [corte, ultimo] = [primeiro + k, trechos.at(-1)]
    if (ultimo && corte - ultimo[1] <= CORTES_DE_FOLGA + 1) ultimo[1] = corte
    else trechos.push([corte, corte])
  })
  const minimo = Math.max(3, TRECHO_MINIMO * borda.filter((parte) => parte !== null).length)
  const validos = trechos.filter(([de, ate]) => ate - de + 1 >= minimo)
  if (validos.length === 0) return validos
  const pintados = borda.flatMap((parte, k) => (parte === null ? [] : [primeiro + k]))
  const [de, ate] = [pintados[0], pintados.at(-1)!]
  const [comeco, fim] = [validos[0], validos.at(-1)!]
  // ate a ponta marcada, e nao so ate onde a tinta foi: ali tambem falta raiz
  const meio = (de + ate) / 2 // com o dente deitado, os cortes nao dizem onde fica a ponta
  if (apices.every((k) => k < meio) && comeco[0] - de <= perto) comeco[0] = Math.min(de, ...apices)
  if (apices.every((k) => k > meio) && ate - fim[1] <= perto) fim[1] = Math.max(ate, ...apices)
  return validos
}

/** o indice do voxel na caixa; -1 = fora dela */
function lugarNaCaixa(p: Voxel, c: Caixa3d): number {
  const [x, y, z] = [p.coluna - c.coluna, p.linha - c.linha, p.corte - c.corte]
  return x < 0 || y < 0 || z < 0 || x >= c.colunas || y >= c.linhas || z >= c.cortes ? -1 : x + c.colunas * (y + c.linhas * z)
}

/** O ponto a mais de dentro, longe da forma esperada, viraria um pedaco solto: um caminho reto
 *  de "dentro" leva dele ao lugar mais perto do miolo da forma. Se a linha escudo, ou um ponto
 *  "fora", esta no caminho, para ali. */
function ligarAoMiolo(p: Voxel, miolo: number[], sementes: Uint8Array, pode: (i: number) => boolean, c: Caixa3d, e: Mm) {
  let [perto, passo] = [Infinity, [0, 0, 0]]
  for (const i of miolo) {
    const d = [c.coluna + (i % c.colunas) - p.coluna, c.linha + (Math.floor(i / c.colunas) % c.linhas) - p.linha, c.corte + Math.floor(i / (c.colunas * c.linhas)) - p.corte]
    const mm = Math.hypot(d[0] * e[0], d[1] * e[1], d[2] * e[2])
    if (mm < perto) [perto, passo] = [mm, d]
  }
  const total = Math.max(...passo.map(Math.abs))
  for (let n = 1; n <= total; n++) {
    const [coluna, linha, corte] = [p.coluna, p.linha, p.corte].map((v, k) => v + Math.round((passo[k] * n) / total))
    if (!pode(lugarNaCaixa({ coluna, linha, corte }, c))) return
    // tres voxels de largura: mais fino, a limpeza das pontas o apagaria
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
      const k = lugarNaCaixa({ coluna: coluna + x, linha: linha + y, corte: corte + z }, c)
      if (pode(k)) sementes[k] = DENTRO
    }
  }
}

/** ate onde se procura a borda em volta de um dos quatro lados, em partes da largura do dente ali */
const PERTO_DO_LADO = 0.3
/** o vao entre dois dentes e mais escuro que esta parte do tom da dentina; o canal, borrado, nao chega la */
const VAO = 0.65
/** o clique a ate tantos voxels da borda fica como esta */
const ERRO_NORMAL = 2
/** queda de tom, em dois voxels, que ja e a borda do dente, e nao o contato com o vizinho */
const QUEDA_DA_BORDA = 28

/** O anel da raiz em que so ha dentina, em partes da meia largura: por dentro ficam o canal, a polpa
 *  larga do dente jovem, um pino ou o material do canal; por fora, a borda */
const ANEL_DA_DENTINA = [0.55, 0.85]
/** Metal com dois tercos da largura do dente, ou mais, ocupa tambem o anel, e passava por dentina: a dentina de verdade ficava
 *  de fora (RDX-223). Miolo quase no branco e anel bem mais claro que a beira: vale o tom da beira */
const ATE_A_BEIRA = 0.95
const TOM_DE_METAL = 240
/** O tom da dentina deste dente: o do meio, no anel. Medir o miolo inteiro nao serve: o que enche o
 *  canal pode ocupar metade dele, e ser mais escuro ou mais claro que a dentina. */
function tomDaDentina(forma: Forma, tons: Uint8Array, noTubo: Uint8Array, c: Caixa3d, e: Mm): number {
  const [miolo, anel, beira]: number[][] = [[], [], []]
  // um a cada dois, nas tres direcoes: basta para medir
  for (let k = 0; k < c.cortes; k += 2) for (let j = 0; j < c.linhas; j += 2) for (let x = 0; x < c.colunas; x += 2) {
    const i = x + c.colunas * (j + c.linhas * k)
    const q = noTubo[i] ? forma.doMeio([(c.coluna + x) * e[0], (c.linha + j) * e[1], (c.corte + k) * e[2]]) : null
    if (q === null || q >= ATE_A_BEIRA) continue
    if (q < MIOLO) miolo.push(tons[i])
    else if (q >= ANEL_DA_DENTINA[1]) beira.push(tons[i])
    else if (q >= ANEL_DA_DENTINA[0]) anel.push(tons[i])
  }
  const doMeio = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0
  const [noMiolo, noAnel, naBeira] = [miolo, anel, beira].map(doMeio)
  return noMiolo >= TOM_DE_METAL && noAnel - naBeira > BORDA ? naBeira : noAnel
}

/** a ponta da coroa: procura mais longe, em partes da distancia dela aos lados */
const PERTO_DA_PONTA = 0.7
/** Os quatro lados sao um guia (RDX-206): um clique 4 voxels para dentro tirava ate um terco da
 *  raiz. Na linha que une cada par de lados, cada ponto vai para a borda da imagem que estiver
 *  perto dele. Sem borda clara (dois dentes encostados), o ponto fica onde a pessoa marcou. */
function ladosNaBorda(m: MarcasDoDente, daDentina: number, tons: Uint8Array, noTubo: Uint8Array, c: Caixa3d, e: Mm): MarcasDoDente {
  const passo = Math.min(...e)
  const naBorda = (p: Voxel, oposto: Voxel, perto = PERTO_DO_LADO): Voxel => {
    const linha: Mm = [(p.coluna - oposto.coluna) * e[0], (p.linha - oposto.linha) * e[1], (p.corte - oposto.corte) * e[2]]
    const [largura, para] = [Math.hypot(...linha), unitario(linha)]
    // tres linhas lado a lado, em esquadro com esta, e tres cortes: o grao de um voxel nao decide
    const deLado = [-para[1], para[0]]
    const tom = (t: number): number | null => {
      let soma = 0
      for (const k of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
        const i = lugarNaCaixa({ coluna: Math.round(p.coluna + (t * para[0] + k * passo * deLado[0]) / e[0]), linha: Math.round(p.linha + (t * para[1] + k * passo * deLado[1]) / e[1]), corte: Math.round(p.corte + (t * para[2]) / e[2]) + z }, c)
        if (i < 0 || !noTubo[i]) return null
        soma += tons[i]
      }
      return soma / 9
    }
    const longe = Math.ceil((perto * largura) / passo) + 1
    const perfil = Array.from({ length: 2 * longe + 1 }, (_, i) => tom((i - longe) * passo))
    let [melhor, quanto] = [0, 0]
    for (let i = 3; i < perfil.length - 1; i++) {
      const [antes, aqui, depois] = [perfil[i - 1], perfil[i], perfil[i + 1]]
      if (antes === null || aqui === null || depois === null) continue // fora da linha escudo
      const [atras, adiante] = [perfil.slice(i - 3, i), perfil.slice(i + 1, i + 4)].map((v) => v.filter((x) => x !== null))
      // Para dentro do clique, so vale se ele esta mesmo fora do dente. Se o tom volta ao da dentina
      // antes dele, e o canal, a polpa ou um pino. A nao ser que haja um vao fundo depois do
      // esmalte: ai o clique ja esta no dente vizinho
      const ateOClique = perfil.slice(i + 1, longe + 1).map((v) => v ?? 0)
      const volta = ateOClique.findIndex((v, k) => v >= daDentina - BORDA && ateOClique.slice(0, k + 1).some((x) => x < daDentina - BORDA))
      if (ateOClique.some((v) => v >= daDentina - BORDA)) {
        const temEsmalte = perfil.slice(0, i).some((v) => v !== null && v >= daDentina + BORDA)
        if (volta < 0 || !temEsmalte || Math.min(...ateOClique.slice(0, volta)) > VAO * daDentina) continue
      }
      // a borda desce abaixo do tom de dentro; do esmalte para a dentina (a do vizinho, ali) nao e borda
      const queda = Math.min(...adiante) < daDentina - QUEDA_DA_BORDA && antes - depois >= QUEDA_DA_BORDA ? antes - depois : 0
      // dois dentes encostados: o vale raso entre os dois esmaltes. Vale fundo e um vao, e a borda vem antes
      const vale = aqui >= daDentina - QUEDA_DA_BORDA && aqui <= antes && aqui <= depois ? Math.min(Math.max(...atras), Math.max(...adiante)) - aqui : 0
      // entre duas bordas parecidas, a mais perto do clique
      const conta = Math.max(queda, vale >= BORDA ? vale : 0) * (1 - Math.abs(i - longe) / (2 * longe))
      if (conta > quanto) [melhor, quanto] = [(i - longe) * passo, conta]
    }
    if (Math.abs(melhor) < ERRO_NORMAL * passo) return p // o tremor da mao a conta ja atende
    return { coluna: p.coluna + (melhor * para[0]) / e[0], linha: p.linha + (melhor * para[1]) / e[1], corte: p.corte + (melhor * para[2]) / e[2] }
  }
  // a cuspide marcada antes da ponta deixava a coroa cortada ali; para dentro, vale o clique
  const meio = (qual: 'coluna' | 'linha' | 'corte') => (m.mesial[qual] + m.distal[qual] + m.vestibular[qual] + m.lingual[qual]) / 4
  const doMeio = { coluna: meio('coluna'), linha: meio('linha'), corte: meio('corte') }
  const longeDoMeio = (p: Voxel) => Math.hypot((p.coluna - doMeio.coluna) * e[0], (p.linha - doMeio.linha) * e[1], (p.corte - doMeio.corte) * e[2])
  const naPonta = naBorda(m.coroa, doMeio, PERTO_DA_PONTA)
  const coroa = longeDoMeio(naPonta) > longeDoMeio(m.coroa) ? naPonta : m.coroa
  return { ...m, coroa, mesial: naBorda(m.mesial, m.distal), distal: naBorda(m.distal, m.mesial), vestibular: naBorda(m.vestibular, m.lingual), lingual: naBorda(m.lingual, m.vestibular) }
}

const ALTURAS_MEDIDAS = 25
/** entre que partes da meia largura esperada se procura a borda da raiz. Achada bem no limite, nao e borda */
const PROCURA_NA_RAIZ = [0.6, 2.4]
/** com borda em menos alturas que isto daquele lado, vale a forma esperada */
const PARTE_MEDIDA = 0.5
/** queda de tom que conta como borda da raiz: com raiz e osso quase iguais, o grao engana */
const QUEDA_NA_RAIZ = 20
/** alturas vizinhas tem de concordar: o que se le se afasta do meio delas menos que isto, quase sempre */
const DESACORDO = 0.2
/** So corrige o que e claramente mais largo: ate a primeira parte, vale a forma esperada; da segunda em diante, a
 *  medida. Diferenca pequena, ou raiz mais fina, a disputa na imagem ja resolve */
const MAIS_LARGA = [1.1, 1.35]
/** das alturas medidas, as da metade de perto da coroa; e quanto a ponta pode passar delas */
const PERTO_DA_COROA = 13
const MAIS_NA_PONTA = 0.1
/** sem borda, a medida vale cada vez menos: some em tantas alturas */
const ATE_SUMIR = 6
/** A borda da raiz, altura por altura e lado por lado (RDX-229). A coroa nao diz a espessura da raiz: no incisivo do
 *  teste de 29/12/2026 ela passava 40% do esperado, e o lado do palato ficava sem tinta. */
function medirRaiz(forma: Forma, daDentina: number, tons: Uint8Array, noTubo: Uint8Array, c: Caixa3d, e: Mm): Medidas | null {
  const passo = Math.min(...e)
  const tomEm = (p: Mm): number | null => {
    const i = lugarNaCaixa({ coluna: Math.round(p[0] / e[0]), linha: Math.round(p[1] / e[1]), corte: Math.round(p[2] / e[2]) }, c)
    return i < 0 || !noTubo[i] ? null : tons[i]
  }
  const doLado = (qual: keyof Medidas): (number | null)[] | null => {
    const achadas = Array.from({ length: ALTURAS_MEDIDAS }, (_, n): number | null => {
      const v = n / (ALTURAS_MEDIDAS - 1)
      const r = v > 0.05 && v < 0.93 ? forma.raioNaRaiz(qual, v) : null
      if (!r) return null
      const deLado = unitario([-r.para[1], r.para[0], 0])
      const ate = Math.ceil((PROCURA_NA_RAIZ[1] * r.raio) / passo) + 5
      // tres linhas lado a lado e tres cortes: o grao de um voxel nao decide
      const perfil = Array.from({ length: ate }, (_, t) => {
        const tres = [-1, 0, 1].flatMap((k) => [-1, 0, 1].map((z) => { const p = mais(mais(r.de, r.para, t * passo), deLado, k * passo); return tomEm([p[0], p[1], p[2] + z * e[2]]) })).filter((v) => v !== null)
        return tres.length < 5 ? null : tres.reduce((s, v) => s + v, 0) / tres.length
      })
      const meio = (de: number, n: number) => { const v = perfil.slice(de, de + n).filter((x) => x !== null); return v.length === 0 ? null : v.reduce((s, x) => s + x, 0) / v.length }
      for (let t = Math.max(3, Math.floor((PROCURA_NA_RAIZ[0] * r.raio) / passo)); t < ate - 4; t++) {
        const [dentro, fora, depois] = [meio(t - 3, 3), meio(t + 1, 3), meio(t + 3, 4)]
        if (dentro === null || fora === null) return null
        // desce para fora do dente, e nao volta: o que volta e o canal
        if (dentro < daDentina - BORDA || dentro - fora < QUEDA_NA_RAIZ || fora > daDentina - BORDA || (depois !== null && depois > daDentina - BORDA / 2)) continue
        // o lugar em que ela desce mais
        let [onde, queda] = [t, 0]
        for (let k = t - 1; k <= t + 3; k++) { const d = (perfil[k - 1] ?? 0) - (perfil[k + 1] ?? 0); if (d > queda) [onde, queda] = [k, d] }
        const parte = ((onde + 0.5) * passo) / r.raio
        return parte < PROCURA_NA_RAIZ[0] + 0.1 || parte > PROCURA_NA_RAIZ[1] - 0.1 ? null : parte
      }
      return null
    })
    const quantas = achadas.filter((v) => v !== null).length
    if (quantas < PARTE_MEDIDA * ALTURAS_MEDIDAS) return null
    // a do meio entre as vizinhas: uma altura enganada nao decide. A primeira e a coroa, que os pontos ja medem
    const lisas = achadas.map((_, n) => { if (n === 0) return 1; const v = achadas.slice(Math.max(0, n - 3), n + 4).filter((x) => x !== null).sort((x, y) => x - y); return v.length < 2 ? null : v[Math.floor(v.length / 2)] })
    const erros = achadas.flatMap((v, n) => (v === null || lisas[n] === null ? [] : [Math.abs(v - lisas[n]!)])).sort((x, y) => x - y)
    if (erros[Math.floor(erros.length * 0.75)] > DESACORDO) return null
    // Para a ponta, a raiz afina e a casca clara do osso segue ao lado dela: lida no lugar da raiz, a parte cresceria sem
    // parar. Nao passa do que se mede na metade de perto da coroa, onde a raiz e mais larga e a borda e certa
    const perto = lisas.slice(1, PERTO_DA_COROA).filter((v) => v !== null).sort((x, y) => x - y)
    if (perto.length < 2) return null
    const teto = Math.max(1, perto[Math.floor(perto.length / 2)]) + MAIS_NA_PONTA
    return lisas.map((v) => (v === null ? null : Math.min(v, teto)))
  }
  /** `oposto`: so da frente para tras, onde fica a casca. De mesial a distal, um lado maior que o outro e a raiz curva */
  const corrigir = (lisas: (number | null)[] | null, oposto: (number | null)[] | null = null): number[] => {
    const doOposto = (oposto ?? []).filter((v) => v !== null).sort((x, y) => x - y)
    // so um lado mais largo: e a casca clara do osso, encostada na raiz
    const soDesteLado = (doOposto[Math.floor(doOposto.length / 2)] ?? Infinity) < MAIS_LARGA[0]
    if (!lisas || soDesteLado) return Array<number>(ALTURAS_MEDIDAS).fill(1)
    const usadas = lisas.map((v) => {
      if (v === null) return null
      return 1 + (Math.max(1, v) - 1) * Math.max(0, Math.min(1, (v - MAIS_LARGA[0]) / (MAIS_LARGA[1] - MAIS_LARGA[0])))
    })
    return usadas.map((v, n) => {
      if (v !== null) return v
      const [antes, depois] = [usadas.findLastIndex((x, k) => k < n && x !== null), usadas.findIndex((x, k) => k > n && x !== null)]
      const deAntes = 1 + (usadas[antes]! - 1) * Math.max(0, 1 - (n - antes) / ATE_SUMIR)
      if (depois < 0) return deAntes
      const deDepois = 1 + (usadas[depois]! - 1) * Math.max(0, 1 - (depois - n) / ATE_SUMIR)
      return deAntes + ((n - antes) / (depois - antes)) * (deDepois - deAntes)
    })
  }
  const [mesial, distal, vestibular, lingual] = (['mesial', 'distal', 'vestibular', 'lingual'] as const).map(doLado)
  if (!mesial && !distal && !vestibular && !lingual) return null
  return { mesial: corrigir(mesial), distal: corrigir(distal), vestibular: corrigir(vestibular, lingual), lingual: corrigir(lingual, vestibular) }
}

/** O dente inteiro. `aoAndar` recebe de 0 a 1. */
export function calcularDente({ valores, caixa: c, exame, espacamento: e, marcas, tubo }: PedidoDente, aoAndar?: (parte: number) => void): RegiaoDoDente {
  const { colunas: nx, linhas: ny, cortes: nz } = c
  const n = nx * ny * nz
  const noTubo = tuboNaCaixa(tubo, exame, c)
  const sementes = new Uint8Array(n)
  const tons = paraTons(alisar(valores, c))
  aoAndar?.(0.15)
  const marcada = formaEsperada(marcas, e)
  if (!marcada) throw new Error('juntos') // caixaDoDente ja recusou estes pontos
  const daDentina = tomDaDentina(marcada, tons, noTubo, c, e)
  const guiados = ladosNaBorda(marcas, daDentina, tons, noTubo, c, e)
  const pelosPontos = formaEsperada(guiados, e)
  const forma = pelosPontos ? (formaEsperada(guiados, e, medirRaiz(pelosPontos, daDentina, tons, noTubo, c, e)) ?? pelosPontos) : marcada
  // um "fora" na dentina ou no esmalte, no miolo da coroa, abriria um furo de lado a lado: nao
  // entra na conta, e sai em `ignorados`
  const noDenteMesmo = (p: Voxel) => tons[lugarNaCaixa(p, c)] >= daDentina - BORDA && forma.noMioloDaCoroa([p.coluna * e[0], p.linha * e[1], p.corte * e[2]])
  const extras = (marcas.extras ?? []).filter((p) => p.dentro || !noDenteMesmo(p)).map((p) => ({ ...p, raio: forma.raioDoExtra }))
  const miolo: number[] = []
  for (let k = 0, i = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let x = 0; x < nx; x++, i++) {
    const [coluna, linha, corte] = [c.coluna + x, c.linha + j, c.corte + k]
    if (!noTubo[i]) { sementes[i] = FORA; continue }
    const daForma = forma.lado([coluna * e[0], linha * e[1], corte * e[2]])
    let lado: number = daForma
    // o ponto a mais vale mais que a forma: em volta dele o lado volta a ser disputado
    for (const p of extras) {
      const mm = Math.hypot((p.coluna - coluna) * e[0], (p.linha - linha) * e[1], (p.corte - corte) * e[2])
      if (p.coluna === coluna && p.linha === linha && p.corte === corte) lado = p.dentro ? DENTRO : FORA
      else if (mm < p.raio && lado === (p.dentro ? FORA : DENTRO)) lado = 0
    }
    sementes[i] = lado
    // sem os pontos a mais: o dente e o que se liga ao miolo da forma
    if (lado === DENTRO && daForma === DENTRO) miolo.push(i)
  }
  const deFora = new Set(extras.filter((p) => !p.dentro).map((p) => lugarNaCaixa(p, c)))
  for (const p of extras) if (p.dentro) ligarAoMiolo(p, miolo, sementes, (i) => i >= 0 && noTubo[i] === 1 && !deFora.has(i), c, e)
  aoAndar?.(0.3)
  // da dentina para o esmalte nao ha borda: os dois sao dente (RDX-215). Com a diferenca, o "fora"
  // entrava pelo contato com o vizinho e corria por dentro do esmalte ate a face da frente
  const semEsmalte = daDentina > 0 ? tons.map((v) => Math.min(v, daDentina)) : tons
  const lados = inundar(semEsmalte, c, e, sementes, (p) => aoAndar?.(0.3 + 0.5 * p))
  let mascara = solido(lados.map((v) => (v === DENTRO ? 1 : 0)), miolo, c)
  // so na coroa do dente de varias raizes, em que o contato e largo (RDX-230). Na raiz, o osso claro ao lado passaria por esmalte
  mascara = acertarNaBorda(mascara, tons, sementes, c, (tom, x, y, z) => marcas.apices.length > 1 && daDentina > 0 && tom >= daDentina - QUEDA_DA_BORDA
    && forma.altura([(c.coluna + x) * e[0], (c.linha + y) * e[1], (c.corte + z) * e[2]]) > 0)
  aoAndar?.(0.9)
  const casas = casasDaRaiz(forma, extras, c, e)
  const lisa = (m: Uint8Array) => alisarRaiz(semPontas(m, c), casas)
  mascara = lisa(mascara)
  const peloTom = acertarPeloTom(mascara, tons, daDentina, sementes, noTubo, forma, extras, c, e)
  mascara = solido(peloTom === mascara ? mascara : lisa(solido(peloTom, miolo, c)), miolo, c)
  let voxels = 0
  for (let i = 0; i < n; i++) { if (!noTubo[i]) mascara[i] = 0; voxels += mascara[i] }
  const ignorados = (marcas.extras ?? []).filter((p) => (mascara[lugarNaCaixa(p, c)] === 1) !== p.dentro)
  aoAndar?.(1)
  const apices = marcas.apices.map((p) => p.corte)
  return { caixa: c, mascara, voxels, aviso: null, ignorados, estimados: trechosEstimados(bordaPorCorte(mascara, tons, c), c.corte, apices, PERTO_DO_FIM * Math.max(...apices.map((k) => Math.abs(k - marcas.coroa.corte)))) }
}
