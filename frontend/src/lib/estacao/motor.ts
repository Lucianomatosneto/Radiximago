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
import { anotarPasso, anotarPlaca, contarMotores, contasDosMotores } from './diagnosticoPlaca'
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

// o que a biblioteca guarda na placa para um objeto (cores, transparencia), e quem o usa
type RecursoDaPlaca = { users: Set<unknown> }
type JanelaDaPlaca = {
  getCanvas?: () => HTMLCanvasElement | undefined
  getViewNodeFor?: (objeto: unknown) => unknown
  removeNode?: (no: unknown) => void
  getGraphicsResourceForObject?: (objeto: unknown) => RecursoDaPlaca | undefined
  unregisterGraphicsResourceUser?: (objeto: unknown, usuario: unknown) => void
}
type JanelaDesenho = { getOpenGLRenderWindow?: () => JanelaDaPlaca | undefined }

// as mesmas opcoes da biblioteca (vtk.js): se o motor ainda nao desenhou, este pedido cria a area dele
const OPCOES_DA_AREA: WebGLContextAttributes = { preserveDrawingBuffer: false, depth: true, alpha: true, powerPreference: 'high-performance' }
// a lista das areas fica no motor de dentro (campo interno: a bancada confere que ela existe)
function telasDoMotor(motor: object): (HTMLCanvasElement | undefined)[] {
  const interno = (motor as { _implementation?: { contextPool?: { getAllContexts?: () => JanelaDesenho[] } } })._implementation
  return (interno?.contextPool?.getAllContexts?.() ?? []).map((j) => j.getOpenGLRenderWindow?.()?.getCanvas?.())
}
const areasDoMotor = (motor: object) => telasDoMotor(motor).map((t) => t?.getContext('webgl2', OPCOES_DA_AREA) as WebGL2RenderingContext | null | undefined)
/**
 * Motores cuja placa ja parou alguma vez (RDX-131). O navegador costuma devolver a area
 * cerca de 1 s depois, e ela volta a parecer boa, mas vazia: os programas e as imagens que
 * o motor pos nela nao existem mais, e tudo o que ele desenhar sai preto.
 */
const caidos = new WeakSet()

/**
 * O navegador nao deu area de desenho a este motor, ou ja a tomou de volta? (RDX-103)
 * Depois de a placa de video parar, o Chrome recusa areas novas por uns 2 minutos, e a
 * biblioteca de imagens guarda o proprio prazo, que vale tambem para as outras abas
 * (`isWebGLBlocked`). Nenhum dos dois acusa nada: os quadros ficam pretos.
 */
export const semAreaDeDesenho = (motor: object) => core.isWebGLBlocked() || caidos.has(motor) || areasDoMotor(motor).some((gl) => !gl || gl.isContextLost?.())

/** guarda o nome da placa para o diagnostico, enquanto ela funciona */
export const conhecerPlaca = (motor: object) => anotarPlaca(areasDoMotor(motor)[0])

/** cortes e bytes entregues a placa de cada vez (aosPoucos): o que chegar primeiro */
const CORTES_POR_VEZ = 16
const BYTES_POR_VEZ = 8 * 1024 * 1024
/** a placa nao respondeu neste tempo: segue, para nao prender a imagem */
const ESPERA_DA_ENTREGA_MS = 2000

const pausa = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms) })

/** espera a placa terminar o que ja foi pedido, sem travar a tela */
async function placaTerminou(gl: WebGL2RenderingContext | null | undefined) {
  if (!gl || gl.isContextLost()) return
  const bandeira = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  gl.flush()
  const limite = performance.now() + ESPERA_DA_ENTREGA_MS
  while (bandeira && !gl.isContextLost() && performance.now() < limite && gl.getSyncParameter(bandeira, gl.SYNC_STATUS) !== gl.SIGNALED) await pausa(4)
  if (bandeira && !gl.isContextLost()) gl.deleteSync(bandeira)
}

/**
 * A TOMOGRAFIA VAI PARA A PLACA AOS POUCOS (RDX-135, 25/12/2026). Na 1a abertura os cortes
 * chegam pela internet, alguns de cada vez. Ao reabrir, com todos na memoria, a biblioteca
 * entregava os 400 (uns 200 MB) num desenho so, junto com o 3D. No notebook do Luciano
 * (Intel Iris Xe) o driver de video dava erro nesse momento e derrubava tudo; na 1a
 * abertura, nao. Nao esta provado que a entrega de uma vez e a causa: aqui a reabertura
 * passa a ser parecida com a abertura que funciona.
 *
 * Cada desenho leva no maximo um lote, e o seguinte so e pedido depois de a placa terminar.
 * A biblioteca nao tem ajuste para isso: ela percorre a lista de cortes por entregar
 * (`getUpdatedFrames`) a cada desenho, e aqui essa lista so mostra os do lote. Conferir ao
 * trocar a versao do Cornerstone (o teste entrega-aos-poucos, na bancada, acusa).
 *
 * Chamar ANTES do 1o desenho do volume. `pronta`: a placa recebeu todos os que ja chegaram.
 */
