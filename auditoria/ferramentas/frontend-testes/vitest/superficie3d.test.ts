// SUPERFICIE LISA DO 3D (RDX-310 e RDX-360): a pintura (0/1) vira distancia ate a borda, numa grade mais fina,
// antes dos triangulos. Com o vtk.js de verdade, em dentes, pinos e canais artificiais.
import { describe, expect, it } from 'vitest'
import { campoLiso, volumeDaMalha, type Campo3d } from '../../../../frontend/src/lib/superficie3d'
import vtkImageData from '../../../../frontend/node_modules/@kitware/vtk.js/Common/DataModel/ImageData.js'
import vtkDataArray from '../../../../frontend/node_modules/@kitware/vtk.js/Common/Core/DataArray.js'
import vtkImageMarchingCubes from '../../../../frontend/node_modules/@kitware/vtk.js/Filters/General/ImageMarchingCubes.js'
import vtkWindowedSincPolyDataFilter from '../../../../frontend/node_modules/@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter.js'

type N3 = [number, number, number]
type Forma = (x: number, y: number, z: number) => boolean
interface Malha { angulo: number; volume: number; abertas: number; partes: number; caixa: number[]; pontos: ArrayLike<number> }

/** os mesmos passos de cena3dEstrutura.ts: triangulos no 0,5; a superficie de antes ainda passa pelo filtro da malha */
function malha(valores: Uint8Array | Float32Array, n: N3, esp: N3, recuo: N3 = [0, 0, 0], filtro = true): Malha {
  const imagem = vtkImageData.newInstance()
  imagem.setDimensions(...n)
  imagem.setSpacing(esp)
  imagem.setOrigin(recuo.map((e) => -e) as N3)
  imagem.getPointData().setScalars(vtkDataArray.newInstance({ name: 'p', numberOfComponents: 1, values: valores }))
  const cubos = vtkImageMarchingCubes.newInstance({ contourValue: 0.5, computeNormals: false, mergePoints: true })
  cubos.setInputData(imagem)
  const suave = vtkWindowedSincPolyDataFilter.newInstance({ numberOfIterations: 15, passBand: 0.1, normalizeCoordinates: 1 })
  suave.setInputConnection(cubos.getOutputPort())
  const pd = (filtro ? suave : cubos).getOutputData()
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
  return { angulo: angulos.reduce((s, x) => s + x, 0) / angulos.length, volume: Math.abs(volume), abertas, partes: partes.size, caixa: [b[1] - b[0], b[3] - b[2], b[5] - b[4]], pontos: p }
}

/** como na tela: o volume conferido e o da malha pronta */
const fina = (c: Campo3d) => malha(c.valores, c.dimensoes, c.espacamento, c.recuo, false)
const liso = (tinta: Uint8Array, n: N3, esp: N3) => campoLiso(tinta, n, esp, (c) => fina(c).volume)
/** de cada ponto da malha ate a borda da pintura (as faces dos voxels), em mm */
function longeDaPintura(m: Malha, tinta: Uint8Array, n: N3, esp: N3): number[] {
  const pintado = (v: number[]) => v.every((q, i) => q >= 0 && q < n[i]) && tinta[v[0] + n[0] * (v[1] + n[1] * v[2])] === 1
  const salto = Math.max(1, Math.floor(m.pontos.length / 3 / 4000)) // uma amostra da malha inteira
  return Array.from({ length: Math.floor(m.pontos.length / 3 / salto) }, (_, k) => {
    const p = [0, 1, 2].map((i) => m.pontos[3 * k * salto + i])
    const aqui = p.map((q, i) => Math.round(q / esp[i]))
    const dentro = pintado(aqui)
    let menor = 9
    const alcance = esp.map((e) => Math.ceil(1 / e)) // 1 mm
    for (let z = -alcance[2]; z <= alcance[2]; z++) for (let y = -alcance[1]; y <= alcance[1]; y++) for (let x = -alcance[0]; x <= alcance[0]; x++) {
      const v = [aqui[0] + x, aqui[1] + y, aqui[2] + z]
      if (pintado(v) === dentro) continue
      menor = Math.min(menor, Math.hypot(...v.map((q, i) => Math.max(0, Math.abs(p[i] - q * esp[i]) - esp[i] / 2))))
    }
    return menor
  }).sort((a, b) => a - b)
}

