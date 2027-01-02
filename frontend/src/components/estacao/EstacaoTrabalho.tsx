'use client'

/**
 * ESTACAO DE TRABALHO DA TOMOGRAFIA (30/11/2026, etapa 1a; pedido do
 * Luciano: "aspecto de workstation, layout organizado, robustez,
 * funcionalidade, o melhor das workstations odontologicas, sem perder
 * qualidade no MPR, efeito vidro").
 *
 * Organizacao da tela (como nas workstations de TCFC):
 *  - barra de cima: voltar, nome do exame, LAYOUTS, tela cheia e painel;
 *  - barra da esquerda: FERRAMENTAS do botao esquerdo do mouse (linhas que
 *    giram, janela, mover, zoom e as medidas), restaurar e foto;
 *  - centro: os QUADROS (axial, sagital, coronal e 3D), cada um com a cor
 *    das suas linhas, letras de orientacao, corte e janela;
 *  - painel da direita (recolhivel): serie, janela, espessura do corte,
 *    linhas obliquas, 3D so osso e a lista de medidas;
 *  - barra de baixo: coordenada e densidade sob o cursor, carga do volume e
 *    a QUALIDADE (resolucao total, sem reducao).
 * Todo o motor fica em lib/estacao/cena.ts; aqui so a tela.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Clapperboard,
  ArrowLeft, ArrowUpRight, Camera, LogOut, ChevronDown, ChevronLeft, ChevronRight, CircleDashed, Columns3, Contrast, Crosshair, Expand, Keyboard, LayoutGrid,
  LayoutPanelLeft, Maximize2, Minimize2, Move, PanelRightClose, PanelRightOpen, RotateCcw, Ruler, Scan, Shrink, Square,
  SquareDashed, Target, Trash, TriangleRight, ZoomIn, ZoomOut, Layers, FolderPlus, HelpCircle, RotateCw, SunMedium, Box, Undo2, Redo2, Wand2, Activity, LayoutDashboard, SquareStack, Rotate3d, Scissors, Spline, FolderOpen, Star, GraduationCap, Bone, Shapes, FileText, Download, X, PanelTopOpen, Eye, EyeOff, Play, Pause, Paintbrush, type LucideIcon,
} from 'lucide-react'
import { useConfirmacao } from '../useConfirmacao'
import { Pilula, Secao } from './partes'
import MelhoresMomentos from './MelhoresMomentos'
import EstruturasNo3d from './EstruturasNo3d'
import { CortesNoPonto, type LugarNoExame } from '../segmentacao/CortesNoPonto'
import PinturaNosQuadros from './PinturaNosQuadros'
import MarcadorTomografia from '../curadoria/MarcadorTomografia'
import type { PosicaoNoExame } from '../../lib/tomografia'
import { VERSAO_PUBLICADA } from '../../lib/versao'
import { sairDoSistema } from '../../lib/sair'
import { BannerRecadoPlano, BOTAO_APAGADO, useRecadoPlano } from '../RecadoPlano'
import PreviaCorte2d from './PreviaCorte2d'
import PastaPessoal, { type ItemPasta } from './PastaPessoal'
import MiniaturasGeradas from './MiniaturasGeradas'
import AulaGuiada, { type EstadoTela, type GeomLesao, type PassoAula } from './AulaGuiada'
import SalvarComoTomografia from './SalvarComoTomografia'
import { ehVolume, montarResumoImpressao, type MedidaImpressao, type ResumoFicha, type TipoSalvar } from '../../lib/estacao/salvarComoTomografia'
import { desenhoNoQuadro, type MarcacaoLesao, type FormaLesao } from '../../lib/estacao/marcacaoLesao'
import PerfilDensidade from './PerfilDensidade'
import GravarVideo from './GravarVideo'
import PlanejamentoImplante, { CamadaPlanejamento, type EstadoPlanejamento } from './PlanejamentoImplante'
import { MARGEM_PADRAO_MM, folgaAoCanal } from '../../lib/estacao/implante'
import {
  LIMITES_FAIXA, cortesPorEspessura, faixaDasMarcas, intervaloPorQuantidade, limitarEspessuraManual, mesmoPlano, planosDaFaixa, problemaDaFaixa,
  type MarcaCorte, type ModoFaixa,
} from '../../lib/estacao/inicioFim'
import PainelPanoramica from './PainelPanoramica'
import CalibrarMedidas from './CalibrarMedidas'
import { AvisosDoAlto, BarraDosModos, SecoesDoModo } from './NovaTela'
import { useFormaDaEstacao } from './useFormaDaEstacao'
import { GRUPOS_DO_MODO, gravarNovaTela, lerNovaTela, modoDoGrupo, type ChaveGrupo, type Modo } from '../../lib/estacao/modos'
import QuedaDaPlaca, { type MotivoDaQueda } from './QuedaDaPlaca'
import MedidasSalvas, { AvisoDasMedidas } from './MedidasSalvas'
import { LIMITES, MAX_PONTOS, caminhoSuave, escalaTelaPorMm, faixasLaterais, larguraArrastada, limitar, meioDaCurva, type Parametro, type PontoArcada } from '../../lib/estacao/arcada'
import { PREDEFINICOES_3D, SEM_RECORTE, VISTAS_3D, type ModoRecorte, type Predefinicao3d, type Recorte } from '../../lib/estacao/transferencia'
import { JANELAS, type ChaveJanela } from '../../lib/estacao/escala'
import { PROTOCOLOS, type Protocolo } from '../../lib/estacao/protocolos'
import { letrasDasBordas } from '../../lib/estacao/orientacao'
import type { NomeFerramenta } from '../../lib/estacao/motor'
import { useMedidasGuardadas } from '../../lib/estacao/useMedidasGuardadas'
import { janelaPorCima } from '../../lib/digitando'
import type { Cena, Detalhe3d, EstadoVolume, InfoQuadro, Medida, ModoEspessura, Plano, Plano2d } from '../../lib/estacao/cena'
import type { Cursor3d } from '../../lib/tomografia'
import type { SerieResumo } from '../../lib/estacao/dados'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { ALTERNAR_DESLIGADO, ALTERNAR_LIGADO, BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, CAMPO, DESLIZANTE, FOCO, FUNDO, SUCESSO, VIDRO } from './estilo'

export type Layout = 'quatro' | 'principal' | 'tres' | 'um'

const LETRA = 'pointer-events-none absolute z-10 rounded bg-black/75 px-0.5 text-[11px] font-semibold leading-tight text-slate-100'
const PLANOS: Plano[] = ['axial', 'sagital', 'coronal', 'tresD']
const COR: Record<Plano, string> = { axial: '#f87171', sagital: '#facc15', coronal: '#4ade80', tresD: '#38bdf8' }

const FERRAMENTAS_BARRA: { nome: NomeFerramenta; icone: LucideIcon; tecla: string }[] = [
  { nome: 'linhas', icone: Crosshair, tecla: 'L' },
  { nome: 'janela', icone: Contrast, tecla: 'W' },
  { nome: 'mover', icone: Move, tecla: 'M' },
  { nome: 'zoom', icone: ZoomIn, tecla: 'Z' },
]
const MEDIDAS_BARRA: { nome: NomeFerramenta; icone: LucideIcon; tecla: string }[] = [
  { nome: 'distancia', icone: Ruler, tecla: 'D' },
  { nome: 'angulo', icone: TriangleRight, tecla: 'A' },
  { nome: 'densidade', icone: Target, tecla: 'H' },
  { nome: 'area', icone: CircleDashed, tecla: 'R' },
  { nome: 'retangulo', icone: SquareDashed, tecla: 'Q' },
  { nome: 'seta', icone: ArrowUpRight, tecla: 'T' },
]
// filtros prontos (05/12/2026, Onda 1): realce de bordas e suavizacao do ruido
// "suave" liga a interpolação LINEAR (suaviza o granulado); "bordas" usa
// NEAREST (suave:0 -> pixels reais, mais duro). "normal" = suave por padrão
// (o volume já carrega com interpolação linear).
const FILTROS = [
  { chave: 'normal', nitidez: 0, suave: 1 },
  { chave: 'bordas', nitidez: 0.6, suave: 0 },
  { chave: 'suave', nitidez: 0, suave: 0.5 },
] as const

const LAYOUTS: { chave: Layout; icone: LucideIcon; tecla: string }[] = [
  { chave: 'quatro', icone: LayoutGrid, tecla: '1' },
  { chave: 'principal', icone: LayoutPanelLeft, tecla: '2' },
  { chave: 'tres', icone: Columns3, tecla: '3' },
  { chave: 'um', icone: Square, tecla: '4' },
]
const ESPESSURAS = [0, 1, 2, 5, 10]
export const ESPESSURA_PADRAO_PROJECAO = 10

/** posicao de cada quadro em cada layout (grid-area) */
function areas(layout: Layout, ativo: Plano): { colunas: string; linhas: string; area: Partial<Record<Plano, string>> } {
  if (layout === 'quatro') return { colunas: '1fr 1fr', linhas: '1fr 1fr', area: { axial: '1 / 1', sagital: '1 / 2', coronal: '2 / 1', tresD: '2 / 2' } }
  if (layout === 'tres') return { colunas: '1fr 1fr 1fr', linhas: '1fr', area: { axial: '1 / 1', sagital: '1 / 2', coronal: '1 / 3' } }
  if (layout === 'um') {
    // minimapa (14/12/2026, A4): o quadro ativo grande + os outros 2 planos
    // ortogonais como miniaturas (com as linhas de referencia). O 3D nao entra.
    const minis = (['axial', 'sagital', 'coronal'] as const).filter((p) => p !== ativo).slice(0, 2)
    return {
      colunas: '1fr minmax(76px, 13%)',
      linhas: '1fr 1fr',
      area: { [ativo]: '1 / 1 / 3 / 2', [minis[0]]: '1 / 2 / 2 / 3', [minis[1]]: '2 / 2 / 3 / 3' },
    }
  }
  // principal: o quadro ativo grande a esquerda, os outros tres empilhados
  const outros = PLANOS.filter((p) => p !== ativo)
  return {
    colunas: '2.2fr 1fr',
    linhas: '1fr 1fr 1fr',
    area: { [ativo]: '1 / 1 / 4 / 2', [outros[0]]: '1 / 2', [outros[1]]: '2 / 2', [outros[2]]: '3 / 2' },
  }
}

const vidro = VIDRO

/** botao pequeno dos controles do quadro */
function BotaoQuadro({ rotulo, onClick, children }: { rotulo: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onClick() }}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={rotulo}
      title={rotulo}
      className="rounded-md p-1 hover:bg-white/15 hover:text-white"
    >
      {children}
    </button>
  )
}

/**
 * ALCA DE ARRASTAR (01/12/2026): aperta o botao do mouse em cima e arrasta -
 * a imagem acompanha (mover) ou o brilho/contraste muda (janela). Pelo
 * teclado: setas (10 px por toque).
 */
function AlcaArrastar({ rotulo, aoArrastar, children }: { rotulo: string; aoArrastar: (dx: number, dy: number) => void; children: React.ReactNode }) {
  const ultimo = useRef<{ x: number; y: number } | null>(null)
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      className="cursor-grab touch-none rounded-md p-1 hover:bg-white/15 hover:text-white active:cursor-grabbing"
      onPointerDown={(e) => {
        e.stopPropagation()
        e.preventDefault()
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* navegador sem captura */ }
        ultimo.current = { x: e.clientX, y: e.clientY }
      }}
      onPointerMove={(e) => {
        if (!ultimo.current) return
        const dx = e.clientX - ultimo.current.x
        const dy = e.clientY - ultimo.current.y
        ultimo.current = { x: e.clientX, y: e.clientY }
        if (dx || dy) aoArrastar(dx, dy)
      }}
      onPointerUp={() => { ultimo.current = null }}
      onPointerCancel={() => { ultimo.current = null }}
      onKeyDown={(e) => {
        const passos: Record<string, [number, number]> = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }
        const passo = passos[e.key]
        if (!passo) return
        e.preventDefault()
        e.stopPropagation()
        aoArrastar(passo[0], passo[1])
      }}
    >
      {children}
    </button>
  )
}

/** previa da curva da arcada por cima do axial (acompanha zoom e deslocamento).
 *  `largura` (mm) desenha a faixa que a reconstrução pega à esquerda e à direita
 *  da linha (os cortes transversais pegam metade para cada lado). */
function TracadoArcada({ pontos, naTela, rotulo, largura, onLargura, arrastarRotulo }: { pontos: PontoArcada[]; naTela: (mundo: number[]) => [number, number] | null; rotulo: string; largura: number; onLargura?: (mm: number) => void; arrastarRotulo?: string }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const pares = pontos
    .map((p) => ({ mundo: p.mundo, tela: naTela(p.mundo) }))
    .filter((x): x is { mundo: number[]; tela: [number, number] } => x.tela !== null)
  if (!pares.length) return null
  const tela = pares.map((x) => x.tela)
  // largura em mm -> meia-largura em px de tela, pela escala dos próprios pontos
  const escala = pares.length >= 2 ? escalaTelaPorMm(pares[0].mundo, pares[pares.length - 1].mundo, pares[0].tela, pares[pares.length - 1].tela) : 0
  const meia = (largura / 2) * escala
  const { esquerda, direita, banda } = faixasLaterais(tela, meia)
  // handle para arrastar a largura: na borda, no meio da curva
  const meio = meioDaCurva(tela)
  const handle: [number, number] | null = meio && meia > 0 ? [meio.centro[0] + meio.normal[0] * meia, meio.centro[1] + meio.normal[1] * meia] : null
  function aoArrastar(e: React.PointerEvent) {
    if (!svgRef.current || !meio || !escala || !onLargura) return
    const r = svgRef.current.getBoundingClientRect()
    onLargura(limitar('largura', larguraArrastada(meio.centro, meio.normal, [e.clientX - r.left, e.clientY - r.top], escala)))
  }
  return (
    <svg ref={svgRef} role="img" aria-label={rotulo} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
      {banda && <path d={banda} fill="#fbbf24" fillOpacity={0.1} stroke="none" />}
      {esquerda && <path d={esquerda} fill="none" stroke="#fbbf24" strokeWidth={1} strokeOpacity={0.5} />}
      {direita && <path d={direita} fill="none" stroke="#fbbf24" strokeWidth={1} strokeOpacity={0.5} />}
      {handle && onLargura && (
        <circle
          cx={handle[0]} cy={handle[1]} r={7} fill="#fbbf24" stroke="#0b1220" strokeWidth={2}
          role="slider" aria-label={arrastarRotulo} aria-valuenow={Math.round(largura)} aria-valuemin={LIMITES.largura.min} aria-valuemax={LIMITES.largura.max}
          className="pointer-events-auto cursor-ns-resize"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault() }}
          onPointerMove={(e) => { if (e.buttons) aoArrastar(e) }}
        />
      )}
      <path d={caminhoSuave(tela)} fill="none" stroke="#fbbf24" strokeWidth={2} strokeDasharray="6 4" />
      {tela.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={5} fill="#0b1220" stroke="#fbbf24" strokeWidth={2} />
          <text x={x + 8} y={y - 8} fill="#fde68a" fontSize={10} fontFamily="monospace">{i + 1}</text>
        </g>
      ))}
    </svg>
  )
}

// ---- Fase B (08/12/2026): desenho da marcacao da lesao sobre os cortes ----
const _sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const _dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const _cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const _unit = (a: number[]): number[] => { const n = Math.hypot(a[0], a[1], a[2]); return n > 1e-9 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0] }

/** a geometria da marca a partir de um arrasto no plano (centro->borda; na seta, cauda->ponta) */
function geometriaDoArrasto(d: { plano: Plano; inicio: number[]; fim: number[] }, forma: FormaLesao, eixos: { normal: number[]; cima: number[] }): GeomLesao {
  const plano = d.plano as 'axial' | 'sagital' | 'coronal'
  if (forma === 'seta') return { alvo: d.fim, raio_mm: 6, raio_b_mm: 6, seta_cauda: d.inicio, normal: eixos.normal, cima: eixos.cima, plano_lesao: plano }
  const n = _unit(eixos.normal), c = _unit(eixos.cima), dir = _unit(_cross(n, c))
  const delta = _sub(d.fim, d.inicio)
  const along = _dot(delta, n)
  const inPlano = _sub(delta, [n[0] * along, n[1] * along, n[2] * along])
  // oval e retangulo: dois raios (meia-largura em cada eixo do plano), centro no
  // inicio do arrasto. Retangulo usa a MESMA geometria do oval - muda so o
  // desenho e a conta de acerto (dentro das metades, no servidor).
  if (forma === 'oval' || forma === 'retangulo') {
    const u = Math.abs(_dot(inPlano, dir)), v = Math.abs(_dot(inPlano, c))
    return { alvo: d.inicio, raio_mm: Math.max(u, 1), raio_b_mm: Math.max(v, 1), seta_cauda: null, normal: eixos.normal, cima: eixos.cima, plano_lesao: plano }
  }
  const r = Math.hypot(inPlano[0], inPlano[1], inPlano[2])
  return { alvo: d.inicio, raio_mm: Math.max(r, 1), raio_b_mm: Math.max(r, 1), seta_cauda: null, normal: eixos.normal, cima: eixos.cima, plano_lesao: plano }
}

type MarcacaoComPlano = MarcacaoLesao & { plano: Plano }

function geomParaMarcacao(g: GeomLesao, forma: FormaLesao): MarcacaoComPlano {
  return { forma, metodo: 'centro', alvo: g.alvo, raio_mm: g.raio_mm, raio_b_mm: g.raio_b_mm, normal: g.normal, cima: g.cima, seta_cauda: g.seta_cauda ?? undefined, plano: g.plano_lesao }
}

function passoParaMarcacao(p: PassoAula | null): MarcacaoComPlano | null {
  if (!p || !p.normal || !p.alvo) return null
  return {
    forma: p.forma ?? 'circulo', metodo: p.metodo ?? 'centro', alvo: p.alvo, raio_mm: p.raio_mm ?? 5,
    raio_b_mm: p.raio_b_mm, normal: p.normal, cima: p.cima ?? undefined, seta_cauda: p.seta_cauda ?? undefined,
    corte_inicio: p.corte_inicio ?? undefined, corte_fim: p.corte_fim ?? undefined, plano: p.plano_lesao ?? 'axial',
  }
}

function CamadaMarcacao({ marcacao, centro, naTela, rotulo }: { marcacao: MarcacaoLesao; centro: number[] | null; naTela: (m: number[]) => [number, number] | null; rotulo: string }) {
  if (!centro) return null
  const d = desenhoNoQuadro(marcacao, centro, naTela)
  if (!d) return null
  const cor = '#5eead4' // brand-300: o detalhe verde-agua do Radix
  if (d.tipo === 'seta') {
    const cauda = d.cauda ?? [d.cx, d.cy]
    const ang = Math.atan2(d.cy - cauda[1], d.cx - cauda[0]), a = 12
    return (
      <svg role="img" aria-label={rotulo} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <line x1={cauda[0]} y1={cauda[1]} x2={d.cx} y2={d.cy} stroke={cor} strokeWidth={2.5} />
        <line x1={d.cx} y1={d.cy} x2={d.cx - a * Math.cos(ang - 0.4)} y2={d.cy - a * Math.sin(ang - 0.4)} stroke={cor} strokeWidth={2.5} />
        <line x1={d.cx} y1={d.cy} x2={d.cx - a * Math.cos(ang + 0.4)} y2={d.cy - a * Math.sin(ang + 0.4)} stroke={cor} strokeWidth={2.5} />
      </svg>
    )
  }
  if (d.tipo === 'retangulo') {
    const rx = Math.max(d.rx, 2), ry = Math.max(d.ry, 2)
    return (
      <svg role="img" aria-label={rotulo} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
        <rect x={d.cx - rx} y={d.cy - ry} width={rx * 2} height={ry * 2} transform={`rotate(${d.anguloGraus} ${d.cx} ${d.cy})`} fill="rgba(94,234,212,0.14)" stroke={cor} strokeWidth={2} />
      </svg>
    )
  }
  return (
    <svg role="img" aria-label={rotulo} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
      <ellipse cx={d.cx} cy={d.cy} rx={Math.max(d.rx, 2)} ry={Math.max(d.ry, 2)} transform={`rotate(${d.anguloGraus} ${d.cx} ${d.cy})`} fill="rgba(94,234,212,0.14)" stroke={cor} strokeWidth={2} />
    </svg>
  )
}

/** PAINEL EM ICONES (05/12/2026, pedido do Luciano): cada secao do painel
 *  da direita vira um icone com o nome embaixo e a descricao ao passar o
 *  mouse; so a secao escolhida aparece. As outras continuam montadas
 *  (escondidas): uma aula em apresentacao ou uma marcacao nao se perde. */
