/**
 * DESFAZER E APAGAR MEDIDAS DO VISOR 2D (RDX-339, 01/01/2027).
 *
 * O historico do Cornerstone e um so para a pagina: Ctrl+Z num quadro tirava a regua de outro. Aqui cada
 * quadro anota o que foi feito NELE: a medida que nasceu, mudou de lugar ou saiu, com a posicao de antes
 * e a de depois. Com o mesmo exame em dois quadros a medida e a mesma nos dois, e o passo fica no quadro
 * em que a pessoa mexeu.
 */
import { tools } from './motor'

interface Alcas { points?: number[][]; textBox?: Record<string, unknown> }
interface Anotacao { annotationUID: string; invalidated?: boolean; metadata?: { toolName?: string; referencedImageId?: string }; data?: { handles?: Alcas; cachedStats?: object } }
type Posicao = { points?: number[][]; textBox?: Record<string, unknown> }
/** um passo: a mesma medida antes e depois. null = nao existia */
export interface PassoDeMedida { uid: string; medida: unknown; antes: Posicao | null; depois: Posicao | null }

/** o motor espera isto depois do clique, para saber se e duplo; so entao a medida clicada fica escolhida */
const ESPERA_DO_CLIQUE_MS = 450

/** RDX-352: um clique que tremeu, ou um toque so, deixava na imagem uma medida de 0,00 mm */
const QUASE_NADA_PX = 3

/** em que quadro a pessoa mexeu por ultimo: o passo e dele */
let quadroDoGesto = ''
/** em que quadro a pessoa esta: mexeu na imagem, ou nos botoes dele */
let quadroDaPessoa = ''
/** os quadros abertos: o mesmo exame pode estar em mais de um */
const quadros = new Map<string, { elemento: HTMLElement; anotar: () => void; emDesenho: () => string | null; desistir: () => boolean }>()
/** a medida pela metade e de um quadro so, mas o motor a guarda na lista de todos */
const pelaMetadeEmAlgum = (uid: string) => [...quadros.values()].some((q) => q.emDesenho() === uid)

const posicao = (a: Anotacao): Posicao => structuredClone({ points: a.data?.handles?.points, textBox: a.data?.handles?.textBox })
/** o lugar do texto so conta depois que a pessoa o arrasta: antes, e o motor que o poe, ao desenhar */
const resumo = (p: Posicao | null) => JSON.stringify([p?.points, p?.textBox?.hasMoved ? p.textBox.worldPosition : null])
const igual = (a: Posicao | null, b: Posicao | null) => resumo(a) === resumo(b)

