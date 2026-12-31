// BOCA SINTETICA PARA O DENTE RAPIDO (RDX-177). Nenhum dado de paciente. Tres dentes
// encostados, com medidas de livro (incisivo superior, pre-molar inferior e molares de duas
// e de tres raizes), inclinados, com a raiz curva, polpa, ligamento, osso com trabeculas,
// borda borrada e grao. As formas vem de tabelas de largura por altura, e nao da formula que
// a conta usa: senao, o teste mediria a formula contra ela mesma.
import type { Tubo } from '../../../../frontend/src/lib/linhaEscudo'
import { caixaDoDente, type MarcasDoDente, type PedidoDente, type RegiaoDoDente } from '../../../../frontend/src/lib/denteRapido'
import type { Caixa3d, Tamanho3d } from '../../../../frontend/src/lib/sementes3d'

type Tabela = [altura: number, meiaLargura: number][]
interface Raiz { de: [number, number]; ate: [number, number]; md: Tabela; vl: Tabela }
interface Forma { superior: boolean; altura: number; colo: number; md: Tabela; vl: Tabela; quina: number; furca: number; raizes: Raiz[]; cuspide: [number, number]; dente?: number
  /** duas cuspides, com um sulco so entre elas; e quanto a raiz e escavada na face mesial e na distal, em partes da meia largura */
  bicuspide?: { lingualMaisBaixa: number; escavada: number } }
const FINA: Tabela = [[0, 0.5], [1, 1], [4, 1.5], [9, 2]]
/** alturas em mm a partir da ponta da raiz; `md` = mesial a distal, `vl` = vestibular a lingual */
export const FORMAS: Record<'incisivoSuperior' | 'incisivoInferior' | 'preMolarInferior' | 'molarInferior' | 'molarSuperior' | 'preMolarSuperior', Forma> = {
  incisivoSuperior: { dente: 11, superior: true, altura: 23, colo: 13, quina: 2.2, furca: 0, raizes: [], cuspide: [0, 0], md: [[0, 0.4], [1, 1], [3, 1.6], [7, 2.3], [13, 3.1], [19, 4.1], [22, 4], [23, 3.7]], vl: [[0, 0.4], [1, 1.1], [3, 1.8], [7, 2.8], [13, 3.2], [15, 3.4], [19, 2.2], [23, 0.5]] },
  // estreito de lado a lado e espesso da frente para tras: no colo, 3,5 por 5,3 mm (RDX-202)
  incisivoInferior: { dente: 41, superior: false, altura: 21.5, colo: 12.5, quina: 2.2, furca: 0, raizes: [], cuspide: [0, 0], md: [[0, 0.4], [1, 0.8], [3, 1.1], [7, 1.4], [12.5, 1.75], [19.5, 2.6], [21, 2.5], [21.5, 2.4]], vl: [[0, 0.4], [1, 1.1], [3, 1.8], [7, 2.45], [12.5, 2.65], [14.5, 3], [18, 1.9], [21.5, 0.5]] },
  preMolarInferior: { superior: false, altura: 22, colo: 14, quina: 2.2, furca: 0, raizes: [], cuspide: [0, 1.4], md: [[0, 0.4], [1, 0.9], [3, 1.4], [8, 2], [14, 2.5], [19, 3.5], [21.5, 2.6], [22, 1.5]], vl: [[0, 0.4], [1, 1.1], [3, 1.9], [8, 3], [14, 3.6], [17, 4.2], [21, 3.2], [22, 2]] },
  // duas cuspides, bem mais largo da frente para tras, e a raiz escavada nas faces mesial e distal (RDX-249, dente 15)
  preMolarSuperior: { dente: 15, superior: true, altura: 22.5, colo: 14, quina: 2.4, furca: 0, raizes: [], cuspide: [0, 2.4], bicuspide: { lingualMaisBaixa: 0.8, escavada: 0.22 }, md: [[0, 0.4], [1, 0.9], [3, 1.5], [8, 2.1], [14, 2.4], [19, 3.5], [21.5, 2.9], [22.5, 2]], vl: [[0, 0.5], [1, 1.3], [3, 2.2], [8, 3.6], [14, 4.1], [17.5, 4.6], [21, 3.9], [22.5, 2.9]] },
  molarInferior: { superior: false, altura: 20, colo: 13, quina: 2.8, furca: 9, cuspide: [-2, 2], md: [[9, 4.4], [13, 4.6], [17, 5.5], [19.5, 4.6], [20, 4]], vl: [[9, 4.2], [13, 4.5], [15.5, 5.2], [19, 4.2], [20, 3.5]], raizes: [
    { de: [-2.6, 0], ate: [-3.5, 0], md: FINA, vl: [[0, 0.6], [1, 1.4], [3, 2.4], [9, 3.9]] },
    { de: [2.6, 0], ate: [3.2, 0.4], md: FINA, vl: [[0, 0.6], [1, 1.3], [3, 2.1], [9, 3.7]] },
  ] },
  molarSuperior: { superior: true, altura: 20, colo: 12.5, quina: 2.8, furca: 8.5, cuspide: [-2, 2], md: [[8.5, 4.2], [12.5, 4.3], [17, 5.2], [19.5, 4.4], [20, 3.8]], vl: [[8.5, 4.6], [12.5, 5], [15.5, 5.6], [19, 4.6], [20, 3.8]], raizes: [
    { de: [-2.3, 2.5], ate: [-3.2, 3.2], md: FINA, vl: FINA },
    { de: [2.3, 2.5], ate: [3, 2.8], md: FINA, vl: FINA },
    { de: [0, -2.4], ate: [0, -5], md: [[0, 0.5], [1, 1.2], [4, 1.8], [8.5, 2.5]], vl: FINA },
  ] },
}
/** incisivo de adulto: a borda gasta e grossa, com a dentina a vista entre as duas faces de esmalte */
const GASTA: Tabela = [[0, 0.4], [1, 1.1], [3, 1.8], [7, 2.8], [13, 3.2], [15, 3.4], [19, 2.6], [23, 1.4]]
/** incisivo central de cima como no teste do Luciano de 29/12/2026: a raiz e mais espessa da frente para
 *  tras do que a coroa no corte dos lados, e a secao e larga na frente e estreita atras */
