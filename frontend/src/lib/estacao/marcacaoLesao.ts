// MARCACAO DA LESAO DO EXERCICIO (Fase B, 08/12/2026).
//
// Matematica PURA do desenho da lesao sobre um corte, separada do Cornerstone
// para poder ser testada sem o visualizador. O mesmo calculo serve para a
// previa do curador (enquanto marca) e para a revelacao do aluno (no fim).
//
// Modelo (coordenadas em mm, espaco do volume):
//  - alvo: centro da forma (ou a PONTA, na seta);
//  - forma: circulo | oval | seta;
//  - raio_mm (e raio_b_mm no oval): tamanho no plano;
//  - normal: eixo dos cortes (a "rolagem"); cima: orientacao do oval;
//  - metodo "centro": so aparece perto do corte do alvo (uma folga de poucos mm);
//  - metodo "inicio_fim": aparece do primeiro ao ultimo corte marcados.
// A ligacao entre os cortes e SEMPRE a normal do plano (o eixo da rolagem).

export type FormaLesao = 'circulo' | 'oval' | 'seta'
export type MetodoLesao = 'centro' | 'inicio_fim'

export interface MarcacaoLesao {
  forma: FormaLesao
  metodo: MetodoLesao
  alvo: number[]
  raio_mm: number
  raio_b_mm?: number
  normal: number[]
  cima?: number[]
  seta_cauda?: number[]
  corte_inicio?: number[]
  corte_fim?: number[]
}

/** o que desenhar no quadro (pixels do quadro); null = nao aparece neste corte */
export interface DesenhoLesao {
  tipo: 'circulo' | 'elipse' | 'seta'
  cx: number
  cy: number
  rx: number
  ry: number
  anguloGraus: number
  cauda?: [number, number]
}

export const FOLGA_CENTRO_MM = 3
export const FOLGA_FAIXA_MM = 1

const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
function unit(a: number[]): number[] {
  const n = Math.hypot(a[0], a[1], a[2])
  return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0]
}

/** quanto o corte (centro do quadro) dista do alvo ao longo da normal (mm) */
function aoLongo(m: MarcacaoLesao, centroDoCorte: number[]): number {
  return dot(sub(centroDoCorte, m.alvo), unit(m.normal))
}

/** a lesao aparece neste corte? */
export function noCorte(m: MarcacaoLesao, centroDoCorte: number[]): boolean {
  const ao = aoLongo(m, centroDoCorte)
  if (m.metodo === 'inicio_fim' && m.corte_inicio && m.corte_fim) {
    const n = unit(m.normal)
    const ai = dot(sub(m.corte_inicio, m.alvo), n)
    const af = dot(sub(m.corte_fim, m.alvo), n)
    return Math.min(ai, af) - FOLGA_FAIXA_MM <= ao && ao <= Math.max(ai, af) + FOLGA_FAIXA_MM
  }
  return Math.abs(ao) <= FOLGA_CENTRO_MM
}

/**
 * O desenho da lesao neste quadro, ou null se ela nao aparece neste corte.
 * `naTela(mundo)` projeta um ponto do mundo nos pixels do quadro (o motor da
 * Estacao faz isso com worldToCanvas). Os raios em pixels saem projetando um
 * ponto a `raio_mm` do centro na direcao do plano - assim o tamanho acompanha
 * o zoom do quadro automaticamente.
 */
export function desenhoNoQuadro(
  m: MarcacaoLesao,
  centroDoCorte: number[],
  naTela: (mundo: number[]) => [number, number] | null,
): DesenhoLesao | null {
  if (!noCorte(m, centroDoCorte)) return null
  const centro = naTela(m.alvo)
  if (!centro) return null
  const [cx, cy] = centro

  if (m.forma === 'seta') {
    const cauda = m.seta_cauda ? naTela(m.seta_cauda) : null
    return { tipo: 'seta', cx, cy, rx: 0, ry: 0, anguloGraus: 0, cauda: cauda ?? undefined }
  }

  const n = unit(m.normal)
  const cima = unit(m.cima ?? [0, 1, 0])
  const direita = unit(cross(n, cima))
  const rbMm = m.forma === 'oval' ? (m.raio_b_mm ?? m.raio_mm) : m.raio_mm
  const pDir = naTela(m.alvo.map((c, i) => c + m.raio_mm * direita[i]))
  const pCima = naTela(m.alvo.map((c, i) => c + rbMm * cima[i]))
  if (!pDir || !pCima) return null
  const rx = Math.hypot(pDir[0] - cx, pDir[1] - cy)
  const ry = Math.hypot(pCima[0] - cx, pCima[1] - cy)
  const anguloGraus = (Math.atan2(pDir[1] - cy, pDir[0] - cx) * 180) / Math.PI
  return { tipo: m.forma === 'oval' ? 'elipse' : 'circulo', cx, cy, rx, ry, anguloGraus }
}
