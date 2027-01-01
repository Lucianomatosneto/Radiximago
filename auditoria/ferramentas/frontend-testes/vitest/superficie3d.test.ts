// SUPERFICIE LISA DO 3D (RDX-310): o volume pintado (0/1) vira um campo continuo antes dos triangulos.
// Com o vtk.js de verdade (marching cubes e suavizacao), em dentes e pinos artificiais.
import { describe, expect, it } from 'vitest'
import { campoLiso, volumeDaMalha } from '../../../../frontend/src/lib/superficie3d'
import vtkImageData from '../../../../frontend/node_modules/@kitware/vtk.js/Common/DataModel/ImageData.js'
import vtkDataArray from '../../../../frontend/node_modules/@kitware/vtk.js/Common/Core/DataArray.js'
import vtkImageMarchingCubes from '../../../../frontend/node_modules/@kitware/vtk.js/Filters/General/ImageMarchingCubes.js'
import vtkWindowedSincPolyDataFilter from '../../../../frontend/node_modules/@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter.js'

type N3 = [number, number, number]
type Forma = (x: number, y: number, z: number) => boolean
interface Malha { angulo: number; volume: number; abertas: number; partes: number; caixa: number[] }

/** os mesmos passos de cena3dEstrutura.ts: triangulos no 0,5 e o filtro da malha */
function malha(valores: Uint8Array | Float32Array, n: N3, esp: N3, folga = 0): Malha {
  const imagem = vtkImageData.newInstance()
  imagem.setDimensions(...n)
  imagem.setSpacing(esp)
  imagem.setOrigin(esp.map((e) => -folga * e) as N3)
  imagem.getPointData().setScalars(vtkDataArray.newInstance({ name: 'p', numberOfComponents: 1, values: valores }))
  const cubos = vtkImageMarchingCubes.newInstance({ contourValue: 0.5, computeNormals: false, mergePoints: true })
  cubos.setInputData(imagem)
  const suave = vtkWindowedSincPolyDataFilter.newInstance({ numberOfIterations: 15, passBand: 0.1, normalizeCoordinates: 1 })
  suave.setInputConnection(cubos.getOutputPort())
  const pd = suave.getOutputData()
  const [p, t] = [pd.getPoints().getData(), pd.getPolys().getData()]
  const pai = Array.from({ length: p.length / 3 }, (_, i) => i)
  const raiz = (i: number): number => { while (pai[i] !== i) i = pai[i] = pai[pai[i]]; return i }
  const arestas = new Map<string, (number[] | null)[]>()
  let volume = 0
  for (let k = 0; k < t.length; k += 4) {
    const ids = [t[k + 1], t[k + 2], t[k + 3]] as N3
    const [a, b, c] = ids.map((i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]])
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    const [u, v] = [b.map((q, i) => q - a[i]), c.map((q, i) => q - a[i])]
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const tam = Math.hypot(...normal)
    pai[raiz(ids[0])] = raiz(ids[1])
    pai[raiz(ids[1])] = raiz(ids[2])
    for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
      const chave = [ids[i], ids[j]].sort((x, y) => x - y).join()
      arestas.set(chave, [...(arestas.get(chave) ?? []), tam > 1e-9 ? normal.map((x) => x / tam) : null])
    }
  }
  const angulos: number[] = []
  let abertas = 0
  for (const f of arestas.values()) {
    if (f.length !== 2) abertas += 1
    else if (f[0] && f[1]) angulos.push((Math.acos(Math.min(1, Math.max(-1, f[0][0] * f[1][0] + f[0][1] * f[1][1] + f[0][2] * f[1][2]))) * 180) / Math.PI)
  }
  const partes = new Set<number>()
  for (let k = 0; k < t.length; k += 4) partes.add(raiz(t[k + 1]))
  const b = pd.getBounds()
  return { angulo: angulos.reduce((s, x) => s + x, 0) / angulos.length, volume: Math.abs(volume), abertas, partes: partes.size, caixa: [b[1] - b[0], b[3] - b[2], b[5] - b[4]] }
}

/** como na tela: o volume conferido e o da malha pronta */
const liso = (tinta: Uint8Array, n: N3, esp: N3) => campoLiso(tinta, n, esp, (c) => malha(c.valores, c.dimensoes, esp, c.folga).volume)