const CENTRAL: Pick<Forma, 'md' | 'vl'> = { md: [[0, 0.4], [1, 1], [3, 1.9], [7.2, 2.7], [11.7, 3], [17.4, 3.75], [22, 3.6], [23, 3.3]], vl: [[0, 0.4], [1, 1.3], [3, 2.6], [7.2, 3.9], [11.7, 4.05], [14, 3.9], [17.4, 2.85], [23, 1.2]] }
/** o do meio e os dois vizinhos encostados */
const DENTES_DA_BOCA = [0, -1, 1]
export type TipoDeDente = keyof typeof FORMAS
export const TIPOS = Object.keys(FORMAS).filter((t) => t !== 'preMolarSuperior') as TipoDeDente[]

const naTabela = (t: Tabela, h: number) => {
  const i = Math.max(1, t.findIndex(([a]) => a >= h))
  const [[a, x], [b, y]] = [t[i - 1], t[i]]
  return x + ((y - x) * (Math.max(a, Math.min(b, h)) - a)) / (b - a)
}
const COMUM = { ar: -1000, mole: 50, osso: 550, cortical: 1200, ligamento: 150, dentina: 1600, esmalte: 2600, polpa: 100 }
/** `parecido`: raiz e osso de tons iguais, ligamento quase apagado. `casca`: raiz encostada na casca externa, clara como ela */
const TONS = { comum: COMUM, parecido: { ...COMUM, osso: 1500, cortical: 1700, ligamento: 1350 }, casca: { ...COMUM, osso: 600, cortical: 1650, ligamento: 1300 }, fraco: { ...COMUM, mole: 350, osso: 1100, cortical: 1250, ligamento: 750, dentina: 1500, esmalte: 3100, polpa: 750 } }
export type Osso = keyof typeof TONS

