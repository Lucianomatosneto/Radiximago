/**
 * PLANEJAMENTO EDUCACIONAL: IMPLANTE VIRTUAL E CANAL MANDIBULAR
 * (05/12/2026, Onda 3 itens 5 e 7 do plano da Estacao) - funcoes puras.
 *
 * - O CANAL e uma linha de pontos (mm) clicados nos cortes.
 * - O IMPLANTE e um cilindro: centro no cruzamento das linhas, eixo na
 *   vertical da tela do quadro escolhido, com diametro e comprimento de uma
 *   lista generica (nenhuma marca comercial).
 * - A FOLGA e a menor distancia da superficie do cilindro ao canal; abaixo da
 *   margem (padrao 2 mm) a tela avisa.
 *
 * USO EDUCACIONAL, NAO VALIDADO PARA PLANEJAMENTO CLINICO: serve para treinar
 * o raciocinio (medidas a partir do DICOM, sem conferencia de aparelho).
 * Testado em vitest/estacao-implante.test.ts.
 */
export type Vetor = number[]

export const DIAMETROS_MM = [3.3, 3.75, 4.1, 4.5, 5.0] as const
export const COMPRIMENTOS_MM = [6, 8, 10, 11.5, 13, 15] as const
export const MARGEM_PADRAO_MM = 2

export interface Implante {
  centro: Vetor
  /** direcao do eixo, da plataforma (topo) para o apice */
  eixo: Vetor
  diametroMm: number
  comprimentoMm: number
}

const sub = (a: Vetor, b: Vetor) => a.map((v, i) => v - (b[i] ?? 0))
const soma = (a: Vetor, b: Vetor) => a.map((v, i) => v + (b[i] ?? 0))
const mult = (a: Vetor, k: number) => a.map((v) => v * k)
const prod = (a: Vetor, b: Vetor) => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0)
export const norma = (a: Vetor) => Math.sqrt(prod(a, a))
export const unitario = (a: Vetor) => {
  const n = norma(a)
  return n > 0 ? mult(a, 1 / n) : a
}
export const vetorial = (a: Vetor, b: Vetor): Vetor => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** plataforma (topo) e apice do implante */
export function pontasDoImplante(imp: Implante): { topo: Vetor; apice: Vetor } {
  const e = unitario(imp.eixo)
  const meio = imp.comprimentoMm / 2
  return { topo: soma(imp.centro, mult(e, -meio)), apice: soma(imp.centro, mult(e, meio)) }
}

/** menor distancia entre dois segmentos 3D (e os pontos mais proximos) */
export function distanciaEntreSegmentos(p1: Vetor, q1: Vetor, p2: Vetor, q2: Vetor): { distancia: number; noPrimeiro: Vetor; noSegundo: Vetor } {
  const d1 = sub(q1, p1)
  const d2 = sub(q2, p2)
  const r = sub(p1, p2)
  const a = prod(d1, d1)
  const e = prod(d2, d2)
  const f = prod(d2, r)
  let s: number
  let t: number
  const limitar = (x: number) => Math.min(1, Math.max(0, x))
  if (a <= 1e-12 && e <= 1e-12) {
    s = 0
    t = 0
  } else if (a <= 1e-12) {
    s = 0
    t = limitar(f / e)
  } else {
    const c = prod(d1, r)
    if (e <= 1e-12) {
      t = 0
      s = limitar(-c / a)
    } else {
      const b = prod(d1, d2)
      const den = a * e - b * b
      s = den > 1e-12 ? limitar((b * f - c * e) / den) : 0
      t = (b * s + f) / e
      if (t < 0) {
        t = 0
        s = limitar(-c / a)
      } else if (t > 1) {
        t = 1
        s = limitar((b - c) / a)
      }
    }
  }
  const noPrimeiro = soma(p1, mult(d1, s))
  const noSegundo = soma(p2, mult(d2, t))
  return { distancia: norma(sub(noPrimeiro, noSegundo)), noPrimeiro, noSegundo }
}

/** distancia de um ponto a SUPERFICIE de um cilindro de pontas retas
 *  (negativa = dentro do cilindro) */
export function distanciaAoCilindro(ponto: Vetor, imp: Implante): number {
  const { topo } = pontasDoImplante(imp)
  const e = unitario(imp.eixo)
  const raio = imp.diametroMm / 2
  const rel = sub(ponto, topo)
  const t = prod(rel, e)
  const radial = norma(sub(rel, mult(e, t)))
  if (t >= 0 && t <= imp.comprimentoMm) {
    const ate = Math.min(t, imp.comprimentoMm - t)
    return radial <= raio ? -Math.min(raio - radial, ate) : radial - raio
  }
  const axial = t < 0 ? -t : t - imp.comprimentoMm
  return radial <= raio ? axial : Math.hypot(axial, radial - raio)
}

/** folga = menor distancia do canal a SUPERFICIE do implante (negativa =
 *  invade). O canal e percorrido a cada 0,1 mm entre os pontos clicados. */
export function folgaAoCanal(imp: Implante, canal: Vetor[]): { folgaMm: number; pontoCanal: Vetor } | null {
  if (!canal.length) return null
  const amostras: Vetor[] = [canal[0]]
  for (let i = 1; i < canal.length; i++) {
    const a = canal[i - 1]
    const d = sub(canal[i], a)
    const passos = Math.max(1, Math.ceil(norma(d) / 0.1))
    for (let k = 1; k <= passos; k++) amostras.push(soma(a, mult(d, k / passos)))
  }
  let melhor: { folgaMm: number; pontoCanal: Vetor } | null = null
  for (const p of amostras) {
    const folga = distanciaAoCilindro(p, imp)
    if (!melhor || folga < melhor.folgaMm) melhor = { folgaMm: folga, pontoCanal: p }
  }
  return melhor ? { ...melhor, folgaMm: Math.round(melhor.folgaMm * 10) / 10 } : null
}

/** como desenhar o implante num quadro de plano (normal do plano):
 *  - 'circulo' se o eixo e quase perpendicular ao plano (aparece "de topo");
 *  - 'retangulo' com os 4 cantos em mm, senao. */
export function formaNoPlano(imp: Implante, normalPlano: Vetor):
  | { tipo: 'circulo'; centro: Vetor; borda: Vetor }
  | { tipo: 'retangulo'; cantos: Vetor[]; topo: Vetor; apice: Vetor } {
  const e = unitario(imp.eixo)
  const n = unitario(normalPlano)
  const raio = imp.diametroMm / 2
  if (Math.abs(prod(e, n)) > 0.85) {
    // um vetor qualquer no plano, perpendicular a normal
    const auxiliar = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
    const u = unitario(vetorial(n, auxiliar))
    return { tipo: 'circulo', centro: imp.centro, borda: soma(imp.centro, mult(u, raio)) }
  }
  const { topo, apice } = pontasDoImplante(imp)
  const w = mult(unitario(vetorial(e, n)), raio)
  return { tipo: 'retangulo', cantos: [soma(topo, w), soma(apice, w), sub(apice, w), sub(topo, w)], topo, apice }
}

/** distancia (mm) de um ponto ao plano do corte (para apagar o que esta longe) */
export function distanciaAoPlano(ponto: Vetor, normalPlano: Vetor, pontoDoPlano: Vetor): number {
  return Math.abs(prod(sub(ponto, pontoDoPlano), unitario(normalPlano)))
}
