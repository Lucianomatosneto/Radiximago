'use client'

/**
 * MOTOR 2D (13/12/2026) - desenha uma serie 2D numa PILHA (StackViewport) do
 * Cornerstone, direto numa tela do Radix (sem o iframe do OHIF).
 *
 * Reaproveita o mesmo motor da Estacao (iniciarMotor) e as mesmas ferramentas
 * (janela/WindowLevel, mover/Pan, zoom, cortes/StackScroll). A diferenca para a
 * Estacao e que aqui NAO ha volume 3D: e uma unica imagem por vez, e a roda do
 * mouse passa de um corte para o outro (como o OHIF faz no 2D).
 *
 * "ao lado do OHIF": este motor nao substitui nada por si so - quem o usa e o
 * componente VisualizadorNativo2D, que so entra quando a tela pedir.
 */
import { conhecerPlaca, entrarNoMotor2d, iniciarMotor, sairDoMotor2d, semAreaDeDesenho, core, tools, FERRAMENTAS } from './motor'
import { comMarca } from './escala_texto'
import { ligarMedidas, type MedidasDoQuadro } from './medidas2d'

/** ferramentas do visor 2D (subconjunto das da Estacao) */
export type NomeFerramenta2d = 'janela' | 'mover' | 'zoom' | 'cortes' | 'regua' | 'angulo'

/** nomes amigaveis -> chaves de FERRAMENTAS (regua = Length, angulo = Angle) */
const MAPA: Record<NomeFerramenta2d, keyof typeof FERRAMENTAS> = {
  janela: 'janela',
  mover: 'mover',
  zoom: 'zoom',
  cortes: 'cortes',
  regua: 'distancia',
  angulo: 'angulo',
}
const nomeMotor = (n: NomeFerramenta2d) => FERRAMENTAS[MAPA[n]]
const TODAS: NomeFerramenta2d[] = ['janela', 'mover', 'zoom', 'cortes', 'regua', 'angulo']

/** projecao atual: converte coord. RELATIVA (0-1) da imagem em pixel de tela */
export interface VistaVisor2d {
  /** (rx,ry) relativos a imagem -> [x,y] em pixels do elemento, ou null */
  paraTela(rx: number, ry: number): [number, number] | null
  /** INVERSO: [x,y] em pixels do elemento -> (rx,ry) relativos (0-1), ou null.
   * Base para DESENHAR marcacoes sobre o visor nativo (acompanha zoom/mover/giro). */
  telaParaImagem(x: number, y: number): [number, number] | null
  /** tamanho do elemento em pixels (para dimensionar a camada de marcacoes) */
  largura: number
  altura: number
}

/** uma medida feita no visor 2D (regua ou angulo), para a calibracao */
export interface Medida2d {
  uid: string
  tipo: 'distancia' | 'angulo'
  /** distancia (na escala em uso: mm se calibrado, senao px) ou angulo em graus */
  valor?: number
  /** unidade que o Cornerstone reportou ('mm' | 'px' para distancia; '°' para angulo) */
  unidade?: string
}

export interface Visor2d {
  /** escolhe a ferramenta do botao esquerdo do mouse; 'nenhuma' desliga todas
   *  (liga/desliga), deixando o clique esquerdo sem acao e so a roda passando cortes */
  aplicarFerramenta(nome: NomeFerramenta2d | 'nenhuma'): void
  /** gira a imagem na tela em +graus (90/180/270), somando ao giro atual */
  girar(graus: number): void
  /** inverte as cores (negativo) da imagem; chamar de novo desfaz */
  inverter(): void
  /** volta ao enquadramento e janela iniciais (zoom, mover, giro e inversao) */
  restaurar(): void
  /** projecao atual (imagem->tela), acompanhando zoom/mover/giro; null se vazio */
  vista(): VistaVisor2d | null
  /** avisa quando a vista muda (zoom/mover/giro/tamanho); devolve o cancelador */
  assinarVista(aoMudar: () => void): () => void
  /** medidas (regua/angulo) desenhadas agora neste visor; base da calibracao pela linha */
  medidas(): Medida2d[]
  /** desfazer, refazer e apagar as medidas feitas neste quadro (RDX-339) */
  edicao: MedidasDoQuadro
  /** quantos cortes a pilha tem (1 = imagem unica, ex.: radiografia 2D) */
  totalCortes(): number
  /** indice do corte mostrado agora (0-based) */
  corteAtual(): number
  /** mostra o corte `indice` (0-based, limitado ao intervalo valido) */
  irParaCorte(indice: number): void
  /** avisa quando o corte muda (roda do mouse ou irParaCorte); devolve o cancelador */
  assinarCorte(aoMudar: (indice: number) => void): () => void
  /** desliga tudo (chamar ao sair da tela) */
  destruir(): void
}