/** numeros sempre iguais, para o teste nao variar */
export function sorteio(semente: number) {
  let s = semente
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s + 1) / 4294967297 }
}

export interface Boca { valores: Float32Array; certo: Uint8Array; exame: Tamanho3d; espacamento: [number, number, number]; marcas: MarcasDoDente; tubo: Tubo; voxels: number; marcar: (semente: number, erro: number) => MarcasDoDente }

/** `erro`: quantos voxels a mao erra em cada ponto. `mm`: o voxel de verdade. `pino`: o tom do metal na polpa e no
 *  canal (0 = sem pino). `espessura`: a da raiz, da frente para tras, em partes da do livro. `polpa`: a largura da camara, em partes da do dente.
 *  `cuspide`: onde fica a que a pessoa marca, em mm a partir do meio. `folga`: da linha escudo, em mm. `sulcos`: a fundura deles na face de cima, em mm.
 *  `trabeculas`: que parte do osso e de grumos claros como a dentina, de 1 a 2 mm, que apagam o ligamento onde encostam (RDX-300) */
export function boca(tipo: TipoDeDente, { osso = 'comum', grao = 100, mm = 0.3, erro = 1, inclina = [0.12, -0.15], curva = 1.2, semente = 7, pino = 0, polpa = 0.32, esmalte: tomDoEsmalte, gasta = false, triangular = false, espessura = 1, cuspide, folga: folgaMm = 1.5, sulcos = 0, trabeculas = 0 }: { osso?: Osso; grao?: number; mm?: number; erro?: number; inclina?: [number, number]; curva?: number; semente?: number; pino?: number; polpa?: number; esmalte?: number; gasta?: boolean; triangular?: boolean; espessura?: number; cuspide?: [number, number]; folga?: number; sulcos?: number; trabeculas?: number } = {}): Boca {
  const f = { ...FORMAS[tipo], ...(cuspide ? { cuspide } : {}), ...(gasta ? { vl: GASTA } : {}), ...(triangular ? CENTRAL : {}) }
  if (espessura !== 1) f.vl = f.vl.map(([h, r]) => [h, h < f.colo + 3 ? r * espessura : r])
  const T = { ...TONS[osso], esmalte: tomDoEsmalte ?? TONS[osso].esmalte }
  const exame = { colunas: Math.round(42 / mm), linhas: Math.round(26 / mm), cortes: Math.round(30 / mm) }
  const { colunas: nx, linhas: ny, cortes: nz } = exame
  const [meioX, meioY, base] = [21, 13, 4]
  const contato = 2 * Math.max(...f.md.map(([, r]) => r))
  /** o meio do dente naquela altura: inclinado, e com a raiz curva para distal */
  const eixo = (h: number) => {
    const c = h < f.colo ? curva * ((f.colo - h) / f.colo) ** 2 : 0
    return [meioX + inclina[0] * (h - f.colo) + c, meioY + inclina[1] * (h - f.colo)]
  }
  const zDe = (h: number) => (f.superior ? 30 - base - h : base + h)
  // As potencias so onde contam: a mais de 1 mm do dente, a distancia nao muda nada, e basta saber que e longe (RDX-309)
  const parteOval = (x: number, y: number, rx: number, ry: number, n: number) => {
    const u = Math.abs(x) / rx
    const v = Math.abs(y) / ry
    const r = Math.min(rx, ry)
    return (Math.max(u, v) - 1) * r > 1 ? Infinity : ((u ** n + v ** n) ** (1 / n) - 1) * r
  }
  const parte = (x: number, y: number, rx: number, ry: number, n: number) => {
    if (!triangular) return parteOval(x, y, rx, ry, n)
    // a parte mais larga fica a 70% da meia espessura, para vestibular; dali para lingual, afina ate 40%
    const u = Math.max(0, Math.min(1, (0.7 * ry - y) / (1.7 * ry)))
    return parteOval(x / (1 - 0.6 * u), y, rx, ry, n)
  }
  /** quanto a face de cima desce entre as cuspides, em mm: o sulco do meio, de mesial a distal, e os dois que o cruzam */
  const vale = (x: number, y: number) => !f.bicuspide && sulcos === 0 ? 0 : f.bicuspide ? sulcos * Math.exp(-((y / 1.1) ** 2)) + (y < 0 ? f.bicuspide.lingualMaisBaixa * Math.min(1, -y / 1.5) : 0) : sulcos * Math.max(Math.exp(-((y / 1.1) ** 2)), 0.8 * Math.exp(-(((Math.abs(x) - 1.4) / 0.8) ** 2)))
  /** as meias larguras numa altura: as mesmas para o corte inteiro */
  const larguras = (h: number) => ({ md: naTabela(f.md, h), vl: naTabela(f.vl, h), raizes: f.raizes.map((r) => ({ r, md: naTabela(r.md, h), vl: naTabela(r.vl, h) })) })
  /** distancia aproximada a superficie, em mm (negativa = dentro; Infinity = longe), no ponto (x, y) a partir do meio do dente */
  const superficie = (x: number, y: number, h: number, l: ReturnType<typeof larguras>) => {
    if (h < 0 || h > f.altura - vale(x, y)) return Infinity
    let d = h >= f.furca ? parte(x, y, l.md * (f.bicuspide && h < f.colo ? 1 - f.bicuspide.escavada * Math.exp(-((y / (0.35 * l.vl)) ** 2)) * Math.min(1, h / 3) : 1), l.vl, f.quina) : Infinity
    for (const { r, md, vl } of h > f.furca + 0.5 ? [] : l.raizes) {
      const u = h / f.furca
      d = Math.min(d, parte(x - r.ate[0] - u * (r.de[0] - r.ate[0]), y - r.ate[1] - u * (r.de[1] - r.ate[1]), md, vl, 2.1))
    }
    return d
  }
  const canais: [number, number][] = f.raizes.length > 0 ? f.raizes.map((r) => r.ate) : [[0, 0]]
  const fundo = Math.max(...f.vl.map(([, r]) => r))
  const casca = osso === 'casca' ? naTabela(f.vl, f.colo - 4) - 0.2 : fundo + 1

  // campo sorteado, uma celula a cada 1,3 mm, com passagem suave entre elas
  const daCelula = (a: number, b: number, c: number) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + semente * 53.3) * 43758.5453; return v - Math.floor(v) }
  const grumo = (x: number, y: number, z: number) => {
    const [a, b, c] = [x / 1.3, y / 1.3, z / 1.3]
    const [i, j, k] = [Math.floor(a), Math.floor(b), Math.floor(c)]
    const suave = (t: number) => t * t * (3 - 2 * t)
    const [u, v, w] = [suave(a - i), suave(b - j), suave(c - k)]
    let soma = 0
    for (const di of [0, 1]) for (const dj of [0, 1]) for (const dk of [0, 1]) soma += (di ? u : 1 - u) * (dj ? v : 1 - v) * (dk ? w : 1 - w) * daCelula(i + di, j + dj, k + dk)
    return soma
  }
  const valores = new Float32Array(nx * ny * nz)
  const certo = new Uint8Array(valores.length)
  let voxels = 0
  for (let k = 0; k < nz; k++) {
    const h = f.superior ? 30 - base - k * mm : k * mm - base
    const [cx, cy] = eixo(h)
    const l = larguras(h)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = i * mm - cx
      const y = j * mm - cy
      const p = i + nx * (j + ny * k)
      const longe = Math.abs(y)
      let tom = h > f.colo - 1.5 ? (longe < fundo + 2.5 && h < f.colo + 1 ? T.mole : T.ar)
        : y > casca + 1.6 || y < -fundo - 2.6 ? (longe < fundo + 5 ? T.mole : T.ar) : y > casca || y < -fundo - 1 ? T.cortical : T.osso
      let d = Infinity
      let qual = 0
      for (const q of DENTES_DA_BOCA) { const e = superficie(x - q * contato, y, h, l); if (e < d) { d = e; qual = q } }
      const xd = x - qual * contato
      if (d <= 0) {
        if (qual === 0) { certo[p] = 1; voxels++ }
        const camara = h > f.furca + 1 && h > f.colo - 4 && h < f.colo + 3 && Math.hypot(xd / (l.md * polpa), y / (l.vl * polpa)) < 1
        const u = f.furca > 0 ? Math.min(1, h / f.furca) : 0
        const canal = h > 1 && h < Math.max(f.furca + 1.5, f.colo - 3) && canais.some(([a, b], q) => {
          const r = f.raizes[q]
          return Math.hypot(xd - (r ? a + u * (r.de[0] - a) : 0), y - (r ? b + u * (r.de[1] - b) : 0)) < 0.4
        })
        const esmalte = Math.min(gasta ? 0.9 : 1.2, 0.3 * (h - f.colo))
        tom = camara || canal ? (pino || T.polpa) : h > f.colo && (d > -esmalte || (!gasta && h > f.altura - 1.8)) ? T.esmalte : T.dentina
      } else {
        if (d < (osso === 'fraco' ? 0.5 : 0.3) && h < f.colo - 1.5) tom = T.ligamento
        if (tom === T.osso || tom === T.ligamento) tom += 220 * Math.sin(i * mm * 2.1 + k * mm * 0.7) * Math.sin(j * mm * 2.3 - i * mm * 0.5) * Math.sin(k * mm * 1.9 + j * mm * 0.6)
      }
      if (trabeculas > 0 && d > 0 && (tom < T.dentina) && h < f.colo - 1.5 && y <= casca + 1.6 && y >= -fundo - 2.6 && grumo(i * mm, j * mm, k * mm) > 1 - trabeculas) tom = T.dentina
      valores[p] = tom
    }
  }
  let de = valores
  for (const [passo, total] of [[1, nx], [nx, ny], [nx * ny, nz]]) {
    const para = new Float32Array(de.length)
    for (let i = 0, lugar = 0; i < de.length; lugar = lugar === total - 1 ? 0 : lugar + 1) {
      const [antes, depois] = [lugar > 0 ? passo : 0, lugar < total - 1 ? passo : 0]
      for (const ate = i + passo; i < ate; i++) para[i] = (2 * de[i] + de[i - antes] + de[i + depois]) / 4
    }
    de = para
  }
  const um = sorteio(semente)
  for (let i = 0; i < de.length; i++) de[i] += grao * Math.sqrt(-2 * Math.log(um())) * Math.cos(2 * Math.PI * um())

  const largo = (t: Tabela) => t.reduce((a, b) => (b[1] > a[1] ? b : a))
  const [[hm, rm], [hv, rv]] = [largo(f.md), largo(f.vl)]
  /** os 6 pontos, com o tremor de outra mao no mesmo exame */
  const marcar = (daMao: number, erro: number): MarcasDoDente => {
    const mao = sorteio(daMao)
    const marca = (x: number, y: number, h: number) => {
      const [cx, cy] = eixo(h)
      const treme = () => Math.round((2 * mao() - 1) * erro)
      return { coluna: Math.round((cx + x) / mm) + treme(), linha: Math.round((cy + y) / mm) + treme(), corte: Math.round(zDe(h) / mm) + treme() }
    }
    return {
      ...(f.dente ? { dente: f.dente } : {}), coroa: marca(...f.cuspide, f.altura - mm), apices: f.raizes.length > 0 ? f.raizes.map((r) => marca(...r.ate, mm)) : [marca(0, 0, mm)],
      mesial: marca(-rm, 0, hm), distal: marca(rm, 0, hm), vestibular: marca(0, rv, hv), lingual: marca(0, -rv, hv),
    }
  }
  // a linha escudo, folgada: 1,5 mm alem da sombra do dente no axial, e 2 mm alem das pontas
  let [x0, x1, y0, y1, z0, z1] = [nx, 0, ny, 0, nz, 0]
  for (let i = 0; i < certo.length; i++) {
    if (!certo[i]) continue
    const [x, y, z] = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z)
  }
  const folga = folgaMm / mm
  const canto = (v: number) => Math.sign(v) * Math.sqrt(Math.abs(v))
  const tubo: Tubo = {
    pontos: Array.from({ length: 48 }, (_, i): [number, number] => {
      const a = (i * Math.PI) / 24
      return [((x0 + x1 + 1) / 2 + ((x1 - x0) / 2 + folga) * canto(Math.cos(a))) / nx, ((y0 + y1 + 1) / 2 + ((y1 - y0) / 2 + folga) * canto(Math.sin(a))) / ny]
    }),
    corte_inicial: Math.max(0, z0 - Math.round(2 / mm)), corte_final: Math.min(nz - 1, z1 + Math.round(2 / mm)), cortes: nz, linhas: ny, colunas: nx,
  }
  return { valores: de, certo, exame, espacamento: [mm, mm, mm], marcas: marcar(semente + 100, erro), tubo, voxels, marcar }
}

