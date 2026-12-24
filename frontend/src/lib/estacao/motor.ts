'use client'

/**
 * MOTOR DE IMAGENS DA ESTACAO DE TRABALHO (30/11/2026, etapa 1a).
 *
 * A Estacao usa o mesmo motor do OHIF (cornerstone3D), mas direto na tela do
 * Radix - o layout, os paineis e as ferramentas sao nossos. Este arquivo
 * liga o motor UMA vez por pagina.
 *
 * QUALIDADE (pedido do Luciano: "sem perder qualidade das imagens
 * volumetricas quando usar o MPR"): o cornerstone3D 5.x pode REDUZIR o
 * volume na placa de video quando falta memoria ("lossy downsampling") ou
 * enquanto a imagem carrega. Aqui isso fica DESLIGADO: o volume vai inteiro,
 * na resolucao original, e a interpolacao e linear. Se a placa de video nao
 * tiver memoria para o volume inteiro, o motor avisa (indicador de
 * fidelidade) em vez de mostrar uma imagem pior sem dizer.
 */
import * as core from '@cornerstonejs/core'
import * as tools from '@cornerstonejs/tools'
import { criarLinhasRadix } from './linhas'
import { cabecalhosCorte } from './cabecalhos'
import { ouvirPintura, usoDaPintura } from '../pinturaPendente'
import dicomImageLoader from '@cornerstonejs/dicom-image-loader'
import { registerDefaultProviders } from '@cornerstonejs/metadata'

let pronto: Promise<void> | null = null

/** ferramentas que a Estacao registra (nomes do cornerstone3D) */
export const FERRAMENTAS = {
  janela: tools.WindowLevelTool.toolName,
  mover: tools.PanTool.toolName,
  zoom: tools.ZoomTool.toolName,
  cortes: tools.StackScrollTool.toolName,
  linhas: tools.CrosshairsTool.toolName,
  distancia: tools.LengthTool.toolName,
  angulo: tools.AngleTool.toolName,
  densidade: tools.ProbeTool.toolName,
  area: tools.EllipticalROITool.toolName,
  retangulo: tools.RectangleROITool.toolName,
  seta: tools.ArrowAnnotateTool.toolName,
  girar3d: tools.TrackballRotateTool.toolName,
  recorte3d: tools.VolumeCroppingTool.toolName,
  escala: tools.ScaleOverlayTool.toolName,
  orientacao: tools.OrientationMarkerTool.toolName,
} as const

export type NomeFerramenta = keyof typeof FERRAMENTAS

/** cortes pedidos ao servidor ao mesmo tempo (fila do carregamento) */
export const PEDIDOS_SIMULTANEOS = 16
/**
 * A PINTURA PASSA NA FRENTE (RDX-065, 24/12/2026). A resposta do salvamento sai
 * pela mesma internet dos cortes, atras dos que ja foram pedidos: com 16 por vez,
 * cada ida e volta levava uns 6 s na bancada. Com a pintura aberta sao menos cortes por
 * vez; com um salvamento a caminho, um so. Nunca zero: se o salvamento travar, a
 * carga continua.
 */
export const PEDIDOS_COM_PINTURA = { aberta: 4, salvando: 1 } as const
/** trocar de corte remonta o pintor, e um traco vem logo atras do outro: so volta a pedir mais depois disto */
const ESPERA_PARA_SOLTAR_MS = 500
let limiteAtual = PEDIDOS_SIMULTANEOS
let soltar: ReturnType<typeof setTimeout> | undefined
function limitarPedidos(n: number) {
  limiteAtual = n
  const R = core.Enums.RequestType as unknown as Record<string, string>
  core.imageLoadPoolManager.setMaxSimultaneousRequests(R.Thumbnail as never, n)
  core.imageLoadPoolManager.setMaxSimultaneousRequests(R.Prefetch as never, n)
}
function darAVezAPintura() {
  clearTimeout(soltar)
  const uso = usoDaPintura()
  const n = uso ? PEDIDOS_COM_PINTURA[uso] : PEDIDOS_SIMULTANEOS
  if (n < limiteAtual) limitarPedidos(n)
  // ha sempre um corte a caminho: ao chegar, ele puxa os outros
  else if (n > limiteAtual) soltar = setTimeout(() => limitarPedidos(n), ESPERA_PARA_SOLTAR_MS)
}