const GRUPOS_PAINEL: readonly { chave: ChaveGrupo; icone: LucideIcon }[] = [
  { chave: 'protocolos', icone: Wand2 },
  { chave: 'serie', icone: Layers },
  { chave: 'janela', icone: Contrast },
  { chave: 'corte', icone: SquareStack },
  { chave: 'obliquo', icone: Rotate3d },
  { chave: 'tresD', icone: Box },
  { chave: 'medidas', icone: Ruler },
  { chave: 'gerar', icone: Scissors },
  { chave: 'panoramica', icone: Spline },
  { chave: 'pasta', icone: FolderOpen },
  { chave: 'momentos', icone: Star },
  { chave: 'aula', icone: GraduationCap },
  { chave: 'video', icone: Clapperboard },
  { chave: 'planejamento', icone: Bone },
  { chave: 'estruturas', icone: Shapes },
  { chave: 'ficha', icone: FileText },
]

// A2 (11/12/2026, pedido do Luciano): cores LEVES por ícone, agrupadas por
// função (visualização = azul/ciano, medidas = âmbar, saída = rosa, pastas =
// verde, ensino = teal), só para "quebrar" a monotonia cinza e dar um pouco de
// destaque. Classes literais completas para o Tailwind reconhecer no build.
const COR_ICONE: Record<ChaveGrupo, string> = {
  protocolos: 'text-violet-300/80',
  serie: 'text-sky-300/80',
  janela: 'text-sky-300/80',
  corte: 'text-sky-300/80',
  obliquo: 'text-cyan-300/80',
  tresD: 'text-cyan-300/80',
  medidas: 'text-amber-300/80',
  gerar: 'text-rose-300/80',
  panoramica: 'text-rose-300/80',
  pasta: 'text-emerald-300/80',
  momentos: 'text-amber-300/80',
  aula: 'text-brand-300/80',
  video: 'text-fuchsia-300/80',
  planejamento: 'text-orange-300/80',
  estruturas: 'text-violet-300/80',
  ficha: 'text-brand-300/80',
}

function Grupo({ chave, atual, children }: { chave: ChaveGrupo; atual: ChaveGrupo; children: ReactNode }) {
  return <div hidden={chave !== atual} data-grupo={chave}>{children}</div>
}

function GradeDoPainel({ atual, aoEscolher, grupos, t, medidas }: {
  atual: ChaveGrupo
  aoEscolher: (c: ChaveGrupo) => void
  grupos: readonly (typeof GRUPOS_PAINEL)[number][]
  t: (chave: string, valores?: Record<string, string | number>) => string
  medidas: number
}) {
  return (
    <>
    <div role="group" aria-label={t('grupos.rotulo')} className="sticky top-0 z-10 grid grid-cols-4 gap-1 border-b border-white/[0.08] bg-slate-950 p-2">
      {grupos.map(({ chave, icone: Icone }) => (
        <button
          key={chave}
          type="button"
          onClick={() => aoEscolher(chave)}
          aria-pressed={atual === chave}
          title={t(`grupos.${chave}.dica`)}
          className={`relative flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 text-[10px] leading-tight transition ${
            atual === chave ? 'bg-white/15 text-white ring-1 ring-white/30' : 'text-slate-400 hover:bg-white/[0.07] hover:text-slate-100'
          }`}
        >
          <Icone aria-hidden="true" className={`h-[18px] w-[18px] ${atual === chave ? '' : COR_ICONE[chave]}`} />
          <span className="text-center">{t(`grupos.${chave}.nome`)}</span>
          {chave === 'medidas' && medidas > 0 && (
            <span aria-hidden="true" className="absolute right-1 top-0.5 rounded-full bg-brand/90 px-1 font-mono text-[9px] text-slate-950">{medidas}</span>
          )}
        </button>
      ))}
      {/* 05/12/2026 (pedido do Luciano: "nao entendo o que cada um e capaz de
          fazer"): a descricao do icone escolhido fica ESCRITA logo abaixo da
          grade - antes so aparecia parando o mouse em cima (e no celular nem isso) */}
    </div>
    {/* BUG-14: a descricao ROLA com o conteudo (so a grade de icones fica presa
        no alto) - presa, ela cobria titulos e botoes, como "Gerar e salvar" */}
    <p data-testid="descricao-grupo" className="mx-2 mt-2 rounded-lg bg-white/[0.04] px-2 py-1.5 text-[11px] leading-snug text-slate-300">
      <b className="font-semibold text-white">{t(`grupos.${atual}.nome`)}:</b> {t(`grupos.${atual}.dica`)}
    </p>
    </>
  )
}

export interface PropsEstacao {
  estudo: string
  serieInicial?: string | null
  /** volta para onde a pessoa estava */
  onVoltar: () => void
  /** curador e administrador: gerar serie nova pela angulacao (etapa 1b) */
  podeGerarSerie?: boolean
  /** PLANO (21/12/2026): a volumetria/3D é do plano Workstation.
   *  default true (equipe/curadoria); a página da Estação passa o valor real. */
  podeVolumetria?: boolean
  /** 04/12/2026 (Estacao como tela da tomografia): aberta pelo visualizador,
   *  recebe a barra de acoes (Imprimir, Baixar, Minhas imagens, Enviar)... */
  barraAcoes?: ReactNode
  /** o andamento e o resultado das acoes: fica a vista com o menu fechado */
  avisoAcoes?: { texto: string; falha: boolean } | null
  /** ...a ficha da curadoria com as "Minhas anotacoes"... */
  painelFicha?: ReactNode
  /** ...e a navegacao pela sequencia de imagens ("2 de 5") */
  navegacao?: { posicao: string; anterior?: () => void; proxima?: () => void }
  /** texto do botao de voltar (ex.: "Visualizador") */
  rotuloVoltar?: string
  /** ficha da curadoria: as estruturas pintadas podem entrar no 3D (05/12/2026) */
  curationId?: number
  /** MODO PAINT DA ESTAÇÃO (21/12/2026): id da imagem (para as imagens de corte
   *  do pintor). Com ele + Workstation, aparece o botão "Pintura" na barra. */
  orthancReferenceId?: number
  /** plano Workstation: libera o modo Pintura (apagado+mensagem fora dele) */
  podeWorkstation?: boolean
  /** curador: pode publicar a própria pintura pessoal no acervo oficial */
  podePublicar?: boolean
  /** 05/12/2026 (Curadoria): a Estacao abre DENTRO de outra tela (ocupa o
   *  espaco que receber, sem cobrir a tela toda), sem "Voltar" e sem "Sair" -
   *  a tela de fora tem os dela */
  embutida?: boolean
}

/** serie gerada pela angulacao (resposta do servidor) */
interface SerieGerada {
  id: number
  serie_uid: string
  numero_serie: number
  total_cortes: number
  criado_em: string | null
  criado_por: string | null
  parametros: { nome?: string; intervalo_mm?: number; espessura_mm?: number; modo?: string }
}

/** RDX-103: de quanto em quanto tempo confere se o navegador voltou a desenhar */
const ESPERA_DA_PLACA_MS = 5000
const VOLTAS_SOZINHAS = 2
const API = process.env.NEXT_PUBLIC_API_URL

/** cortes que o trecho vai gerar (a mesma conta do servidor) */
export function contarCortes(de: number, ate: number, intervalo: number): number {
  if (!(intervalo > 0) || !Number.isFinite(de) || !Number.isFinite(ate)) return 0
  return Math.floor(Math.abs(ate - de) / intervalo + 1e-9) + 1
}

const CHAVE_GUIA = 'radix-estacao-guia-visto'
/** `textoNovaTela`: onde a nova tela muda o lugar das coisas */
const PASSOS_GUIA = ['quadros', 'linhas', 'mouse', 'ferramentas', 'painel'] as const

/** RDX-105: o que continua igual quando a escala muda. So entra aqui o que NAO esta em mm
 *  do exame (a espessura e a que a pessoa pediu, e vale igual na escala nova). */
interface Continuar {
  serie: string | null
  posicao: Cursor3d | null
  grupoPainel: ChaveGrupo
  layout: Layout
  ativo: Plano
  painel: boolean
  ferramenta: NomeFerramenta
  linhasVisiveis: boolean
  infoVisivel: boolean
  janela: ChaveJanela
  invertido: boolean
  nitidez: number
  suavizacao: number
  espessura: number
  modo: ModoEspessura
}

/**
 * RDX-105: calibrar, conferir ou desfazer muda todos os milimetros da tela. Recarregar a
 * pagina tirava a pessoa da Estacao. Aqui a Estacao inteira nasce de novo, no mesmo lugar:
 * marcas, trechos, volumes e estruturas em mm da escala antiga nao podem sobrar.
 */
export default function EstacaoTrabalho(props: PropsEstacao) {
  const [vez, setVez] = useState<{ n: number; continuar: Continuar | null }>({ n: 0, continuar: null })
  return <Estacao key={vez.n} {...props} continuar={vez.continuar} aoMudarEscala={(continuar) => setVez((v) => ({ n: v.n + 1, continuar }))} />
}