export function ligarMedidas({ viewportId, elemento, imageIds, nomes, emDesenho, cancelarDesenho, soltarAjuste, naTela, irParaImagem }: {
  viewportId: string
  elemento: HTMLElement
  imageIds: string[]
  /** as ferramentas de medir, com o nome do motor */
  nomes: string[]
  /** a medida que ainda esta sendo feita (faltam pontos) */
  emDesenho: () => string | null
  /** desiste dela, e o motor fica pronto para a proxima */
  cancelarDesenho: () => void
  /** larga a medida pronta que esta sendo arrastada: ela fica onde estava naquele instante */
  soltarAjuste: () => void
  /** o ponto do exame, em pontos da tela */
  naTela: (ponto: number[]) => number[]
  irParaImagem: (indice: number) => void
}) {
  const estado = tools.annotation?.state as unknown as {
    getAllAnnotations?: () => Anotacao[]
    addAnnotation?: (a: Anotacao, el: HTMLElement) => void
    removeAnnotation?: (uid: string) => void
  } | undefined
  const escolha = tools.annotation?.selection as unknown as { setAnnotationSelected?: (uid: string, sim?: boolean) => void; isAnnotationSelected?: (uid: string) => boolean } | undefined
  const deste = new Set(imageIds)
  const daqui = () => (estado?.getAllAnnotations?.() ?? []).filter((a) => deste.has(a.metadata?.referencedImageId ?? '') && nomes.includes(a.metadata?.toolName ?? '') && a.annotationUID !== emDesenho() && !pelaMetadeEmAlgum(a.annotationUID))
  let conhecidas = new Map<string, { a: Anotacao; p: Posicao }>()
  const anotar = () => { conhecidas = new Map(daqui().map((a) => [a.annotationUID, { a, p: posicao(a) }])) }
  anotar()

  const ouvintes = new Set<(passos: PassoDeMedida[]) => void>()
  const avisar = (passos: PassoDeMedida[]) => ouvintes.forEach((o) => o(passos))
  const escolher = (uid: string) => { try { escolha?.setAnnotationSelected?.(uid) } catch { /* a medida ja saiu */ } }
  const redesenhar = () => quadros.forEach((q) => { try { tools.utilities.triggerAnnotationRender(q.elemento as HTMLDivElement) } catch { /* quadro fechando */ } })

  const quaseNula = (a?: Anotacao) => {
    const p = (a?.data?.handles?.points ?? []).map(naTela)
    return p.length > 0 && p.every(([x, y]) => Math.hypot(x - p[0][0], y - p[0][1]) < QUASE_NADA_PX)
  }

  const desistir = (): boolean => {
    const uid = emDesenho()
    if (!uid) return false
    cancelarDesenho()
    estado?.removeAnnotation?.(uid)
    anotar()
    redesenhar()
    avisar([])
    return true
  }
  quadros.set(viewportId, { elemento, anotar, emDesenho, desistir })

  let apertado = false
  let noToque = false
  const terminadas = new Set<string>()
  const FEITA = (tools.Enums.Events as unknown as Record<string, string>)?.ANNOTATION_COMPLETED
  let apertouEm = -ESPERA_DO_CLIQUE_MS
  let hora: ReturnType<typeof setTimeout> | null = null
  /** compara com o que havia: o que mudou foi a pessoa que fez, neste quadro ou em outro */
  function conferir() {
    hora = null
    if (apertado) return
    // com o mouse, um clique comeca a medida e o outro termina. O dedo nao passeia entre os dois
    const comecada = emDesenho()
    if (noToque && comecada && quaseNula(estado?.getAllAnnotations?.().find((a) => a.annotationUID === comecada))) { desistir(); return }
    const antes = conhecidas
    if (quadroDoGesto === viewportId) {
      // so a que a pessoa acabou de terminar: uma pequena que ja existia, vista sem zoom, fica
      const nulas = daqui().filter((a) => terminadas.has(a.annotationUID) && !antes.has(a.annotationUID) && quaseNula(a))
      nulas.forEach((a) => estado?.removeAnnotation?.(a.annotationUID))
      if (nulas.length) redesenhar()
    }
    terminadas.clear()
    anotar()
    const passos: PassoDeMedida[] = []
    if (quadroDoGesto === viewportId) {
      for (const [uid, { a, p }] of conhecidas) {
        const era = antes.get(uid)
        if (era && igual(era.p, p)) continue
        passos.push({ uid, medida: a, antes: era?.p ?? null, depois: p })
      }
      for (const [uid, { a, p }] of antes) if (!conhecidas.has(uid)) passos.push({ uid, medida: a, antes: p, depois: null })
      const ultima = passos.filter((x) => x.depois).at(-1)
      if (ultima) escolher(ultima.uid) // a que acabou de ser feita, ou movida, e a escolhida
    }
    avisar(passos)
  }
  const agendar = () => { hora ??= setTimeout(conferir, 0) }
  const aoEvento = (e?: Event) => {
    const uid = e?.type === FEITA ? (e as CustomEvent<{ annotation?: Anotacao }>).detail?.annotation?.annotationUID : undefined
    if (uid) terminadas.add(uid)
    agendar()
  }
  // RDX-347: o clique que so leva a pessoa a outro quadro nao comeca uma medida nele. Arrastar mede, e clicar
  // numa medida a escolhe. No quadro em que ela ja esta, um clique comeca e o outro termina
  let chegouAqui: number[] | null = null
  const areaToda = elemento.closest?.('[data-testid="visor-nativo-2d"]') ?? elemento
  const aoChegar = (e: Event) => {
    const { clientX, clientY } = e as PointerEvent
    // o mesmo clique tambem da o foco ao quadro, logo depois
    if (e.type === 'pointerdown') chegouAqui = quadroDaPessoa && quadroDaPessoa !== viewportId && quadros.has(quadroDaPessoa) ? [clientX, clientY] : null
    quadroDaPessoa = viewportId
  }
  const soChegou = (e: Event) => {
    const de = chegouAqui
    chegouAqui = null
    if (!de || e.type !== 'pointerup' || Math.hypot((e as PointerEvent).clientX - de[0], (e as PointerEvent).clientY - de[1]) >= QUASE_NADA_PX) return
    const gesto = apertouEm
    // o motor so comeca a medida depois de saber que nao foi clique duplo; antes do Delete, que espera um pouco mais
    setTimeout(() => { if (apertouEm === gesto) desistir() }, Math.max(0, apertouEm + ESPERA_DO_CLIQUE_MS - 20 - performance.now()))
  }
  const aoApertar = (e: Event) => {
    // RDX-345: com uma medida pela metade em outro quadro, o motor nao comeca a deste
    quadros.forEach((q, id) => { if (id !== viewportId) q.desistir() })
    noToque = (e as PointerEvent).pointerType === 'touch'
    quadroDoGesto = viewportId; apertado = true; apertouEm = performance.now()
  }
  const aoSoltar = (e: Event) => { if (apertado) { apertado = false; soChegou(e); agendar() } }
  areaToda.addEventListener('pointerdown', aoChegar, true)
  areaToda.addEventListener('focusin', aoChegar)
  elemento.addEventListener('pointerdown', aoApertar, true)
  // na janela, e no fim: o motor ainda vai fechar a medida com este mesmo soltar
  globalThis.addEventListener?.('pointerup', aoSoltar)
  globalThis.addEventListener?.('pointercancel', aoSoltar)

  const eventos = ['ANNOTATION_COMPLETED', 'ANNOTATION_MODIFIED', 'ANNOTATION_REMOVED', 'ANNOTATION_SELECTION_CHANGE'].map((n) => (tools.Enums.Events as unknown as Record<string, string>)?.[n]).filter(Boolean)
  return {
    eventos,
    aoEvento,
    temMedidas: () => conhecidas.size > 0,
    escolhida: () => [...conhecidas.keys()].find((uid) => escolha?.isAnnotationSelected?.(uid)) ?? null,
    /** anota ja o que a pessoa acabou de fazer, antes de desfazer */
    emDia() { if (hora) { clearTimeout(hora); conferir() } },
    emDesenho: () => emDesenho() !== null,
    /** com uma medida pela metade, desfazer e apagar sao so dela: as prontas ficam. false = nao havia */
    cancelarDesenho: desistir,
    /** leva a medida para como estava antes (ou depois) do passo. false = nao ha mais o que fazer com ele */
    aplicar({ uid, medida, antes, depois }: PassoDeMedida, paraTras: boolean): boolean {
      const [alvo, outra] = paraTras ? [antes, depois] : [depois, antes]
      const atual = daqui().find((a) => a.annotationUID === uid)
      // mudou, ou saiu, por outro quadro com o mesmo exame: o passo de ca nao vale mais
      if (!atual !== !outra || (atual && !igual(posicao(atual), outra))) return false
      if (!alvo) {
        try { escolha?.setAnnotationSelected?.(uid, false) } catch { /* nao estava escolhida */ }
        estado?.removeAnnotation?.(uid)
      } else {
        const a = atual ?? (medida as Anotacao)
        a.data = { ...a.data, handles: { ...a.data?.handles, ...structuredClone(alvo) }, cachedStats: {} } // o motor faz a conta de novo
        a.invalidated = true
        if (!atual) estado?.addAnnotation?.(a, elemento)
        escolher(uid)
      }
      // ao corte dela, para a pessoa ver o que voltou ou saiu
      const i = imageIds.indexOf((medida as Anotacao).metadata?.referencedImageId ?? '')
      if (i >= 0) irParaImagem(i)
      quadros.forEach((q) => q.anotar())
      redesenhar()
      avisar([])
      return true
    },
    /** quanto falta para a medida que a pessoa acabou de clicar ser a escolhida */
    falta: () => Math.max(0, apertouEm + ESPERA_DO_CLIQUE_MS - performance.now()),
    /** o passo de apagar a medida, para `aplicar` e para o desfazer */
    passoDeApagar(uid: string): PassoDeMedida | null {
      const c = conhecidas.get(uid)
      return c ? { uid, medida: c.a, antes: c.p, depois: null } : null
    },
    assinar(o: (passos: PassoDeMedida[]) => void) { ouvintes.add(o); return () => { ouvintes.delete(o) } },
    /** trocar de imagem ou de layout com a medida pela metade travava a ferramenta na pagina toda (RDX-345) */
    desligar() {
      desistir()
      soltarAjuste() // e arrastar uma pronta, tambem (RDX-352)
      if (hora) clearTimeout(hora)
      quadros.delete(viewportId)
      areaToda.removeEventListener('pointerdown', aoChegar, true)
      areaToda.removeEventListener('focusin', aoChegar)
      elemento.removeEventListener('pointerdown', aoApertar, true)
      globalThis.removeEventListener?.('pointerup', aoSoltar)
      globalThis.removeEventListener?.('pointercancel', aoSoltar)
      ouvintes.clear()
    },
  }
}
export type MedidasDoQuadro = Pick<ReturnType<typeof ligarMedidas>, 'temMedidas' | 'escolhida' | 'aplicar' | 'emDesenho' | 'cancelarDesenho' | 'emDia' | 'falta' | 'passoDeApagar' | 'assinar'>
