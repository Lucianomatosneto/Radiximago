'use client'

/**
 * VISUALIZADOR 2D NATIVO (13/12/2026) - Fatia 1.
 *
 * Mostra uma serie com o Cornerstone DENTRO da tela do Radix: janela (brilho/contraste),
 * zoom, mover, cortes (roda do mouse e barra), regua, angulo, giro e marcacoes.
 * E o unico visor de Curadoria, Segunda opiniao, Ver imagem e envios (RDX-312).
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { segurarMiniaturas } from '../../lib/filaDeMiniaturas'
import { carregarPilha2d, type InfoCalibracao2d } from '../../lib/estacao/pilha2d'
import { montarVisor2d, type Visor2d, type NomeFerramenta2d, type Medida2d } from '../../lib/estacao/motor2d'
import CamadaMarcacoesNativo from './CamadaMarcacoesNativo'
import CamadaSegmentacoesNativo from './CamadaSegmentacoesNativo'
import type { Segmentacao } from '../../lib/segmentacoes'
import CamadaDesenhoNativo from './CamadaDesenhoNativo'
import type { Marcacao, TipoMarcacao } from '../../lib/marcacoes'
import { girarQuanto } from '../../lib/orientacao'
import { digitando, janelaPorCima, telaAVista } from '../../lib/digitando'
import type { PassoDeMedida } from '../../lib/estacao/medidas2d'
import { Contrast, Move, ZoomIn, Layers, Ruler, Angle, SunMoon, ChevronsRight, SlidersHorizontal, Undo2, Redo2, Trash2, type LucideIcon } from 'lucide-react'

// um passo reversível do histórico de ajustes do visor (desfazer/refazer)
type AcaoImagem = { tipo: 'inverter' } | { tipo: 'girar'; graus: number } | { tipo: 'medida'; passo: PassoDeMedida }

// Grupos da barra, separados por uma divisoria entre VER e MEDIR. 16/12/2026
// (pedido do Luciano): cada botao mostra SO O ICONE; o nome aparece ao passar o
// mouse (tooltip). "Passar imagens" (cortes) NAO entra: a radiografia 2D e uma
// imagem unica, nao ha cortes para folhear.
const GRUPOS_2D: { chave: 'ver' | 'medir'; ferramentas: NomeFerramenta2d[] }[] = [
  { chave: 'ver', ferramentas: ['janela', 'zoom', 'mover'] },
  { chave: 'medir', ferramentas: ['regua', 'angulo'] },
]

// o que dizer em cada falha de pilha2d.ts e dados.ts; o resto cai na mensagem geral
const MOTIVOS: Record<string, 'erroPermissao' | 'erroServidor' | 'erroSemImagem'> = {
  'sem-permissao': 'erroPermissao',
  'falha-dicomweb': 'erroServidor',
  'sem-serie': 'erroSemImagem',
  'sem-imagens': 'erroSemImagem',
}

// Icone de cada ferramenta da barra (lucide-react). O texto do nome vem do
// title/aria-label e agora tambem aparece ESCRITO ao lado do icone.
const ICONE_FERRAMENTA: Record<NomeFerramenta2d, LucideIcon> = {
  janela: Contrast,
  mover: Move,
  zoom: ZoomIn,
  cortes: Layers,
  regua: Ruler,
  angulo: Angle,
}

let cargasFeitas = 0

/** o que a Curadoria pode pedir ao visor nativo de fora (ex.: girar) */
export interface VisorNativoHandle {
  /** gira a imagem na tela em +graus (o ControleOrientacao grava no arquivo) */
  girar(graus: number): void
  /** ha imagem na tela? (nao esta carregando nem com erro) */
  pronto(): boolean
  /** qual carga do arquivo esta na tela (muda quando o visor recarrega); null = nenhuma ainda, ou falhou */
  carga(): number | null
  /** medidas (regua/angulo) desenhadas agora; base da calibracao pela linha */
  medidas(): Medida2d[]
  /** remonta o visor (ex.: apos calibrar, para a nova escala valer) */
  recarregar(): void
}

