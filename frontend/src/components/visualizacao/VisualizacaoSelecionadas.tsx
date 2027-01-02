'use client'

/**
 * NOVA TELA DE VISUALIZACAO DAS SELECIONADAS (05/12/2026, Documento Mestre
 * partes 3 e 6). Ocupa a tela inteira:
 *
 *  - ESQUERDA (65%, ajustavel arrastando a divisoria): as imagens, de inicio
 *    em 2x2 (tambem 1x1 e 1x2); clicar numa imagem a escolhe. As marcacoes do
 *    curador sao desenhadas pelo proprio Radix.
 *  - DIREITA (35%): dois modos -
 *      1. "Curadoria": a ficha completa da imagem escolhida;
 *      2. "Estrutura marcada": cada marcacao, a imagem so com ela, o que e
 *         (achado e dente), como se reconhece na radiografia (ficha do
 *         achado / VTRI) e as informacoes complementares da curadoria.
 *  - "Trabalhar com a imagem" (parte 6): abre o visualizador completo da
 *    imagem escolhida, com a Estacao para a tomografia,
 *    com todas as ferramentas que ja existiam (nada se perde).
 *
 * Os textos seguem o idioma escolhido (next-intl); as listas da curadoria
 * (achados, estruturas, qualidade) ja sao traduzidas. Textos livres do
 * curador continuam no idioma em que foram escritos (ver diagnostico).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Circle, Columns2, Eye, EyeOff, Grid2x2, Info, Lightbulb, Maximize2, Minimize2, MoreHorizontal, Move, Paintbrush, PanelRightClose, PanelRightOpen, Palette, PenLine, RotateCcw, RotateCw, Shapes, Square, SquareDashed, SunMedium, Trash2, Wrench, X, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react'
import ImagemPrincipalMarcada from '../detalhe/ImagemPrincipalMarcada'
import MiniaturaImagem from '../MiniaturaImagem'
import EtiquetaMarcacoes from '../visualizador/EtiquetaMarcacoes'
import { TextoDefinicao, useDefinicaoAchado, useNomeDente } from '../visualizador/DefinicaoAchado'
import { textoMarcacao, dentesDaMarcacao, useDescricaoCuradoria } from '../../lib/descricaoCuradoria'
import type { ItemSequencia } from '../VisualizadorSequencial'
import { ehVolumetrica } from '../../lib/volumetrica'
import VisualizadorNativo2D, { type VisorNativoHandle } from '../visualizador/VisualizadorNativo2D'
import AcoesSelecao from '../pesquisa/AcoesSelecao'
import AnotacoesImagem from '../detalhe/AnotacoesImagem'
import { useMarcacoesPessoais } from '../../lib/marcacoesPessoais'
import { type Marcacao, type TipoMarcacao } from '../../lib/marcacoes'
import BuscaDescritorMarcacao from './BuscaDescritorMarcacao'
import { usePinturaNaGrade } from '../segmentacao/PinturaNaGrade'
import PintorSegmentacao, { type PintorHandle } from '../segmentacao/PintorSegmentacao'
import { BannerRecadoPlano, BOTAO_APAGADO, useRecadoPlano } from '../RecadoPlano'
import CalibrarMedidas from '../estacao/CalibrarMedidas'
import type { InfoCalibracao2d } from '../../lib/estacao/pilha2d'
import type { Medida } from '../../lib/estacao/cena'
import { ALTERNAR_DESLIGADO, ALTERNAR_LIGADO, FOCO, FUNDO, VIDRO } from '../estacao/estilo'

export type GradeVisualizacao = '1x1' | '1x2' | '2x2'
const CELULAS: Record<GradeVisualizacao, number> = { '1x1': 1, '1x2': 2, '2x2': 4 }
const LARGURA_INICIAL = 65
const LARGURA_MIN = 45
const LARGURA_MAX = 80

// Icone de cada modo do painel (as abas "Curadoria/Estrutura marcada" viram
// icones; o texto segue no title/aria-label). Pedido 14/12.
const ICONE_MODO: Record<'curadoria' | 'estrutura', LucideIcon> = {
  curadoria: Info,
  estrutura: SquareDashed,
}

export default function VisualizacaoSelecionadas({
  itens,
  indiceInicial = 0,
  onFechar,
  onTrabalhar,
  podeCalibrar = false,
  podePintar = true,
  podeVolumetria = true,
}: {
  itens: ItemSequencia[]
  indiceInicial?: number
  onFechar: () => void
  /** "Trabalhar com a imagem": abre o visualizador completo nesta imagem */
  onTrabalhar: (indice: number) => void
  /** curador/administrador: pode calibrar as medidas da radiografia 2D */
  podeCalibrar?: boolean
  /** PLANO (21/12/2026): o paint é do plano Pago; false esconde o pincel. */
  podePintar?: boolean
  /** PLANO (21/12/2026): a volumetria é do plano Workstation; false esconde o 3D. */
  podeVolumetria?: boolean
}) {
  const t = useTranslations('VisualizacaoSelecionadas')
  const descrever = useDescricaoCuradoria()
  const nomeDente = useNomeDente()
  const { recado: recadoPlano, avisar: avisarPlano, limpar: limparRecadoPlano } = useRecadoPlano()
  const { abertas, alternar } = useDefinicaoAchado()
  const [grade, setGrade] = useState<GradeVisualizacao>(() => (itens.length === 1 ? '1x1' : itens.length === 2 ? '1x2' : '2x2'))
  // "ampliar em tela cheia" (pedido do Luciano 16/12): guarda o layout de onde
  // viemos (2x2/1x2) para o "minimizar" voltar exatamente para ele.
  const [gradeAnterior, setGradeAnterior] = useState<GradeVisualizacao>('2x2')
  // "retrair tudo" (pedido do Luciano): esconde TODOS os controles sobre a
  // imagem de uma vez - os âmbar (girar/holofote/info/marcações/pincel/tamanho
  // real), o "+ Anotação" e a barra do visor nativo - deixando só o punho
  const [retraido, setRetraido] = useState(false)
  const porPagina = CELULAS[grade]
  const [ativo, setAtivo] = useState(Math.min(Math.max(0, indiceInicial), Math.max(0, itens.length - 1)))
  const [pagina, setPagina] = useState(() => Math.floor(Math.min(Math.max(0, indiceInicial), Math.max(0, itens.length - 1)) / porPagina))
  const [modo, setModo] = useState<'curadoria' | 'estrutura'>('curadoria')
  // painel da direita recolhivel (pedido 14/12): as imagens ocupam a tela toda
  // painel FECHADO por padrao (14/12): a caixa de informacoes abre pela "i" na
  // imagem, ocupando metade da tela ao lado da grade (50/50).
  const [painelAberto, setPainelAberto] = useState(false)
  // "i" da imagem: abre a curadoria em 50/50 (ou fecha, se ja aberta)
  function alternarInfo() {
    if (painelAberto) { setPainelAberto(false); return }
    setModo('curadoria')
    setLargura(50)
    setPainelAberto(true)
  }
  // ref do visor nativo do quadro EM FOCO, para o botao de girar (so na tela)
  const nativoRef = useRef<VisorNativoHandle>(null)
  // holofote: escurece a imagem fora das marcacoes no quadro em foco (14/12)
  const [holofote, setHolofote] = useState(false)
  // SELECAO PARA IMPRESSAO/ACOES (pedido 14/12): comeca com todas marcadas
  // (a tela ja abre com as imagens escolhidas); o curador desmarca o que nao
  // quer. O rodape liga essa selecao as acoes (Salvar como/Baixar/Enviar).
  const [selImpressao, setSelImpressao] = useState<Set<number>>(() => new Set(itens.map((i) => i.curation_id)))
  function alternarImpressao(cid: number) {
    setSelImpressao((atual) => {
      const nova = new Set(atual)
      if (nova.has(cid)) nova.delete(cid)
      else nova.add(cid)
      return nova
    })
  }
  // quadradinho de selecao no canto de cada quadro. E um botao IRMAO (nunca
  // aninhado dentro do botao de escolher) - botao dentro de botao e HTML
  // invalido. stopPropagation para marcar sem trocar o foco do quadro.
  const caixaSelecao = (cid: number) => {
    const sel = selImpressao.has(cid)
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); alternarImpressao(cid) }}
        aria-pressed={sel}
        title={t('selecionarImpressao')}
        aria-label={t('selecionarImpressao')}
        // sem-vidro: sem ele, a regra global `.botao-vidro` (button.bg-brand)
        // forcava position:relative quando SELECIONADO (bg-brand), jogando o
        // checkbox para o meio/topo do quadro em vez do canto (auditoria,
        // 18/12). Com sem-vidro ele fica sempre no canto inferior direito.
        className={`sem-vidro absolute bottom-2 right-2 z-20 flex h-6 w-6 items-center justify-center rounded-md border transition ${sel ? 'border-brand-300 bg-brand text-white' : 'border-white/60 bg-black/60 text-transparent hover:text-white/50'} ${FOCO}`}
      >
        <Check aria-hidden="true" className="h-4 w-4" />
      </button>
    )
  }
  // "i" (informacoes da curadoria) no canto superior esquerdo do quadro em foco,
  // junto dos outros controles da imagem. Abre a caixa ao lado (50/50).
  const botaoInfo = () => (
    <button
      type="button"
      onClick={alternarInfo}
      aria-pressed={painelAberto}
      title={t('painel')}
      aria-label={t('painel')}
      className={`pointer-events-auto flex items-center justify-center rounded-md border p-1.5 ${painelAberto ? 'border-amber-300 bg-amber-300/25 text-amber-100' : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'} ${FOCO}`}
    >
      <Info aria-hidden="true" className="h-4 w-4" />
    </button>
  )
  const [marcacoes, setMarcacoes] = useState(true)
  const [escolhida, setEscolhida] = useState(0)
  // "Marcacoes" como icone AMBAR ao lado do "i" (pedido 14/12): liga/desliga as
  // marcacoes do curador sobre a imagem, na MESMA COR do "i".
  const botaoMarcacoes = () => (
    <button
      type="button"
      onClick={() => setMarcacoes((v) => !v)}
      aria-pressed={marcacoes}
      title={t('marcacoesDica')}
      aria-label={t('marcacoes')}
      className={`pointer-events-auto flex items-center justify-center rounded-md border p-1.5 ${marcacoes ? 'border-amber-300 bg-amber-300/25 text-amber-100' : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'} ${FOCO}`}
    >
      <Shapes aria-hidden="true" className="h-4 w-4" />
    </button>
  )
  // ESTRUTURAS PINTADAS (14/12): mostra/esconde as estruturas que o curador
  // pintou (coloridas) sobre a imagem. As mascaras sao buscadas no 1o clique
  // (usePinturaNaGrade). Icone AMBAR, ao lado do "i"/marcacoes.
  // PR 3 (20/12/2026): TODOS pintam na camada PESSOAL no Image Studio; o overlay
  // mostra a MINHA pintura pessoal. O curador publica no acervo pelo botão do pincel.
  const pintura = usePinturaNaGrade(true)
  const botaoEstruturas = (cid: number) => {
    const ligado = pintura.visivel(cid)
    return (
      <button
        type="button"
        onClick={() => pintura.alternar(cid)}
        aria-pressed={ligado}
        title={t('estruturasDica')}
        aria-label={t('estruturas')}
        className={`pointer-events-auto flex items-center justify-center rounded-md border p-1.5 ${ligado ? 'border-amber-300 bg-amber-300/25 text-amber-100' : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'} ${FOCO}`}
      >
        <Palette aria-hidden="true" className="h-4 w-4" />
      </button>
    )
  }
  // MODO PINTURA (etapa 2, 14/12): curador/admin pinta estruturas no proprio
  // Studio (abre o PintorSegmentacao no lugar da imagem). So aparece para quem
  // pode (podeCalibrar = curador/administrador).
  const [pintando, setPintando] = useState(false)
  // Barra do pincel (14/12/2026): brilho/contraste da imagem de fundo (ajuste
  // de exibicao, ajuda a enxergar a estrutura ao pintar) e popover de ajuste.
  const [brilho, setBrilho] = useState(1)
  const [contraste, setContraste] = useState(1)
  const [ajustePintura, setAjustePintura] = useState(false)
  const [moverPincel, setMoverPincel] = useState(false)
  const pintorRef = useRef<PintorHandle>(null)
  const botaoPintar = () => (
    <button
      type="button"
      onClick={() => (podePintar ? setPintando(true) : avisarPlano('Pago'))}
      title={t('pintarDica')}
      aria-label={t('pintar')}
      className={`pointer-events-auto flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO} ${podePintar ? '' : BOTAO_APAGADO}`}
    >
      <Paintbrush aria-hidden="true" className="h-4 w-4" />
    </button>
  )
  const [largura, setLargura] = useState(LARGURA_INICIAL)
  const areaRef = useRef<HTMLDivElement>(null)
  const arrastando = useRef(false)

  const paginas = Math.max(1, Math.ceil(itens.length / porPagina))
  const naPagina = useMemo(() => itens.slice(pagina * porPagina, pagina * porPagina + porPagina), [itens, pagina, porPagina])
  // Indices das imagens 2D (nao-volumetricas) - as unicas que podem ser
  // pintadas. A barra do pincel navega so entre elas (14/12/2026).
  const indicesPintaveis = useMemo(() => itens.flatMap((it, i) => (ehVolumetrica(it) ? [] : [i])), [itens])
  const item = itens[ativo]
  const lista = item?.marcacoes ?? []
  // MARCACOES PESSOAIS (16/12/2026, item 6): seta/oval/retangulo do proprio
  // usuario sobre a imagem em foco, com descritor oficial opcional "so como
  // apoio". Pessoais e separadas da curadoria (ver lib/marcacoesPessoais). O
  // desenho em si usa o modo do visor nativo (permitirDesenho/onCriarMarcacao).
  // Em tomografia, cada uma guarda o corte em que foi feita (RDX-330).
  const pessoais = useMarcacoesPessoais(item?.curation_id ?? null)
  const [pessoalNaoSalva, setPessoalNaoSalva] = useState<number | null>(null) // o numero da imagem
  const [marcandoPessoal, setMarcandoPessoal] = useState(false)
  // forma escolhida para desenhar (null = nenhuma); marcacao pessoal selecionada
  // (para abrir o descritor dela, sem um painel sempre aparente)
  const [formaPessoal, setFormaPessoal] = useState<TipoMarcacao | null>(null)
  const [selPessoalId, setSelPessoalId] = useState<number | null>(null)
  const botaoMarcarPessoal = () => (
    <button
      type="button"
      data-abre-formas
      onClick={() => setMarcandoPessoal((v) => { const n = !v; if (!n) { setFormaPessoal(null); setSelPessoalId(null) } return n })}
      aria-pressed={marcandoPessoal}
      title={t('marcarPessoalDica')}
      aria-label={t('marcarPessoal')}
      className={`pointer-events-auto flex items-center justify-center rounded-md border p-1.5 ${marcandoPessoal ? 'border-amber-300 bg-amber-300/25 text-amber-100' : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'} ${FOCO}`}
    >
      <PenLine aria-hidden="true" className="h-4 w-4" />
    </button>
  )
  // RDX-334: no quadro pequeno do celular os botoes nao cabem ao lado das ferramentas. Eles ficam num
  // menu, que abre por cima do quadro inteiro e fecha ao escolher a forma de desenhar
  const observador = useRef<ResizeObserver | null>(null)
  const [pequeno, setPequeno] = useState(false)
  const medirQuadro = useCallback((quadro: HTMLDivElement | null) => {
    observador.current?.disconnect()
    if (!quadro || typeof ResizeObserver === 'undefined') return
    observador.current = new ResizeObserver(() => setPequeno(quadro.clientWidth > 0 && (quadro.clientWidth < 300 || quadro.clientHeight < 200)))
    observador.current.observe(quadro)
  }, [])
  const [menuAberto, setMenuAberto] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const maisRef = useRef<HTMLButtonElement | null>(null)
  const menuFechouEm = useRef(0)
  const fecharMenu = useCallback(() => {
    menuFechouEm.current = Date.now()
    setMenuAberto(false)
    requestAnimationFrame(() => maisRef.current?.focus()) // o foco volta para quem abriu
  }, [])
  const ativoId = item?.curation_id
  useEffect(() => { setMenuAberto(false) }, [pequeno, ativoId])
  useEffect(() => { if (menuAberto) menuRef.current?.querySelector('button')?.focus() }, [menuAberto])
  const menuAbertoRef = useRef(false)
  menuAbertoRef.current = menuAberto
  // FORMAS como ICONES no topo (pedido 16/12): oval/retangulo/seta ao lado do
  // "Marcar", em vez dos botoes de texto no rodape do visor.
  const ICONE_FORMA: Record<TipoMarcacao, LucideIcon> = { oval: Circle, retangulo: Square, seta: ArrowUpRight }
  const iconesFormaPessoal = () => (['oval', 'retangulo', 'seta'] as TipoMarcacao[]).map((f) => {
    const Icone = ICONE_FORMA[f]
    const ativo = formaPessoal === f
    return (
      <button
        key={f}
        type="button"
        onClick={() => setFormaPessoal((v) => (v === f ? null : f))}
        aria-pressed={ativo}
        title={t(`forma.${f}`)}
        aria-label={t(`forma.${f}`)}
        className={`pointer-events-auto flex items-center justify-center rounded-md border p-1.5 ${ativo ? 'border-amber-300 bg-amber-400 text-slate-900' : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'} ${FOCO}`}
      >
        <Icone aria-hidden="true" className="h-4 w-4" />
      </button>
    )
  })
  const marcacao = lista[Math.min(escolhida, Math.max(0, lista.length - 1))]
  // marcacao pessoal selecionada (para a barrinha do descritor aparecer so dela)
  const pessoalSelIdx = pessoais.lista.findIndex((mp) => mp.anotacaoId === selPessoalId)
  const pessoalSel = pessoalSelIdx >= 0 ? pessoais.lista[pessoalSelIdx] : null

  // CALIBRACAO 2D (14/12/2026): o visor nativo informa a serie/calibracao da
  // imagem ativa; o curador calibra as medidas (mm) aqui, reusando o painel e o
  // backend da Estacao. So vale para a imagem 2D em foco (unico visor montado).
  const ativo2d = !!item && !ehVolumetrica(item)
  const [infoCalib, setInfoCalib] = useState<InfoCalibracao2d | null>(null)
  const [medidasCalib, setMedidasCalib] = useState<Medida[]>([])
  // Nao zeramos infoCalib ao trocar de imagem: o visor remonta pela `key` e
  // reinforma via aoInfoCalibracao; e a exibicao do painel ja e travada por
  // `ativo2d` (nao aparece em tomografia). Alem disso, efeitos do filho rodam
  // antes dos do pai, entao um reset aqui apagaria a info recem-informada.
  useEffect(() => {
    if (!podeCalibrar || !ativo2d || !painelAberto || modo !== 'curadoria') return
    const ler = () => {
      const ms = nativoRef.current?.medidas() ?? []
      setMedidasCalib(ms.map((m) => ({ uid: m.uid, tipo: m.tipo, plano: null, texto: '', valorMm: m.valor })))
    }
    ler()
    const id = window.setInterval(ler, 600)
    return () => window.clearInterval(id)
  }, [podeCalibrar, ativo2d, painelAberto, modo, item?.curation_id])

  const irPara = useCallback((indice: number) => {
    const alvo = Math.min(Math.max(0, indice), itens.length - 1)
    setAtivo(alvo)
    setPagina(Math.floor(alvo / porPagina))
    setEscolhida(0)
  }, [itens.length, porPagina])

  function mudarGrade(nova: GradeVisualizacao) {
    setGrade(nova)
    setPagina(Math.floor(ativo / CELULAS[nova]))
  }

  // AMPLIAR EM TELA CHEIA (pedido 16/12): o usuario escolhe QUAL dos quadros
  // quer ver grande - clicar no "ampliar" de um quadro foca aquele e vai para
  // 1x1 (tela cheia da imagem). Guarda o layout atual para o "minimizar" voltar.
  function ampliarTela(indice: number) {
    if (grade !== '1x1') setGradeAnterior(grade)
    setAtivo(indice)
    setEscolhida(0)
    mudarGrade('1x1')
  }
  // MINIMIZAR: volta do 1x1 para o layout de onde veio (ex.: 2x2). O mesmo
  // controle do "ampliar" vira "minimizar" quando ja esta em tela cheia.
  function minimizarTela() {
    const voltar = gradeAnterior === '1x1' ? (itens.length >= 3 ? '2x2' : itens.length === 2 ? '1x2' : '1x1') : gradeAnterior
    mudarGrade(voltar)
  }

  // teclado: Esc fecha; setas passam a imagem escolhida
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null
      if (alvo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) return
      if (e.key === 'Escape' && menuAbertoRef.current) fecharMenu()
      else if (e.key === 'Escape') onFechar()
      else if (e.key === 'ArrowRight') irPara(ativo + 1)
      else if (e.key === 'ArrowLeft') irPara(ativo - 1)
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [ativo, irPara, onFechar])

  // divisoria arrastavel entre as imagens e o painel (parte 3.2)
  useEffect(() => {
    function mover(e: PointerEvent) {
      if (!arrastando.current || !areaRef.current) return
      const r = areaRef.current.getBoundingClientRect()
      if (!r.width) return
      const pct = ((e.clientX - r.left) / r.width) * 100
      setLargura(Math.round(Math.min(LARGURA_MAX, Math.max(LARGURA_MIN, pct))))
    }
    function soltar() {
      arrastando.current = false
    }
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', soltar)
    return () => {
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
    }
  }, [])

  // modo "Estrutura marcada": a descricao da marcacao escolhida ja abre sozinha
  useEffect(() => {
    if (modo !== 'estrutura' || !marcacao || !item || abertas[`${item.curation_id}-${marcacao.id}`]) return
    void alternar(`${item.curation_id}-${marcacao.id}`, textoMarcacao(marcacao), dentesDaMarcacao(marcacao, item.dentes) ?? [], marcacao.achado_rotulo ?? undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, marcacao?.id, item?.curation_id])

  if (!item) return null
  const colunas = grade === '1x1' ? 1 : 2
  const linhas = grade === '2x2' ? 2 : 1
  // Quando o "i" abre a curadoria (painelAberto): a area das imagens mostra SO a
  // imagem em foco (grande) e a curadoria ocupa a metade ao lado - 50/50, sem a
  // "coluna" separada (pedido 14/12).
  const itensGrade = painelAberto ? [item] : naPagina
  const gradeColunas = painelAberto ? 1 : colunas
  const gradeLinhas = painelAberto ? 1 : linhas
  const linhasDescricao = descrever(item).filter((l) => l.marcacao === undefined)
  const chaveDef = marcacao ? `${item.curation_id}-${marcacao.id}` : ''
  // imagens marcadas para impressao/acoes (rodape). ItemSequencia ja atende
  // ItemImpressao (mesmos objetos que a pagina de busca passa a AcoesSelecao).
  const itensImpressao = itens.filter((i) => selImpressao.has(i.curation_id))
  const resultadoDef = chaveDef ? abertas[chaveDef] : undefined

  const tela = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('titulo')}
      data-visualizacao-selecionadas
      data-cobre-a-tela
      className="tela-estacao fixed inset-0 z-[60] flex flex-col gap-2 p-2 text-slate-100"
      style={{ background: FUNDO }}
    >
      {/* barra de cima */}
      <header className={`${VIDRO} flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2`}>
        <div className="mr-auto min-w-0">
          <h2 className="truncate text-sm font-semibold">{t('titulo')}</h2>
          <p className="text-[11px] text-slate-400">{t('contador', { atual: ativo + 1, total: itens.length })}</p>
        </div>
        <div role="group" aria-label={t('grade')} className="flex items-center gap-1 rounded-xl bg-black/30 p-1">
          {([['1x1', Square], ['1x2', Columns2], ['2x2', Grid2x2]] as const).map(([g, Icone]) => (
            <button key={g} type="button" onClick={() => mudarGrade(g)} aria-pressed={grade === g} title={t(`gradeNome.${g}`)} aria-label={t(`gradeNome.${g}`)}
                    className={`rounded-lg p-1.5 ${grade === g ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
              <Icone aria-hidden="true" className="h-4 w-4" />
            </button>
          ))}
        </div>
        {/* O "Marcacoes" saiu daqui (pedido 14/12): virou icone ambar ao lado do
            "i" de informacoes, dentro dos controles da imagem (ver botaoMarcacoes). */}
        {/* "Image Studio" (Estacao 3D) so faz sentido para TOMOGRAFIA: para 2D
            tudo ja e inline nesta tela (entrada unica, pedido 14/12). Entao o
            botao e o duplo-clique so agem quando a imagem e tomografia. */}
        {ehVolumetrica(item) && (
          <button type="button" onClick={() => onTrabalhar(ativo)} title={t('trabalharDica')}
                  className={`flex items-center gap-1.5 rounded-lg border border-brand-300/40 bg-brand/15 px-3 py-1.5 text-xs font-semibold text-brand-50 hover:bg-brand/25 ${FOCO}`}>
            <Wrench aria-hidden="true" className="h-4 w-4" />
            {t('trabalhar')}
          </button>
        )}
        <button type="button" onClick={onFechar} aria-label={t('fechar')} title={t('fechar')} className={`rounded-lg p-1.5 ${ALTERNAR_DESLIGADO} ${FOCO}`}>
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </header>

      <div ref={areaRef} className="flex min-h-0 flex-1 gap-0">
        {/* ESQUERDA: imagens */}
        <section aria-label={t('imagens')} className="flex min-h-0 min-w-0 flex-col" style={{ width: painelAberto ? `${largura}%` : '100%' }}>
          {pintando && ativo2d ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              {/* BARRA DO PINCEL (14/12/2026): no mesmo estilo do visor. Traz o
                  que funciona de verdade pintando — navegar entre as imagens
                  selecionadas (so as 2D), brilho/contraste da imagem de fundo e
                  o concluir. Regua, angulo, girar e holofote pertencem ao motor
                  nativo (Cornerstone) e so acendem quando o pintor migrar para ele. */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-black/30 px-3 py-1.5">
                <span className="text-xs font-semibold text-amber-200">{t('pintandoTitulo', { numero: item.numero })}</span>
                {indicesPintaveis.length > 1 && (
                  <div role="group" aria-label={t('pintarNavegar')} className="flex items-center gap-1 rounded-lg bg-black/40 p-0.5">
                    <button type="button" aria-label={t('pintarAnterior')} title={t('pintarAnterior')}
                            disabled={indicesPintaveis.indexOf(ativo) <= 0}
                            onClick={() => { const p = indicesPintaveis.indexOf(ativo); if (p > 0) { setAtivo(indicesPintaveis[p - 1]); setEscolhida(0) } }}
                            className={`rounded-md p-1.5 text-amber-200 hover:text-amber-100 disabled:opacity-30 ${FOCO}`}>
                      <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                    </button>
                    <span className="min-w-[5.5rem] text-center text-[11px] font-medium text-amber-100">{t('contador', { atual: indicesPintaveis.indexOf(ativo) + 1, total: indicesPintaveis.length })}</span>
                    <button type="button" aria-label={t('pintarProxima')} title={t('pintarProxima')}
                            disabled={indicesPintaveis.indexOf(ativo) >= indicesPintaveis.length - 1}
                            onClick={() => { const p = indicesPintaveis.indexOf(ativo); if (p < indicesPintaveis.length - 1) { setAtivo(indicesPintaveis[p + 1]); setEscolhida(0) } }}
                            className={`rounded-md p-1.5 text-amber-200 hover:text-amber-100 disabled:opacity-30 ${FOCO}`}>
                      <ChevronRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <button type="button" aria-pressed={ajustePintura} title={t('pintarAjuste')} aria-label={t('pintarAjuste')}
                        onClick={() => setAjustePintura((v) => !v)}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${ajustePintura ? 'border-brand-300 bg-brand/20 text-brand-50' : 'border-white/15 bg-black/40 text-slate-200 hover:border-white/30'} ${FOCO}`}>
                  <SunMedium aria-hidden="true" className="h-4 w-4" />{t('pintarAjuste')}
                </button>
                {ajustePintura && (
                  <div className="flex items-center gap-3 rounded-lg bg-black/40 px-3 py-1">
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                      {t('pintarBrilho')}
                      <input type="range" min={0.5} max={1.8} step={0.05} value={brilho} onChange={(e) => setBrilho(Number(e.target.value))} className="h-1 w-20 accent-brand-300" />
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                      {t('pintarContraste')}
                      <input type="range" min={0.5} max={2} step={0.05} value={contraste} onChange={(e) => setContraste(Number(e.target.value))} className="h-1 w-20 accent-brand-300" />
                    </label>
                    <button type="button" onClick={() => { setBrilho(1); setContraste(1) }} aria-label={t('pintarResetAjuste')} title={t('pintarResetAjuste')}
                            className={`rounded-md p-1 text-slate-300 hover:text-slate-100 ${FOCO}`}>
                      <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {/* Zoom (controla o zoom proprio do pintor) */}
                <div role="group" aria-label={t('pintarZoom')} className="flex items-center gap-0.5 rounded-lg bg-black/40 p-0.5">
                  <button type="button" aria-label={t('pintarZoomMenos')} title={t('pintarZoomMenos')} onClick={() => pintorRef.current?.menos()}
                          className={`rounded-md p-1.5 text-slate-200 hover:text-white ${FOCO}`}>
                    <ZoomOut aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label={t('pintarZoomAjustar')} title={t('pintarZoomAjustar')} onClick={() => pintorRef.current?.ajustarZoom()}
                          className={`rounded-md p-1.5 text-slate-200 hover:text-white ${FOCO}`}>
                    <Maximize2 aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label={t('pintarZoomMais')} title={t('pintarZoomMais')} onClick={() => pintorRef.current?.mais()}
                          className={`rounded-md p-1.5 text-slate-200 hover:text-white ${FOCO}`}>
                    <ZoomIn aria-hidden="true" className="h-4 w-4" />
                  </button>
                </div>
                {/* Mover: com ele ligado, arrastar com o botao esquerdo desloca a imagem */}
                <button type="button" aria-pressed={moverPincel} title={t('pintarMover')} aria-label={t('pintarMover')}
                        onClick={() => setMoverPincel((v) => !v)}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${moverPincel ? 'border-brand-300 bg-brand/20 text-brand-50' : 'border-white/15 bg-black/40 text-slate-200 hover:border-white/30'} ${FOCO}`}>
                  <Move aria-hidden="true" className="h-4 w-4" />{t('pintarMover')}
                </button>
                <button type="button" onClick={() => { setPintando(false); setAjustePintura(false); setBrilho(1); setContraste(1); setMoverPincel(false); pintura.recarregar(item.curation_id) }}
                        className={`ml-auto flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${ALTERNAR_LIGADO} ${FOCO}`}>
                  <Check aria-hidden="true" className="h-4 w-4" />{t('pintarConcluir')}
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden rounded-xl bg-black ring-2 ring-amber-300/60">
                <PintorSegmentacao
                  key={item.curation_id}
                  ref={pintorRef}
                  curationId={item.curation_id}
                  orthancReferenceId={item.orthanc_reference_id}
                  dentesFicha={item.dentes ?? []}
                  urlImagem={`${process.env.NEXT_PUBLIC_API_URL}/search/${item.curation_id}/preview`}
                  filtroImagem={`brightness(${brilho}) contrast(${contraste})`}
                  modoMover={moverPincel}
                  pessoal
                  podePublicar={podeCalibrar}
                  podeVolumetria={podeVolumetria}
                />
              </div>
            </div>
          ) : (
          <>
          <div className="grid min-h-0 flex-1 gap-2" style={{ gridTemplateColumns: `repeat(${gradeColunas}, minmax(0,1fr))`, gridTemplateRows: `repeat(${gradeLinhas}, minmax(0,1fr))` }}>
            {itensGrade.map((it, k) => {
              const indice = painelAberto ? ativo : pagina * porPagina + k
              const escolhidaAgora = indice === ativo
              const rotulo = it.descricao_didatica ?? t('imagemNumero', { numero: it.numero })
              // Quadro EM FOCO e 2D com estudo DICOM: visor nativo interativo
              // (as ferramentas aparecem no topo do proprio quadro). Os demais
              // quadros seguem como imagem estatica, clicavel para escolher.
              // Pedido 14/12 (opcao A: so o quadro em foco com as ferramentas).
              // 20/12/2026 (pedido do Luciano): o volumétrico (tomografia/
              // ressonância) também abre no visor NATIVO, com os ícones e a barra
              // de rolagem dos cortes — não mais só "use o Image Studio". A pintura
              // segue sendo 2D (ativo2d exclui o volumétrico).
              const estudoNativo = escolhidaAgora ? it.study_instance_uid : null
              if (estudoNativo) {
                return (
                  <div
                    key={it.curation_id}
                    ref={medirQuadro}
                    data-celula={indice}
                    // dois toques rapidos num botao nao sao o duplo clique na imagem
                    onDoubleClick={(e) => { if (ehVolumetrica(it) && !(e.target as HTMLElement).closest('button') && Date.now() - menuFechouEm.current > 600) onTrabalhar(indice) }}
                    className="relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-xl bg-black ring-2 ring-brand-300/80"
                  >
                    <VisualizadorNativo2D ref={nativoRef} estudo={estudoNativo} imagemId={it.orthanc_reference_id} marcacoes={it.marcacoes ?? []} mostrarMarcacoes={marcacoes} marcacoesPessoais={pessoais.lista} desenhando={marcandoPessoal ? formaPessoal : null} onCriarMarcacao={async (m: Marcacao, corte: number | null) => { const nova = await pessoais.criar(corte === null ? m : { ...m, plano: 'axial', corte }); setFormaPessoal(null); setPessoalNaoSalva(nova ? null : it.numero); if (nova) setSelPessoalId(nova.anotacaoId) }} aoClicarMarcacaoPessoal={(id: string) => setSelPessoalId(Number(id.replace('p', '')))} holofote={holofote} aoInfoCalibracao={setInfoCalib} segmentacoes={pintura.dados(it.curation_id)} mostrarSegmentacoes={pintura.visivel(it.curation_id)} barraOculta={retraido || (pequeno && (menuAberto || !!pessoalSel))} barraLarga={pequeno} recolhivel={false} historicoEdicao className="h-full w-full" />
                    {/* ANOTACOES PESSOAIS (14/12): notas de texto do proprio
                        usuario sobre a imagem (privadas, separadas das marcacoes
                        do curador). O botao "+ Anotação" so aparece com a imagem
                        grande (50/50 ou 1 imagem); as notas ja feitas aparecem
                        sempre. Reusa o componente que ja grava no backend. */}
                    {/* 16/12/2026: a CRIAÇÃO por texto foi substituída pelas
                        marcações por forma (botão âmbar "Marcar"); o
                        AnotacoesImagem fica só para EXIBIR/editar notas de texto
                        antigas, sem o botão "+ Anotação" (semBotaoNova sempre). */}
                    <AnotacoesImagem curationId={it.curation_id} filaVisivel={false} semBotaoNova />
                    {/* controles AMBAR (esquerda): girar so na tela e holofote
                        (escurece fora da marcacao). As ferramentas azuis ficam a
                        direita, dentro do proprio visor nativo. */}
                    {/* RDX-320: em quadro estreito a fila passava por cima das ferramentas da direita. Ali
                        vira coluna, que dobra para o lado quando falta altura, e deixa livre o pe do quadro */}
                    {pequeno && !menuAberto && !pessoalSel && (
                      <button ref={maisRef} type="button" onClick={() => setMenuAberto(true)} aria-expanded={false} title={t('maisControles')} aria-label={t('maisControles')}
                              className={`pointer-events-auto absolute left-2 top-2 z-10 flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO}`}>
                        <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                      </button>
                    )}
                    {(!pequeno || menuAberto) && (
                    // no menu, cada botao age e fecha, para a pessoa ver o resultado; "Marcar" fica, porque abre as formas
                    <div
                      ref={menuRef}
                      data-controles="menu"
                      onClick={pequeno ? (e) => { const b = (e.target as HTMLElement).closest('button'); if (b && !b.hasAttribute('data-abre-formas')) fecharMenu() } : undefined}
                      onKeyDown={pequeno ? (e) => {
                        if (e.key !== 'Tab') return
                        const botoes = [...e.currentTarget.querySelectorAll('button')]
                        const ponta = e.shiftKey ? botoes[0] : botoes[botoes.length - 1]
                        if (document.activeElement === ponta) { e.preventDefault(); (e.shiftKey ? botoes[botoes.length - 1] : botoes[0]).focus() }
                      } : undefined}
                      className={pequeno ? 'absolute inset-0 z-30 overflow-y-auto bg-black/95 p-2' : 'pointer-events-none absolute inset-x-2 bottom-24 top-2 z-10 [container-type:size]'}>
                    <div className={pequeno ? 'flex flex-wrap content-start gap-1' : 'flex h-full items-start gap-1 [@container(max-width:820px)]:flex-col [@container(max-width:820px)]:flex-wrap [@container(max-width:820px)]:content-start'}>
                      {pequeno && (
                        <button type="button" onClick={fecharMenu} aria-expanded={true} title={t('fecharControles')} aria-label={t('fecharControles')}
                                className={`pointer-events-auto flex items-center justify-center rounded-md border border-white/40 bg-black/70 p-1.5 text-white hover:border-white ${FOCO}`}>
                          <X aria-hidden="true" className="h-4 w-4" />
                        </button>
                      )}
                      {/* RETRAIR TUDO: esconde/mostra todos os controles de uma vez */}
                      <button type="button" onClick={() => setRetraido((v) => !v)}
                              aria-pressed={retraido}
                              title={retraido ? t('mostrarControles') : t('esconderControles')}
                              aria-label={retraido ? t('mostrarControles') : t('esconderControles')}
                              className={`pointer-events-auto flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO}`}>
                        {retraido ? <Eye aria-hidden="true" className="h-4 w-4" /> : <EyeOff aria-hidden="true" className="h-4 w-4" />}
                      </button>
                      {!retraido && (
                        <>
                          <button type="button" onClick={() => nativoRef.current?.girar(90)}
                                  title={t('girar')} aria-label={t('girar')}
                                  className={`pointer-events-auto flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO}`}>
                            <RotateCw aria-hidden="true" className="h-4 w-4" />
                          </button>
                          {marcacoes && (it.marcacoes?.length ?? 0) > 0 && (
                            <button type="button" onClick={() => setHolofote((v) => !v)}
                                    aria-pressed={holofote}
                                    title={holofote ? t('holofoteDesligar') : t('holofoteLigar')}
                                    aria-label={holofote ? t('holofoteDesligar') : t('holofoteLigar')}
                                    className={`pointer-events-auto flex items-center justify-center rounded-md border p-1.5 ${holofote ? 'border-amber-300 bg-amber-300/25 text-amber-100' : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'} ${FOCO}`}>
                              <Lightbulb aria-hidden="true" className="h-4 w-4" />
                            </button>
                          )}
                          {botaoInfo()}
                          {botaoMarcacoes()}
                          {botaoEstruturas(it.curation_id)}
                          {botaoPintar()}
                          {botaoMarcarPessoal()}
                          {marcandoPessoal && iconesFormaPessoal()}
                          {/* AMPLIAR / MINIMIZAR: em tela cheia (1x1) o botao vira
                              "minimizar" e volta ao layout anterior; nos demais,
                              "tamanho real" amplia esta imagem para a tela toda */}
                          {grade === '1x1' ? (
                            <button type="button" onClick={minimizarTela}
                                    title={t('minimizar')} aria-label={t('minimizar')}
                                    className={`pointer-events-auto flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO}`}>
                              <Minimize2 aria-hidden="true" className="h-4 w-4" />
                            </button>
                          ) : (
                            <button type="button" onClick={() => ampliarTela(indice)}
                                    title={t('tamanhoReal')} aria-label={t('tamanhoReal')}
                                    className={`pointer-events-auto flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO}`}>
                              <Maximize2 aria-hidden="true" className="h-4 w-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                    </div>
                    )}
                    {/* DESCRITOR da marcação pessoal SELECIONADA (a recém-feita ou
                        a que você clicou): barra compacta embaixo, que aparece só
                        quando há uma marcação selecionada — NÃO fica um painel
                        sempre aparente (pedido 16/12). */}
                    {pessoalNaoSalva !== null && (
                      <div role="alert" className="pointer-events-auto absolute inset-x-2 bottom-2 z-40 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-2 rounded-lg border border-red-400/60 bg-black/90 px-2 py-1.5 text-[11px] text-red-200">
                        {t('marcarPessoalErro', { numero: pessoalNaoSalva })}
                        <button type="button" onClick={() => setPessoalNaoSalva(null)} title={t('fechar')} aria-label={t('fechar')} className={`shrink-0 rounded p-1 hover:text-white ${FOCO}`}>
                          <X aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    {pessoalSel && (
                      <div data-controles="pessoal" className={`pointer-events-auto absolute z-30 mx-auto flex w-fit items-center gap-x-2 gap-y-1 rounded-lg border border-amber-300/50 bg-black/85 px-2 py-1.5 text-[11px] text-amber-50 backdrop-blur-sm ${pequeno ? 'inset-x-2 top-2 max-w-[calc(100%-1rem)] flex-wrap [&>div]:order-last [&>div]:min-w-24 [&>div]:grow' : 'inset-x-10 bottom-2 max-w-[calc(100%-5rem)]'}`}>
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-slate-900">{pessoalSelIdx + 1}</span>
                        <BuscaDescritorMarcacao
                          paraBaixo={pequeno}
                          rotuloAtual={pessoalSel.achado_rotulo ?? null}
                          onEscolher={(codigo, rotulo) => void pessoais.definirDescritor(pessoalSel, codigo, rotulo)}
                          onLimpar={() => void pessoais.definirDescritor(pessoalSel, null, null)}
                        />
                        <button type="button" onClick={() => { void pessoais.remover(pessoalSel.anotacaoId); setSelPessoalId(null) }} title={t('removerMarcacao')} aria-label={t('removerMarcacao')}
                                className={`shrink-0 rounded p-1 text-amber-200 hover:text-red-300 ${FOCO}`}>
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => setSelPessoalId(null)} title={t('fechar')} aria-label={t('fechar')}
                                className={`shrink-0 rounded p-1 text-amber-200 hover:text-amber-100 ${FOCO}`}>
                          <X aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    <span className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-brand-50">
                      #{it.numero}
                    </span>
                    {caixaSelecao(it.curation_id)}
                  </div>
                )
              }
              return (
                <div
                  key={it.curation_id}
                  data-celula={indice}
                  className={`relative flex min-h-0 min-w-0 overflow-hidden rounded-xl bg-black ${escolhidaAgora ? 'ring-2 ring-brand-300/80' : 'ring-1 ring-white/[0.06]'}`}
                >
                  <button
                    type="button"
                    onClick={() => { setAtivo(indice); setEscolhida(0) }}
                    onDoubleClick={() => { if (ehVolumetrica(it)) onTrabalhar(indice) }}
                    aria-pressed={escolhidaAgora}
                    aria-label={t(ehVolumetrica(it) ? 'escolherImagem' : 'escolherImagemSimples', { numero: it.numero })}
                    className={`flex h-full w-full items-center justify-center ${FOCO}`}
                  >
                    {!ehVolumetrica(it) && marcacoes && (it.marcacoes ?? []).length > 0 ? (
                      <ImagemPrincipalMarcada curationId={it.curation_id} alt={rotulo} marcacoes={it.marcacoes ?? []} />
                    ) : (
                      <MiniaturaImagem curationId={it.curation_id} alt={rotulo} className="max-h-full max-w-full object-contain" />
                    )}
                    <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-brand-50">
                      #{it.numero}
                    </span>
                    {ehVolumetrica(it) && (
                      <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] text-slate-200">
                        {t('tomografiaDica')}
                      </span>
                    )}
                  </button>
                  {/* AMPLIAR / MINIMIZAR também nos quadros não-focados: o usuário
                      escolhe QUAL dos quatro quer ver grande; em tela cheia (1x1)
                      vira "minimizar" e volta ao layout anterior. É botão IRMÃO
                      (nunca aninhado no botão de escolher). Some no "retrair tudo". */}
                  {!retraido && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); if (grade === '1x1') minimizarTela(); else ampliarTela(indice) }}
                      title={grade === '1x1' ? t('minimizar') : t('tamanhoReal')}
                      aria-label={grade === '1x1' ? t('minimizar') : t('tamanhoReal')}
                      className={`absolute right-2 top-2 z-20 flex items-center justify-center rounded-md border border-amber-300/60 bg-black/70 p-1.5 text-amber-200 hover:border-amber-300 ${FOCO}`}
                    >
                      {grade === '1x1' ? <Minimize2 aria-hidden="true" className="h-4 w-4" /> : <Maximize2 aria-hidden="true" className="h-4 w-4" />}
                    </button>
                  )}
                  {caixaSelecao(it.curation_id)}
                </div>
              )
            })}
          </div>
          {paginas > 1 && !painelAberto && (
            <nav aria-label={t('paginas')} className="mt-2 flex items-center justify-center gap-2 text-xs text-slate-300">
              <button type="button" onClick={() => setPagina((p) => Math.max(0, p - 1))} disabled={pagina === 0} aria-label={t('anterior')}
                      className={`rounded-lg p-1.5 ${ALTERNAR_DESLIGADO} disabled:opacity-30 ${FOCO}`}>
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
              </button>
              <span>{t('pagina', { atual: pagina + 1, total: paginas })}</span>
              <button type="button" onClick={() => setPagina((p) => Math.min(paginas - 1, p + 1))} disabled={pagina >= paginas - 1} aria-label={t('proxima')}
                      className={`rounded-lg p-1.5 ${ALTERNAR_DESLIGADO} disabled:opacity-30 ${FOCO}`}>
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </button>
            </nav>
          )}
          {/* Com o "i" aberto a grade mostra so a imagem em foco (50/50 com a
              curadoria). A navegacao de pagina some, entao damos aqui, na metade
              da imagem, as setas para ir a imagem anterior/proxima - fora do
              painel de curadoria (pedido 17/12). */}
          {painelAberto && itens.length > 1 && (
            <nav aria-label={t('imagens')} className="mt-2 flex items-center justify-center gap-2 text-xs text-slate-300">
              <button type="button" onClick={() => irPara(ativo - 1)} disabled={ativo === 0} aria-label={t('imagemAnterior')} title={t('imagemAnterior')}
                      className={`rounded-lg p-1.5 ${ALTERNAR_DESLIGADO} disabled:opacity-30 ${FOCO}`}>
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
              </button>
              <span>{t('contador', { atual: ativo + 1, total: itens.length })}</span>
              <button type="button" onClick={() => irPara(ativo + 1)} disabled={ativo === itens.length - 1} aria-label={t('proximaImagem')} title={t('proximaImagem')}
                      className={`rounded-lg p-1.5 ${ALTERNAR_DESLIGADO} disabled:opacity-30 ${FOCO}`}>
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </button>
            </nav>
          )}
          </>
          )}
        </section>

        {painelAberto ? (
          <>
        {/* divisoria: arrastar ou setas do teclado */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('divisoria')}
          aria-valuenow={largura}
          aria-valuemin={LARGURA_MIN}
          aria-valuemax={LARGURA_MAX}
          tabIndex={0}
          onPointerDown={(e) => { arrastando.current = true; e.preventDefault() }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') { e.stopPropagation(); setLargura((l) => Math.max(LARGURA_MIN, l - 5)) }
            if (e.key === 'ArrowRight') { e.stopPropagation(); setLargura((l) => Math.min(LARGURA_MAX, l + 5)) }
          }}
          className={`mx-1 w-1.5 shrink-0 cursor-col-resize rounded-full bg-white/[0.06] hover:bg-brand-300/40 ${FOCO}`}
        />

        {/* DIREITA: curadoria - preenche a metade ao lado da imagem (50/50), como
            uma area de imagem, e NAO como uma coluna flutuante (pedido 14/12). */}
        <aside aria-label={t('painel')} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-slate-900/70 ring-1 ring-white/10">
          <div role="tablist" aria-label={t('modos')} className="flex items-center gap-1 border-b border-white/[0.06] p-2">
            {(['curadoria', 'estrutura'] as const).map((m) => {
              const Icone = ICONE_MODO[m]
              return (
                <button key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => setModo(m)}
                        title={t(`modo.${m}`)} aria-label={t(`modo.${m}`)}
                        className={`flex items-center justify-center rounded-lg p-2 ${modo === m ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                  <Icone aria-hidden="true" className="h-4 w-4" />
                </button>
              )
            })}
            <span className="flex-1" />
            <button type="button" onClick={() => setPainelAberto(false)} title={t('recolherPainel')} aria-label={t('recolherPainel')}
                    className={`flex items-center justify-center rounded-lg p-2 ${ALTERNAR_DESLIGADO} ${FOCO}`}>
              <PanelRightClose aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          <div role="tabpanel" aria-label={t(`modo.${modo}`)} className="min-h-0 flex-1 overflow-y-auto p-3 text-sm">
            {modo === 'curadoria' ? (
              <div className="space-y-3">
                <EtiquetaMarcacoes item={item} painel curationId={item.curation_id} compartilhamento={item.compartilhamento} semCompartilhar />
                {podeCalibrar && ativo2d && infoCalib && (
                  <div className="border-t border-white/[0.06] pt-3">
                    <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t('calibrarMedidas')}</h3>
                    <CalibrarMedidas
                      serie={infoCalib.serie}
                      podeCalibrar={podeCalibrar}
                      calibracao={infoCalib.calibracao}
                      confirmada={infoCalib.confirmada}
                      pixelArquivoMm={infoCalib.pixelArquivoMm}
                      mmEmUso={infoCalib.calibracao?.mm_por_pixel ?? infoCalib.pixelArquivoMm ?? 1}
                      semEscalaFisica={!infoCalib.calibracao && !infoCalib.pixelArquivoMm}
                      medidas={medidasCalib}
                      unidade={!infoCalib.calibracao && !infoCalib.pixelArquivoMm ? 'px' : 'mm'}
                      aoMudar={() => nativoRef.current?.recarregar()}
                    />
                  </div>
                )}
              </div>
            ) : lista.length === 0 ? (
              <p className="text-xs text-slate-400">{t('semMarcacoes')}</p>
            ) : (
              <div className="space-y-3">
                <div role="group" aria-label={t('qualMarcacao')} className="flex flex-wrap gap-1">
                  {lista.map((m, k) => (
                    <button key={m.id} type="button" onClick={() => setEscolhida(k)} aria-pressed={k === escolhida}
                            className={`rounded-lg px-2 py-1 text-[11px] ${k === escolhida ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
                      {t('marcacaoN', { n: k + 1 })}
                    </button>
                  ))}
                </div>
                {marcacao && (
                  <>
                    {/* A radiografia marcada do paciente SAIU daqui (pedido
                        14/12): o "?"/estrutura mostra so o ensino - anatomia
                        (ilustracao), "como reconhecer" e patologia (DeCS) -
                        sem a imagem do paciente junto. */}
                    <dl className="space-y-2 text-xs">
                      <div>
                        <dt className="text-[11px] uppercase tracking-wide text-slate-400">{t('identificacao')}</dt>
                        <dd className="font-semibold text-slate-100">{textoMarcacao(marcacao)}</dd>
                        {(dentesDaMarcacao(marcacao, item.dentes) ?? []).length > 0 && (
                          <dd className="text-slate-300">{(dentesDaMarcacao(marcacao, item.dentes) ?? []).map(nomeDente).join(' · ')}</dd>
                        )}
                      </div>
                      <div>
                        <dt className="text-[11px] uppercase tracking-wide text-slate-400">{t('comoReconhecer')}</dt>
                        <dd>
                          {resultadoDef ? (
                            <TextoDefinicao achado={textoMarcacao(marcacao)} resultado={resultadoDef} />
                          ) : (
                            <button type="button" onClick={() => void alternar(chaveDef, textoMarcacao(marcacao), dentesDaMarcacao(marcacao, item.dentes) ?? [], marcacao.achado_rotulo ?? undefined)}
                                    className={`mt-1 flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10 ${FOCO}`}>
                              <Maximize2 aria-hidden="true" className="h-3 w-3" />
                              {t('verDescricao')}
                            </button>
                          )}
                        </dd>
                      </div>
                      {linhasDescricao.length > 0 && (
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-slate-400">{t('complementares')}</dt>
                          {linhasDescricao.map((l, i) => (
                            <dd key={i} className="text-slate-300">
                              <span className="text-slate-400">{l.rotulo}: </span>{l.valor}
                            </dd>
                          ))}
                        </div>
                      )}
                    </dl>
                  </>
                )}
              </div>
            )}
          </div>
        </aside>
          </>
        ) : (
          <button type="button" onClick={() => setPainelAberto(true)} title={t('abrirPainel')} aria-label={t('abrirPainel')}
                  className={`${VIDRO} flex shrink-0 items-center self-stretch rounded-2xl px-1 ${ALTERNAR_DESLIGADO} ${FOCO}`}>
            <PanelRightOpen aria-hidden="true" className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* RODAPE: selecao para impressao/acoes. So aparece quando ha ao menos
          uma imagem marcada. Reaproveita AcoesSelecao (Salvar como/Baixar/
          Enviar/Minhas imagens) da pagina de busca. Pedido 14/12. */}
      {itensImpressao.length > 0 && (
        <footer className={`${VIDRO} flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2`}>
          <span className="text-xs text-slate-300">{t('selecionadasImpressao', { n: itensImpressao.length })}</span>
          <AcoesSelecao itens={itensImpressao} abrirParaCima />
        </footer>
      )}
      <BannerRecadoPlano recado={recadoPlano} aoFechar={limparRecadoPlano} />
    </div>
  )
  return typeof document !== 'undefined' ? createPortal(tela, document.body) : tela
}