/** Os quatro lados num corte axial so, como a tela conduz e como o Luciano marcou em 28/12/2026
 *  (RDX-199): cada um no extremo do dente naquele corte, `alem` cortes adiante do mesial. */
export function ladosNoMesmoCorte(b: Boca, m: MarcasDoDente, alem = 0, naLargura = false): MarcasDoDente {
  const { colunas: nx, linhas: ny } = b.exame
  const corte = m.mesial.corte + alem
  let [x0, x1, y0, y1] = [nx, 0, ny, 0]
  for (let i = 0; i < nx * ny; i++) {
    if (!b.certo[corte * nx * ny + i]) continue
    const [x, y] = [i % nx, Math.floor(i / nx)]
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  }
  const cx = Math.round((x0 + x1) / 2)
  // a altura em que o dente e mais largo: num corte triangular, perto da face da frente
  const nas = (x: number) => [...Array(ny).keys()].filter((y) => b.certo[corte * nx * ny + y * nx + x])
  const doLado = [...nas(x0), ...nas(x1)]
  const cy = naLargura ? Math.round(doLado.reduce((s, y) => s + y, 0) / doLado.length) : Math.round((y0 + y1) / 2)
  return { ...m, mesial: { coluna: x0, linha: cy, corte }, distal: { coluna: x1, linha: cy, corte }, vestibular: { coluna: cx, linha: y1, corte }, lingual: { coluna: cx, linha: y0, corte } }
}

