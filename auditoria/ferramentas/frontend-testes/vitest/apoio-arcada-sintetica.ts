// EXAME SINTETICO COM 4 DENTES (WORKSTATION-2, teste de aceite 1), para medir a
// semente em 3D. Nenhum dado de paciente. Dentes encostados um no outro na coroa
// (esmalte com esmalte, sem borda entre eles), raiz dentro do osso, espaco do
// ligamento de 1 voxel, polpa e canal por dentro, borda borrada e grao, como numa
// tomografia de feixe conico. Densidades de livro, aproximadas.
import type { Tamanho3d } from '../../../../frontend/src/lib/sementes3d'

export const MM = 0.3
export const EXAME: Tamanho3d = { colunas: 120, linhas: 60, cortes: 90 }
const COMUM = { ar: -1000, mole: 50, osso: 550, cortical: 1200, ligamento: 150, dentina: 1600, esmalte: 2600, polpa: 100 }
/** RDX-136: raiz e osso de tons parecidos, como no exame em que a semente vazou. Osso
 *  esponjoso com manchas (trabeculas) e ligamento quase apagado, que some em trechos. */
const PARECIDO = { ...COMUM, osso: 1350, cortical: 1700, ligamento: 1000 }
/** RDX-136, teste de 25/12: a raiz encostada na casca externa do osso (cortical), clara como
 *  ela, com o ligamento quase apagado entre as duas. O osso de dentro e bem mais escuro. */
const CASCA = { ...COMUM, osso: 600, cortical: 1650, ligamento: 1150 }
/** de onde ate onde vai a casca da frente, em mm a partir do meio do dente */
const [CASCA_DE, CASCA_ATE] = [2.4, 4.8]
/** o meio de cada dente, em mm; coroas de 7 mm de largura, encostadas */
export const DENTES = [7.5, 14.5, 21.5, 28.5]
const MEIO_Y = 9
/** em mm, de baixo para cima: ponta da raiz, crista do osso, colo e ponta da coroa */
const [APICE, CRISTA, COLO, TOPO] = [4, 14, 16, 23]

/** distancia normalizada ao eixo do dente (1 = na superficie) e a espessura ali */
function noDente(d: number, x: number, y: number, z: number) {
  if (z < APICE || z > TOPO) return null
  // a raiz afina ate a ponta; a coroa abre ate a largura toda
  const t = z < COLO ? (z - APICE) / (COLO - APICE) : 1
  const abre = z < COLO ? 0 : Math.min(1, (z - COLO) / 2)
  const fim = z > TOPO - 2 ? Math.sqrt(Math.max(0, 1 - ((z - TOPO + 2) / 2) ** 2)) : 1
  const rx = (0.8 + 1.7 * Math.sqrt(t) + abre) * fim
  const ry = (0.9 + 2.1 * Math.sqrt(t) + abre) * fim
  if (rx < 0.05 || ry < 0.05) return null
  const r = Math.hypot((x - DENTES[d]) / rx, (y - MEIO_Y) / ry)
  return { r, mm: (r - 1) * Math.min(rx, ry) }
}

/** ruido sempre igual, para o teste nao variar */
function sorteio(semente: number) {
  let s = semente
  const um = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s + 1) / 4294967297 }
  return () => Math.sqrt(-2 * Math.log(um())) * Math.cos(2 * Math.PI * um())
}