function pintar(n: N3, esp: N3, f: Forma) {
  const v = new Uint8Array(n[0] * n[1] * n[2])
  for (let z = 0, i = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++, i++) {
    v[i] = f((x - (n[0] - 1) / 2) * esp[0], (y - (n[1] - 1) / 2) * esp[1], z * esp[2]) ? 1 : 0
  }
  return v
}
/** coroa com sulcos, duas raizes que afinam ate a ponta e, se pedido, um canal de 0,7 mm em cada uma */
const dente = (canal: boolean, folga = 0): Forma => (x, y, z) => {
  if (z < 0.5 || z > 21) return false
  if (z > 13) {
    const r = Math.sqrt(Math.max(0, 1 - ((z - 14) / 7) ** 2)) * (1 + 0.06 * Math.cos(4 * Math.atan2(y, x)))
    return Math.hypot(x / (4.6 * r), y / (4 * r)) < 1 + folga / (4 * r)
  }
  const k = (z - 0.5) / 12.5
  return [-1, 1].some((lado) => {
    const d = Math.hypot(x - lado * 2.6 * (1 - 0.3 * k), y * 0.9)
    return d < 0.35 + 2.1 * k + folga && !(canal && d < 0.35)
  })
}
/** pintura irregular, como a de um dente real: caroços e buracos de ate `mm` na borda, sempre os mesmos */
function irregular(f: (folga: number) => Forma, mm: number): Forma {
  const acaso = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s) - 0.5 }
  return (x, y, z) => {
    const q = [x, y, z].map((c) => c / 0.66)
    const b = q.map(Math.floor)
    let r = 0.4 * acaso(Math.round(x * 10), Math.round(y * 10), Math.round(z * 10))
    for (let k = 0; k < 8; k++) {
      const d = [k & 1, (k >> 1) & 1, k >> 2]
      r += acaso(b[0] + d[0], b[1] + d[1], b[2] + d[2]) * d.reduce((w, e, i) => w * (e ? q[i] - b[i] : 1 - q[i] + b[i]), 1)
    }
    return f(mm * r)(x, y, z)
  }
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
    const [antes, agora] = [malha(tinta, n, esp), fina(campo)]
    const pintado = tinta.reduce((s, v) => s + v, 0) * esp[0] * esp[1] * esp[2]
    expect(agora.angulo).toBeLessThan(antes.angulo * ganho)
    expect(Math.abs(agora.volume / pintado - 1)).toBeLessThan(0.01)
    expect([agora.abertas, agora.partes]).toEqual([0, antes.partes])
    const longe = longeDaPintura(agora, tinta, n, esp)
    expect(longe[Math.floor(longe.length * 0.95)]).toBeLessThan(Math.max(0.35, 0.5 * Math.max(...esp)))
    // nenhuma ponta sumiu
    agora.caixa.forEach((mm, i) => expect(Math.abs(mm - antes.caixa[i])).toBeLessThan(Math.max(0.4, 0.6 * esp[i])))
    expect(tinta).toEqual(copia)
  })

  // RDX-360: a tinta de um dente real e irregular, e a superficie de antes mostrava cada caroco
  it.each([[0.3, 0.9], [0.3, 1.3], [0.2, 0.7]])('voxel de %s mm e pintura com irregularidade de %s mm: metade das rugas, perto da pintura, o mesmo volume', (e, mm) => {
    const [n, esp]: [N3, N3] = [[Math.ceil(13 / e), Math.ceil(12 / e), Math.ceil(23 / e)], [e, e, e]]
    const tinta = pintar(n, esp, irregular((folga) => dente(false, folga), mm))
    const campo = liso(tinta, n, esp)!
    const [antes, agora] = [malha(tinta, n, esp), fina(campo)]
    const pintado = tinta.reduce((s, v) => s + v, 0) * e ** 3
    expect(agora.angulo).toBeLessThan(antes.angulo / 2)
    expect(Math.abs(agora.volume / pintado - 1)).toBeLessThan(0.01)
    const longe = longeDaPintura(agora, tinta, n, esp)
    expect(longe[Math.floor(longe.length * 0.95)]).toBeLessThan(0.35)
    expect(agora.abertas).toBe(0)
    agora.caixa.forEach((c, i) => expect(Math.abs(c - antes.caixa[i])).toBeLessThan(0.7))
  }, 90_000) // conta pesada: no servidor do GitHub passou de 20 s

  it.each([0.2, 0.3, 0.45, 0.6, 1])('pino pintado de raio %s mm: inteiro, com o mesmo tamanho', (raio) => {
    const [n, esp]: [N3, N3] = [[16, 16, 52], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, pino(raio))
    const campo = liso(tinta, n, esp)
    if (!campo) return // vale a superficie de antes
    const m = fina(campo)
    expect([m.abertas, m.partes]).toEqual([0, 1])
    expect(m.caixa[2]).toBeGreaterThan(12.5)
    expect(Math.abs(m.volume / (tinta.reduce((s, v) => s + v, 0) * 0.027) - 1)).toBeLessThan(0.01)
  })

  it.each([[3, 0.4], [2, 0.3]])('bola de %s mm com voxel de %s mm: o volume pintado, que antes encolhia', (raio, e) => {
    const n: N3 = [Math.ceil((2.4 * raio) / e), Math.ceil((2.4 * raio) / e), Math.ceil((2.4 * raio) / e)]
    const tinta = pintar(n, [e, e, e], (x, y, z) => Math.hypot(x, y, z - 1.15 * raio) < raio)
    const campo = liso(tinta, n, [e, e, e])!
    expect(Math.abs(fina(campo).volume / (tinta.reduce((s, v) => s + v, 0) * e ** 3) - 1)).toBeLessThan(0.01)
  })

  it('a malha pronta nao chega ao volume pintado: a superficie de antes', () => {
    const [n, esp]: [N3, N3] = [[37, 34, 75], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, dente(false))
    const pintado = tinta.reduce((s, v) => s + v, 0) * 0.027
    expect(campoLiso(tinta, n, esp, () => pintado * 1.001)).not.toBeNull()
    for (const fora of [0.985, 1.015, 0.5, NaN]) expect(campoLiso(tinta, n, esp, () => pintado * fora), String(fora)).toBeNull()
  })

  it.each([0.2, 0.3, 0.5, 1.05, 1.35])('canal de %s mm de raio dentro da raiz: continua aberto, quase com a mesma largura', (raio) => {
    const [n, esp]: [N3, N3] = [[28, 28, 44], [0.3, 0.3, 0.3]]
    const tinta = pintar(n, esp, (x, y, z) => z > 1 && z < 12 && Math.hypot(x, y) < 3.6 && Math.hypot(x - 0.07, y - 0.05) > raio)
    const { valores, dimensoes: d, recuo } = liso(tinta, n, esp)!
    const passo = (d[0] - 1) / (n[0] + 2 * Math.round(recuo[0] / 0.3) - 1)
    const f = Math.round(recuo[0] / 0.3) * passo
    for (const corte of [12, 22, 32]) {
      let [vao, aberto] = [0, 0]
      for (let y = 7; y < 21; y++) for (let x = 7; x < 21; x++) vao += (1 - tinta[x + 28 * (y + 28 * corte)]) * 0.09
      for (let y = f + 7 * passo; y < f + 21 * passo; y++) for (let x = f + 7 * passo; x < f + 21 * passo; x++) if (valores[x + d[0] * (y + d[1] * (f + corte * passo))] < 0.5) aberto += (0.3 / passo) ** 2
      // a area e contada em pontos da grade fina: no canal de um voxel, um ponto ja e muito
      expect(Math.abs(aberto - vao), `corte ${corte}: ${vao} ${aberto}`).toBeLessThan(0.1 * vao + 0.1)
      expect(aberto).toBeGreaterThan(0)
    }
  })

  // achado da revisao: a boca do canal de um voxel era tampada, e ele virava uma bolha dentro do dente
  it.each([[0.2, 'plana'], [0.3, 'plana'], [0.4, 'plana'], [0.2, 'redonda'], [0.3, 'redonda'], [0.4, 'redonda']])('canal de um voxel de %s mm, ponta %s: a boca continua aberta', (e, ponta) => {
    const n: N3 = [25, 25, 40]
    const tinta = pintar(n, [1, 1, 1], (x, y, z) => z > 1 && z < 38 && Math.hypot(x, y) < (ponta === 'plana' || z > 11 ? 10 : Math.sqrt(Math.max(0, 100 - (11 - z) ** 2))) && !(x === 0 && y === 0 && z < 25))
    const m = fina(liso(tinta, n, [e, e, e])!)
    expect([m.abertas, m.partes]).toEqual([0, 1])
  })

  it.each([2, 3, 5])('canal de um voxel que anda de lado a cada %s cortes, ligado pela aresta: um so, e nao varias bolhas', (cada) => {
    const n: N3 = [31, 25, 44]
    const tinta = pintar(n, [1, 1, 1], (x, y, z) => z > 1 && z < 42 && Math.hypot(x, y) < 11 && !(y === 0 && z < 30 && x === Math.floor(z / cada) - 5))
    const m = fina(liso(tinta, n, [0.3, 0.3, 0.3])!)
    expect([m.abertas, m.partes]).toEqual([0, 1])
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
    const m = fina(campo)
    expect([m.abertas, m.partes]).toEqual([0, 1])
    m.caixa.forEach((mm) => expect(Math.abs(mm - 10)).toBeLessThan(0.3))
  })
})