const VisualizadorNativo2D = forwardRef<VisorNativoHandle, {
  /** StudyInstanceUID da imagem */
  estudo: string
  /** SeriesInstanceUID; pode vir vazio (o visor descobre a serie pelo estudo) */
  serie?: string | null
  /** orthanc_reference_id da imagem: sem `serie`, diz qual abrir quando o estudo tem mais de uma */
  imagemId?: number | null
  className?: string
  /** marcacoes do curador a desenhar por cima (opcional) */
  marcacoes?: Marcacao[]
  /** soma dos giros GRAVADOS no arquivo desta imagem, em graus (RDX-323). O visor continua
   *  com o arquivo que carregou, girado so na tela, e as marcacoes ja vem na posicao do arquivo
   *  novo: sem descontar o giro, elas giravam duas vezes. A desenhada aqui sai na posicao nova. */
  giroGravado?: number
  /** marcacoes SUGERIDAS pelo revisor (segunda opiniao); aparecem sempre */
  marcacoesSugeridas?: Marcacao[]
  /** marcacoes PESSOAIS do usuario (apoio de estudo); aparecem sempre, ambar */
  marcacoesPessoais?: Marcacao[]
  /** clicar numa marcacao pessoal (ex.: abrir o descritor dela) */
  aoClicarMarcacaoPessoal?: (id: string) => void
  /** mostra/esconde as marcacoes do curador (padrao: mostra) */
  mostrarMarcacoes?: boolean
  /** quando definida, liga o modo DESENHO com essa forma (oval/retangulo/seta) */
  desenhando?: TipoMarcacao | null
  /** chamada com a marcacao recem-desenhada (coords relativas 0-1) e o corte em que foi feita
   *  (0 = o primeiro; null = imagem de um corte so) */
  onCriarMarcacao?: (m: Marcacao, corte: number | null) => void
  /** mostra os botoes de forma (oval/retangulo/seta) para o curador desenhar */
  permitirDesenho?: boolean
  /** escurece a imagem fora das marcacoes (destaque da lesao) */
  holofote?: boolean
  /** marcacao do curador em destaque, a unica que aparece, e o clique numa delas (RDX-311) */
  focoMarcacao?: number | null
  marcacaoIsolada?: number | null
  aoIsolarMarcacao?: (indice: number) => void
  /** recebe os dados de calibracao da serie (para o painel de calibrar medidas) */
  aoInfoCalibracao?: (info: InfoCalibracao2d) => void
  /** a imagem apareceu ou a carga falhou (a Curadoria so entao carrega as miniaturas) */
  aoResolver?: () => void
  /** estruturas pintadas pelo curador, mostradas coloridas sobre a imagem */
  segmentacoes?: Segmentacao[]
  /** mostra/esconde as estruturas pintadas (padrao: esconde) */
  mostrarSegmentacoes?: boolean
  /** esconde A BARRA INTEIRA de ferramentas (controle externo: "retrair tudo"
   *  da tela de Imagens selecionadas, que recolhe todos os controles de uma vez) */
  barraOculta?: boolean
  /** liga o DESFAZER/REFAZER dos ajustes do visor (inverter cores, girar) com
   *  botões na barra. Só onde o ajuste é VISUAL e local (ex.: Imagens
   *  selecionadas). NÃO usar na Curadoria, onde girar é salvo no arquivo e
   *  auditado - lá o desfazer tem que passar pelo fluxo próprio. */
  historicoEdicao?: boolean
  /** mostra o "punho" próprio da barra (recolher só a barra do visor). Padrão
   *  true (Curadoria). Em telas que já têm um "retrair tudo" externo (Imagens
   *  selecionadas), passar false: aí existe UM só retrair, que some com os dois
   *  lados, sem um segundo botão que recolheria só a direita. */
  recolhivel?: boolean
  /** quadro de mosaico: a barra pode usar quase toda a largura, porque em cima, a
   *  esquerda, so ha o numero da imagem */
  barraLarga?: boolean
  /** mosaico: e este o quadro escolhido? So ele recebe Ctrl+Z e Delete */
  emUso?: boolean
}>(function VisualizadorNativo2D(
  { estudo, serie, imagemId, className, marcacoes, marcacoesSugeridas, marcacoesPessoais, aoClicarMarcacaoPessoal, mostrarMarcacoes = true, desenhando, onCriarMarcacao, permitirDesenho, holofote, aoInfoCalibracao, aoResolver, segmentacoes, mostrarSegmentacoes = false, barraOculta = false, historicoEdicao = false, recolhivel = true, barraLarga = false, emUso = true, focoMarcacao = null, marcacaoIsolada = null, aoIsolarMarcacao, giroGravado = 0 },
  ref,
) {
  const t = useTranslations('Visualizador.nativo')
  // forma escolhida pelos botoes (quando permitirDesenho); o prop `desenhando`
  // tem prioridade (uso programatico)
  const [formaDesenho, setFormaDesenho] = useState<TipoMarcacao | null>(null)
  const desenhoAtivo = desenhando ?? formaDesenho
  const areaRef = useRef<HTMLDivElement | null>(null)
  const visorRef = useRef<Visor2d | null>(null)
  // callback de info de calibracao numa ref: muda sem re-disparar o efeito
  const aoInfoRef = useRef(aoInfoCalibracao)
  const naoCalibradoRef = useRef('')
  naoCalibradoRef.current = useTranslations('Escala')('naoCalibrado')
  aoInfoRef.current = aoInfoCalibracao
  const giroGravadoRef = useRef(giroGravado)
  giroGravadoRef.current = giroGravado
  /** quanto ja estava gravado quando este arquivo foi carregado */
  const [giroNaCarga, setGiroNaCarga] = useState(giroGravado)
  const giroSoNaTela = giroGravado - giroNaCarga
  const [visorAtivo, setVisorAtivo] = useState<Visor2d | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<false | 'erro' | 'erroPlaca' | 'erroPermissao' | 'erroServidor' | 'erroSemImagem'>(false)
  const aoResolverRef = useRef(aoResolver)
  aoResolverRef.current = aoResolver
  useEffect(() => { if (!carregando) aoResolverRef.current?.() }, [carregando])
  // null = nenhuma ferramenta ativa (liga/desliga: clicar na ativa desliga)
  const [ferramenta, setFerramenta] = useState<NomeFerramenta2d | null>('janela')
  // bump para "tentar de novo" recomecar o efeito
  const [tentativa, setTentativa] = useState(0)
  // 16/12/2026 (Etapa 3 lote 4): inversao de cores (negativo) ligada/desligada
  const [invertido, setInvertido] = useState(false)
  // 16/12/2026 (pedido do Luciano): a barra pode ser RECOLHIDA inteira quando
  // estiver atrapalhando a imagem; sobra so um pequeno punho no canto
  const [barraRecolhida, setBarraRecolhida] = useState(false)
  // 20/12/2026 (pedido do Luciano): BARRA DE ROLAGEM dos cortes, para passar as
  // imagens da tomografia/ressonancia (alem da roda do mouse). total=1 => imagem
  // unica (radiografia): a barra nao aparece.
  const [totalCortes, setTotalCortes] = useState(1)
  // RDX-317: quanto o quadro tem de altura e onde a barra de ferramentas acaba (ela quebra em mais
  // linhas em quadro estreito). Em quadro baixo, de celular, ela comeca fechada, para sobrar imagem;
  // aberta, fica por cima do resto.
  const raizRef = useRef<HTMLDivElement | null>(null)
  const ferramentasRef = useRef<HTMLDivElement | null>(null)
  const [espaco, setEspaco] = useState({ alto: 0, largo: 0, topo: 0 })
  useLayoutEffect(() => {
    const raiz = raizRef.current
    if (!raiz || typeof ResizeObserver === 'undefined') return
    const medir = () => {
      const f = ferramentasRef.current
      const novo = { alto: raiz.clientHeight, largo: raiz.clientWidth, topo: f ? 8 + f.offsetHeight : 0 } // 8 = top-2; o botao fechado pode estar embaixo
      setEspaco((e) => (e.alto === novo.alto && e.largo === novo.largo && e.topo === novo.topo ? e : novo))
    }
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(raiz)
    if (ferramentasRef.current) ro.observe(ferramentasRef.current)
    return () => ro.disconnect()
  }, [barraOculta])
  const muitoBaixo = espaco.alto > 0 && espaco.alto < 200 && totalCortes > 1
  const quadroBaixo = muitoBaixo || (espaco.alto > 0 && espaco.alto < 280 && espaco.largo < 240 && totalCortes > 1)
  const [abertaNoBaixo, setAbertaNoBaixo] = useState(false)
  const podeRecolher = recolhivel || quadroBaixo
  const recolhida = quadroBaixo ? !abertaNoBaixo : barraRecolhida
  // em Imagens selecionadas o alto do quadro e dos botoes amarelos (no mosaico do Image Studio, nao):
  // fechadas, as ferramentas descem para a linha de baixo, ao lado do quadradinho de selecionar
  const botaoEmbaixo = quadroBaixo && recolhida && !recolhivel && !barraLarga
  const topoLivre = quadroBaixo && !botaoEmbaixo ? espaco.topo + 4 : Math.max(76, espaco.topo + 4)
  // sem altura para a barra de cortes em pe (e para o dedo): ela deita
  // em quadro muito estreito, em pe ela disputaria a largura com os avisos (RDX-334)
  const cortesDeitada = muitoBaixo || botaoEmbaixo || (espaco.largo > 0 && espaco.largo < 180) || (espaco.alto > 0 && espaco.alto - topoLivre - 40 < 96)
  const [corteAtual, setCorteAtual] = useState(0)
  // o corte que esta DESENHADO: a barra anda na hora, e a imagem so muda quando o arquivo chega
  const [corteNaTela, setCorteNaTela] = useState(0)
  /** em que corte a pessoa estava, para recarregar a mesma imagem sem sair do lugar */
  const ondeEstava = useRef<{ imagem: string; corte: number } | null>(null)
  const prontoRef = useRef(false)
  const cargaRef = useRef(0)
  prontoRef.current = !carregando && !erro
  const cancelarCorte = useRef<(() => void) | null>(null)

  useEffect(() => {
    let cancelado = false
    const saida = new AbortController()
    setCarregando(true)
    setErro(false)
    const area = areaRef.current
    if (!area) return
    const imagem = [estudo, serie, imagemId].join('|')
    const soltarMiniaturas = segurarMiniaturas() // esta imagem passa na frente das que faltam na pagina (RDX-380)
    void (async () => {
      try {
        let confirmada: boolean | null | undefined
        let emCortes = false
        const ids = await carregarPilha2d(estudo, serie, (info) => {
          confirmada = info.confirmada
          emCortes = !!info.emCortes
          if (cancelado) return
          setGiroNaCarga(giroGravadoRef.current)
          aoInfoRef.current?.(info)
        }, imagemId)
        if (cancelado) return
        // RDX-343 (decisao do Luciano, 01/01/2027): tomografia abre no corte do MEIO, tambem quando ha marcacao em
        // outro (o aviso leva ate ela). O corte 1 costuma ser todo preto, e parecia erro
        const meio = emCortes ? Math.floor(ids.length / 2) : 0
        const corte = ondeEstava.current?.imagem === imagem ? ondeEstava.current.corte : meio
        const visor = await montarVisor2d(area, ids, corte, confirmada === false ? naoCalibradoRef.current : '', {
          sinal: saida.signal,
          aoPerderImagem: () => { if (!cancelado) setErro('erroPlaca') },
        })
        if (cancelado) {
          visor.destruir()
          return
        }
        visorRef.current = visor
        cargaRef.current = ++cargasFeitas
        setVisorAtivo(visor)
        visor.aplicarFerramenta('janela')
        setFerramenta('janela')
        // barra de rolagem dos cortes: estado inicial + acompanha a roda do mouse
        setTotalCortes(visor.totalCortes())
        setCorteAtual(visor.corteAtual())
        setCorteNaTela(visor.corteAtual())
        ondeEstava.current = { imagem, corte: visor.corteAtual() }
        cancelarCorte.current?.()
        cancelarCorte.current = visor.assinarCorte((i) => { setCorteAtual(i); setCorteNaTela(i); ondeEstava.current = { imagem, corte: i } })
        setCarregando(false)
      } catch (e) {
        if (!cancelado) {
          setErro(MOTIVOS[(e as Error)?.message] ?? 'erro')
          setCarregando(false)
        }
      } finally {
        soltarMiniaturas()
      }
    })()
    return () => {
      cancelado = true
      soltarMiniaturas()
      saida.abort()
      cancelarCorte.current?.()
      cancelarCorte.current = null
      visorRef.current?.destruir()
      visorRef.current = null
      setVisorAtivo(null)
    }
  }, [estudo, serie, imagemId, tentativa])

  const escolher = useCallback((nome: NomeFerramenta2d) => {
    if (ferramenta === nome) {
      // clicar na ferramenta ATIVA desliga (liga/desliga, como no Cornerstone):
      // o botao esquerdo fica sem acao; a roda segue passando cortes
      visorRef.current?.aplicarFerramenta('nenhuma')
      setFerramenta(null)
      return
    }
    visorRef.current?.aplicarFerramenta(nome)
    setFerramenta(nome)
    setFormaDesenho(null) // escolher uma ferramenta sai do modo desenho
  }, [ferramenta])

  // 16/12/2026 (DESFAZER/REFAZER dos ajustes do visor): cada ação de imagem
  // reversível (inverter, girar) vira um PASSO no histórico. Guardadas como
  // DADOS (não funções), fáceis de testar: desfazer aplica o inverso, refazer
  // reaplica. Em refs (não re-disparam efeitos); `versaoHist` só re-renderiza
  // os botões (habilitado/desabilitado).
  const passado = useRef<AcaoImagem[]>([])
  const futuro = useRef<AcaoImagem[]>([])
  const [, setVersaoHist] = useState(0)
  /** false = o passo nao vale mais (a medida mudou por outro quadro com o mesmo exame) */
  const aplicarAcao = useCallback((a: AcaoImagem, inverso: boolean): boolean => {
    if (a.tipo === 'medida') return visorRef.current?.edicao?.aplicar(a.passo, inverso) ?? false
    if (a.tipo === 'inverter') {
      visorRef.current?.inverter()
      setInvertido((v) => !v)
    } else {
      visorRef.current?.girar(inverso ? -a.graus : a.graus)
    }
    return true
  }, [])
  const registrarAcao = useCallback((a: AcaoImagem) => {
    // onde o giro e gravado no arquivo, so as medidas voltam por aqui
    if (!historicoEdicao && a.tipo !== 'medida') return
    passado.current.push(a)
    futuro.current = []
    setVersaoHist((n) => n + 1)
  }, [historicoEdicao])
  const desfazer = useCallback(() => {
    if (visorRef.current?.edicao?.cancelarDesenho()) return
    visorRef.current?.edicao?.emDia()
    let a = passado.current.pop()
    while (a && !aplicarAcao(a, true)) a = passado.current.pop()
    if (a) futuro.current.push(a)
    setVersaoHist((n) => n + 1)
  }, [aplicarAcao])
  const refazer = useCallback(() => {
    visorRef.current?.edicao?.emDia()
    let a = futuro.current.pop()
    while (a && !aplicarAcao(a, false)) a = futuro.current.pop()
    if (a) passado.current.push(a)
    setVersaoHist((n) => n + 1)
  }, [aplicarAcao])

  // RDX-339: cada medida feita, movida ou apagada NESTE quadro e um passo do mesmo historico
  const [medidas, setMedidas] = useState<{ ha: boolean; escolhida: string | null; emDesenho: boolean }>({ ha: false, escolhida: null, emDesenho: false })
  useEffect(() => {
    const edicao = visorAtivo?.edicao
    if (!edicao) return
    const atualizar = () => setMedidas({ ha: edicao.temMedidas(), escolhida: edicao.escolhida(), emDesenho: edicao.emDesenho() })
    atualizar()
    return edicao.assinar((passos) => {
      passos.forEach((passo) => registrarAcao({ tipo: 'medida', passo }))
      atualizar()
    })
  }, [visorAtivo, registrarAcao])
  const apagarMedida = useCallback(() => {
    const edicao = visorRef.current?.edicao
    if (edicao?.cancelarDesenho()) return
    const uid = edicao?.escolhida()
    const passo = uid ? edicao?.passoDeApagar(uid) : null
    if (passo && edicao?.aplicar(passo, false)) registrarAcao({ tipo: 'medida', passo })
  }, [registrarAcao])
  /** o botao que se apaga ou some depois do clique perde o foco: ele fica no quadro, e as teclas continuam valendo */
  const comFoco = (fazer: () => void) => () => {
    fazer()
    // o navegador so tira o foco do botao apagado depois de desenhar a tela de novo
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const foco = document.activeElement
      if (!foco || foco === document.body || (foco as HTMLButtonElement).disabled) raizRef.current?.focus({ preventScroll: true })
    }))
  }
  // as teclas sao do quadro em que a pessoa clicou por ultimo, ou em que esta o foco
  const cliqueAqui = useRef(false)
  // so uma vez: o mesmo clique escolhe o quadro, e um ouvinte trocado no meio dele nao seria chamado
  useEffect(() => {
    const aoClicar = (e: PointerEvent) => { cliqueAqui.current = !!raizRef.current?.contains(e.target as Node) }
    document.addEventListener('pointerdown', aoClicar, true)
    return () => document.removeEventListener('pointerdown', aoClicar, true)
  }, [])
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const raiz = raizRef.current
      // o motor cancela toda tecla com o foco na imagem, e isso nao quer dizer que alguem a usou
      const usada = e.defaultPrevented && !(e.target as Element | null)?.closest?.('[data-area-visor]')
      if (!emUso || usada || e.altKey || digitando(e.target)) return
      if (!raiz || !(cliqueAqui.current || raiz.contains(document.activeElement)) || !telaAVista(raiz) || janelaPorCima(raiz, true)) return
      const [tecla, ctrl] = [e.key.toLowerCase(), e.ctrlKey || e.metaKey]
      if (ctrl && (tecla === 'y' || (tecla === 'z' && e.shiftKey))) refazer()
      else if (ctrl && tecla === 'z') desfazer()
      else if (ctrl || (e.key !== 'Delete' && e.key !== 'Backspace') || !visorRef.current?.edicao || !(visorRef.current.edicao.temMedidas() || visorRef.current.edicao.emDesenho())) return
      // clicou e apertou Delete em seguida: espera a clicada ser a escolhida, senao sairia a de antes
      else setTimeout(apagarMedida, visorRef.current.edicao.falta())
      e.preventDefault()
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [emUso, desfazer, refazer, apagarMedida])

  // 16/12/2026 (Etapa 3 lote 4): acoes de imagem do visor nativo
  const inverterCores = useCallback(() => {
    visorRef.current?.inverter()
    setInvertido((v) => !v)
    registrarAcao({ tipo: 'inverter' })
  }, [registrarAcao])
  // trocar de imagem (ou recarregar) volta sem inversao e zera o historico
  useEffect(() => {
    setInvertido(false)
    passado.current = []
    futuro.current = []
    setVersaoHist((n) => n + 1)
  }, [estudo, serie, imagemId, tentativa])

  // RDX-322: a marcacao (e a pintura) de tomografia vale so no corte em que foi feita. A pilha
  // tem os cortes gravados, que o servidor chama de axial, na mesma contagem; os outros dois
  // planos sao calculados e nao existem aqui. Sem plano (radiografia), vale na imagem aberta.
  const noCorte = (m: { plano?: string | null; corte?: number | null }) => !m.plano || (m.plano === 'axial' && m.corte === corteNaTela)
  const irParaCorte = useCallback((i: number) => { setCorteAtual(i); visorRef.current?.irParaCorte(i) }, [])
  const isoladaAqui = marcacaoIsolada !== null ? marcacoes?.[marcacaoIsolada] : undefined
  // com as marcacoes desligadas, a apontada na lista aparece; se e de outro corte, a tela diz (RDX-330)
  const apontada = !mostrarMarcacoes && focoMarcacao !== null ? marcacoes?.[focoMarcacao] : undefined
  const doCurador = !mostrarMarcacoes ? (apontada ? [apontada] : []) : isoladaAqui ? [isoladaAqui] : marcacoes ?? []
  const fora = [...doCurador, ...(marcacoesSugeridas ?? []), ...(marcacoesPessoais ?? [])].filter((m) => !noCorte(m))
  // corte que esta pilha nao tem: a marcacao e de outra serie do exame
  const alcanca = (m: { plano?: string | null; corte?: number | null }) => m.plano === 'axial' && typeof m.corte === 'number' && m.corte < totalCortes
  const emOutroCorte = fora.filter(alcanca).map((m) => m.corte!).sort((a, b) => a - b)
  const proximoMarcado = emOutroCorte.find((c) => c > corteNaTela) ?? emOutroCorte[0]
  const emOutroPlano = fora.length - emOutroCorte.length
  // as estruturas pintadas que nao tem tinta neste corte; o botao leva ao corte mais perto (RDX-330)
  const cortesDaPintura = new Map<string, number[]>()
  for (const s of (mostrarSegmentacoes && segmentacoes) || []) {
    if (s.pixels === 0 || !s.plano) continue
    const nome = `${s.nome}|${s.dente ?? ''}`
    cortesDaPintura.set(nome, [...(cortesDaPintura.get(nome) ?? []), ...(alcanca(s) ? [s.corte!] : [])])
  }
  const pinturasFora = [...cortesDaPintura.values()].filter((c) => !c.includes(corteNaTela))
  const maisPerto = pinturasFora.flat().sort((a, b) => Math.abs(a - corteNaTela) - Math.abs(b - corteNaTela))[0] as number | undefined
  const pinturasAlcancaveis = pinturasFora.filter((c) => c.length > 0).length
  const pinturasEmOutroPlano = pinturasFora.length - pinturasAlcancaveis
  // escolher so uma marcacao (no quadro de informacoes) leva ao corte dela
  const corteDaIsolada = isoladaAqui?.plano === 'axial' ? isoladaAqui.corte ?? null : null
  useEffect(() => {
    if (corteDaIsolada !== null && visorAtivo && corteDaIsolada < visorAtivo.totalCortes()) irParaCorte(corteDaIsolada)
  }, [corteDaIsolada, marcacaoIsolada, visorAtivo, irParaCorte])

  const FORMAS: TipoMarcacao[] = ['oval', 'retangulo', 'seta']

  /** os atalhos para a marcacao e para a pintura que estao em outro corte; `curto` = so cabe o numero dele */
  const atalho = (curto: boolean, chave: 'marcacoesFora' | 'pinturaFora', total: number, corte: number | undefined) => corte !== undefined && (
    <button
      type="button"
      onClick={() => irParaCorte(corte)}
      title={t(chave, { total, corte: corte + 1 })}
      aria-label={t(chave, { total, corte: corte + 1 })}
      className={`pointer-events-auto rounded bg-black/80 px-2 py-1 text-left text-white ring-1 ring-inset ring-sky-400/60 hover:bg-sky-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 ${curto ? 'shrink-0 text-[11px] leading-4' : ''}`}
    >
      {!curto && <span className="[@container_(max-height:110px)_or_(max-width:170px)]:hidden">{t(chave, { total, corte: corte + 1 })}</span>}
      <span className={`whitespace-nowrap ${curto ? '' : 'hidden [@container_(max-height:110px)_or_(max-width:170px)]:inline'}`}>{t(`${chave}Curto`, { corte: corte + 1 })}</span>
    </button>
  )
  const atalhos = (curto: boolean) => visorAtivo && !barraOculta && !carregando && (
    <>
      {atalho(curto, 'pinturaFora', pinturasAlcancaveis, maisPerto)}
      {atalho(curto, 'marcacoesFora', emOutroCorte.length, proximoMarcado)}
    </>
  )

  /** o que e do sagital, do coronal ou de outra serie: nao ha corte aqui para onde ir */
  const avisoDeOutroPlano = (curto: boolean) => visorAtivo && !barraOculta && !carregando && (
    [['marcacoesOutroPlano', emOutroPlano], ['pinturaOutroPlano', pinturasEmOutroPlano]] as const).map(([chave, total]) => total > 0 && (
    <span key={chave} title={t(chave, { total })} className={`pointer-events-auto rounded bg-black/80 px-2 py-1 text-white/85 ${curto ? 'shrink-0 text-[11px] leading-4' : ''}`}>
      {!curto && <span className="[@container_(max-height:110px)_or_(max-width:170px)]:hidden">{t(chave, { total })}</span>}
      <span className={`whitespace-nowrap ${curto ? '' : 'hidden [@container_(max-height:110px)_or_(max-width:170px)]:inline'}`}>{t(`${chave}Curto`, { total })}</span>
    </span>
  ))

  // a Curadoria (ControleOrientacao) gira por aqui; a gravacao no arquivo e a
  // auditoria ficam com ele
  useImperativeHandle(ref, () => ({
    girar: (graus: number) => { visorRef.current?.girar(graus); registrarAcao({ tipo: 'girar', graus }) },
    pronto: () => prontoRef.current,
    carga: () => (prontoRef.current ? cargaRef.current : null),
    medidas: () => visorRef.current?.medidas() ?? [],
    recarregar: () => setTentativa((n) => n + 1),
  }), [registrarAcao])

  return (
    <div ref={raizRef} tabIndex={-1} className={`relative w-full bg-black outline-none ${className ?? 'h-full'}`} data-testid="visor-nativo-2d">
      {/* barra de ferramentas HORIZONTAL no canto superior DIREITO (o esquerdo e
          usado pela caixa de dados sobreposta da Curadoria). 16/12/2026 (lote 4):
          ganhou inverter cores e restaurar. */}
      {!barraOculta && (
      <div ref={ferramentasRef} className={`absolute ${botaoEmbaixo ? 'bottom-2 right-12' : 'right-2 top-2'} flex ${quadroBaixo ? `max-w-[calc(100%-1rem)] ${recolhida ? 'z-10 bg-black/70' : 'z-20 bg-black'}` : `z-10 bg-black/70 ${barraLarga ? 'max-w-[calc(100%-2.5rem)]' : 'max-w-[calc(100%-9rem)]'}`} flex-wrap items-stretch justify-end gap-1 rounded-md p-1`}>
        {/* recolher/mostrar a barra inteira: quando a barra atrapalha a imagem,
            o usuario recolhe tudo e sobra so este punho no canto. Só aparece em
            `recolhivel` (Curadoria); nas Imagens selecionadas, o "retrair tudo"
            externo já cuida disso (um só retrair, os dois lados). */}
        {podeRecolher && (
        <button
          type="button"
          onClick={() => (quadroBaixo ? setAbertaNoBaixo : setBarraRecolhida)((v) => !v)}
          aria-pressed={recolhida}
          aria-expanded={!recolhida}
          title={recolhida ? t('mostrarBarra') : t('recolherBarra')}
          aria-label={recolhida ? t('mostrarBarra') : t('recolherBarra')}
          className="group relative flex items-center rounded bg-white/10 p-1 text-white/80 hover:bg-white/20"
        >
          {recolhida ? <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" /> : <ChevronsRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
          <span aria-hidden="true" className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-normal text-white group-hover:block">
            {recolhida ? t('mostrarBarra') : t('recolherBarra')}
          </span>
        </button>
        )}
        {(!podeRecolher || !recolhida) && (
          <>
            {/* DESFAZER / REFAZER dos ajustes do visor (só onde é visual e local) e das medidas; fica na ponta
                esquerda: aparecer depois da primeira medida não tira os outros botões do lugar */}
            {(historicoEdicao || medidas.ha || medidas.emDesenho || passado.current.length + futuro.current.length > 0) && (
              <div className="flex flex-wrap items-center justify-end gap-1">
                <button type="button" onClick={comFoco(desfazer)} disabled={passado.current.length === 0 && !medidas.emDesenho}
                        title={t('desfazer')} aria-label={t('desfazer')}
                        className="group relative flex items-center rounded bg-white/10 p-1 text-white/80 hover:bg-white/20 disabled:opacity-40">
                  <Undo2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span aria-hidden="true" className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-normal text-white group-hover:block">{t('desfazer')}</span>
                </button>
                <button type="button" onClick={comFoco(refazer)} disabled={futuro.current.length === 0}
                        title={t('refazer')} aria-label={t('refazer')}
                        className="group relative flex items-center rounded bg-white/10 p-1 text-white/80 hover:bg-white/20 disabled:opacity-40">
                  <Redo2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span aria-hidden="true" className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-normal text-white group-hover:block">{t('refazer')}</span>
                </button>
                {/* sempre presente: se surgisse só com a medida, empurraria o Desfazer e o Refazer (RDX-350) */}
                <button type="button" onClick={comFoco(apagarMedida)} disabled={!medidas.escolhida && !medidas.emDesenho}
                        title={t('apagarMedida')} aria-label={t('apagarMedida')}
                        className="group relative flex items-center rounded bg-white/10 p-1 text-white/80 hover:bg-white/20 disabled:opacity-40">
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span aria-hidden="true" className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-normal text-white group-hover:block">{t('apagarMedida')}</span>
                </button>
                <span aria-hidden="true" className="mx-0.5 h-6 w-px self-center bg-white/15" />
              </div>
            )}
            {GRUPOS_2D.map((g, gi) => (
              <div key={g.chave} className="flex items-center gap-1">
                {gi > 0 && <span aria-hidden="true" className="mx-0.5 h-6 w-px self-center bg-white/15" />}
                {g.ferramentas.map((n) => {
                  const Icone = ICONE_FERRAMENTA[n]
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => escolher(n)}
                      aria-pressed={ferramenta === n}
                      title={t(n)}
                      aria-label={t(n)}
                      className={`group relative flex items-center rounded p-1 ${
                        ferramenta === n ? 'bg-sky-600 text-white' : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span aria-hidden="true" className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-normal text-white group-hover:block">{t(n)}</span>
                    </button>
                  )
                })}
              </div>
            ))}
            {/* acao de imagem: inverter cores (liga/desliga no MESMO icone).
                O "restaurar" foi removido (pedido do Luciano 16/12): o inverter
                desliga sozinho e o girar vem da tela; sem botao de reset. */}
            <span aria-hidden="true" className="mx-0.5 h-6 w-px self-center bg-white/15" />
            <button
              type="button"
              onClick={inverterCores}
              aria-pressed={invertido}
              title={t('inverter')}
              aria-label={t('inverter')}
              className={`group relative flex items-center rounded p-1 ${
                invertido ? 'bg-sky-600 text-white' : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
            >
              <SunMoon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span aria-hidden="true" className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-normal text-white group-hover:block">{t('inverter')}</span>
            </button>
          </>
        )}
      </div>
      )}

      {/* formas de desenho (so quando o curador pode marcar) */}
      {permitirDesenho && (
        <div className="absolute left-2 bottom-2 z-10 flex gap-1 rounded-md bg-black/60 p-1">
          {FORMAS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFormaDesenho((v) => (v === f ? null : f))}
              aria-pressed={formaDesenho === f}
              className={`rounded px-2 py-1 text-xs ${
                formaDesenho === f ? 'bg-brand text-white' : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
            >
              {t(`forma.${f}`)}
            </button>
          ))}
        </div>
      )}

      {/* onde o Cornerstone desenha */}
      <div ref={areaRef} data-area-visor className="h-full w-full" />

      {/* BARRA DE ROLAGEM dos cortes (tomografia/ressonancia): slider vertical na
          borda direita, no espaco abaixo da barra de ferramentas, sem cobrir os botoes, e
          deixa livre o canto de baixo, onde o mosaico de Imagens selecionadas poe o
          quadradinho de selecionar (RDX-266). Em quadro baixo ele deita, com o atalho da
          marcacao em outro corte ao lado, e sai enquanto as ferramentas estao abertas. So aparece
          quando ha mais de um corte. A roda do mouse continua passando os cortes
          e a barra acompanha (assinarCorte). */}
      {totalCortes > 1 && !erro && !(quadroBaixo && abertaNoBaixo && !barraOculta) && (
        <div
          // deitada: sem largura para as duas coisas, o atalho da marcacao sobe para outra linha; na
          // Curadoria, a barra fica acima da roda de giro
          className={`pointer-events-none absolute right-2 z-10 flex gap-1 ${cortesDeitada ? `left-2 flex-row-reverse flex-wrap-reverse items-center ${permitirDesenho ? 'bottom-[5.25rem]' : 'bottom-9'}` : 'bottom-10 flex-col items-center justify-center'}`}
          style={cortesDeitada ? undefined : { top: topoLivre }}
        >
          <div className={cortesDeitada ? 'flex min-w-[6.5rem] flex-1 items-center gap-1' : 'contents'}>
          <span className="rounded bg-black/70 px-1 py-0.5 text-[10px] tabular-nums text-white/85">{corteAtual + 1}/{totalCortes}</span>
          <input
            type="range"
            min={0}
            max={totalCortes - 1}
            value={corteAtual}
            onChange={(e) => irParaCorte(Number(e.target.value))}
            aria-label={t('cortesBarra', { atual: corteAtual + 1, total: totalCortes })}
            title={t('cortes')}
            className={`pointer-events-auto shrink cursor-pointer accent-sky-500 ${cortesDeitada ? 'h-6 w-full min-w-0' : 'h-44 min-h-0'}`}
            style={cortesDeitada ? undefined : { writingMode: 'vertical-lr', direction: 'rtl' }}
          />
          </div>
          {cortesDeitada && avisoDeOutroPlano(true)}
          {cortesDeitada && atalhos(true)}
        </div>
      )}

      {/* estruturas pintadas pelo curador (coloridas), acompanhando zoom/mover */}
      {mostrarSegmentacoes && segmentacoes && segmentacoes.length > 0 && (
        <CamadaSegmentacoesNativo visor={visorAtivo} segmentacoes={segmentacoes.filter(noCorte)} mostrar={mostrarSegmentacoes} />
      )}

      {/* marcacoes (curador e sugeridas), acompanhando zoom/mover/giro */}
      {((marcacoes && marcacoes.length > 0) || (marcacoesSugeridas && marcacoesSugeridas.length > 0) || (marcacoesPessoais && marcacoesPessoais.length > 0)) && (
        <CamadaMarcacoesNativo
          visor={visorAtivo}
          marcacoes={girarQuanto(marcacoes ?? [], -giroSoNaTela)}
          sugeridas={girarQuanto(marcacoesSugeridas ?? [], -giroSoNaTela)}
          pessoais={girarQuanto(marcacoesPessoais ?? [], -giroSoNaTela)}
          aoClicarPessoal={aoClicarMarcacaoPessoal}
          mostrar={mostrarMarcacoes}
          holofote={holofote}
          foco={focoMarcacao}
          isolada={marcacaoIsolada}
          aoIsolar={aoIsolarMarcacao}
          noCorte={noCorte}
        />
      )}

      {/* as marcacoes que NAO estao neste corte: quantas sao, e um toque leva ate elas. Some com
          os outros controles do quadro (em mosaico com muitas imagens, so o escolhido mostra).
          Mora entre a barra de ferramentas e os selos; em quadro baixo so cabe a forma curta */}
      {visorAtivo && !barraOculta && !erro && !carregando && !cortesDeitada && (proximoMarcado !== undefined || emOutroPlano > 0 || pinturasFora.length > 0) && (
        <div className="pointer-events-none absolute bottom-10 left-2 right-16 z-10 [container-type:size]" style={{ top: topoLivre }}>
          <div className="flex h-full flex-col items-start justify-end gap-1 pb-4 text-[11px] leading-4 [@container_(max-height:110px)_or_(max-width:170px)]:pb-0">
            {avisoDeOutroPlano(false)}
            {atalhos(false)}
          </div>
        </div>
      )}

      {/* modo desenho: criar uma marcacao sobre a imagem */}
      {desenhoAtivo && visorAtivo && !erro && (
        <CamadaDesenhoNativo visor={visorAtivo} forma={desenhoAtivo} onCriar={(m) => onCriarMarcacao?.(girarQuanto([m], giroSoNaTela)[0], totalCortes > 1 ? corteNaTela : null)} />
      )}

      {carregando && (
        // 15/12/2026 (revisao de layout, erro #2): skeleton enquanto a imagem
        // carrega, em vez de um quadro preto que parece imagem quebrada. Vale
        // para a Curadoria, a Segunda opiniao e o mosaico de comparacao.
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" aria-busy="true">
          <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-white/[0.08] via-white/[0.03] to-transparent" />
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/25 border-t-white/80" />
          <span className="text-xs text-white/70">{t('carregando')}</span>
        </div>
      )}
      {erro && (
        // fundo fechado: a imagem que ficou embaixo pode nao ser a do corte (RDX-103).
        // Sem z-index: cobriria os botoes da tela em volta (proxima imagem, minimizar)
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black px-4 text-center text-sm text-white/80">
          <span>{t(erro)}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTentativa((n) => n + 1)}
              className="rounded bg-sky-700 px-3 py-1 text-white hover:bg-sky-800"
            >
              {t('tentar')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
})

export default VisualizadorNativo2D
