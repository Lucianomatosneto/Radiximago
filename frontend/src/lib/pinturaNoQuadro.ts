/**
 * PINTAR NOS QUADROS DA ESTACAO (RDX-040): o que os tres quadros (axial, sagital e
 * coronal) dividem. Cada quadro tem o seu pintor, com a mascara do corte dele; a
 * ferramenta, o pincel, a cor e a estrutura escolhida sao os mesmos nos tres.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Ferramenta } from '../components/segmentacao/PintorSegmentacao'
import type { PedidoDaLinha } from '../components/segmentacao/useLinhaEscudo'
import type { Escudo, Segmentacao, TipoEstrutura } from './segmentacoes'
import { contadorDeCriadas, temPinturaACaminho, ultimaConfirmada, type DonoPintura, type PinturaGuardada } from './pinturaPendente'
import type { Encaixe, Plano2d } from './estacao/cena'
import { criarMascarasAbertas, type MascarasAbertas } from './mascarasAbertas'
import { chaveDaEstrutura, type GrupoEstrutura } from './segmentacao3d'
import { criarSecoesGuardadas, type SecoesGuardadas, type TamanhoDosPlanos } from './secoesDaPintura'

export interface EstruturaEscolhida { nome: string; dente: number | null; cor: string }

/** RDX-086. `qual`: a chave da estrutura (tomografia) ou o id (radiografia) */
/** `duvida`: a troca foi enviada, e o exame pode ter mudado mesmo com o erro. `de` = o nome de
 *  antes; `podeTerValido` = nao veio resposta, e nenhuma outra estrutura ja tinha o nome novo */
export interface TrocaDeNome { qual: string | number; duvida?: { de: string; podeTerValido: boolean }; texto: string; salvando?: boolean; erro?: string; focar?: boolean }

export interface ValoresComuns {
  ferramenta: Ferramenta
  apagar: boolean
  tamanho: number
  tolerancia: number
  opacidade: number
  /** RDX-174: a tecla de esconder a pintura esta apertada */
  escondendo: boolean
  contorno: boolean
  /** a estrutura (ver `chaveDeOcultar` no pintor) */
  ocultas: string[]
  semDentro: boolean
  ajustarDensidade: boolean
  tipoNovo: TipoEstrutura
  denteNovo: number | ''
  /** RDX-086: vazio = o nome sugerido (tipo e dente) */
  nomeNovo: string
  /** o campo de trocar o nome: usar outro quadro ou passar o corte nao apaga o que foi escrito */
  renomeando: TrocaDeNome | null
  todasTc: Segmentacao[]
  /** a lista do exame ja chegou uma vez */
  conhecido: boolean
  /** a estrutura inteira esta sendo apagada ou recuperada (RDX-156), ou mudando de nome (RDX-086) */
  mudandoInteira: boolean
  conflitos: (PinturaGuardada & { nome: string })[]
  estrutura: EstruturaEscolhida | null
  /** RDX-042: as sementes crescem no volume inteiro, e nao so no corte */
  em3d: boolean
  /** RDX-157: a linha escudo de cada estrutura do exame */
  escudos: Escudo[]
  desenhandoEscudo: boolean
  /** esta indo para o servidor: ninguem pinta */
  gravandoEscudo: boolean
  /** `fora`: ha pintura fora da linha; a tela pergunta se apaga */
  recadoEscudo: { chave: string; texto: string; fora?: { cortes: number; pixels: number } } | null
  /** RDX-167: por estrutura, a linha escudo (ou a mudanca nela) que o servidor nao gravou */
  linhasNaoSalvas: Record<string, PedidoDaLinha>
  /** a ultima troca de nome que valeu: `de` = a chave de antes (RDX-187) */
  nomeTrocado: { de: string; para: string } | null
  /** a ultima estrutura recuperada das apagadas: os pontos do dente rapido voltaram com ela (RDX-211) */
  recuperada: { chave: string; /** false = a recuperacao falhou, ou a resposta se perdeu */ certo: boolean } | null
  /** a ultima estrutura apagada de todos os cortes, com a resposta do servidor (RDX-302) */
  inteiraApagada: { chave: string } | null
  /** a ultima estrutura que perdeu um corte: a secao dela e pedida de novo */
  apagada: { chave: string } | null
}
/** `salvas` e `dono`: para saber o que foi salvo depois da lista (RDX-216) */
interface ListaDoExame { gravacoes: number; salvas: number; dono: DonoPintura | null }
type Novo<V> = V | ((atual: V) => V)
export interface Comum {
  valores: Partial<ValoresComuns>
  mudar: <K extends keyof ValoresComuns>(chave: K, novo: Novo<ValoresComuns[K]>, inicial: ValoresComuns[K]) => void
  /** uma carga do exame por vez: duas ao mesmo tempo reenviariam o mesmo traco guardado */
  emFila: <T>(f: () => Promise<T>) => Promise<T>
  /** RDX-180: o que ja se sabe do corte que vai abrir */
  secoes: SecoesGuardadas
  tamanhos: TamanhoDosPlanos
  /** RDX-231: as pinturas da lista, prontas para desenhar */
  mascaras: MascarasAbertas
  /** RDX-209: quantas gravacoes havia quando `todasTc` foi pedida; se houve outra, ela esta velha */
  listaDe: ListaDoExame
}

