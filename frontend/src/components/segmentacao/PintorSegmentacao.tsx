'use client'

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import {
  TIPOS_ESTRUTURA,
  TODOS_OS_DENTES,
  alterarSegmentacao,
  apagarSegmentacao,
  criarSegmentacao,
  listarEscudos,
  listarSegmentacoes,
  alterarSegmentacaoPessoal,
  aplicarFaixaNaEstrutura,
  apagarEstruturaInteira,
  apagarSegmentacaoPessoal,
  criarSegmentacaoPessoal,
  listarSegmentacoesPessoais,
  publicarSegmentacaoPessoal,
  proximaCor,
  recuperarApagada,
  renomearEstrutura,
  tamanhoDaMascara,
  type EstruturaApagada,
  type Segmentacao,
  type TipoEstrutura,
} from '../../lib/segmentacoes'
import {
  avisarGravadaPorFora, avisarLoteGravado, conferirExameDeNovo, conferirPendentes, temPinturaACaminho, contadorDeCriadas, criacaoFalhando, criarComTraco, desenhoRecusado, esquecerRecusado, contadorDeSalvas, criandoEstrutura, criarComAviso, descartarGuardada, descartarPintura, estadoDaPintura, ouvirCriacao, ouvirMudouNoServidor, guardarPintura, ouvirPintura, pinturaNaFila, pintorAberto, gravadaPorFora, reenviarGuardada, salvarPintura, segurarSaida, tentarDeNovo, trocarGuardada, trocarNaFila, ultimaConfirmada, ultimoSalvamento, vaiTentarSozinho,
  type DonoPintura, type LugarDaPintura, type PinturaGuardada,
} from '../../lib/pinturaPendente'
import { obterSessaoAtual } from '../../lib/sessao'
import { useAreasDePintura } from '../../lib/useAreasDePintura'
import { agruparPorEstrutura, chaveDaEstrutura, type VolumeEstrutura } from '../../lib/segmentacao3d'
import Estrutura3d from './Estrutura3d'
import TrocarNome, { TAMANHO_DO_NOME } from './TrocarNome'
import VersoesDaPintura from './VersoesDaPintura'
import EstruturasApagadas from './EstruturasApagadas'
import { useAlcasDoEscudo } from './AlcasDoEscudo'
import PainelDaLinhaEscudo, { ContornoDoEscudo } from './LinhaEscudo'
import { contadorDeLinhas, desenhoDe, linhaCortou, linhasMudaram, linhaTinhaCortado, useLinhaEscudo } from './useLinhaEscudo'
import { criarSecoesGuardadas } from '../../lib/secoesDaPintura'
import { BannerRecadoPlano, BOTAO_APAGADO, useRecadoPlano } from '../RecadoPlano'
import {
  aplicarRegiao,
  contar,
  crescerRegiao,
  levarAoVizinho,
  type SementeGrowCut,
  contornoDosPontos,
  inserirNoContorno,
  ehBorda,
  intensidadeEm,
  preencherPorPontos,
  preencherBuracos,
  preencherPoligono,
  suavizar,
  tracar,
  type Caixa,
  type Mascara,
} from '../../lib/pinturaAlgoritmos'
import { crescerEmSegundoPlano } from '../../lib/sementesEmSegundoPlano'
import { codificar, decodificarOuNulo } from '../../lib/mascaraPng'
import { tirarNovosDeFora } from '../../lib/linhaEscudo'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { digitando, devolverSetas, janelaPorCima } from '../../lib/digitando'
import SecaoPintada, { type Tirados } from './SecaoPintada'
import AvisoDaTinta from './AvisoDaTinta'
import PreviaDaTinta from './PreviaDaTinta'
import { caixaDoCorte, dependeDaSecao, guardarOpacidade, lerOpacidade, listaEmDia as listaEstaEmDia, noCorte, tintaConhecida, useComum, type Comum, type EstruturaEscolhida, type PintorNoQuadro } from '../../lib/pinturaNoQuadro'

/**
 * PINTURA DE ESTRUTURAS na Curadoria (22/10/2026) - versao 2, com as
 * ferramentas dos editores de segmentacao mais usados (3D Slicer,
 * ITK-SNAP, ferramentas de anotacao para IA):
 *
 *   - Pincel (B): pinta livre;
 *   - Pincel inteligente (S): so pinta o que tem densidade parecida com o
 *     ponto onde a pincelada comecou - nao "vaza" para o osso ou o fundo;
 *   - Varinha magica (W): um clique pinta a regiao inteira de densidade
 *     parecida; mexer na tolerancia depois do clique ajusta na hora;
 *   - Laco (L): contorna a estrutura e o interior e preenchido;
 *   - Pontos (P): clica pontos nas extremidades da estrutura (qualquer
 *     ordem) e aperta Preencher (Enter): pinta tudo dentro da curva suave
 *     que passa pelos pontos; com "ajustar a densidade", gruda na borda
 *     real. Os pontos podem ser arrastados depois e a pintura se refaz;
 *   - Apagar (E): qualquer ferramenta passa a apagar;
 *   - Preencher buracos / Suavizar bordas; Contorno x Preenchido (C);
 *   - Zoom com a roda do mouse (ou + e -, 0 volta), arrastar a imagem com
 *     o botao direito ou segurando Espaco;
 *   - Ctrl+Z desfaz, Ctrl+Shift+Z (ou Ctrl+Y) refaz; 1-9 escolhem a estrutura.
 *
 * Cada estrutura e guardada como um vetor de 0/1 (um valor por pixel); a
 * tela so desenha esse vetor na cor da estrutura. Cada operacao e salva
 * sozinha (PATCH /segmentacoes/{id}); o servidor confere, redesenha a
 * mascara (1 bit) e registra na auditoria. A radiografia nao e alterada.
 */

export type Ferramenta = 'pontos' | 'pincel' | 'inteligente' | 'varinha' | 'laco' | 'sementes' | 'dente'
export interface Ponto {
  x: number
  y: number
}

/** P2-07 (22/12/2026): estado de VISTA que deve sobreviver à troca de corte
 *  (zoom, posição/pan, ferramenta ativa e estrutura ativa). O pai (ex.:
 *  MarcadorTomografia) guarda este objeto e o repassa a cada corte, para que
 *  o usuário não perca o enquadramento nem a ferramenta ao avançar o corte. */
export interface SessaoVista {
  zoom: number
  desloc: Ponto
  ferramenta: Ferramenta
  ativoId: number | null
}

const MAX_HISTORICO = 20
const ESPERA_PARA_INSISTIR_MS = 3000
const ESPERA_DO_TRACO_MS = 20_000
/** RDX-040: a estrutura escolhida ainda nao existe neste corte; nasce com o 1o traco */
const POR_CRIAR = -1
/** RDX-040: espera antes de pedir de novo a secao da estrutura nas outras vistas */
const ESPERA_DA_SECAO_MS = 300

const COR_DO_SALVAMENTO = {
  // sobre a imagem (fundo sempre escuro): text-white, que o tema claro nao troca
  salvando: 'border-white/40 bg-sky-700 text-white',
  salvo: 'border-white/40 bg-emerald-700 text-white',
  erro: 'border-amber-400 bg-amber-100 text-amber-950',
} as const
const SINAL_DO_ESTADO = { salvando: '…', erro: '!', salvo: '✓', nenhum: '' } as const
const ZOOM_MAX = 8