function pintar(n: N3, esp: N3, f: Forma) {
  const v = new Uint8Array(n[0] * n[1] * n[2])
  for (let z = 0, i = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) {
    v[i] = f((x - (n[0] - 1) / 2) * esp[0], (y - (n[1] - 1) / 2) * esp[1], z * esp[2]) ? 1 : 0
  }
  return v
}
/** coroa com sulcos, duas raizes que afinam ate a ponta e, se pedido, um canal de 0,7 mm em cada uma */
const dente = (canal: boolean): Forma => (x, y, z) => {
  if (z < 0.5 || z > 21) return false
  if (z > 13) {
    const r = Math.sqrt(Math.max(0, 1 - ((z - 14) / 7) ** 2)) * (1 + 0.06 * Math.cos(4 * Math.atan2(y, x)))
    return (x / (4.6 * r)) ** 2 + (y / (4 * r)) ** 2 < 1
  }
  const k = (z - 0.5) / 12.5
  return [-1, 1].some((lado) => {
    const d = Math.hypot(x - lado * 2.6 * (1 - 0.3 * k), y * 0.9)
    return d < 0.35 + 2.1 * k && !(canal && d < 0.35)
  })
}
const pino = (raio: number): Forma => (x, y, z) => z > 1 && z < 14 && Math.hypot(x - 0.07, y - 0.05) < raio

// voxel, com canal, tamanho do dente, ganho minimo no angulo medio entre faces
const DENTES: [N3, boolean, number, number][] = [
  [[0.2, 0.2, 0.2], false, 1, 0.8],
  [[0.3, 0.3, 0.3], false, 1, 0.87],
  [[0.3, 0.3, 0.3], true, 1, 0.94],
  [[0.5, 0.5, 0.5], false, 1, 0.93],
  [[0.3, 0.3, 1], false, 1, 0.94],
  [[0.3, 0.3, 1.5], false, 1, 0.92],
  [[0.3, 0.3, 2], false, 1, 0.87],
  [[0.5, 0.5, 1], false, 1, 0.96],
  [[0.3, 0.3, 1], false, 0.8, 0.95],
  [[0.3, 0.3, 0.3], false, 0.5, 0.98],
  [[0.3, 0.3, 1], false, 0.5, 0.98],
]

