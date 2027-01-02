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
import vtkGenericRenderWindow from '@kitware/vtk.js/Rendering/Misc/GenericRenderWindow'
import vtkImageData from '@kitware/vtk.js/Common/DataModel/ImageData'
import vtkDataArray from '@kitware/vtk.js/Common/Core/DataArray'
import vtkImageMarchingCubes from '@kitware/vtk.js/Filters/General/ImageMarchingCubes'
import vtkWindowedSincPolyDataFilter from '@kitware/vtk.js/Filters/General/WindowedSincPolyDataFilter'
import vtkPolyDataNormals from '@kitware/vtk.js/Filters/Core/PolyDataNormals'
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper'
import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor'
import vtkSTLWriter from '@kitware/vtk.js/IO/Geometry/STLWriter'
import type { Estrutura3d } from '../../lib/segmentacao3d'
import { desempacotarVoxels } from '../../lib/segmentacao3d'
import { campoLiso, volumeDaMalha } from '../../lib/superficie3d'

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
  redimensionar(): void
  /** PNG da tela (data URL) */
  foto(): Promise<string>
  /** STL binario da superficie, em mm (`tamanhoMm` de `mostrar`) */
  stl(): Blob | null
  destruir(): void
}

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

export function criarCena3dEstrutura(container: HTMLElement): Cena3dEstrutura {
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

  function vista(v: Vista3d) {
    const camera = renderer.getActiveCamera()
    const [x0, x1, y0, y1, z0, z1] = ator.getBounds()
    const centro: [number, number, number] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
    const { de, cima } = VISTAS[v]
    camera.setFocalPoint(...centro)
    camera.setPosition(centro[0] + de[0] * 100, centro[1] + de[1] * 100, centro[2] + de[2] * 100)
    camera.setViewUp(...cima)
    renderer.resetCamera()
    renderWindow.render()
  }

  return {
    mostrar(e, { suavizar }) {
      superficie = suavizar
        ? superficieSuave(e, e.origem_mm)
        : triangulosDe(imagemVtk(desempacotarVoxels(e.dados, e.dimensoes[0] * e.dimensoes[1] * e.dimensoes[2]), e.dimensoes, e.espacamento_mm, e.origem_mm), true)
      mapper.setInputConnection(superficie.getOutputPort())
      if (!noPalco) {
        renderer.addActor(ator)
        noPalco = true
        vista('frente')
      } else {
        renderWindow.render()
      }
      const saida = superficie.getOutputData()
      const triangulos = saida?.getNumberOfPolys?.() ?? 0
      // do proprio desenho, que e o que vai para o STL: x, y, z
      const [x0, x1, y0, y1, z0, z1] = triangulos ? saida.getBounds() : []
      return { triangulos, tamanhoMm: triangulos ? [x1 - x0, y1 - y0, z1 - z0] : null }
    },
    opacidade(valor) {
      ator.getProperty().setOpacity(Math.min(1, Math.max(0.1, valor)))
      renderWindow.render()
    },
    cor(hex) {
      ator.getProperty().setColor(...corRgb(hex))
      renderWindow.render()
    },
    vista,
    redimensionar() {
      janela.resize()
      renderWindow.render()
    },
    async foto() {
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
      janela.delete()
      container.replaceChildren()
    },
  }
}