let contador = 0

/** as teclas z e y da regua desfaziam no historico da pagina inteira: quem desfaz e o visor, por quadro */
const nada = { method: () => undefined }
const SEM_TECLAS_DO_MOTOR = { undo: nada, redo: nada }

/** tamanho do pixel e canto com que cada imagem foi desenhada da ultima vez, nesta pagina */
const escalaDesenhada = new Map<string, { pixel: number; canto: number[] }>()

/**
 * ESCALA TROCADA SEM RECARREGAR A PAGINA (RDX-037, 23/12/2026). O motor guarda as
 * reguas em mm, com o comprimento ja calculado, e o visor remontado as reaproveita.
 * Calibrar mudava a imagem e nao as reguas: elas saiam do lugar, com o valor da
 * escala antiga, e podiam "confirmar" uma escala errada. Aqui cada regua volta ao
 * mesmo ponto da imagem e o motor calcula o valor de novo.
 */
function acertarReguas(imageIds: string[]) {
  const mudancas = new Map<string, (p: number[]) => number[]>()
  imageIds.forEach((id) => {
    const plano = core.metaData?.get?.('imagePlaneModule', id) as { columnPixelSpacing?: number; pixelSpacing?: number[]; imagePositionPatient?: ArrayLike<number> } | undefined
    const pixel = plano?.columnPixelSpacing || plano?.pixelSpacing?.[1] || 1 // sem escala, o motor usa 1
    const canto = Array.from(plano?.imagePositionPatient ?? [0, 0, 0])
    const antes = escalaDesenhada.get(id)
    escalaDesenhada.set(id, { pixel, canto })
    // o canto da imagem pode mudar com a escala, ou nao (arquivo sem tamanho de pixel, RDX-150)
    if (antes && antes.pixel !== pixel) mudancas.set(id, (p) => p.map((v, i) => canto[i] + (v - antes.canto[i]) * (pixel / antes.pixel)))
  })
  if (mudancas.size === 0) return
  const nomes = [nomeMotor('regua'), nomeMotor('angulo')]
  const todas = (tools.annotation?.state?.getAllAnnotations?.() ?? []) as unknown as {
    invalidated?: boolean
    metadata?: { toolName?: string; referencedImageId?: string }
    data?: { cachedStats?: object; handles?: { points?: number[][]; textBox?: { worldPosition?: number[] } } }
  }[]
  todas.forEach((a) => {
    const mudar = mudancas.get(a.metadata?.referencedImageId ?? '')
    const alcas = a.data?.handles
    if (!mudar || !a.data || !alcas?.points || !nomes.includes(a.metadata?.toolName ?? '')) return
    alcas.points = alcas.points.map(mudar)
    if (alcas.textBox?.worldPosition) alcas.textBox.worldPosition = mudar(alcas.textBox.worldPosition)
    a.data.cachedStats = {} // sem valor ate o motor desenhar: nunca o da escala antiga
    a.invalidated = true
  })
}

/** uma faixa de janela/nivel: tudo abaixo de `lower` fica preto, acima de `upper` fica branco */
export interface FaixaJanela { lower: number; upper: number }