export function iniciarMotor(): Promise<void> {
  if (pronto) return pronto
  pronto = (async () => {
    registerDefaultProviders()
    const nucleos = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2
    dicomImageLoader.init({
      maxWebWorkers: Math.max(1, Math.min(4, Math.floor(nucleos / 2))),
      beforeSend: () => cabecalhosCorte(),
    })
    core.volumeLoader.registerUnknownVolumeLoader(core.cornerstoneStreamingImageVolumeLoader as never)
    core.volumeLoader.registerVolumeLoader('cornerstoneStreamingImageVolume', core.cornerstoneStreamingImageVolumeLoader as never)
    await core.init({
      rendering: {
        preferSizeOverAccuracy: false,
        // o padrao abre 7 areas de desenho na placa de video por motor, e o
        // navegador so aceita 16 na pagina toda. Aqui uma basta: os planos e o 3D
        // dividem a primeira, e cada quadro 2D tem o proprio motor (N2-01)
        webGlContextCount: 1,
        // qualidade total: nunca reduzir o volume (nem no fim, nem enquanto carrega)
        lossyDownsampling: { final: false, interactive: false, interleavedLoading: false },
      },
    } as never)
    // CARREGAMENTO EM FILA (05/12/2026, item 4): o volume pede no maximo
    // PEDIDOS_SIMULTANEOS cortes por vez. Antes, todos os cortes saiam de uma
    // vez e, com demora na rede (tunel), o navegador "engasgava": num teste
    // com 150 ms por corte, a tomografia de teste levava ~100 s; em fila,
    // ~15 s. Na rede local, o mesmo tempo de antes (8, 16 ou 32 por vez deram
    // o mesmo resultado).
    limitarPedidos(PEDIDOS_SIMULTANEOS)
    ouvirPintura(darAVezAPintura)
    darAVezAPintura()
    await tools.init()
    // as Linhas do Radix (bolinhas sempre visiveis e alvo maior, linhas.ts)
    // entram no lugar das do motor, com o mesmo nome
    const linhas = criarLinhasRadix(tools as never)
    Object.values(FERRAMENTAS).forEach((nome) => {
      const classe = nome === linhas.toolName ? linhas : Object.values(tools).find(
        (t) => typeof t === 'function' && (t as { toolName?: string }).toolName === nome,
      )
      if (classe) {
        try {
          tools.addTool(classe as never)
        } catch {
          // ja registrada (recarga da pagina em desenvolvimento)
        }
      }
    })
  })()
  return pronto
}

type JanelaDesenho = { getOpenGLRenderWindow?: () => { getCanvas?: () => HTMLCanvasElement | undefined } | undefined }

// a lista das areas fica no motor de dentro (campo interno: a bancada confere que ela existe)
function areasDoMotor(motor: object): (WebGL2RenderingContext | null | undefined)[] {
  const interno = (motor as { _implementation?: { contextPool?: { getAllContexts?: () => JanelaDesenho[] } } })._implementation
  return (interno?.contextPool?.getAllContexts?.() ?? []).map((j) => j.getOpenGLRenderWindow?.()?.getCanvas?.()?.getContext('webgl2'))
}

/**
 * O navegador nao deu area de desenho a este motor, ou ja a tomou de volta? (RDX-103)
 * Depois de a placa de video parar, o Chrome recusa areas novas por uns 2 minutos, e a
 * biblioteca de imagens guarda o proprio prazo, que vale tambem para as outras abas
 * (`isWebGLBlocked`). Nenhum dos dois acusa nada: os quadros ficam pretos.
 */
export const semAreaDeDesenho = (motor: object) => core.isWebGLBlocked() || areasDoMotor(motor).some((gl) => !gl || gl.isContextLost?.())

/**
 * Pede um desenho do quadro e diz quanto a placa de video levou, em ms (RDX-111).
 * O navegador entrega o desenho a placa e segue em frente: so a "bandeira" (fenceSync)
 * conta quando ela terminou. Quadro escondido so responde quando voltar a aparecer.
 * null = nao da para medir (sem area de desenho, ou a placa parou no meio).
 */
export async function tempoDoDesenho(motor: object, quadro: { element: HTMLElement; render: () => void }): Promise<number | null> {
  const gl = areasDoMotor(motor)[0]
  if (!gl || gl.isContextLost()) return null
  let inicio = performance.now()
  requestAnimationFrame(() => { inicio = performance.now() }) // o motor desenha neste mesmo quadro da tela
  await new Promise((ok) => {
    quadro.element.addEventListener(core.Enums.Events.IMAGE_RENDERED, ok, { once: true })
    quadro.render()
  })
  const bandeira = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  while (bandeira && !gl.isContextLost()) {
    if (gl.getSyncParameter(bandeira, gl.SYNC_STATUS) === gl.SIGNALED) {
      gl.deleteSync(bandeira)
      return performance.now() - inicio
    }
    await new Promise((ok) => setTimeout(ok, 8))
  }
  return null
}

/**
 * Solta a area de desenho de proposito. O navegador avisa "perdida" tambem neste caso, e a
 * biblioteca escrevia "WebGL context lost" no console, igual a uma queda de verdade (RDX-111).
 */
function soltarArea(gl: WebGL2RenderingContext | null | undefined) {
  if (!gl || gl.isContextLost()) return
  gl.canvas.addEventListener('webglcontextlost', (ev) => ev.stopImmediatePropagation(), { capture: true, once: true })
  gl.getExtension('WEBGL_lose_context')?.loseContext()
}

/** ja da para desenhar de novo? Pede uma area pequena ao navegador e a devolve */
export function navegadorDesenha(): boolean {
  if (core.isWebGLBlocked()) return false
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl || gl.isContextLost()) return false
  soltarArea(gl)
  return true
}

/**
 * Fecha um motor e devolve a placa de video de verdade (N2-01, 23/12/2026).
 * So destruir o motor deixava duas sobras, e a tomografia reaberta ficava preta:
 *  - a imagem 3D do exame continuava guardada, presa ao motor destruido, e o
 *    motor novo tentava usa-la (`volumeId`: ela e montada de novo ao reabrir; os
 *    cortes ja baixados continuam na memoria);
 *  - a area de desenho so era liberada quando o navegador resolvesse limpar.
 */
export function destruirMotor(motor: { destroy: () => void }, volumeId?: string) {
  const areas = areasDoMotor(motor)
  try { motor.destroy() } catch { /* ja destruido */ }
  const volume = volumeId ? (core.cache.getVolume(volumeId) as unknown as { textureSets?: unknown[] } | undefined) : undefined
  if (volume?.textureSets?.length) core.ImageVolume.clearTextureSets()
  areas.forEach(soltarArea)
}

export { core, tools, dicomImageLoader }