export type Exame = Pick<Boca, 'valores' | 'certo' | 'exame' | 'espacamento' | 'marcas' | 'tubo'>
export const copiar = <T extends Float32Array | Uint8Array>(de: T, para: T, exame: Tamanho3d, c: Caixa3d): T => {
  let i = 0
  for (let z = 0; z < c.cortes; z++) for (let y = 0; y < c.linhas; y++) for (let x = 0; x < c.colunas; x++) para[i++] = de[x + c.coluna + exame.colunas * (y + c.linha + exame.linhas * (z + c.corte))]
  return para
}
export function pedidoDe(b: Exame, marcas = b.marcas, tubo = b.tubo): PedidoDente {
  const caixa = caixaDoDente(marcas, tubo, b.exame, b.espacamento)
  if (typeof caixa === 'string') throw new Error(caixa)
  return { valores: copiar(b.valores, new Float32Array(caixa.colunas * caixa.linhas * caixa.cortes), b.exame, caixa), caixa, exame: b.exame, espacamento: b.espacamento, marcas, tubo }
}
/** coincidencia com o gabarito do exame inteiro, e nao so da caixa */
export function dice(b: Exame, r: RegiaoDoDente) {
  const certo = copiar(b.certo, new Uint8Array(r.mascara.length), b.exame, r.caixa)
  const comum = certo.reduce((s, v, i) => s + (v & r.mascara[i]), 0)
  return (2 * comum) / (b.certo.reduce((s, v) => s + v, 0) + r.voxels)
}
/** naquele corte: quanto do dente foi pintado, e quanto sobrou, em partes da area certa */
export const noCorte = (b: Boca, r: RegiaoDoDente, corte: number) => {
  const n = r.caixa.colunas * r.caixa.linhas
  const certo = copiar(b.certo, new Uint8Array(r.mascara.length), b.exame, r.caixa)
  let [area, dentro, sobra] = [0, 0, 0]
  for (let i = (corte - r.caixa.corte) * n; i < (corte - r.caixa.corte + 1) * n; i++) {
    area += certo[i]; dentro += certo[i] & r.mascara[i]; sobra += r.mascara[i] & (1 - certo[i])
  }
  return { pintado: dentro / area, sobra: sobra / area }
}
/** naquele corte: quanto do quarto mesial do dente foi pintado (mesial = colunas menores, como em `boca`) */
export const quartoMesial = (b: Boca, r: RegiaoDoDente, corte: number) => {
  const { colunas: nx, linhas: ny } = r.caixa
  const inicio = (corte - r.caixa.corte) * nx * ny
  const doDente = copiar(b.certo, new Uint8Array(r.mascara.length), b.exame, r.caixa).subarray(inicio, inicio + nx * ny)
  const nele = [...doDente.keys()].filter((i) => doDente[i])
  const colunas = nele.map((i) => i % nx)
  const [x0, x1] = [Math.min(...colunas), Math.max(...colunas)]
  const doLado = nele.filter((i) => i % nx < x0 + (x1 - x0) / 4)
  return doLado.filter((i) => r.mascara[inicio + i]).length / doLado.length
}
/** raio da divisa em cada corte e angulo, a partir do meio do gabarito */
function raios(m: Uint8Array, meio: ([number, number] | null)[], c: Tamanho3d) {
  return meio.map((o, k) => !o ? null : Array.from({ length: 48 }, (_, a) => { const [dx, dy] = [Math.cos(a * Math.PI / 24), Math.sin(a * Math.PI / 24)]; let u = 0
    for (let r = 0; r < 40; r += 0.25) { const x = Math.round(o[0] + r * dx), y = Math.round(o[1] + r * dy); if (x >= 0 && y >= 0 && x < c.colunas && y < c.linhas && m[x + c.colunas * (y + c.linhas * k)]) u = r } return u }))
}
/** RMS, em pontos, do que a divisa sobe e desce em volta da media dos vizinhos (7 cortes x 7 angulos), fora o que o gabarito faz */
export function aspereza(b: Exame, r: RegiaoDoDente) {
  const [m, c] = [r.mascara, r.caixa]
  const certo = copiar(b.certo, new Uint8Array(m.length), b.exame, c)
  const n = c.colunas * c.linhas
  const meio = Array.from({ length: c.cortes }, (_, k) => { let [x, y, t] = [0, 0, 0]; for (let i = 0; i < n; i++) if (certo[k * n + i]) { x += i % c.colunas; y += Math.floor(i / c.colunas); t++ } return t > 30 ? [x / t, y / t] as [number, number] : null })
  const [daTinta, doGabarito] = [raios(m, meio, c), raios(certo, meio, c)]
  const e = daTinta.map((l, k) => l && l.map((raio, q) => raio - doGabarito[k]![q]))
  let [s, t] = [0, 0]
  for (let k = 3; k < c.cortes - 3; k++) { if (![-3, -2, -1, 0, 1, 2, 3].every((d) => e[k + d])) continue
    for (let q = 0; q < 48; q++) { let v = 0; for (let d = -3; d <= 3; d++) for (let g = -3; g <= 3; g++) v += e[k + d]![(q + g + 48) % 48]; s += (e[k]![q] - v / 49) ** 2; t++ } }
  return Math.sqrt(s / t)
}