export function aosPoucos(motor: Motor, volumeId: string, quadros: string[], fechou: () => boolean): { pronta: () => Promise<void> } {
  const volume = core.cache.getVolume(volumeId) as unknown as
    { imageIds?: string[]; dimensions: number[]; getFullResolutionTexture?: () => { getUpdatedFrames?: () => unknown[]; modified: () => void } | undefined } | undefined
  const imagem = volume?.getFullResolutionTexture?.()
  const lista = imagem?.getUpdatedFrames?.()
  if (!volume?.imageIds || !imagem || !lista) return { pronta: async () => undefined }
  const { imageIds } = volume
  const porVez = Math.max(1, Math.min(CORTES_POR_VEZ, Math.floor(BYTES_POR_VEZ / (volume.dimensions[0] * volume.dimensions[1] * 2))))
  const fila = new Set<number>()
  let restam = porVez
  let entregues = 0
  let esperandoPlaca = false
  let emLotes = false
  const acabou = () => fechou() || semAreaDeDesenho(motor)
  let avisar: (() => void)[] = []
  let vigia: ReturnType<typeof setTimeout> | undefined
  const chegou = (i: number) => !!core.cache.getImage(imageIds[i])
  const conferir = () => {
    const parou = acabou()
    const falta = [...fila].some(chegou)
    if (!parou && (falta || esperandoPlaca || entregues === 0)) return falta
    avisar.forEach((ok) => ok())
    avisar = []
    return false
  }
  const pedirLote = (cortes: number) => {
    restam = cortes
    if (!conferir()) {
      // o ultimo lote so redesenhou os planos: o 3D que ja estivesse na tela ficaria sem ele
      if (emLotes && !acabou() && fila.size === 0) motor.render()
      emLotes = false
      return
    }
    emLotes = true
    imagem.modified() // sem isto, cada quadro so procura cortes novos uma vez
    motor.renderViewports(quadros)
    vigiar(entregues)
  }
  // um pedaco da tomografia faltando pareceria anatomia: se o lote nao andar, vai tudo
  const vigiar = (antes: number) => {
    clearTimeout(vigia)
    vigia = setTimeout(() => {
      if (entregues !== antes || acabou() || esperandoPlaca) return
      if (document.hidden) { vigiar(antes); return } // aba escondida nao desenha: nao e trava
      anotarPasso('entrega dos cortes parada: vai o resto de uma vez')
      pedirLote(Infinity)
    }, ESPERA_DA_ENTREGA_MS)
  }
  const depoisDoLote = async () => {
    await placaTerminou(areasDoMotor(motor)[0])
    esperandoPlaca = false
    pedirLote(porVez)
  }
  imageIds.forEach((_, i) => Object.defineProperty(lista, i, {
    configurable: true,
    enumerable: true,
    get: () => (restam > 0 && fila.has(i) && chegou(i)) || null,
    set: (entregar: unknown) => {
      if (entregar) { fila.add(i); return }
      if (!fila.delete(i)) return
      entregues += 1
      restam -= 1
      if (esperandoPlaca) return
      esperandoPlaca = true
      setTimeout(() => void depoisDoLote()) // fora do desenho em andamento
    },
  }))
  return { pronta: () => new Promise<void>((ok) => { avisar.push(ok); conferir() }).then(() => { if (entregues > porVez) anotarPasso(`${entregues} cortes entregues à placa, até ${porVez} por vez`) }) }
}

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

/** o exame nao abriu: foi porque o navegador nao desenha? `recusou` tem prazo; `semWebgl`, nao */
export function porQueNaoDesenha(): 'recusou' | 'semWebgl' | null {
  if (core.isWebGLBlocked()) return 'recusou'
  return navegadorDesenha() ? null : 'semWebgl'
}

type Motor = InstanceType<typeof core.RenderingEngine>
/** cada uso reaproveita o proprio motor: os programas que a placa compilou para ele continuam valendo */
export type UsoDoMotor = 'estacao' | 'visor2d'
/**
 * MOTORES GUARDADOS (RDX-131, 24/12/2026). Fechar uma tela destruia o motor e derrubava a
 * area de desenho dele, e abrir a seguinte pedia outra ao navegador: medido na bancada, a
 * cada volta entre a Estacao e o Visualizador eram 2 areas novas, 2 derrubadas e 3
 * programas compilados de novo na placa. Agora o motor sai vazio e espera a proxima tela.
 * Um motor atende uma tela de cada vez.
 */
const guardados: { motor: Motor; uso: UsoDoMotor }[] = []
/** uma grade com muitas imagens abre muitos motores, e o navegador so aceita 16 areas na pagina */
export const MAXIMO_DE_GUARDADOS = 4
let motoresCriados = 0
const emUso = new WeakSet()

