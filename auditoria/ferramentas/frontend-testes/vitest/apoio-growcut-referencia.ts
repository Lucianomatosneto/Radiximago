// A conta das sementes como era ate 23/12/2026 (olha a caixa inteira a cada
// passada). Fica so aqui, para provar que a versao rapida da o MESMO resultado.
import type { Mascara, SementeGrowCut } from '../../../../frontend/src/lib/pinturaAlgoritmos'

export function growCutReferencia(
  cinza: Uint8Array,
  w: number,
  h: number,
  sementes: SementeGrowCut[],
  opc: { raio?: number; iteracoes?: number } = {},
): Mascara {
  const saida = new Uint8Array(w * h)
  const dentros = sementes.filter((s) => s.dentro)
  if (dentros.length === 0) return saida // sem ponto de dentro nao ha o que crescer

  const raio = Math.max(0, Math.round(opc.raio ?? 2))
  // caixa em volta das sementes + margem (quanto a regiao pode crescer alem delas)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of sementes) {
    x0 = Math.min(x0, s.x)
    y0 = Math.min(y0, s.y)
    x1 = Math.max(x1, s.x)
    y1 = Math.max(y1, s.y)
  }
  const margem = Math.max(24, Math.round(Math.max(x1 - x0, y1 - y0)))
  const cx0 = Math.max(0, Math.floor(x0 - margem))
  const cy0 = Math.max(0, Math.floor(y0 - margem))
  const cx1 = Math.min(w, Math.ceil(x1 + margem) + 1)
  const cy1 = Math.min(h, Math.ceil(y1 + margem) + 1)
  const bw = cx1 - cx0
  const bh = cy1 - cy0
  if (bw < 1 || bh < 1) return saida

  // rotulo (0 = indefinido, 1 = dentro, 2 = fora) e forca (0..1), em coords locais
  let rotulo = new Uint8Array(bw * bh)
  let forca = new Float32Array(bw * bh)
  const carimbarSemente = (s: SementeGrowCut) => {
    const r = s.dentro ? 1 : 2
    const cxx = Math.round(s.x) - cx0
    const cyy = Math.round(s.y) - cy0
    for (let j = Math.max(0, cyy - raio); j <= Math.min(bh - 1, cyy + raio); j++) {
      for (let i = Math.max(0, cxx - raio); i <= Math.min(bw - 1, cxx + raio); i++) {
        const k = j * bw + i
        rotulo[k] = r
        forca[k] = 1
      }
    }
  }
  for (const s of sementes) carimbarSemente(s)

  const iteracoes = Math.max(1, Math.min(opc.iteracoes ?? Math.round(Math.hypot(bw, bh)), 600))
  let proxRotulo = new Uint8Array(bw * bh)
  let proxForca = new Float32Array(bw * bh)
  const viz = [-1, 1, -bw, bw, -bw - 1, -bw + 1, bw - 1, bw + 1]

  for (let it = 0; it < iteracoes; it++) {
    proxRotulo.set(rotulo)
    proxForca.set(forca)
    let mudou = false
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const k = y * bw + x
        const tomK = cinza[(y + cy0) * w + (x + cx0)]
        let melhorR = rotulo[k]
        let melhorF = forca[k]
        for (let n = 0; n < 8; n++) {
          // evita atravessar a borda da caixa na horizontal
          if ((x === 0 && (n === 0 || n === 4 || n === 6)) || (x === bw - 1 && (n === 1 || n === 5 || n === 7))) continue
          const kv = k + viz[n]
          if (kv < 0 || kv >= bw * bh) continue
          if (rotulo[kv] === 0) continue
          const xv = kv % bw
          const yv = (kv / bw) | 0
          const tomV = cinza[(yv + cy0) * w + (xv + cx0)]
          const g = 1 - Math.abs(tomK - tomV) / 255
          const ataque = forca[kv] * g
          if (ataque > melhorF) {
            melhorF = ataque
            melhorR = rotulo[kv]
          }
        }
        if (melhorR !== rotulo[k] || melhorF !== forca[k]) {
          proxRotulo[k] = melhorR
          proxForca[k] = melhorF
          mudou = true
        }
      }
    }
    const tr = rotulo
    rotulo = proxRotulo
    proxRotulo = tr
    const tf = forca
    forca = proxForca
    proxForca = tf
    if (!mudou) break
  }

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (rotulo[y * bw + x] === 1) saida[(y + cy0) * w + (x + cx0)] = 1
    }
  }
  return saida
}