/** `gasto`: este dente (0 a 3), ou todos, sem esmalte. `pontaClara`: osso denso em volta da ponta das raizes */
export function arcada(grao = 100, { ossoParecido = false, casca = false, gasto = -1, pontaClara = false }: { ossoParecido?: boolean; casca?: boolean; gasto?: number | 'todos'; pontaClara?: boolean } = {}) {
  const TOM = casca ? CASCA : ossoParecido ? PARECIDO : COMUM
  const { colunas: nx, linhas: ny, cortes: nz } = EXAME
  const v = new Float32Array(nx * ny * nz)
  const dente = new Uint8Array(v.length) // 0 = nenhum; 1 a 4
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [x, y, z, p] = [i * MM, j * MM, k * MM, i + nx * (j + ny * k)]
    const longe = Math.abs(y - MEIO_Y)
    let tom = z > CRISTA + 1 || longe > 7.5 ? TOM.ar : longe > 6 ? TOM.mole : z > CRISTA ? TOM.mole : longe > 5 ? TOM.cortical : TOM.osso
    if (z <= CRISTA && z > CRISTA - 0.6 && longe <= 6) tom = TOM.cortical
    // a casca e grossa na frente, segue por todos os dentes e fecha embaixo
    if (casca && z <= CRISTA && ((MEIO_Y - y > CASCA_DE && MEIO_Y - y <= CASCA_ATE) || (z < 1.8 && longe <= 5))) tom = TOM.cortical
    else if (casca && MEIO_Y - y > CASCA_ATE && z <= CRISTA && longe <= 6) tom = TOM.mole
    let [melhor, qual] = [Infinity, 0]
    for (let d = 0; d < 4; d++) {
      const e = noDente(d, x, y, z)
      if (e && e.mm < melhor) [melhor, qual] = [e.mm, d + 1]
    }
    if (melhor <= 0) {
      dente[p] = qual
      const doEixo = Math.hypot(x - DENTES[qual - 1], y - MEIO_Y)
      const polpa = z > APICE + 1 && z < COLO + 2 && doEixo < (z > COLO - 1 ? 0.9 : 0.4)
      tom = polpa ? TOM.polpa : z > COLO && gasto !== 'todos' && qual !== gasto + 1 && (melhor > -1.2 || z > TOPO - 1.5) ? TOM.esmalte : TOM.dentina
    } else if (melhor <= MM && z <= CRISTA) tom = TOM.ligamento
    if (pontaClara && melhor > 0 && z <= CRISTA && DENTES.some((d) => Math.hypot(x - d, y - MEIO_Y, z - APICE) < 3)) tom = 2400
    if ((ossoParecido || casca) && (tom === TOM.osso || tom === TOM.ligamento)) tom += 250 * Math.sin(x * 2.1 + z * 0.7) * Math.sin(y * 2.3 - x * 0.5) * Math.sin(z * 1.9 + y * 0.6)
    v[p] = tom
  }
  // o tomografo borra a borda (1-2-1 em cada direcao) e poe grao
  let de = v
  for (const [passo, total] of [[1, nx], [nx, ny], [nx * ny, nz]]) {
    const para = new Float32Array(de.length)
    for (let i = 0; i < de.length; i++) {
      const l = Math.floor(i / passo) % total
      para[i] = (2 * de[i] + de[l > 0 ? i - passo : i] + de[l < total - 1 ? i + passo : i]) / 4
    }
    de = para
  }
  const g = sorteio(7)
  for (let i = 0; i < de.length; i++) de[i] += grao * g()
  return { valores: de, dente }
}

export const voxel = (xmm: number, ymm: number, zmm: number) => ({ coluna: Math.round(xmm / MM), linha: Math.round(ymm / MM), corte: Math.round(zmm / MM) })
/** poucos pontos, como a pessoa marcaria: 3 no dente, 1 em cada vizinho e 4 em volta */
export const pontosDoDente = (d: number) => {
  const x = DENTES[d]
  return [
    { ...voxel(x + 1.3, MEIO_Y, 20), dentro: true }, { ...voxel(x + 1.2, MEIO_Y, 13), dentro: true }, { ...voxel(x + 0.8, MEIO_Y, 7), dentro: true },
    ...[d - 1, d + 1].filter((q) => q in DENTES).map((q) => ({ ...voxel(DENTES[q], MEIO_Y + 1.5, 19), dentro: false })),
    { ...voxel(x, MEIO_Y + 4, 8), dentro: false }, { ...voxel(x, MEIO_Y - 4, 8), dentro: false }, // osso
    { ...voxel(x, MEIO_Y + 5, 20), dentro: false }, { ...voxel(x, MEIO_Y - 5, 20), dentro: false }, // ar
  ]
}
/** RDX-136: como no exame em que vazou. 3 no dente (ponta da raiz, meio e coroa) e, fora,
 *  so 1 em cada vizinho e 2 no fundo, na altura da coroa, e 2 no osso, na ponta da raiz */
export const pontosDoRelatorio = (d: number) => {
  const x = DENTES[d]
  return [
    { ...voxel(x + 0.3, MEIO_Y, 5), dentro: true }, { ...voxel(x + 1, MEIO_Y, 11), dentro: true }, { ...voxel(x + 1.3, MEIO_Y, 20), dentro: true },
    ...[d - 1, d + 1].filter((q) => q in DENTES).map((q) => ({ ...voxel(DENTES[q], MEIO_Y + 1.5, 19), dentro: false })),
    { ...voxel(x, MEIO_Y + 5, 20), dentro: false }, { ...voxel(x, MEIO_Y - 5, 20), dentro: false },
    { ...voxel(x, MEIO_Y + 4, 5), dentro: false }, { ...voxel(x + 1.5, MEIO_Y - 3.5, 5), dentro: false },
  ]
}

/** copia um pedaco do exame */
export const recortar = <T extends Float32Array | Uint8Array>(de: T, para: T, c: { coluna: number; linha: number; corte: number } & Tamanho3d): T => {
  let i = 0
  for (let z = 0; z < c.cortes; z++) for (let y = 0; y < c.linhas; y++) for (let x = 0; x < c.colunas; x++) {
    para[i++] = de[x + c.coluna + EXAME.colunas * (y + c.linha + EXAME.linhas * (z + c.corte))]
  }
  return para
}