export function pedirMotor(uso: UsoDoMotor): Motor {
  for (let i = guardados.length - 1; i >= 0; i -= 1) {
    if (guardados[i].uso !== uso) continue
    const [{ motor }] = guardados.splice(i, 1)
    if (!semAreaDeDesenho(motor)) {
      emUso.add(motor)
      contarMotores({ guardados: guardados.length, reaproveitados: contasDosMotores().reaproveitados + 1 })
      anotarPasso(`motor ${motor.id} reaproveitado`)
      return motor
    }
    destruirMotor(motor) // a placa parou enquanto ele esperava
  }
  motoresCriados += 1
  const novo = new core.RenderingEngine(`radix-${uso}-${motoresCriados}`)
  telasDoMotor(novo).forEach((t) => t?.addEventListener('webglcontextlost', () => {
    caidos.add(novo)
    contarMotores({ caidos: contasDosMotores().caidos + 1 })
    anotarPasso(`a placa parou (motor ${novo.id})`)
  }))
  contarMotores({ criados: motoresCriados, guardados: guardados.length })
  anotarPasso(`motor ${novo.id} criado`)
  emUso.add(novo)
  return novo
}

/**
 * Esvazia o motor e o guarda. A imagem 3D do exame (`volumeId`) sai da placa: ela e
 * montada de novo ao reabrir; os cortes ja baixados continuam na memoria.
 * Motor cuja placa parou, mesmo que ela ja tenha voltado, nao serve mais: e destruido. `terminar`: o que ainda esta mexendo
 * nos quadros dele. Eles tem o mesmo nome em toda Cena, e um volume que chegasse tarde
 * entraria nos quadros da proxima; por isso o motor so fica disponivel depois.
 */
export function devolverMotor(motor: Motor, uso: UsoDoMotor, { volumeId, terminar }: { volumeId?: string; terminar?: Promise<unknown> | null } = {}) {
  if (!emUso.delete(motor)) return // ja devolvido
  let vazio = false
  try {
    if (!semAreaDeDesenho(motor)) {
      motor.getViewports().forEach((v) => { soltarQuadro(motor, v.id); motor.disableElement(v.id) })
      vazio = motor.getViewports().length === 0
    }
  } catch { /* nao deu para esvaziar: nao guarda */ }
  if (!vazio) { destruirMotor(motor, volumeId); return }
  soltarImagem3d(volumeId)
  const guardar = () => {
    guardados.push({ motor, uso })
    if (guardados.length > MAXIMO_DE_GUARDADOS) destruirMotor(guardados.shift()!.motor)
    contarMotores({ guardados: guardados.length })
  }
  if (terminar) void terminar.then(guardar, guardar)
  else guardar()
}

/**
 * Solta da placa o que era de um quadro: as tabelas de cor e de transparencia. A
 * biblioteca nao as solta ao fechar o quadro (eram 12 por volta na Estacao), e antes elas
 * so sumiam porque a area inteira era derrubada. Fica, por quadro, o
 * que ela nao deixa alcancar: duas texturas de ate 4 KB, um buffer e um VAO.
 */
function soltarQuadro(motor: Motor, id: string) {
  try {
    const janela = (motor.getOffscreenMultiRenderWindow(id) as unknown as JanelaDesenho).getOpenGLRenderWindow?.()
    const atores = (motor.getViewport(id) as unknown as { getActors?: () => { actor: { getProperty?: () => Record<string, ((n?: number) => unknown) | undefined> } }[] }).getActors?.() ?? []
    const tabelas = atores.flatMap(({ actor }) => {
      const p = actor.getProperty?.()
      return [p?.getScalarOpacity?.(0), p?.getRGBTransferFunction?.(0), p?.getLabelOutlineThicknessByReference?.()]
    })
    const no = janela?.getViewNodeFor?.(motor.getRenderer(id))
    if (no) janela?.removeNode?.(no)
    for (const t of tabelas) for (const quem of [...(janela?.getGraphicsResourceForObject?.(t)?.users ?? [])]) janela?.unregisterGraphicsResourceUser?.(t, quem)
  } catch { /* quadro sem imagem ainda */ }
}

/** a imagem 3D guardada e presa ao motor que a desenhou: outro motor mostraria preto (N2-01) */
export function soltarImagem3d(volumeId?: string) {
  const volume = volumeId ? (core.cache.getVolume(volumeId) as unknown as { textureSets?: unknown[] } | undefined) : undefined
  if (volume?.textureSets?.length) core.ImageVolume.clearTextureSets()
}

/**
 * Fecha um motor de vez e devolve a placa de video (N2-01, 23/12/2026). So para o motor
 * que nao da para guardar: o navegador so soltaria a area dele quando resolvesse limpar.
 */
export function destruirMotor(motor: { destroy: () => void }, volumeId?: string) {
  const areas = areasDoMotor(motor)
  try { motor.destroy() } catch { /* ja destruido */ }
  soltarImagem3d(volumeId)
  areas.forEach(soltarArea)
}

export { core, tools, dicomImageLoader }