/**
 * JANELA DE SEGURANCA (14/12/2026) - impede que uma imagem 2D abra PRETA.
 *
 * Por que existe: algumas imagens (ex.: radiografias interproximais/bitewing de
 * sensor) nao trazem janela/nivel (WindowCenter/WindowWidth) utilizavel no
 * arquivo DICOM, ou trazem um valor que deixa a tela toda preta ou toda branca.
 * Sem janela util, o visor mostra preto ate o usuario arrastar o mouse. Aqui,
 * olhamos os TONS REAIS da imagem (`amostra`, ja com o rescale aplicado) e, se a
 * janela atual nao consegue mostrar nada, devolvemos uma janela [min, max] que
 * garante a imagem visivel. Se a janela atual ja mostra a imagem (caso das
 * panoramicas, que trazem janela boa), devolvemos `null` e NADA muda.
 *
 * Decisao: so re-janela quando a atual esta claramente quebrada (ausente,
 * degenerada, ou inteiramente fora da faixa dos dados). Isso evita mexer nas
 * imagens que ja abrem certas - risco baixo.
 *
 * @param amostra valores de pixel ja com rescale (ex.: StackViewport.getImageData().scalarData)
 * @param voiAtual a janela que o Cornerstone definiu sozinho (pode faltar)
 * @returns nova janela a aplicar, ou `null` para manter a atual
 */
export function janelaDeSeguranca(
  amostra: ArrayLike<number>,
  voiAtual: FaixaJanela | null | undefined,
): FaixaJanela | null {
  if (!amostra || amostra.length === 0) return null
  // Varre no maximo ~500 mil amostras (passo) para nao travar em imagens grandes.
  const passo = Math.max(1, Math.floor(amostra.length / 500000))
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < amostra.length; i += passo) {
    const v = amostra[i]
    if (!Number.isFinite(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  // imagem plana (ou sem dados validos): nao da para calcular janela util
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null
  // A janela atual serve se: existe, nao e degenerada e CRUZA a faixa dos dados
  // (parte dela cai entre min e max). Se estiver toda acima (tudo preto) ou toda
  // abaixo (tudo branco), nao serve.
  const atualServe =
    !!voiAtual &&
    Number.isFinite(voiAtual.lower) &&
    Number.isFinite(voiAtual.upper) &&
    voiAtual.upper > voiAtual.lower &&
    voiAtual.lower < max &&
    voiAtual.upper > min
  if (atualServe) return null
  return { lower: min, upper: max }
}

/**
 * Espera o quadro ter tamanho na tela antes de "ligar" o Cornerstone.
 *
 * Por que (erro #2 da revisao de layout, 15/12/2026): ligar o visualizador num
 * quadro com largura/altura ZERO nao desenha nada - fica PRETO. Isso acontecia
 * com a 1a celula do mosaico de comparacao: ela monta antes de a grade estar
 * dimensionada (as outras 3 sao imagens estaticas que so dao altura a linha
 * depois de carregar), entao o Cornerstone ligava num quadro 0x0. O sintoma era
 * "diz carregando mas nao abre; clico na imagem do lado e volto, ai aparece" -
 * porque remontar ligava com o tamanho ja definido. Esperar o tamanho resolve na
 * origem, sem depender de remontar.
 *
 * Resolve assim que o quadro ganha largura E altura (via ResizeObserver). Uma
 * rede de seguranca (tempo limite) segue adiante mesmo sem medida, para nunca
 * ficar preso num quadro escondido ou num ambiente sem layout real.
 */
function esperarTamanho(elemento: HTMLElement): Promise<void> {
  return new Promise((resolver) => {
    if (elemento.clientWidth > 0 && elemento.clientHeight > 0) {
      resolver()
      return
    }
    let feito = false
    let ro: ResizeObserver | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const concluir = () => {
      if (feito) return
      feito = true
      try { ro?.disconnect() } catch { /* ja desconectado */ }
      if (timer) clearTimeout(timer)
      resolver()
    }
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (elemento.clientWidth > 0 && elemento.clientHeight > 0) concluir()
      })
      ro.observe(elemento)
    }
    // rede de seguranca: nunca ficar preso (quadro escondido/sem layout real)
    timer = setTimeout(concluir, 3000)
  })
}

