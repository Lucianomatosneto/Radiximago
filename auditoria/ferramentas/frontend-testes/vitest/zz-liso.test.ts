import { it } from 'vitest'
import { appendFileSync } from 'node:fs'
import { calcularDente } from '../../../../frontend/src/lib/denteRapido'
import { boca, copiar, dice, ladosNoMesmoCorte, pedidoDe, type TipoDeDente } from './apoio-dentes-rapidos'
type T = { colunas: number; linhas: number; cortes: number }
/** raio da divisa em cada corte e angulo, a partir do meio do gabarito */
function raios(m: Uint8Array, meio: ([number, number] | null)[], c: T) {
  return meio.map((o, k) => !o ? null : Array.from({ length: 48 }, (_, a) => { const [dx, dy] = [Math.cos(a * Math.PI / 24), Math.sin(a * Math.PI / 24)]; let u = 0
    for (let r = 0; r < 40; r += 0.25) { const x = Math.round(o[0] + r * dx), y = Math.round(o[1] + r * dy); if (x >= 0 && y >= 0 && x < c.colunas && y < c.linhas && m[x + c.colunas * (y + c.linhas * k)]) u = r } return u }))
}
/** RMS, em pontos, do que a divisa sobe e desce em volta da media dos vizinhos (5 cortes x 5 angulos), fora o que o gabarito faz */
export function aspereza(m: Uint8Array, certo: Uint8Array, c: T) {
  const n = c.colunas * c.linhas
  const meio = Array.from({ length: c.cortes }, (_, k) => { let [x, y, t] = [0, 0, 0]; for (let i = 0; i < n; i++) if (certo[k * n + i]) { x += i % c.colunas; y += Math.floor(i / c.colunas); t++ } return t > 30 ? [x / t, y / t] as [number, number] : null })
  const [a, b] = [raios(m, meio, c), raios(certo, meio, c)]
  const e = a.map((l, k) => l && l.map((r, q) => r - b[k]![q]))
  let [s, t] = [0, 0]
  for (let k = 3; k < c.cortes - 3; k++) { if (![-3, -2, -1, 0, 1, 2, 3].every((d) => e[k + d])) continue
    for (let q = 0; q < 48; q++) { let v = 0; for (let d = -3; d <= 3; d++) for (let g = -3; g <= 3; g++) v += e[k + d]![(q + g + 48) % 48]; s += (e[k]![q] - v / 49) ** 2; t++ } }
  return Math.sqrt(s / t)
}
/** alisa n vezes (1-2-1 em cada direcao) e corta no meio */
export function lisa(m: Uint8Array, c: T, vezes: number) {
  let de = Float32Array.from(m)
  for (let v = 0; v < vezes; v++) for (const [passo, total] of [[1, c.colunas], [c.colunas, c.linhas], [c.colunas * c.linhas, c.cortes]]) { const p = new Float32Array(de.length); for (let i = 0; i < de.length; i++) { const l = Math.floor(i / passo) % total; p[i] = (2 * de[i] + de[l ? i - passo : i] + de[l < total - 1 ? i + passo : i]) / 4 } de = p }
  return Uint8Array.from(de, (x) => (x >= 0.5 ? 1 : 0))
}
it('liso', () => {
const lista: [TipoDeDente, object][] = []
  for (const tipo of ['preMolarSuperior', 'incisivoSuperior', 'molarInferior'] as const) for (const osso of ['comum', 'fraco'] as const) for (const trabeculas of [0.35, 0.45, 0.55]) lista.push([tipo, { osso, grao: 200, trabeculas }])
  for (const [tipo, o] of lista) { const b = boca(tipo, { erro: 0, ...o }); const r = calcularDente(pedidoDe(b, ladosNoMesmoCorte(b, b.marcas)))
    const certo = copiar(b.certo, new Uint8Array(r.mascara.length), b.exame, r.caixa)
    const linha = [0, 2, 4, 8].map((v) => { const m = v ? lisa(r.mascara, r.caixa, v) : r.mascara; return `${v}: ${dice(b, { ...r, mascara: m, voxels: m.reduce((s, x) => s + x, 0) }).toFixed(3)}/${aspereza(m, certo, r.caixa).toFixed(2)}` })
    appendFileSync('/tmp/liso.txt', `${tipo} ${JSON.stringify(o)} gabarito ${aspereza(certo, certo, r.caixa)} | ${linha.join(' | ')}\n`) }
}, 900000)
