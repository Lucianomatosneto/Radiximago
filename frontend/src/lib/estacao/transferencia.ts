/**
 * PREDEFINICOES DO 3D (30/11/2026, Estacao de trabalho etapa 1c) - funcoes
 * puras, testaveis.
 *
 * O 3D "por volume" (volume rendering) decide, para cada valor do exame,
 * QUANTO ele aparece (opacidade, 0 = invisivel) e com QUE COR. Cada
 * predefinicao e uma regra dessas, sempre a partir de um LIMIAR em HU
 * (convertido para a escala do exame, como as janelas):
 *  - osso: abaixo do limiar some (partes moles, ar, ruido); acima, cor de osso;
 *  - dentes: o mesmo, com o limiar mais alto (esmalte e dentina, mais densos
 *    que o osso alveolar) e cor mais clara;
 *  - pele: a superficie do rosto (do ar para as partes moles);
 *  - vias aereas: o contrario - so o AR aparece (em azul). O ar de fora da
 *    cabeca tambem e ar: usar o RECORTE 3D para ficar so com as vias aereas;
 *  - MIP 3D: projecao de maxima intensidade (parecida com uma radiografia,
 *    girando em qualquer angulo), em tons de cinza.
 */
import { paraExame, type Escala } from './escala'

export type Predefinicao3d = 'osso' | 'dentes' | 'pele' | 'viasAereas' | 'mip'
export const PREDEFINICOES_3D: Predefinicao3d[] = ['osso', 'dentes', 'pele', 'viasAereas', 'mip']

export interface Transferencia {
  /** [valor do exame, opacidade 0..1] */
  opacidade: [number, number][]
  /** [valor do exame, vermelho, verde, azul] (0..1) */
  cor: [number, number, number, number][]
  /** projecao de maxima intensidade (em vez do volume com luz e sombra) */
  mip: boolean
}

/**
 * Limiar AUTOMATICO de cada predefinicao, em valores do exame.
 * `osso` = limiar do osso do proprio exame (Otsu, escala.ts); `dentes` =
 * Otsu de novo, so com o que esta acima do osso.
 */
export function limiarPadrao(p: Predefinicao3d, e: Escala, osso: number, dentes: number | null): number {
  if (p === 'dentes') return dentes ?? paraExame(e, 1200)
  if (p === 'pele') return paraExame(e, -500)
  if (p === 'viasAereas') return paraExame(e, -450)
  return osso
}

/** a regra de opacidade e cor da predefinicao, para um limiar e a faixa do exame */
export function transferencia(p: Predefinicao3d, limiar: number, faixa: [number, number]): Transferencia {
  const [baixo, alto] = faixa
  const piso = Math.min(baixo, limiar) - 1
  if (p === 'mip') {
    const l = Math.max(baixo, Math.min(limiar, alto - 1))
    return { mip: true, opacidade: [[piso, 0], [l, 0], [alto, 1]], cor: [[l, 0, 0, 0], [alto, 1, 1, 1]] }
  }
  if (p === 'viasAereas') {
    // so o ar (abaixo do limiar) aparece, mais transparente perto do limiar
    const faixaAr = Math.max(1, (limiar - baixo) * 0.25)
    return {
      mip: false,
      opacidade: [[piso, 0.35], [limiar - faixaAr, 0.3], [limiar, 0], [alto + 1, 0]],
      cor: [[baixo, 0.45, 0.75, 1], [limiar, 0.7, 0.9, 1]],
    }
  }
  const topo = Math.max(alto, limiar + 2)
  const rampa = Math.max(1, (topo - limiar) * (p === 'pele' ? 0.05 : 0.15))
  const fim = Math.max(topo, limiar + 2 * rampa)
  const cores: Record<'osso' | 'dentes' | 'pele', [number, number, number][]> = {
    osso: [[0.75, 0.62, 0.48], [0.93, 0.87, 0.76], [1, 1, 0.97]],
    dentes: [[0.85, 0.82, 0.72], [0.97, 0.95, 0.9], [1, 1, 1]],
    pele: [[0.8, 0.55, 0.45], [0.93, 0.75, 0.65], [1, 0.9, 0.85]],
  }
  const [c0, c1, c2] = cores[p]
  return {
    mip: false,
    opacidade: [[piso, 0], [limiar, 0], [limiar + rampa, p === 'pele' ? 0.9 : 0.6], [fim, p === 'pele' ? 1 : 0.9]],
    cor: [[limiar, ...c0], [limiar + rampa, ...c1], [fim, ...c2]],
  }
}

/** ---------------------------------------------------------------- recorte
 * RECORTE 3D: uma caixa dentro do volume, por eixo, em fracao (0 a 1) do
 * tamanho do volume. Fora da caixa o 3D fica invisivel (os planos nao mudam).
 */
export interface Recorte {
  x: [number, number]
  y: [number, number]
  z: [number, number]
}
export const SEM_RECORTE: Recorte = { x: [0, 1], y: [0, 1], z: [0, 1] }

/** limites validos: 0 <= min < max <= 1, com pelo menos 2% de espessura */
export function normalizarRecorte(r: Recorte): Recorte {
  const eixo = ([a, b]: [number, number]): [number, number] => {
    let lo = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0))
    let hi = Math.min(1, Math.max(0, Number.isFinite(b) ? b : 1))
    if (lo > hi) [lo, hi] = [hi, lo]
    if (hi - lo < 0.02) {
      if (hi >= 0.98) lo = hi - 0.02
      else hi = lo + 0.02
    }
    return [Math.round(lo * 1000) / 1000, Math.round(hi * 1000) / 1000]
  }
  return { x: eixo(r.x), y: eixo(r.y), z: eixo(r.z) }
}

