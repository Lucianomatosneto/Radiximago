// Exame artificial dos testes da RDX-364: um dente, osso em volta e a pintura dele, com tinta a mais
export type Trio = [number, number, number]
export interface Opcoes { espacamento?: Trio; borrao?: Trio | null; raioDoBorrao?: number; ponte?: boolean; ruido?: number; canal?: boolean; aba?: boolean }

/** um dente de uma raiz, de 20 mm, com esmalte; em volta, osso pouco denso. A pintura e o dente mais um borrao */
export function exame({ espacamento = [0.3, 0.3, 0.3], borrao = null, raioDoBorrao = 1.4, ponte = false, ruido = 0, canal = false, aba = false }: Opcoes = {}) {
  const n = [14, 13, 24].map((mm, e) => Math.round(mm / espacamento[e])) as Trio
  const total = n[0] * n[1] * n[2]
  const [tinta, tons, dente] = [new Uint8Array(total), new Int16Array(total), new Uint8Array(total)]
  let s = 12345
  const sorteio = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5 }
  for (let z = 0, i = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) {
    const p = [x, y, z].map((c, e) => (c - n[e] / 2) * espacamento[e])
    // coroa em cima, raiz que afina ate 1,2 mm de raio, arredondada nas pontas
    const t = Math.min(1, Math.max(0, (p[2] + 10) / 14))
    const raio = 1.6 + 2.6 * t
    const fim = Math.abs(p[2]) <= 8.5 ? 1 : 1 - ((Math.abs(p[2]) - 8.5) / 1.5) ** 2
    const noDente = fim > 0 && Math.hypot(p[0], p[1]) < raio * Math.sqrt(fim)
    const noBorrao = borrao !== null && Math.hypot(p[0] - borrao[0], p[1] - borrao[1], p[2] - borrao[2]) < raioDoBorrao
    const naAba = aba && p[2] > -3 && p[2] < 1 && Math.abs(p[1]) < 0.45 && p[0] > 0 && p[0] < 6 // fina, mas tao densa quanto o dente
    const noCanal = canal && Math.hypot(p[0], p[1]) < 0.5 && p[2] < 4 && p[2] > -7
    dente[i] = noDente ? 1 : 0
    tinta[i] = noDente || noBorrao || naAba ? 1 : 0
    tons[i] = Math.round((noDente ? (noCanal ? 150 : p[2] > 5 ? 2400 : 1500) : naAba || (noBorrao && ponte) ? 1400 : 500) + 2 * ruido * sorteio())
  }
  return { tinta, tons, dente, dimensoes: n, espacamento }
}