function hexParaRgb(cor: string): [number, number, number] {
  const n = Number.parseInt(cor.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const decodificar = async (mascara: string, largura: number, altura: number) =>
  (await decodificarOuNulo(mascara, largura, altura)) ?? new Uint8Array(largura * altura)

/** Controle externo do zoom do pintor (barra do Image Studio) */
export interface PintorHandle {
  mais(): void
  menos(): void
  ajustarZoom(): void
}

function PintorSegmentacaoImpl({
  curationId,
  orthancReferenceId,
  dentesFicha,
  urlImagem,
  corteTc,
  filtroImagem,
  modoMover,
  pessoal = false,
  podePublicar = false,
  podeVolumetria = true,
  aoCalibrar,
  mostrarReslice = false,
  fundoBrilho,
  fundoContraste,
  aoMudarFundo,
  sessaoVista,
  aoMudarSessao,
  zoomNaBarra = false,
  sobreposicao,
  medindo = false,
  aoEscolherFerramenta,
  quadro,
  comumDoExame,
  temTeclado,
}: {
  curationId: number
  /** ref. do Orthanc so para a imagem de previa; dispensavel quando `urlImagem`
   *  e informada (ex.: no Image Studio, que tem a imagem por curation_id). */
  orthancReferenceId?: number
  /** dentes ja marcados na ficha: aparecem primeiro na lista */
  dentesFicha: number[]
  /** TOMOGRAFIA (24/11/2026, recurso 8): imagem do corte, no lugar da previa */
  urlImagem?: string
  /** o corte pintado: so as estruturas dele aparecem; as novas o levam */
  corteTc?: { plano: 'axial' | 'sagital' | 'coronal'; corte: number }
  /** CSS `filter` aplicado SO na imagem de fundo (ex.: "brightness(1.2)
   *  contrast(1.3)") - 14/12/2026, ajuste de brilho/contraste da barra do
   *  Image Studio. Nao afeta as mascaras pintadas, so a radiografia. */
  filtroImagem?: string
  /** liga/desliga do "Mover" (barra do Studio): com ele ligado, o clique
   *  esquerdo arrasta a imagem (pan) em vez de pintar. */
  modoMover?: boolean
  /** PINTURA PESSOAL (20/12/2026): grava na camada PESSOAL (privada do usuário,
   *  /segmentacoes-pessoais) em vez da oficial da curadoria. */
  pessoal?: boolean
  /** CURADOR (PR 3): mostra "Publicar no acervo" para promover a própria pintura
   *  pessoal à camada oficial (de ensino). Só faz sentido com `pessoal`. */
  podePublicar?: boolean
  /** VOLUMETRIA (21/12/2026): mostra o "3D" (reconstrução/volume). É recurso do
   *  plano Workstation; false esconde o botão. O servidor também barra (403). */
  podeVolumetria?: boolean
  /** RDX-173: leva a calibracao das medidas (so na Estacao, para quem pode calibrar) */
  aoCalibrar?: () => void
  /** MODO PAINT DA ESTAÇÃO (21/12/2026): mostra, por baixo da pintura, a
   *  estrutura REPROJETADA (reslice) das outras vistas — assim pintar num plano
   *  aparece nos outros. Só faz sentido com `corteTc` (tomografia). */
  mostrarReslice?: boolean
  /** BRILHO/CONTRASTE da imagem de fundo (21/12/2026): quando `aoMudarFundo` é
   *  dado, mostra os sliders no painel; os valores (1 = normal) vêm do pai, que
   *  também monta o `filtroImagem`. Só ajusta a imagem — a pintura não muda. */
  fundoBrilho?: number
  fundoContraste?: number
  aoMudarFundo?: (campo: 'brilho' | 'contraste', valor: number) => void
  /** P2-07 (22/12/2026): vista a restaurar ao montar (vinda do pai). Mantém
   *  zoom, pan, ferramenta e estrutura ativa quando o corte muda. */
  sessaoVista?: SessaoVista
  /** avisa o pai sempre que a vista muda, para ele guardar e repassar. */
  aoMudarSessao?: (s: SessaoVista) => void
  /** N2-03: a barra de cima ja mostra e comanda o zoom (pelo `ref`); aqui nao repete */
  zoomNaBarra?: boolean
  /** N2-03: o que vai por cima da imagem e acompanha o zoom (as medidas do corte) */
  sobreposicao?: ReactNode
  /** a regua ou o angulo esta ligado: o clique esquerdo mede, e nao pinta */
  medindo?: boolean
  /** a pessoa escolheu uma ferramenta de pintar, mesmo que ja fosse a atual */
  aoEscolherFerramenta?: () => void
  /** RDX-040: pinta por cima da imagem que a Estacao ja mostra no quadro. O corte,
   *  o zoom e a janela sao os do quadro; os controles vao para o painel dela */
  quadro?: PintorNoQuadro
  /** TOMOGRAFIA fora dos quadros (RDX-114 e RDX-115): os ajustes e a estrutura escolhida
   *  ficam com o pai, e valem ao trocar de corte e de plano */
  comumDoExame?: Comum
  /** RDX-113: a tecla veio da tela da Pintura? Sem isto, so com o mouse sobre a imagem */
  temTeclado?: (alvo: EventTarget | null) => boolean
}, ref: Ref<PintorHandle>) {
  const t = useTranslations('Segmentacao')
  const fecharAviso = useTranslations('Comum')('fecharAviso')
  const { recado: recadoPlano, avisar: avisarPlano, limpar: limparRecadoPlano } = useRecadoPlano()
  // 20/12/2026: na camada pessoal, as mesmas ações vão para /segmentacoes-pessoais
  const apiSeg = useMemo(
    () => (pessoal
      ? { listar: listarSegmentacoesPessoais, criar: criarSegmentacaoPessoal, alterar: alterarSegmentacaoPessoal, apagar: apagarSegmentacaoPessoal }
      : { listar: listarSegmentacoes, criar: criarSegmentacao, alterar: alterarSegmentacao, apagar: apagarSegmentacao }),
    [pessoal],
  )
  const comum = quadro?.comum ?? comumDoExame
  /** a estrutura escolhida vale no exame todo, e nasce em cada corte com o 1o traco */
  const nasceNoTraco = !!quadro || !!(comumDoExame && corteTc)
  /** os tres quadros tem pintor; so um atende o painel e o teclado */
  const noComando = !quadro || quadro.painel !== null
  const planoTc = corteTc?.plano
  const corteNum = corteTc?.corte
  const [src, setSrc] = useState('')
  // RDX-180: nos quadros a imagem ja esta na tela; o tamanho dela, visto noutro corte, basta para mostrar a tinta
  const [natural, setNatural] = useState<{ largura: number; altura: number } | null>(() => (quadro && planoTc && comum?.tamanhos.get(planoTc)) || null)
  const [erroImagem, setErroImagem] = useState(false)
  const [area, setArea] = useState<{ largura: number; altura: number } | null>(null)
  const [segs, setSegs] = useState<Segmentacao[]>([])
  // TOMOGRAFIA (05/12/2026, Documento Mestre 5): as pinturas de TODOS os
  // cortes, agrupadas pelo nome da estrutura - para continuar a mesma
  // estrutura no corte aberto e para ve-la em 3D
  const [todasTc, setTodasTc] = useComum(comum, 'todasTc', [])
  const [ver3d, setVer3d] = useState<string | null>(null)
  /** RDX-178: um ponto do dente rapido esta sendo arrastado */
  const arrastandoDente = useRef(false)
  // PR 3 (curador): publicar a própria pintura pessoal no acervo oficial
  const [publicando, setPublicando] = useState<string | null>(null)
  const [recadoPublicar, setRecadoPublicar] = useState('')
  async function publicarNoAcervo(nome: string) {
    setRecadoPublicar('')
    setPublicando(nome)
    try {
      const r = await publicarSegmentacaoPessoal(curationId, nome)
      setRecadoPublicar(t('tres.publicadoOk', { nome: r.nome, total: r.publicadas }))
    } catch (e) {
      setRecadoPublicar((e as Error).message)
    } finally {
      setPublicando(null)
    }
  }
  const gruposTc = agruparPorEstrutura(todasTc)
  const [carregando, setCarregando] = useState(true)
  /** a lista do exame chegou: sem ela, "+ Criar" nao sabe se a estrutura ja existe (RDX-156) */
  const [conhecido, setConhecido] = useComum(comum, 'conhecido', false)
  const [recarga, setRecarga] = useState(0)
  /** RDX-067: o servidor recusou a lista (403, 429...). Insistir sozinho nao resolve: a pessoa decide quando */
  const [recusada, setRecusada] = useState<string | null>(null)
  const [ativoId, setAtivoId] = useState<number | null>(sessaoVista?.ativoId ?? null)
  const comEscala = useMarcaDeEscala()
  const areas = useAreasDePintura(curationId) // RDX-060
  const naOutraArea = areas ? (pessoal ? areas.ficha : areas.pessoal) : 0
  const [ferramenta, setFerramenta] = useComum(comum, 'ferramenta', sessaoVista?.ferramenta ?? (quadro ? 'pincel' : 'pontos'))
  const [apagar, setApagar] = useComum(comum, 'apagar', false)
  function escolher(f: Ferramenta) {
    setFerramenta(f)
    escudo.setDesenhando(false)
    aoEscolherFerramenta?.()
  }
  function alternarApagar() {
    setApagar((v) => !v)
    escudo.setDesenhando(false)
    aoEscolherFerramenta?.()
  }
  const [tamanho, setTamanho] = useComum(comum, 'tamanho', 22)
  const [tolerancia, setTolerancia] = useComum(comum, 'tolerancia', 28)
  const [opacidadeDaVez] = useState(lerOpacidade)
  const [opacidade, setOpacidade] = useComum(comum, 'opacidade', opacidadeDaVez)
  /** RDX-174: a tecla H, enquanto apertada, mostra a imagem limpa nos tres quadros */
  const [escondendo, setEscondendo] = useComum(comum, 'escondendo', false)
  const [contorno, setContorno] = useComum(comum, 'contorno', false)
  /** com 0% o preenchimento some, e a borda continua */
  const soBorda = contorno || opacidade === 0
  const [ocultas, setOcultas] = useComum(comum, 'ocultas', [])
  // nos quadros, esconder vale para a estrutura inteira; fora deles, ha nomes repetidos
  const chaveDeOcultar = (s: { id: number; nome: string }) => (quadro ? chaveDaEstrutura(s.nome) : String(s.id))
  const oculta = (s: { id: number; nome: string }) => ocultas.includes(chaveDeOcultar(s))
  const [escolhida, setEscolhida] = useComum(comum, 'estrutura', null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [confirmarApagar, setConfirmarApagar] = useState<number | null>(null)
  // RDX-156: a estrutura em todos os cortes. `inteira` = a que espera a confirmacao (chave)
  const [inteira, setInteira] = useState<string | null>(null)
  /** RDX-217: o nome da estrutura sem tinta cuja linha escudo espera a confirmacao */
  const [linhaPorApagar, setLinhaPorApagar] = useState<string | null>(null)
  /** nos quadros da Estacao, vale para os tres: pintar agora se perderia */
  const [mudandoInteira, setMudandoInteira] = useComum(comum, 'mudandoInteira', false)
  const [recadoInteira, setRecadoInteira] = useState('')
  /** RDX-086: o campo aberto para dar outro nome */
  const [renomeando, setRenomeando] = useComum(comum, 'renomeando', null)
  const [, setNomeTrocado] = useComum(comum, 'nomeTrocado', null)
  const [gravandoEscudo, setGravandoEscudo] = useComum(comum, 'gravandoEscudo', false)
  const esperaInteira = t(renomeando?.salvando ? 'nome.aguarde' : gravandoEscudo ? 'escudo.aguarde' : 'inteira.aguarde')
  // acabou: a espera sai do aviso em todos os quadros
  useEffect(() => {
    if (!mudandoInteira) setAviso((atual) => (['nome.aguarde', 'inteira.aguarde', 'escudo.aguarde'].some((k) => atual === t(k)) ? '' : atual))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mudandoInteira])
  const [verApagadas, setVerApagadas] = useState({ aberta: false, versao: 0 })
  const [cursor, setCursor] = useState<Ponto | null>(null)
  const [zoom, setZoom] = useState(sessaoVista?.zoom ?? 1)
  const [desloc, setDesloc] = useState<Ponto>(sessaoVista?.desloc ?? { x: 0, y: 0 })
  const [laco, setLaco] = useState<Ponto[] | null>(null)
  // modo "pontos nas extremidades"
  // `vez`: a ordem dos cliques, para voltar um por um; a ordem da lista e a do contorno (RDX-175)
  const [pontos, setPontos] = useState<(Ponto & { vez: number })[]>([])
  const tirarUltimoPonto = () => setPontos((lista) => lista.filter((q) => q.vez !== Math.max(...lista.map((x) => x.vez))))
  // SEMENTES (Fatia 3): pontos dentro (verde) e fora (vermelho) do corte atual
  const [sementes, setSementes] = useState<SementeGrowCut[]>([])
  const [propagando, setPropagando] = useState(false)
  const [crescendo, setCrescendo] = useState(false)
  /** a conta das sementes em andamento (null = nenhuma) */
  const cancelarSementes = useRef<(() => void) | null>(null)
  function largarSementes() {
    const cancelar = cancelarSementes.current
    cancelarSementes.current = null
    cancelar?.()
    setCrescendo(false)
  }
  useEffect(() => () => { cancelarSementes.current?.(); cancelarSementes.current = null }, [])
  const [semDentro, setSemDentro] = useComum(comum, 'semDentro', true)
  // RDX-042: nos quadros da Estacao, as sementes crescem no volume inteiro
  const [em3d, setEm3d] = useComum(comum, 'em3d', true)
  const no3d = em3d ? quadro?.sementes3d : undefined
  const [ajustarDensidade, setAjustarDensidade] = useComum(comum, 'ajustarDensidade', true)
  const [preenchido, setPreenchido] = useState(false)
  const [tipoNovo, setTipoNovo] = useComum(comum, 'tipoNovo', 'dente')
  const [denteNovo, setDenteNovo] = useComum(comum, 'denteNovo', dentesFicha[0] ?? '')
  const [nomeNovo, setNomeNovo] = useComum(comum, 'nomeNovo', '')
  // fora do componente (RDX-061): trocar de corte e voltar nao libera a pintura
  const aqui: LugarDaPintura = { ficha: curationId, camada: pessoal ? 'pessoal' : 'ficha', corte: corteTc && `${corteTc.plano}:${corteTc.corte}` }
  const criando = criandoEstrutura(aqui)
  const criadaPorMim = useRef(false)
  /** o "+ Criar" espera o servidor: um traco agora iria para a estrutura anterior, ou se perderia */
  const criandoPeloBotao = useRef(false)
  // PRECISÃO POR DENSIDADE (HU) — 21/12/2026, opção A: a faixa refina o VOLUME
  // no cálculo (a pintura não muda). Grava limiar_min/limiar_max na estrutura.
  const [limMin, setLimMin] = useState('')
  const [limMax, setLimMax] = useState('')
  const [aplicandoLimiar, setAplicandoLimiar] = useState(false)
  const [volInfo, setVolInfo] = useState<VolumeEstrutura | null>(null)
  const [volCarregando, setVolCarregando] = useState(false)

  const areaRef = useRef<HTMLDivElement>(null)
  const caixaRef = useRef<HTMLDivElement>(null)
  const mascaras = useRef(new Map<number, Mascara>())
  const folhasCor = useRef(new Map<number, HTMLCanvasElement>())
  const cinza = useRef<Uint8Array | null>(null)
  const desfazer = useRef(new Map<number, Mascara[]>())
  const refazer = useRef(new Map<number, Mascara[]>())
  const traco = useRef<{ ultimo: Ponto; ref: number } | null>(null)
  const arrasto = useRef<{ x: number; y: number; desloc: Ponto } | null>(null)
  const espaco = useRef(false)
  // le sempre o valor atual do "Mover" dentro dos handlers de ponteiro
  const moverRef = useRef(false)
  moverRef.current = !!modoMover
  // zoom controlado pela barra do Studio (botoes + / - / ajustar)
  useImperativeHandle(ref, () => ({
    mais: () => aplicarZoom(zoom * 1.25),
    menos: () => aplicarZoom(zoom / 1.25),
    ajustarZoom: () => aplicarZoom(1),
  }), [zoom])
  const dentro = useRef(false)
  const varinha = useRef<{ id: number; ponto: Ponto; base: Mascara; valor: 0 | 1 } | null>(null)
  // preenchimento por pontos: a mascara de ANTES, para refazer ao mover um ponto
  const porPontos = useRef<{ id: number; base: Mascara } | null>(null)
  const pontoArrastado = useRef<number | null>(null)
  // RDX-059: dono da pintura (0 = sessao nao confirmada) e a mascara de cada
  // estrutura no servidor, para guardar o traco ate ele ser confirmado
  const dono = useRef<DonoPintura>({ usuario: 0, ficha: curationId, camada: pessoal ? 'pessoal' : 'ficha' })
  const confirmadas = useRef(new Map<number, string>())
  const versoes = useRef(new Map<number, string | null>())
  const contadorNaCarga = useRef(0)
  // o painel rola: sem isto, a falha podia ficar abaixo da parte visivel
  const erroRef = useRef<HTMLParagraphElement>(null)
  /** o alerta que veio de um envio: some quando AQUELA pintura for salva, e so ele */
  const erroDoEnvio = useRef<{ id: number; mensagem: string; depoisDe: number } | null>(null)
  function tirarErroDoEnvio() {
    const mensagem = erroDoEnvio.current?.mensagem
    erroDoEnvio.current = null
    if (mensagem !== undefined) setErro((atual) => (atual === mensagem ? '' : atual))
  }
  useEffect(() => pintorAberto(), []) // RDX-065: os cortes da tomografia cedem a internet
  useEffect(() => { if (erro) erroRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [erro])
  const tirarAvisoDaRecusa = () => setAviso((atual) => ([t('pendente.recusada'), t('quadros.aguarde')].includes(atual) ? '' : atual)) // a lista chegou
  const recusadaRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (recusada) recusadaRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [recusada])
  const [, redesenhar] = useReducer((n: number) => n + 1, 0)
  useEffect(() => ouvirPintura(redesenhar), [])
  useEffect(() => ouvirMudouNoServidor(() => {
    pedidosRef.current.esquecer()
    tirarErroDoEnvio()
    recarregar()
    if (!quadro) pedirSecoesDeNovo() // quem pediu a mudanca pode ser o pintor de outro corte, ja fechado
  }), [])
  // terminou uma criacao comecada antes de o pintor ser remontado: seleciona a nova, ou diz que falhou
  useEffect(() => ouvirCriacao(aqui, (fim) => {
    if (criadaPorMim.current) return
    if (nasceNoTraco) { // a escolhida continua a mesma; a recusa esta no aviso geral
      if ('id' in fim) recarregar()
      return
    }
    if ('erro' in fim) { setErro(fim.erro); return }
    setAtivoId(fim.id)
    recarregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [aqui.ficha, aqui.camada, aqui.corte])
  const [conflitos, setConflitos] = useComum(comum, 'conflitos', [])
  // recarregando depois de uma escolha: pintar agora seria sobre a versao velha
  const travado = useRef(false)
  const jaAbriu = useRef(false)
  const recarregarAoSoltar = useRef(false)
  const soltarSaida = useRef<(() => void) | null>(null)
  useEffect(() => () => soltarSaida.current?.(), [])
  const segsRef = useRef<Segmentacao[]>([])
  segsRef.current = segs

  // P2-07 (22/12/2026): avisa o pai quando a vista muda (zoom/pan/ferramenta/
  // estrutura ativa). O pai guarda e repassa via `sessaoVista`, para a vista
  // sobreviver à troca de corte (o componente é remontado a cada corte).
  useEffect(() => {
    aoMudarSessao?.({ zoom, desloc, ferramenta, ativoId })
  }, [zoom, desloc, ferramenta, ativoId, aoMudarSessao])

  const tam = natural ? tamanhoDaMascara(natural.largura, natural.altura) : null
  const w = tam?.largura ?? 0
  const h = tam?.altura ?? 0

  // ---- LINHA ESCUDO (RDX-157): o limite da estrutura que esta sendo pintada
  const [linhaNova, setLinhaNova] = useState<Ponto[] | null>(null)
  const nomeEmUso = corteTc ? (nasceNoTraco ? escolhida?.nome : segs.find((s) => s.id === ativoId)?.nome) ?? null : null
  const denteEmUso = (nasceNoTraco ? escolhida?.dente : segs.find((s) => s.id === ativoId)?.dente) ?? null
  const escudo = useLinhaEscudo({ curationId, pessoal, comum, corteTc, nome: nomeEmUso, dente: denteEmUso, largura: w, altura: h, comTelaParada })
  /** a linha muda com a pintura parada: um traco a caminho poderia ser recusado por ela */
  async function comTelaParada(pedir: () => Promise<void>, reler: boolean, de = nomeEmUso): Promise<boolean> {
    if (conflitos.length > 0 || mudandoInteira || quadro?.sementes3d?.gravando) { setAviso(conflitos.length > 0 ? t('pendente.escolha') : t('escudo.aguarde')); return false }
    setErro('')
    setGravandoEscudo(true)
    setMudandoInteira(true)
    let certo = false
    try {
      await esperarTracos(t('sementes3d.tracoACaminho'))
      await pedir()
      certo = true
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      // na falha tambem: a resposta pode ter se perdido depois de valer
      if ((reler || !certo) && de) estruturaMudouInteira(de)
      setMudandoInteira(false)
      setGravandoEscudo(false)
    }
    return certo
  }
  /** RDX-364: a janela 3D tira (ou devolve) um pedaco da pintura. O motivo da recusa aparece la, e nao aqui embaixo */
  async function mudarPelo3d<T>(nome: string, pedir: () => Promise<T>): Promise<T> {
    if (conflitos.length > 0 || mudandoInteira || quadro?.sementes3d?.gravando) throw new Error(t(conflitos.length > 0 ? 'pendente.escolha' : 'inteira.aguarde'))
    setMudandoInteira(true)
    try {
      await esperarTracos(t('sementes3d.tracoACaminho'))
      return await pedir()
    } finally {
      estruturaMudouInteira(nome) // na falha tambem: a resposta pode ter se perdido depois de valer
      setMudandoInteira(false)
    }
  }
  /** depois de mudar a mascara, por qualquer ferramenta: tira o que passou da linha e desenha */
  function mostrar(id: number, caixa?: Caixa): boolean {
    const [s, m] = [segsRef.current.find((x) => x.id === id), mascaras.current.get(id)]
    const segurou = !!s && !!m && escudo.segurar(s, m, caixa)
    desenharAgora.current(id, caixa)
    return segurou
  }

  // tamanho da imagem na tela (zoom 1): o maior que cabe, sem deformar
  const tela =
    natural && area
      ? (() => {
          const e = Math.min(area.largura / natural.largura, area.altura / natural.altura)
          return { largura: natural.largura * e, altura: natural.altura * e }
        })()
      : null
  // RDX-040: no quadro da Estacao, a imagem esta onde o motor a desenhou
  const encaixe = quadro?.encaixe ?? null
  const noQuadro = encaixe && w && h ? caixaDoCorte(encaixe, w, h) : null
  const caixaNoQuadro = noQuadro?.estilo ?? null
  /** pontos da tela por ponto da mascara */
  const porPonto = quadro ? noQuadro?.porPonto ?? 1 : tela && w ? (tela.largura * zoom) / w : 1
  const base = tela && area ? { x: (area.largura - tela.largura) / 2, y: (area.altura - tela.altura) / 2 } : { x: 0, y: 0 }
  const telaOcupada = mudandoInteira || crescendo || propagando || !!quadro?.sementes3d?.gravando
  // RDX-236: os cantos e os lados do limite, para arrastar
  const alcas = useAlcasDoEscudo({
    escudo: escudo.escudo, corteTc, largura: w, altura: h, area, gravar: escudo.gravar,
    naTela: (x, y) => encaixe ? { x: encaixe.origem[0] + x * encaixe.x[0] + y * encaixe.y[0], y: encaixe.origem[1] + x * encaixe.x[1] + y * encaixe.y[1] }
      : !quadro && tela ? { x: base.x + desloc.x + x * tela.largura * zoom, y: base.y + desloc.y + y * tela.altura * zoom } : null,
    noCorte: (x, y) => { const p = naMascara(x, y); return p && { x: p.x / w, y: p.y / h } },
    fora: medindo || escudo.desenhando || !!linhaNova || !!escudo.naoSalva || !!quadro?.trocando,
    parado: carregando || telaOcupada,
    prender: (sim) => { if (quadro) quadro.ocupado.current = sim },
  })

  const escudosAgora = useRef(escudo.escudos)
  escudosAgora.current = escudo.escudos
  const segurarAgora = useRef(mostrar)
  segurarAgora.current = mostrar

  // ---------------------------------------------------------------- imagem
  useEffect(() => {
    let url = ''
    let cancelado = false
    ;void (async () => {
      try {
        const r = await fetch(urlImagem ?? `${process.env.NEXT_PUBLIC_API_URL}/curation/${orthancReferenceId}/preview`, { credentials: 'include' })
        if (!r.ok) throw new Error()
        url = URL.createObjectURL(await r.blob())
        const img = new Image()
        img.onload = () => {
          if (cancelado) return
          const t2 = tamanhoDaMascara(img.naturalWidth, img.naturalHeight)
          // a imagem em tons de cinza, no tamanho da mascara (para os limiares)
          const c = document.createElement('canvas')
          c.width = t2.largura
          c.height = t2.altura
          const ctx = c.getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(img, 0, 0, c.width, c.height)
          const rgba = ctx.getImageData(0, 0, c.width, c.height).data
          const g = new Uint8Array(c.width * c.height)
          for (let i = 0; i < g.length; i++) g[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])
          cinza.current = g
          const tamanho = { largura: img.naturalWidth, altura: img.naturalHeight }
          if (planoTc) comum?.tamanhos.set(planoTc, tamanho)
          setNatural(tamanho)
          setSrc(url)
        }
        img.onerror = () => !cancelado && setErroImagem(true)
        img.src = url
      } catch {
        if (!cancelado) setErroImagem(true)
      }
    })()
    return () => {
      cancelado = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [orthancReferenceId, urlImagem])

  // ---- RESLICE (21/12/2026): a estrutura reprojetada das OUTRAS vistas, por
  // baixo da pintura. Assim, pintar num plano aparece nos outros. Busca a
  // secção (PNG transparente) de cada estrutura no corte atual, com credenciais
  // (como a imagem do corte). `versaoReslice` sobe a cada pincelada salva.
  // RDX-180: as que vieram com o corte anterior aparecem ja; as deste corte sao pedidas de todo jeito
  const [jaVieram] = useState(() => (mostrarReslice && planoTc && corteNum !== undefined && curationId !== undefined && comum?.secoes.noCorte(curationId, planoTc, corteNum)) || {})
  const [secoesSos] = useState(criarSecoesGuardadas) // sem a memoria do exame (radiografia), so serve para pedir
  const pedidos = comum?.secoes ?? secoesSos
  const pedidosRef = useRef(pedidos)
  pedidosRef.current = pedidos
  const [resliceUrls, setResliceUrls] = useState<{ chave: string; url: string }[]>(() => (quadro ? [] : Object.entries(jaVieram).map(([chave, url]) => ({ chave, url }))))
  const resliceUrlsRef = useRef(resliceUrls)
  resliceUrlsRef.current = resliceUrls
  useEffect(() => () => resliceUrlsRef.current.forEach((c) => URL.revokeObjectURL(c.url)), [])
  // RDX-107: o que ja pode estar na secao de cada estrutura, e o que saiu do desenho desde entao
  const naSecao = useRef(new Map<string, Mascara>())
  const [tirados, setTirados] = useState<Record<string, Tirados>>({})
  const tiradosRef = useRef(tirados)
  tiradosRef.current = tirados
  const mudarTirados = (chave: string, novo: Tirados | null) => setTirados((atual) => {
    if (!novo && !(chave in atual)) return atual
    const { [chave]: _antes, ...resto } = atual
    return novo ? { ...resto, [chave]: novo } : resto
  })
  /** chamada com o desenho de antes e com o de depois de cada mudanca */
  function anotarNaSecao(id: number, m: Mascara) {
    const nome = mostrarReslice && segsRef.current.find((s) => s.id === id)?.nome
    if (!nome) return
    const chave = chaveDaEstrutura(nome)
    const vista = naSecao.current.get(chave)
    const junto = new Uint8Array(m)
    const sairam = new Uint8Array(m.length)
    let saiu = false
    if (vista) for (let i = 0; i < m.length; i++) if (vista[i] && !m[i]) { junto[i] = sairam[i] = 1; saiu = true }
    naSecao.current.set(chave, junto)
    mudarTirados(chave, saiu ? { mascara: sairam, largura: w, altura: h } : null)
  }
  /** a secao nova chegou e ja tem tudo, menos se outro traco ainda esta a caminho */
  function secaoEmDia(chave: string) {
    const seg = segsRef.current.find((s) => chaveDaEstrutura(s.nome) === chave)
    const estado = seg && seg.id !== POR_CRIAR ? estadoDaPintura({ ...dono.current, id: seg.id }) : 'salvando'
    // no meio do traco, a copia sairia pela metade: ao soltar, vem outra secao
    if (traco.current || (seg && (estado === 'salvando' || estado === 'erro'))) return
    const m = seg && mascaras.current.get(seg.id)
    if (m) naSecao.current.set(chave, new Uint8Array(m))
    else naSecao.current.delete(chave)
    mudarTirados(chave, null)
  }
  const [versaoReslice, setVersaoReslice] = useState(0)
  /** a pintura mudou: as secoes guardadas dos outros cortes nao valem mais */
  function pedirSecoesDeNovo() {
    pedidosRef.current.esquecer()
    setVersaoReslice((v) => v + 1)
  }
  useEffect(() => {
    if (quadro || !mostrarReslice || !planoTc || corteNum === undefined || curationId === undefined) {
      setResliceUrls([])
      return
    }
    let cancelado = false
    const criadas: { chave: string; url: string }[] = []
    void (async () => {
      const lista = await listarSegmentacoesPessoais(curationId).catch(() => [])
      const nomes = Array.from(new Set(lista.map((s) => s.nome)))
      for (const nome of nomes) {
        try {
          const url = await pedidosRef.current.pedir({ ficha: curationId, nome, plano: planoTc, corte: corteNum, versao: versaoReslice })
          if (url) criadas.push({ chave: chaveDaEstrutura(nome), url })
        } catch { /* ignora uma estrutura que falhou */ }
      }
      if (cancelado) {
        criadas.forEach((c) => URL.revokeObjectURL(c.url))
        return
      }
      const velhas = resliceUrlsRef.current
      setResliceUrls(criadas)
      criadas.forEach((c) => secaoEmDia(c.chave))
      // so depois de as novas aparecerem: a imagem ainda pode ser aberta para tirar um traco
      setTimeout(() => velhas.forEach((c) => URL.revokeObjectURL(c.url)), 1000)
    })()
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mostrarReslice, curationId, planoTc, corteNum, versaoReslice])

  // O mesmo nos quadros da Estacao (RDX-040). La sao tres pintores a cada traco, e o
  // servidor monta o volume da estrutura em cada pedido: ao abrir o corte vem todas;
  // depois, so a que esta sendo pintada, com uma pausa para juntar tracos seguidos.
  const [secoes, setSecoes] = useState<Record<string, string>>(quadro ? jaVieram : {})
  // RDX-209: pular para um corte distante esperava a lista e as secoes (0,7 s, as vezes 3 s), e parecia
  // que ele nao estava pintado. A lista do exame ja tem a pintura feita neste plano: aparece logo, ate a
  // deste corte carregar. Com traco a caminho do servidor, ou gravacao em lote depois dela, a lista esta velha
  const [listaEmDia] = useState(() => !!comum && listaEstaEmDia(comum, curationId, pessoal ? 'pessoal' : 'ficha'))
  const [buscandoSecoes, setBuscandoSecoes] = useState(false)
  const porConfirmar = useRef(new Set(Object.keys(secoes)))
  /** o servidor nao confirmou a que veio com o corte anterior: sai da tela */
  const largarNaoConfirmada = (chave: string) => {
    if (porConfirmar.current.delete(chave)) setSecoes(({ [chave]: _saiu, ...resto }) => resto)
  }
  const secoesRef = useRef(secoes)
  secoesRef.current = secoes
  useEffect(() => () => Object.values(secoesRef.current).forEach((u) => URL.revokeObjectURL(u)), [])
  const nomesNoExame = quadro ? gruposTc.map((g) => g.nome).join('\n') : ''
  const [apagada, setApagada] = useComum(comum, 'apagada', null)
  const [, setInteiraApagada] = useComum(comum, 'inteiraApagada', null)
  const [, setRecuperada] = useComum(comum, 'recuperada', null)
  const escolhidaRef = useRef<EstruturaEscolhida | null>(null)
  escolhidaRef.current = escolhida
  const temQuadro = !!quadro
  useEffect(() => {
    if (!temQuadro || !mostrarReslice || !planoTc || corteNum === undefined) return
    const parar = new AbortController()
    setBuscandoSecoes(nomesNoExame !== '')
    const hora = setTimeout(async () => {
      const ativa = escolhidaRef.current && chaveDaEstrutura(escolhidaRef.current.nome)
      // a que esta em uso primeiro: com muitas estruturas, a dela e a dos cortes ao lado nao chegavam a tempo (RDX-231)
      const nomes = nomesNoExame.split('\n').filter(Boolean).sort((a, b) => Number(chaveDaEstrutura(b) === ativa) - Number(chaveDaEstrutura(a) === ativa))
      for (const nome of nomes) {
        const chave = chaveDaEstrutura(nome)
        if (chave in secoesRef.current && !porConfirmar.current.has(chave) && chave !== ativa && chave !== apagada?.chave && !(chave in tiradosRef.current)) continue
        try {
          const url = await pedidosRef.current.pedir({ ficha: curationId, nome, plano: planoTc, corte: corteNum, versao: versaoReslice, signal: parar.signal })
          if (!url) { largarNaoConfirmada(chave); continue }
          if (parar.signal.aborted) { URL.revokeObjectURL(url); return }
          porConfirmar.current.delete(chave)
          const velha = secoesRef.current[chave]
          setSecoes((todas) => ({ ...todas, [chave]: url }))
          secaoEmDia(chave)
          if (velha) setTimeout(() => URL.revokeObjectURL(velha), 1000) // depois de a nova aparecer
        } catch {
          if (parar.signal.aborted) return // saiu do corte, ou ha pintura mais nova
          largarNaoConfirmada(chave)
        }
      }
      setBuscandoSecoes(false)
    }, ESPERA_DA_SECAO_MS)
    return () => { clearTimeout(hora); parar.abort() }
  }, [temQuadro, mostrarReslice, curationId, planoTc, corteNum, versaoReslice, nomesNoExame, apagada])

  // antes de o navegador mostrar: sem o tamanho nao ha tinta, e ela piscava a cada corte (RDX-216)
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    const medir = () => setArea({ largura: el.clientWidth, altura: el.clientHeight })
    medir()
    const obs = new ResizeObserver(medir)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // ---------------------------------------------------------------- desenho
  const desenhar = useCallback(
    (id: number, caixa?: Caixa) => {
      const canvas = folhasCor.current.get(id)
      const m = mascaras.current.get(id)
      const seg = segsRef.current.find((s) => s.id === id)
      if (!canvas || !m || !seg || !w) return
      // em modo contorno, a borda de um pixel depende dos vizinhos: 1 px de folga
      const x0 = Math.max(0, (caixa ? caixa.x0 : 0) - 1)
      const y0 = Math.max(0, (caixa ? caixa.y0 : 0) - 1)
      const x1 = Math.min(w - 1, (caixa ? caixa.x1 : w - 1) + 1)
      const y1 = Math.min(h - 1, (caixa ? caixa.y1 : h - 1) + 1)
      if (x1 < x0 || y1 < y0) return
      const [r, g, b] = hexParaRgb(seg.cor)
      const ctx = canvas.getContext('2d')!
      const img = ctx.createImageData(x1 - x0 + 1, y1 - y0 + 1)
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = y * w + x
          const visivel = soBorda ? ehBorda(m, w, h, i) : m[i] === 1
          if (!visivel) continue
          const o = ((y - y0) * (x1 - x0 + 1) + (x - x0)) * 4
          img.data[o] = r
          img.data[o + 1] = g
          img.data[o + 2] = b
          img.data[o + 3] = 255
        }
      }
      ctx.putImageData(img, x0, y0)
    },
    [w, h, soBorda]
  )
  const desenharAgora = useRef(desenhar)
  desenharAgora.current = desenhar

  useEffect(() => {
    segs.forEach((s) => desenhar(s.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soBorda, segs.map((s) => `${s.id}:${s.cor}`).join(','), desenhar])

  function ligarFolha(id: number, el: HTMLCanvasElement | null) {
    if (!el || folhasCor.current.get(id) === el) return
    folhasCor.current.set(id, el)
    desenhar(id)
  }

  // ---------------------------------------------------------------- carregar
  useEffect(() => {
    if (!w) return
    let cancelado = false
    setCarregando(true)
    const iguais = async (a: string, b: string, s: Segmentacao) => {
      if (a === b) return true
      const [x, y] = await Promise.all([decodificar(a, s.largura, s.altura), decodificar(b, s.largura, s.altura)])
      return x.every((v, i) => v === y[i])
    }
    async function carregar() {
      // sem saber de quem e a pintura nao da para guarda-la: nao abre para pintar
      const sessao = await obterSessaoAtual()
      if (sessao.estado !== 'valida') throw Object.assign(new Error(t('pendente.semSessao')), { status: 503 })
      const d: DonoPintura = { usuario: sessao.sessao.id, ficha: curationId, camada: pessoal ? 'pessoal' : 'ficha' }
      for (;;) {
        const antes = contadorDeSalvas()
        const criadasAntes = contadorDeCriadas()
        const linhasAntes = contadorDeLinhas()
        const pedidaEm = Date.now()
        const [todas, linhas] = await Promise.all([
          apiSeg.listar(curationId),
          planoTc ? listarEscudos(curationId, pessoal).catch(() => null) : null, // sem ela, o servidor ainda confere
        ])
        // o que ficou sem confirmacao da ultima vez (RDX-059)
        const { recuperar, conflito } = await conferirPendentes(d, todas, iguais, pedidaEm)
        // o que ainda nao foi salvo e passa da linha escudo seria recusado sempre: vai sem isso
        /** so o que esta parado em erro ou guardado: o desenho sem o que passou da linha, ou null */
        const semOQuePassou = async (s: Segmentacao, mascara: string) => {
          if (!linhas?.length) return null
          const [m, antes] = await Promise.all([decodificarOuNulo(mascara, s.largura, s.altura), decodificar(s.mascara, s.largura, s.altura)])
          if (!m || !escudo.segurarGuardada(s, m, antes, s.largura, s.altura, linhas)) return null
          linhaCortou(curationId, pessoal)
          return codificar(m, s.largura, s.altura)
        }
        for (const [i, g] of recuperar.entries()) {
          const s = todas.find((x) => x.id === g.id)
          const nova = s && await semOQuePassou(s, g.mascara)
          if (nova) recuperar[i] = trocarGuardada(g, nova)
        }
        for (const s of planoTc ? todas : []) {
          const naFila = pinturaNaFila({ ...d, id: s.id })
          const nova = naFila && await semOQuePassou(s, naFila)
          if (nova && pinturaNaFila({ ...d, id: s.id }) === naFila) trocarNaFila({ ...d, id: s.id }, nova)
        }
        const doServidor = new Map(todas.map((s) => [s.id, s.mascara]))
        // tomografia: so as do corte aberto; radiografia: so as sem corte
        const itens = todas.filter((s) => (planoTc ? s.plano === planoTc && s.corte === corteNum : !s.plano))
        const prontas = new Map<number, Mascara>()
        const noServidor = new Map<number, Mascara>() // o que ja esta fora da linha la continua podendo ficar
        for (const s of itens) noServidor.set(s.id, await decodificar(s.mascara, w, h))
        for (const s of todas) s.mascara = recuperar.find((r) => r.id === s.id)?.mascara ?? pinturaNaFila({ ...d, id: s.id }) ?? s.mascara
        for (const s of itens) prontas.set(s.id, await decodificar(s.mascara, w, h))
        if (cancelado) return
        // um traco foi confirmado, ou uma estrutura criada, enquanto a lista vinha: ela pode ser de antes disso
        if (contadorDeSalvas() !== antes || contadorDeCriadas() !== criadasAntes || contadorDeLinhas() !== linhasAntes) continue
        dono.current = d
        contadorNaCarga.current = antes
        doServidor.forEach((mascara, id) => confirmadas.current.set(id, mascara))
        todas.forEach((s) => versoes.current.set(s.id, s.atualizado_em))
        // nada do que foi feito sobre a versao anterior vale para a nova
        desfazer.current.clear()
        refazer.current.clear()
        varinha.current = null
        concluirPontos()
        largarSementes()
        setSementes([])
        prontas.forEach((m, id) => { mascaras.current.set(id, m); escudo.mandadas.current.set(id, noServidor.get(id) ?? new Uint8Array(m)) })
        if (linhas) escudo.setEscudos(linhas)
        if (planoTc) setTodasTc(todas.filter((s) => !!s.plano))
        if (planoTc && comum) Object.assign(comum.listaDe, { gravacoes: criadasAntes, salvas: antes, dono: d })
        setConhecido(true)
        setSegs(itens)
        itens.forEach((s) => desenhar(s.id)) // recarga: as folhas ja existem
        // trocou de corte: a MESMA estrutura (pelo nome), se ela existir aqui. Se
        // nao existir, nenhuma: escolher outra faria pintar na estrutura errada
        const primeira = !jaAbriu.current
        jaAbriu.current = true
        const ultima = itens[itens.length - 1]
        if (nasceNoTraco) {
          if (!quadro && !escolhidaRef.current && primeira && ultima) {
            setEscolhida({ nome: ultima.nome, dente: ultima.dente, cor: ultima.cor })
            setAtivoId(ultima.id)
          }
        } else setAtivoId((atual) => {
          if (itens.some((s) => s.id === atual)) return atual // ha nomes repetidos: a selecionada vale
          const antes = todas.find((s) => s.id === atual)
          if (atual === null) return primeira ? itens[itens.length - 1]?.id ?? null : null
          if (!antes) return null // foi apagada em outro lugar
          return itens.find((s) => chaveDaEstrutura(s.nome) === chaveDaEstrutura(antes.nome))?.id ?? atual
        })
        setConflitos(conflito.map((g) => ({ ...g, nome: todas.find((s) => s.id === g.id)?.nome ?? '' })))
        if (recuperar.length > 0) setAviso(t('pendente.recuperada', { n: recuperar.length }))
        if (linhaTinhaCortado(curationId, pessoal)) setAviso(t('escudo.segurou'))
        recuperar.forEach((g) => void reenviar(g))
        travado.current = false
        void tentarDeNovo() // o que tinha falhado nesta pagina
        return
      }
    }
    // falha passageira (rede, servidor fora do ar): insiste ate conseguir
    async function carregarInsistindo() {
      for (let falhou = false; ; falhou = true) {
        try {
          await (comum ? comum.emFila(() => (cancelado ? Promise.resolve() : carregar())) : carregar())
          if (cancelado) return
          if (falhou) setErro('')
          setRecusada(null)
          tirarAvisoDaRecusa()
          return
        } catch (e) {
          const status = (e as { status?: number }).status
          if (cancelado || (status !== undefined && status < 500)) throw e
          setRecusada(null) // agora e falha passageira: insiste sozinho
          tirarAvisoDaRecusa()
          setErro((e as Error).message)
          await new Promise((ok) => setTimeout(ok, ESPERA_PARA_INSISTIR_MS))
          if (cancelado) return
        }
      }
    }
    carregarInsistindo()
      .catch((e: Error) => {
        if (cancelado) return
        setErro('') // o aviso de uma tentativa anterior
        setRecusada(e.message)
      })
      .finally(() => !cancelado && setCarregando(false))
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curationId, w, h, planoTc, corteNum, apiSeg, recarga])

  // RDX-040: trocou de estrutura. O numero provisorio e o mesmo para todas as que
  // ainda nao nasceram: nada que estava em andamento na anterior pode valer para esta
  const chaveEscolhida = escolhida ? chaveDaEstrutura(escolhida.nome) : null
  useEffect(() => {
    if (!nasceNoTraco) return
    varinha.current = null
    concluirPontos()
    largarSementes() // a conta para; os pontos continuam na tela
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveEscolhida])

  // RDX-040: a estrutura escolhida vale nos tres planos. Onde ela ainda nao tem
  // pintura, entra uma vazia, so na tela: o servidor a recebe com o 1o traco.
  useEffect(() => {
    if (!nasceNoTraco || carregando || criando || !w) return
    const chave = escolhida && chaveDaEstrutura(escolhida.nome)
    const daqui = segs.filter((s) => s.id !== POR_CRIAR && chaveDaEstrutura(s.nome) === chave)
    const vazia = segs.find((s) => s.id === POR_CRIAR)
    if (!escolhida || daqui.length > 0) {
      restaurando.current = null
      if (vazia) setSegs((lista) => lista.filter((s) => s.id !== POR_CRIAR))
      setAtivoId((atual) => (daqui.some((s) => s.id === atual) ? atual : daqui[0]?.id ?? null))
      return
    }
    if (!vazia || chaveDaEstrutura(vazia.nome) !== chave) {
      mascaras.current.set(POR_CRIAR, new Uint8Array(w * h))
      escudo.mandadas.current.delete(POR_CRIAR)
      nasceu.current = null
      folhasCor.current.delete(POR_CRIAR)
      desfazer.current.delete(POR_CRIAR)
      refazer.current.delete(POR_CRIAR)
      const nova: Segmentacao = { ...escolhida, id: POR_CRIAR, curation_id: curationId, largura: w, altura: h, mascara: '', atualizado_em: null, plano: planoTc, corte: corteNum }
      setSegs((lista) => [...lista.filter((s) => s.id !== POR_CRIAR), nova])
      // o que o servidor recusou aqui continua a vista, para tentar de novo
      restaurando.current = desenhoRecusado(aqui, escolhida.nome)
    }
    setAtivoId(POR_CRIAR)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nasceNoTraco, escolhida, segs, carregando, criando, w, h])
  // so com a vazia ja na tela: antes disso o desenho voltava, mas nao era conferido com a linha nem reenviado
  const vaziaNaTela = segs.some((s) => s.id === POR_CRIAR && chaveDaEstrutura(s.nome) === chaveEscolhida)
  useEffect(() => {
    const recusado = restaurando.current
    if (!vaziaNaTela || !recusado) return
    void decodificar(recusado, w, h).then((m) => {
      if (restaurando.current !== recusado) return // escolheu outra, ou o corte fechou
      restaurando.current = null
      mascaras.current.set(POR_CRIAR, m)
      // recusado por uma linha escudo que a tela nao conhecia: tenta de novo sem o que passou dela
      if (segurarAgora.current(POR_CRIAR)) { setAviso(t('escudo.segurou')); salvar(POR_CRIAR) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segs])

  /** o numero que a estrutura recebeu do servidor depois do 1o traco neste corte */
  const nasceu = useRef<number | null>(null)
  const numeroDe = (id: number) => (id === POR_CRIAR ? nasceu.current ?? id : id)
  const trocouDeNumero = useRef(false)
  const pintouDurante = useRef(false)
  const restaurando = useRef<string | null>(null)
  /** o 1o traco da estrutura neste corte: cria com ele, e insiste se a rede falhar.
   *  Da para continuar pintando enquanto isso: o que vier vai logo depois. */
  async function criarDoTraco() {
    if (criadaPorMim.current) { pintouDurante.current = true; return }
    const mascara = mascaras.current.get(POR_CRIAR)
    const vazia = segsRef.current.find((s) => s.id === POR_CRIAR)
    if (!mascara || !vazia || !corteTc) return
    if (contar(mascara) === 0) { esquecerRecusado(aqui, vazia.nome); return } // so apagou, ou desfez: nada a guardar
    const { nome, dente, cor } = vazia
    criadaPorMim.current = true
    pintouDurante.current = false
    try {
      const nova = await criarComTraco(aqui, {
        usuario: dono.current.usuario,
        nome,
        mascara: () => pngDaMascara(mascaras.current.get(POR_CRIAR) ?? mascara),
        criar: (png) => apiSeg.criar(curationId, { nome, dente, cor, mascara: png, plano: corteTc.plano, corte: corteTc.corte }),
        procurar: async (png) => {
          const enviada = await decodificar(png, w, h)
          for (const s of await apiSeg.listar(curationId)) {
            if (s.plano !== corteTc.plano || s.corte !== corteTc.corte || chaveDaEstrutura(s.nome) !== chaveDaEstrutura(nome)) continue
            if ((await decodificar(s.mascara, w, h)).every((v, i) => v === enviada[i])) return s
          }
        },
      })
      mascaras.current.set(nova.id, mascaras.current.get(POR_CRIAR) ?? mascara)
      for (const pilha of [desfazer, refazer]) {
        pilha.current.set(nova.id, pilha.current.get(POR_CRIAR) ?? [])
        pilha.current.delete(POR_CRIAR)
      }
      if (porPontos.current?.id === POR_CRIAR) porPontos.current.id = nova.id
      if (varinha.current?.id === POR_CRIAR) varinha.current.id = nova.id
      escudo.mandadas.current.set(nova.id, escudo.mandadas.current.get(POR_CRIAR) ?? new Uint8Array(w * h))
      nasceu.current = nova.id
      trocouDeNumero.current = true
      confirmadas.current.set(nova.id, nova.mascara)
      anotarVersao(nova)
      setTodasTc((lista) => [...lista.filter((s) => s.id !== nova.id), nova])
      setSegs((lista) => [...lista.filter((s) => s.id !== nova.id && s.id !== POR_CRIAR), nova])
      setAtivoId(nova.id)
      if (pintouDurante.current) salvar(nova.id)
    } catch (e) {
      // recusada: o traco continua na tela, e o aviso geral mostra o motivo (pinturaPendente)
      void talvezPelaLinha(e)
    } finally {
      criadaPorMim.current = false
    }
  }

  // ---------------------------------------------------------------- salvar
  const pngDaMascara = (m: Mascara) => codificar(m, w, h)

  /** recusado: pode ser por uma linha escudo que esta tela nao conhece (outra aba). So nesse caso o
   *  exame e relido, com ela: reler apaga o historico do desfazer */
  async function talvezPelaLinha(e: unknown) {
    if (!corteTc || (e as { status?: number }).status !== 422) return
    const linhas = await listarEscudos(curationId, pessoal).catch(() => null)
    const resumo = (lista: typeof escudo.escudos) => lista.map((l) => JSON.stringify([l.nome, l.ligada, l.corte_inicial, l.corte_final, l.pontos, l.sagital ?? null, l.coronal ?? null])).sort((a, b) => a.localeCompare(b)).join('|')
    if (linhas && resumo(linhas) !== resumo(escudosAgora.current)) conferirExameDeNovo()
  }
  async function acompanhar(id: number, envio: Promise<Segmentacao>) {
    try {
      const { pixels, mascara } = await envio
      // a mascara tambem: e ela que aparece primeiro ao voltar a este corte (RDX-209)
      if (pixels !== undefined) setTodasTc((lista) => (lista.some((s) => s.id === id && (s.pixels !== pixels || (mascara && s.mascara !== mascara))) ? lista.map((s) => (s.id === id ? { ...s, pixels, ...(mascara ? { mascara } : {}) } : s)) : lista))
    } catch (e) {
      // 409 = mudou no servidor: o exame e conferido de novo (ouvirMudouNoServidor)
      if ((e as { status?: number }).status === 409) return
      erroDoEnvio.current = { id, mensagem: (e as Error).message, depoisDe: contadorDeSalvas() }
      setErro((e as Error).message)
      void talvezPelaLinha(e)
    }
  }

  function salvar(id: number) {
    id = numeroDe(id)
    const m = mascaras.current.get(id)
    if (m) {
      anotarNaSecao(id, m)
      if (corteTc) escudo.mandadas.current.set(id, new Uint8Array(m))
    }
    if (id === POR_CRIAR) { void criarDoTraco(); return }
    if (!m) return
    const estrutura = { ...dono.current, id }
    // o que foi confirmado depois da carga vale mais que a lista
    const ultima = ultimaConfirmada(estrutura)
    if (ultima && ultima.ordem > contadorNaCarga.current) {
      confirmadas.current.set(id, ultima.mascara)
      if ((ultima.versao ?? '') > (versoes.current.get(id) ?? '')) versoes.current.set(id, ultima.versao)
    }
    const confirmada = confirmadas.current.get(id) ?? null
    // o traco comecou antes de a tela ser trocada pela versao do servidor
    if (travado.current && pinturaNaFila(estrutura) === null) guardarPintura(estrutura, pngDaMascara(m), confirmada)
    else void acompanhar(id, salvarPintura(estrutura, pngDaMascara(m), { confirmada, versao: versoes.current.get(id) ?? null }, apiSeg.alterar))
  }
  function anotarVersao(s: { id: number; atualizado_em?: string | null }) {
    if (s.id && s.atualizado_em) versoes.current.set(s.id, s.atualizado_em)
  }

  // rascunho de outra vez (RDX-059)
  const reenviar = (g: PinturaGuardada) => acompanhar(g.id, reenviarGuardada(g, apiSeg.alterar))

  function recarregar() {
    travado.current = true
    // com o botao apertado, espera o traco terminar para guarda-lo antes
    if (soltarSaida.current || pontoArrastado.current !== null) recarregarAoSoltar.current = true
    else setRecarga((v) => v + 1)
  }

  async function responderConflito(g: PinturaGuardada, usar: boolean) {
    travado.current = true
    setErro('')
    if (usar) await reenviar(g)
    else descartarGuardada(g)
    if (quadro) conferirExameDeNovo() // a estrutura pode estar em outro quadro
    else recarregar()
  }

  /** com pergunta aberta ou a lista a caminho, pintar perderia uma das versoes */
  function podePintar(id: number | null): id is number {
    if (escondendo) return false // pintaria sem ver
    if (recusada !== null) { setAviso(t('pendente.recusada')); return false }
    if (mudandoInteira) { setAviso(esperaInteira); return false }
    // com a conta das sementes em andamento, o traco seria perdido quando ela termina
    if (nasceNoTraco) {
      // a escolhida pode ter mudado, no painel de outro quadro, com a anterior ainda nascendo aqui
      const minha = segsRef.current.find((s) => s.id === id)
      const outra = minha && escolhida && chaveDaEstrutura(minha.nome) !== chaveDaEstrutura(escolhida.nome)
      if (outra || quadro?.sementes3d?.gravando || restaurando.current || criandoPeloBotao.current || (criando && !criadaPorMim.current)) { setAviso(t('quadros.aguarde')); return false }
    }
    if (id === null || travado.current || (criando && !nasceNoTraco) || carregando || cancelarSementes.current) return false
    if (!conflitos.some((g) => g.id === id)) return true
    setAviso(t('pendente.escolha'))
    return false
  }

  // o pior estado entre as estruturas do exame: uma falha noutro corte tambem conta
  const doExame = [...segs, ...todasTc].map((s) => ({ ...dono.current, id: s.id }))
  const estados = doExame.map(estadoDaPintura)
  const criacaoFalhou = nasceNoTraco ? criacaoFalhando(aqui) : null
  // Nem tudo passa pela fila dos tracos: a semente em 3D grava muitos cortes de uma vez, e o 1o
  // traco de um corte ja nasce gravado. Vale o que aconteceu por ultimo (RDX-137)
  const salvoEm = ultimoSalvamento(doExame)
  const lote = [gravadaPorFora(dono.current)].find((l) => l && (l.parado || l.em > (salvoEm?.getTime() ?? 0)))
  const estadoDosTracos = criacaoFalhou ? 'erro' : (nasceNoTraco && criando) || (propagando && !estados.includes('erro')) ? 'salvando' : (['erro', 'salvando'] as const).find((e) => estados.includes(e))
  const salvamento = estadoDosTracos ?? (lote ? (lote.certo ? 'salvo' : 'erro') : estados.includes('salvo') ? 'salvo' : undefined)
  // nos quadros da Estacao, o alto e da letra de orientacao e dos botoes (RDX-138)
  const lugarDoAviso = quadro ? 'bottom-9' : 'top-3'

  // a confirmacao pode vir de uma tentativa automatica, sem ninguem esperando por ela
  const confirmacoes = contadorDeSalvas() + (nasceNoTraco ? contadorDeCriadas() : 0) // nascendo no traco, a criacao ja leva pintura
  const confirmacoesVistas = useRef(confirmacoes)
  useEffect(() => {
    if (confirmacoesVistas.current === confirmacoes) return
    confirmacoesVistas.current = confirmacoes
    const falha = erroDoEnvio.current
    if (falha && (ultimaConfirmada({ ...dono.current, id: falha.id })?.ordem ?? 0) > falha.depoisDe) tirarErroDoEnvio()
    if (mostrarReslice) pedirSecoesDeNovo() // a pintura nas outras vistas (modo paint da Estação)
  }, [confirmacoes, mostrarReslice])

  // ---------------------------------------------------------------- historico
  function guardarHistorico(id: number) {
    const m = mascaras.current.get(id)
    if (!m) return
    anotarNaSecao(id, m)
    const pilha = desfazer.current.get(id) ?? []
    pilha.push(new Uint8Array(m))
    if (pilha.length > MAX_HISTORICO) pilha.shift()
    desfazer.current.set(id, pilha)
    refazer.current.set(id, [])
  }

  function voltar(id: number | null, de: 'desfazer' | 'refazer') {
    if (!podePintar(id)) return
    const origem = (de === 'desfazer' ? desfazer : refazer).current.get(id)
    const destino = de === 'desfazer' ? refazer : desfazer
    const m = mascaras.current.get(id)
    const anterior = origem?.pop()
    if (!m || !anterior) return
    anotarNaSecao(id, m)
    destino.current.set(id, [...(destino.current.get(id) ?? []), new Uint8Array(m)])
    mascaras.current.set(id, anterior)
    varinha.current = null
    if (mostrar(id)) setAviso(t('escudo.segurou'))
    salvar(id)
  }

  /** RDX-035: troca o desenho pelo de uma versao anterior. E um traco como os
   *  outros: da para desfazer, e o servidor guarda o que ele apagar. */
  async function usarVersao(id: number, mascara: string) {
    const versao = await decodificarOuNulo(mascara, w, h)
    if (!versao) { setErro(t('versoes.naoAbriu')); return } // gravar assim apagaria a pintura
    if (id !== ativoId || !podePintar(id)) return
    guardarHistorico(id)
    varinha.current = null
    concluirPontos()
    mascaras.current.set(id, versao)
    const segurou = mostrar(id)
    salvar(id)
    setAviso(t(segurou ? 'escudo.segurou' : 'versoes.voltou'))
  }

  // "Voltar" (Ctrl+Z e botão de desfazer): 22/12/2026. Na ferramenta PONTOS cada
  // ponto clicado é uma AÇÃO — então voltar tira o ÚLTIMO ponto (igual ao
  // Backspace); se a estrutura já estava preenchida, a pintura se refaz sozinha
  // com os pontos restantes (efeito de `assinaturaPontos`). Só quando não há
  // ponto pendente é que o voltar age no histórico da máscara (pincel/varinha/
  // laço/preenchimento concluído).
  function desfazerAcao() {
    if (cancelarSementes.current) return // espera a conta das sementes
    if (ferramenta === 'sementes' && no3d?.tirarUltimo()) return
    if (ferramenta === 'dente' && quadro?.dente?.voltar()) return
    if (ferramenta === 'pontos' && pontos.length > 0) {
      tirarUltimoPonto()
      return
    }
    voltar(ativoId, 'desfazer')
  }

  // ---------------------------------------------------------------- coordenadas
  function naMascara(clientX: number, clientY: number): (Ponto & { escala: number }) | null {
    if (quadro) {
      const r = areaRef.current?.getBoundingClientRect()
      const p = encaixe && r && w ? noCorte(encaixe, clientX - r.left, clientY - r.top) : null
      return p && { x: p.x * w, y: p.y * h, escala: 1 / porPonto }
    }
    const el = caixaRef.current
    if (!el || !w) return null
    const r = el.getBoundingClientRect()
    return { x: ((clientX - r.left) / r.width) * w, y: ((clientY - r.top) / r.height) * h, escala: w / r.width }
  }

  // ---------------------------------------------------------------- ferramentas
  /** no quadro, com um traco em andamento o corte nao pode mudar */
  function prenderCorte() {
    if (quadro) quadro.ocupado.current = true
  }
  function comecarLinha(ev: React.PointerEvent<HTMLDivElement>) {
    const p = naMascara(ev.clientX, ev.clientY)
    if (!p) return
    setAviso('')
    ev.currentTarget.setPointerCapture(ev.pointerId)
    prenderCorte()
    setLinhaNova([{ x: p.x, y: p.y }])
  }
  function aoPressionar(ev: React.PointerEvent<HTMLDivElement>) {
    if (quadro) {
      if (ev.button !== 0) return // direito, meio e roda sao da Estacao
      if (espaco.current) {
        ev.currentTarget.setPointerCapture(ev.pointerId)
        arrasto.current = { x: ev.clientX, y: ev.clientY, desloc }
        return
      }
      if (escudo.desenhando && !medindo) { comecarLinha(ev); return }
      if (no3d && corteTc && ferramenta === 'sementes' && !medindo && escolhida) {
        // o ponto e do volume: nao precisa esperar a pintura deste corte carregar
        const p = naMascara(ev.clientX, ev.clientY)
        if (p) no3d.marcar(corteTc.plano, corteTc.corte, p.x / w, p.y / h, semDentro)
        return
      }
      if (ferramenta === 'dente' && !medindo) {
        if (quadro.sementes3d?.gravando) { setAviso(t('quadros.aguarde')); return }
        const [p, r] = [naMascara(ev.clientX, ev.clientY), caixaRef.current?.getBoundingClientRect()]
        if (!corteTc) return
        if (!p || !r) { quadro.dente?.recusar(corteTc.plano, encaixe || quadro.trocando ? 'trocandoCorte' : 'quadroInclinado'); return }
        if (!quadro.dente?.pressionar(corteTc.plano, corteTc.corte, p.x / w, p.y / h, { largura: r.width, altura: r.height })) return
        ev.currentTarget.setPointerCapture(ev.pointerId)
        prenderCorte()
        arrastandoDente.current = true
        return
      }
      if (carregando || !cinza.current) { setAviso(t('quadros.aguarde')); return }
    }
    // arrastar a imagem: botao direito, do meio, Espaco, ou "Mover" ligado (clique esquerdo)
    if (ev.button === 2 || ev.button === 1 || espaco.current || (moverRef.current && ev.button === 0)) {
      ev.preventDefault()
      ev.currentTarget.setPointerCapture(ev.pointerId)
      arrasto.current = { x: ev.clientX, y: ev.clientY, desloc }
      return
    }
    if (escudo.desenhando && !medindo && ev.button === 0) { comecarLinha(ev); return }
    if (medindo) return // o clique esquerdo e da medida (sobreposicao)
    if (ev.button !== 0 || !cinza.current || !podePintar(ativoId)) return
    const p = naMascara(ev.clientX, ev.clientY)
    const m = mascaras.current.get(ativoId)
    if (!p || !m) return
    const naoPode = !apagar && ferramenta !== 'pontos' && nomeEmUso !== null ? escudo.porQueNao(nomeEmUso, p.x, p.y) : null
    setAviso(naoPode ?? '')
    const valor: 0 | 1 = apagar ? 0 : 1
    if (ferramenta === 'pontos') {
      // perto de um ponto (10 px na tela): arrasta; senao, cria um ponto novo
      const perto = pontos.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) <= 10 * p.escala)
      ev.currentTarget.setPointerCapture(ev.pointerId)
      prenderCorte()
      if (perto >= 0) {
        pontoArrastado.current = perto
      } else {
        const novo = { x: p.x, y: p.y, vez: Math.max(0, ...pontos.map((q) => q.vez)) + 1 }
        // contornando, cada ponto vem depois do anterior; com a area ja preenchida, ele corrige o trecho mais perto
        const lista = preenchido && pontos.length >= 3 ? inserirNoContorno(pontos, novo) : [...pontos, novo]
        setPontos(lista)
        pontoArrastado.current = lista.indexOf(novo)
      }
      return
    }
    if (ferramenta === 'sementes') {
      // coloca uma semente: verde (dentro) ou vermelha (fora, barreira)
      setSementes((lista) => [...lista, { x: Math.round(p.x), y: Math.round(p.y), dentro: semDentro }])
      return
    }
    if (ferramenta === 'varinha') {
      const antes = new Uint8Array(m)
      const regiao = crescerRegiao(cinza.current, w, h, p.x, p.y, tolerancia)
      if (!regiao) {
        setAviso(t('varinhaGrandeDemais'))
        return
      }
      guardarHistorico(ativoId)
      aplicarRegiao(m, regiao, w, valor)
      if (mostrar(ativoId) && !naoPode) setAviso(t('escudo.segurou'))
      varinha.current = { id: ativoId, ponto: p, base: antes, valor }
      salvar(ativoId)
      return
    }
    varinha.current = null
    ev.currentTarget.setPointerCapture(ev.pointerId)
    prenderCorte()
    soltarSaida.current ??= segurarSaida() // traco comecado: sair agora o perderia
    guardarHistorico(ativoId)
    if (ferramenta === 'laco') {
      setLaco([{ x: p.x, y: p.y }])
      return
    }
    const ref = intensidadeEm(cinza.current, w, h, p.x, p.y)
    traco.current = { ultimo: p, ref }
    pincelar(p, p, p.escala, ref)
  }

  function pincelar(de: Ponto, ate: Ponto, escala: number, ref: number) {
    if (ativoId === null || !cinza.current) return
    const m = mascaras.current.get(ativoId)
    if (!m) return
    const raio = Math.max(0.5, (tamanho / 2) * escala)
    const limiar = ferramenta === 'inteligente' ? { cinza: cinza.current, ref, tolerancia } : undefined
    mostrar(ativoId, tracar(m, w, h, de, ate, raio, apagar ? 0 : 1, limiar))
  }

  function aoMover(ev: React.PointerEvent<HTMLDivElement>) {
    const a = areaRef.current?.getBoundingClientRect()
    if (a) setCursor({ x: ev.clientX - a.left, y: ev.clientY - a.top })
    if (arrasto.current) {
      const d = arrasto.current
      if (quadro) {
        quadro.mover(ev.clientX - d.x, ev.clientY - d.y)
        arrasto.current = { ...d, x: ev.clientX, y: ev.clientY }
        return
      }
      setDesloc({ x: d.desloc.x + ev.clientX - d.x, y: d.desloc.y + ev.clientY - d.y })
      return
    }
    const p = naMascara(ev.clientX, ev.clientY)
    if (!p) return
    if (arrastandoDente.current && corteTc) {
      quadro?.dente?.arrastar(corteTc.plano, corteTc.corte, p.x / w, p.y / h)
      return
    }
    if (linhaNova) {
      const ultimo = linhaNova[linhaNova.length - 1]
      if (Math.hypot(p.x - ultimo.x, p.y - ultimo.y) >= 0.5) setLinhaNova([...linhaNova, { x: p.x, y: p.y }])
      return
    }
    if (pontoArrastado.current !== null) {
      const k = pontoArrastado.current
      setPontos((lista) => lista.map((q, i) => (i === k ? { ...q, x: p.x, y: p.y } : q)))
      return
    }
    if (laco) {
      const ultimo = laco[laco.length - 1]
      if (Math.hypot(p.x - ultimo.x, p.y - ultimo.y) >= 1) setLaco([...laco, { x: p.x, y: p.y }])
      return
    }
    if (!traco.current) return
    pincelar(traco.current.ultimo, p, p.escala, traco.current.ref)
    traco.current.ultimo = p
  }

  /** `cancelou`: o aparelho interrompeu o toque; a linha pela metade nao vale */
  function aoSoltar(cancelou = false) {
    soltarTraco(cancelou)
    if (quadro) quadro.ocupado.current = false
    soltarSaida.current?.()
    soltarSaida.current = null
    if (recarregarAoSoltar.current) {
      recarregarAoSoltar.current = false
      recarregar()
    }
  }
  function soltarTraco(cancelou: boolean) {
    if (arrastandoDente.current) {
      arrastandoDente.current = false
      quadro?.dente?.soltar(cancelou)
      return
    }
    if (arrasto.current) {
      arrasto.current = null
      return
    }
    if (linhaNova) {
      if (!cancelou && escudo.desenhando && !escudo.terminarDesenho(linhaNova)) setAviso(t('escudo.pequena'))
      setLinhaNova(null)
      return
    }
    if (pontoArrastado.current !== null) {
      pontoArrastado.current = null
      // ponto solto depois de preencher: refaz a pintura com a nova posicao
      if (preenchido) preencherPontos()
      return
    }
    if (laco && ativoId !== null) {
      const m = mascaras.current.get(ativoId)
      if (m && laco.length >= 3) {
        aplicarRegiao(m, preencherPoligono(w, h, laco), w, apagar ? 0 : 1)
        if (mostrar(ativoId)) setAviso(t('escudo.segurou'))
        salvar(ativoId)
      }
      setLaco(null)
      return
    }
    if (!traco.current) return
    traco.current = null
    if (ativoId !== null) salvar(ativoId)
  }

  // tolerancia mexida logo depois de um clique da varinha: refaz a regiao na hora
  useEffect(() => {
    const v = varinha.current
    if (!noComando || !v || v.id !== ativoId || !cinza.current || !podePintar(v.id)) return
    const regiao = crescerRegiao(cinza.current, w, h, v.ponto.x, v.ponto.y, tolerancia)
    if (!regiao) {
      setAviso(t('varinhaGrandeDemais'))
      return
    }
    setAviso('')
    const m = new Uint8Array(v.base)
    aplicarRegiao(m, regiao, w, v.valor)
    mascaras.current.set(v.id, m)
    if (mostrar(v.id)) setAviso(t('escudo.segurou'))
    salvar(v.id) // a fila junta os pedidos: sem espera, nao ha janela para perder o traco
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tolerancia])

  // ---------------------------------------------------------------- pontos
  function preencherPontos(lista = pontos) {
    if (!cinza.current || !podePintar(ativoId)) return
    if (lista.length < 3) {
      setAviso(t('pontosPoucos'))
      return
    }
    const m = mascaras.current.get(ativoId)
    if (!m) return
    setAviso('')
    varinha.current = null
    // primeiro preenchimento: guarda o "antes"; os seguintes refazem a partir dele
    if (porPontos.current?.id !== ativoId) {
      guardarHistorico(ativoId)
      porPontos.current = { id: ativoId, base: new Uint8Array(m) }
    }
    const novo = new Uint8Array(porPontos.current.base)
    aplicarRegiao(novo, preencherPorPontos(cinza.current, w, h, lista, ajustarDensidade && !apagar), w, apagar ? 0 : 1)
    mascaras.current.set(ativoId, novo)
    if (mostrar(ativoId)) setAviso(t('escudo.segurou'))
    setPreenchido(true)
    salvar(ativoId)
  }

  function concluirPontos() {
    setPontos([])
    setPreenchido(false)
    porPontos.current = null
  }
  // pintou uma area e passou a apagar (ou o contrario): o contorno seguinte e outro. Os pontos novos
  // se juntavam aos da area pronta, e ela era refeita, ou apagada inteira (RDX-175)
  useEffect(() => { if (preenchido) concluirPontos() }, [apagar]) // eslint-disable-line react-hooks/exhaustive-deps

  // SEMENTES (Fatia 3): cresce a estrutura a partir das sementes (GrowCut) e
  // ACRESCENTA o resultado à máscara da estrutura ativa (não apaga o que já há).
  async function crescerSementes() {
    if (!cinza.current || !podePintar(ativoId)) return
    if (!sementes.some((s) => s.dentro)) {
      setAviso(t('sementes.faltaDentro'))
      return
    }
    // P2-05 (22/12/2026): sem ao menos uma semente FORA (vermelha) o GrowCut não
    // tem barreira e cresce até encher a caixa (um quadrado), em vez de parar na
    // borda da estrutura. Exigimos uma semente FORA para um crescimento confiável.
    if (!sementes.some((s) => !s.dentro)) {
      setAviso(t('sementes.faltaFora'))
      return
    }
    setAviso('')
    let id = ativoId
    const conta = crescerEmSegundoPlano({ cinza: cinza.current, w, h, sementes })
    cancelarSementes.current = conta.cancelar
    setCrescendo(true)
    const soltar = segurarSaida() // gravar varios cortes agora (semente em 3D) espera esta conta
    const crescida = await conta.pronto.finally(soltar)
    if (cancelarSementes.current !== conta.cancelar) return // trocou de corte, ou o exame foi relido
    cancelarSementes.current = null
    setCrescendo(false)
    id = numeroDe(id)
    const m = mascaras.current.get(id)
    if (!crescida || !m) return // cancelado (as sementes ficam), ou a estrutura foi apagada
    guardarHistorico(id)
    const novo = new Uint8Array(m)
    for (let i = 0; i < novo.length; i++) if (crescida[i]) novo[i] = 1
    mascaras.current.set(id, novo)
    if (segurarAgora.current(id)) setAviso(t('escudo.segurou')) // o modo contorno e a linha escudo podem ter mudado durante a conta
    salvar(id)
    setSementes([])
  }

  // O cinza de um corte vizinho, no tamanho da máscara (mesma conversão do corte
  // aberto). null = o exame acabou (422); qualquer outra falha vira erro na tela.
  async function carregarCinza(url: string): Promise<Uint8Array | null> {
    const falhou = () => new Error(t('propagar.semImagem'))
    const r = await fetch(url, { credentials: 'include' }).catch(() => null)
    if (r?.status === 422) return null
    if (!r?.ok) throw falhou()
    const obj = URL.createObjectURL(await r.blob())
    try {
      return await new Promise<Uint8Array>((resolve, reject) => {
        const img = new Image()
        img.onload = () => {
          const t2 = tamanhoDaMascara(img.naturalWidth, img.naturalHeight)
          const c = document.createElement('canvas')
          c.width = t2.largura
          c.height = t2.altura
          const ctx = c.getContext('2d', { willReadFrequently: true })
          if (!ctx) { reject(falhou()); return }
          ctx.drawImage(img, 0, 0, c.width, c.height)
          const rgba = ctx.getImageData(0, 0, c.width, c.height).data
          const out = new Uint8Array(c.width * c.height)
          for (let i = 0; i < out.length; i++) out[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])
          resolve(out)
        }
        img.onerror = () => reject(falhou())
        img.src = obj
      })
    } finally {
      URL.revokeObjectURL(obj)
    }
  }

  // PROPAGAR AOS VIZINHOS (P2-08; refeito na RDX-027): leva a estrutura ativa, já
  // pintada neste corte, aos ±n vizinhos. Vai de um em um: cada corte parte do
  // anterior. Um corte que já tem a estrutura não é alterado, e serve de base
  // para o seguinte. É um ponto de partida: a pessoa revisa cada corte.
  async function propagarVizinhos(n = 2) {
    // N2-05 (22/12/2026): se NENHUMA estrutura está ativa, avisar em vez de
    // sair em silêncio (antes o clique em "Propagar" não dava retorno nenhum).
    if (ativoId === null || !ativo) { setAviso(t('propagar.faltaEstrutura')); return }
    if (recusada !== null) { setAviso(t('pendente.recusada')); return } // a lista antiga pode nao ter os cortes vizinhos
    if (mudandoInteira) { setAviso(esperaInteira); return }
    // guardas de contexto (fora de uma TC): sem aviso, pois o botão nem aparece
    if (corteNum === undefined || !planoTc || !urlImagem || !w || !cinza.current) return
    const m = mascaras.current.get(ativoId)
    if (!m || contar(m) === 0) { setAviso(t('propagar.faltaMascara')); return }
    const aqui = { mascara: new Uint8Array(m), cinza: cinza.current }
    const chaveAtiva = chaveDaEstrutura(ativo.nome)
    setPropagando(true); setAviso(''); setErro('')
    const soltar = segurarSaida()
    let feitos = 0
    let acabou = false
    let tudoFora = false
    try {
      for (const sentido of [-1, 1]) {
        let base: { mascara: Mascara; cinza: Uint8Array } = aqui
        for (let d = 1; d <= n; d++) {
          const cv = corteNum + sentido * d
          const cinzaV = cv < 0 ? null : await carregarCinza(urlImagem.replace(/([?&]indice=)\d+/, `$1${cv}`))
          if (!cinzaV || cinzaV.length !== base.cinza.length) break // fim do exame
          const jaTem = todasTc.find((s) => s.plano === planoTc && s.corte === cv && chaveDaEstrutura(s.nome) === chaveAtiva)
          if (jaTem) {
            const pintada = await decodificar(jaTem.mascara, w, h)
            // vazia (criada e nunca pintada): fica como esta, e a base segue por ela
            const seguinte = contar(pintada) > 0 ? pintada : levarAoVizinho(base.cinza, base.mascara, cinzaV, w, h)
            if (!seguinte) { acabou = true; break }
            base = { mascara: seguinte, cinza: cinzaV }
            continue
          }
          const levada = levarAoVizinho(base.cinza, base.mascara, cinzaV, w, h)
          const tubo = escudo.tuboDe(ativo.nome, cv)
          if (levada && tubo && tirarNovosDeFora(levada, tubo, undefined) && contar(levada) === 0) tudoFora = true
          if (!levada || contar(levada) === 0) { acabou = true; break }
          const nova = await apiSeg.criar(curationId, {
            nome: ativo.nome,
            dente: ativo.dente ?? null,
            cor: ativo.cor,
            mascara: pngDaMascara(levada),
            plano: planoTc,
            corte: cv,
          })
          setTodasTc((lista) => [...lista, nova])
          avisarGravadaPorFora(dono.current)
          feitos++
          base = { mascara: levada, cinza: cinzaV }
        }
      }
      if (feitos > 0) {
        pedirSecoesDeNovo()
        setAviso(t(acabou ? 'propagar.feitoAteOFim' : 'propagar.feito', { n: feitos }))
      } else {
        setAviso(t(tudoFora ? 'escudo.propagarFora' : acabou ? 'propagar.acabou' : 'propagar.nada'))
      }
    } catch (e) {
      if (feitos > 0) pedirSecoesDeNovo()
      const falha = (e as Error).message
      setErro(feitos > 0 ? `${falha.replace(/\.$/, '')}. ${t('propagar.antesDaFalha', { n: feitos })}` : falha)
    } finally {
      soltar()
      setPropagando(false)
    }
  }

  // depois de preencher, mover um ponto ou mudar o ajuste refaz a pintura
  const assinaturaPontos = pontos.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(';')
  useEffect(() => {
    if (noComando && preenchido && pontoArrastado.current === null) preencherPontos()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinaturaPontos, ajustarDensidade])

  // trocou de estrutura: os pontos comecam de novo
  useEffect(() => {
    if (trocouDeNumero.current) trocouDeNumero.current = false // a mesma, agora com numero
    else concluirPontos()
  }, [ativoId])

  function operacao(tipo: 'buracos' | 'suavizar') {
    if (!podePintar(ativoId)) return
    const m = mascaras.current.get(ativoId)
    if (!m) return
    guardarHistorico(ativoId)
    varinha.current = null
    mascaras.current.set(ativoId, tipo === 'buracos' ? preencherBuracos(m, w, h) : suavizar(m, w, h))
    if (mostrar(ativoId)) setAviso(t('escudo.segurou'))
    salvar(ativoId)
  }

  // ---------------------------------------------------------------- zoom
  function aplicarZoom(novo: number, centro?: Ponto) {
    if (quadro) { quadro.zoom(novo === 1 ? null : novo / zoom); return }
    const z2 = Math.min(ZOOM_MAX, Math.max(1, novo))
    if (z2 === 1) {
      setZoom(1)
      setDesloc({ x: 0, y: 0 })
      return
    }
    const c = centro ?? (area ? { x: area.largura / 2, y: area.altura / 2 } : { x: 0, y: 0 })
    // o ponto sob o mouse fica parado
    setDesloc((d) => ({
      x: c.x - base.x - (z2 / zoom) * (c.x - base.x - d.x),
      y: c.y - base.y - (z2 / zoom) * (c.y - base.y - d.y),
    }))
    setZoom(z2)
  }

  useEffect(() => {
    const el = areaRef.current
    if (!el || quadro) return // no quadro, a roda e da Estacao: passa os cortes
    function aoRolar(ev: WheelEvent) {
      ev.preventDefault()
      const r = el!.getBoundingClientRect()
      aplicarZoom(zoom * (ev.deltaY < 0 ? 1.2 : 1 / 1.2), { x: ev.clientX - r.left, y: ev.clientY - r.top })
    }
    el.addEventListener('wheel', aoRolar, { passive: false })
    return () => el.removeEventListener('wheel', aoRolar)
  })

  // ---------------------------------------------------------------- atalhos
  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      if (alcas.ajustando && ev.key === 'Escape') return // desiste so do ajuste: os pontos marcados ficam (RDX-236)
      const alvo = ev.target as HTMLElement | null
      // com uma ferramenta da Estacao na mao, as teclas sao dela; menos o N, que ela nao usa (RDX-301)
      if (quadro ? !noComando || (medindo && ev.key.toLowerCase() !== 'n') || !quadro.temTeclado() || !!alvo?.closest?.('[role="dialog"]') : !dentro.current && !temTeclado?.(alvo)) return
      if (digitando(alvo)) return
      if (janelaPorCima(areaRef.current, !!quadro)) return // o 3D do dente rapido abre sozinho, com o foco ainda no quadro
      // com o mouse fora da imagem: na ficha, so desfazer e refazer; as outras teclas podem ser da
      // voz e da barra de salvar. Espaco (arrastar) so faz sentido sobre a imagem
      if (!quadro && !dentro.current && (ev.key === ' ' || !(pessoal || ((ev.ctrlKey || ev.metaKey) && /^[zy]$/i.test(ev.key))))) return
      if (alvo?.closest?.('[data-alca-do-escudo]') && /^(Arrow.*|Enter| |Escape|Tab)$/.test(ev.key)) return // sao da alca (RDX-236)
      const tecla = ev.key.toLowerCase()
      const ctrl = ev.ctrlKey || ev.metaKey
      if (escudo.desenhando && ev.key === 'Escape') { // tambem com o botao apertado
        ev.preventDefault()
        ev.stopPropagation()
        setLinhaNova(null)
        escudo.setDesenhando(false)
        return
      }
      if (quadro?.ocupado.current) { // no meio do traco nada muda: nem corte, nem ferramenta
        ev.preventDefault()
        ev.stopPropagation()
        return
      }
      // Enter e Espaco num botao do painel sao do botao
      if ((ev.key === 'Enter' || ev.key === ' ') && !dentro.current && alvo?.closest?.('button, a, summary, input')) return
      if (ctrl && (tecla === 'y' || (tecla === 'z' && ev.shiftKey))) {
        ev.preventDefault()
        if (quadro) ev.stopPropagation() // senao a Estacao desfaz tambem uma medida
        voltar(ativoId, 'refazer')
        return
      }
      if (ctrl && tecla === 'z') {
        ev.preventDefault()
        if (quadro) ev.stopPropagation()
        desfazerAcao()
        return
      }
      if (ctrl || ev.altKey) return
      if (medindo && ev.key === 'Escape') { // Esc sai da medida, e os pontos ja marcados ficam
        ev.preventDefault()
        ev.stopPropagation()
        aoEscolherFerramenta?.()
        return
      }
      if (ferramenta === 'pontos' && !medindo && (!quadro || pontos.length > 0) && (ev.key === 'Enter' || ev.key === 'Escape' || ev.key === 'Backspace')) {
        ev.preventDefault()
        ev.stopPropagation()
        if (ev.key === 'Enter') preencherPontos()
        else if (ev.key === 'Escape') concluirPontos()
        else tirarUltimoPonto()
        return
      }
      const acoes: Record<string, () => void> = {
        p: () => escolher('pontos'),
        b: () => escolher('pincel'),
        s: () => escolher('inteligente'),
        w: () => escolher('varinha'),
        l: () => escolher('laco'),
        g: () => { if (podeVolumetria) escolher('sementes') },
        n: () => { if (quadro?.dente) escolher('dente') },
        e: alternarApagar,
        c: () => setContorno((v) => !v),
        h: esconderAteSoltar,
        '[': () => setTamanho((v) => Math.max(2, v - 4)),
        ']': () => setTamanho((v) => Math.min(150, v + 4)),
        '+': () => aplicarZoom(zoom * 1.25),
        '=': () => aplicarZoom(zoom * 1.25),
        '-': () => aplicarZoom(zoom / 1.25),
        '0': () => aplicarZoom(1),
      }
      if (ev.key === ' ') {
        // Espaco = arrastar a imagem (nao liga o microfone da Curadoria)
        espaco.current = true
        ev.preventDefault()
        ev.stopPropagation()
        return
      }
      const n = Number.parseInt(ev.key, 10)
      const daTecla = segsRef.current.filter((s) => s.id !== POR_CRIAR)[n - 1]
      const esperando = nasceNoTraco && travado.current // a lista fica vazia enquanto e relida
      if (n >= 1 && n <= 9 && (daTecla || esperando)) {
        ev.preventDefault()
        ev.stopPropagation()
        if (daTecla) selecionar(daTecla)
        else dizerQueEspera()
        return
      }
      const acao = acoes[tecla] ?? acoes[ev.key]
      if (acao) {
        ev.preventDefault()
        ev.stopPropagation()
        acao()
      }
    }
    function aoSoltarTecla(ev: KeyboardEvent) {
      if (ev.key === ' ' && espaco.current) {
        espaco.current = false
        ev.stopPropagation()
      }
    }
    window.addEventListener('keydown', aoTeclar, true)
    window.addEventListener('keyup', aoSoltarTecla, true)
    return () => {
      window.removeEventListener('keydown', aoTeclar, true)
      window.removeEventListener('keyup', aoSoltarTecla, true)
    }
  })

  /** RDX-174. Quem ouve o soltar nao e o pintor: com a tecla apertada ele pode trocar de corte ou fechar */
  function esconderAteSoltar() {
    if (escondendo) return // a tecla repete
    if (soltarSaida.current || linhaNova || pontoArrastado.current !== null) return // com um traco em andamento, a pessoa pintaria sem ver (RDX-183)
    const soltar = (ev: Event) => {
      if (ev instanceof KeyboardEvent && ev.key.toLowerCase() !== 'h') return
      window.removeEventListener('keyup', soltar, true)
      window.removeEventListener('blur', soltar)
      setEscondendo(false)
    }
    window.addEventListener('keyup', soltar, true)
    window.addEventListener('blur', soltar) // saiu da janela: o soltar nao chega
    setEscondendo(true)
  }

  // ---------------------------------------------------------------- estruturas
  function nomeSugerido(tipo: TipoEstrutura, dente: number | ''): string {
    const nome = t(`tipos.${tipo}`)
    return dente ? `${nome} ${dente}` : nome
  }

  /** RDX-086: o que a pessoa escreveu; em branco, o tipo e o dente */
  const nomeParaCriar = () => nomeNovo.trim() || nomeSugerido(tipoNovo, denteNovo)

  /** RDX-116: as cores ja usadas no exame inteiro, e nao so no corte aberto */
  const coresDoExame = () => [...new Set([...todasTc, ...segs].map((s) => s.cor.toLowerCase()))]

  /** a lista esta vencida, ou a caminho: sem isto, a tecla 1 a 9 parecia nao funcionar (RDX-164) */
  const dizerQueEspera = () => setAviso(recusada !== null ? t('pendente.recusada') : mudandoInteira ? esperaInteira : t('quadros.aguarde'))

  function selecionar(s: Segmentacao) {
    // a lista desta tela esta vencida: a estrutura pode ter mudado de nome (RDX-086) ou sido apagada
    if (nasceNoTraco && travado.current) { dizerQueEspera(); return }
    setAtivoId(s.id)
    if (quadro) escolherEstrutura({ nome: s.nome, dente: s.dente, cor: s.cor })
    else if (nasceNoTraco) setEscolhida({ nome: s.nome, dente: s.dente, cor: s.cor })
  }
  function escolherEstrutura(e: EstruturaEscolhida) {
    setEscolhida(e)
    aoEscolherFerramenta?.() // o pincel volta a valer
  }

  async function criar(continuarDe?: { nome: string; dente: number | null; cor: string }) {
    if (!w) return
    const nome = continuarDe?.nome ?? nomeParaCriar()
    if (renomeando?.qual === chaveDaEstrutura(nome) && !gruposTc.some((g) => g.chave === renomeando.qual)) setRenomeando(null) // sobra: aquela estrutura nao existe mais
    // so com a linha escudo, o numero esta nela, e vale mais que o do seletor: o nome e o mesmo, e a estrutura tambem (RDX-297)
    const daLinha = corteTc ? escudo.escudos.find((e) => chaveDaEstrutura(e.nome) === chaveDaEstrutura(nome))?.dente : null
    const dente = daLinha ?? (continuarDe ? continuarDe.dente : denteNovo === '' ? null : denteNovo)
    if (quadro) {
      // nada vai para o servidor ainda: a estrutura nasce com o 1o traco, no plano em que ele for feito
      const igual = gruposTc.find((g) => g.chave === chaveDaEstrutura(nome))
      escolherEstrutura({ nome: igual?.nome ?? nome, dente: igual?.dente ?? dente, cor: igual?.cor ?? proximaCor(coresDoExame()) })
      if (!continuarDe) setNomeNovo('')
      setApagar(false)
      return
    }
    if (nasceNoTraco && continuarDe) { setEscolhida(continuarDe); return } // nasce neste corte com o 1o traco
    // ja pintada neste corte: escolhe a que existe, em vez de criar outra com o mesmo nome (RDX-156)
    const daqui = corteTc && segs.find((s) => s.id !== POR_CRIAR && chaveDaEstrutura(s.nome) === chaveDaEstrutura(nome))
    if (daqui) { selecionar(daqui); if (!continuarDe) setNomeNovo(''); setApagar(false); return }
    criadaPorMim.current = true
    criandoPeloBotao.current = true
    setErro('')
    try {
      const m = new Uint8Array(w * h)
      // tomografia: a mesma estrutura em outro corte fica com a mesma cor
      const mesma = corteTc ? gruposTc.find((g) => g.chave === chaveDaEstrutura(nome)) : undefined
      const nova = await criarComAviso(aqui, () => apiSeg.criar(curationId, {
        nome,
        dente: mesma?.dente ?? dente,
        cor: continuarDe?.cor ?? mesma?.cor ?? proximaCor(coresDoExame()),
        mascara: pngDaMascara(m),
        ...(corteTc ? { plano: corteTc.plano, corte: corteTc.corte } : {}),
      }))
      mascaras.current.set(nova.id, m)
      confirmadas.current.set(nova.id, nova.mascara)
      anotarVersao(nova)
      // a lista do servidor pode ter chegado antes, ja com ela
      const comNova = (lista: Segmentacao[]) => [...lista.filter((s) => s.id !== nova.id), nova]
      if (corteTc) setTodasTc(comNova)
      setSegs(comNova)
      if (nasceNoTraco) setEscolhida({ nome: nova.nome, dente: nova.dente, cor: nova.cor })
      setAtivoId(nova.id)
      if (!continuarDe) setNomeNovo('')
      setApagar(false)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      criadaPorMim.current = false
      criandoPeloBotao.current = false
    }
  }

  async function mudarCor(id: number, cor: string) {
    setErro('')
    try {
      anotarVersao(await apiSeg.alterar(id, { cor }))
      pedidosRef.current.esquecer()
      if (nasceNoTraco) {
        const s = segsRef.current.find((x) => x.id === id)
        setTodasTc((lista) => lista.map((x) => (x.id === id ? { ...x, cor } : x)))
        if (s) setEscolhida((atual) => (atual && chaveDaEstrutura(s.nome) === chaveDaEstrutura(atual.nome) ? { ...atual, cor } : atual))
      }
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  async function apagarEstrutura(id: number) {
    setErro('')
    try {
      await apiSeg.apagar(id)
      pedidosRef.current.esquecer()
      descartarPintura({ ...dono.current, id })
      mascaras.current.delete(id)
      const tirada = segsRef.current.find((s) => s.id === id)
      if (tirada) setApagada({ chave: chaveDaEstrutura(tirada.nome) }) // a secao dela muda nos outros quadros
      if (!quadro && id === ativoId) setEscolhida(null) // senao o proximo traco a criaria de novo
      setTodasTc((lista) => lista.filter((s) => s.id !== id))
      folhasCor.current.delete(id)
      desfazer.current.delete(id)
      refazer.current.delete(id)
      setSegs((lista) => lista.filter((s) => s.id !== id))
      setAtivoId((atual) => (atual === id ? null : atual))
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setConfirmarApagar(null)
    }
  }

  async function esperarTracos(demorou: string) {
    for (const ate = Date.now() + ESPERA_DO_TRACO_MS; temPinturaACaminho({ ficha: curationId, camada: dono.current.camada }); await new Promise((ok) => setTimeout(ok, 200))) {
      if (Date.now() > ate) throw new Error(demorou)
    }
  }

  /**
   * RDX-086: troca o nome. Na tomografia e o nome que junta os cortes: muda em todos, num pedido
   * so (`id` vazio); na radiografia, cada estrutura e uma linha (`id`). Ninguem pinta ate acabar:
   * um traco no meio nasceria com o nome antigo, e a estrutura viraria duas.
   */
  async function renomear(nome: string, novo: string, id?: number) {
    if (novo === nome) { setRenomeando(null); return }
    const qual = id ?? chaveDaEstrutura(nome)
    const impede = conflitos.length > 0 ? t('pendente.escolha') : mudandoInteira ? t('inteira.aguarde') : quadro?.sementes3d?.gravando ? t('nome.tracoACaminho') : ''
    if (impede) { setRenomeando({ qual, texto: novo, erro: impede }); return }
    const trocar = <E extends { nome: string }>(e: E): E => (chaveDaEstrutura(e.nome) === qual ? { ...e, nome: novo } : e)
    setMudandoInteira(true)
    setRenomeando({ qual, texto: novo, salvando: true })
    const jaHavia = gruposTc.some((g) => g.chave === chaveDaEstrutura(novo))
    let enviou = false
    let relerExame = true
    try {
      await esperarTracos(t('nome.tracoACaminho'))
      enviou = true
      if (id !== undefined) {
        anotarVersao(await apiSeg.alterar(id, { nome: novo }))
        setSegs((lista) => lista.map((s) => (s.id === id ? { ...s, nome: novo } : s)))
        relerExame = false
      } else {
        await renomearEstrutura(curationId, nome, novo, pessoal)
        // a escolhida de agora, e nao a do clique: a pessoa pode ter trocado de estrutura ou de corte
        setEscolhida((atual) => atual && trocar(atual))
        setTodasTc((lista) => lista.map(trocar))
        setSegs((lista) => lista.map((s) => (s.plano ? trocar(s) : s)))
        linhasMudaram()
        escudo.renomear(qual as string, novo)
        setNomeTrocado({ de: qual as string, para: novo })
        if (quadro) setOcultas((o) => o.map((x) => (x === qual ? chaveDaEstrutura(novo) : x)))
      }
      setRenomeando(null)
    } catch (e) {
      // sem resposta, o nome pode ter mudado no servidor: a pessoa escolhe de novo, na lista que vem
      // (404: ela ja mudou em outra aba)
      const status = (e as { status?: number }).status ?? 500
      relerExame = enviou && (status >= 500 || status === 404)
      setRenomeando({ qual, texto: novo, erro: (e as Error).message, ...(relerExame ? { duvida: { de: nome, podeTerValido: status >= 500 && !jaHavia } } : {}) })
      if (relerExame) setEscolhida((atual) => (atual && chaveDaEstrutura(atual.nome) === qual ? null : atual))
    } finally {
      if (relerExame) estruturaMudouInteira(novo) // prende a pintura ate a lista nova chegar
      setMudandoInteira(false)
    }
  }

  /**
   * RDX-156: muda a estrutura em todos os cortes, num pedido so. O traco a caminho chega antes: ele
   * leva o desenho de antes, e apagaria o que entrou agora. Ninguem pinta ate o exame ser relido.
   */
  async function mudarInteira(nome: string, pedir: () => Promise<string>) {
    setErro('')
    setRecadoInteira('')
    if (conflitos.length > 0) { setErro(t('pendente.escolha')); return }
    setMudandoInteira(true)
    try {
      await esperarTracos(t('sementes3d.tracoACaminho'))
      setRecadoInteira(await pedir())
      setInteira(null)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      // tambem na falha: a resposta pode ter se perdido depois de valer
      estruturaMudouInteira(nome)
      setVerApagadas((v) => ({ ...v, versao: v.versao + 1 }))
      setMudandoInteira(false)
    }
  }
  const apagarInteira = (g: { chave: string; nome: string }) => mudarInteira(g.nome, async () => {
    const cortes = await apagarEstruturaInteira(curationId, g.nome, pessoal)
    escudo.esquecerNaoSalva(g.chave)
    setInteiraApagada({ chave: g.chave })
    if (escolhidaRef.current && chaveDaEstrutura(escolhidaRef.current.nome) === g.chave) setEscolhida(null) // senao o proximo traco a criaria de novo
    if (cortes > 0) setVerApagadas((v) => ({ ...v, aberta: true }))
    return t('inteira.apagou', { nome: g.nome, total: cortes })
  })
  const recuperarInteira = (g: EstruturaApagada) => mudarInteira(g.nome, async () => {
    // tambem na falha: a resposta pode ter se perdido depois de valer, e reler nao estraga nada
    const avisar = (certo: boolean) => setRecuperada({ chave: chaveDaEstrutura(g.nome), certo })
    const feito = await recuperarApagada(curationId, g.lote, pessoal).catch((e) => { avisar(false); throw e })
    avisar(true)
    return t('inteira.recuperou', { nome: feito.nome, total: feito.cortes })
  })
  /** os tres quadros releem o exame, e a secao dela sai (ou volta) nos outros planos */
  function estruturaMudouInteira(nome: string) {
    pedidosRef.current.esquecer()
    setApagada({ chave: chaveDaEstrutura(nome) })
    if (mostrarReslice) pedirSecoesDeNovo()
    avisarLoteGravado({ ficha: curationId, camada: dono.current.camada }, null)
  }

  // ---------------------------------------------------------------- tela
  const dentesOrdenados = [...dentesFicha, ...TODOS_OS_DENTES.filter((d) => !dentesFicha.includes(d))]
  const ativo = segs.find((s) => s.id === ativoId) ?? null
  /** gravando, ou no meio de uma conta: nada muda ate acabar */
  /** RDX-217: so tem a linha escudo. A linha nao guarda a cor; o dente, so nas gravadas depois da RDX-232: nas outras, vem do nome sugerido */
  const soComLinha = planoTc ? escudo.escudos.filter((e) => !gruposTc.some((g) => g.chave === chaveDaEstrutura(e.nome))) : []
  const denteDoNome = (nome: string) => TODOS_OS_DENTES.find((d) => chaveDaEstrutura(nomeSugerido('dente', d)) === chaveDaEstrutura(nome)) ?? null
  const listadas = segs.filter((s) => s.id !== POR_CRIAR)
  /** a troca de nome ficou em duvida, e a estrutura com o nome antigo nao esta mais no exame */
  const trocaSemLinha = renomeando?.erro && renomeando.duvida && !renomeando.salvando && conhecido && typeof renomeando.qual === 'string' && !gruposTc.some((g) => g.chave === renomeando.qual) ? renomeando : null
  /** a que "+ Criar" encontraria pronta no exame */
  const jaExiste = planoTc ? gruposTc.find((g) => g.chave === chaveDaEstrutura(nomeParaCriar())) : undefined

  // ----- PRECISÃO POR DENSIDADE (HU) — só na tomografia e no plano Workstation
  const mostraLimiar = !!planoTc && podeVolumetria && !!ativo
  // sincroniza os campos com o limiar já salvo da estrutura ativa (qualquer corte dela)
  useEffect(() => {
    if (!mostraLimiar || !ativo) return
    const linha = todasTc.find((s) => s.nome === ativo.nome && (typeof s.limiar_min === 'number' || typeof s.limiar_max === 'number'))
    setLimMin(typeof linha?.limiar_min === 'number' ? String(linha.limiar_min) : '')
    setLimMax(typeof linha?.limiar_max === 'number' ? String(linha.limiar_max) : '')
    setVolInfo(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo?.nome, mostraLimiar])

  async function aplicarLimiar(semFiltro: boolean) {
    if (!ativo) return
    const nome = ativo.nome
    const lmin = limMin.trim() === '' ? null : Number(limMin)
    const lmax = limMax.trim() === '' ? null : Number(limMax)
    if (!semFiltro) {
      if (lmin === null || lmax === null || Number.isNaN(lmin) || Number.isNaN(lmax)) {
        setAviso(t('limiar.faltaFaixa'))
        return
      }
      if (lmin > lmax) {
        setAviso(t('limiar.minMaior'))
        return
      }
    }
    setAplicandoLimiar(true)
    setVolCarregando(true)
    setAviso('')
    setErro('')
    try {
      const { itens, volume } = await aplicarFaixaNaEstrutura(curationId, nome, semFiltro ? null : { min: lmin as number, max: lmax as number }, pessoal)
      itens.forEach(anotarVersao)
      // o servidor junta nomes que so mudam em maiusculas: vale a lista dele
      const mudaram = new Set(itens.map((i) => i.id))
      const patch = (lista: Segmentacao[]) =>
        lista.map((s) => (mudaram.has(s.id) ? { ...s, limiar_min: semFiltro ? null : lmin, limiar_max: semFiltro ? null : lmax } : s))
      setTodasTc(patch)
      setSegs(patch)
      if (semFiltro) {
        setLimMin('')
        setLimMax('')
      }
      setVolInfo(volume)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setAplicandoLimiar(false)
      setVolCarregando(false)
    }
  }
  const usaPincel = ferramenta === 'pincel' || ferramenta === 'inteligente'
  const FERRAMENTAS: { id: Ferramenta; icone: string; tecla: string }[] = [
    { id: 'pontos', icone: '⦿', tecla: 'P' },
    { id: 'inteligente', icone: '✦', tecla: 'S' },
    { id: 'pincel', icone: '🖌', tecla: 'B' },
    { id: 'varinha', icone: '🪄', tecla: 'W' },
    { id: 'laco', icone: '➰', tecla: 'L' },
    // precisão (Workstation): segmentação assistida por sementes
    ...(podeVolumetria ? [{ id: 'sementes' as const, icone: '🌱', tecla: 'G' }] : []),
    ...(quadro?.dente ? [{ id: 'dente' as const, icone: '🦷', tecla: 'N' }] : []),
  ]
  const chip = (ligado: boolean) =>
    `rounded-lg border px-2 py-1 text-xs font-semibold transition ${
      ligado
        ? 'border-brand bg-brand/15 text-brand-700 dark:border-brand-300 dark:text-brand-50'
        : 'border-base-border text-slate-600 hover:border-brand-hover dark:text-slate-300'
    }`
  const pixels = ativo ? contar(mascaras.current.get(ativo.id) ?? new Uint8Array()) : 0

  /** a tinta de cada estrutura neste corte: a secao que veio do servidor e o que foi desenhado aqui */
  const tintas: { chave: string; url?: string; previa?: Segmentacao; folhas: Segmentacao[] }[] = []
  const tintaDe = (chave: string) => {
    let g = tintas.find((x) => x.chave === chave)
    if (!g) tintas.push(g = { chave, folhas: [] })
    return g
  }
  if (quadro) for (const [chave, u] of Object.entries(secoes)) if (!ocultas.includes(chave) && gruposTc.some((g) => g.chave === chave)) tintaDe(chave).url = u
  if (!quadro && mostrarReslice) for (const { chave, url } of resliceUrls) if (!segs.some((s) => oculta(s) && chaveDaEstrutura(s.nome) === chave)) tintaDe(chave).url = url
  const daLista = quadro && comum && planoTc && corteNum !== undefined && carregando && listaEmDia ? tintaConhecida(comum, todasTc, planoTc, corteNum) : null
  if (!soBorda) for (const [chave, s] of daLista ?? []) {
    if (!oculta(s)) tintaDe(chave).previa = s
  }
  // a ordem nao pode depender de quando cada secao chega: embaixo, as que so tem secao; por cima, as deste corte
  tintas.sort((a, b) => a.chave.localeCompare(b.chave))
  for (const s of segs) {
    const g = tintaDe(planoTc ? chaveDaEstrutura(s.nome) : String(s.id)) // na radiografia ha nomes repetidos
    if (g.folhas.length === 0) tintas.push(...tintas.splice(tintas.indexOf(g), 1))
    g.folhas.push(s)
  }
  /** a espera pela pintura, sem nenhuma tinta a vista: a pessoa pode achar que o corte nao esta pintado */
  const comTinta = (g: (typeof tintas)[number]) => (!!g.previa && !!comum?.mascaras.aberta(g.previa.mascara)) || g.folhas.some((s) => mascaras.current.get(s.id)?.includes(1))
  /** a secao de outra estrutura, que pode estar vazia, nao diz que a tinta desta chegou (RDX-231) */
  const faltaTintaDe = (g: (typeof gruposTc)[number]) => !(g.chave in secoes) && !tintas.some((x) => x.chave === g.chave && comTinta(x))
    && ((carregando && (!listaEmDia || daLista?.has(g.chave))) || (buscandoSecoes && corteTc !== undefined && dependeDaSecao(g, todasTc, corteTc.plano, corteTc.corte)))
  const comPintura = gruposTc.filter((g) => g.cortes > 0 && !ocultas.includes(g.chave))
  const semTintaAinda = !!quadro && !erroImagem && (carregando || buscandoSecoes) && comPintura.length > 0
    && (!tintas.some((g) => g.url || comTinta(g)) || comPintura.some(faltaTintaDe))
  const imagem = (
      <div
        ref={areaRef}
        className={quadro ? `absolute inset-0 overflow-hidden ${medindo ? 'pointer-events-none' : ''}` : 'relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-lg border border-base-border bg-black'}
        onContextMenu={(e) => e.preventDefault()}
      >
        {quadro && !quadro.trocando && <AvisoDaTinta falta={semTintaAinda} desde={quadro.semTintaDesde} texto={t('carregandoTinta')} />}
        {erroImagem ? (
          <p className="p-4 text-xs text-slate-400">{t('semImagem')}</p>
        ) : quadro && !caixaNoQuadro ? null : (!src && !quadro) || !tela || !tam ? (
          <div className={quadro ? '' : 'h-full w-full animate-pulse'} />
        ) : (
          <div
            ref={caixaRef}
            className="absolute origin-top-left"
            data-camada-pintura={quadro ? planoTc : undefined}
            style={caixaNoQuadro ? { ...caixaNoQuadro, pointerEvents: 'none' } : {
              left: base.x,
              top: base.y,
              width: tela.largura,
              height: tela.altura,
              transform: `translate(${desloc.x}px, ${desloc.y}px) scale(${zoom})`,
            }}
          >
            {!quadro && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt={t('altImagem')}
                className="absolute inset-0 h-full w-full select-none"
                style={{ imageRendering: zoom >= 3 ? 'pixelated' : 'auto', filter: filtroImagem || undefined }}
                draggable={false}
              />
            )}
            {/* RDX-174: a secao que vem do servidor e o desenho deste corte se cobrem. As duas sao opacas, e a
                transparencia e uma so, das duas juntas: senao elas se somam, e a pintura escurece. E uma por
                estrutura: assim duas sobrepostas continuam a vista */}
            <div data-tinta="" className="pointer-events-none absolute inset-0" style={{ visibility: escondendo ? 'hidden' : undefined }}>
              {tintas.map((g) => (
                <div key={g.chave} data-tinta-de={g.chave} className="absolute inset-0" style={{ opacity: soBorda ? 1 : opacidade }}>
                  {g.url && <SecaoPintada key={quadro ? 'secao' : g.url} chave={g.chave} url={g.url} tirados={tirados[g.chave]} contorno={soBorda} nitida={(quadro ? porPonto : zoom) >= 3} />}
                  {!g.url && g.previa && !soBorda && comum && <PreviaDaTinta chave={g.chave} pintura={g.previa} abertas={comum.mascaras} nitida={porPonto >= 3} aoAbrir={redesenhar} />}
                  {g.folhas.map((s) => (
                    <canvas
                      key={s.id}
                      ref={(el) => ligarFolha(s.id, el)}
                      width={w}
                      height={h}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                      style={{ opacity: oculta(s) ? 0 : 1, imageRendering: (quadro ? porPonto : zoom) >= 3 ? 'pixelated' : 'auto' }}
                    />
                  ))}
                </div>
              ))}
            </div>
            {corteTc && !escondendo && quadro?.sementes3d?.camada({ plano: corteTc.plano, corte: corteTc.corte, largura: w, altura: h, porPonto, comPontos: em3d && ferramenta === 'sementes' })}
            {corteTc && !escondendo && ferramenta === 'dente' && quadro?.dente?.camada({ plano: corteTc.plano, corte: corteTc.corte, largura: w, altura: h, porPonto })}
            {corteTc && (linhaNova || escudo.escudo || desenhoDe(escudo.naoSalva, corteTc.plano)) && (
              <ContornoDoEscudo escudo={alcas.escudo} desenho={linhaNova} naoSalva={desenhoDe(escudo.naoSalva, corteTc.plano)} plano={corteTc.plano} corte={corteTc.corte} largura={w} altura={h} porPonto={porPonto} />
            )}
            {ferramenta === 'pontos' && pontos.length > 0 && tela && (
              <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
                {pontos.length >= 3 && (
                  <polygon
                    points={contornoDosPontos(pontos).map((q) => `${q.x},${q.y}`).join(' ')}
                    fill={preenchido ? 'none' : `${ativo?.cor ?? '#ffffff'}26`}
                    stroke={ativo?.cor ?? '#ffffff'}
                    strokeWidth={1.25}
                    strokeDasharray="5 4"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {pontos.map((q, i) => (
                  <circle
                    key={i}
                    cx={q.x}
                    cy={q.y}
                    r={5 / porPonto}
                    fill={ativo?.cor ?? '#ffffff'}
                    stroke="#0b1220"
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            )}
            {laco && (
              <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
                <polyline
                  points={laco.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill={apagar ? 'rgba(255,255,255,0.15)' : `${ativo?.cor ?? '#ffffff'}40`}
                  stroke={apagar ? '#ffffff' : ativo?.cor ?? '#ffffff'}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            )}
            {ferramenta === 'sementes' && !no3d && sementes.length > 0 && tela && (
              <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
                {sementes.map((s, i) => (
                  <circle
                    key={i}
                    cx={s.x}
                    cy={s.y}
                    r={5 / porPonto}
                    fill={s.dentro ? '#22c55e' : '#ef4444'}
                    stroke="#0b1220"
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
            )}
          </div>
        )}
        {/* camada que recebe o mouse (fora do zoom: cobre a area toda) */}
        {src && tela && (
          <div
            data-pintura={planoTc ?? ''}
            className="absolute inset-0 touch-none"
            style={{
              cursor: medindo && quadro ? undefined : arrasto.current ? 'grabbing' : espaco.current || moverRef.current ? 'grab' : escudo.desenhando ? 'crosshair' : !ativo ? 'not-allowed' : usaPincel ? 'none' : 'crosshair',
            }}
            onPointerDown={aoPressionar}
            onPointerMove={aoMover}
            onPointerUp={() => aoSoltar()}
            onPointerCancel={() => aoSoltar(true)}
            onPointerEnter={() => (dentro.current = true)}
            onPointerLeave={() => {
              dentro.current = false
              setCursor(null)
            }}
            // arrastar a imagem enquanto mede nao marca ponto
            onClickCapture={(ev) => { if (espaco.current || moverRef.current) ev.stopPropagation() }}
          >
            {sobreposicao && (
              <div
                className="pointer-events-none absolute origin-top-left"
                style={{ left: base.x, top: base.y, width: tela.largura, height: tela.altura, transform: `translate(${desloc.x}px, ${desloc.y}px) scale(${zoom})` }}
              >
                {sobreposicao}
              </div>
            )}
          </div>
        )}
        {alcas.alcas}
        {/* contorno do pincel (tamanho em pixels da tela) */}
        {ativo && cursor && usaPincel && !medindo && !escudo.desenhando && !arrasto.current && (
          <div
            className="pointer-events-none absolute rounded-full"
            style={{
              left: cursor.x - tamanho / 2,
              top: cursor.y - tamanho / 2,
              width: tamanho,
              height: tamanho,
              border: `1.5px ${apagar ? 'dashed #ffffff' : `solid ${ativo.cor}`}`,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.55)',
            }}
          >
            {ferramenta === 'inteligente' && <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />}
          </div>
        )}
        {/* barra do zoom */}
        {src && tela && !zoomNaBarra && !quadro && (
          <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full border border-white/15 bg-black/60 px-1.5 py-0.5 text-[11px] text-white backdrop-blur">
            <button type="button" onClick={() => aplicarZoom(zoom / 1.25)} className="px-1 hover:text-brand-hover" aria-label={t('zoomMenos')}>
              −
            </button>
            <button type="button" onClick={() => aplicarZoom(1)} className="min-w-10 tabular-nums hover:text-brand-hover" title={t('zoomAjustar')}>
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" onClick={() => aplicarZoom(zoom * 1.25)} className="px-1 hover:text-brand-hover" aria-label={t('zoomMais')}>
              +
            </button>
          </div>
        )}
        {carregando && !criando && src && !quadro && (
          <p className={`pointer-events-none absolute inset-x-0 ${lugarDoAviso} z-10 mx-auto w-fit rounded-full bg-black/70 px-3 py-1 text-xs text-white`}>
            {t('carregando')}
          </p>
        )}
        {criando && !quadro && (
          <p role="status" className={`pointer-events-none absolute inset-x-0 ${lugarDoAviso} z-10 mx-auto w-fit rounded-full bg-sky-700 px-3 py-1 text-xs font-semibold text-white`}>
            {t('criandoEstrutura')}
          </p>
        )}
        {crescendo && (
          <div role="status" className={`absolute inset-x-0 ${lugarDoAviso} z-10 mx-auto flex w-fit items-center gap-2 rounded-full bg-sky-700 px-3 py-1 text-xs font-semibold text-white`}>
            {t('sementes.processando')}
            <button type="button" onClick={() => cancelarSementes.current?.()} className="underline">{t('sementes.cancelar')}</button>
          </div>
        )}
        {salvamento && noComando && (
          <div role="group" aria-label={t('salvamento.titulo')} aria-live="polite" className={`absolute ${quadro ? 'bottom-2 left-2' : 'right-2 top-2'} z-10 flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${COR_DO_SALVAMENTO[salvamento]}`}>
            <span>
              {salvamento === 'salvo' ? t('salvamento.salvoAs', { hora: (lote ? new Date(lote.em) : salvoEm) ?? new Date() })
                : t(salvamento === 'erro' && (criacaoFalhou ? criacaoFalhou === 'insistindo' : vaiTentarSozinho(doExame)) ? 'salvamento.insistindo' : `salvamento.${salvamento}`)}
            </span>
            {/* a falha do lote tem os proprios botoes, no painel */}
            {estadoDosTracos === 'erro' && <button type="button" onClick={() => void tentarDeNovo(true)} className="underline">{t('pendente.tentar')}</button>}
          </div>
        )}
        {!ativo && !carregando && recusada === null && !criando && src && noComando && !medindo && (
          <p className={`pointer-events-none absolute inset-x-0 ${lugarDoAviso} mx-auto w-fit rounded-full bg-black/70 px-3 py-1 text-xs text-white`}>
            {t((quadro ? gruposTc : segs).length > 0 ? 'escolhaParaPintar' : 'crieParaPintar')}
          </p>
        )}
        {aviso && (
          <p role="status" className={`pointer-events-none absolute inset-x-0 ${lugarDoAviso} mx-auto w-fit max-w-[80%] rounded-full bg-amber-500/90 px-3 py-1 text-xs font-semibold text-black`}>
            {aviso}
          </p>
        )}
      </div>
  )
  const controles = (
      <div className={`${quadro ? 'w-full' : 'w-72 overflow-y-auto pr-1'} flex shrink-0 flex-col gap-3 text-xs [&>*]:shrink-0`} onPointerUp={(ev) => devolverSetas(ev.target)}>{/* sem encolher: em janela baixa a ajuda cobria a lista (RDX-063) */}
        {/* RDX-060: sao duas areas de pintura, e cada tela so mostra a sua */}
        <section className="space-y-1" aria-label={t('area.titulo')}>
          <p className="text-slate-500">
            <strong className="font-semibold text-ink">{orthancReferenceId === undefined ? t('area.fichaNumero', { numero: String(curationId) }) : t('area.fichaEImagem', { numero: String(curationId), imagem: String(orthancReferenceId) })}</strong>{' '}
            {t(pessoal ? 'area.naPessoal' : 'area.naFicha')}
          </p>
          <div aria-live="polite">
            {naOutraArea > 0 && (
              <p role="note" className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-sky-800 dark:text-sky-200">
                {t(pessoal ? 'area.temNaFicha' : 'area.temNaPessoal', { n: naOutraArea })}
              </p>
            )}
          </div>
        </section>

        {nasceNoTraco && (
          <p aria-live="polite" className="flex items-center gap-1.5 font-semibold text-ink" data-estrutura-ativa>
            {escolhida && <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: escolhida.cor }} />}
            {escolhida ? t('quadros.pintando', { nome: escolhida.nome }) : t(gruposTc.length > 0 ? 'escolhaParaPintar' : 'crieParaPintar')}
          </p>
        )}
        <section className="space-y-1.5">
          <h3 className="font-semibold text-ink">{t('novaEstrutura')}</h3>
          <div className="flex gap-1.5">
            <select
              aria-label={t('tipo')}
              value={tipoNovo}
              onChange={(e) => setTipoNovo(e.target.value as TipoEstrutura)}
              className="min-w-0 flex-1 rounded-lg border border-base-border bg-base-surface px-2 py-1 text-ink"
            >
              {TIPOS_ESTRUTURA.map((tp) => (
                <option key={tp} value={tp}>
                  {t(`tipos.${tp}`)}
                </option>
              ))}
            </select>
            <select
              aria-label={t('dente')}
              value={denteNovo}
              onChange={(e) => setDenteNovo(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-20 rounded-lg border border-base-border bg-base-surface px-2 py-1 text-ink"
            >
              <option value="">{t('semDente')}</option>
              {dentesOrdenados.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <input
            value={nomeNovo}
            onChange={(e) => setNomeNovo(e.target.value)}
            maxLength={TAMANHO_DO_NOME}
            placeholder={t('nome.opcional')}
            aria-label={t('nome.opcional')}
            className="w-full rounded-lg border border-base-border bg-base-surface px-2 py-1 text-ink"
          />
          {nomeNovo.trim() && <p className="text-[11px] leading-snug text-slate-500">{t('nome.semPaciente')}</p>}
          <button
            type="button"
            onClick={() => criar()}
            disabled={criando || carregando || !tam || !conhecido || recusada !== null || mudandoInteira}
            className="w-full rounded-lg bg-brand px-3 py-1.5 font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
          >
            {jaExiste ? t('continuar', { nome: jaExiste.nome }) : `+ ${t('criar', { nome: nomeParaCriar() })}`}
          </button>
          <div aria-live="polite" className="text-[11px] leading-snug">
            {!conhecido ? <p className="text-slate-500">{t(carregando ? 'carregandoLista' : 'naoCarregou')}</p>
              : jaExiste && <p className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-sky-800 dark:text-sky-200">{t('jaExiste', { nome: jaExiste.nome, total: jaExiste.cortes })}</p>}
          </div>
        </section>

        <section className="space-y-1.5">
          <h3 className="font-semibold text-ink">{t('ferramentas')}</h3>
          <div className="@container grid grid-cols-2 gap-1.5">
            {FERRAMENTAS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => escolher(f.id)}
                className={`${chip(ferramenta === f.id && !(quadro && medindo))} flex items-center gap-1 !px-1.5 text-left`}
                title={t(`dica.${f.id}`)}
                aria-pressed={ferramenta === f.id && !(quadro && medindo)}
              >
                <span aria-hidden="true">{f.icone}</span>
                <span className="flex-1 wrap-normal">{t(`ferramenta.${f.id}`)}</span>
                {/* no painel do celular nao cabe, e la nao ha teclado */}
                <kbd className="rounded border border-current/30 px-0.5 text-[9px] opacity-70 @max-[13rem]:hidden">{f.tecla}</kbd>
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={alternarApagar}
              className={`${chip(apagar)} flex-1 ${apagar ? '!border-red-500 !bg-red-500/15 !text-red-700 dark:!text-red-200' : ''}`}
              aria-pressed={apagar}
              title={t('dica.apagar')}
            >
              ⌫ {apagar ? t('modoApagando') : t('modoPintando')} <kbd className="ml-1 text-[9px] opacity-70">E</kbd>
            </button>
            <button type="button" className={chip(false)} onClick={() => desfazerAcao()} title={t('desfazerDica')} aria-label={t('desfazerDica')}>
              ↶
            </button>
            <button type="button" className={chip(false)} onClick={() => voltar(ativoId, 'refazer')} title={t('refazerDica')} aria-label={t('refazerDica')}>
              ↷
            </button>
          </div>
          <p className="text-[11px] leading-snug text-slate-500">{t(`dica.${ferramenta}`)}</p>
          {ferramenta === 'pontos' && (
            <div className="space-y-1.5 rounded-lg border border-brand/40 bg-brand/5 p-2">
              <p className="text-ink">{t('pontosContagem', { total: pontos.length })}</p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => preencherPontos()}
                  disabled={pontos.length < 3 || !ativo}
                  className="flex-1 rounded-lg bg-brand px-2 py-1.5 font-semibold text-white hover:bg-brand-hover disabled:opacity-40"
                >
                  {preenchido ? t('pontosRefazer') : t('pontosPreencher')} <kbd className="ml-1 text-[9px] opacity-80">Enter</kbd>
                </button>
                <button type="button" onClick={concluirPontos} disabled={!pontos.length} className={`${chip(false)} disabled:opacity-40`} title={t('pontosConcluirDica')}>
                  {preenchido ? t('pontosConcluir') : t('pontosLimpar')}
                </button>
              </div>
              {/* apagar tira tudo o que esta dentro: o ajuste deixava sobras do que se quis tirar */}
              {!apagar && <label className="flex items-start gap-1.5 text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={ajustarDensidade} onChange={(e) => setAjustarDensidade(e.target.checked)} className="mt-0.5 accent-brand" />
                <span>{t('pontosAjustar')}</span>
              </label>}
            </div>
          )}
          {quadro?.sementes3d && (ferramenta === 'sementes' || quadro.sementes3d.temPrevia) && (
            <div className="space-y-1.5 rounded-lg border border-brand/40 bg-brand/5 p-2">
              {!quadro.sementes3d.temPrevia && (
                <div role="group" aria-label={t('sementes3d.onde')} className="flex gap-1.5">
                  {[true, false].map((volume) => (
                    <button key={String(volume)} type="button" aria-pressed={em3d === volume} onClick={() => setEm3d(volume)} className={`${chip(em3d === volume)} flex-1`}>
                      {t(volume ? 'sementes3d.noVolume' : 'sementes3d.noCorte')}
                    </button>
                  ))}
                </div>
              )}
              {(em3d || quadro.sementes3d.temPrevia) && quadro.sementes3d.controles}
            </div>
          )}
          {ferramenta === 'dente' && quadro?.dente && <div className="space-y-1.5 rounded-lg border border-brand/40 bg-brand/5 p-2">{quadro.dente.controles}</div>}
          {quadro?.sementes3d?.resultado}
          {quadro?.dente?.resultado}
          {ferramenta === 'sementes' && !no3d && (
            <div className="space-y-1.5 rounded-lg border border-brand/40 bg-brand/5 p-2">
              <div className="flex gap-1.5">
                <button type="button" aria-pressed={semDentro} onClick={() => setSemDentro(true)}
                  className={`flex-1 rounded-lg border px-2 py-1 text-xs font-semibold ${semDentro ? 'border-green-500 bg-green-500/15 text-green-700 dark:text-green-200' : 'border-base-border text-ink-2'}`}>
                  ● {t('sementes.dentro')}
                </button>
                <button type="button" aria-pressed={!semDentro} onClick={() => setSemDentro(false)}
                  className={`flex-1 rounded-lg border px-2 py-1 text-xs font-semibold ${!semDentro ? 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-200' : 'border-base-border text-ink-2'}`}>
                  ● {t('sementes.fora')}
                </button>
              </div>
              <p className="text-ink">{t('sementes.contagem', { total: sementes.length })}</p>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => void crescerSementes()} disabled={crescendo || !ativo || !sementes.some((s) => s.dentro)}
                  className="flex-1 rounded-lg bg-brand px-2 py-1.5 font-semibold text-white hover:bg-brand-hover disabled:opacity-40">
                  {t('sementes.crescer')} <kbd className="ml-1 text-[9px] opacity-80">G</kbd>
                </button>
                <button type="button" onClick={() => setSementes([])} disabled={crescendo || !sementes.length} className={`${chip(false)} disabled:opacity-40`}>
                  {t('sementes.limpar')}
                </button>
              </div>
            </div>
          )}
          {/* P2-08 (22/12/2026): leva a estrutura ativa aos cortes vizinhos, com
              qualquer ferramenta de pintura (RDX-087) */}
          {planoTc && !no3d && (
            <button
              type="button"
              onClick={() => void propagarVizinhos(2)}
              // N2-05: clicável mesmo sem estrutura ativa, para o clique
              // poder explicar (propagarVizinhos avisa 'faltaEstrutura').
              disabled={propagando || crescendo || quadro?.sementes3d?.gravando}
              title={t('propagar.dica')}
              className={`${chip(false)} w-full disabled:opacity-40`}
            >
              {propagando ? t('propagar.propagando') : t('propagar.botao')}
            </button>
          )}
          {usaPincel && (
            <label className="block text-slate-500">
              {t('tamanho', { px: tamanho })}
              <input type="range" min={2} max={150} value={tamanho} onChange={(e) => setTamanho(Number(e.target.value))} className="w-full accent-brand" />
            </label>
          )}
          {(ferramenta === 'inteligente' || ferramenta === 'varinha') && (
            <label className="block text-slate-500">
              {t('tolerancia', { valor: tolerancia })}
              <input type="range" min={2} max={120} value={tolerancia} onChange={(e) => setTolerancia(Number(e.target.value))} className="w-full accent-brand" />
            </label>
          )}
          <div className="flex gap-1.5">
            <button type="button" className={`${chip(false)} flex-1`} onClick={() => operacao('buracos')} disabled={!ativo} title={t('dica.buracos')}>
              {t('preencherBuracos')}
            </button>
            <button type="button" className={`${chip(false)} flex-1`} onClick={() => operacao('suavizar')} disabled={!ativo} title={t('dica.suavizar')}>
              {t('suavizar')}
            </button>
          </div>
        </section>

        {planoTc && nomeEmUso !== null && tam && (
          <PainelDaLinhaEscudo
            key={chaveDaEstrutura(nomeEmUso)}
            linha={escudo}
            nome={nomeEmUso}
            nomeDoPlano={(p) => t(`denteRapido.plano.${quadro?.mostra?.[p] ?? p}`)}
            corteAxial={planoTc === 'axial' ? corteNum ?? null : null}
            parado={carregando || telaOcupada}
            semDesenhar={telaOcupada}
            aoDesenhar={() => { const ligar = !escudo.desenhando; aoEscolherFerramenta?.(); escudo.setDesenhando(ligar) }}
            aoContornar={() => escudo.emVoltaDaPintura(ativo ? mascaras.current.get(ativo.id) : undefined)}
          />
        )}

        <section className="space-y-1.5">
          <h3 className="font-semibold text-ink">{t('visualizacao')}</h3>
          <div className="flex gap-1.5">
            <button type="button" className={`${chip(!contorno)} flex-1`} onClick={() => setContorno(false)}>
              {t('preenchido')}
            </button>
            <button type="button" className={`${chip(contorno)} flex-1`} onClick={() => setContorno(true)}>
              {t('contorno')} <kbd className="ml-1 text-[9px] opacity-70">C</kbd>
            </button>
          </div>
          {!contorno && (
            <label className="block text-slate-500">
              {t('transparencia', { pct: Math.round(opacidade * 100) })}
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(opacidade * 100)}
                onChange={(e) => { setOpacidade(Number(e.target.value) / 100); guardarOpacidade(Number(e.target.value)) }}
                className="w-full accent-brand"
              />
            </label>
          )}
          <p className="text-[11px] leading-snug text-slate-500">{t('segurarEsconde')} <kbd className="font-semibold text-ink">H</kbd></p>
          {/* BRILHO/CONTRASTE da imagem de fundo (21/12/2026): só a imagem muda,
              para enxergar melhor a borda; a pintura fica igual. */}
          {aoMudarFundo && (
            <div className="space-y-1.5">
              <label className="block text-slate-500">
                {t('fundo.brilho', { pct: Math.round((fundoBrilho ?? 1) * 100) })}
                <input
                  type="range" min={20} max={400} value={Math.round((fundoBrilho ?? 1) * 100)}
                  onChange={(e) => aoMudarFundo('brilho', Number(e.target.value) / 100)}
                  className="w-full accent-brand"
                />
              </label>
              <label className="block text-slate-500">
                {t('fundo.contraste', { pct: Math.round((fundoContraste ?? 1) * 100) })}
                <input
                  type="range" min={20} max={400} value={Math.round((fundoContraste ?? 1) * 100)}
                  onChange={(e) => aoMudarFundo('contraste', Number(e.target.value) / 100)}
                  className="w-full accent-brand"
                />
              </label>
              <button
                type="button"
                className={`${chip(false)} w-full`}
                onClick={() => { aoMudarFundo('brilho', 1); aoMudarFundo('contraste', 1) }}
                disabled={(fundoBrilho ?? 1) === 1 && (fundoContraste ?? 1) === 1}
              >
                {t('fundo.restaurar')}
              </button>
            </div>
          )}
        </section>

        {planoTc && (gruposTc.length > 0 || soComLinha.length > 0 || conhecido) && (
          <section className="space-y-1" aria-label={t('tres.estruturasTc')}>
            <h3 className="font-semibold text-ink">{t('tres.estruturasTc')}</h3>
            {gruposTc.length > 0 && <p className="text-[11px] leading-snug text-slate-500">{t('tres.estruturasTcDica')}</p>}
            <ul className="space-y-1">
              {gruposTc.map((g) => {
                // nos quadros, escolher aqui vale para os tres planos
                const nesteCorte = quadro ? !!escolhida && chaveDaEstrutura(escolhida.nome) === g.chave : (nasceNoTraco && !!escolhida && chaveDaEstrutura(escolhida.nome) === g.chave) || segs.some((s) => chaveDaEstrutura(s.nome) === g.chave)
                if (renomeando?.qual === g.chave) return (
                  <li key={g.chave} className="rounded-lg border border-brand px-1.5 py-1">
                    <TrocarNome nome={g.nome} troca={renomeando} aoMudar={setRenomeando} aoSalvar={(novo) => renomear(g.nome, novo)} />
                  </li>
                )
                return (
                  <li key={g.chave} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-base-border px-1.5 py-1">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: g.cor }} aria-hidden="true" />
                    {/* RDX-170: em painel estreito, os botoes descem; o nome nao e cortado */}
                    <span className="min-w-0 grow shrink basis-40 leading-tight text-ink" title={g.nome}>
                      <span className="block break-words">{g.nome}</span>
                      <span className="block text-[11px] text-slate-500">{g.cortes ? t('tres.nCortes', { total: g.cortes }) : t('tres.vazia')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setRenomeando({ qual: g.chave, texto: g.nome, focar: true })}
                      disabled={mudandoInteira}
                      title={t('nome.trocar', { nome: g.nome })}
                      aria-label={t('nome.trocar', { nome: g.nome })}
                      className="text-slate-500 hover:text-ink disabled:opacity-40"
                    >
                      ✎
                    </button>
                    {!nesteCorte && (
                      <button
                        type="button"
                        onClick={() => criar({ nome: g.nome, dente: g.dente, cor: g.cor })}
                        disabled={criando || carregando || !tam || mudandoInteira}
                        className={`${chip(false)} !px-1.5 !py-0.5 disabled:opacity-40`}
                        title={t(quadro ? 'quadros.escolherDica' : 'tres.continuarDica', { nome: g.nome })}
                        aria-label={t(quadro ? 'quadros.escolherDica' : 'tres.continuarDica', { nome: g.nome })}
                      >
                        {t(quadro ? 'quadros.escolher' : 'tres.continuar')}
                      </button>
                    )}
                    {/* juntos: a lixeira nao cai sozinha noutra fila (RDX-171) */}
                    <span className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => (podeVolumetria ? setVer3d(g.nome) : avisarPlano('Workstation'))}
                        className={`rounded-lg bg-brand px-1.5 py-0.5 font-semibold text-white hover:bg-brand-hover ${podeVolumetria ? '' : BOTAO_APAGADO}`}
                        title={t('tres.abrirDica', { nome: g.nome })}
                        aria-label={t('tres.abrirDica', { nome: g.nome })}
                      >
                        3D
                      </button>
                      {/* PR 3 (curador): publicar a própria pintura pessoal no acervo oficial */}
                      {podePublicar && pessoal && (
                        <button
                          type="button"
                          onClick={() => void publicarNoAcervo(g.nome)}
                          disabled={publicando === g.nome}
                          className="rounded-lg bg-emerald-600 px-1.5 py-0.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                          title={t('tres.publicarDica', { nome: g.nome })}
                          aria-label={t('tres.publicar', { nome: g.nome })}
                        >
                          {publicando === g.nome ? t('tres.publicando') : t('tres.publicarBotao')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setInteira(inteira === g.chave ? null : g.chave); setRecadoInteira('') }}
                        disabled={mudandoInteira}
                        aria-expanded={inteira === g.chave}
                        title={t('inteira.apagar', { nome: g.nome })}
                        aria-label={t('inteira.apagar', { nome: g.nome })}
                        className="text-red-600 hover:text-red-500 disabled:opacity-50 dark:text-red-300"
                      >
                        🗑
                      </button>
                    </span>
                    {inteira === g.chave && (
                      <div role="group" aria-label={t('inteira.apagar', { nome: g.nome })} className="w-full space-y-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1.5 text-ink">
                        <p>{t('inteira.pergunta', { nome: g.nome, total: g.cortes })}</p>
                        {g.cortes === 0 && escudo.escudos.some((e) => chaveDaEstrutura(e.nome) === g.chave) && <p>{t('escudo.saiJunto')}</p>}
                        <div className="flex gap-2">
                          <button type="button" onClick={() => void apagarInteira(g)} disabled={mudandoInteira} className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white disabled:opacity-50">
                            {t('inteira.confirmar', { total: g.cortes })}
                          </button>
                          <button type="button" onClick={() => setInteira(null)} disabled={mudandoInteira} className="rounded px-2 py-0.5 hover:underline">{t('inteira.cancelar')}</button>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
              {soComLinha.map(({ nome, dente }) => {
                const emUso = !!escolhida && chaveDaEstrutura(escolhida.nome) === chaveDaEstrutura(nome)
                return (
                  <li key={chaveDaEstrutura(nome)} data-so-com-linha className="flex flex-wrap items-center gap-1.5 rounded-lg border border-dashed border-base-border px-1.5 py-1">
                    <span className="h-3 w-3 shrink-0 rounded-full border border-slate-500" style={emUso ? { background: escolhida.cor } : undefined} aria-hidden="true" />
                    <span className="min-w-0 grow shrink basis-40 leading-tight text-ink" title={nome}>
                      <span className="block break-words">{nome}</span>
                      <span className="block text-[11px] text-slate-500">{t('escudo.semTinta')}</span>
                    </span>
                    {!emUso && (
                      <button
                        type="button"
                        onClick={() => criar({ nome, dente: dente ?? denteDoNome(nome), cor: proximaCor(coresDoExame()) })}
                        disabled={criando || carregando || !tam || mudandoInteira}
                        className={`${chip(false)} !px-1.5 !py-0.5 disabled:opacity-40`}
                        title={t(quadro ? 'quadros.escolherDica' : 'tres.continuarDica', { nome })}
                        aria-label={t(quadro ? 'quadros.escolherDica' : 'tres.continuarDica', { nome })}
                      >
                        {t(quadro ? 'quadros.escolher' : 'tres.continuar')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLinhaPorApagar(linhaPorApagar === nome ? null : nome)}
                      disabled={mudandoInteira}
                      aria-expanded={linhaPorApagar === nome}
                      title={t('escudo.apagarDe', { nome })}
                      aria-label={t('escudo.apagarDe', { nome })}
                      className="text-red-600 hover:text-red-500 disabled:opacity-50 dark:text-red-300"
                    >
                      🗑
                    </button>
                    {linhaPorApagar === nome && (
                      <div role="group" aria-label={t('escudo.apagarDe', { nome })} className="flex w-full flex-wrap gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1.5 text-ink">
                        <button type="button" onClick={() => { setLinhaPorApagar(null); void escudo.apagar(nome) }} disabled={mudandoInteira} className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white disabled:opacity-50">{t('escudo.confirmarApagar')}</button>
                        <button type="button" onClick={() => setLinhaPorApagar(null)} disabled={mudandoInteira} className="rounded px-2 py-0.5 hover:underline">{t('inteira.cancelar')}</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            {/* RDX-164: a lista relida ja nao tem a linha com o nome antigo, onde o aviso estava */}
            {trocaSemLinha?.duvida && (
              <div role="alert" className="flex items-start gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-ink">
                <p className="grow">{t(trocaSemLinha.duvida.podeTerValido && gruposTc.some((g) => g.chave === chaveDaEstrutura(trocaSemLinha.texto)) ? 'nome.valeu' : 'nome.sumiu', { de: trocaSemLinha.duvida.de, nome: trocaSemLinha.texto })}</p>
                <button type="button" onClick={() => setRenomeando(null)} aria-label={fecharAviso} title={fecharAviso} className="px-1 text-slate-500 hover:text-ink">✕</button>
              </div>
            )}
            <p aria-live="polite" className="text-emerald-700 dark:text-emerald-200">{mudandoInteira ? esperaInteira : recadoInteira}</p>
            <EstruturasApagadas curationId={curationId} pessoal={pessoal} {...verApagadas} ocupado={mudandoInteira}
              aoAbrir={(aberta) => setVerApagadas((v) => ({ ...v, aberta }))} aoRecuperar={(g) => void recuperarInteira(g)} />
          </section>
        )}

        {mostraLimiar && ativo && (
          <section className="space-y-1.5 rounded-lg border border-base-border p-2" aria-label={t('limiar.titulo')}>
            <h3 className="font-semibold text-ink">{t('limiar.titulo')}</h3>
            <p className="text-[11px] leading-snug text-slate-500">{t('limiar.dica', { nome: ativo.nome })}</p>
            <div className="flex items-end gap-1.5">
              <label className="flex-1 text-[11px] text-slate-500">
                {t('limiar.min')}
                <input
                  type="number"
                  value={limMin}
                  onChange={(e) => setLimMin(e.target.value)}
                  placeholder="HU"
                  className="mt-0.5 w-full rounded-md border border-base-border bg-base-surface px-1.5 py-1 text-ink"
                />
              </label>
              <label className="flex-1 text-[11px] text-slate-500">
                {t('limiar.max')}
                <input
                  type="number"
                  value={limMax}
                  onChange={(e) => setLimMax(e.target.value)}
                  placeholder="HU"
                  className="mt-0.5 w-full rounded-md border border-base-border bg-base-surface px-1.5 py-1 text-ink"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(false)} onClick={() => { setLimMin('300'); setLimMax('3071') }} title={t('limiar.ossoDica')}>
                {t('limiar.osso')}
              </button>
              <button
                type="button"
                className="flex-1 rounded-lg bg-brand px-2 py-1 font-semibold text-white hover:bg-brand-hover disabled:opacity-40"
                onClick={() => void aplicarLimiar(false)}
                disabled={aplicandoLimiar}
              >
                {aplicandoLimiar ? t('limiar.aplicando') : t('limiar.aplicar')}
              </button>
              <button type="button" className={`${chip(false)} disabled:opacity-40`} onClick={() => void aplicarLimiar(true)} disabled={aplicandoLimiar} title={t('limiar.semFiltroDica')}>
                {t('limiar.semFiltro')}
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-500">{t('limiar.volume')}</span>
              <span className="font-semibold text-ink">
                {volCarregando ? t('limiar.calculando') : volInfo ? comEscala(t('limiar.cm3', { cm3: volInfo.volume_cm3 }), volInfo.calibrado) : '—'}
              </span>
            </div>
            {/* P1-03 (22/12/2026): avisa quando há vãos grandes entre cortes
                pintados (volume subestimado) — vem do servidor. */}
            {volInfo?.aviso && (
              <p className="rounded-md bg-amber-500/15 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300" role="status">
                {volInfo.aviso}
              </p>
            )}
          </section>
        )}

        <section className="min-h-0 space-y-1">
          <h3 className="font-semibold text-ink">{t(quadro ? 'quadros.nesteCorte' : 'estruturas', { total: listadas.length })}</h3>
          {carregando ? (
            <p className="text-slate-500">{t('carregando')}</p>
          ) : listadas.length === 0 ? (
            <p className="text-slate-500">{t(recusada === null ? 'nenhuma' : 'naoCarregou')}</p>
          ) : (
            <ul className="space-y-1">
              {listadas.map((s, i) => renomeando?.qual === s.id ? (
                <li key={s.id} className="rounded-lg border border-brand px-1.5 py-1">
                  <TrocarNome nome={s.nome} troca={renomeando} aoMudar={setRenomeando} aoSalvar={(novo) => renomear(s.nome, novo, s.id)} />
                </li>
              ) : (
                <li
                  key={s.id}
                  className={`flex flex-wrap items-center gap-1.5 rounded-lg border px-1.5 py-1 ${
                    s.id === ativoId ? 'border-brand bg-brand/10' : 'border-base-border'
                  }`}
                >
                  <input
                    type="color"
                    value={s.cor}
                    onChange={(e) => setSegs((lista) => lista.map((x) => (x.id === s.id ? { ...x, cor: e.target.value } : x)))}
                    onBlur={(e) => mudarCor(s.id, e.target.value)}
                    aria-label={t('cor')}
                    className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <button type="button" onClick={() => selecionar(s)} className="min-w-0 grow shrink basis-28 break-words text-left leading-tight text-ink" title={t('selecionar')}>
                    {i < 9 && <kbd className="mr-1 text-[9px] text-slate-500">{i + 1}</kbd>}
                    {s.nome}
                  </button>
                  {!planoTc && (
                    <button
                      type="button"
                      onClick={() => setRenomeando({ qual: s.id, texto: s.nome, focar: true })}
                      disabled={mudandoInteira}
                      title={t('nome.trocar', { nome: s.nome })}
                      aria-label={t('nome.trocar', { nome: s.nome })}
                      className="text-slate-500 hover:text-ink disabled:opacity-40"
                    >
                      ✎
                    </button>
                  )}
                  <span className="w-3 text-center text-[10px] text-slate-500" aria-live="polite">
                    {SINAL_DO_ESTADO[estadoDaPintura({ ...dono.current, id: s.id }) ?? 'nenhum']}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOcultas((o) => (o.includes(chaveDeOcultar(s)) ? o.filter((x) => x !== chaveDeOcultar(s)) : [...o, chaveDeOcultar(s)]))}
                    title={oculta(s) ? t('mostrar') : t('esconder')}
                    aria-label={oculta(s) ? t('mostrar') : t('esconder')}
                    className="text-slate-500 hover:text-ink"
                  >
                    {oculta(s) ? '◌' : '◉'}
                  </button>
                  {confirmarApagar === s.id ? (
                    <button type="button" onClick={() => apagarEstrutura(s.id)} disabled={mudandoInteira} className="rounded bg-red-600 px-1.5 text-[10px] font-semibold text-white">
                      {t(planoTc ? 'confirmarApagarCorte' : 'confirmarApagar')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmarApagar(s.id)}
                      disabled={mudandoInteira}
                      title={t(planoTc ? 'apagarCorte' : 'apagar')}
                      aria-label={t(planoTc ? 'apagarCorte' : 'apagar')}
                      className="text-red-600 hover:text-red-500 dark:text-red-300"
                    >
                      🗑
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {ativo && <p className="text-[11px] text-slate-500">{t('pixelsPintados', { nome: ativo.nome, total: pixels.toLocaleString('pt-BR') })}</p>}
          {ativo && ativo.id !== POR_CRIAR && <VersoesDaPintura key={ativo.id} id={ativo.id} pessoal={pessoal} aoEscolher={(m) => void usarVersao(ativo.id, m)} />}
        </section>

        {conflitos.map((g) => (
          <div key={g.chave} role="group" aria-label={t('pendente.titulo')} className="space-y-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-amber-800 dark:text-amber-200">
            <p>{t('pendente.conflito', { nome: g.nome, quando: new Date(g.quando) })}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => void responderConflito(g, true)} className="rounded border border-amber-500/60 px-2 py-0.5 font-semibold hover:bg-amber-500/20">{t('pendente.usar')}</button>
              <button type="button" onClick={() => void responderConflito(g, false)} className="rounded px-2 py-0.5 hover:underline">{t('pendente.descartar')}</button>
            </div>
          </div>
        ))}
        {recusada !== null && (
          <div ref={recusadaRef} role="alert" className="space-y-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1.5 text-red-700 dark:text-red-200">
            <p>{recusada}</p>
            <p>{t('pendente.recusada')}</p>
            {/* nos quadros, os outros dois pediram a mesma lista e tambem podem ter sido recusados */}
            <button type="button" onClick={() => (quadro ? conferirExameDeNovo() : recarregar())} disabled={carregando} className="rounded border border-red-500/60 px-2 py-0.5 font-semibold hover:bg-red-500/20 disabled:opacity-50">
              {t(carregando ? 'carregando' : 'pendente.tentar')}
            </button>
          </div>
        )}
        {erro && (
          <p ref={erroRef} role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-red-700 dark:text-red-200">
            {erro}
          </p>
        )}
        <p className="text-[11px] leading-snug text-slate-500">{t(quadro ? 'quadros.ajuda' : 'ajuda')}</p>
      </div>
  )
  const avisosDaTela = (
    <>
      {recadoPublicar && <p role="status" className="px-2 py-1 text-[11px] text-emerald-200">{recadoPublicar}</p>}
      {ver3d && <Estrutura3d curationId={curationId} nome={ver3d} onFechar={() => setVer3d(null)} pessoal={pessoal} aoCalibrar={aoCalibrar} mudarTinta={(pedir) => mudarPelo3d(ver3d, pedir)} />}
      <BannerRecadoPlano recado={recadoPlano} aoFechar={limparRecadoPlano} />
    </>
  )
  if (quadro) return <>{imagem}{quadro.painel && createPortal(<>{controles}{avisosDaTela}</>, quadro.painel)}</>
  return (
    <div className="flex h-full min-h-0 gap-3">
      {/* imagem + pintura */}
      {imagem}
      {controles}
      {avisosDaTela}
    </div>
  )
}

const PintorSegmentacao = forwardRef(PintorSegmentacaoImpl)
export default PintorSegmentacao