/**
 * CAIXA ARRASTADA (Fase 2, 09/12/2026): monta o recorte a partir de dois cantos
 * JA convertidos para indice do volume (i, j, k) e das dimensoes do volume.
 * So mexe nos eixos que tem espessura real no arrasto (os dois eixos do plano
 * arrastado); o eixo perpendicular - em que os dois cantos caem quase no mesmo
 * indice - mantem o valor atual do recorte. min/max resolve o espelho (arrastar
 * em qualquer sentido). O resultado passa por normalizarRecorte (0..1, >=2%).
 */
export function caixaParaRecorte(
  a: [number, number, number],
  b: [number, number, number],
  dims: [number, number, number],
  atual: Recorte,
): Recorte {
  const eixos: (keyof Recorte)[] = ['x', 'y', 'z']
  const novo: Recorte = {
    x: [...atual.x] as [number, number],
    y: [...atual.y] as [number, number],
    z: [...atual.z] as [number, number],
  }
  for (let k = 0; k < 3; k++) {
    const d = dims[k] || 1
    const fa = a[k] / d
    const fb = b[k] / d
    const lo = Math.max(0, Math.min(fa, fb))
    const hi = Math.min(1, Math.max(fa, fb))
    if (hi - lo >= 0.03) novo[eixos[k]] = [lo, hi] // eixo do plano arrastado
  }
  return normalizarRecorte(novo)
}

/**
 * CAIXA ARRASTADA - conversao tela->recorte (Fase 2, 09/12/2026): recebe o
 * viewport do quadro (com canvasToWorld) e o volume (com dimensions e
 * worldToIndex), converte os dois cantos da tela em indice do volume e devolve
 * o recorte (caixaParaRecorte). Separado da cena para poder ser testado sem o
 * Cornerstone. Devolve null se faltar o viewport/volume ou a conversao falhar.
 */
export function caixaDaTela(
  v: { canvasToWorld?: (p: [number, number]) => number[] } | null | undefined,
  volume: { dimensions: [number, number, number]; imageData: { worldToIndex: (p: number[]) => number[] } } | null | undefined,
  x0: number, y0: number, x1: number, y1: number,
  atual: Recorte,
): Recorte | null {
  if (!v?.canvasToWorld || !volume?.imageData) return null
  try {
    const ia = volume.imageData.worldToIndex(v.canvasToWorld([x0, y0])) as [number, number, number]
    const ib = volume.imageData.worldToIndex(v.canvasToWorld([x1, y1])) as [number, number, number]
    return caixaParaRecorte(ia, ib, volume.dimensions, atual)
  } catch {
    return null
  }
}

/** RECORTE (05/12/2026, Documento Mestre 4.6): manter so a caixa ou remover a caixa */
export type ModoRecorte = 'manter' | 'remover'

export const semRecorte = (r: Recorte) =>
  r.x[0] <= 0 && r.x[1] >= 1 && r.y[0] <= 0 && r.y[1] >= 1 && r.z[0] <= 0 && r.z[1] >= 1

/**
 * Os 6 planos de corte (origem e normal, em mm do paciente) da caixa.
 * `indiceParaMundo` converte indice do voxel em mm; `direcoes` sao as
 * direcoes dos eixos do volume. A normal aponta para DENTRO da caixa (o que
 * fica do lado da normal continua visivel).
 */
export function planosDoRecorte(
  r: Recorte,
  dimensoes: [number, number, number],
  indiceParaMundo: (i: [number, number, number]) => number[],
  direcoes: { x: number[]; y: number[]; z: number[] },
): { origem: number[]; normal: number[] }[] {
  const [nx, ny, nz] = dimensoes.map((d) => Math.max(1, d - 1))
  const cx = ((r.x[0] + r.x[1]) / 2) * nx
  const cy = ((r.y[0] + r.y[1]) / 2) * ny
  const cz = ((r.z[0] + r.z[1]) / 2) * nz
  const neg = (v: number[]) => v.map((a) => -a)
  return [
    { origem: indiceParaMundo([r.x[0] * nx, cy, cz]), normal: direcoes.x },
    { origem: indiceParaMundo([r.x[1] * nx, cy, cz]), normal: neg(direcoes.x) },
    { origem: indiceParaMundo([cx, r.y[0] * ny, cz]), normal: direcoes.y },
    { origem: indiceParaMundo([cx, r.y[1] * ny, cz]), normal: neg(direcoes.y) },
    { origem: indiceParaMundo([cx, cy, r.z[0] * nz]), normal: direcoes.z },
    { origem: indiceParaMundo([cx, cy, r.z[1] * nz]), normal: neg(direcoes.z) },
  ]
}

/** ---------------------------------------------------------------- vistas
 * VISTAS RAPIDAS do 3D (camera), no sistema do paciente (LPS): a normal
 * aponta do centro para a camera.
 */
export type Vista3d = 'frente' | 'tras' | 'direita' | 'esquerda' | 'cima' | 'baixo'
export const VISTAS_3D: Vista3d[] = ['frente', 'tras', 'direita', 'esquerda', 'cima', 'baixo']
export const CAMERA_DA_VISTA: Record<Vista3d, { normal: [number, number, number]; cima: [number, number, number] }> = {
  frente: { normal: [0, -1, 0], cima: [0, 0, 1] },
  tras: { normal: [0, 1, 0], cima: [0, 0, 1] },
  direita: { normal: [-1, 0, 0], cima: [0, 0, 1] },
  esquerda: { normal: [1, 0, 0], cima: [0, 0, 1] },
  cima: { normal: [0, 0, 1], cima: [0, -1, 0] },
  baixo: { normal: [0, 0, -1], cima: [0, -1, 0] },
}
