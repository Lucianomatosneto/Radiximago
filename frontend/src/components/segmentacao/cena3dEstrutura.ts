/**
 * CENA 3D DA ESTRUTURA PINTADA (Documento Mestre, Parte 5.3, 05/12/2026).
 *
 * Recebe o volume da estrutura (0/1 por voxel, no grid e no tamanho em mm
 * da tomografia) e desenha a SUPERFICIE dela com vtk.js - a mesma biblioteca
 * da Estacao de trabalho:
 *   - "marching cubes" (vtkImageMarchingCubes) acha a borda entre pintado e
 *     nao pintado e a transforma em triangulos;
 *   - opcionalmente suaviza: o volume 0/1 vira um campo continuo antes dos
 *     triangulos (lib/superficie3d.ts, RDX-310), e a malha passa pelo
 *     vtkWindowedSincPolyDataFilter, que preserva o tamanho;
 *   - mouse: arrastar gira, roda aproxima/afasta, botao do meio desloca
 *     (o interator padrao do vtk.js).
 * As coordenadas ficam em mm, no sistema do proprio exame (origem da caixa
 * + espacamento do DICOM): o STL baixado encaixa na tomografia original.
 */
import '@kitware/vtk.js/Rendering/Profiles/Geometry'
import '@kitware/vtk.js/Rendering/Profiles/Volume'
import vtkGenericRenderWindow from '@kitware/vtk.js/Rendering/Misc/GenericRenderWindow'
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData'
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray'
import vtkImageMarchingCubes from '@kitware/vtk.js/Filters/General/ImageMarchingCubes'
import vtkWindowedSincPolyDataFilter from '@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter'
import vtkPolyDataNormals from '@kitware/vtk.js/Filters/Core/PolyDataNormals'
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper'
import vtkVolume from '@kitware/vtk.js/Rendering/Core/Volume'
import vtkVolumeMapper from '@kitware/vtk.js/Rendering/Core/VolumeMapper'
import vtkColorTransferFunction from '@kitware/vtk.js/Rendering/Core/ColorTransferFunction'
import vtkPiecewiseFunction from '@kitware/vtk.js/Common/DataModel/PiecewiseFunction'
import vtkSphereSource from '@kitware/vtk.js/Filters/Sources/SphereSource'
import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor'
import vtkSTLWriter from '@kitware/vtk.js/IO/Geometry/STLWriter'
import type { Estrutura3d } from '../../lib/segmentacao3d'
import { desempacotarVoxels } from '../../lib/segmentacao3d'
import { COR_DO_PEDACO } from './CortesDoPedaco'
import { campoLiso, volumeDaMalha } from '../../lib/superficie3d'
import { corDaDensidade, OPACIDADE_MAXIMA, PASSO_DA_OPACIDADE_MM, porcentagem, tomSobASuperficie, volumePorDentro, type MapaDeDensidade } from '../../lib/densidade3d'

// FormatTypes.BINARY do vtkSTLWriter (IO/Geometry/STLWriter/Constants: e um texto)
const STL_BINARIO = 'binary'

export type Vista3d = 'frente' | 'tras' | 'direita' | 'esquerda' | 'cima' | 'baixo'

// direcao DA CAMERA para o centro (sistema LPS do DICOM: x -> esquerda do
// paciente, y -> posterior, z -> superior) e o "para cima" de cada vista
const VISTAS: Record<Vista3d, { de: [number, number, number]; cima: [number, number, number] }> = {
  frente: { de: [0, -1, 0], cima: [0, 0, 1] },
  tras: { de: [0, 1, 0], cima: [0, 0, 1] },
  direita: { de: [-1, 0, 0], cima: [0, 0, 1] },
  esquerda: { de: [1, 0, 0], cima: [0, 0, 1] },
  cima: { de: [0, 0, 1], cima: [0, -1, 0] },
  baixo: { de: [0, 0, -1], cima: [0, -1, 0] },
}