describe('superficie lisa da estrutura pintada', () => {
  it.each(DENTES)('dente com voxel %j, canal %s, tamanho %s: menos rugas, o volume pintado, a mesma forma e malha fechada', (esp, canal, tam, ganho) => {
    const n: N3 = [Math.ceil((11 * tam) / esp[0]), Math.ceil((10 * tam) / esp[1]), Math.ceil((22 * tam) / esp[2]) + 1]
    const tinta = pintar(n, esp, (x, y, z) => dente(canal)(x / tam, y / tam, z / tam))
    const copia = tinta.slice()
    const campo = liso(tinta, n, esp)!
    const [antes, agora] = [malha(tinta, n, esp), malha(campo.valores, campo.dimensoes, esp, campo.folga)]
    const pintado = tinta.reduce((s, v) => s + v, 0) * esp[0] * esp[1] * esp[2]
    expect(agora.angulo).toBeLessThan(antes.angulo * ganho)
    expect(Math.abs(agora.volume / pintado - 1)).toBeLessThan(0.01)
    expect([agora.abertas, agora.partes]).toEqual([0, antes.partes])
    // nenhuma ponta sumiu: a caixa muda menos que meio voxel
    agora.caixa.forEach((mm, i) => expect(Math.abs(mm - antes.caixa[i])).toBeLessThan(esp[i] / 2))
    expect(tinta).toEqual(copia)
  })

  it('o que e fino fica como foi pintado: raiz junto da ponta, canal aberto', () => {
    const [n, esp]: [N3, N3] = [[37, 34, 75], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, dente(true))
    const { valores, dimensoes: d, folga: f } = liso(tinta, n, esp)!
    let conferidos = 0
    for (let z = 2; z < 20; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) { // 6 mm finais da raiz
      expect(valores[x + f + d[0] * (y + f + d[1] * (z + f))] >= 0.5).toBe(tinta[x + n[0] * (y + n[1] * z)] === 1)
      conferidos += 1
    }
    expect(conferidos).toBeGreaterThan(20_000)
  })

  it.each([0.2, 0.3, 0.45, 0.6, 1])('pino ou canal pintado de raio %s mm: vale a superficie de antes', (raio) => {
    const n: N3 = [16, 16, 52]
    expect(liso(pintar(n, [0.3, 0.3, 0.3], pino(raio)), n, [0.3, 0.3, 0.3])).toBeNull()
  })

  it.each([[3, 0.4], [2, 0.3]])('bola de %s mm com voxel de %s mm: o volume pintado, que antes encolhia', (raio, e) => {
    const n: N3 = [Math.ceil((2.4 * raio) / e), Math.ceil((2.4 * raio) / e), Math.ceil((2.4 * raio) / e)]
    const tinta = pintar(n, [e, e, e], (x, y, z) => Math.hypot(x, y, z - 1.15 * raio) < raio)
    const campo = liso(tinta, n, [e, e, e])!
    expect(Math.abs(malha(campo.valores, campo.dimensoes, [e, e, e], campo.folga).volume / (tinta.reduce((s, v) => s + v, 0) * e ** 3) - 1)).toBeLessThan(0.01)
  })

  it('a malha pronta nao chega ao volume pintado: a superficie de antes', () => {
    const [n, esp]: [N3, N3] = [[37, 34, 75], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, dente(false))
    const pintado = tinta.reduce((s, v) => s + v, 0) * 0.027
    expect(campoLiso(tinta, n, esp, () => pintado * 1.001)).not.toBeNull()
    for (const fora of [0.985, 1.015, 0.5, NaN]) expect(campoLiso(tinta, n, esp, () => pintado * fora), String(fora)).toBeNull()
  })

  it.each([1.05, 1.2, 1.35])('canal de %s mm de raio dentro da raiz nao fecha: no maximo 4 por cento mais estreito', (raio) => {
    const [n, esp]: [N3, N3] = [[28, 28, 44], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, (x, y, z) => z > 1 && z < 12 && Math.hypot(x, y) < 3.6 && Math.hypot(x - 0.07, y - 0.05) > raio)
    const { valores, dimensoes: d, folga: f } = liso(tinta, n, esp)!
    const em = (x: number, y: number) => valores[x + d[0] * (y + d[1] * (22 + f))]
    let [vao, aberto] = [0, 0]
    for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) {
      if (Math.hypot(x - 13.5, y - 13.5) > 7) continue
      const [X, Y] = [x + f, y + f]
      vao += 1 - tinta[x + 28 * (y + 28 * 22)]
      // quanto do voxel a superficie deixa vazio, pela inclinacao do campo ali
      const inclinacao = (Math.abs(em(X + 1, Y) - em(X - 1, Y)) + Math.abs(em(X, Y + 1) - em(X, Y - 1))) / 2
      aberto += Math.min(1, Math.max(0, 0.5 - (em(X, Y) - 0.5) / Math.max(inclinacao, 1e-3)))
    }
    expect(vao).toBeGreaterThan(35)
    expect(Math.abs(aberto / vao - 1)).toBeLessThan(0.04)
  })

  it('so chegaria ao volume engordando demais a parte grossa: a superficie de antes', () => {
    const [n, esp]: [N3, N3] = [[37, 34, 75], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, dente(false))
    const pintado = tinta.reduce((s, v) => s + v, 0) * 0.027
    const faltando = (quanto: number) => { let vez = 0; return campoLiso(tinta, n, esp, () => (vez++ === 0 ? pintado * (1 - quanto) : pintado)) }
    expect(faltando(0.02)).not.toBeNull()
    expect(faltando(0.15)).toBeNull()
  })

  it('volume da malha: um tetraedro', () => {
    expect(volumeDaMalha([0, 0, 0, 3, 0, 0, 0, 3, 0, 0, 0, 3], [3, 0, 2, 1, 3, 0, 1, 3, 3, 0, 3, 2, 3, 1, 2, 3])).toBeCloseTo(4.5)
  })

  it('vazia ou grande demais: a superficie de antes', () => {
    expect(liso(new Uint8Array(1000), [10, 10, 10], [0.3, 0.3, 0.3])).toBeNull()
    expect(liso(new Uint8Array(8), [300, 300, 300], [0.3, 0.3, 0.3])).toBeNull()
  })

  it('pintura encostada na borda do volume: a malha fecha e fica no lugar', () => {
    const [n, esp]: [N3, N3] = [[20, 20, 20], [0.5, 0.5, 0.5]]
    const campo = liso(new Uint8Array(8000).fill(1), n, esp)!
    const m = malha(campo.valores, campo.dimensoes, esp, campo.folga)
    expect([m.abertas, m.partes]).toEqual([0, 1])
    m.caixa.forEach((mm) => expect(Math.abs(mm - 10)).toBeLessThan(0.25))
  })
})