/** SEMENTE EM 3D (RDX-042): pontos e previa do volume, os mesmos nos tres quadros */
export interface Sementes3d {
  /** (x, y) em fracao (0 a 1) da imagem do corte */
  marcar: (plano: Plano2d, corte: number, x: number, y: number, dentro: boolean) => void
  /** tira o ultimo ponto; false = nao havia o que tirar */
  tirarUltimo: () => boolean
  /** a gravacao de varios cortes esta em andamento: pintar agora se perderia */
  gravando: boolean
  temPrevia: boolean
  /** a previa e os pontos num corte, do tamanho da mascara */
  camada: (v: { plano: Plano2d; corte: number; largura: number; altura: number; porPonto: number; comPontos: boolean }) => ReactNode
  controles: ReactNode
  /** o resultado da ultima gravacao, com "Desfazer": vale com qualquer ferramenta */
  resultado: ReactNode
}

/** DENTE RAPIDO (RDX-178): 6 pontos, um de cada vez, os mesmos nos tres quadros */
export interface DenteRapido {
  /** (x, y) em fracao (0 a 1) da imagem do corte; `porPonto`: o tamanho dela na tela. true = pegou
   *  um ponto ja marcado, e os proximos movimentos o arrastam */
  pressionar: (plano: Plano2d, corte: number, x: number, y: number, porPonto: { largura: number; altura: number }) => boolean
  arrastar: (plano: Plano2d, corte: number, x: number, y: number) => void
  soltar: (cancelou: boolean) => void
  /** o quadro nao tinha como saber onde foi o clique: diz por que ele nao valeu (RDX-233) */
  recusar: (plano: Plano2d, motivo: 'trocandoCorte' | 'quadroInclinado') => void
  /** por que o ultimo clique nao marcou, para mostrar no quadro em que ele foi: o painel pode estar rolado */
  recusa: { plano: Plano2d; texto: string } | null
  /** Ctrl+Z: a gravacao inteira, ou o ultimo ponto; false = nao havia o que tirar */
  voltar: () => boolean
  gravando: boolean
  camada: (v: { plano: Plano2d; corte: number; largura: number; altura: number; porPonto: number }) => ReactNode
  controles: ReactNode
  resultado: ReactNode
  /** o 3D que abre sozinho quando o dente fica pronto */
  janela: ReactNode
}

export interface PintorNoQuadro {
  /** onde a imagem do corte esta no quadro; null = escondida (corte trocando, linhas giradas) */
  encaixe: Encaixe | null
  /** os cortes estao passando, e este nao e o da tela: quem mostra a tinta e a TintaDePassagem (RDX-216) */
  trocando?: boolean
  /** quando a tinta comecou a faltar neste quadro; nulo = nao falta */
  semTintaDesde?: RefObject<number | null>
  /** onde ficam os controles; null = outro quadro esta no comando */
  painel: HTMLElement | null
  comum: Comum
  sementes3d?: Sementes3d
  dente?: DenteRapido
  /** o plano que cada quadro mostra (ver `mostra`, na cena) */
  mostra?: Record<Plano2d, Plano2d>
  /** a Estacao pode estar dentro de outra tela, que tem os atalhos dela */
  temTeclado: () => boolean
  /** traco em andamento: o corte nao pode mudar */
  ocupado: RefObject<boolean>
  mover: (dx: number, dy: number) => void
  /** null = ajustar ao quadro */
  zoom: (fator: number | null) => void
}

export function useComumDaPintura(): Comum {
  const [valores, setValores] = useState<Partial<ValoresComuns>>({})
  const vez = useRef<Promise<unknown>>(Promise.resolve())
  const mudar = useCallback<Comum['mudar']>((chave, novo, inicial) => {
    setValores((v) => {
      const atual = chave in v ? (v[chave] as typeof inicial) : inicial
      const valor = typeof novo === 'function' ? (novo as (a: typeof inicial) => typeof inicial)(atual) : novo
      return Object.is(valor, atual) && chave in v ? v : { ...v, [chave]: valor }
    })
  }, [])
  const emFila = useCallback(<T,>(f: () => Promise<T>) => {
    const minha = vez.current.then(f, f)
    vez.current = minha.catch(() => undefined)
    return minha
  }, [])
  const [{ secoes, tamanhos, mascaras, listaDe }] = useState(() => ({ secoes: criarSecoesGuardadas(), mascaras: criarMascarasAbertas(), tamanhos: new Map() as TamanhoDosPlanos, listaDe: { gravacoes: -1, salvas: 0, dono: null } as ListaDoExame }))
  return useMemo(() => ({ valores, mudar, emFila, secoes, tamanhos, mascaras, listaDe }), [valores, mudar, emFila, secoes, tamanhos, mascaras, listaDe])
}

