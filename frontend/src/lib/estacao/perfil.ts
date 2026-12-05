/**
 * PERFIL DE DENSIDADE (05/12/2026, Onda 3, item 6) - funcoes puras.
 * Recebe os valores (HU) ao longo de uma medida de distancia e resume:
 * menor, maior e media, e os TRECHOS acima de um limiar (ex.: osso), com o
 * comprimento de cada um em mm. Uso EDUCACIONAL: na tomografia de feixe
 * conico os HU sao aproximados e variam entre aparelhos.
 * Testado em vitest/estacao-perfil.test.ts.
 */
export interface PontoPerfil { mm: number; hu: number }

export interface ResumoPerfil {
  menor: number
  maior: number
  media: number
  trechos: { de: number; ate: number; mm: number }[]
  totalAcimaMm: number
}

export function resumoDoPerfil(pontos: PontoPerfil[], limiarHu: number): ResumoPerfil | null {
  if (pontos.length < 2) return null
  const valores = pontos.map((p) => p.hu)
  const trechos: { de: number; ate: number; mm: number }[] = []
  let inicio: number | null = null
  pontos.forEach((p, i) => {
    const acima = p.hu >= limiarHu
    if (acima && inicio === null) inicio = p.mm
    const ultimo = i === pontos.length - 1
    if (inicio !== null && (!acima || ultimo)) {
      const fim = acima && ultimo ? p.mm : pontos[i - 1].mm
      trechos.push({ de: inicio, ate: fim, mm: Math.round((fim - inicio) * 10) / 10 })
      inicio = null
    }
  })
  return {
    menor: Math.min(...valores),
    maior: Math.max(...valores),
    media: Math.round(valores.reduce((s, v) => s + v, 0) / valores.length),
    trechos,
    totalAcimaMm: Math.round(trechos.reduce((s, t) => s + t.mm, 0) * 10) / 10,
  }
}

/** pontos do grafico (SVG): x = mm, y = HU (para cima = mais denso) */
export function caminhoDoPerfil(pontos: PontoPerfil[], largura: number, altura: number, huMin: number, huMax: number): string {
  if (pontos.length < 2) return ''
  const total = pontos[pontos.length - 1].mm || 1
  const faixa = huMax - huMin || 1
  return pontos
    .map((p, i) => {
      const x = (p.mm / total) * largura
      const y = altura - ((Math.min(huMax, Math.max(huMin, p.hu)) - huMin) / faixa) * altura
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}