/**
 * Liga o motor, cria a pilha com os cortes `imageIds` dentro de `elemento` e
 * devolve um controle para trocar a ferramenta e destruir depois.
 * RDX-103: `sinal`, para a tela que fecha antes de a primeira imagem chegar soltar a area
 * de desenho na hora. Sem isso a area esperava a imagem, que num exame grande fica na
 * fila atras do volume por minutos; `aoPerderImagem`, porque com a placa parada a
 * ultima imagem fica congelada enquanto o numero do corte continua mudando.
 */
export async function montarVisor2d(elemento: HTMLDivElement, imageIds: string[], indiceInicial = 0, naoCalibrado = '', { sinal, aoPerderImagem }: { sinal?: AbortSignal; aoPerderImagem?: () => void } = {}): Promise<Visor2d> {
  await iniciarMotor()
  // so liga o Cornerstone depois que o quadro tem tamanho (ver esperarTamanho):
  // ligar num quadro 0x0 abre a imagem PRETA ate um remonte (erro #2).
  await esperarTamanho(elemento)
  sinal?.throwIfAborted()
  contador += 1
  // o motor e reaproveitado (RDX-131) e dividido com as outras imagens 2D abertas (RDX-311);
  // o quadro e as ferramentas sao so deste visor
  const viewportId = `radix-visor2d-${contador}-vp`
  const grupoId = `radix-visor2d-${contador}-grupo`

  const motor = entrarNoMotor2d(viewportId)
  const motorId = motor.id
  motor.enableElement({
    viewportId,
    type: core.Enums.ViewportType.STACK,
    element: elemento,
    defaultOptions: { background: [0, 0, 0] as [number, number, number] },
  } as never)
  const vp = motor.getViewport(viewportId) as unknown as {
    setStack: (ids: string[], indice?: number) => Promise<void>
    render: () => void
    getRotation: () => number
    // setRotation existe em runtime (StackViewport); o tipo e 'protected', por
    // isso o acesso e por aqui. Gira o conteudo na tela, igual ao OHIF.
    setRotation: (graus: number) => void
    // leitura/escrita da janela (VOI), da inversao de cores e dos tons da
    // imagem. Existem em runtime no StackViewport.
    getProperties?: () => { voiRange?: FaixaJanela; invert?: boolean } | undefined
    getImageData?: () => { scalarData?: ArrayLike<number> } | undefined
    setProperties?: (props: { voiRange?: FaixaJanela; invert?: boolean }) => void
    // voltar ao enquadramento/janela iniciais (StackViewport, runtime)
    resetCamera?: () => void
    // o reenquadramento que o motor faz quando o quadro muda de tamanho
    resetCameraForResize?: () => void
    resetProperties?: () => void
    getCamera?: () => { parallelScale?: number } | undefined
    setCamera?: (c: { parallelScale: number }) => void
  }
  // corte inicial: limitado ao intervalo valido (padrao 0 = primeiro)
  const corte0 = Math.min(Math.max(0, Math.floor(indiceInicial)), Math.max(0, imageIds.length - 1))
  acertarReguas(imageIds)
  try {
    if (semAreaDeDesenho(motor)) throw new Error('o navegador nao deixou desenhar')
    const fechou = new Promise<never>((_, desistir) => sinal?.addEventListener('abort', () => desistir(sinal.reason), { once: true }))
    await Promise.race([vp.setStack(imageIds, corte0), fechou])
    if (semAreaDeDesenho(motor)) throw new Error('a placa parou durante a carga')
    conhecerPlaca(motor)
  } catch (e) {
    sairDoMotor2d(motor, viewportId) // senao a area de desenho ficaria presa
    throw e
  }
  // JANELA DE SEGURANCA: se a imagem abriria preta (janela ausente/ruim),
  // calcula uma janela a partir dos proprios tons e aplica. So age quando a
  // janela atual nao mostra a imagem; caso contrario mantem a que veio do DICOM.
  try {
    const tons = vp.getImageData?.()?.scalarData
    if (tons && tons.length) {
      const voiAtual = vp.getProperties?.()?.voiRange ?? null
      const nova = janelaDeSeguranca(tons, voiAtual)
      if (nova) vp.setProperties?.({ voiRange: nova })
    }
  } catch {
    /* se nao der para ler os tons, segue com o padrao do Cornerstone */
  }
  vp.render()

  const B = tools.Enums.MouseBindings
  const grupo = tools.ToolGroupManager.createToolGroup(grupoId)!
  grupo.addViewport(viewportId, motorId)
  // N1-04: sem a escala confirmada, os mm da regua levam a marca sobre a imagem
  const textoDaRegua = (d: { cachedStats?: Record<string, { length?: number; unit?: string }> }, alvo: string) => {
    const { length, unit = '' } = d.cachedStats?.[alvo] ?? {}
    if (typeof length !== 'number' || !Number.isFinite(length)) return undefined
    return [comMarca(`${length.toFixed(2).replace('.', ',')} ${unit}`, unit.startsWith('mm') ? naoCalibrado : '')]
  }
  TODAS.forEach((n) => (n === 'regua' ? grupo.addTool(nomeMotor(n), { getTextLines: textoDaRegua, actions: SEM_TECLAS_DO_MOTOR }) : grupo.addTool(nomeMotor(n))))

  interface Medindo { isDrawing?: boolean; editData?: { newAnnotation?: boolean; annotation?: { annotationUID?: string } } | null; cancel?: (el: HTMLDivElement) => unknown; doneEditMemo?: () => void }
  const deMedir = () => (['regua', 'angulo'] as const)
    .map((n) => (grupo as unknown as { getToolInstance?: (nome: string) => Medindo | undefined }).getToolInstance?.(nomeMotor(n)))
  /** a ferramenta que esta no meio de uma medida nova neste quadro */
  const pelaMetade = () => deMedir().find((f) => f?.isDrawing && f.editData?.newAnnotation)
  const edicao = ligarMedidas({
    viewportId,
    elemento,
    imageIds,
    nomes: [nomeMotor('regua'), nomeMotor('angulo')],
    emDesenho: () => pelaMetade()?.editData?.annotation?.annotationUID ?? null,
    cancelarDesenho: () => {
      const f = pelaMetade()
      try { f?.cancel?.(elemento) } catch { /* o quadro ja fechou */ }
      f?.doneEditMemo?.() // senao a proxima medida herda o registro desta
    },
    soltarAjuste: () => {
      const f = deMedir().find((x) => x?.editData && !x.editData.newAnnotation)
      if (!f) return
      f.isDrawing = true // o motor so larga a que ele acha que esta sendo feita
      try { f.cancel?.(elemento) } catch { /* o quadro ja fechou */ }
      f.doneEditMemo?.()
    },
    naTela: (ponto) => (vp as unknown as { worldToCanvas: (p: number[]) => number[] }).worldToCanvas(ponto),
    irParaImagem: (i) => { if (i !== corteAtual()) irParaCorte(i) },
  })
  edicao.eventos.forEach((n) => core.eventTarget.addEventListener(n, edicao.aoEvento))

  // Botao esquerdo = ferramenta escolhida; a roda SEMPRE passa os cortes.
  // As medidas (regua/angulo) ficam PASSIVAS quando nao escolhidas: o desenho
  // continua visivel, mas so a ferramenta ativa cria/edita.
  const aplicarFerramenta = (novo: NomeFerramenta2d | 'nenhuma') => {
    TODAS.forEach((n) => {
      try { grupo.setToolPassive(nomeMotor(n)) } catch { /* ainda nao ativa */ }
    })
    // 'nenhuma' (liga/desliga): nada no botao esquerdo; a roda segue passando cortes
    if (novo === 'nenhuma') {
      grupo.setToolActive(nomeMotor('cortes'), { bindings: [{ mouseButton: B.Wheel }] })
      return
    }
    const bind =
      novo === 'cortes'
        ? [{ mouseButton: B.Primary }, { mouseButton: B.Wheel }]
        : [{ mouseButton: B.Primary }]
    grupo.setToolActive(nomeMotor(novo), { bindings: bind })
    if (novo !== 'cortes') grupo.setToolActive(nomeMotor('cortes'), { bindings: [{ mouseButton: B.Wheel }] })
  }
  aplicarFerramenta('janela')

  /** O motor ajusta a imagem ao quadro como se ela estivesse em pe. Deitada, a que nao e quadrada passava da
   *  borda, ate reabrir (RDX-342). O zoom da pessoa continua, na mesma proporcao */
  const caberGirada = (antes: number, agora: number) => {
    const { dimensions: d, spacing: e } = (vp.getImageData?.() ?? {}) as { dimensions?: number[]; spacing?: number[] }
    const [L, A] = [elemento.clientWidth, elemento.clientHeight]
    const escala = vp.getCamera?.()?.parallelScale
    if (!d || !L || !A || !escala) return
    const [largura, altura] = [d[0] * (e?.[0] ?? 1), d[1] * (e?.[1] ?? 1)]
    // em exame inclinado, o motor devolve 359,9999 no lugar de 0, e a imagem em pe passava por deitada (RDX-355)
    const altoParaCaber = (giro: number) => (Math.round(giro) % 180 === 0 ? Math.max(altura, largura * A / L) : Math.max(largura, altura * A / L))
    vp.setCamera?.({ parallelScale: escala * altoParaCaber(agora) / altoParaCaber(antes) })
  }

  const girar = (graus: number) => {
    const atual = typeof vp.getRotation === 'function' ? vp.getRotation() : 0
    const novo = (((atual + graus) % 360) + 360) % 360
    vp.setRotation(novo)
    caberGirada(atual, novo)
    vp.render()
  }

  // INVERTER cores (negativo): liga/desliga a inversao do StackViewport.
  const inverter = () => {
    const atual = vp.getProperties?.()?.invert ?? false
    vp.setProperties?.({ invert: !atual })
    vp.render()
  }

  // RESTAURAR: volta ao enquadramento e janela iniciais (zoom, mover, giro e
  // inversao). resetProperties limpa a VOI calculada, entao reaplicamos a
  // janela de seguranca para a imagem nao voltar preta (erro #2).
  const restaurar = () => {
    try { vp.resetProperties?.() } catch { /* sem resetProperties no runtime */ }
    try { vp.resetCamera?.() } catch { /* sem resetCamera no runtime */ }
    if (typeof vp.setRotation === 'function') vp.setRotation(0)
    try {
      const tons = vp.getImageData?.()?.scalarData
      if (tons && tons.length) {
        const nova = janelaDeSeguranca(tons, vp.getProperties?.()?.voiRange ?? null)
        if (nova) vp.setProperties?.({ voiRange: nova })
      }
    } catch { /* se nao der para ler os tons, segue com o padrao do Cornerstone */ }
    vp.render()
  }

  // PROJECAO imagem->tela (para a camada de marcacoes nativa). Usa a conversao
  // do proprio Cornerstone para a tela (worldToCanvas), entao acompanha
  // zoom/mover/giro automaticamente.
  const vpVista = vp as unknown as {
    getCurrentImageId?: (indice?: number) => string | undefined
    getImageData?: () => { dimensions?: number[]; origin?: number[]; spacing?: number[]; direction?: ArrayLike<number> } | undefined
    worldToCanvas: (world: number[]) => [number, number]
    canvasToWorld: (canvas: number[]) => number[]
  }
  const vista = (): VistaVisor2d | null => {
    const imageId = vpVista.getCurrentImageId?.()
    const desenhada = vpVista.getImageData?.()
    const dims = desenhada?.dimensions
    if (!imageId || !desenhada || !dims || dims.length < 2) return null
    const cols = dims[0]
    const rows = dims[1]
    // RDX-353: imageToWorldCoords e worldToImageCoords, do Cornerstone, usam a distancia entre LINHAS no sentido
    // da largura, e a entre colunas no da altura. Com pixel que nao e quadrado, a marcacao saia do lugar
    // Aqui, a conta usa o lugar e o pixel com que o motor desenhou esta imagem
    const { origin: canto = [0, 0, 0], spacing: [dx, dy] = [1, 1], direction: d = [1, 0, 0, 0, 1, 0] } = desenhada
    const [u, v] = [[d[0], d[1], d[2]], [d[3], d[4], d[5]]]
    const paraTela = (rx: number, ry: number): [number, number] | null => {
      try {
        // o canto do arquivo e o MEIO do primeiro pixel
        const [x, y] = [(rx * cols - 0.5) * dx, (ry * rows - 0.5) * dy]
        const p = vpVista.worldToCanvas([0, 1, 2].map((i) => canto[i] + u[i] * x + v[i] * y))
        return [p[0], p[1]]
      } catch {
        return null
      }
    }
    const telaParaImagem = (x: number, y: number): [number, number] | null => {
      try {
        const world = vpVista.canvasToWorld([x, y])
        if (!world || !cols || !rows) return null
        const ao = (eixo: ArrayLike<number>) => [0, 1, 2].reduce((t, i) => t + (world[i] - canto[i]) * eixo[i], 0)
        return [(ao(u) / dx + 0.5) / cols, (ao(v) / dy + 0.5) / rows]
      } catch {
        return null
      }
    }
    return { paraTela, telaParaImagem, largura: elemento.clientWidth, altura: elemento.clientHeight }
  }

  const assinarVista = (aoMudar: () => void): (() => void) => {
    const Ev = core.Enums.Events as unknown as Record<string, string>
    const nomes = [Ev.CAMERA_MODIFIED, Ev.IMAGE_RENDERED].filter(Boolean) as string[]
    nomes.forEach((n) => elemento.addEventListener(n, aoMudar))
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => aoMudar())
      ro.observe(elemento)
    }
    return () => {
      nomes.forEach((n) => elemento.removeEventListener(n, aoMudar))
      ro?.disconnect()
    }
  }

  // ENQUADRAMENTO (14/12/2026): quando o quadro muda de tamanho (ex.: cada
  // celula da grade tem um tamanho), o Cornerstone precisa redimensionar o
  // canvas e reenquadrar a imagem. Sem isto, a imagem fica cortada/fora de
  // escala no quadro. O motor e de todas as imagens abertas (RDX-311): ele mantem a
  // camera de todas, e so a DESTE quadro e reajustada (a imagem volta a caber nele). Antes,
  // reajustar todas desfaria o zoom das vizinhas.
  let roTamanho: ResizeObserver | null = null
  if (typeof ResizeObserver !== 'undefined') {
    roTamanho = new ResizeObserver(() => {
      try {
        const giro = vp.getRotation?.() ?? 0
        motor.resize(true, true)
        vp.resetCameraForResize?.()
        // reajustar a camera tambem desfazia o giro, e o curador podia girar (e gravar) de novo
        if (giro) {
          vp.setRotation(giro)
          caberGirada(0, giro)
        }
        vp.render()
      } catch { /* motor ja destruido */ }
    })
    roTamanho.observe(elemento)
  }

  // MEDIDAS (14/12/2026): le as anotacoes de regua (Length) e angulo (Angle)
  // deste visor para a calibracao pela linha. O Cornerstone guarda o resultado
  // em cachedStats: a distancia em `length` (+ `unit`: 'mm' se ha escala fisica,
  // senao 'px') e o angulo em `angle`. Mesma leitura usada na Estacao (cena.ts).
  const anotacoesDe = (tools as unknown as {
    annotation?: { state?: { getAnnotations?: (nome: string, el: HTMLElement) => unknown[] | undefined } }
  }).annotation?.state
  const lerMedidas = (nome: NomeFerramenta2d, tipo: 'distancia' | 'angulo'): Medida2d[] => {
    const lista = (anotacoesDe?.getAnnotations?.(nomeMotor(nome), elemento) ?? []) as {
      annotationUID?: string
      data?: { cachedStats?: Record<string, Record<string, number | string | undefined>> }
    }[]
    const saida: Medida2d[] = []
    for (const a of lista) {
      if (!a.annotationUID) continue
      const stats = Object.values(a.data?.cachedStats ?? {})[0] ?? {}
      if (tipo === 'distancia') {
        const v = stats.length
        saida.push({
          uid: a.annotationUID,
          tipo,
          valor: typeof v === 'number' && Number.isFinite(v) ? v : undefined,
          unidade: typeof stats.unit === 'string' ? stats.unit : undefined,
        })
      } else {
        const ang = stats.angle
        saida.push({
          uid: a.annotationUID,
          tipo,
          valor: typeof ang === 'number' && Number.isFinite(ang) ? ang : undefined,
          unidade: '°',
        })
      }
    }
    return saida
  }
  const medidas = (): Medida2d[] => [...lerMedidas('regua', 'distancia'), ...lerMedidas('angulo', 'angulo')]

  // NAVEGACAO DE CORTES (20/12/2026): a roda do mouse ja passa os cortes; estes
  // metodos deixam uma BARRA DE ROLAGEM controlar e acompanhar o corte atual
  // (tomografia/ressonancia no visor nativo).
  const vpCortes = vp as unknown as {
    getCurrentImageIdIndex?: () => number
    setImageIdIndex?: (i: number) => Promise<void> | void
  }
  const totalCortes = () => imageIds.length
  const corteAtual = () => {
    try { return vpCortes.getCurrentImageIdIndex?.() ?? 0 } catch { return 0 }
  }
  const irParaCorte = (indice: number) => {
    const i = Math.min(Math.max(0, Math.floor(indice)), Math.max(0, imageIds.length - 1))
    try { void vpCortes.setImageIdIndex?.(i) } catch { /* fora do intervalo / sem metodo */ }
  }
  const assinarCorte = (aoMudar: (indice: number) => void) => {
    const nome = (core.Enums.Events.STACK_NEW_IMAGE as unknown as string)
    const handler = () => aoMudar(corteAtual())
    elemento.addEventListener(nome, handler)
    return () => elemento.removeEventListener(nome, handler)
  }

  const perdeu = core.Enums.Events.WEBGL_CONTEXT_LOST as unknown as string
  const aoPerder = (ev: Event) => {
    if ((ev as CustomEvent<{ renderingEngineId?: string }>).detail?.renderingEngineId === motorId) aoPerderImagem?.()
  }
  core.eventTarget.addEventListener(perdeu, aoPerder)

  // RDX-324: o mesmo exame em dois quadros divide as medidas, mas o motor so redesenha o quadro em que a
  // pessoa mexe: no outro a regua parava no meio do arrasto, com o valor daquele instante. O aviso sai
  // depois da conta, e redesenhar nao gera outro aviso.
  const avisosDeMedida = ['ANNOTATION_MODIFIED', 'ANNOTATION_COMPLETED', 'ANNOTATION_REMOVED']
    .map((n) => (tools.Enums.Events as unknown as Record<string, string>)?.[n]).filter(Boolean)
  const aoMudarMedida = (ev: Event) => {
    const d = (ev as CustomEvent<{ viewportId?: string; annotation?: { metadata?: { toolName?: string } } }>).detail
    if (d?.viewportId === viewportId || ![nomeMotor('regua'), nomeMotor('angulo')].includes(d?.annotation?.metadata?.toolName ?? '')) return
    try { tools.utilities.triggerAnnotationRender(elemento) } catch { /* quadro fechando */ }
  }
  avisosDeMedida.forEach((n) => core.eventTarget.addEventListener(n, aoMudarMedida))

  const destruir = () => {
    edicao.eventos.forEach((n) => core.eventTarget.removeEventListener(n, edicao.aoEvento))
    edicao.desligar()
    avisosDeMedida.forEach((n) => core.eventTarget.removeEventListener(n, aoMudarMedida))
    core.eventTarget.removeEventListener(perdeu, aoPerder) // fechar tambem solta a area: nao e queda
    try { roTamanho?.disconnect() } catch { /* ja desconectado */ }
    try { tools.ToolGroupManager.destroyToolGroup(grupoId) } catch { /* ja destruido */ }
    sairDoMotor2d(motor, viewportId)
  }

  return { aplicarFerramenta, girar, inverter, restaurar, vista, assinarVista, medidas, edicao, totalCortes, corteAtual, irParaCorte, assinarCorte, destruir }
}