/** `useState` que, na Estacao, vale para os tres quadros. */
export function useComum<K extends keyof ValoresComuns>(comum: Comum | undefined, chave: K, inicial: ValoresComuns[K]): [ValoresComuns[K], (novo: Novo<ValoresComuns[K]>) => void] {
  const [meu, setMeu] = useState<ValoresComuns[K]>(inicial)
  const primeiro = useRef(inicial)
  const mudarComum = comum?.mudar
  const mudar = useCallback((novo: Novo<ValoresComuns[K]>) => {
    if (mudarComum) mudarComum(chave, novo, primeiro.current)
    else setMeu(novo)
  }, [mudarComum, chave])
  return [comum && chave in comum.valores ? (comum.valores[chave] as ValoresComuns[K]) : meu, mudar]
}

/** o quadro -> a imagem do corte, em fracao (0 a 1) da largura e da altura */
export function noCorte(e: Encaixe, x: number, y: number): { x: number; y: number } | null {
  const det = e.x[0] * e.y[1] - e.x[1] * e.y[0]
  if (Math.abs(det) < 1e-9) return null
  const [dx, dy] = [x - e.origem[0], y - e.origem[1]]
  return { x: (dx * e.y[1] - dy * e.y[0]) / det, y: (dy * e.x[0] - dx * e.x[1]) / det }
}

/** a imagem do corte, de `l` x `a` pontos, no lugar em que o motor a desenhou no quadro */
export function caixaDoCorte(e: Encaixe, l: number, a: number) {
  return {
    estilo: { left: 0, top: 0, width: l, height: a, transform: `matrix(${e.x[0] / l}, ${e.x[1] / l}, ${e.y[0] / a}, ${e.y[1] / a}, ${e.origem[0]}, ${e.origem[1]})` },
    /** pontos da tela por ponto da mascara */
    porPonto: Math.hypot(e.x[0], e.x[1]) / l,
  }
}

/** a lista do exame ainda vale? Com traco a caminho do servidor, ou gravacao depois dela, esta velha (RDX-209) */
export const listaEmDia = (comum: Comum, ficha: number, camada: DonoPintura['camada']) => comum.listaDe.gravacoes === contadorDeCriadas() && !temPinturaACaminho({ ficha, camada })

/** o que a lista do exame ja tem pintado neste corte deste plano, por estrutura. O traco que falhou e entrou
 *  sozinho depois nao passa pela lista: vale a mascara que o servidor confirmou por ultimo */
export function tintaConhecida({ listaDe: { dono, salvas } }: Comum, todas: Segmentacao[], plano: Plano2d, corte: number): Map<string, Segmentacao> {
  const daqui = new Map<string, Segmentacao>()
  for (const s of todas) {
    if (s.plano !== plano || s.corte !== corte) continue
    const ultima = dono && ultimaConfirmada({ ...dono, id: s.id })
    const nova = ultima && ultima.ordem > salvas ? ultima.mascara : null
    if (nova === null && s.pixels === 0) continue
    const chave = chaveDaEstrutura(s.nome)
    if (!daqui.has(chave)) daqui.set(chave, nova === null ? s : { ...s, mascara: nova })
  }
  return daqui
}

/** Sem a secao que o servidor faz, falta tinta desta estrutura neste corte? A lista so diz o que foi pintado nele. Vem do
 *  servidor o que foi pintado nos outros planos e o vao entre dois cortes pintados deste (RDX-231) */
export function dependeDaSecao({ chave }: Pick<GrupoEstrutura, 'chave'>, todas: Segmentacao[], plano: Plano2d, corte: number): boolean {
  const dela = todas.filter((s) => s.plano && s.pixels !== 0 && chaveDaEstrutura(s.nome) === chave)
  if (dela.some((s) => s.plano !== plano)) return true
  const pintados = dela.map((s) => s.corte ?? -1)
  return !pintados.includes(corte) && pintados.some((c) => c < corte) && pintados.some((c) => c > corte)
}

/** RDX-174: a ultima opacidade usada (0 a 100), neste navegador */
const CHAVE_OPACIDADE = 'radix-pintura-opacidade'
export function lerOpacidade(): number {
  try {
    const n = Number(window.localStorage.getItem(CHAVE_OPACIDADE) || Number.NaN)
    return n >= 0 && n <= 100 ? n / 100 : 0.45
  } catch { return 0.45 }
}
export function guardarOpacidade(pct: number) {
  try { window.localStorage.setItem(CHAVE_OPACIDADE, String(pct)) } catch { /* sem armazenamento: vale so agora */ }
}