export interface Cena3dEstrutura {
  mostrar(e: Estrutura3d, opcoes: { suavizar: boolean }): { triangulos: number; tamanhoMm: [number, number, number] | null }
  opacidade(valor: number): void
  /** a cor do 3D e da foto (#rrggbb); a pintura nos cortes nao muda */
  cor(hex: string): void
  vista(v: Vista3d): void
  /** RDX-362: os tons, para `ler`; com `pintar`, a superficie ganha a cor pela densidade logo abaixo dela */
  densidade(mapa: MapaDeDensidade | null, pintar: boolean, comLaranja: boolean): void
  /** RDX-363: a estrutura por dentro, no lugar da superficie; null volta a superficie.
   *  false = a placa de video nao aguenta (lenta demais, ou parou), e a superficie continua */
  porDentro(mapa: MapaDeDensidade | null): boolean
  /** o ponto da superficie sob o lugar da janela (0 a 1, do alto a esquerda) e o tom ali; marca o ponto.
   *  null = nao ha estrutura ali */
  ler(x: number, y: number): LeituraNo3d | null
  /** tira a marca do ponto */
  tirarMarca(): void
  /** RDX-364: um pedaco da estrutura em destaque, com o resto transparente, visto do lado dele; null tira */
  destacar(pedaco: PedacoNo3d | null): void
  /** gira a estrutura, em graus (teclado) */
  girar(horizontal: number, vertical: number): void
  redimensionar(): void
  /** PNG da tela (data URL) */
  foto(): Promise<string>
  /** STL binario da superficie, em mm (`tamanhoMm` de `mostrar`) */
  stl(): Blob | null
  destruir(): void
}

/** o sentido para fora em cada ponto: a soma dos triangulos em volta, virada pelo sinal do volume da malha */
export function normaisParaFora(p: ArrayLike<number>, t: ArrayLike<number>): Float32Array {
  const n = new Float32Array(p.length)
  let volume = 0
  for (let k = 0; k < t.length; k += 4) {
    const [a, b, c] = [3 * t[k + 1], 3 * t[k + 2], 3 * t[k + 3]]
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    volume += p[a] * x[0] + p[a + 1] * x[1] + p[a + 2] * x[2]
    for (const q of [a, b, c]) for (let e = 0; e < 3; e++) n[q + e] += x[e]
  }
  const sinal = volume < 0 ? -1 : 1
  for (let i = 0; i < n.length; i += 3) {
    const tam = (Math.hypot(n[i], n[i + 1], n[i + 2]) || 1) * sinal
    for (let e = 0; e < 3; e++) n[i + e] /= tam
  }
  return n
}

/** o primeiro ponto da malha no caminho de `de` a `ate`, e o sentido para fora nele */
export function primeiroNoRaio({ p, t, n }: { p: ArrayLike<number>; t: ArrayLike<number>; n: ArrayLike<number> }, de: Trio, ate: Trio): { ponto: Trio; fora: Trio } | null {
  const d = [ate[0] - de[0], ate[1] - de[1], ate[2] - de[2]]
  let melhor = Infinity
  let achado: [number, number, number, number, number] | null = null
  for (let k = 0; k < t.length; k += 4) {
    const [a, b, c] = [3 * t[k + 1], 3 * t[k + 2], 3 * t[k + 3]]
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const [hx, hy, hz] = [d[1] * vz - d[2] * vy, d[2] * vx - d[0] * vz, d[0] * vy - d[1] * vx]
    const det = ux * hx + uy * hy + uz * hz
    if (Math.abs(det) < 1e-12) continue
    const [sx, sy, sz] = [de[0] - p[a], de[1] - p[a + 1], de[2] - p[a + 2]]
    const u = (sx * hx + sy * hy + sz * hz) / det
    if (u < 0 || u > 1) continue
    const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux]
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
    if (v < 0 || u + v > 1) continue
    const quanto = (vx * qx + vy * qy + vz * qz) / det
    if (quanto > 0 && quanto < melhor) { melhor = quanto; achado = [a, b, c, u, v] }
  }
  if (!achado) return null
  const [a, b, c, u, v] = achado
  const fora = [0, 1, 2].map((e) => (1 - u - v) * n[a + e] + u * n[b + e] + v * n[c + e])
  const tam = Math.hypot(...fora) || 1
  return { ponto: [0, 1, 2].map((e) => de[e] + melhor * d[e]) as Trio, fora: fora.map((f) => f / tam) as Trio }
}