function Estacao({ continuar, aoMudarEscala, estudo, serieInicial, onVoltar, podeGerarSerie = false, podeVolumetria = true, barraAcoes, avisoAcoes, painelFicha, navegacao, rotuloVoltar, curationId, orthancReferenceId, podeWorkstation = true, podePublicar = false, embutida = false }: PropsEstacao & { continuar: Continuar | null; aoMudarEscala: (c: Continuar) => void }) {
  const t = useTranslations('Estacao')
  const naoCalibrado = useTranslations('Escala')('naoCalibrado')
  const tentarDeNovo = useTranslations('Comum')('tentarDeNovo')
  const comEscala = useMarcaDeEscala()
  const locale = useLocale()
  // letras de orientacao: D/E em portugues; R/L (padrao DICOM) em ingles e espanhol
  const idioma = locale === 'pt' ? 'pt' : 'en'
  const raiz = useRef<HTMLDivElement>(null)
  const { estreita, barraCurta, painelEmbaixo } = useFormaDaEstacao(raiz)
  const elementos = {
    axial: useRef<HTMLDivElement>(null),
    sagital: useRef<HTMLDivElement>(null),
    coronal: useRef<HTMLDivElement>(null),
    tresD: useRef<HTMLDivElement>(null),
  }
  const cena = useRef<Cena | null>(null)

  const [series, setSeries] = useState<SerieResumo[]>([])
  const [serie, setSerie] = useState<string | null>(continuar?.serie ?? serieInicial ?? null)
  const [erro, setErro] = useState('')
  // N2-01: a placa de video parou; "Recarregar imagem" abre o exame de novo
  const [imagemPerdida, setImagemPerdida] = useState<MotivoDaQueda | null>(null)
  const [vezQueAbriu, setVezQueAbriu] = useState(0)
  /** quantas vezes a imagem ja voltou sozinha nesta serie: se a placa cair sempre, para de insistir */
  const voltasSozinhas = useRef({ serie: '', vezes: 0 })
  const [layout, setLayout] = useState<Layout>(continuar?.layout ?? 'quatro')
  // 21/12/2026: modo PINTURA dentro da Estação (plano Workstation). Cobre a área
  // com o pintor de tomografia na camada pessoal (com reslice nas outras vistas).
  const [modoPintura, setModoPintura] = useState(false)
  // N2-07 (RDX-031): a Pintura abre no ponto em que a Estacao esta, e devolve o dela
  const [posicaoAoPintar, setPosicaoAoPintar] = useState<PosicaoNoExame | null>(null)
  const posicaoDaPintura = useRef<PosicaoNoExame | null>(null)
  const guardarPosicao = useCallback((p: PosicaoNoExame) => { posicaoDaPintura.current = p }, [])
  const { recado: recadoPlano, avisar: avisarPlano, limpar: limparRecadoPlano } = useRecadoPlano()
  // ROBUSTEZ (21/12/2026): a Estação resolve o orthanc_reference_id sozinha a
  // partir do curationId quando a tela que a abriu não o repassa — assim o modo
  // Pintura aparece em QUALQUER caminho que tenha o curationId, sem depender de
  // cada tela lembrar de passar o campo. Se vier pelo prop, usa direto.
  const [refBuscado, setRefBuscado] = useState<number | undefined>(undefined)
  useEffect(() => {
    if (orthancReferenceId !== undefined || curationId === undefined) return
    let cancelado = false
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${curationId}/serie-info`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { orthanc_reference_id?: number } | null) => {
        if (!cancelado && typeof d?.orthanc_reference_id === 'number') setRefBuscado(d.orthanc_reference_id)
      })
      .catch(() => undefined)
    return () => {
      cancelado = true
    }
  }, [orthancReferenceId, curationId])
  const refEfetivo = orthancReferenceId ?? refBuscado
  const temPintura = refEfetivo !== undefined && curationId !== undefined
  // linhas de referencia (crosshair) visiveis? (pedido do Luciano, 08/12/2026)
  const [linhasVisiveis, setLinhasVisiveis] = useState(continuar?.linhasVisiveis ?? true)
  // A3 (13/12/2026): mostrar sobre a imagem as informacoes de serie/volume
  // (nome do plano + corte/janela)? A pessoa pode OCULTAR para ver a imagem limpa.
  const [infoVisivel, setInfoVisivel] = useState(continuar?.infoVisivel ?? true)
  const [ativo, setAtivo] = useState<Plano>(continuar?.ativo ?? 'axial')
  const [ferramenta, setFerramenta] = useState<NomeFerramenta>(continuar?.ferramenta ?? 'linhas')
  const ferramentaRef = useRef(ferramenta) // a pessoa pode trocar enquanto o exame reabre
  ferramentaRef.current = ferramenta
  const [painel, setPainel] = useState(continuar?.painel ?? true)
  const [telaCheia, setTelaCheia] = useState(false)
  // RDX-038: a arrumacao nova usa os MESMOS quadros, painel e estados desta tela;
  // por isso ligar ou desligar com o exame aberto nao perde nada
  const [novaTela, setNovaTela] = useState(lerNovaTela)
  const [info, setInfo] = useState<Partial<Record<Plano, InfoQuadro>>>({})
  // MODO CINE (16/12/2026): passa os cortes de um plano automaticamente ("play").
  // Um plano por vez; null = parado. O timer chama avancarCineCorte (com loop).
  const [cinePlano, setCinePlano] = useState<Plano | null>(null)
  const [letras, setLetras] = useState<Partial<Record<Plano, ReturnType<typeof letrasDasBordas>>>>({})
  const [volume, setVolume] = useState<EstadoVolume | null>(null)
  /** o corte do meio ja apareceu, enquanto o volume baixa (RDX-263) */
  const [previaNaTela, setPreviaNaTela] = useState(false)
  // RDX-200: em serie gravada em coronal ou sagital, o quadro mostra outro plano do corpo
  const planoMostrado = (p: Plano): Plano => (p === 'tresD' ? p : volume?.mostra?.[p] ?? p)
  /** o inverso: o quadro que mostra aquele plano do corpo */
  const quadroQueMostra = (p: Plano): Plano => (volume?.mostra && p !== 'tresD' ? (['axial', 'sagital', 'coronal'] as const).find((q) => volume.mostra![q] === p) ?? p : p)
  const corDoPlano = (p: Plano) => COR[planoMostrado(p)] // a das linhas dele (RDX-210)
  const nomeDoPlano = (p: Plano) => t(`plano.${planoMostrado(p)}`)
  const [medidas, setMedidas] = useState<Medida[]>([])
  const [cursor, setCursor] = useState('')
  // timer do CINE: enquanto um plano estiver tocando, avanca 1 corte a cada
  // ~140 ms (com loop ao chegar no fim). Para ao pausar, trocar de plano ou sair.
  useEffect(() => {
    if (!cinePlano) return
    const id = window.setInterval(() => cena.current?.avancarCineCorte(cinePlano), 140)
    return () => window.clearInterval(id)
  }, [cinePlano])
  const [janela, setJanela] = useState<ChaveJanela>(continuar?.janela ?? 'osso')
  const [invertido, setInvertido] = useState(continuar?.invertido ?? false)
  const [nitidez, setNitidez] = useState(continuar?.nitidez ?? 0)
  // 05/12/2026 (Onda 1): suavizar ruido, desfazer/refazer, nomes das medidas, protocolo
  // padrão "suave" (1 = interpolação linear), igual ao load do volume (13/12/2026)
  const [suavizacao, setSuavizacao] = useState(continuar?.suavizacao ?? 1)
  const [historico, setHistorico] = useState({ desfazer: false, refazer: false })
  // RDX-036: as medidas ficam guardadas, por pessoa e serie
  const guardadas = useMedidasGuardadas()
  const nomesMedidas = guardadas.nomes
  const [protocolo, setProtocolo] = useState<Protocolo['chave'] | null>(null)
  // perfil de densidade aberto (uid da medida de distancia)
  const [perfilAberto, setPerfilAberto] = useState<string | null>(null)
  // 05/12/2026: o painel da direita virou uma grade de icones; so a secao escolhida aparece
  const [grupoPainel, setGrupoPainel] = useState<ChaveGrupo>(continuar?.grupoPainel ?? 'protocolos')
  // 11/12/2026 (pedido do Luciano): ao entrar no Reformatar (obliquo), a grade
  // de icones recolhe e vira uma barrinha "Acesse os recursos aqui" no topo,
  // liberando a largura do painel para os recursos do Reformatar. A barrinha
  // traz a grade de volta para navegar a outra secao.
  const [gradeRecolhida, setGradeRecolhida] = useState(false)
  useEffect(() => {
    setGradeRecolhida(grupoPainel === 'obliquo')
  }, [grupoPainel])
  // "Salvar como" da tomografia/RM (item 12): lista com caixinhas dos 4 tipos
  const [salvarComoAberto, setSalvarComoAberto] = useState(false)
  const [salvandoComo, setSalvandoComo] = useState(false)
  const gruposVisiveis = GRUPOS_PAINEL.filter((g) => (g.chave !== 'ficha' || Boolean(painelFicha)) && (g.chave !== 'estruturas' || curationId !== undefined))
  // nova tela: cada modo volta na secao em que a pessoa o deixou
  const modoAtual = modoDoGrupo(grupoPainel)
  const secaoDoModo = useRef<Partial<Record<Modo, ChaveGrupo>>>({})
  if (modoAtual) secaoDoModo.current[modoAtual] = grupoPainel
  function escolherModo(m: Modo) {
    setGrupoPainel(secaoDoModo.current[m] ?? GRUPOS_DO_MODO[m][0])
    setPainel(true)
    // sair de Medir larga a regua: um clique na imagem criaria medida sem querer
    if (m !== 'medir' && medindo) escolher('linhas')
  }
  // RDX-040: no modo Segmentar pinta-se nos proprios quadros. Escolher uma ferramenta
  // da barra larga o pincel; escolher uma de pintar o pega de volta
  const segmentando = novaTela && modoAtual === 'segmentar' && temPintura && podeWorkstation && !modoPintura
  const [pincel, setPincel] = useState(true)
  const pegarPincel = useCallback(() => setPincel(true), [])
  const comPincel = segmentando && pincel
  const cenaAtual = useCallback(() => cena.current, [])
  const temTeclado = useCallback(() => focoNaEstacao.current, [])
  useEffect(() => {
    if (!segmentando) return
    setPincel(true)
    setCinePlano(null) // com os cortes passando sozinhos nao da para pintar
  }, [segmentando])
  function trocarDeTela() {
    gravarNovaTela(!novaTela)
    setNovaTela(!novaTela)
    // sem ficha, a tela anterior nao tem o icone Estruturas
    if (novaTela && !gruposVisiveis.some((g) => g.chave === grupoPainel)) setGrupoPainel('protocolos')
  }
  function alternarFicha() {
    setPainel(!(painel && grupoPainel === 'ficha'))
    setGrupoPainel('ficha')
    if (medindo) escolher('linhas') // como ao trocar de modo (RDX-095)
  }
  // planejamento educacional (Onda 3, itens 5 e 7): canal e implante virtual
  const [plan, setPlan] = useState<Omit<EstadoPlanejamento, 'folga'>>({
    canal: [], marcandoCanal: false, implante: null, diametroMm: 4.1, comprimentoMm: 10, margemMm: MARGEM_PADRAO_MM,
  })
  const [espessura, setEspessura] = useState(continuar?.espessura ?? 0)
  const [modo, setModo] = useState<ModoEspessura>(continuar?.modo ?? 'mip')
  const [limiar, setLimiar] = useState<number | null>(null)
  const [atalhos, setAtalhos] = useState(false)
  // 01/12/2026: girar as linhas sem arrastar + guia do primeiro acesso
  const [anguloDigitado, setAnguloDigitado] = useState('')
  // 11/12/2026: desfazer/refazer da angulacao (Reformatar)
  const [anguloHist, setAnguloHist] = useState({ podeDesfazer: false, podeRefazer: false })
  const [guia, setGuia] = useState<number | null>(null)
  // etapa 1c: 3D avancado
  const [pred3d, setPred3d] = useState<Predefinicao3d>('osso')
  const [recorte, setRecorte] = useState<Recorte>(SEM_RECORTE)
  // 05/12/2026 (Documento Mestre 4.6): manter so a caixa ou remover a caixa
  const [modoRecorte, setModoRecorte] = useState<ModoRecorte>('manter')
  // Fase 2 (09/12/2026): desenhar a caixa do recorte arrastando o mouse nos
  // quadros 2D. So quando ligado uma camada captura o arrasto (nao atrapalha
  // medicoes/marcacoes); caixaArrasto guarda o retangulo em andamento.
  const [desenhandoCaixa, setDesenhandoCaixa] = useState(false)
  const [caixaArrasto, setCaixaArrasto] = useState<{ plano: Plano; x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [fino3d, setFino3d] = useState(false)
  const [detalhe3d, setDetalhe3d] = useState<Detalhe3d>('total')
  const [foto3d, setFoto3d] = useState<'esperando' | 'escondido' | null>(null)
  const gradeAgora = useRef(areas(layout, ativo))
  // etapa 1b: serie por angulacao
  const [gerDe, setGerDe] = useState(-10)
  const [gerAte, setGerAte] = useState(10)
  const [gerIntervalo, setGerIntervalo] = useState(1)
  const [gerNome, setGerNome] = useState('')
  const [gerando, setGerando] = useState(false)
  const [gerMensagem, setGerMensagem] = useState('')
  const [gerErro, setGerErro] = useState('')
  const [geradas, setGeradas] = useState<SerieGerada[]>([])
  // INICIO e FIM dos cortes (05/12/2026): marcados no corte que esta na tela
  const [marcaInicio, setMarcaInicio] = useState<MarcaCorte | null>(null)
  const [marcaFim, setMarcaFim] = useState<MarcaCorte | null>(null)
  const [ultimoGerado, setUltimoGerado] = useState<ItemPasta | null>(null)
  const usandoMarcas = Boolean(marcaInicio && marcaFim)
  // 05/12/2026: com Inicio e Fim, escolher SO quantidade OU espessura
  const [modoFaixa, setModoFaixa] = useState<ModoFaixa>('quantidade')
  const [qtdImagens, setQtdImagens] = useState(20)
  const [espFaixa, setEspFaixa] = useState(1)
  const [faixaNo3d, setFaixaNo3d] = useState(false)
  const distanciaMarcas = Math.abs(gerAte - gerDe)
  // o que vai para o servidor: com as marcas, sai da escolha simples; sem
  // elas, dos campos De/Ate/Intervalo (ajuste manual)
  const intervaloUsado = usandoMarcas
    ? (modoFaixa === 'quantidade' ? intervaloPorQuantidade(distanciaMarcas, qtdImagens) : espFaixa)
    : gerIntervalo
  const cortesUsados = contarCortes(gerDe, gerAte, intervaloUsado)
  const problema = usandoMarcas ? problemaDaFaixa(intervaloUsado, cortesUsados) : null
  const espessuraUsada = usandoMarcas && modoFaixa === 'espessura' ? Math.min(espFaixa, LIMITES_FAIXA.espessuraMax) : espessura
  const modoUsado: ModoEspessura = usandoMarcas && modoFaixa === 'espessura' ? 'media' : modo
  const [recarregarSeries, setRecarregarSeries] = useState(0)
  // pasta pessoal (01/12/2026): muda quando algo foi salvo nela (a lista recarrega)
  const [versaoPasta, setVersaoPasta] = useState(0)
  const [salvandoPasta, setSalvandoPasta] = useState(false)
  // panoramica a partir do volume (04/12/2026): pontos da arcada no axial
  const [arcada, setArcada] = useState<PontoArcada[]>([])
  // 11/12/2026 (pedido do Luciano): parâmetros da panorâmica ficam aqui (e não
  // só dentro do painel) para que o desenho da faixa sobre a axial use a mesma
  // largura que o painel mostra/gera.
  const [paramsPanoramica, setParamsPanoramica] = useState<Record<Parametro, number>>({
    espessura: LIMITES.espessura.padrao, intervalo: LIMITES.intervalo.padrao, largura: LIMITES.largura.padrao,
  })
  const [tracando, setTracando] = useState(false)
  const tracandoRef = useRef(false)
  tracandoRef.current = tracando
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao({ classe: 'tela-estacao' }) // pergunta com o tema escuro da Estacao

  // ---------------------------------------------------------------- series
  const listaNaoVeio = useRef(false)
  useEffect(() => {
    let vivo = true
    listaNaoVeio.current = false
    import('../../lib/estacao/dados')
      .then(({ listarSeries, eVolume }) => listarSeries(estudo).then((todas) => ({ todas, eVolume })))
      .then(({ todas, eVolume }) => {
        if (!vivo) return
        const volumes = todas.filter(eVolume)
        setSeries(volumes)
        if (!volumes.length) setErro(t('erroSemVolume'))
        else if (!serie || !volumes.some((s) => s.uid === serie)) setSerie(volumes[0].uid)
      })
      .catch((e: Error) => {
        if (!vivo) return
        listaNaoVeio.current = true
        setErro(e.message === 'sem-permissao' ? t('erroPermissao') : t('erroCarregar'))
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estudo, recarregarSeries])

  // ---------------------------------------------------------------- motor
  const devolver = useRef(continuar) // vale para a 1a abertura
  // RDX-142: o que os botoes mostram agora. A cena nasce sempre no padrao, e a pessoa pode
  // mexer neles enquanto o exame abre: a imagem tem de dizer o mesmo que o botao
  const vista = useRef({ linhasVisiveis, invertido, nitidez, suavizacao })
  vista.current = { linhasVisiveis, invertido, nitidez, suavizacao }
  const exameNaoAbriu = useRef(false)
  useEffect(() => {
    if (!serie) return
    let vivo = true
    // a cena DESTE efeito: a limpeza fecha so ela (trocar de serie depressa,
    // ou o React montar a tela duas vezes, nao mistura duas cenas)
    let minha: Cena | null = null
    let desligarMedidas = () => {}
    setVolume(null)
    setMedidas([])
    guardadas.trocarNomes({})
    setFoto3d(null)
    setProtocolo(null)
    setPlan((p) => ({ ...p, canal: [], marcandoCanal: false, implante: null }))
    setArcada([])
    setTracando(false)
    setErro('')
    exameNaoAbriu.current = false
    setPred3d('osso')
    setCinePlano(null) // troca de serie: para o "play" dos cortes
    setImagemPerdida(null)
    setTextoSeta(null)
    setRecorte(SEM_RECORTE)
    setModoRecorte('manter')
    setFino3d(false)
    setDetalhe3d('total')
    setLimiar(null)
    // void: o try/catch abaixo cobre a funcao inteira e mostra o erro na tela
    // (setErro); nada fica sem tratamento (Sonar S9383, 07/12/2026)
    void (async () => {
      try {
        const { Cena } = await import('../../lib/estacao/cena')
        if (!vivo) return
        const c = new Cena({
          textoNaoCalibrado: naoCalibrado,
          textoSemEscala: t('medidaSemEscala'),
          aoQuadro: (p, i) => {
            if (!vivo) return
            setInfo((atual) => ({ ...atual, [p]: i }))
            const cam = c.vp(p)?.getCamera()
            if (cam && p !== 'tresD') setLetras((atual) => ({ ...atual, [p]: letrasDasBordas(cam.viewUp, cam.viewPlaneNormal, idioma) }))
          },
          aoVolume: (v) => vivo && setVolume(v),
          aoMedidas: (m) => {
            if (!vivo) return
            setMedidas(m)
            guardadas.anotar()
            setHistorico(c.estadoHistorico?.() ?? { desfazer: false, refazer: false })
          },
          aoCursor: (texto) => vivo && setCursor(texto),
          aoPerderImagem: (motivo) => vivo && setImagemPerdida(motivo),
          ao3dDetalhe: (d) => vivo && setDetalhe3d(d),
        })
        minha = c
        cena.current?.fechar()
        cena.current = c
        c.aoPedirTexto = (inicial, pronto, editando) => setTextoSeta({ valor: inicial, pronto, antes: editando ? inicial : null })
        await c.abrir(estudo, serie, {
          axial: elementos.axial.current!,
          sagital: elementos.sagital.current!,
          coronal: elementos.coronal.current!,
          tresD: elementos.tresD.current!,
        })
        if (!vivo) return
        desligarMedidas = guardadas.ligar(c, serie)
        // troca de serie: a cena nova nasce com o corte fino; reaplica a
        // espessura e o modo que a tela mostra (antes ficavam so no botao)
        if (espessuraRef.current.mm) c.espessura(espessuraRef.current.mm, espessuraRef.current.modo)
        const antes = devolver.current
        devolver.current = null
        // o corte so vale na mesma serie: se a reabertura falhou, a pessoa pode ter escolhido outra
        if (antes?.posicao && antes.serie === serie) c.irParaPosicao(antes.posicao)
        const agora = vista.current
        c.escolherFerramenta(ferramentaRef.current)
        if (!agora.linhasVisiveis) c.mostrarLinhas(false)
        if (agora.invertido) c.inverter(true)
        if (agora.nitidez) c.nitidez(agora.nitidez)
        if (agora.suavizacao !== 1) c.suavizar(agora.suavizacao)
      } catch (e) {
        const semPermissao = (e as Error).message === 'sem-permissao'
        // RDX-132: com o desenho desligado no navegador, "tente de novo" nao ajudava ninguem
        const motivo = semPermissao ? null : await import('../../lib/estacao/motor').then((m) => m.porQueNaoDesenha()).catch(() => null)
        if (!vivo) return
        if (motivo) setImagemPerdida(motivo)
        else {
          exameNaoAbriu.current = true
          setErro(semPermissao ? t('erroPermissao') : t('erroCarregar'))
        }
      }
    })()
    return () => {
      vivo = false
      desligarMedidas()
      if (minha) {
        minha.fechar()
        if (cena.current === minha) cena.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estudo, serie, vezQueAbriu])

  // ref: o servidor demora a responder, e vale a tela de quando ele responde
  const reabrirNaEscalaNova = useRef((_serie: string) => {})
  // outra serie na tela: nada mudou nela, e a calibrada abre na escala nova quando for escolhida
  reabrirNaEscalaNova.current = (mudou) => mudou === serie && aoMudarEscala({
    serie, posicao: cena.current?.posicaoNoExame() ?? null, grupoPainel, layout, ativo, painel, ferramenta: ferramentaRef.current,
    linhasVisiveis, infoVisivel, janela, invertido, nitidez, suavizacao, espessura: espessuraRef.current.mm, modo: espessuraRef.current.modo,
  })

  /** a rede caiu ao abrir (RDX-142): pede de novo so o que faltou, no mesmo lugar */
  function tentarAbrirDeNovo() {
    setErro('')
    if (listaNaoVeio.current) setRecarregarSeries((n) => n + 1)
    if (exameNaoAbriu.current) setVezQueAbriu((n) => n + 1)
  }

  // RDX-103: o navegador nao deixou abrir a imagem (o Chrome libera em uns 2 minutos):
  // reabre sozinha quando der. Se a placa parou com o exame em uso, nao: reabrir repete a
  // carga que pode te-la derrubado, e apagaria o corte, os angulos e o recorte da pessoa.
  const nadaARefazer = arcada.length === 0 && plan.canal.length === 0 && !plan.implante
  const voltaSozinha = imagemPerdida === 'recusou' && nadaARefazer && (voltasSozinhas.current.serie !== serie || voltasSozinhas.current.vezes < VOLTAS_SOZINHAS)
  useEffect(() => {
    if (!voltaSozinha || !serie) return
    let vivo = true
    const relogio = setInterval(() => {
      void import('../../lib/estacao/motor').then(({ navegadorDesenha }) => {
        if (!vivo || document.hidden || !navegadorDesenha()) return
        vivo = false
        const v = voltasSozinhas.current
        voltasSozinhas.current = { serie, vezes: v.serie === serie ? v.vezes + 1 : 1 }
        setVezQueAbriu((n) => n + 1)
      })
    }, ESPERA_DA_PLACA_MS)
    return () => { vivo = false; clearInterval(relogio) }
  }, [voltaSozinha, serie])

  // series ja geradas pela angulacao a partir desta serie (so curadoria)
  useEffect(() => {
    if (!podeGerarSerie || !serie) return
    let vivo = true
    fetch(`${API}/reconstrucao/serie/${encodeURIComponent(serie)}/obliqua`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((lista: SerieGerada[]) => vivo && setGeradas(Array.isArray(lista) ? lista : []))
      .catch(() => vivo && setGeradas([]))
    return () => {
      vivo = false
    }
  }, [podeGerarSerie, serie, recarregarSeries])

  // a janela escolhida vale assim que o volume chega (escala do exame conhecida)
  useEffect(() => {
    if (!volume?.carregado) return
    aplicarJanela(janela)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume?.carregado])

  // layout novo: os quadros mudam de tamanho
  useEffect(() => {
    const id = requestAnimationFrame(() => cena.current?.redimensionar())
    return () => cancelAnimationFrame(id)
  }, [layout, ativo, painel, telaCheia, novaTela, painelEmbaixo])

  useEffect(() => {
    // so conta a tela cheia DA ESTACAO (a tela de fora pode ter a dela - BUG-08)
    const aoMudar = () => setTelaCheia(!!raiz.current && document.fullscreenElement === raiz.current)
    document.addEventListener('fullscreenchange', aoMudar)
    return () => document.removeEventListener('fullscreenchange', aoMudar)
  }, [])

  // ---------------------------------------------------------------- acoes
  const escolher = useCallback((nome: NomeFerramenta) => {
    cena.current?.escolherFerramenta(nome)
    setFerramenta(nome)
    setPincel(false)
  }, [])
  /** a pessoa pediu a ferramenta. Pedir as Linhas mostra as linhas, e o botao acompanha (RDX-203);
   *  `escolher('linhas')` so volta ao estado neutro, e as ocultas continuam ocultas */
  const pedir = useCallback((nome: NomeFerramenta) => {
    escolher(nome)
    if (nome !== 'linhas' || vista.current.linhasVisiveis) return
    setLinhasVisiveis(true)
    cena.current?.mostrarLinhas(true)
  }, [escolher])
  // nova tela (RDX-039): as ferramentas de medir ficam no modo Medir. Com uma
  // delas ativa (atalho ou protocolo), elas aparecem em qualquer modo
  const medindo = MEDIDAS_BARRA.some((f) => f.nome === ferramenta)
  const barras = !novaTela || modoAtual === 'medir' || medindo ? [FERRAMENTAS_BARRA, MEDIDAS_BARRA] : [FERRAMENTAS_BARRA]

  // A6 (13/12/2026): clicar de novo na ferramenta JÁ ativa a desliga, voltando
  // à navegação por linhas ('linhas' é o estado neutro; o Esc já fazia isso).
  const alternarFerramenta = useCallback((nome: NomeFerramenta) => {
    if (ferramenta === nome && nome !== 'linhas' && !comPincel) escolher('linhas')
    else pedir(nome)
  }, [escolher, pedir, ferramenta, comPincel])

  // 20/12/2026 (frente A, pedido do Luciano): ao abrir a PANORÂMICA, a Estação
  // fica só no quadro axial (layout 'um'), num corte CENTRAL do bloco de imagens
  // — é no axial que se marcam os pontos da arcada. Nos demais grupos, só troca
  // o painel da direita, como antes.
  const escolherGrupo = useCallback((chave: ChaveGrupo) => {
    setGrupoPainel(chave)
    if (chave === 'panoramica') {
      setLayout('um')
      setAtivo('axial')
      requestAnimationFrame(() => cena.current?.irParaCorteCentral?.('axial'))
    }
  }, [])

  function alternarPintura() {
    if (!modoPintura) {
      setCinePlano(null) // a passagem automatica levaria a Estacao embora por tras
      const cursor = cena.current?.posicaoNoExame?.()
      posicaoDaPintura.current = null
      setPosicaoAoPintar(cursor && serie ? { serie, cursor } : null)
    } else {
      const [antes, depois] = [posicaoAoPintar, posicaoDaPintura.current]
      const mudou = !!depois && (['coluna', 'linha', 'corte'] as const).some((c) => depois.cursor[c] !== antes?.cursor[c])
      if (mudou && depois.serie === serie) cena.current?.irParaPosicao?.(depois.cursor)
    }
    setModoPintura(!modoPintura)
  }

  /** RDX-362: o ponto lido no 3D da estrutura, nos tres planos */
  const levarAoPonto = ({ paciente }: LugarNoExame) => { if (paciente) cena.current?.irPara(paciente) }

  // RDX-173: do aviso do STL para o painel Medidas, onde fica "Calibrar medidas"
  const irCalibrar = podeGerarSerie ? () => {
    if (modoPintura) alternarPintura()
    setPainel(true)
    setGrupoPainel('medidas')
  } : undefined

  function aplicarJanela(chave: ChaveJanela) {
    setJanela(chave)
    const j = JANELAS.find((x) => x.chave === chave)
    cena.current?.janela(j ? j.largura : null, j ? j.nivel : null)
  }

  // 05/12/2026 (Documento Mestre 4.5: "MIP, MinIP e Average nao funcionam"):
  // a projecao so existe com o corte ESPESSO - com "fino" o botao do modo nao
  // mudava nada na tela. Escolher o modo com "fino" passa a usar 10 mm.
  const [espPassou, setEspPassou] = useState(false)
  const espessuraRef = useRef({ mm: continuar?.espessura ?? 0, modo: continuar?.modo ?? ('mip' as ModoEspessura) })
  function mudarEspessura(mm: number, novoModo = modo, escolheuModo = false) {
    const final = escolheuModo && !mm ? ESPESSURA_PADRAO_PROJECAO : mm
    setEspessura(final)
    setModo(novoModo)
    espessuraRef.current = { mm: final, modo: novoModo }
    cena.current?.espessura(final, novoModo)
  }

  /** DESFAZER / REFAZER as medidas (Ctrl+Z / Ctrl+Y) */
  // APAGAR PELO MOUSE (05/12/2026): parado sobre uma medida, aparece um "x"
  // pequeno ao lado dela; some meio segundo depois que o mouse sai
  const [apagavel, setApagavel] = useState<{ plano: Plano; uid: string; x: number; y: number } | null>(null)
  const esconderApagavel = useRef<ReturnType<typeof setTimeout> | null>(null)
  const quadroDoMouse = useRef<number | null>(null)
  function procurarMedida(p: Plano, ev: React.PointerEvent<HTMLElement>) {
    if (ev.buttons !== 0 || p === 'tresD') return
    const caixa = ev.currentTarget.getBoundingClientRect()
    const x = ev.clientX - caixa.left
    const y = ev.clientY - caixa.top
    if (quadroDoMouse.current !== null) cancelAnimationFrame(quadroDoMouse.current)
    quadroDoMouse.current = requestAnimationFrame(() => {
      quadroDoMouse.current = null
      const achada = cena.current?.medidaPerto(p, x, y)
      if (achada) {
        if (esconderApagavel.current) { clearTimeout(esconderApagavel.current); esconderApagavel.current = null }
        const [bx, by] = achada.botao
        setApagavel({ plano: p, uid: achada.uid, x: Math.min(Math.max(bx, 4), caixa.width - 24), y: Math.min(Math.max(by, 4), caixa.height - 24) })
      } else if (!esconderApagavel.current) {
        esconderApagavel.current = setTimeout(() => { esconderApagavel.current = null; setApagavel(null) }, 500)
      }
    })
  }
  function apagarDoMouse(uid: string) {
    cena.current?.apagarMedida(uid)
    setApagavel(null)
    setHistorico(cena.current?.estadoHistorico?.() ?? historico)
  }

  const [confirmarApagarTodas, setConfirmarApagarTodas] = useState(false)
  // BUG-14: texto da "Seta com texto" num campo dentro da Estacao
  const [textoSeta, setTextoSeta] = useState<{ valor: string; pronto: (texto: string) => void; /** editando: o texto de antes, para o Cancelar */ antes: string | null } | null>(null)
  function terminarTextoSeta(confirmar: boolean) {
    if (!textoSeta) return
    textoSeta.pronto(confirmar ? textoSeta.valor.trim().slice(0, 80) : textoSeta.antes ?? '')
    setTextoSeta(null)
  }

  function desfazer() { const h = cena.current?.desfazer(); if (h) setHistorico(h) }
  function refazer() { const h = cena.current?.refazer(); if (h) setHistorico(h) }

  /** realce de bordas e suavizacao do ruido (os dois juntos fazem o "filtro") */
  function aplicarFiltro(nit: number, suave: number) {
    setNitidez(nit)
    setSuavizacao(suave)
    cena.current?.nitidez(nit)
    cena.current?.suavizar(suave)
  }

  /** PROTOCOLO DE 1 CLIQUE: arruma quadros, janela, espessura, ferramenta e 3D */
  function aplicarProtocolo(p: Protocolo) {
    setProtocolo(p.chave)
    setLayout(p.layout)
    setAtivo(quadroQueMostra(p.ativo))
    aplicarJanela(p.janela)
    mudarEspessura(p.espessuraMm, p.modo)
    escolher(p.ferramenta)
    escolherPred3d(p.predefinicao3d)
  }

  // AULA GUIADA (05/12/2026, Onda 2): o estado da tela vira um passo e volta
  function estadoAula(): EstadoTela {
    const plano = planoMostrado(ativo)
    // sempre com `mostra`: "Usar a tela atual" junta os campos, e o valor antigo ficava
    return { layout, quadro: ativo, mostra: volume?.mostra && volume.mostra.axial !== 'axial' && plano !== 'tresD' ? plano : null, janela, espessura_mm: espessura, modo }
  }

  function aplicarPassoAula(p: PassoAula) {
    setLayout(p.layout)
    // passo de antes da RDX-200, em serie coronal ou sagital: o 1o quadro ja mostrava os cortes
    // gravados, e os outros, o plano do proprio nome
    setAtivo(p.mostra && p.quadro !== 'tresD' ? quadroQueMostra(p.mostra) : p.quadro === 'axial' ? 'axial' : quadroQueMostra(p.quadro))
    aplicarJanela(p.janela)
    mudarEspessura(p.espessura_mm, p.modo)
    // depois do layout montar os quadros
    window.setTimeout(() => cena.current?.irPara(p.centro), 60)
  }

  const capturarCliqueAula = useCallback((aoPonto: ((mundo: number[]) => void) | null) => {
    cena.current?.capturarClique?.(aoPonto ? (mundo) => aoPonto(mundo) : null)
  }, [])

  // Fase B: marcacao da lesao (previa do curador enquanto marca; revelacao no fim).
  const [marcacaoAula, setMarcacaoAula] = useState<MarcacaoComPlano | null>(null)
  const mostrarMarcacaoAula = useCallback((p: PassoAula | null) => {
    const m = passoParaMarcacao(p)
    setMarcacaoAula(m && m.plano !== 'tresD' ? { ...m, plano: cena.current?.quadroDoGuardado?.(m.plano, m.normal) ?? m.plano } : m)
  }, [])
  const marcarLesaoAula = useCallback((forma: FormaLesao, aoMarcar: (g: GeomLesao) => void) => {
    cena.current?.marcarLesao?.((d) => {
      const eixos = cena.current?.planoAtual(d.plano)
      if (!eixos) return
      const g = geometriaDoArrasto(d, forma, eixos)
      if (d.terminou) {
        aoMarcar(g)
        setMarcacaoAula(null)
        cena.current?.marcarLesao?.(null)
      } else {
        setMarcacaoAula(geomParaMarcacao(g, forma))
      }
    })
  }, [])

  // PLANEJAMENTO EDUCACIONAL: o implante leva o diametro/comprimento escolhidos
  const planImplante = plan.implante ? { ...plan.implante, diametroMm: plan.diametroMm, comprimentoMm: plan.comprimentoMm } : null
  const estadoPlan: EstadoPlanejamento = { ...plan, implante: planImplante, folga: planImplante ? folgaAoCanal(planImplante, plan.canal) : null }

  function mudarPlan(m: Partial<EstadoPlanejamento>) {
    setPlan((p) => ({ ...p, ...m }))
  }

  /** marcar o canal: cada clique num quadro de plano vira um ponto */
  function marcarCanal(ligar: boolean) {
    mudarPlan({ marcandoCanal: ligar })
    cena.current?.capturarClique?.(ligar ? (mundo) => setPlan((p) => ({ ...p, canal: [...p.canal, mundo] })) : null)
  }

  // RDX-095: o botao de parar fica na secao. Fora dela, na nova tela, os cliques na imagem
  // continuavam marcando o canal ou a arcada sem nada a vista para parar.
  // RDX-193: recolher o painel esconde o mesmo botao
  useEffect(() => {
    if (!novaTela) return
    if (plan.marcandoCanal && (!painel || grupoPainel !== 'planejamento')) marcarCanal(false)
    if (tracando && (!painel || grupoPainel !== 'panoramica')) setTracando(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novaTela, painel, grupoPainel, plan.marcandoCanal, tracando])

  /** implante no cruzamento das linhas, eixo na vertical da tela do quadro ativo */
  function colocarImplante() {
    const centro = cena.current?.centroDasLinhas()
    const plano = cena.current?.planoAtual(ativo === 'tresD' ? quadroQueMostra('coronal') : ativo)
    if (!centro || !plano) return
    mudarPlan({ implante: { centro, eixo: plano.cima.map((v) => -v), diametroMm: plan.diametroMm, comprimentoMm: plan.comprimentoMm } })
  }

  function escolherPred3d(p: Predefinicao3d) {
    setPred3d(p)
    setLimiar(null)
    cena.current?.predefinicao3d(p)
  }

  function aplicarRecorte(r: Recorte, modo: ModoRecorte = modoRecorte) {
    setModoRecorte(modo)
    setRecorte(cena.current?.recorte3d(r, modo) ?? r)
  }

  function mudarRecorte(eixo: 'x' | 'y' | 'z', ponta: 0 | 1, valor: number) {
    const novo: [number, number] = [...recorte[eixo]] as [number, number]
    novo[ponta] = valor
    // uma ponta nao passa da outra
    if (ponta === 0) novo[0] = Math.min(valor, novo[1] - 0.02)
    else novo[1] = Math.max(valor, novo[0] + 0.02)
    aplicarRecorte({ ...recorte, [eixo]: novo })
  }

  function mudarLimiar(hu: number | null) {
    setLimiar(hu)
    cena.current?.limiar3d(hu)
  }

  const [semTelaCheia, setSemTelaCheia] = useState(false)
  const [acoesAbertas, setAcoesAbertas] = useState(false)
  const acoesRef = useRef<HTMLDivElement>(null)
  // dentro do menu aberto, ou embaixo dele fechado (com X, porque cobre um pedaco do quadro)
  const textoDaAcao = avisoAcoes?.texto ?? ''
  const [avisoFechado, setAvisoFechado] = useState(false)
  useEffect(() => setAvisoFechado(false), [textoDaAcao])
  const avisoDaAcao = <span role={avisoAcoes?.falha ? 'alert' : 'status'} className={avisoAcoes?.falha ? 'text-amber-100' : 'text-white'}>{textoDaAcao}</span>
  useEffect(() => {
    if (!acoesAbertas) return
    const fora = (e: Event) => {
      const alvo = e.target as Element
      // as opcoes de Imprimir e de Enviar abrem fora daqui (portal)
      if (!acoesRef.current?.contains(alvo) && !alvo.closest?.('[role="menu"], [role="dialog"]')) setAcoesAbertas(false)
    }
    const esc = (e: KeyboardEvent) => { 
      // Imprimir e Enviar, abertos daqui, ficam por cima: o Esc e deles primeiro
      if (e.key !== 'Escape' || janelaPorCima(acoesRef.current) || [...document.querySelectorAll('[role="menu"]')].some((m) => !m.contains(acoesRef.current))) return
      e.stopPropagation()
      setAcoesAbertas(false)
    }
    document.addEventListener('pointerdown', fora, true)
    window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('pointerdown', fora, true); window.removeEventListener('keydown', esc, true) }
  }, [acoesAbertas])
  useEffect(() => {
    if (!semTelaCheia) return
    const hora = setTimeout(() => setSemTelaCheia(false), 6000)
    return () => clearTimeout(hora)
  }, [semTelaCheia])
  async function alternarTelaCheia() {
    try {
      // BUG-08 (relatorio de 06/12/2026): a Estacao fica dentro de outra area
      // que JA pode estar em tela cheia (o visualizador ou a Curadoria). Antes,
      // "ja existe tela cheia" fazia SAIR em vez de por a Estacao em tela cheia.
      if (document.fullscreenElement === raiz.current) await document.exitFullscreen()
      else await raiz.current?.requestFullscreen()
      setSemTelaCheia(false)
    } catch {
      setSemTelaCheia(true) // o navegador so aceita com um clique de verdade, e alguns nao aceitam nunca
    }
  }

  async function baixarFoto(plano: Plano = ativo) {
    const daVez = cena.current
    if (plano === 'tresD') { // RDX-111: espera o detalhe chegar
      if (foto3d === 'esperando') return
      if (!grade.area.tresD) { setFoto3d('escondido'); return } // quadro fora da tela nao desenha
      setFoto3d('esperando')
      await daVez?.detalheDo3dPronto().catch(() => undefined)
      if (cena.current !== daVez) return // trocou de serie durante a espera (o aviso ja saiu com ela)
      setFoto3d(gradeAgora.current.area.tresD ? null : 'escondido')
      if (!gradeAgora.current.area.tresD) return
    }
    const url = daVez?.foto(plano)
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = `radix-${planoMostrado(plano)}.png`
    a.click()
  }

  function baixarArquivo(url: string, nome: string) {
    const a = document.createElement('a')
    a.href = url
    a.download = nome
    a.click()
  }

  // "Salvar como" da tomografia/RM (item 12): para cada tipo marcado, dispara a
  // acao que ja existe. O volume axial baixa a serie em DICOM (ZIP); as
  // reformatacoes e os melhores momentos abrem o painel correspondente (de onde
  // a pessoa escolhe o que enviar); as marcadas baixam a imagem do quadro atual.
  async function salvarComoTomo(tipos: TipoSalvar[], imprimir: boolean) {
    setSalvandoComo(true)
    try {
      for (const tipo of tipos) {
        if (tipo === 'volume_axial' && typeof curationId === 'number') {
          const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${curationId}/download/dicom.zip`, { credentials: 'include' })
          if (r.ok) {
            const url = URL.createObjectURL(await r.blob())
            baixarArquivo(url, `radix-imago-${curationId}-dicom.zip`)
            setTimeout(() => URL.revokeObjectURL(url), 10000)
          }
        } else if (tipo === 'marcadas') {
          void baixarFoto()
        } else if (tipo === 'reformatacoes') {
          setGrupoPainel('pasta')
        } else if (tipo === 'momentos') {
          setGrupoPainel('momentos')
        }
      }
      if (imprimir && typeof curationId === 'number') await imprimirResumoCuradoria(curationId)
    } finally {
      setSalvandoComo(false)
      setSalvarComoAberto(false)
    }
  }

  // Item 12.3: imprime a descricao da curadoria (vem do servidor) + as
  // marcacoes + as MEDICOES (estado ao vivo da Estacao). Abre uma janela so de
  // impressao; o HTML e montado pela parte pura (montarResumoImpressao).
  async function imprimirResumoCuradoria(id: number) {
    const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${id}/ficha-resumo`, { credentials: 'include' })
    if (!r.ok) return
    const resumo = (await r.json()) as ResumoFicha
    const paraImpressao: MedidaImpressao[] = medidas.map((m, i) => ({ nome: nomesMedidas[m.uid] || t('nomeMedidaPadrao', { n: i + 1 }), texto: m.texto }))
    const html = montarResumoImpressao(resumo, paraImpressao, {
      titulo: t('salvarComo.impressao.titulo'),
      descricao: t('salvarComo.impressao.descricao'),
      achados: t('salvarComo.impressao.achados'),
      marcacoes: t('salvarComo.impressao.marcacoes'),
      medicoes: t('salvarComo.impressao.medicoes'),
      marcacaoLinha: t('salvarComo.impressao.marcacaoLinha'),
      semConteudo: t('salvarComo.impressao.semConteudo'),
      rodape: t('salvarComo.impressao.rodape'),
    })
    // sem escrita direta de HTML (ASVS): a folha vai por um Blob URL, nao por
    // document.write. Ao carregar, abre a impressao do navegador.
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const w = window.open(url, '_blank')
    if (!w) { URL.revokeObjectURL(url); return }
    w.addEventListener('load', () => { w.focus(); w.print() })
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  // "Sair": o mesmo da Topbar (a Estacao ocupa a tela inteira, sem a Topbar)
  const [saindo, setSaindo] = useState(false)
  async function sair() {
    setSaindo(true)
    // depois de sair nao da mais para gravar (RDX-036): espera o que falta, por pouco tempo
    await Promise.race([guardadas.caderno()?.gravarJa(), new Promise((ok) => setTimeout(ok, 4000))])
    cena.current?.fechar()
    await sairDoSistema()
    setSaindo(false) // se a pessoa escolheu ficar, na pergunta do navegador
  }

  // ETAPA 1b + PASTA PESSOAL (01/12/2026): gera os cortes paralelos ao plano
  // do quadro ativo (com as linhas giradas, o plano obliquo), de "De" ate "Ate"
  // a cada "intervalo". O servidor calcula na resolucao do menor voxel e grava
  // como tomografia reformatada:
  //  - destino "pasta": na PASTA PESSOAL (estudo privado, so a pessoa ve);
  //  - destino "estudo": serie nova DENTRO do estudo (curador e administrador).
  /** INICIO / FIM: guarda o corte que esta no quadro ativo */
  function marcarCorte(tipo: 'inicio' | 'fim') {
    setGerErro('')
    const plano = ativo === 'tresD' ? null : cena.current?.planoAtual(ativo)
    const i = ativo === 'tresD' ? undefined : info[ativo]
    if (!plano || ativo === 'tresD') {
      setGerErro(t('gerar.escolhaPlano'))
      return
    }
    const marca: MarcaCorte = { plano: ativo, ...plano, corte: i?.corte ?? 0, total: i?.total ?? 0, gravado: cena.current?.corteGravado(ativo) ?? null }
    const outra = tipo === 'inicio' ? marcaFim : marcaInicio
    if (outra && !mesmoPlano(marca, outra)) {
      setGerErro(t('inicioFim.planoDiferente'))
      return
    }
    const inicio = tipo === 'inicio' ? marca : marcaInicio
    const fim = tipo === 'fim' ? marca : marcaFim
    if (tipo === 'inicio') setMarcaInicio(marca)
    else setMarcaFim(marca)
    if (inicio && fim) {
      const faixa = faixaDasMarcas(inicio, fim)
      setGerDe(faixa.de)
      setGerAte(faixa.ate)
      if (faixaNo3d) cena.current?.faixa3d(planosDaFaixa(inicio, fim))
    }
  }

  function limparMarcas() {
    setMarcaInicio(null)
    setMarcaFim(null)
    if (faixaNo3d) {
      cena.current?.faixa3d([])
      setFaixaNo3d(false)
    }
  }

  /** 3D SO DO TRECHO entre Inicio e Fim (liga/desliga) */
  function alternarFaixa3d() {
    if (!marcaInicio || !marcaFim) return
    const ligado = cena.current?.faixa3d(faixaNo3d ? [] : planosDaFaixa(marcaInicio, marcaFim)) ?? false
    setFaixaNo3d(ligado)
  }

  async function gerarSerie(destino: 'pasta' | 'estudo') {
    setGerMensagem('')
    setGerErro('')
    // com Inicio e Fim marcados: o plano e a posicao do Inicio (a faixa vai
    // de 0 ate a distancia do Fim); senao, o plano do quadro ativo e o De/Ate
    const plano = usandoMarcas && marcaInicio ? faixaDasMarcas(marcaInicio, marcaFim as MarcaCorte).plano
      : ativo === 'tresD' ? null : cena.current?.planoAtual(ativo)
    if (!plano || !serie) {
      setGerErro(t('gerar.escolhaPlano'))
      return
    }
    if (problema) {
      setGerErro(t(`faixa.problema.${problema}`, { min: LIMITES_FAIXA.intervaloMin, max: LIMITES_FAIXA.intervaloMax, maximo: LIMITES_FAIXA.maxCortes }))
      return
    }
    const cortes = cortesUsados
    const naPasta = destino === 'pasta'
    const ok = await pedirConfirmacao({
      titulo: t(naPasta ? 'gerar.pastaTitulo' : 'gerar.confirmarTitulo'),
      texto: t(naPasta ? 'gerar.pastaTexto' : 'gerar.confirmarTexto', { cortes, plano: nomeDoPlano(usandoMarcas && marcaInicio ? marcaInicio.plano : ativo) }),
      botao: t(naPasta ? 'gerar.pastaBotao' : 'gerar.confirmarBotao'),
      cancelar: t('gerar.cancelar'),
    })
    if (!ok) return
    const marcar = naPasta ? setSalvandoPasta : setGerando
    marcar(true)
    const corpo = {
      ...plano,
      inicio_mm: gerDe,
      fim_mm: gerAte,
      intervalo_mm: intervaloUsado,
      espessura_mm: espessuraUsada,
      modo: modoUsado,
      nome: gerNome.trim(),
    }
    try {
      const r = await fetch(
        naPasta ? `${API}/pasta/reformatacao` : `${API}/reconstrucao/serie/${encodeURIComponent(serie)}/obliqua`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(naPasta ? { ...corpo, serie_uid: serie } : corpo),
        },
      )
      const dados = await r.json().catch(() => ({}))
      if (!r.ok) {
        setGerErro(typeof dados?.detail === 'string' ? dados.detail : t('gerar.erro'))
        return
      }
      if (naPasta) {
        setGerMensagem(t('gerar.salvaNaPasta', { cortes: dados.total_imagens }))
        if (typeof dados?.id === 'number') setUltimoGerado(dados as ItemPasta)
        setVersaoPasta((n) => n + 1)
      } else {
        setGerMensagem(t('gerar.pronta', { numero: dados.numero_serie, cortes: dados.total_cortes }))
        setRecarregarSeries((n) => n + 1)
      }
    } catch {
      setGerErro(t('gerar.erro'))
    } finally {
      marcar(false)
    }
  }

  // RECORTE DE CORTES (08/12/2026): com Início e Fim marcados no AXIAL, salva o
  // intervalo [primeiro..último] na Minha pasta (cortes originais, copiados
  // fiéis). A prancha em PDF sai depois, pela Minha pasta (fluxo que já existe).
  async function salvarRecorteCortes() {
    setGerMensagem('')
    setGerErro('')
    if (!serie || !marcaInicio || !marcaFim || marcaInicio.plano !== 'axial' || marcaFim.plano !== 'axial') {
      setGerErro(t('recorte.precisaAxial', { quadro: volume?.nativo ? t('planoDaSerie') : t('plano.axial') }))
      return
    }
    // RDX-075: plano girado ou exame inclinado: copiar pelo numero mostrado salvava cortes que ninguem viu
    if (marcaInicio.gravado === null || marcaFim.gravado === null) {
      setGerErro(t('recorte.outroPlano'))
      return
    }
    const primeiro = Math.min(marcaInicio.gravado, marcaFim.gravado)
    const ultimo = Math.max(marcaInicio.gravado, marcaFim.gravado)
    const ok = await pedirConfirmacao({
      titulo: t('recorte.titulo'),
      texto: t('recorte.texto', { primeiro, ultimo, cortes: ultimo - primeiro + 1 }),
      botao: t('recorte.botao'),
      cancelar: t('gerar.cancelar'),
    })
    if (!ok) return
    setSalvandoPasta(true)
    try {
      const r = await fetch(`${API}/pasta/recorte-cortes`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serie_uid: serie, primeiro, ultimo, nome: gerNome.trim() }),
      })
      const dados = await r.json().catch(() => ({}))
      if (!r.ok) {
        setGerErro(typeof dados?.detail === 'string' ? dados.detail : t('recorte.erro'))
        return
      }
      setGerMensagem(t('recorte.salvo', { cortes: dados.total_imagens }))
      if (typeof dados?.id === 'number') setUltimoGerado(dados as ItemPasta)
      setVersaoPasta((n) => n + 1)
    } catch {
      setGerErro(t('recorte.erro'))
    } finally {
      setSalvandoPasta(false)
    }
  }

  // abre uma serie da pasta: no mesmo estudo, so troca a serie; no estudo
  // privado da pessoa, abre a Estacao nele
  function abrirDaPasta(estudoDestino: string, serieDestino: string) {
    if (estudoDestino === estudo) {
      setSerie(serieDestino)
      return
    }
    window.location.assign(`/estacao?estudo=${encodeURIComponent(estudoDestino)}&serie=${encodeURIComponent(serieDestino)}`)
  }

  // plano das linhas que giram: o quadro ativo (no 3D, o axial)
  const planoGiro: 'axial' | 'sagital' | 'coronal' = ativo === 'tresD' ? 'axial' : ativo
  // o teclado (efeito montado uma vez) le o plano atual por aqui
  const planoGiroAtual = useRef(planoGiro)
  planoGiroAtual.current = planoGiro

  const SEM_HIST = { podeDesfazer: false, podeRefazer: false }
  function girarLinhas(graus: number) {
    cena.current?.girarLinhas(planoGiroAtual.current, graus)
    setAnguloHist(cena.current?.estadoAngulos() ?? SEM_HIST)
  }

  function aplicarAngulo() {
    const alvo = Number(anguloDigitado.replace(',', '.'))
    if (!Number.isFinite(alvo) || Math.abs(alvo) > 180) return
    const atual = cena.current?.inclinacao(planoGiro) ?? 0
    girarLinhas(alvo - atual)
    setAnguloDigitado('')
  }

  // 11/12/2026: restaurar/desfazer/refazer a angulacao do Reformatar
  function restaurarAngulos() {
    cena.current?.restaurarAngulos()
    setAnguloHist(cena.current?.estadoAngulos() ?? SEM_HIST)
  }
  function desfazerAngulo() { setAnguloHist(cena.current?.desfazerAngulo() ?? SEM_HIST) }
  function refazerAngulo() { setAnguloHist(cena.current?.refazerAngulo() ?? SEM_HIST) }

  // GUIA DO PRIMEIRO ACESSO: abre sozinho uma vez (lembrado neste navegador);
  // o botao "?" da barra de cima abre de novo
  useEffect(() => {
    try {
      if (!window.localStorage.getItem(CHAVE_GUIA)) setGuia(0)
    } catch {
      // navegador sem armazenamento: o guia fica no botao
    }
  }, [])

  function fecharGuia() {
    setGuia(null)
    try {
      window.localStorage.setItem(CHAVE_GUIA, '1')
    } catch {
      // sem armazenamento: abre de novo na proxima vez
    }
  }

  function alternarAmpliar(p: Plano) {
    setAtivo(p)
    setLayout((l) => (l === 'um' ? 'quatro' : 'um'))
  }

  // tracar a arcada: cada clique no axial vira um ponto (a cena segura o
  // clique antes das outras ferramentas); o axial fica ativo
  useEffect(() => {
    const c = cena.current
    if (!c) return
    if (tracando) {
      setAtivo('axial')
      c.tracarArcada((mundo, px) => setArcada((a) => (a.length >= MAX_PONTOS ? a : [...a, { mundo, px }])))
    } else c.tracarArcada(null)
    return () => c.tracarArcada(null)
  }, [tracando, volume?.carregado])

  const desfazerRef = useRef(desfazer)
  desfazerRef.current = desfazer
  const refazerRef = useRef(refazer)
  refazerRef.current = refazer

  // EMBUTIDA (Curadoria, 05/12/2026): a tela de fora tem os atalhos dela; a
  // Estacao so responde ao teclado depois de um clique DENTRO dela (e para
  // de responder com um clique fora)
  const focoNaEstacao = useRef(!embutida)
  useEffect(() => {
    if (!embutida) return
    const aoApertar = (ev: PointerEvent) => { focoNaEstacao.current = !!raiz.current?.contains(ev.target as Node) }
    document.addEventListener('pointerdown', aoApertar, true)
    return () => document.removeEventListener('pointerdown', aoApertar, true)
  }, [embutida])

  // o que o teclado precisa saber sem recriar o ouvinte a cada mudanca
  const teclasRef = useRef({ novaTela: false, pintando: false, atalhos: false, marcandoCanal: false, ativo: 'axial' as Plano, pararCanal: () => {} })
  teclasRef.current = { novaTela, pintando: modoPintura && temPintura, atalhos, marcandoCanal: plan.marcandoCanal, ativo, pararCanal: () => marcarCanal(false) }

  // atalhos de teclado (fora de campos de texto)
  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      const alvo = ev.target as HTMLElement | null
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable)) return
      if (!focoNaEstacao.current) return
      // RDX-031: com a Pintura aberta o teclado e dela. Antes as setas passavam
      // tambem os cortes escondidos, e Ctrl+Z desfazia uma medida sem mostrar
      if (teclasRef.current.pintando) return
      // Ctrl+Z desfaz; Ctrl+Y ou Ctrl+Shift+Z refaz (medidas)
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
        const tecla = ev.key.toLowerCase()
        if (tecla === 'z' && !ev.shiftKey) { desfazerRef.current(); ev.preventDefault(); return }
        if (tecla === 'y' || (tecla === 'z' && ev.shiftKey)) { refazerRef.current(); ev.preventDefault(); return }
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return
      // tracando a arcada: Esc para; Backspace tira o ultimo ponto
      if (tracandoRef.current && ev.key === 'Escape') { setTracando(false); ev.preventDefault(); return }
      if (tracandoRef.current && ev.key === 'Backspace') { setArcada((a) => a.slice(0, -1)); ev.preventDefault(); return }
      // BUG-14: Esc fecha a lista de atalhos e para a marcacao do canal
      if (ev.key === 'Escape' && teclasRef.current.atalhos) { setAtalhos(false); ev.preventDefault(); return }
      if (ev.key === 'Escape' && teclasRef.current.marcandoCanal) { teclasRef.current.pararCanal(); ev.preventDefault(); return }
      // BUG-11: setas para cima/baixo (e PageUp/PageDown, de 10 em 10) passam os cortes do quadro ativo
      const passo = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[ev.key]
      if (passo && teclasRef.current.ativo !== 'tresD') { cena.current?.passarCorte(teclasRef.current.ativo, passo); ev.preventDefault(); return }
      const k = ev.key.toUpperCase()
      const f = [...FERRAMENTAS_BARRA, ...MEDIDAS_BARRA].find((x) => x.tecla === k)
      if (f) {
        pedir(f.nome)
        if (teclasRef.current.novaTela && MEDIDAS_BARRA.includes(f)) setGrupoPainel('medidas')
        ev.preventDefault()
        return
      }
      const l = LAYOUTS.find((x) => x.tecla === k)
      if (l) { setLayout(l.chave); ev.preventDefault(); return }
      if (k === 'F') { void alternarTelaCheia(); ev.preventDefault() }
      else if (k === 'I') { setInvertido((v) => { cena.current?.inverter(!v); return !v }); ev.preventDefault() }
      else if (k === 'P') { setPainel((v) => !v); ev.preventDefault() }
      else if (k === '?') { setAtalhos((v) => !v); ev.preventDefault() }
      else if (ev.key === '[' || ev.key === '{') { girarLinhas(ev.key === '{' ? 5 : 1); ev.preventDefault() }
      else if (ev.key === ']' || ev.key === '}') { girarLinhas(ev.key === '}' ? -5 : -1); ev.preventDefault() }
      else if (ev.key === 'Escape') escolher('linhas')
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escolher, pedir])

  const grade = useMemo(() => areas(layout, ativo), [layout, ativo])
  gradeAgora.current = grade
  // onde da para pintar: os planos a vista, menos as miniaturas do quadro unico
  const quadrosDePintar = useMemo(() => (['axial', 'sagital', 'coronal'] as Plano2d[]).filter((p) => grade.area[p] && (layout !== 'um' || p === ativo)), [grade, layout, ativo])
  const cortesNaTela = { axial: info.axial?.corte, sagital: info.sagital?.corte, coronal: info.coronal?.corte }
  const serieAtual = series.find((s) => s.uid === serie)
  const quadroAtivo = info[ativo]

  const botoesDeLayout = (
    <div role="group" aria-label={t('layouts')} className={`flex shrink-0 items-center gap-1 ${novaTela ? '' : 'mx-auto rounded-xl border border-white/10 bg-black/20 p-1'}`}>
      {LAYOUTS.map(({ chave, icone: Icone, tecla }) => (
        <button
          key={chave}
          type="button"
          onClick={() => setLayout(chave)}
          aria-pressed={layout === chave}
          aria-label={`${t(`layout.${chave}`)} (${tecla})`}
          title={`${t(`layout.${chave}`)} (${tecla})`}
          className={`flex ${novaTela ? 'h-7' : 'h-8'} w-9 items-center justify-center rounded-lg transition ${layout === chave ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}
        >
          <Icone aria-hidden="true" className="h-4 w-4" />
        </button>
      ))}
    </div>
  )
  // apagado fora do plano Workstation
  const botaoPintura = temPintura && (
    <button
      type="button"
      aria-pressed={modoPintura}
      onClick={() => (podeWorkstation ? alternarPintura() : avisarPlano('Workstation'))}
      aria-label={t('pinturaDica')}
      title={t('pinturaDica')}
      className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${FOCO} ${
        modoPintura ? 'border-brand bg-brand text-white shadow-sm' : 'border-brand/60 text-brand-50 hover:bg-brand/15'
      } ${podeWorkstation ? '' : BOTAO_APAGADO}`}
    >
      <Paintbrush aria-hidden="true" className="h-4 w-4" />
      <span className="hidden sm:inline">{t('pintura')}</span>
    </button>
  )
  // so a nova tela tem arrumacao de celular
  const compacta = novaTela && barraCurta
  const numero = (v: number, casas = 2) => v.toFixed(casas).replace('.', locale === 'en' ? '.' : ',')

  return (
    <CortesNoPonto.Provider value={levarAoPonto}>
    <div
      ref={raiz}
      data-estacao
      data-embutida={embutida ? '' : undefined}
      data-nova-tela={novaTela ? '' : undefined}
      data-painel-embaixo={novaTela && painelEmbaixo ? '' : undefined}
      className={`tela-estacao ${embutida ? 'relative isolate z-0 h-full w-full rounded-2xl' : 'fixed inset-0 z-50'} grid select-none text-slate-200 ${
        // no celular o painel fica embaixo da imagem: ao lado, sobravam uns 80 px para os quadros (RDX-095).
        // A barra do alto cresce se os botoes nao couberem numa linha: nenhum sai da tela (RDX-193)
        novaTela ? `grid-cols-[44px_minmax(0,1fr)_auto] gap-1 p-1 ${painel && painelEmbaixo ? 'grid-rows-[minmax(40px,auto)_auto_minmax(0,1fr)_38%_24px]' : barraCurta ? 'grid-rows-[minmax(40px,auto)_auto_minmax(0,1fr)_24px]' : 'grid-rows-[minmax(40px,auto)_34px_minmax(0,1fr)_24px]'}` : 'grid-cols-[60px_minmax(0,1fr)_auto] grid-rows-[52px_minmax(0,1fr)_30px] gap-2 p-2'
      }`}
      style={{
        colorScheme: 'dark',
        background: FUNDO,
      }}
    >
      {/* ------------------------------------------------ barra de cima */}
      <header className={`relative z-30 col-span-3 flex items-center rounded-2xl ${compacta ? 'flex-wrap gap-x-0.5 px-1' : 'gap-3 px-3'} ${vidro}`}>
        {!embutida && (
          <button type="button" onClick={onVoltar} aria-label={rotuloVoltar ?? t('voltar')} title={rotuloVoltar ?? t('voltar')} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-300 hover:bg-white/10 hover:text-white">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            {!compacta && (rotuloVoltar ?? t('voltar'))}
          </button>
        )}
        {/* RDX-234: sempre a esquerda. No canto direito fica o X que fecha o 3D, e o segundo clique saia da conta */}
        {!embutida && (
          <button type="button" onClick={() => void sair()} disabled={saindo} aria-label={t(saindo ? 'saindo' : 'sair')} title={t(saindo ? 'saindo' : 'sair')} className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-slate-400 hover:bg-white/10 hover:text-white">
            <LogOut aria-hidden="true" className="h-4 w-4" />
            <span role="status" className={`whitespace-nowrap ${saindo ? '' : 'hidden 2xl:inline'}`}>{t(saindo ? 'saindo' : 'sair')}</span>
          </button>
        )}
        {navegacao && (
          <div role="group" aria-label={t('sequencia')} className="flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/20 px-0.5">
            <button type="button" onClick={navegacao.anterior} disabled={!navegacao.anterior} aria-label={t('imagemAnterior')} title={t('imagemAnterior')}
              className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30">
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            </button>
            <span className="px-1 font-mono text-[11px] text-slate-300">{navegacao.posicao}</span>
            <button type="button" onClick={navegacao.proxima} disabled={!navegacao.proxima} aria-label={t('imagemProxima')} title={t('imagemProxima')}
              className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30">
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        )}
        {!compacta && <div className="h-6 w-px bg-white/10" />}
        <div className={compacta ? 'sr-only' : 'min-w-0'}>
          <h1 className="flex items-baseline text-sm font-semibold tracking-tight text-white">
            <span className="truncate">{t('titulo')}</span>
            {/* marcador de diagnóstico: versão das telas + se o pincel está disponível */}
            <span aria-hidden="true" className="ml-2 shrink-0 font-mono text-[10px] font-normal text-slate-400" title={t('versaoDica')}>
              {VERSAO_PUBLICADA ?? t('versaoDesconhecida')} · {temPintura ? 'pincel:sim' : 'pincel:não'}
            </span>
          </h1>
          <p className="truncate text-[11px] text-slate-400">
            {serieAtual ? t('resumoSerie', { numero: serieAtual.numero ?? '—', cortes: serieAtual.cortes, modalidade: serieAtual.modalidade }) : t('carregando')}
          </p>
        </div>
        {novaTela ? <AvisosDoAlto semCalibrar={volume?.escalaConfirmada === false} medidas={guardadas.situacao} /> : botoesDeLayout}
        {novaTela && <span className="ml-auto" />}
        <button
          type="button"
          onClick={() => { const v = !linhasVisiveis; setLinhasVisiveis(v); cena.current?.mostrarLinhas(v) }}
          aria-pressed={linhasVisiveis}
          aria-label={t('linhasReferencia')}
          title={t('linhasReferencia')}
          data-teste="alternar-linhas"
          className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-lg transition ${linhasVisiveis ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}
        >
          <Crosshair aria-hidden="true" className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setInfoVisivel((v) => !v)}
          aria-pressed={infoVisivel}
          aria-label={t('infoSerie')}
          title={t('infoSerie')}
          data-teste="alternar-info-serie"
          className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-lg transition ${infoVisivel ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}
        >
          {infoVisivel ? <Eye aria-hidden="true" className="h-4 w-4" /> : <EyeOff aria-hidden="true" className="h-4 w-4" />}
        </button>
        {barraAcoes && (
          // RDX-101: em tela larga, lado a lado; nas outras, num menu. Antes elas quebravam em
          // 3 linhas e saiam da barra (BUG-14: nao podem empurrar para fora os botoes do canto)
          // na barra curta o menu se prende a barra inteira: preso ao botao, saia pela esquerda da tela
          <div ref={acoesRef} className={compacta ? 'shrink-0' : 'relative shrink-0'}>
            <button type="button" onClick={() => setAcoesAbertas((v) => !v)} aria-expanded={acoesAbertas} data-menu-acoes title={t('acoes')}
              className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs text-slate-300 hover:bg-white/10 hover:text-white min-[1700px]:hidden ${FOCO}`}>
              <Download aria-hidden="true" className="h-4 w-4" />
              <span className={compacta ? 'sr-only' : ''}>{t('acoesCurto')}</span>
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
            <div role="group" aria-label={t('acoes')}
              className={`${acoesAbertas ? 'flex' : 'hidden'} absolute right-0 top-full z-40 mt-2 w-max flex-col items-stretch gap-1.5 rounded-xl border border-white/10 bg-slate-950 p-2 shadow-2xl min-[1700px]:static min-[1700px]:mt-0 min-[1700px]:flex min-[1700px]:flex-row min-[1700px]:items-center min-[1700px]:border-0 min-[1700px]:bg-transparent min-[1700px]:p-0 min-[1700px]:shadow-none [&_button]:whitespace-nowrap`}>
              {acoesAbertas && textoDaAcao && <div data-aviso-acoes className="max-w-[260px] px-1 text-xs">{avisoDaAcao}</div>}
              {barraAcoes}
            </div>
            {textoDaAcao && !acoesAbertas && !avisoFechado && (
              <div data-aviso-acoes className="absolute right-0 top-full z-30 mt-2 flex w-max max-w-[320px] items-start gap-2 rounded-lg border border-white/10 bg-slate-950 px-3 py-1.5 text-xs shadow-xl">
                {avisoDaAcao}
                <button type="button" onClick={() => setAvisoFechado(true)} aria-label={t('fecharAviso')} className={`shrink-0 rounded p-0.5 text-slate-300 hover:bg-white/10 hover:text-white ${FOCO}`}><X aria-hidden="true" className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>
        )}
        {/* 22/12/2026 (pedido do Luciano): PINTURA em destaque, no topo à direita.
            Na nova tela ela fica no modo Segmentar. */}
        {!novaTela && botaoPintura}
        <button type="button" onClick={trocarDeTela} aria-pressed={novaTela} aria-label={t('modos.trocar')} title={t(novaTela ? 'modos.voltarDica' : 'modos.trocarDica')}
          className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-lg transition ${novaTela ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
          <LayoutDashboard aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => setGuia(0)} aria-label={t('guia.abrir')} title={t('guia.abrir')} className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white">
          <HelpCircle aria-hidden="true" className="h-4 w-4" />
        </button>
        {!compacta && ( // no celular nao ha teclado; com teclado, o ? continua abrindo
          <button type="button" onClick={() => setAtalhos((v) => !v)} aria-pressed={atalhos} aria-label={t('atalhos')} title={`${t('atalhos')} (?)`} className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white">
            <Keyboard aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
        <button type="button" onClick={() => void alternarTelaCheia()} aria-label={telaCheia ? t('sairTelaCheia') : t('telaCheia')} title={`${telaCheia ? t('sairTelaCheia') : t('telaCheia')} (F)`} className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white">
          {telaCheia ? <Shrink aria-hidden="true" className="h-4 w-4" /> : <Expand aria-hidden="true" className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => setPainel((v) => !v)} aria-pressed={painel} aria-label={painel ? t('fecharPainel') : t('abrirPainel')} title={`${painel ? t('fecharPainel') : t('abrirPainel')} (P)`} className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white">
          {painel ? <PanelRightClose aria-hidden="true" className="h-4 w-4" /> : <PanelRightOpen aria-hidden="true" className="h-4 w-4" />}
        </button>
      </header>
      {novaTela && (
        <BarraDosModos modo={painel ? modoAtual : null} aoEscolher={escolherModo} medidas={medidas.length} layouts={botoesDeLayout} estreita={barraCurta} emDuasFileiras={painelEmbaixo}
          ficha={painelFicha ? { aberta: painel && grupoPainel === 'ficha', alternar: alternarFicha } : null} />
      )}

      {/* ------------------------------------------------ ferramentas */}
      <nav aria-label={t('ferramentas')} className={`flex flex-col items-center overflow-y-auto ${novaTela ? 'gap-0 rounded-xl py-1 [&_button]:h-8 [&_button]:w-9 [&_[role=group]]:gap-0' : 'gap-1 rounded-2xl py-2'} ${vidro}`}>
        {/* 22/12/2026: o botão PINTURA passou para o topo à direita (pedido do Luciano). */}
        {/* 05/12/2026: desfazer e refazer sempre a vista (antes so no painel de medidas e no Ctrl+Z) */}
        <button type="button" onClick={desfazer} disabled={!historico.desfazer} aria-label={t('desfazerDica')} title={t('desfazerDica')}
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent">
          <Undo2 aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
        <button type="button" onClick={refazer} disabled={!historico.refazer} aria-label={t('refazerDica')} title={t('refazerDica')}
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent">
          <Redo2 aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
        <div className="my-1 h-px w-8 bg-white/10" />
        {barras.map((grupo, i) => (
          <div key={i} role="group" aria-label={i === 0 ? t('navegacao') : t('medidas')} className="flex flex-col items-center gap-1">
            {i === 1 && <div className="my-1 h-px w-8 bg-white/10" />}
            {grupo.map(({ nome, icone: Icone, tecla }) => (
              <button
                key={nome}
                type="button"
                onClick={() => alternarFerramenta(nome)}
                aria-pressed={ferramenta === nome && !comPincel}
                aria-label={`${t(`ferramenta.${nome}`)} (${tecla})`}
                title={`${t(`ferramenta.${nome}`)} (${tecla})`}
                className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition ${FOCO} ${
                  ferramenta === nome && !comPincel ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO
                }`}
              >
                {/* o detalhe verde-agua: a barrinha da ferramenta ativa */}
                {ferramenta === nome && !comPincel && <span aria-hidden="true" className="absolute -left-1 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-brand-300" />}
                <Icone aria-hidden="true" className="h-[18px] w-[18px]" />
              </button>
            ))}
          </div>
        ))}
        <div className="my-1 h-px w-8 bg-white/10" />
        <button type="button" onClick={restaurarAngulos} aria-label={t('restaurarAngulos')} title={t('restaurarAngulos')} className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white">
          <RotateCcw aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
        <button type="button" onClick={() => cena.current?.restaurarZoom()} aria-label={t('restaurarZoom')} title={t('restaurarZoom')} className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white">
          <Scan aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
        <button type="button" onClick={() => baixarFoto()} aria-label={t('foto')} title={t('foto')} className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white">
          <Camera aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
        {ehVolume(serieAtual?.modalidade) && (
          <button type="button" onClick={() => setSalvarComoAberto(true)} aria-label={t('salvarComo.abrir')} title={t('salvarComo.abrir')} className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white">
            <Download aria-hidden="true" className="h-[18px] w-[18px]" />
          </button>
        )}
      </nav>

      <SalvarComoTomografia
        aberto={salvarComoAberto}
        curationId={curationId ?? null}
        ocupado={salvandoComo}
        onFechar={() => setSalvarComoAberto(false)}
        aoConfirmar={(tipos, imprimir) => void salvarComoTomo(tipos, imprimir)}
      />

      {textoSeta && (
        <div role="dialog" aria-modal="true" aria-label={t('textoSeta.titulo')} className="absolute inset-0 z-[70] flex items-center justify-center bg-black/50">
          <form onSubmit={(e) => { e.preventDefault(); terminarTextoSeta(true) }} className="w-80 space-y-2 rounded-2xl border border-white/15 bg-slate-950 p-4 text-slate-100 shadow-2xl">
            <label className="block text-sm font-semibold">{t('textoSeta.titulo')}
              <input autoFocus maxLength={80} value={textoSeta.valor} onChange={(e) => setTextoSeta({ ...textoSeta, valor: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); terminarTextoSeta(false) } }}
                placeholder={t('textoSeta.exemplo')} className={`mt-1.5 ${CAMPO}`} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => terminarTextoSeta(false)} className={BOTAO_SECUNDARIO}>{t(textoSeta.antes === null ? 'textoSeta.semTexto' : 'textoSeta.cancelar')}</button>
              <button type="submit" className={BOTAO_PRINCIPAL}>{t(textoSeta.antes === null ? 'textoSeta.ok' : 'textoSeta.salvar')}</button>
            </div>
          </form>
        </div>
      )}

      {/* ------------------------------------------------ quadros */}
      <main
        className={`relative grid min-h-0 min-w-0 ${novaTela ? 'gap-1' : 'gap-2'}`}
        style={{ gridTemplateColumns: grade.colunas, gridTemplateRows: grade.linhas }}
        aria-label={t('quadros')}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-radix-pasta')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
        onDrop={(e) => {
          const dado = e.dataTransfer.getData('application/x-radix-pasta')
          if (!dado) return
          e.preventDefault()
          try {
            const { estudo, serie } = JSON.parse(dado) as { estudo?: string; serie?: string }
            if (estudo && serie) abrirDaPasta(estudo, serie)
          } catch { /* conteúdo arrastado não é um item da pasta */ }
        }}
      >
        {PLANOS.map((p) => {
          const area = grade.area[p]
          const i = info[p]
          const l = letras[p]
          // miniatura do minimapa (A4): plano ortogonal pequeno no layout "um";
          // some a tralha (barra de cortes, ferramentas, informacoes) para ficar limpa
          const ehMini = layout === 'um' && !!area && p !== ativo
          return (
            <section
              key={p}
              aria-label={nomeDoPlano(p)}
              data-plano={p}
              onPointerDown={() => setAtivo(p)}
              onPointerMove={(ev) => { if (!comPincel) procurarMedida(p, ev) }}
              onDoubleClick={() => alternarAmpliar(p)}
              className={`quadro-estacao group relative min-h-0 min-w-0 overflow-hidden rounded-xl border bg-black ${area ? '' : 'hidden'} ${
                ativo === p ? 'border-white/30 shadow-[0_0_0_1px_rgba(255,255,255,.08)]' : 'border-white/[0.08]'
              }`}
              style={{ gridArea: area }}
            >
              <div ref={elementos[p]} className={`absolute inset-0 ${p === 'axial' && tracando ? 'cursor-crosshair' : ''}`} onContextMenu={(e) => e.preventDefault()} />
              {/* "primeiro corte na hora" (14/12/2026): enquanto o volume baixa, o
                  quadro axial mostra o corte do meio como imagem 2D (previa, sem
                  ferramentas). Some sozinho quando o volume fica pronto. */}
              {p === 'axial' && area && volume && !volume.carregado && (
                <div className="absolute inset-0 z-10"><PreviaCorte2d estudo={estudo} serie={serie} aoMostrar={setPreviaNaTela} /></div>
              )}
              {/* barra de rolagem dos CORTES (14/12/2026): arraste para passar os
                  cortes, alem da roda do mouse e das setas. So nos quadros 2D com
                  mais de um corte. Fica na borda direita. */}
              {!ehMini && p !== 'tresD' && i && i.total > 1 && (
                <input
                  type="range"
                  min={1}
                  max={i.total}
                  value={i.corte}
                  onChange={(e) => cena.current?.irParaCorte(p, Number(e.target.value))}
                  aria-label={t('quadro.barraCortes', { plano: nomeDoPlano(p) })}
                  title={t('quadro.barraCortes', { plano: nomeDoPlano(p) })}
                  data-barra-cortes={p}
                  className="absolute right-1 top-16 bottom-8 z-20 w-3 cursor-pointer accent-sky-400"
                  style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                />
              )}
              {/* CINE (16/12/2026): "play" que passa os cortes deste plano
                  automaticamente (loop). Um plano por vez. Fica entre os
                  controles do quadro e a barra de rolagem: no canto, cobria o de
                  ampliar (RDX-098). */}
              {!ehMini && p !== 'tresD' && i && i.total > 1 && (
                <button
                  type="button"
                  onClick={() => setCinePlano((v) => (v === p ? null : p))}
                  aria-pressed={cinePlano === p}
                  title={cinePlano === p ? t('quadro.cinePausar') : t('quadro.cinePassar', { plano: nomeDoPlano(p) })}
                  aria-label={cinePlano === p ? t('quadro.cinePausar') : t('quadro.cinePassar', { plano: nomeDoPlano(p) })}
                  data-cine={p}
                  className={`absolute right-1 top-9 z-20 rounded p-1 ${cinePlano === p ? 'bg-sky-500 text-white' : 'bg-black/60 text-sky-200 hover:bg-black/80'}`}
                >
                  {cinePlano === p ? <Pause aria-hidden="true" className="h-3.5 w-3.5" /> : <Play aria-hidden="true" className="h-3.5 w-3.5" />}
                </button>
              )}
              {p !== 'tresD' && (plan.canal.length > 0 || plan.implante) && (
                <CamadaPlanejamento estado={estadoPlan} naTela={(m) => cena.current?.naTela(p, m) ?? null}
                  plano={cena.current?.planoAtual(p) ?? null} rotulo={t('planejamento.camada')} />
              )}
              {p === 'axial' && arcada.length > 0 && <TracadoArcada pontos={arcada} naTela={(m) => cena.current?.naTela('axial', m) ?? null} rotulo={t('panoramica.tracado')} largura={paramsPanoramica.largura} onLargura={(mm) => setParamsPanoramica((v) => ({ ...v, largura: mm }))} arrastarRotulo={t('panoramica.arrastarLargura')} />}
              {marcacaoAula && marcacaoAula.plano === p && p !== 'tresD' && (
                <CamadaMarcacao marcacao={marcacaoAula} centro={cena.current?.planoAtual(p)?.centro ?? null} naTela={(m) => cena.current?.naTela(p, m) ?? null} rotulo={t('aula.marcacaoCamada')} />
              )}
              {/* Fase 2 (09/12/2026): camada de captura do arrasto da caixa do 3D.
                  So aparece no modo "Desenhar caixa"; isola o Cornerstone (as
                  medicoes/marcacoes continuam intactas quando o modo esta desligado). */}
              {desenhandoCaixa && p !== 'tresD' && (
                <div
                  className="absolute inset-0 z-30 cursor-crosshair touch-none"
                  role="application"
                  aria-label={t('tres.caixaDesenharQuadro', { plano: nomeDoPlano(p) })}
                  onPointerDown={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    e.currentTarget.setPointerCapture?.(e.pointerId)
                    const x = e.clientX - r.left
                    const y = e.clientY - r.top
                    setCaixaArrasto({ plano: p, x0: x, y0: y, x1: x, y1: y })
                  }}
                  onPointerMove={(e) => {
                    if (!caixaArrasto || caixaArrasto.plano !== p) return
                    const r = e.currentTarget.getBoundingClientRect()
                    setCaixaArrasto({ ...caixaArrasto, x1: e.clientX - r.left, y1: e.clientY - r.top })
                  }}
                  onPointerUp={() => {
                    const c = caixaArrasto
                    setCaixaArrasto(null)
                    if (!c || c.plano !== p) return
                    if (Math.abs(c.x1 - c.x0) < 6 || Math.abs(c.y1 - c.y0) < 6) return // clique/arrasto curto: ignora
                    const novo = cena.current?.recorteDaCaixa(p, c.x0, c.y0, c.x1, c.y1)
                    if (novo) { setRecorte(novo); setModoRecorte('manter') }
                  }}
                >
                  {caixaArrasto && caixaArrasto.plano === p && (
                    <div
                      className="pointer-events-none absolute border-2 border-brand-300 bg-brand-300/10"
                      style={{
                        left: Math.min(caixaArrasto.x0, caixaArrasto.x1),
                        top: Math.min(caixaArrasto.y0, caixaArrasto.y1),
                        width: Math.abs(caixaArrasto.x1 - caixaArrasto.x0),
                        height: Math.abs(caixaArrasto.y1 - caixaArrasto.y0),
                      }}
                    />
                  )}
                </div>
              )}
              {apagavel?.plano === p && !comPincel && (
                <button
                  type="button"
                  onClick={() => apagarDoMouse(apagavel.uid)}
                  onPointerEnter={() => { if (esconderApagavel.current) { clearTimeout(esconderApagavel.current); esconderApagavel.current = null } }}
                  onPointerLeave={() => { esconderApagavel.current = setTimeout(() => { esconderApagavel.current = null; setApagavel(null) }, 500) }}
                  aria-label={t('apagarEstaMedida')}
                  title={t('apagarEstaMedida')}
                  style={{ left: apagavel.x, top: apagavel.y }}
                  className="absolute z-20 flex h-5 w-5 items-center justify-center rounded-full border border-white/40 bg-black/70 text-white/90 shadow transition hover:border-red-300 hover:bg-red-500/90 hover:text-white"
                >
                  <X aria-hidden="true" className="h-3 w-3" />
                </button>
              )}
              {/* rotulo do plano, com a cor das linhas dele (A3: ocultavel) */}
              {infoVisivel && (
                <div data-nome-do-plano className={`pointer-events-none absolute flex items-center rounded-md bg-black/55 font-semibold text-white backdrop-blur-sm ${ehMini ? 'left-1 top-6 gap-1 px-1 text-[9px]' : 'left-2 top-2 gap-1.5 px-2 py-0.5 text-[11px]'}`}>
                  <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: corDoPlano(p) }} />
                  {p === 'axial' && volume?.nativo ? t('planoDaSerie') : nomeDoPlano(p)}
                </div>
              )}
              {/* controles no proprio quadro (01/12/2026): zoom, mover e brilho/contraste com o mouse */}
              {!ehMini && (
              <div
                role="toolbar"
                aria-label={t('controlesQuadro', { plano: nomeDoPlano(p) })}
                className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-lg bg-black/55 p-0.5 text-slate-300 opacity-70 backdrop-blur-sm transition hover:opacity-100 focus-within:opacity-100"
              >
                <BotaoQuadro rotulo={t('quadro.aproximar')} onClick={() => cena.current?.zoomPasso(p, 1.25)}><ZoomIn aria-hidden="true" className="h-3.5 w-3.5" /></BotaoQuadro>
                <BotaoQuadro rotulo={t('quadro.afastar')} onClick={() => cena.current?.zoomPasso(p, 0.8)}><ZoomOut aria-hidden="true" className="h-3.5 w-3.5" /></BotaoQuadro>
                <AlcaArrastar rotulo={t('quadro.mover')} aoArrastar={(dx, dy) => cena.current?.moverArrastando(p, dx, dy)}>
                  <Move aria-hidden="true" className="h-3.5 w-3.5" />
                </AlcaArrastar>
                {p !== 'tresD' && (
                  <AlcaArrastar rotulo={t('quadro.janela')} aoArrastar={(dx, dy) => cena.current?.janelaArrastando(p, dx, dy)}>
                    <SunMedium aria-hidden="true" className="h-3.5 w-3.5" />
                  </AlcaArrastar>
                )}
                <BotaoQuadro
                  rotulo={layout === 'um' ? t('restaurarQuadros') : t('ampliarQuadro', { plano: nomeDoPlano(p) })}
                  onClick={() => alternarAmpliar(p)}
                >
                  {layout === 'um' ? <Minimize2 aria-hidden="true" className="h-3.5 w-3.5" /> : <Maximize2 aria-hidden="true" className="h-3.5 w-3.5" />}
                </BotaoQuadro>
              </div>
              )}
              {/* na frente das linhas de referencia, com fundo: a de baixo sumia atras
                  da linha (RDX-133). Na miniatura tambem (RDX-138) */}
              {l && (
                <>
                  <span aria-hidden="true" data-letra="cima" className={`left-1/2 top-1.5 -translate-x-1/2 ${LETRA}`}>{l.cima}</span>
                  <span aria-hidden="true" data-letra="baixo" className={`bottom-1.5 left-1/2 -translate-x-1/2 ${LETRA}`}>{l.baixo}</span>
                  <span aria-hidden="true" data-letra="esquerda" className={`left-1.5 top-1/2 -translate-y-1/2 ${LETRA}`}>{l.esquerda}</span>
                  <span aria-hidden="true" data-letra="direita" className={`${ehMini ? 'right-1.5' : 'right-5'} top-1/2 -translate-y-1/2 ${LETRA}`}>{l.direita}</span>
                </>
              )}
              {/* 05/12/2026 (item 4): o 3D so e montado quando o volume termina de chegar */}
              {p === 'tresD' && volume && !volume.carregado && (
                <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-slate-400 [text-shadow:none]">
                  {t(previaNaTela ? 'tresDAguarda' : 'carregandoVolume', { pct: volume.progresso })}
                </p>
              )}
              {/* RDX-111: menos detalhe nunca fica escondido, e a pessoa pode pedir a qualidade total */}
              {p === 'tresD' && detalhe3d === 'simples' && !ehMini && (
                <p role="status" data-3d-simples className="absolute inset-x-2 bottom-7 z-10 flex flex-wrap items-center justify-center gap-x-2 rounded-lg bg-black/75 px-2 py-1 text-center text-[11px] text-slate-200">
                  {t('tres.simples')}
                  <button type="button" onClick={() => cena.current?.qualidade3d(fino3d)} title={t('tres.simplesDica')} className="font-medium text-white underline">{t('tres.simplesBotao')}</button>
                </p>
              )}
              {/* corte e janela no alto (embaixo fica a regua de escala, em mm) — A3: ocultavel */}
              {infoVisivel && !ehMini && i && p !== 'tresD' && (
                <span className="pointer-events-none absolute left-2 top-8 rounded bg-black/45 px-1.5 py-0.5 font-mono text-[10px] leading-tight text-slate-300">
                  {t('corteDe', { n: i.corte, total: i.total })} · {Math.round(i.zoom * 100)}%
                  {i.largura !== null && <><br />{t('larguraNivel', { l: i.largura, n: i.nivel ?? '' })}</>}
                  {espessura > 0 && <><br /><span data-espessura>{t('espessuraMm', { mm: espessura })} · {t(`modo.${modo}`)}</span></>}
                  {i.inclinacao !== null && i.inclinacao !== undefined && i.inclinacao !== 0 && <><br />∠ {numero(i.inclinacao, 1)}°</>}
                  {/* A3 (13/12/2026): série e volume (matriz · voxel · escala) sobre a imagem */}
                  {volume?.dimensoes && volume.espacamento && (
                    <><br />{volume.dimensoes.join('×')} · {volume.semEscalaFisica ? t('pixelSemTamanho') : comEscala(`${numero(Math.min(...volume.espacamento), 2)} mm`, volume.escalaConfirmada)} · {volume.escala?.emHu ? 'HU' : t('escalaPropria')}</>
                  )}
                </span>
              )}
            </section>
          )
        })}
        {semTelaCheia && (
          <div role="status" className={`absolute inset-x-0 top-6 z-30 mx-auto w-fit max-w-md rounded-xl bg-slate-950/80 px-4 py-3 text-sm text-amber-100 ${vidro}`}>{t('telaCheiaRecusada')}</div>
        )}
        {erro && (
          <div role="alert" className={`absolute inset-x-0 top-6 mx-auto w-fit max-w-md rounded-xl px-4 py-3 text-sm text-red-200 ${vidro}`}>
            {erro}
            {erro === t('erroCarregar') && (
              <button type="button" onClick={tentarAbrirDeNovo} className={`mt-2 ${BOTAO_PRINCIPAL}`}>{tentarDeNovo}</button>
            )}
          </div>
        )}
        <AvisoDasMedidas situacao={guardadas.situacao} aoTentar={() => void guardadas.caderno()?.gravarJa()} aoLer={() => guardadas.caderno()?.esquecerDescartadas()} />
        {imagemPerdida && <QuedaDaPlaca motivo={imagemPerdida} voltaSozinha={voltaSozinha} aoRecarregarImagem={() => setVezQueAbriu((n) => n + 1)} className={vidro} />}
        {atalhos && (
          <div role="dialog" aria-label={t('atalhos')} className={`absolute left-1/2 top-1/2 z-20 w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-2xl p-5 ${vidro} bg-slate-950/70`}>
            <h2 className="mb-3 text-sm font-semibold text-white">{t('atalhos')}</h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              {[...FERRAMENTAS_BARRA, ...MEDIDAS_BARRA].map((f) => (
                <div key={f.nome} className="flex justify-between gap-2"><dt className="text-slate-400">{t(`ferramenta.${f.nome}`)}</dt><dd><kbd className="rounded border border-white/20 px-1.5 font-mono">{f.tecla}</kbd></dd></div>
              ))}
              {[['layouts', '1–4'], ['passarCortes', '↑ ↓'], ['passarDez', 'PgUp PgDn'], ['desfazer', 'Ctrl+Z'], ['telaCheia', 'F'], ['inverter', 'I'], ['abrirPainel', 'P'], ['voltarLinhas', 'Esc'], ['girarUm', '[  ]'], ['girarCinco', 'Shift + [  ]']].map(([k, tecla]) => (
                <div key={k} className="flex justify-between gap-2"><dt className="text-slate-400">{t(k)}</dt><dd><kbd className="rounded border border-white/20 px-1.5 font-mono">{tecla}</kbd></dd></div>
              ))}
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">{t('mouseDica')}</p>
          </div>
        )}
      </main>

      {/* ------------------------------------------------ painel */}
      {/* recolhido, fica escondido e nao desmontado: uma aula em rascunho ou em
          apresentacao se perdia ao recolher (revisao do PR 689) */}
      <aside hidden={!painel} aria-label={t('painel')} className={`${novaTela ? `rounded-xl ${painelEmbaixo ? 'col-span-3' : estreita ? 'w-[220px]' : 'w-[260px]'}` : 'w-[300px] rounded-2xl'} min-h-0 overflow-y-auto ${vidro}`}>
          {novaTela ? (
            <SecoesDoModo grupos={modoAtual ? GRUPOS_DO_MODO[modoAtual] : []} atual={grupoPainel} aoEscolher={escolherGrupo} />
          ) : gradeRecolhida ? (
            <button
              type="button"
              onClick={() => setGradeRecolhida(false)}
              className="sticky top-0 z-10 flex w-full items-center justify-end gap-1.5 border-b border-white/[0.08] bg-slate-950 px-3 py-2 text-[11px] text-slate-300 hover:text-white"
            >
              <PanelTopOpen aria-hidden="true" className="h-3.5 w-3.5" />
              {t('acessarRecursos')}
            </button>
          ) : (
            <GradeDoPainel atual={grupoPainel} aoEscolher={escolherGrupo} grupos={gruposVisiveis} t={t} medidas={medidas.length} />
          )}
          <Grupo chave="ficha" atual={grupoPainel}>
          {painelFicha && (
            <Secao titulo={t('secao.ficha')}>
              <div className="select-text">{painelFicha}</div>
            </Secao>
          )}
          </Grupo>

          <Grupo chave="aula" atual={grupoPainel}>
          <Secao titulo={t('secao.aula')}>
            <AulaGuiada
              serie={serie}
              centroAtual={() => cena.current?.centroDasLinhas() ?? null}
              estadoAtual={estadoAula}
              aplicarPasso={aplicarPassoAula}
              irPara={(c) => cena.current?.irPara(c)}
              capturarClique={capturarCliqueAula}
              marcarLesao={marcarLesaoAula}
              mostrarMarcacao={mostrarMarcacaoAula}
              escOcupado={() => teclasRef.current.atalhos || teclasRef.current.marcandoCanal || tracandoRef.current}
            />
          </Secao>
          </Grupo>

          <Grupo chave="planejamento" atual={grupoPainel}>
          <Secao titulo={t('secao.planejamento')}>
            <PlanejamentoImplante estado={estadoPlan} mudar={mudarPlan} colocarImplante={colocarImplante} aoMarcar={marcarCanal} calibrado={volume?.escalaConfirmada} />
          </Secao>
          </Grupo>

          <Grupo chave="video" atual={grupoPainel}>
          <Secao titulo={t('secao.video')}>
            <GravarVideo
              ativo={ativo}
              mostrado={planoMostrado(ativo)}
              quadro={ativo === 'tresD' ? undefined : info[ativo] ? { corte: info[ativo]!.corte, total: info[ativo]!.total } : undefined}
              marcas={marcaInicio && marcaFim && marcaInicio.plano === ativo ? { de: marcaInicio.corte, ate: marcaFim.corte } : null}
              gravar={(pedido, aoProgresso, aoComecar) => {
                if (!cena.current) return Promise.reject(new Error('sem cena'))
                return cena.current.gravarVideo(pedido, aoProgresso, aoComecar)
              }}
            />
          </Secao>
          </Grupo>

          <Grupo chave="protocolos" atual={grupoPainel}>
          <Secao titulo={t('secao.protocolos')}>
            <p className="text-[11px] leading-relaxed text-slate-500">{t('protocolo.dica')}</p>
            <div role="group" aria-label={t('secao.protocolos')} className="grid grid-cols-2 gap-1.5">
              {PROTOCOLOS.map((p) => (
                <Pilula key={p.chave} ativo={protocolo === p.chave} onClick={() => aplicarProtocolo(p)} titulo={t(`protocolo.descricao.${p.chave}`)}>
                  <span className="inline-flex items-center gap-1.5">
                    <Wand2 aria-hidden="true" className="h-3.5 w-3.5" />
                    {t(`protocolo.nome.${p.chave}`)}
                  </span>
                </Pilula>
              ))}
            </div>
          </Secao>
          </Grupo>

          <Grupo chave="serie" atual={grupoPainel}>
          <Secao titulo={t('secao.serie')}>
            {series.length > 1 && (
              <label className="block text-xs text-slate-400">
                <span className="sr-only">{t('secao.serie')}</span>
                <select
                  value={serie ?? ''}
                  onChange={(e) => setSerie(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1.5 text-sm text-slate-100"
                >
                  {series.map((s) => (
                    <option key={s.uid} value={s.uid}>
                      {t('opcaoSerie', { numero: s.numero ?? '—', cortes: s.cortes })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {volume?.dimensoes && volume.espacamento ? (
              <dl className="grid grid-cols-2 gap-1 text-xs">
                <dt className="text-slate-400">{t('matriz')}</dt>
                <dd className="text-right font-mono text-slate-200">{volume.dimensoes.join(' × ')}</dd>
                <dt className="text-slate-400" title={t('voxelDica')}>{t('voxel')}</dt>
                <dd className="text-right font-mono text-slate-200">{volume.semEscalaFisica ? t('pixelSemTamanho') : comEscala(`${volume.espacamento.map((e) => numero(e, 2)).join(' × ')} mm`, volume.escalaConfirmada)}</dd>
                <dt className="text-slate-400" title={t('escalaDica')}>{t('escala')}</dt>
                <dd className="text-right text-slate-200">{volume.escala?.emHu ? 'HU' : t('escalaPropria')}</dd>
              </dl>
            ) : (
              <p className="text-xs text-slate-400" role="status">{t('carregandoVolume', { pct: volume?.progresso ?? 0 })}</p>
            )}
          </Secao>
          </Grupo>

          <Grupo chave="janela" atual={grupoPainel}>
          <Secao titulo={t('secao.janela')}>
            <div className="grid grid-cols-3 gap-1.5">
              {JANELAS.map((j) => (
                <Pilula key={j.chave} ativo={janela === j.chave} onClick={() => aplicarJanela(j.chave)} titulo={`${t(`janela.${j.chave}`)}: L ${j.largura} / N ${j.nivel} HU`}>
                  {t(`janela.${j.chave}`)}
                </Pilula>
              ))}
              <Pilula ativo={janela === 'original'} onClick={() => aplicarJanela('original')}>{t('janela.original')}</Pilula>
              <Pilula ativo={invertido} onClick={() => { cena.current?.inverter(!invertido); setInvertido(!invertido) }} titulo={`${t('inverter')} (I)`}>
                {t('inverter')}
              </Pilula>
            </div>
            <div role="group" aria-label={t('filtro.grupo')} className="grid grid-cols-3 gap-1.5">
              {FILTROS.map((f) => (
                <Pilula key={f.chave} ativo={nitidez === f.nitidez && suavizacao === f.suave} onClick={() => aplicarFiltro(f.nitidez, f.suave)} titulo={t(`filtro.dica.${f.chave}`)}>
                  {t(`filtro.${f.chave}`)}
                </Pilula>
              ))}
            </div>
            <div className="block text-xs text-slate-400">
              <span className="mb-1 flex justify-between"><span aria-hidden="true">{t('nitidez')}</span><span className="font-mono text-slate-300">{Math.round(nitidez * 100)}%</span></span>
              <input
                type="range" min={0} max={1} step={0.05} value={nitidez}
                aria-label={t('nitidez')}
                onChange={(e) => aplicarFiltro(Number(e.target.value), suavizacao)}
                className={DESLIZANTE}
              />
            </div>
            <div className="block text-xs text-slate-400">
              <span className="mb-1 flex justify-between"><span aria-hidden="true">{t('filtro.suavizar')}</span><span className="font-mono text-slate-300">{Math.round(suavizacao * 100)}%</span></span>
              <input
                type="range" min={0} max={1} step={0.05} value={suavizacao}
                aria-label={t('filtro.suavizar')}
                onChange={(e) => aplicarFiltro(nitidez, Number(e.target.value))}
                className={DESLIZANTE}
              />
            </div>
          </Secao>
          </Grupo>

          <Grupo chave="corte" atual={grupoPainel}>
          <Secao titulo={t('secao.corte')}>
            <div role="group" aria-label={t('espessura')} className="grid grid-cols-5 gap-1.5">
              {ESPESSURAS.map((mm) => (
                <Pilula key={mm} ativo={espessura === mm} onClick={() => { setEspPassou(false); mudarEspessura(mm) }} rotulo={mm ? t('espessuraMm', { mm }) : t('corteFino')}>
                  {mm ? t('espessuraMm', { mm }) : t('fino')}
                </Pilula>
              ))}
            </div>
            <label className="block text-xs text-slate-400">
              {t('espessuraManual')}
              <input type="number" min={0} max={LIMITES_FAIXA.espessuraMax} step={0.5} value={espessura}
                aria-label={t('espessuraManual')}
                onChange={(e) => { setEspPassou(Number(e.target.value) > LIMITES_FAIXA.espessuraMax); mudarEspessura(limitarEspessuraManual(Number(e.target.value))) }}
                className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
            </label>
            <p role="status" className={`text-[11px] ${espPassou ? 'text-amber-200' : 'text-slate-400'}`}>{t(espPassou ? 'espessuraPassou' : 'espessuraLimite', { max: LIMITES_FAIXA.espessuraMax })}</p>
            <div role="group" aria-label={t('modoProjecao')} className="grid grid-cols-3 gap-1.5">
              {(['mip', 'media', 'minip'] as const).map((m) => (
                <Pilula key={m} ativo={espessura > 0 && modo === m} onClick={() => mudarEspessura(espessura, m, true)} titulo={t(`modoDica.${m}`)}>
                  {t(`modo.${m}`)}
                </Pilula>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">{t('espessuraDica')}</p>
          </Secao>
          </Grupo>

          <Grupo chave="obliquo" atual={grupoPainel}>
          <Secao titulo={t('secao.obliquo')}>
            <p className="text-[11px] leading-relaxed text-slate-400">{t('obliquoDica')}</p>
            <div className="grid grid-cols-2 gap-1.5">
              <Pilula ativo={ferramenta === 'linhas'} onClick={() => pedir('linhas')}>{t('ferramenta.linhas')}</Pilula>
              <Pilula onClick={restaurarAngulos}>{t('restaurarAngulos')}</Pilula>
            </div>
            {/* 11/12/2026 (pedido do Luciano): desfazer/refazer a ultima angulacao */}
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={desfazerAngulo} disabled={!anguloHist.podeDesfazer}
                className="rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent">
                {t('giro.desfazer')}
              </button>
              <button type="button" onClick={refazerAngulo} disabled={!anguloHist.podeRefazer}
                className="rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent">
                {t('giro.refazer')}
              </button>
            </div>
            {/* A (11/12/2026, pedido do Luciano): ajustar o 3D de dentro do
                Reformatar - frente, laterais, superior, inferior e posterior */}
            <div>
              <p className="mb-1 text-[11px] text-slate-400">{t('obliquoVistas')}</p>
              <div role="group" aria-label={t('obliquoVistas')} className="grid grid-cols-3 gap-1.5">
                {VISTAS_3D.map((v) => (
                  <Pilula key={v} onClick={() => { cena.current?.vista3d(v); setAtivo('tresD') }}>{t(`tres.vista.${v}`)}</Pilula>
                ))}
              </div>
            </div>
            {/* girar sem arrastar (01/12/2026): botoes, teclado e angulo digitado */}
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-2">
              <p className="mb-1.5 flex items-center justify-between text-xs text-slate-300">
                <span>
                  <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: corDoPlano(planoGiro) }} />
                  {t('giro.titulo', { plano: nomeDoPlano(planoGiro) })}
                </span>
                <span className="font-mono text-slate-100" data-inclinacao>{numero(info[planoGiro]?.inclinacao ?? 0, 1)}°</span>
              </p>
              <div role="group" aria-label={t('giro.grupo')} className="grid grid-cols-4 gap-1">
                <Pilula onClick={() => girarLinhas(5)} rotulo={t('giro.antiDica', { g: 5 })} titulo={t('giro.antiDica', { g: 5 })}><RotateCcw aria-hidden="true" className="mr-0.5 inline h-3 w-3" />5°</Pilula>
                <Pilula onClick={() => girarLinhas(1)} rotulo={t('giro.antiDica', { g: 1 })} titulo={t('giro.antiDica', { g: 1 })}><RotateCcw aria-hidden="true" className="mr-0.5 inline h-3 w-3" />1°</Pilula>
                <Pilula onClick={() => girarLinhas(-1)} rotulo={t('giro.horarioDica', { g: 1 })} titulo={t('giro.horarioDica', { g: 1 })}>1°<RotateCw aria-hidden="true" className="ml-0.5 inline h-3 w-3" /></Pilula>
                <Pilula onClick={() => girarLinhas(-5)} rotulo={t('giro.horarioDica', { g: 5 })} titulo={t('giro.horarioDica', { g: 5 })}>5°<RotateCw aria-hidden="true" className="ml-0.5 inline h-3 w-3" /></Pilula>
              </div>
              <form className="mt-1.5 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); aplicarAngulo() }}>
                <label className="sr-only" htmlFor="estacao-angulo">{t('giro.digitar')}</label>
                <input id="estacao-angulo" inputMode="decimal" value={anguloDigitado} onChange={(e) => setAnguloDigitado(e.target.value)} placeholder={t('giro.exemplo')}
                  className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-500" />
                <button type="submit" className="rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-200 hover:bg-white/10">{t('giro.aplicar')}</button>
              </form>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{t('giro.dica')}</p>
            </div>
          </Secao>
          </Grupo>

          <Grupo chave="tresD" atual={grupoPainel}>
          <Secao titulo={t('secao.tresD')}>
            {volume?.carregado && volume.escala ? (
              <>
                <div role="group" aria-label={t('tres.predefinicoes')} className="grid grid-cols-3 gap-1.5">
                  {PREDEFINICOES_3D.map((p) => (
                    <Pilula key={p} ativo={pred3d === p} onClick={() => escolherPred3d(p)} titulo={t(`tres.dica.${p}`)}>
                      {t(`tres.pred.${p}`)}
                    </Pilula>
                  ))}
                </div>
                <label className="block text-xs text-slate-400">
                  <span className="mb-1 flex justify-between">
                    <span>{t('limiarOsso')}</span>
                    <span className="font-mono text-slate-200">
                      {volume.escala.emHu ? '' : '≈ '}{limiar ?? cena.current?.limiarAtualHu() ?? '—'} HU{limiar === null ? ` · ${t('automatico')}` : ''}
                    </span>
                  </span>
                  <input
                    type="range"
                    min={-1000}
                    max={3000}
                    step={25}
                    value={limiar ?? cena.current?.limiarAtualHu() ?? 400}
                    onChange={(e) => mudarLimiar(Number(e.target.value))}
                    aria-label={t('limiarOssoRotulo')}
                    className={DESLIZANTE}
                  />
                </label>
                <p className="text-[11px] leading-relaxed text-slate-500">{t(`tres.limiarDica.${pred3d}`)}</p>
                {limiar !== null && <Pilula onClick={() => mudarLimiar(null)}>{t('automatico')}</Pilula>}

                <div role="group" aria-label={t('tres.vistas')} className="grid grid-cols-3 gap-1.5">
                  {VISTAS_3D.map((v) => (
                    <Pilula key={v} onClick={() => { cena.current?.vista3d(v); setAtivo('tresD') }}>{t(`tres.vista.${v}`)}</Pilula>
                  ))}
                </div>

                <fieldset className="space-y-1.5">
                  <legend className="mb-1 text-xs text-slate-400">{t('tres.recorte')}</legend>
                  {(['x', 'y', 'z'] as const).map((eixo) => {
                    const lados = cena.current?.eixos3d(idioma)?.[eixo] ?? (eixo === 'x' ? ['D', 'E'] : eixo === 'y' ? ['A', 'P'] : ['I', 'S'])
                    return (
                      <div key={eixo} className="grid grid-cols-[34px_1fr_1fr] items-center gap-1.5 text-[11px] text-slate-400">
                        <span className="font-mono">{lados[0]}–{lados[1]}</span>
                        <input
                          type="range" min={0} max={100} step={1} value={Math.round(recorte[eixo][0] * 100)}
                          onChange={(e) => mudarRecorte(eixo, 0, Number(e.target.value) / 100)}
                          aria-label={t('tres.recorteDe', { lado: lados[0] })}
                          className={DESLIZANTE}
                        />
                        <input
                          type="range" min={0} max={100} step={1} value={Math.round(recorte[eixo][1] * 100)}
                          onChange={(e) => mudarRecorte(eixo, 1, Number(e.target.value) / 100)}
                          aria-label={t('tres.recorteAte', { lado: lados[1] })}
                          className={DESLIZANTE}
                        />
                      </div>
                    )
                  })}
                  <div role="group" aria-label={t('tres.modoRecorte')} className="grid grid-cols-2 gap-1.5">
                    {(['manter', 'remover'] as const).map((m) => (
                      <Pilula key={m} ativo={modoRecorte === m} onClick={() => aplicarRecorte(recorte, m)} titulo={t(`tres.modoRecorteDica.${m}`)}>
                        {t(`tres.modoRecorteNome.${m}`)}
                      </Pilula>
                    ))}
                  </div>
                  <Pilula ativo={desenhandoCaixa} onClick={() => { setDesenhandoCaixa((v) => !v); setCaixaArrasto(null) }} titulo={t('tres.caixaDesenharDica')}>
                    {t('tres.caixaDesenhar')}
                  </Pilula>
                  {desenhandoCaixa && <p className="text-[11px] leading-relaxed text-brand-300">{t('tres.caixaDesenharAtiva')}</p>}
                  <p className="text-[11px] leading-relaxed text-slate-500">{t('tres.recorteDica')}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Pilula onClick={() => aplicarRecorte(SEM_RECORTE)}>{t('tres.semRecorte')}</Pilula>
                    <Pilula ativo={fino3d} onClick={() => { cena.current?.qualidade3d(!fino3d); setFino3d(!fino3d) }} titulo={t('tres.finoDica')}>
                      {t('tres.fino')}
                    </Pilula>
                  </div>
                </fieldset>
                <Pilula onClick={() => void baixarFoto('tresD')} desligado={foto3d === 'esperando'}>{t('tres.foto')}</Pilula>
                {foto3d && (foto3d === 'esperando' || !grade.area.tresD) && <p role="status" className="text-[11px] leading-relaxed text-slate-300">{t(`tres.foto_${foto3d}`)}</p>}
              </>
            ) : (
              <p className="text-xs text-slate-400">{t('carregandoVolume', { pct: volume?.progresso ?? 0 })}</p>
            )}
          </Secao>
          </Grupo>

          <Grupo chave="gerar" atual={grupoPainel}>
          <Secao titulo={t('secao.gerar')}>
              {/* Fase 5 (09/12/2026): recorte inclinado num so painel. Incline o
                  plano aqui, marque Inicio/Fim (superior e inferior) e salve na
                  Minha pasta - o recorte sai inclinado (reformatacao obliqua, o
                  motor que ja existe). Reusa os handlers do giro. */}
              <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/20 p-2.5">
                <p className="flex items-center justify-between text-[11px] font-medium text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ background: corDoPlano(planoGiro) }} />
                    {t('inclinado.titulo')}
                  </span>
                  <span className="font-mono text-slate-100" data-inclinacao-recorte>{numero(info[planoGiro]?.inclinacao ?? 0, 1)}°</span>
                </p>
                <div role="group" aria-label={t('inclinado.grupo')} className="grid grid-cols-4 gap-1">
                  <Pilula onClick={() => girarLinhas(5)} titulo={t('giro.antiDica', { g: 5 })}><RotateCcw aria-hidden="true" className="mr-0.5 inline h-3 w-3" />5°</Pilula>
                  <Pilula onClick={() => girarLinhas(1)} titulo={t('giro.antiDica', { g: 1 })}><RotateCcw aria-hidden="true" className="mr-0.5 inline h-3 w-3" />1°</Pilula>
                  <Pilula onClick={() => girarLinhas(-1)} titulo={t('giro.horarioDica', { g: 1 })}>1°<RotateCw aria-hidden="true" className="ml-0.5 inline h-3 w-3" /></Pilula>
                  <Pilula onClick={() => girarLinhas(-5)} titulo={t('giro.horarioDica', { g: 5 })}>5°<RotateCw aria-hidden="true" className="ml-0.5 inline h-3 w-3" /></Pilula>
                </div>
                <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); aplicarAngulo() }}>
                  <label className="sr-only" htmlFor="estacao-angulo-recorte">{t('inclinado.digitar')}</label>
                  <input id="estacao-angulo-recorte" inputMode="decimal" value={anguloDigitado} onChange={(e) => setAnguloDigitado(e.target.value)} placeholder={t('giro.exemplo')}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-500" />
                  <button type="submit" className="rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-200 hover:bg-white/10">{t('giro.aplicar')}</button>
                </form>
                <p className="text-[11px] leading-relaxed text-slate-500">{t('inclinado.dica')}</p>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">{t('inicioFim.dica')}</p>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t('inicioFim.grupo')}>
                <Pilula ativo={Boolean(marcaInicio)} onClick={() => marcarCorte('inicio')} titulo={t('inicioFim.inicioDica')}>
                  {t('inicioFim.inicio')}
                </Pilula>
                <Pilula ativo={Boolean(marcaFim)} onClick={() => marcarCorte('fim')} titulo={t('inicioFim.fimDica')}>
                  {t('inicioFim.fim')}
                </Pilula>
              </div>
              {(marcaInicio || marcaFim) && (
                <div className="space-y-0.5 font-mono text-[11px] text-slate-300" role="status">
                  {marcaInicio && <p>{t('inicioFim.marcadoInicio', { plano: nomeDoPlano(marcaInicio.plano), corte: marcaInicio.corte, total: marcaInicio.total })}</p>}
                  {marcaFim && <p>{t('inicioFim.marcadoFim', { plano: nomeDoPlano(marcaFim.plano), corte: marcaFim.corte, total: marcaFim.total })}</p>}
                  {usandoMarcas && <p className="text-brand-300">{comEscala(t('inicioFim.distancia', { mm: Math.abs(gerAte - gerDe).toFixed(1) }), volume?.escalaConfirmada)}</p>}
                  <button type="button" onClick={limparMarcas} className="text-slate-400 underline decoration-white/20 underline-offset-2 hover:text-white">
                    {t('inicioFim.limpar')}
                  </button>
                </div>
              )}
              {marcaInicio && marcaFim && marcaInicio.plano === 'axial' && marcaFim.plano === 'axial' && (
                <button type="button" onClick={salvarRecorteCortes} disabled={salvandoPasta}
                  className="w-full rounded-xl border border-brand-300/30 bg-brand-300/10 px-3 py-2 text-xs font-medium text-brand-50 hover:bg-brand-hover/20 disabled:opacity-50">
                  {salvandoPasta ? t('recorte.salvando') : t('recorte.salvarPrancha')}
                </button>
              )}
              {usandoMarcas ? (
                <div className="space-y-2 rounded-xl border border-brand-300/20 bg-brand-300/[0.04] p-2.5">
                  <p className="text-[11px] font-medium text-slate-200">{t('faixa.pergunta')}</p>
                  <div role="group" aria-label={t('faixa.pergunta')} className="grid grid-cols-2 gap-1.5">
                    {(['quantidade', 'espessura'] as const).map((m) => (
                      <Pilula key={m} ativo={modoFaixa === m} onClick={() => setModoFaixa(m)} titulo={t(`faixa.dica.${m}`)}>
                        {t(`faixa.modo.${m}`)}
                      </Pilula>
                    ))}
                  </div>
                  {modoFaixa === 'quantidade' ? (
                    <label className="block text-xs text-slate-400">
                      {t('faixa.quantasImagens')}
                      <input type="number" min={2} max={LIMITES_FAIXA.maxCortes} step={1} value={qtdImagens}
                        onChange={(e) => setQtdImagens(Math.max(0, Math.round(Number(e.target.value))))}
                        className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
                    </label>
                  ) : (
                    <div className="space-y-1.5">
                      <div role="group" aria-label={t('faixa.espessuras')} className="grid grid-cols-5 gap-1">
                        {[0.5, 1, 2, 3, 5].map((mm) => (
                          <Pilula key={mm} ativo={espFaixa === mm} onClick={() => setEspFaixa(mm)}>{t('espessuraMm', { mm })}</Pilula>
                        ))}
                      </div>
                      <label className="block text-xs text-slate-400">
                        {t('faixa.outraEspessura')}
                        <input type="number" min={LIMITES_FAIXA.intervaloMin} max={LIMITES_FAIXA.intervaloMax} step={0.1} value={espFaixa}
                          onChange={(e) => setEspFaixa(Number(e.target.value))}
                          className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
                      </label>
                    </div>
                  )}
                  <p className="font-mono text-[11px] text-brand-50" role="status">
                    {problema
                      ? t(`faixa.problema.${problema}`, { min: LIMITES_FAIXA.intervaloMin, max: LIMITES_FAIXA.intervaloMax, maximo: LIMITES_FAIXA.maxCortes })
                      : t(`faixa.resumo.${modoFaixa}`, { cortes: cortesUsados, intervalo: intervaloUsado.toFixed(2), espessura: espessuraUsada })}
                  </p>
                  <Pilula ativo={faixaNo3d} onClick={alternarFaixa3d} titulo={t('faixa.so3dDica')}>
                    <span className="inline-flex items-center gap-1.5">
                      <Box aria-hidden="true" className="h-3.5 w-3.5" />
                      {faixaNo3d ? t('faixa.tudo3d') : t('faixa.so3d')}
                    </span>
                  </Pilula>
                </div>
              ) : (
                <>
                  <p className="text-[11px] leading-relaxed text-slate-500">{t('gerar.dica', { plano: nomeDoPlano(ativo) })}</p>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    <label className="block text-slate-400">
                      {t('gerar.de')}
                      <input type="number" step={0.5} min={-300} max={300} value={gerDe} onChange={(e) => setGerDe(Number(e.target.value))}
                        className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
                    </label>
                    <label className="block text-slate-400">
                      {t('gerar.ate')}
                      <input type="number" step={0.5} min={-300} max={300} value={gerAte} onChange={(e) => setGerAte(Number(e.target.value))}
                        className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
                    </label>
                    <label className="block text-slate-400">
                      {t('gerar.intervalo')}
                      <input type="number" step={0.1} min={0.2} max={10} value={gerIntervalo} onChange={(e) => setGerIntervalo(Number(e.target.value))}
                        className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
                    </label>
                  </div>
                  <p className="font-mono text-[11px] text-slate-300" role="status">
                    {t('gerar.resumo', {
                      cortes: contarCortes(gerDe, gerAte, gerIntervalo),
                      espessura: espessura ? t('espessuraMm', { mm: espessura }) : t('fino'),
                      modo: t(`modo.${modo}`),
                    })}
                  </p>
                </>
              )}
              <label className="block text-xs text-slate-400">
                {t('gerar.nome')}
                <input type="text" maxLength={40} value={gerNome} onChange={(e) => setGerNome(e.target.value)} placeholder={t('gerar.nomeExemplo')}
                  className="mt-0.5 w-full rounded-lg border border-white/10 bg-black/35 px-2 py-1 text-slate-100 placeholder:text-slate-500" />
              </label>
              <button
                type="button"
                onClick={() => void gerarSerie('pasta')}
                disabled={salvandoPasta || gerando || (ativo === 'tresD' && !usandoMarcas) || Boolean(problema) || !volume?.carregado}
                className={BOTAO_PRINCIPAL}
              >
                <FolderPlus aria-hidden="true" className="h-4 w-4" />
                {salvandoPasta ? t('gerar.salvando') : t('gerar.pastaBotaoPainel')}
              </button>
              {podeGerarSerie && (
                <button
                  type="button"
                  onClick={() => void gerarSerie('estudo')}
                  disabled={gerando || salvandoPasta || (ativo === 'tresD' && !usandoMarcas) || Boolean(problema) || !volume?.carregado}
                  title={t('gerar.publicarDica')}
                  className={BOTAO_SECUNDARIO}
                >
                  <Layers aria-hidden="true" className="h-4 w-4" />
                  {gerando ? t('gerar.gerando') : t('gerar.botao')}
                </button>
              )}
              {gerErro && <p role="alert" className="text-xs text-red-300">{gerErro}</p>}
              {gerMensagem && <p role="status" className={`text-xs ${SUCESSO}`}>{gerMensagem}</p>}
              {ultimoGerado && <MiniaturasGeradas key={ultimoGerado.id} item={ultimoGerado} />}
              {podeGerarSerie && geradas.length > 0 && (
                <ul className="space-y-1" aria-label={t('gerar.geradas')}>
                  {geradas.map((g) => (
                    <li key={g.id} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2 py-1.5 text-xs">
                      <span className="min-w-0 flex-1 truncate text-slate-200" title={g.criado_por ?? ''}>
                        {t('gerar.item', { numero: g.numero_serie, nome: g.parametros?.nome || t('gerar.semNome'), cortes: g.total_cortes })}
                      </span>
                      {g.total_cortes >= 10 ? (
                        <button type="button" onClick={() => setSerie(g.serie_uid)} className="rounded px-1.5 py-0.5 text-slate-100 underline decoration-white/30 underline-offset-2 hover:bg-white/10">
                          {t('gerar.abrir')}
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-500" title={t('gerar.poucosCortes')}>{t('gerar.poucosCortesCurto')}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </Secao>
          </Grupo>

          <Grupo chave="panoramica" atual={grupoPainel}>
          <PainelPanoramica
            calibrado={volume?.escalaConfirmada}
            serie={serie}
            pronto={Boolean(volume?.carregado)}
            pontos={arcada}
            valores={paramsPanoramica}
            setValores={setParamsPanoramica}
            tracando={tracando}
            onTracar={setTracando}
            onDesfazer={() => setArcada((a) => a.slice(0, -1))}
            onLimpar={() => setArcada([])}
            podePublicar={podeGerarSerie}
            onSalvoNaPasta={() => setVersaoPasta((n) => n + 1)}
            onPublicado={() => setRecarregarSeries((n) => n + 1)}
          />
          </Grupo>

          <Grupo chave="pasta" atual={grupoPainel}>
          <PastaPessoal
            estudo={estudo}
            serie={serie}
            pronto={Boolean(volume?.carregado)}
            capturar={async (tomadas, aoProgresso) => {
              setAtivo('tresD')
              if (!cena.current) throw new Error('sem cena')
              return cena.current.capturarRotacoes(tomadas, aoProgresso)
            }}
            versao={versaoPasta}
            onAbrirSerie={abrirDaPasta}
          />
          {/* 11/12/2026 (pedido do Luciano, Grupo C): Medidas, Melhores Momentos
              e Vídeos vivem em seções próprias; aqui aparecem como ATALHOS da
              Pasta do exame (levam para onde o conteúdo já está, sem duplicar
              dados - respeita a guarda/compartilhamento de cada coleção). */}
          <div className="mx-2 mb-2 mt-3 rounded-lg border border-white/[0.06] bg-white/[0.02] p-2">
            <p className="mb-1.5 text-[11px] font-semibold text-slate-300">{t('pastaAtalhos')}</p>
            <div role="group" aria-label={t('pastaAtalhos')} className="grid grid-cols-3 gap-1.5">
              {([['medidas', Ruler, medidas.length], ['momentos', Star, null], ['video', Clapperboard, null]] as const).map(([chave, Icone, n]) => (
                <button
                  key={chave}
                  type="button"
                  onClick={() => setGrupoPainel(chave)}
                  title={t(`grupos.${chave}.dica`)}
                  className="flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] leading-tight text-slate-300 transition hover:bg-white/[0.07] hover:text-white"
                >
                  <Icone aria-hidden="true" className={`h-4 w-4 ${COR_ICONE[chave]}`} />
                  <span className="text-center">{t(`grupos.${chave}.nome`)}{typeof n === 'number' ? ` (${n})` : ''}</span>
                </button>
              ))}
            </div>
          </div>
          </Grupo>

          <Grupo chave="estruturas" atual={grupoPainel}>
          {/* 05/12/2026 (Documento Mestre 5.3): estruturas pintadas pelo curador
              dentro do 3D, no lugar certo do volume */}
          {novaTela && !(temPintura && podeWorkstation) && <div className="p-3 empty:hidden">{botaoPintura}</div>}
          {/* a carga leva ate 1 minuto, e sem isto o painel ficava vazio, sem dizer por que (RDX-222) */}
          {segmentando && !volume?.carregado && !erro && !imagemPerdida && (
            <div className="space-y-1 p-3 text-xs leading-relaxed text-slate-300" data-espera-volume>
              <p role="status">{t('modos.esperaVolume')}</p>
              <p className="font-semibold text-white">{t('carregandoVolume', { pct: volume?.progresso ?? 0 })}</p>
            </div>
          )}
          {temPintura && podeWorkstation && (
            <PinturaNosQuadros key={serie} ligada={segmentando && Boolean(volume?.carregado)} serie={serie} refId={refEfetivo as number} curationId={curationId as number}
              elementos={elementos} visiveis={quadrosDePintar} cortes={cortesNaTela} ativo={ativo} cena={cenaAtual} mostra={volume?.mostra} espesso={espessura > 0}
              pincel={pincel} aoPegarPincel={pegarPincel} aoAtivar={setAtivo} temTeclado={temTeclado} podePublicar={podePublicar} podeVolumetria={podeVolumetria} aoCalibrar={irCalibrar} telaSeparada={botaoPintura} />
          )}
          {novaTela && curationId === undefined && <p className="px-4 pb-3 pt-1 text-xs leading-relaxed text-slate-300">{t('modos.semFicha')}</p>}
          {curationId !== undefined && (
            <EstruturasNo3d curationId={curationId} palco={() => cena.current} volumePronto={volume?.carregado ? volume : null} podeVolumetria={podeVolumetria} aoCalibrar={irCalibrar} />
          )}
          </Grupo>

          <Grupo chave="momentos" atual={grupoPainel}>
          {/* 05/12/2026 (Documento Mestre 6.1): melhores momentos - o quadro
              escolhido, com plano, corte, posicao e descricao; vao para a prancha */}
          <Secao titulo={t('secao.momentos')}>
            <MelhoresMomentos
              serie={serie}
              pronto={Boolean(volume?.carregado) && !(ativo === 'tresD' && detalhe3d === 'melhorando')}
              porQueNao={!volume?.carregado ? 'carregando' : 'detalhe3d'}
              aoSalvarNaPasta={() => setVersaoPasta((n) => n + 1)}
              capturar={() => {
                const c = cena.current
                if (!c) return null
                const quadro = info[ativo]
                const foco = (c.vp(ativo)?.getCamera() as { focalPoint?: number[] } | undefined)?.focalPoint
                return {
                  plano: planoMostrado(ativo),
                  png: c.foto(ativo),
                  // o momento guarda a partir de 0 e mostra somando 1
                  corte: ativo !== 'tresD' && quadro ? quadro.corte - 1 : undefined,
                  total: ativo !== 'tresD' ? quadro?.total : undefined,
                  posicao: foco ? Array.from(foco).slice(0, 3) : null,
                  pixelMm: volume?.calibracao?.mm_por_pixel ?? volume?.pixelArquivoMm,
                }
              }}
            />
          </Secao>
          </Grupo>

          <Grupo chave="medidas" atual={grupoPainel}>
          <Secao titulo={t('secao.medidas', { n: medidas.length })}>
            {/* 05/12/2026 (Documento Mestre 4.7, decisao do Luciano): medidas
                em mm a partir do DICOM, uso EDUCACIONAL - o Radix nao e
                validado para planejamento clinico (nao e software medico) */}
            {/* 06/12/2026 (BUG-02): de onde vem a escala + calibracao do curador */}
            <CalibrarMedidas
              serie={serie}
              podeCalibrar={podeGerarSerie}
              calibracao={volume?.calibracao}
              confirmada={volume?.escalaConfirmada}
              pixelArquivoMm={volume?.pixelArquivoMm}
              mmEmUso={volume?.espacamento?.[0] ?? null}
              semEscalaFisica={volume?.semEscalaFisica}
              medidas={medidas}
              aoMudar={(qual) => reabrirNaEscalaNova.current(qual)}
            />
            <p className="text-[11px] leading-snug text-slate-500">{t('medidasEducacional')}</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={desfazer} disabled={!historico.desfazer} title={t('desfazerDica')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-xs text-slate-300 hover:border-white/25 disabled:opacity-35">
                <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />{t('desfazer')}
              </button>
              <button type="button" onClick={refazer} disabled={!historico.refazer} title={t('refazerDica')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-xs text-slate-300 hover:border-white/25 disabled:opacity-35">
                <Redo2 aria-hidden="true" className="h-3.5 w-3.5" />{t('refazer')}
              </button>
            </div>
            <MedidasSalvas key={serie} situacao={guardadas.situacao} caderno={guardadas.caderno} />
            {medidas.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-slate-500">{t('semMedidas')}</p>
            ) : (
              <>
                <ul className="space-y-1">
                  {medidas.map((m, i) => (
                    <li key={m.uid} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-white/[0.06] bg-white/[0.03] px-2 py-1.5 text-xs">
                      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: m.plano ? corDoPlano(m.plano) : '#94a3b8' }} />
                      <input
                        type="text" maxLength={30} value={nomesMedidas[m.uid] ?? ''}
                        onChange={(e) => guardadas.nomear(m.uid, e.target.value)}
                        placeholder={`${t(`ferramenta.${m.tipo}`)} ${i + 1}`}
                        aria-label={t('nomeMedida', { n: i + 1 })}
                        className="min-w-20 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-slate-200 placeholder:text-slate-400 hover:border-white/10 focus:border-white/25 focus:outline-none"
                      />
                      {/* valor longo (area) desce para a linha de baixo, com os botoes junto */}
                      <span className="ml-auto flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 text-right font-mono text-slate-100">{m.texto}</span>
                      {m.plano && m.corte !== undefined && (
                        <button type="button" onClick={() => cena.current?.irParaMedida?.(m.uid)} title={t('medidasSalvas.irDica')}
                          aria-label={t('medidasSalvas.ir', { n: i + 1, plano: nomeDoPlano(m.plano), corte: m.corte ?? '—' })}
                          className="shrink-0 rounded border border-white/10 px-1 py-0.5 font-mono text-[10px] text-slate-300 hover:border-white/40">
                          {m.corte ?? '—'}
                        </button>
                      )}
                      {m.tipo === 'distancia' && (
                        <button type="button" onClick={() => setPerfilAberto((u) => (u === m.uid ? null : m.uid))} aria-pressed={perfilAberto === m.uid}
                          aria-label={t('perfil.abrir', { n: i + 1 })} title={t('perfil.dica')} className="rounded p-0.5 text-slate-500 hover:text-brand-hover">
                          <Activity aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button type="button" onClick={() => cena.current?.apagarMedida(m.uid)} aria-label={t('apagarMedida', { tipo: t(`ferramenta.${m.tipo}`) })} className="rounded p-0.5 text-slate-500 hover:text-red-300">
                        <Trash aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                      </span>
                    </div>
                    {perfilAberto === m.uid && (() => {
                      const perfil = cena.current?.perfilDaMedida?.(m.uid)
                      return perfil ? <PerfilDensidade comprimentoMm={perfil.comprimentoMm} pontos={perfil.pontos} calibrado={volume?.escalaConfirmada} emPixels={volume?.semEscalaFisica} />
                        : <p className="text-[11px] text-slate-500">{t('perfil.sem')}</p>
                    })()}
                    </li>
                  ))}
                </ul>
                {/* P2: "Apagar todas" pede confirmacao (2o clique) */}
                {confirmarApagarTodas ? (
                  <Pilula onClick={() => { cena.current?.apagarMedidas(); setConfirmarApagarTodas(false) }}>{t('apagarTodasConfirmar')}</Pilula>
                ) : (
                  <Pilula titulo={t('apagarTodasDica')} onClick={() => { setConfirmarApagarTodas(true); setTimeout(() => setConfirmarApagarTodas(false), 4000) }}>{t('apagarTodas')}</Pilula>
                )}
              </>
            )}
          </Secao>
          </Grupo>

      </aside>

      {quadroConfirmacao}

      {/* ------------------------------------------------ guia do primeiro acesso */}
      {guia !== null && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/55 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="estacao-guia-titulo" className={`w-full max-w-md rounded-2xl p-6 ${vidro} bg-slate-950/85`}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-300/90">{t('guia.passo', { n: guia + 1, total: PASSOS_GUIA.length })}</p>
            <h2 id="estacao-guia-titulo" className="mt-1 text-lg font-semibold text-white">{t(`guia.${PASSOS_GUIA[guia]}.titulo`)}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{t(novaTela && (PASSOS_GUIA[guia] === 'ferramentas' || PASSOS_GUIA[guia] === 'painel') ? `guia.${PASSOS_GUIA[guia]}.textoNovaTela` : `guia.${PASSOS_GUIA[guia]}.texto`)}</p>
            <div className="mt-5 flex items-center gap-2">
              <button type="button" onClick={fecharGuia} className="text-xs text-slate-400 hover:text-white">{t('guia.pular')}</button>
              <span className="ml-auto" />
              {guia > 0 && (
                <button type="button" onClick={() => setGuia(guia - 1)} className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10">{t('guia.anterior')}</button>
              )}
              {guia < PASSOS_GUIA.length - 1 ? (
                <button type="button" onClick={() => setGuia(guia + 1)} className="rounded-lg border border-white/20 bg-white/[0.12] px-3 py-1.5 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,.14)] hover:bg-white/[0.18]">{t('guia.proximo')}</button>
              ) : (
                <button type="button" onClick={fecharGuia} className="rounded-lg border border-white/20 bg-white/[0.12] px-3 py-1.5 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,.14)] hover:bg-white/[0.18]">{t('guia.comecar')}</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------ status */}
      <footer className={`col-span-3 flex items-center gap-4 rounded-xl px-3 font-mono text-[11px] text-slate-400 ${vidro}`}>
        {novaTela && quadroAtivo && ativo !== 'tresD' && (
          <span className="shrink-0 text-slate-200" data-situacao-quadro>{t('modos.situacao', { plano: nomeDoPlano(ativo), n: quadroAtivo.corte, total: quadroAtivo.total, zoom: Math.round(quadroAtivo.zoom * 100) })}</span>
        )}
        <span className="truncate" aria-live="off">{cursor || t('cursorDica')}</span>
        <span className="hidden truncate font-sans text-[11px] text-slate-400 lg:inline" data-dica-ferramenta>
          {comPincel ? t('modos.segmentar.pincel') : t(`dicaFerramenta.${ferramenta}`)}
        </span>
        <span className={`ml-auto flex items-center gap-3 ${novaTela ? 'shrink-0 whitespace-nowrap' : ''}`}>
          {volume && !volume.carregado && <span role="status">{t('carregandoVolume', { pct: volume.progresso })}</span>}
          {volume?.carregado && (
            <span className={volume.reduzido || detalhe3d === 'simples' ? 'text-amber-300' : 'text-brand-300'} data-qualidade={volume.reduzido ? 'reduzida' : 'total'}>
              {volume.reduzido ? t('qualidadeReduzida') : t(detalhe3d === 'simples' ? 'qualidade3dSimples' : 'qualidadeTotal')}
            </span>
          )}
          {volume?.espacamento && <span>{volume.semEscalaFisica ? t('pixelSemTamanho') : comEscala(t('voxelCurto', { mm: numero(Math.min(...volume.espacamento), 2) }), volume.escalaConfirmada)}</span>}
        </span>
      </footer>
      {/* ---- MODO PINTURA (21/12/2026): cobre a Estação com o pintor pessoal ---- */}
      {modoPintura && temPintura && (
        <div className="absolute inset-0 z-40 flex flex-col gap-2 rounded-2xl bg-base p-2">
          <div className="flex items-center gap-2">
            <button type="button" onClick={alternarPintura} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-300 hover:bg-white/10 hover:text-white">
              <ArrowLeft aria-hidden="true" className="h-4 w-4" />
              {t('pinturaVoltar3d')}
            </button>
            <h2 className="text-sm font-semibold text-white">{t('pintura')}</h2>
          </div>
          <div className="min-h-0 flex-1">
            <MarcadorTomografia
              orthancReferenceId={refEfetivo as number}
              curationId={curationId}
              pessoal
              podePublicar={podePublicar}
              podeVolumetria={podeVolumetria}
              aoCalibrar={irCalibrar}
              posicaoInicial={posicaoAoPintar}
              aoMudarPosicao={guardarPosicao}
            />
          </div>
        </div>
      )}
      <BannerRecadoPlano recado={recadoPlano} aoFechar={limparRecadoPlano} />
    </div>
    </CortesNoPonto.Provider>
  )
}