/** um ponto da superficie, em mm no sistema de `origem_mm`, e o tom logo abaixo dele */
export interface LeituraNo3d { ponto: Trio; tom: number | null }

/** `voxels`: 0/1 na caixa; `origem`: do 1o voxel dela, em mm, como `origem_mm` */
export interface PedacoNo3d { voxels: Uint8Array; dimensoes: Trio; espacamento: Trio; origem: Trio }
const OPACIDADE_COM_DESTAQUE = 0.35

function corRgb(hex: string): [number, number, number] {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : 0x56b4e9
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

type Trio = [number, number, number]

/** o volume (valores por voxel) pronto para virar triangulos */
function imagemVtk(valores: Uint8Array | Float32Array, dimensoes: Trio, espacamento: Trio, origem: Trio) {
  const imagem = vtkImageData.newInstance()
  imagem.setDimensions(...dimensoes)
  imagem.setSpacing(espacamento)
  imagem.setOrigin(origem)
  imagem.getPointData().setScalars(vtkDataArray.newInstance({ name: 'pintado', numberOfComponents: 1, values: valores }))
  return imagem
}

function triangulosDe(imagem: ReturnType<typeof imagemVtk>, computeNormals: boolean) {
  const cubos = vtkImageMarchingCubes.newInstance({ contourValue: 0.5, computeNormals, mergePoints: true })
  cubos.setInputData(imagem)
  return cubos
}

function filtrada(imagem: ReturnType<typeof imagemVtk>) {
  const suave = vtkWindowedSincPolyDataFilter.newInstance({ numberOfIterations: 15, passBand: 0.1, normalizeCoordinates: 1 })
  suave.setInputConnection(triangulosDe(imagem, false).getOutputPort())
  return suave
}

/** A superficie suavizada, a mesma na janela, na foto, no STL e dentro da tomografia (RDX-310 e RDX-360). */
function superficieSuave(e: Estrutura3d, origem: Trio) {
  const voxels = desempacotarVoxels(e.dados, e.dimensoes[0] * e.dimensoes[1] * e.dimensoes[2])
  let suave: ReturnType<typeof triangulosDe> | ReturnType<typeof filtrada> | null = null
  const campo = campoLiso(voxels, e.dimensoes, e.espacamento_mm, (c) => {
    // a folga recua a origem: a estrutura continua no mesmo lugar, em mm
    suave = triangulosDe(imagemVtk(c.valores, c.dimensoes, c.espacamento, origem.map((o, i) => o - c.recuo[i]) as Trio), false)
    const malha = suave.getOutputData()
    return volumeDaMalha(malha.getPoints().getData(), malha.getPolys().getData())
  })
  if (!campo || !suave) suave = filtrada(imagemVtk(voxels, e.dimensoes, e.espacamento_mm, origem))
  // normais depois de suavizar: a luz desenha a forma
  const normais = vtkPolyDataNormals.newInstance()
  normais.setInputConnection(suave.getOutputPort())
  return normais
}

/**
 * SUPERFICIE PARA A ESTACAO (05/12/2026): um ator vtk.js com a estrutura,
 * ja na posicao do paciente (grade_paciente_mm + origem_mm), para ser posto
 * DENTRO do 3D da tomografia (cena.ts mostrarAtor3d). Sem grade_paciente_mm
 * (cortes inclinados) devolve null: melhor nao mostrar do que mostrar fora
 * do lugar.
 */
export function atorDaEstrutura(e: Estrutura3d, opcoes: { opacidade?: number } = {}): unknown | null {
  if (!e.grade_paciente_mm) return null
  const normais = superficieSuave(e, [0, 1, 2].map((i) => (e.grade_paciente_mm as number[])[i] + e.origem_mm[i]) as Trio)
  const mapper = vtkMapper.newInstance()
  mapper.setInputConnection(normais.getOutputPort())
  const ator = vtkActor.newInstance()
  ator.setMapper(mapper)
  ator.getProperty().setColor(...corRgb(e.cor))
  ator.getProperty().setOpacity(opcoes.opacidade ?? 1)
  return ator
}

function bolinha() {
  const [ator, mapper, esfera] = [vtkActor.newInstance(), vtkMapper.newInstance(), vtkSphereSource.newInstance({ radius: 0.35, thetaResolution: 16, phiResolution: 16 })]
  mapper.setInputConnection(esfera.getOutputPort())
  ator.setMapper(mapper)
  ator.getProperty().setColor(0.9, 0.05, 0.35)
  ator.getProperty().setLighting(false)
  return { ator, esfera }
}

/** um desenho que demora mais que isto deixaria a janela presa a cada giro */
const DESENHO_LENTO_MS = 4000

export function criarCena3dEstrutura(container: HTMLElement, aoPerderAPlaca?: () => void): Cena3dEstrutura {
  const janela = vtkGenericRenderWindow.newInstance({ background: [0.07, 0.08, 0.1] })
  janela.setContainer(container)
  janela.resize()
  const renderer = janela.getRenderer()
  const renderWindow = janela.getRenderWindow()
  const mapper = vtkMapper.newInstance()
  const ator = vtkActor.newInstance()
  ator.setMapper(mapper)
  // luz contida: com brilho forte, o meio do dente branco estourava e o relevo sumia (RDX-179)
  ator.getProperty().setDiffuse(0.9)
  ator.getProperty().setSpecular(0.08)
  ator.getProperty().setSpecularPower(20)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let superficie: any = null
  let noPalco = false
  let mapa: MapaDeDensidade | null = null
  let pintar = false
  let laranja = true
  /** a bolinha no ponto lido; nasce na primeira leitura */
  let marca: { ator: ReturnType<typeof vtkActor.newInstance>; esfera: ReturnType<typeof vtkSphereSource.newInstance> } | null = null
  let marcado = false
  let dentro: ReturnType<typeof vtkVolume.newInstance> | null = null
  let semPlaca = false
  let opacidade = 1
  let destaque: ReturnType<typeof vtkActor.newInstance> | null = null
  const valerOpacidade = () => ator.getProperty().setOpacity(destaque ? Math.min(opacidade, OPACIDADE_COM_DESTAQUE) : opacidade)
  const perdeu = () => {
    semPlaca = true
    aoPerderAPlaca?.()
  }
  /** sem a placa, o vtk.js estoura no meio do desenho e derrubava a tela inteira (RDX-363) */
  const desenhar = () => { if (!semPlaca) renderWindow.render() }
  container.querySelector('canvas')?.addEventListener('webglcontextlost', perdeu)

  function tirarDeDentro() {
    if (!dentro) return
    renderer.removeVolume(dentro)
    // solta a textura da placa de video
    dentro.getMapper()?.delete()
    dentro.delete()
    dentro = null
    ator.setVisibility(true)
  }

  /** desenha e espera a placa terminar; devolve quanto levou */
  function desenharEMedir() {
    const inicio = performance.now()
    renderWindow.render()
    const gl = janela.getApiSpecificRenderWindow().getContext() as WebGL2RenderingContext | null
    gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    return performance.now() - inicio
  }

  /** o sentido para fora em cada ponto da malha desenhada; calculado so quando e preciso */
  let paraFora: Float32Array | null = null

  function malhaDaTela() {
    const pd = superficie?.getOutputData()
    if (!pd?.getNumberOfPolys?.()) return null
    const [p, t] = [pd.getPoints().getData() as Float32Array, pd.getPolys().getData() as ArrayLike<number>]
    paraFora ??= normaisParaFora(p, t)
    return { pd, p, t, n: paraFora }
  }

  function colorir() {
    if (!mapa || !pintar) {
      mapper.setScalarVisibility(false)
      return
    }
    const malha = malhaDaTela()
    if (!malha) return
    const { pd, p, n } = malha
    const cores = new Uint8Array(p.length)
    for (let i = 0; i < p.length; i += 3) {
      const tom = tomSobASuperficie(mapa, [p[i], p[i + 1], p[i + 2]], [n[i], n[i + 1], n[i + 2]])
      cores.set(corDaDensidade(tom === null ? 100 : porcentagem(mapa, tom), laranja), i)
    }
    pd.getPointData().setScalars(vtkDataArray.newInstance({ name: 'densidade', numberOfComponents: 3, values: cores }))
    mapper.setColorModeToDirectScalars()
    mapper.setScalarModeToUsePointData()
    mapper.setScalarVisibility(true)
    mapper.modified()
  }

  function tirarMarca() {
    if (marcado && marca) renderer.removeActor(marca.ator)
    marcado = false
  }

  const centroDe = (a: typeof ator): Trio => { const [x0, x1, y0, y1, z0, z1] = a.getBounds(); return [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] }

  function vista(v: Vista3d) {
    olhar(VISTAS[v])
  }

  function olhar({ de, cima }: { de: Trio; cima: Trio }) {
    const camera = renderer.getActiveCamera()
    const centro = centroDe(ator)
    camera.setFocalPoint(...centro)
    camera.setPosition(centro[0] + de[0] * 100, centro[1] + de[1] * 100, centro[2] + de[2] * 100)
    camera.setViewUp(...cima)
    renderer.resetCamera()
    desenhar()
  }

  return {
    mostrar(e, { suavizar }) {
      superficie = suavizar
        ? superficieSuave(e, e.origem_mm)
        : triangulosDe(imagemVtk(desempacotarVoxels(e.dados, e.dimensoes[0] * e.dimensoes[1] * e.dimensoes[2]), e.dimensoes, e.espacamento_mm, e.origem_mm), true)
      mapper.setInputConnection(superficie.getOutputPort())
      paraFora = null
      tirarMarca()
      colorir()
      if (!noPalco) {
        renderer.addActor(ator)
        noPalco = true
        vista('frente')
      } else {
        desenhar()
      }
      const saida = superficie.getOutputData()
      const triangulos = saida?.getNumberOfPolys?.() ?? 0
      // do proprio desenho, que e o que vai para o STL: x, y, z
      const [x0, x1, y0, y1, z0, z1] = triangulos ? saida.getBounds() : []
      return { triangulos, tamanhoMm: triangulos ? [x1 - x0, y1 - y0, z1 - z0] : null }
    },
    opacidade(valor) {
      opacidade = Math.min(1, Math.max(0.1, valor))
      valerOpacidade()
      desenhar()
    },
    cor(hex) {
      ator.getProperty().setColor(...corRgb(hex))
      desenhar()
    },
    vista,
    densidade(novo, comCor, comLaranja) {
      mapa = novo
      pintar = comCor
      laranja = comLaranja
      colorir()
      desenhar()
    },
    porDentro(novo) {
      tirarDeDentro()
      if (novo && semPlaca) return false
      if (!novo) {
        desenhar()
        return true
      }
      const imagem = vtkImageData.newInstance()
      imagem.setDimensions(...novo.dimensoes)
      imagem.setSpacing(novo.espacamento)
      imagem.setOrigin(novo.origem)
      imagem.getPointData().setScalars(vtkDataArray.newInstance({ name: 'cor', numberOfComponents: 4, values: volumePorDentro(novo) }))
      const mapperDoVolume = vtkVolumeMapper.newInstance()
      mapperDoVolume.setInputData(imagem)
      mapperDoVolume.setSampleDistance(Math.max(0.1, Math.min(...novo.espacamento) / 2))
      mapperDoVolume.setMaximumSamplesPerRay(2000)
      const opacidade = vtkPiecewiseFunction.newInstance()
      opacidade.addPoint(0, 0)
      opacidade.addPoint(255, OPACIDADE_MAXIMA)
      dentro = vtkVolume.newInstance()
      dentro.setMapper(mapperDoVolume)
      const p = dentro.getProperty()
      p.setIndependentComponents(false) // a cor ja vem pronta em cada voxel
      const semTabela = vtkColorTransferFunction.newInstance()
      semTabela.addRGBPoint(0, 0, 0, 0)
      semTabela.addRGBPoint(255, 1, 1, 1) // vermelho, verde e azul passam como estao
      p.setRGBTransferFunction(0, semTabela)
      p.setScalarOpacity(0, opacidade)
      p.setScalarOpacityUnitDistance(0, PASSO_DA_OPACIDADE_MM)
      p.setInterpolationTypeToLinear()
      p.setShade(false)
      // superficie e volume juntos: o motor nao desenha o volume que fica atras de superficie transparente
      ator.setVisibility(false)
      renderer.addVolume(dentro)
      renderer.resetCameraClippingRange()
      try {
        if (desenharEMedir() <= DESENHO_LENTO_MS) return true
      } catch {
        // a placa parou no meio do desenho: o aviso vem por aoPerderAPlaca
      }
      tirarDeDentro()
      try { desenhar() } catch { /* idem */ }
      return false
    },
    ler(x, y) {
      const malha = malhaDaTela()
      if (!malha) return null
      const tela = janela.getApiSpecificRenderWindow()
      const [largura, altura] = tela.getSize()
      const em = (z: number) => tela.displayToWorld(x * largura, (1 - y) * altura, z, renderer) as Trio
      const achado = primeiroNoRaio(malha, em(0), em(1))
      if (!achado) return null
      const { ponto, fora } = achado
      marca ??= bolinha()
      marca.esfera.setCenter(...ponto)
      if (!marcado) renderer.addActor(marca.ator)
      marcado = true
      desenhar()
      return { ponto, tom: mapa && tomSobASuperficie(mapa, ponto, fora) }
    },
    tirarMarca() {
      tirarMarca()
      desenhar()
    },
    destacar(pedaco) {
      if (destaque) renderer.removeActor(destaque)
      destaque = null
      if (pedaco && !semPlaca) {
        // um pouco para fora da superficie dele: rente a da estrutura, as duas se misturariam
        const cubos = vtkImageMarchingCubes.newInstance({ contourValue: 0.1, computeNormals: true, mergePoints: true })
        cubos.setInputData(imagemVtk(pedaco.voxels, pedaco.dimensoes, pedaco.espacamento, pedaco.origem))
        const m = vtkMapper.newInstance()
        m.setInputConnection(cubos.getOutputPort())
        destaque = vtkActor.newInstance()
        destaque.setMapper(m)
        destaque.getProperty().setColor(...corRgb(COR_DO_PEDACO))
        renderer.addActor(destaque)
        const [c, p] = [centroDe(ator), centroDe(destaque)]
        const lado = Math.hypot(p[0] - c[0], p[1] - c[1])
        // no eixo do dente (ponta da raiz ou da coroa), de frente ja se ve
        valerOpacidade()
        olhar(lado > 0.5 ? { de: [(p[0] - c[0]) / lado, (p[1] - c[1]) / lado, 0], cima: [0, 0, 1] } : VISTAS.frente)
        return
      }
      valerOpacidade()
      desenhar()
    },
    girar(horizontal, vertical) {
      const camera = renderer.getActiveCamera()
      camera.azimuth(horizontal)
      camera.elevation(vertical)
      camera.orthogonalizeViewUp()
      renderer.resetCameraClippingRange()
      desenhar()
    },
    redimensionar() {
      janela.resize()
      desenhar()
    },
    async foto() {
      if (semPlaca) return ''
      const [img] = await renderWindow.captureImages()
      return img
    },
    stl() {
      const pd = superficie?.getOutputData()
      if (!pd) return null
      const dados = vtkSTLWriter.writeSTL(pd, STL_BINARIO as never) as unknown as DataView
      return new Blob([dados.buffer as ArrayBuffer], { type: 'model/stl' })
    },
    destruir() {
      container.querySelector('canvas')?.removeEventListener('webglcontextlost', perdeu)
      tirarDeDentro()
      janela.delete()
      container.replaceChildren()
    },
  }
}
