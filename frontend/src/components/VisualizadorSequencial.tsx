'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { RotateCw, Shapes, Lightbulb } from 'lucide-react'
import MiniaturaImagem from './MiniaturaImagem'
import ImagemPrincipalMarcada from './detalhe/ImagemPrincipalMarcada'
import CompartilharImagem from './compartilhar/CompartilharImagem'
import AnotacoesImagem from './detalhe/AnotacoesImagem'
import Logo from './Logo'
import FundoMapaMundi from './fundo/FundoMapaMundi'
import ThemeToggle from './ThemeToggle'
import SeletorLayout, { type Grade } from './visualizador/SeletorLayout'
import EtiquetaMarcacoes from './visualizador/EtiquetaMarcacoes'
import { BotaoComPrancha } from './impressao/MenuPrancha'
import BotaoEnviar from './envios/BotaoEnviar'
import { BotaoSalvar } from './impressao/MenuSalvar'
import { BotaoAnexosImagem } from './anexos/AnexosCuradoria'

// ESTACAO DE TRABALHO COMO TELA DA TOMOGRAFIA (04/12/2026, decisao do Luciano:
// "Tudo na Estacao"). Carregada so quando uma tomografia abre (o motor 3D e
// grande); o OHIF continua sendo o visualizador das radiografias.
const EstacaoTrabalho = dynamic(() => import('./estacao/EstacaoTrabalho'), { ssr: false })
import type { Marcacao } from '../lib/marcacoes'
import { ehVolumetrica, estudoDe } from '../lib/viewerUrl'
import VisualizadorNativo2D, { type VisorNativoHandle } from './visualizador/VisualizadorNativo2D'
import type { InfoCompartilhamento } from './compartilhar/AnotacoesCompartilhadas'
import { textoMarcacao } from '../lib/descricaoCuradoria'
import { girarMarcacoes } from '../lib/orientacao'
import { useSessaoAtual } from '../lib/useVerificarSessao'
import { planoPeloMenos } from '../lib/sessao'
import { errouServidor, lerComRepeticao } from '../lib/repetir'
import { useConfirmacao } from './useConfirmacao'

// Os campos de classificacao sao opcionais porque nem toda tela que abre
// este visualizador tem todos disponiveis (Minhas imagens hoje nao manda
// dentes, por exemplo) - quando faltar, a secao correspondente mostra "-"
// em vez de quebrar.
export interface ItemSequencia {
  curation_id: number
  /** id da imagem no servidor (para as imagens de corte da tomografia) */
  orthanc_reference_id?: number
  numero: number
  descricao_didatica: string | null
  erros_tecnicos?: string[]
  tipo_radiografia: string | null
  /** nº real de cortes do exame (1 = 2D; >1 = volume) - decide o visor */
  cortes?: number | null
  viewer_url: string | null
  achados_detalhe?: string | null
  alteracoes_observadas?: string[] | null
  marcacoes?: Marcacao[]
  /** ponto 17 (29/11/2026): marcacoes LOCAIS de quem respondeu um
   *  compartilhamento - o OHIF as desenha rosa e tracejadas (sugerida) */
  marcacoes_locais?: Marcacao[]
  qualidade_tecnica?: string | null
  dentes?: number[] | null
  achado_principal?: string | null
  /** imagem recebida em "Compartilhadas comigo" */
  compartilhamento?: InfoCompartilhamento
}

const CLASSE_BOTAO_COMPACTO =
  'rounded-md border border-base-border bg-base-surface/80 px-3 py-1 text-xs text-slate-200 hover:border-brand hover:text-brand-300 disabled:opacity-60'

function origemDe(viewerUrl: string | null): string | null {
  if (!viewerUrl) return null
  try {
    return new URL(viewerUrl).origin
  } catch {
    return null
  }
}

// Um endereco do OHIF com todos os estudos da pagina, na ordem, e a grade.
// Retorna null se algum item nao tiver estudo no OHIF.
function montarUrlGrade(itensPagina: ItemSequencia[], grade: Grade): string | null {
  if (itensPagina.length < 2) return null
  const estudos = itensPagina.map((item) => estudoDe(item.viewer_url))
  if (estudos.some((e) => !e)) return null
  try {
    const url = new URL(itensPagina[0].viewer_url as string)
    url.search = ''
    url.searchParams.set('StudyInstanceUIDs', estudos.join(','))
    url.searchParams.set('radixGrade', `${grade.linhas}x${grade.colunas}`)
    // abre sem a coluna "Studies" do OHIF (ver ohif/app-config.template.js)
    url.searchParams.set('radixRecolherEstudos', '1')
    // tecla R: quem decide e o Radix (ver girarImagem)
    url.searchParams.set('radixTeclaR', '1')
    // URLSearchParams codifica a virgula como %2C; o OHIF aceita os dois,
    // mas deixamos a virgula legivel como no endereco original
    return url.toString().replace(/%2C/g, ',')
  } catch {
    return null
  }
}

/** acima disto, so o quadro escolhido mostra a barra de ferramentas: num quadro pequeno ela cobre a imagem */
const MAX_BARRAS = 4

interface Props {
  itens: ItemSequencia[]
  indiceInicial: number
  onFechar: () => void
  /** 29/11/2026 (relatorio, ponto 08): "Ver imagem selecionada em sequencia"
   *  ja abre assim - imagem a esquerda, dados da curadoria a direita e as
   *  marcacoes do curador ligadas, num clique so; ao navegar, o layout fica.
   *  "Expandir" de Minhas imagens: imagem na METADE ESQUERDA e a descricao
   *  da imagem (quadro ampliado) na metade direita; a coluna "Studies" do
   *  OHIF (miniaturas a esquerda) fica recolhida */
  descricaoAoLado?: boolean
  /** 16/12/2026 (pedido do Luciano): abrir já no visor NATIVO (Cornerstone, com
   *  todas as ferramentas) em vez do OHIF. 20/12/2026 (Fluxo de Acesso v6): o
   *  Nativo passa a ser o PADRÃO em todos os fluxos (default true), atualizando
   *  a decisão de 13/12 ("padrão segue OHIF até validar no ar"). Só vale para
   *  imagem única com estudo DICOM; sem DICOM cai no padrão. O alternador
   *  OHIF⇄nativo continua disponível. */
  preferirNativo?: boolean
}

interface InfoSerie {
  eh_serie: boolean
  total_cortes: number
}

interface SerieEstudo {
  series_instance_uid: string
  series_number: string | null
  modality: string | null
  total_instancias: number
  /** a serie a que a imagem pertence: e a que abre (RDX-327) */
  da_imagem?: boolean
}

async function extrairErro(response: Response, generica: string): Promise<string> {
  try {
    const dados = await response.json()
    if (typeof dados?.detail === 'string') return dados.detail
  } catch {
    // resposta sem corpo JSON legivel
  }
  return generica
}

export default function VisualizadorSequencial({ itens: itensRecebidos, indiceInicial, onFechar, descricaoAoLado = false, preferirNativo = true }: Props) {
  const router = useRouter()
  // GIRAR NO VISUALIZADOR (pedido de 20/10/2026):
  // - "R" (todos): gira so na tela, como o atalho do proprio OHIF;
  // - "Salvar em pe" (curadoria): grava o giro no arquivo (sem perda) - a
  //   imagem passa a abrir na posicao certa para todos. As marcacoes giram
  //   junto: aqui guardamos a versao girada para desenhar no lugar certo.
  const [marcacoesGiradas, setMarcacoesGiradas] = useState<Record<number, Marcacao[]>>({})
  const [versaoArquivo, setVersaoArquivo] = useState<Record<number, number>>({})
  // so com a sessao confirmada pelo servidor (Fase 3e)
  const sessaoAtual = useSessaoAtual()
  const podeSalvarGiro = !!sessaoAtual && ['administrador', 'suporte', 'curador'].includes(sessaoAtual.perfil)
  // 21/12/2026: pintura profissional de tomografia é do plano Workstation
  // (passada à Estação, que tem o modo "Pintura" dentro dela).
  const podeWorkstation = planoPeloMenos(sessaoAtual, 'workstation')
  const [salvandoGiro, setSalvandoGiro] = useState(false)
  const [erroGiro, setErroGiro] = useState('')
  const itens = useMemo(
    () =>
      itensRecebidos.map((item) =>
        marcacoesGiradas[item.curation_id] ? { ...item, marcacoes: marcacoesGiradas[item.curation_id] } : item
      ),
    [itensRecebidos, marcacoesGiradas]
  )
  const t = useTranslations('Visualizador')
  const tToggle = useTranslations('Curadoria.visualizador')
  const tDescricao = useTranslations('DescricaoCuradoria')
  const tLocais = useTranslations('MarcacoesLocais')
  const tEstacao = useTranslations('Estacao')
  const tEnviar = useTranslations('Enviar')
  const containerRef = useRef<HTMLDivElement>(null)
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()
  // extra da auditoria (01/11/2026): o ultimo download que falhou por culpa do
  // servidor, para o botao "Tentar de novo"
  const [downloadComFalha, setDownloadComFalha] = useState<(() => void) | null>(null)
  const [indice, setIndice] = useState(indiceInicial)
  const [enviando, setEnviando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [jaSalvo, setJaSalvo] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  const [telaCheia, setTelaCheia] = useState(false)
  // alternador: visor 2D nativo (padrao desde 20/12/2026, Fluxo de Acesso v6) x
  // OHIF. O alternador OHIF⇄nativo continua.
  const [nativo, setNativo] = useState(preferirNativo)
  const [infoSerie, setInfoSerie] = useState<InfoSerie | null>(null)
  // tomografia: abre na Estacao; "Voltar" da Estacao guarda aqui qual imagem
  // a pessoa preferiu ver no visualizador antigo (OHIF)
  // 20/12/2026 (opção A, Luciano): a tomografia abre no visor NATIVO 2D (rola os
  // cortes); a Estação (3D) só abre quando a pessoa clica em "Abrir na Estação".
  // Guarda qual tomografia a pessoa pediu para ver na Estação (null = no Nativo).
  const [estacaoPedida, setEstacaoPedida] = useState<number | null>(null)
  // com a Estacao na tela, as teclas sao dela (setas, Esc, R...)
  const estacaoAbertaRef = useRef(false)
  const [baixandoImagens, setBaixandoImagens] = useState(false)
  const [baixandoDicom, setBaixandoDicom] = useState(false)
  const [baixandoUnico, setBaixandoUnico] = useState(false)
  const [series, setSeries] = useState<SerieEstudo[]>([])
  // curation_id a que a lista em `series` pertence de fato - so aplicamos
  // o SeriesInstanceUID quando esse valor bate com a imagem atual. Sem
  // essa guarda, ao trocar de estudo (seta dupla) a serie da imagem
  // ANTERIOR ficava aplicada por uma fração de segundo na URL do estudo
  // NOVO (o `series`/`indiceSerie` só zeram de forma assíncrona, depois
  // do primeiro render com o `indice` já atualizado) - o OHIF recebia um
  // SeriesInstanceUID que não existe naquele estudo e dava erro.
  const [seriesDoItem, setSeriesDoItem] = useState<number | null>(null)
  const [indiceSerie, setIndiceSerie] = useState(0)
  // painel "Detalhes" (classificacao completa + marcacao), fechado por padrao
  // MARCACOES DO CURADOR: quais imagens (curation_id) estao com a marcacao
  // ligada. Cada imagem liga/desliga pelo seu proprio selo; o botao do topo
  // (ou a tecla K) liga/desliga todas. A escolha de cada imagem continua
  // valendo ao navegar entre elas.
  // ponto 08: com a descricao ao lado, as marcacoes ja abrem ligadas
  const [marcacoesLigadas, setMarcacoesLigadas] = useState<number[]>(() =>
    descricaoAoLado ? itensRecebidos.filter((i) => (i.marcacoes ?? []).length > 0).map((i) => i.curation_id) : [],
  )
  // Marcacao destacada pela DESCRICAO (mouse sobre a linha "Marcação N")
  // e o "holofote" (escurece a imagem fora da marcacao em foco).
  const [focoMarcacao, setFocoMarcacao] = useState<{ uid: string; indice: number } | null>(null)
  const [holofote, setHolofote] = useState(false)
  const [marcacaoPreviewUrl, setMarcacaoPreviewUrl] = useState('')

  // LAYOUT DA AREA DE IMAGENS (quantas imagens lado a lado). Padrao: 2
  // imagens (1 linha x 2 colunas). Toda vez que o visualizador abre, ele
  // comeca em 1x2 (pedido: sempre abrir assim); trocar o layout vale so
  // enquanto esta tela estiver aberta.
  // celular (tela estreita, Fase 2 - 10/11/2026): comeca com UMA imagem por
  // vez, que ocupa a tela toda; no notebook continua 1x2
  // ponto 08: com a descricao ao lado, comeca com UMA imagem (metade da tela)
  const [grade, setGrade] = useState<Grade>(() =>
    descricaoAoLado || (typeof window !== 'undefined' && window.innerWidth < 640) ? { linhas: 1, colunas: 1 } : { linhas: 1, colunas: 2 }
  )
  function escolherGrade(nova: Grade) {
    setGrade(nova)
  }
  // Com uma imagem so na selecao, nao faz sentido dividir a tela.
  const celulas = Math.min(grade.linhas * grade.colunas, Math.max(1, itens.length))
  const emGrade = celulas > 1
  // "Pagina" de imagens visivel: as celulas mostram itens[inicio .. inicio+celulas-1]
  const inicioPagina = Math.floor(indice / celulas) * celulas
  const itensPagina = itens.slice(inicioPagina, inicioPagina + celulas)
  // Ao trocar de layout, o OHIF recarrega com o 1o quadro ativo - os dados
  // embaixo voltam para a 1a imagem da pagina, para os dois combinarem.
  useEffect(() => {
    if (celulas > 1) setIndice((i) => Math.floor(i / celulas) * celulas)
  }, [celulas])
  // UMA tela so com todas as imagens da pagina: um unico visualizador OHIF
  // recebe todos os estudos da pagina e o parametro radixGrade
  // (LINHASxCOLUNAS). O script do Radix dentro do OHIF (ohif/app-config)
  // divide a area de imagens do proprio OHIF nessa grade - uma barra de
  // ferramentas so, imagens lado a lado, como nos PACS. Se alguma imagem
  // da pagina nao tiver estudo no OHIF, cai na grade de imagens simples.
  const urlGrade = emGrade ? montarUrlGrade(itensPagina, grade) : null
  // GRID NATIVO: todos os tamanhos do seletor, se todos os itens da pagina tem estudo
  // DICOM. Ate 31/12/2026 parava em 4 imagens, porque cada uma tinha a propria area de
  // desenho; agora todas dividem uma (RDX-311, entrarNoMotor2d em lib/estacao/motor.ts).
  const todosComEstudoPagina = itensPagina.length > 0 && itensPagina.every((it) => !!estudoDe(it.viewer_url))
  const podeNativoGrade = emGrade && todosComEstudoPagina
  const origemOhif = origemDe(itens.find((i) => i.viewer_url)?.viewer_url ?? null)

  // Ao clicar numa imagem dentro do OHIF, ele avisa qual estudo ficou
  // ativo - os dados embaixo (classificacao, downloads...) passam a ser os
  // dessa imagem. So aceita mensagens vindas da origem do OHIF.
  useEffect(() => {
    if (!emGrade || !origemOhif) return
    function aoReceber(evento: MessageEvent) {
      if (evento.origin !== origemOhif) return
      const dados = evento.data as { tipo?: unknown; estudo?: unknown } | null
      if (!dados || dados.tipo !== 'radix-estudo-ativo' || typeof dados.estudo !== 'string') return
      const posicao = itens.findIndex((item) => estudoDe(item.viewer_url) === dados.estudo)
      if (posicao >= 0) setIndice(posicao)
    }
    window.addEventListener('message', aoReceber)
    return () => window.removeEventListener('message', aoReceber)
  }, [emGrade, origemOhif, itens])

  // Envia ao OHIF as marcacoes das imagens que estao nele e quais estao
  // ligadas - ele mesmo desenha as formas por cima da imagem.
  const ohifRef = useRef<HTMLIFrameElement>(null)
  const enviarMarcacoesRef = useRef<() => void>(() => {})
  enviarMarcacoesRef.current = () => {
    const janela = ohifRef.current?.contentWindow
    if (!janela || !origemOhif) return
    // cada marcacao leva o texto ja traduzido ("Marcação 1: Cárie"),
    // que o OHIF mostra ao passar o mouse sobre o numero ou a forma
    const estudos: Record<string, (Marcacao & { texto: string; sugerida?: boolean })[]> = {}
    const visiveis: string[] = []
    for (const item of emGrade ? itensPagina : [itens[indice]]) {
      const uid = estudoDe(item?.viewer_url ?? null)
      if (!uid) continue
      const { curador: naImagemCarregada, locais: locaisNaImagem } = marcacoesNoArquivoAberto(item)
      estudos[uid] = [
        ...naImagemCarregada.map((m, i) => ({
          ...m,
          texto: `${tDescricao('marcacaoN', { numero: i + 1 })}: ${textoMarcacao(m)}`,
        })),
        ...locaisNaImagem.map((m) => ({
          ...m,
          sugerida: true,
          texto: `${tLocais('rotulo', { nome: item.compartilhamento?.remetente_nome ?? '' })}: ${textoMarcacao(m)}`,
        })),
      ]
      if (marcacoesLigadas.includes(item.curation_id) || locaisNaImagem.length > 0) visiveis.push(uid)
    }
    // quadro de informacoes na metade direita: o OHIF deixa esse espaco livre
    // so na area das imagens (a barra de ferramentas continua inteira)
    const largura = areaRef.current?.getBoundingClientRect().width ?? 0
    const espacoDireita = encolherArea && ohifUnico && largura ? Math.round(largura / 2) : 0
    janela.postMessage({ tipo: 'radix-marcacoes', estudos, visiveis, foco: focoMarcacao, holofote, espacoDireita }, origemOhif)
  }
  useEffect(() => {
    enviarMarcacoesRef.current()
  })
  // Botao "R ⟳" de cada imagem e a tecla R: a CURADORIA grava o giro na
  // imagem (sem perda; passa a abrir assim para todos); os demais giram so
  // na tela (o mesmo giro do OHIF, ou da propria imagem fora dele).
  const [rotacaoTela, setRotacaoTela] = useState<Record<number, number>>({})
  // GIRO SEM APAGAR A TELA (pedido de 20/10/2026): antes, depois de gravar o
  // giro, o OHIF inteiro era recarregado (tela preta e espera de varios
  // segundos). Agora a imagem gira NA HORA, na propria tela (o mesmo giro do
  // OHIF), e a gravacao no arquivo acontece por tras, sem recarregar nada.
  // Varios cliques seguidos viram UMA gravacao so (ex.: 2 cliques = 180°).
  // giroSalvoNaTela: quanto do giro ja gravado esta sendo mostrado pelo OHIF
  // aberto (que ainda tem o arquivo antigo carregado). As marcacoes enviadas a
  // ele "desgiram" esse tanto, para continuarem no lugar certo da imagem.
  const [giroSalvoNaTela, setGiroSalvoNaTela] = useState<Record<number, number>>({})
  const giroPendente = useRef<Record<number, number>>({})
  const gravandoGiro = useRef<Record<number, boolean>>({})
  const relogioGiro = useRef<Record<number, ReturnType<typeof setTimeout>>>({})
  const ohifAbertoRef = useRef(false)
  // visores nativos na tela, por imagem: o giro e pedido a eles (RDX-311)
  const visores = useRef(new Map<number, VisorNativoHandle>())
  // o visor que girou: se a imagem foi fechada e reaberta, ela ja voltou sem o giro
  const visorGirado = useRef(new Map<number, VisorNativoHandle>())
  // uma funcao fixa por imagem: com uma nova a cada desenho, o React refaria a referencia, e
  // nao daria para saber se o visor ainda e o mesmo
  const guardadores = useRef(new Map<number, (v: VisorNativoHandle | null) => void>())
  const guardarVisor = (id: number) => {
    const pronto = guardadores.current.get(id) ?? ((v: VisorNativoHandle | null) => {
      if (v) visores.current.set(id, v)
      else visores.current.delete(id)
    })
    guardadores.current.set(id, pronto)
    return pronto
  }
  /** gira a imagem aberta num visualizador, que continua com o arquivo que ja carregou */
  function girarNoVisor(item: ItemSequencia, graus: 90 | -90): boolean {
    const visor = visores.current.get(item.curation_id)
    if (!visor) return comandoOhif(item, graus > 0 ? 'rotateViewportCW' : 'rotateViewportCCW')
    visor.girar(graus)
    visorGirado.current.set(item.curation_id, visor)
    return true
  }

  // o visualizador aberto pode ainda ter o arquivo de ANTES do giro gravado
  // (girado so na tela): as marcacoes vao na posicao desse arquivo
  function marcacoesNoArquivoAberto(item: ItemSequencia): { curador: Marcacao[]; locais: Marcacao[] } {
    const desfazer = (360 - (giroSalvoNaTela[item.curation_id] ?? 0)) % 360
    const acertar = (lista: Marcacao[]) => (desfazer ? girarMarcacoes(lista, desfazer as 90 | 180 | 270) : lista)
    return { curador: acertar(item.marcacoes ?? []), locais: acertar(item.marcacoes_locais ?? []) }
  }

  function comandoOhif(item: ItemSequencia, comando: 'rotateViewportCW' | 'rotateViewportCCW'): boolean {
    const uid = estudoDe(item.viewer_url ?? null)
    const janela = ohifRef.current?.contentWindow
    if (!uid || !janela || !origemOhif || !ohifAbertoRef.current) return false
    janela.postMessage({ tipo: 'radix-comando', comando, uid }, origemOhif)
    return true
  }

  // BUG-17 (relatorio de 06/12/2026): gravar o giro muda a imagem para TODOS -
  // na 1a vez de cada imagem, pergunta antes (ou gira so nesta tela)
  const giroConfirmado = useRef<Record<number, 'todos' | 'tela'>>({})
  const giroPergunta = useRef<Record<number, Promise<boolean> | undefined>>({})

  async function girarImagem(item: ItemSequencia | undefined) {
    if (!item) return
    const id = item.curation_id
    // sem imagem no quadro (carregando, ou com erro), o giro seria gravado sem ninguem ver
    if (visores.current.get(id)?.pronto() === false) return
    if (podeSalvarGiro && !giroConfirmado.current[id]) {
      // cliques seguidos enquanto a pergunta esta aberta esperam a MESMA resposta
      giroPergunta.current[id] ??= pedirConfirmacao({
        titulo: t('girar.confirmarTitulo'),
        texto: t('girar.confirmarTexto'),
        botao: t('girar.confirmarTodos'),
        cancelar: t('girar.soNestaTela'),
      })
      const paraTodos = await giroPergunta.current[id]
      giroConfirmado.current[id] = paraTodos ? 'todos' : 'tela'
    }
    // 1) gira na tela, na hora
    const noVisor = girarNoVisor(item, 90)
    if (!noVisor) setRotacaoTela((atual) => ({ ...atual, [id]: ((atual[id] ?? 0) + 90) % 360 }))
    if (!podeSalvarGiro || giroConfirmado.current[id] !== 'todos') return
    // 2) curadoria: grava no arquivo, por tras (junta cliques seguidos)
    setErroGiro('')
    giroPendente.current[id] = ((giroPendente.current[id] ?? 0) + 90) % 360
    setSalvandoGiro(true)
    clearTimeout(relogioGiro.current[id])
    relogioGiro.current[id] = setTimeout(() => gravarGiro(item, noVisor), 700)
  }

  function algumGiroEmAndamento() {
    return (
      Object.values(giroPendente.current).some((g) => g) ||
      Object.values(gravandoGiro.current).some(Boolean)
    )
  }

  async function gravarGiro(item: ItemSequencia, noVisor: boolean) {
    const id = item.curation_id
    if (gravandoGiro.current[id]) return // termina a atual e depois grava o resto
    const graus = giroPendente.current[id] ?? 0
    giroPendente.current[id] = 0
    if (!graus) {
      setSalvandoGiro(algumGiroEmAndamento())
      return
    }
    gravandoGiro.current[id] = true
    let ok = false
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/ficha/${id}/girar`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ graus }),
      })
      if (resposta.ok) ok = true
      else setErroGiro(await extrairErro(resposta, t('girar.erro')))
    } catch {
      setErroGiro(t('girar.erro'))
    } finally {
      gravandoGiro.current[id] = false
    }
    const original = itensRecebidos.find((i) => i.curation_id === id)?.marcacoes ?? []
    if (ok) {
      // o arquivo (e as marcacoes no banco) agora estao girados
      setMarcacoesGiradas((atual) => ({ ...atual, [id]: girarMarcacoes(atual[id] ?? original, graus as 90 | 180 | 270) }))
      if (noVisor) {
        setGiroSalvoNaTela((atual) => ({ ...atual, [id]: ((atual[id] ?? 0) + graus) % 360 }))
      } else {
        // sem visualizador: troca a imagem pela versao gravada e tira o giro de tela
        setRotacaoTela((atual) => ({ ...atual, [id]: (((atual[id] ?? 0) - graus) % 360 + 360) % 360 }))
        setVersaoArquivo((atual) => ({ ...atual, [id]: (atual[id] ?? 0) + 1 }))
      }
    } else {
      // nao gravou: desfaz o giro mostrado na tela
      if (noVisor) {
        const reaberta = nativo && visores.current.get(id) !== visorGirado.current.get(id)
        for (let k = 0; k < graus / 90 && !reaberta; k++) girarNoVisor(item, -90)
      } else {
        setRotacaoTela((atual) => ({ ...atual, [id]: (((atual[id] ?? 0) - graus) % 360 + 360) % 360 }))
      }
    }
    if (giroPendente.current[id]) void gravarGiro(item, noVisor)
    else setSalvandoGiro(algumGiroEmAndamento())
  }
  const girarImagemRef = useRef<() => void>(() => {})
  girarImagemRef.current = () => void girarImagem(itens[indice])
  useEffect(() => {
    // tecla R com o foco fora do OHIF (dentro dele, o OHIF avisa)
    function aoTeclar(ev: KeyboardEvent) {
      if (estacaoAbertaRef.current) return
      if ((ev.key !== 'r' && ev.key !== 'R') || ev.ctrlKey || ev.metaKey || ev.altKey) return
      const alvo = ev.target as HTMLElement | null
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)) return
      ev.preventDefault()
      girarImagemRef.current()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [])
  useEffect(() => {
    // janela redimensionada: o espaco do quadro de informacoes muda junto
    const reenviar = () => enviarMarcacoesRef.current()
    window.addEventListener('resize', reenviar)
    return () => window.removeEventListener('resize', reenviar)
  }, [])
  useEffect(() => {
    if (!origemOhif) return
    function aoProntoOhif(evento: MessageEvent) {
      if (evento.origin !== origemOhif) return
      const dados = evento.data as { tipo?: unknown } | null
      if (dados && dados.tipo === 'radix-ohif-pronto') enviarMarcacoesRef.current()
      if (dados && dados.tipo === 'radix-tecla-girar') girarImagemRef.current()
      const quadros = (dados as { quadros?: unknown } | null)?.quadros
      if (dados && dados.tipo === 'radix-quadros' && Array.isArray(quadros)) {
        setQuadrosOhif(
          quadros
            .filter((q): q is { x: number; y: number; w: number; h: number } =>
              !!q && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite((q as Record<string, unknown>)[k]))
            )
            .slice(0, 25)
        )
      }
    }
    window.addEventListener('message', aoProntoOhif)
    return () => window.removeEventListener('message', aoProntoOhif)
  }, [origemOhif])

  const atual = itens[indice]
  const seriesValidas = seriesDoItem === atual.curation_id ? series : []
  const estudoAtual = estudoDe(atual.viewer_url)
  // a Estacao abre sozinha com UMA imagem na tela, quando ela e uma tomografia
  // (serie de cortes) e a lista de series dela ja chegou
  const ehTomografia =
    !!infoSerie?.eh_serie && !emGrade && !!estudoAtual && seriesDoItem === atual.curation_id
  // opção A (20/12/2026): a Estação (3D) só abre a pedido; por padrão a
  // tomografia fica no visor Nativo 2D, com o botão "Abrir na Estação".
  const estacaoAberta = ehTomografia && estacaoPedida === atual.curation_id
  estacaoAbertaRef.current = estacaoAberta
  // opção A: ao abrir uma tomografia, o visor padrão passa a ser o Nativo 2D
  // (rola os cortes com a roda). A pessoa ainda pode alternar para o OHIF pelo
  // botão de sempre; ao trocar de tomografia, volta a começar no Nativo.
  useEffect(() => {
    if (ehTomografia) setNativo(true)
  }, [ehTomografia, atual.curation_id])
  const serieAtual = seriesValidas[indiceSerie] ?? null
  const urlBase =
    atual.viewer_url && serieAtual
      ? `${atual.viewer_url}&SeriesInstanceUIDs=${serieAtual.series_instance_uid}`
      : atual.viewer_url
  // Sempre abre sem a coluna "Studies" do OHIF (ver ohif/app-config.template.js):
  // a radiografia fica com a largura toda (o botao do OHIF reabre a coluna)
  const urlComSerie = urlBase
    ? `${urlBase}${urlBase.includes('?') ? '&' : '?'}radixRecolherEstudos=1&radixTeclaR=1`
    : urlBase
  // o giro na tela usa o OHIF quando ele esta aberto; senao, gira a imagem
  ohifAbertoRef.current = emGrade ? !!urlGrade : !!urlComSerie
  // cada vez que o OHIF recarrega (outra pagina/imagem/layout), ele ja abre
  // o arquivo gravado (girado): nada mais a desfazer nas marcacoes
  const chaveOhif = emGrade && urlGrade ? urlGrade : `${atual.curation_id}|${urlComSerie ?? ''}`
  useEffect(() => {
    setGiroSalvoNaTela({})
  }, [chaveOhif, nativo])
  const marcacoes = atual.marcacoes ?? []
  const marcacaoDisponivel = marcacoes.length > 0
  const temMarcacao = (item: ItemSequencia) => (item.marcacoes ?? []).length > 0
  const mostraMarcacaoDe = (item: ItemSequencia) => temMarcacao(item) && marcacoesLigadas.includes(item.curation_id)
  const itensComMarcacao = itens.filter(temMarcacao)
  const todasMarcacoesLigadas =
    itensComMarcacao.length > 0 && itensComMarcacao.every((item) => marcacoesLigadas.includes(item.curation_id))
  const mostrarMarcacao = marcacoesLigadas.includes(atual.curation_id)
  const mostrarMarcacaoEfetivo = mostrarMarcacao && marcacaoDisponivel
  function alternarMarcacaoDe(curationId: number, ligar?: boolean) {
    setMarcacoesLigadas((lista) => {
      const ligada = lista.includes(curationId)
      const novo = ligar ?? !ligada
      if (novo === ligada) return lista
      return novo ? [...lista, curationId] : lista.filter((id) => id !== curationId)
    })
  }
  function alternarTodasMarcacoes(ligar?: boolean) {
    const novo = ligar ?? !todasMarcacoesLigadas
    setMarcacoesLigadas(novo ? itensComMarcacao.map((item) => item.curation_id) : [])
  }

  // Descricao ligada a imagem: mouse sobre "Marcação N" destaca a marcacao
  // dentro do OHIF; clique isola (so ela aparece) - e liga as marcacoes
  // daquela imagem, se estavam desligadas.
  function focarMarcacaoDe(item: ItemSequencia, indiceMarcacao: number | null) {
    const uid = estudoDe(item.viewer_url ?? null)
    setFocoMarcacao(uid && indiceMarcacao !== null ? { uid, indice: indiceMarcacao } : null)
  }
  // so esta marcacao aparece no visor nativo; de novo, ou Esc, volta a mostrar todas
  const [isoladas, setIsoladas] = useState<Record<number, number | null>>({})
  function isolarMarcacaoDe(item: ItemSequencia, indiceMarcacao: number) {
    const uid = estudoDe(item.viewer_url ?? null)
    alternarMarcacaoDe(item.curation_id, true)
    setIsoladas((atual) => ({ ...atual, [item.curation_id]: atual[item.curation_id] === indiceMarcacao ? null : indiceMarcacao }))
    const janela = ohifRef.current?.contentWindow
    if (uid && janela && origemOhif) janela.postMessage({ tipo: 'radix-isolar', uid, indice: indiceMarcacao }, origemOhif)
  }
  // QUADRO DE INFORMACOES AMPLIADO: ocupa metade da area de imagens, do lado
  // que nao cobre a imagem descrita. Com uma coluna so (imagem unica ou uma
  // coluna de imagens) a area de imagens encolhe para a metade esquerda e o
  // quadro fica na direita - imagem de um lado, informacoes do outro.
  const areaRef = useRef<HTMLDivElement>(null)
  const [quadroAmpliado, setQuadroAmpliado] = useState<number | null>(null)
  const itensNaTela = emGrade ? itensPagina : [atual]
  const itemAmpliado = itensNaTela.find((item) => item.curation_id === quadroAmpliado) ?? null
  function ladoQuadro(item: ItemSequencia): 'direita' | 'esquerda' | 'encolher' {
    if (!emGrade || grade.colunas === 1) return 'encolher'
    const coluna = itensPagina.indexOf(item) % grade.colunas
    return coluna < grade.colunas / 2 ? 'direita' : 'esquerda'
  }
  // RDX-319: a tomografia tem a barra de cortes na borda direita. As setas ficam FORA da imagem,
  // uma em cima da outra, como no mosaico; por cima dela, o puxador nao arrastava
  const setasFora = nativo && !emGrade && ehVolumetrica(atual)
  const encolherArea = itemAmpliado !== null && ladoQuadro(itemAmpliado) === 'encolher'
  // OHIF de uma imagem so (fora da grade): a barra dele (altura 52 px) fica
  // livre e o quadro ampliado comeca logo abaixo dela
  const ohifUnico = !emGrade && !!urlComSerie
  const ALTURA_BARRA_OHIF = 56
  // Posicao de cada quadro de imagem DENTRO do OHIF (ele avisa; ver
  // ohif/app-config.template.js): o quadro de informacoes fica exatamente
  // alinhado com eles - mesma linha de cima e de baixo, mesmo tamanho do
  // quadro da imagem do lado oposto (pedido de 20/10/2026).
  const [quadrosOhif, setQuadrosOhif] = useState<{ x: number; y: number; w: number; h: number }[]>([])
  type Retangulo = { left: number; top: number; width: number; height: number }
  // Retangulo (na tela) do quadro de imagem numero k da pagina: com o OHIF,
  // pela posicao que ele informa; sem o OHIF, pela propria celula da grade.
  function retanguloDaCelula(k: number): Retangulo | null {
    const janela = ohifRef.current?.getBoundingClientRect()
    if (janela && quadrosOhif.length > 0 && (ohifUnico || (emGrade && urlGrade))) {
      const quadros = [...quadrosOhif].sort((a, b) => a.y - b.y || a.x - b.x)
      // 30/11/2026 (tomografia): fora da grade, um exame so pode ocupar
      // VARIOS quadros no OHIF (axial, sagital, coronal, 3D). A "imagem" e o
      // conjunto deles; antes o quadro ampliado se encaixava ao lado so do 1o
      // (axial) e cobria o sagital e o painel da tomografia.
      if (!emGrade && quadros.length > 1) {
        const x0 = Math.min(...quadros.map((q) => q.x))
        const y0 = Math.min(...quadros.map((q) => q.y))
        const x1 = Math.max(...quadros.map((q) => q.x + q.w))
        const y1 = Math.max(...quadros.map((q) => q.y + q.h))
        return { left: janela.left + x0, top: janela.top + y0, width: x1 - x0, height: y1 - y0 }
      }
      const q = quadros[emGrade ? k : 0]
      if (q) return { left: janela.left + q.x, top: janela.top + q.y, width: q.w, height: q.h }
    }
    if (emGrade) {
      const el = areaRef.current?.querySelector(`[data-celula="${k}"]`)
      const r = el?.getBoundingClientRect()
      if (r) return { left: r.left, top: r.top, width: r.width, height: r.height }
    }
    return null
  }
  const posicaoNaPagina = (item: ItemSequencia) => (emGrade ? itensPagina.indexOf(item) : 0)
  // Celula VIZINHA na mesma linha onde o quadro ampliado se encaixa (pedido
  // de 20/10/2026): a da direita; na ultima coluna, a da esquerda.
  // 1x3: esquerda -> meio, meio -> direita, direita -> meio.
  // 2x2: sup. esq. -> sup. dir., inf. dir. -> inf. esq. (sempre na mesma linha).
  function celulaVizinha(k: number): number {
    const coluna = k % grade.colunas
    return coluna + 1 < grade.colunas ? k + 1 : k - 1
  }
  // "Expandir" de Minhas imagens: a descricao ja abre ampliada ao lado
  useEffect(() => {
    if (descricaoAoLado && !emGrade) setQuadroAmpliado(atual.curation_id)
  }, [descricaoAoLado, emGrade, atual.curation_id])
  useEffect(() => {
    // trocou de pagina/imagem/layout e a imagem ampliada saiu da tela
    // (ponto 08: com a descricao ao lado, o quadro passa para a nova imagem -
    // o efeito de cima ja cuida; aqui nao pode fechar, senao o layout se perde)
    if (descricaoAoLado && !emGrade) return
    if (quadroAmpliado !== null && !itemAmpliado) setQuadroAmpliado(null)
  }, [quadroAmpliado, itemAmpliado, descricaoAoLado, emGrade])
  function areaAmpliadaDe(item: ItemSequencia) {
    return (): Retangulo | null => {
      const r = areaRef.current?.getBoundingClientRect()
      if (!r) return null
      const VAO = 8
      if (ladoQuadro(item) !== 'encolher') {
        // varias imagens lado a lado: encaixa EXATAMENTE na celula vizinha
        const vizinha = retanguloDaCelula(celulaVizinha(posicaoNaPagina(item)))
        if (vizinha) return vizinha
      } else {
        // uma imagem (ou uma coluna): ocupa o espaco a direita dela, mesma
        // altura e mesma margem que ela tem a esquerda
        const propria = retanguloDaCelula(posicaoNaPagina(item))
        if (propria && (ohifUnico || (emGrade && urlGrade))) {
          const direita = propria.left + propria.width
          const margem = Math.max(0, propria.left - r.left)
          return { left: direita + VAO, top: propria.top, width: Math.max(200, r.right - margem - direita - VAO), height: propria.height }
        }
      }
      // sem as posicoes do OHIF: metade da area, abaixo da barra de ferramentas
      const metade = r.width / 2
      const esquerda = ladoQuadro(item) === 'esquerda'
      const abaixoDaBarra = ohifUnico || (emGrade && !!urlGrade) ? ALTURA_BARRA_OHIF : 0
      return {
        left: Math.round(esquerda ? r.left + VAO : r.left + metade + 4),
        top: Math.round(r.top + VAO + abaixoDaBarra),
        width: Math.round(metade - 12),
        height: Math.round(r.height - 16 - abaixoDaBarra),
      }
    }
  }
  // Quadro de informacoes NORMAL (clique no "i"): enquadrado em cima da
  // propria imagem, do mesmo tamanho dela.
  function areaPropriaDe(item: ItemSequencia) {
    return (): Retangulo | null => {
      const propria = retanguloDaCelula(posicaoNaPagina(item))
      if (propria) return propria
      const r = areaRef.current?.getBoundingClientRect()
      if (!r) return null
      const abaixoDaBarra = ohifUnico ? ALTURA_BARRA_OHIF : 0
      return { left: r.left + 8, top: r.top + 8 + abaixoDaBarra, width: r.width - 16, height: r.height - 16 - abaixoDaBarra }
    }
  }
  // Moldura UNICA em volta da imagem e do seu quadro ampliado: os dois se
  // leem como uma coisa so.
  const molduraConjunta = (): Retangulo | null => {
    if (!itemAmpliado) return null
    const quadro = areaAmpliadaDe(itemAmpliado)()
    const imagem = retanguloDaCelula(posicaoNaPagina(itemAmpliado))
    if (!quadro || !imagem) return null
    const left = Math.min(quadro.left, imagem.left)
    const top = Math.min(quadro.top, imagem.top)
    const right = Math.max(quadro.left + quadro.width, imagem.left + imagem.width)
    const bottom = Math.max(quadro.top + quadro.height, imagem.top + imagem.height)
    return { left, top, width: right - left, height: bottom - top }
  }

  /** o que todo visor nativo desta tela recebe, sozinho ou no mosaico */
  function propsNativo(item: ItemSequencia) {
    const { curador, locais } = marcacoesNoArquivoAberto(item)
    return {
      ref: guardarVisor(item.curation_id),
      imagemId: item.orthanc_reference_id,
      marcacoes: curador,
      marcacoesSugeridas: locais,
      mostrarMarcacoes: mostraMarcacaoDe(item),
      holofote,
      focoMarcacao: focoMarcacao?.uid === estudoDe(item.viewer_url) ? focoMarcacao?.indice : null,
      marcacaoIsolada: isoladas[item.curation_id] ?? null,
      aoIsolarMarcacao: (i: number) => isolarMarcacaoDe(item, i),
      // chamado a cada carga: o visor passou a ter o arquivo gravado, ja girado
      aoInfoCalibracao: () => setGiroSalvoNaTela((atual) => (atual[item.curation_id] ? { ...atual, [item.curation_id]: 0 } : atual)),
    }
  }

  function propsSelos(item: ItemSequencia) {
    return {
      ampliado: quadroAmpliado === item.curation_id,
      onAmpliar: (v: boolean) => setQuadroAmpliado(v ? item.curation_id : null),
      areaAmpliada: areaAmpliadaDe(item),
      areaPropria: areaPropriaDe(item),
      item,
      ligada: mostraMarcacaoDe(item),
      onAlternar: () => alternarMarcacaoDe(item.curation_id),
      onFocoMarcacao: (i: number | null) => focarMarcacaoDe(item, i),
      onIsolarMarcacao: (i: number) => isolarMarcacaoDe(item, i),
      holofote,
      onAlternarHolofote: () => setHolofote((v) => !v),
      onGirar: () => {
        setIndice(itens.indexOf(item))
        void girarImagem(item)
      },
      girando: salvandoGiro,
      dicaGirar: podeSalvarGiro ? t('girar.salvarDica') : t('girar.dicaR'),
      // ponto 10: com uma imagem por tela, "Compartilhar" fica na barra de
      // acoes; na grade (varias imagens) continua no quadro de cada imagem
      semCompartilhar: !emGrade,
    }
  }

  useEffect(() => {
    setMensagem('')
    setErro('')
    setJaSalvo(false)
    setInfoSerie(null)
    setIndiceSerie(0)
    setMarcacaoPreviewUrl('')

    let cancelado = false
    let urlObjetoMarcacao = ''
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${atual.curation_id}/serie-info`, {
      credentials: 'include',
    })
      .then((resposta) => (resposta.ok ? resposta.json() : null))
      .then((dados) => {
        if (dados && !cancelado) setInfoSerie(dados)
      })
      .catch(() => {
        // sem essa informacao, a tela continua mostrando o download simples
      })

    if (atual.viewer_url) {
      const curationIdDaBusca = atual.curation_id
      fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${curationIdDaBusca}/series`, {
        credentials: 'include',
      })
        .then((resposta) => (resposta.ok ? resposta.json() : null))
        .then((dados) => {
          if (dados?.series && !cancelado) {
            setSeries(dados.series)
            setSeriesDoItem(curationIdDaBusca)
            setIndiceSerie(Math.max(0, (dados.series as SerieEstudo[]).findIndex((s) => s.da_imagem)))
          }
        })
        .catch(() => {
          // sem essa informacao, a navegacao entre series fica indisponivel
        })
    }

    // Baixa a imagem da marcacao ANTECIPADAMENTE, assim que o estudo abre -
    // antes, esse download (varios MB) so comecava no instante em que o
    // usuario ligava "Mostrar marcação", o que deixava a troca visivelmente
    // lenta. Com isso, quando o checkbox e marcado a imagem geralmente ja
    // esta pronta.
    if ((atual.marcacoes ?? []).length > 0) {
      fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${atual.curation_id}/preview`, {
        credentials: 'include',
      })
        .then((resposta) => (resposta.ok ? resposta.blob() : null))
        .then((blob) => {
          if (blob && !cancelado) {
            urlObjetoMarcacao = URL.createObjectURL(blob)
            setMarcacaoPreviewUrl(urlObjetoMarcacao)
          }
        })
        .catch(() => {
          // sem pre-carregamento, o componente busca a imagem na hora de mostrar
        })
    }

    return () => {
      cancelado = true
      if (urlObjetoMarcacao) URL.revokeObjectURL(urlObjetoMarcacao)
    }
  }, [indice])

  useEffect(() => {
    function aoMudarTelaCheia() {
      setTelaCheia(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', aoMudarTelaCheia)
    aoMudarTelaCheia()
    // Abre JA em tela cheia. O navegador so permite isso logo depois de um
    // clique da pessoa - como o visualizador abre a partir de um clique
    // ("Ver imagens selecionadas", miniatura...), o pedido feito aqui, na
    // abertura, normalmente e aceito. Se o navegador recusar, a tela abre
    // normal e o botao "Tela cheia" continua disponivel.
    const painel = containerRef.current
    // 30/11/2026 (pedido do Luciano: "deve abrir em tela cheia"): quando o
    // navegador recusa (o clique que abriu ja "venceu" - ex.: a tomografia
    // demorou a carregar), a tela cheia entra no PRIMEIRO clique ou tecla
    // dentro do visualizador. So uma vez: quem sair da tela cheia fica fora.
    let segundaChance: ((ev: Event) => void) | null = null
    function tirarSegundaChance() {
      if (painel && segundaChance) {
        painel.removeEventListener('pointerdown', segundaChance, true)
        painel.removeEventListener('keydown', segundaChance, true)
      }
      segundaChance = null
    }
    if (painel && document.fullscreenElement !== painel && painel.requestFullscreen) {
      painel.requestFullscreen().catch(() => {
        // recusado pelo navegador: tenta de novo no primeiro gesto da pessoa
        segundaChance = (ev: Event) => {
          tirarSegundaChance()
          // o proprio botao "Tela cheia" ja faz isso (nao pedir duas vezes)
          if ((ev.target as HTMLElement | null)?.closest?.('[data-tela-cheia]')) return
          if (!document.fullscreenElement) painel.requestFullscreen().catch(() => undefined)
        }
        painel.addEventListener('pointerdown', segundaChance, true)
        painel.addEventListener('keydown', segundaChance, true)
      })
    }
    return () => {
      document.removeEventListener('fullscreenchange', aoMudarTelaCheia)
      tirarSegundaChance()
    }
  }, [])

  // refeita a cada desenho (RDX-311): presa a imagem escolhida, ela seguia com o layout e as
  // marcacoes de antes, e a seta nao saia da pagina depois de trocar de layout
  const aoTeclarRef = useRef<(evento: KeyboardEvent) => void>(() => {})
  aoTeclarRef.current = (evento) => {
    if (estacaoAbertaRef.current) return
    if (evento.key === 'Escape') {
      if (nativo && itensNaTela.some((i) => (isoladas[i.curation_id] ?? null) !== null)) setIsoladas({}) // volta a mostrar todas
      else if (!document.fullscreenElement) onFechar()
      return
    }
    // quem escreve, ou passa os cortes na barra, usa as setas ali
    const alvo = evento.target as HTMLElement | null
    if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)) return
    if (evento.key === 'ArrowRight') irParaProxima()
    else if (evento.key === 'ArrowLeft') irParaAnterior()
    else if ((evento.key === 'k' || evento.key === 'K') && !evento.ctrlKey && !evento.metaKey && !evento.altKey) alternarTodasMarcacoes()
  }
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => aoTeclarRef.current(evento)
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [])

  async function alternarTelaCheia() {
    if (!document.fullscreenElement) {
      await containerRef.current?.requestFullscreen()
    } else {
      await document.exitFullscreen()
    }
  }

  // Em grade, as setas avancam/voltam uma "pagina" inteira de imagens.
  function irParaAnterior() {
    if (emGrade) {
      setIndice((i) => Math.max(0, Math.floor(i / celulas) * celulas - celulas))
      return
    }
    setIndice((i) => (i > 0 ? i - 1 : i))
  }

  function irParaProxima() {
    if (emGrade) {
      setIndice((i) => {
        const proxima = Math.floor(i / celulas) * celulas + celulas
        return proxima < itens.length ? proxima : i
      })
      return
    }
    setIndice((i) => (i < itens.length - 1 ? i + 1 : i))
  }

  function irParaSerieAnterior() {
    setIndiceSerie((i) => (i > 0 ? i - 1 : i))
  }

  function irParaProximaSerie() {
    setIndiceSerie((i) => (i < seriesValidas.length - 1 ? i + 1 : i))
  }

  async function baixarArquivo(
    caminho: string,
    nomeArquivo: string,
    setCarregando: (valor: boolean) => void
  ) {
    setCarregando(true)
    setErro('')
    setDownloadComFalha(null)
    const repetir = () => baixarArquivo(caminho, nomeArquivo, setCarregando)
    try {
      // leitura: se o servidor estiver reiniciando (502/503/504) ou a rede
      // piscar, tenta sozinho mais 2 vezes antes de mostrar o erro
      const resposta = await lerComRepeticao(`${process.env.NEXT_PUBLIC_API_URL}${caminho}`, {
        credentials: 'include',
      })
      if (!resposta.ok) {
        if (errouServidor(resposta.status)) {
          setErro(t('erroBaixarServidor'))
          setDownloadComFalha(() => repetir)
        } else {
          setErro(t('erroBaixar'))
        }
        return
      }
      const blob = await resposta.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = nomeArquivo
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch {
      setErro(t('erroBaixarServidor'))
      setDownloadComFalha(() => repetir)
    } finally {
      setCarregando(false)
    }
  }

  function baixarUnico() {
    // Se "Mostrar marcação" (esta imagem ou todas) estiver ligado e a
    // imagem atual tiver marcacao, o arquivo baixado ja vem com a
    // marcacao do curador desenhada nele (com_marcacao=true) - assim o
    // arquivo salvo no computador mostra a mesma coisa que estava na tela,
    // em vez da imagem crua.
    const sufixo = mostrarMarcacaoEfetivo ? '?com_marcacao=true' : ''
    void baixarArquivo(
      `/search/${atual.curation_id}/preview${sufixo}`,
      `radix-imago-${atual.curation_id}.png`,
      setBaixandoUnico
    )
  }

  function baixarZipImagens() {
    // Sem com_marcacao aqui de proposito: a marcacao do curador e um
    // desenho relativo a UMA imagem representativa do caso, nao a cada
    // corte da serie - aplicar a mesma marcacao em todos os cortes do ZIP
    // ficaria no lugar errado na maioria deles.
    void baixarArquivo(
      `/search/${atual.curation_id}/download/imagens.zip`,
      `radix-imago-${atual.curation_id}-imagens.zip`,
      setBaixandoImagens
    )
  }

  function baixarZipDicom() {
    void baixarArquivo(
      `/search/${atual.curation_id}/download/dicom.zip`,
      `radix-imago-${atual.curation_id}-dicom.zip`,
      setBaixandoDicom
    )
  }

  async function salvarNoUsuario() {
    setSalvando(true)
    setErro('')
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/saved-images/${atual.curation_id}`, {
        method: 'POST',
        credentials: 'include',
      })
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        setErro(await extrairErro(resposta, t('erroSalvar')))
        return
      }
      setJaSalvo(true)
      setMensagem(t('imagemSalva'))
    } catch {
      setErro(t('erroSalvar'))
    } finally {
      setSalvando(false)
    }
  }

  async function enviarPorEmail() {
    // extra da auditoria (01/11/2026): confirma ANTES de enviar
    const confirmou = await pedirConfirmacao({
      titulo: t('confirmarEmailTitulo'),
      texto: t('confirmarEmailUma'),
      botao: t('simEnviar'),
      cancelar: t('cancelarEnvio'),
    })
    if (!confirmou) return
    setEnviando(true)
    setErro('')
    try {
      // Mesma regra do download: se a marcacao estiver sendo mostrada na
      // tela, o e-mail sai com a marcacao ja desenhada na imagem.
      const sufixo = mostrarMarcacaoEfetivo ? '?com_marcacao=true' : ''
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/search/${atual.curation_id}/send-email${sufixo}`,
        {
          method: 'POST',
          credentials: 'include',
        }
      )
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        setErro(await extrairErro(resposta, t('erroEnviarEmail')))
        return
      }
      const dados = await resposta.json()
      setMensagem(dados.mensagem ?? t('emailEnviado'))
    } catch {
      setErro(t('erroEnviarEmail'))
    } finally {
      setEnviando(false)
    }
  }

  // grupos de Imprimir e da prancha (dentro de Imprimir, Baixar e E-mail)
  const gruposPrancha = [
    { chave: 'todas', rotulo: t('impressao.todas'), itens: itens },
    { chave: 'tela', rotulo: t('impressao.daTela'), itens: emGrade ? itensPagina : [atual] },
  ]

  // barra de acoes da tomografia DENTRO da Estacao: as mesmas acoes (e as
  // mesmas regras) da barra do visualizador
  const ocupado = baixandoImagens || baixandoDicom ? t('baixando') : salvando ? t('salvando') : enviando ? t('enviando') : ''
  const avisoTomografia = { texto: erro || ocupado || mensagem || '', falha: !!erro }
  const acoesTomografia = (
    <>
      {/* 05/12/2026 (Documento Mestre 7.1): sem icone de impressao separado -
          imprimir fica na prancha do "Salvar como" */}
      <BotaoSalvar grupos={gruposPrancha} enxuto />
      <button type="button" onClick={baixarZipImagens} disabled={baixandoImagens} className={CLASSE_BOTAO_COMPACTO}
        title={t('baixarImagensZip', { total: infoSerie?.total_cortes ?? 0 })}>
        {baixandoImagens ? t('baixando') : tEstacao('baixarImagensCurto')}
      </button>
      <button type="button" onClick={baixarZipDicom} disabled={baixandoDicom} className={CLASSE_BOTAO_COMPACTO} title={t('baixarDicomZip')}>
        {baixandoDicom ? t('baixando') : tEstacao('baixarDicomCurto')}
      </button>
      <button type="button" onClick={salvarNoUsuario} disabled={salvando || jaSalvo} className={CLASSE_BOTAO_COMPACTO}>
        {jaSalvo ? t('salva') : salvando ? t('salvando') : t('salvarNoUsuario')}
      </button>
      <BotaoEnviar
        rotulo={enviando ? t('enviando') : undefined}
        desativado={enviando}
        grupos={gruposPrancha}
        outraPessoa={(fechar) => <CompartilharImagem key={atual.curation_id} curationId={atual.curation_id} embutido={fechar} />}
        paraBaixo
        className={`${CLASSE_BOTAO_COMPACTO} inline-flex items-center gap-1.5`}
      />
    </>
  )

  // com a Estacao aberta, o visualizador por tras nao desenha nada (nem o
  // OHIF, nem o quadro de informacoes ampliado, que ficaria por cima dela)
  if (estacaoAberta && estudoAtual) {
    return (
      <div ref={containerRef} className="fixed inset-0 z-50 isolate bg-base">
        {quadroConfirmacao}
        <EstacaoTrabalho
          key={atual.curation_id}
          estudo={estudoAtual}
          curationId={atual.curation_id}
          orthancReferenceId={atual.orthanc_reference_id}
          podeWorkstation={podeWorkstation}
          podePublicar={['curador', 'administrador'].includes(String(sessaoAtual?.perfil))}
          serieInicial={serieAtual?.series_instance_uid ?? null}
          podeGerarSerie={['curador', 'administrador'].includes(String(sessaoAtual?.perfil))}
          onVoltar={() => setEstacaoPedida(null)}
          rotuloVoltar={tEstacao('voltarVisualizador')}
          navegacao={itens.length > 1 ? {
            posicao: `${indice + 1}/${itens.length}`,
            anterior: indice > 0 ? irParaAnterior : undefined,
            proxima: indice < itens.length - 1 ? irParaProxima : undefined,
          } : undefined}
          barraAcoes={acoesTomografia}
          avisoAcoes={avisoTomografia}
          painelFicha={
            <EtiquetaMarcacoes item={atual} painel curationId={atual.curation_id} compartilhamento={atual.compartilhamento} semCompartilhar />
          }
        />
      </div>
    )
  }

  return (
    <div ref={containerRef} className="fixed inset-0 z-50 isolate flex flex-col bg-base">
      {/* Mesmo padrao visual das demais telas: mapa-mundi discreto (modo
          leitura) ao fundo. Fica DENTRO deste painel (que cobre a tela e
          tambem e o elemento que entra em tela cheia), atras de tudo. As
          areas das imagens continuam pretas, para a leitura. */}
      <FundoMapaMundi intensidade="leitura" />
      {quadroConfirmacao}
      <div className="relative z-40 flex flex-wrap items-center justify-between gap-2 border-b border-base-border bg-base/60 px-3 py-2 backdrop-blur-md sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-4">
          {/* Este visualizador cobre a tela inteira (fixed inset-0), inclusive
              a Topbar (onde a logo normalmente aparece) - por isso ela e
              repetida aqui, na variante "escuro". Esta tela acompanha o
              alternador de tema claro/escuro (botao <ThemeToggle> abaixo),
              igual as outras telas do sistema - por isso o fundo (bg-base) e
              os textos usam as variaveis de tema, em vez de cores fixas. */}
          {/* no celular a logo sai para sobrar espaco (Fase 2, 10/11/2026) */}
          <div className="hidden sm:block">
            <Logo variante="escuro" />
          </div>
          <div className="text-sm text-slate-300">
            {t('imagemPrefixo')} <span className="font-semibold text-ink">#{atual.numero}</span>{' '}
            <span className="hidden text-slate-500 sm:inline">
              {emGrade
                ? t('paginaDeSelecionadas', {
                    de: inicioPagina + 1,
                    ate: inicioPagina + itensPagina.length,
                    total: itens.length,
                  })
                : t('deSelecionadas', { indice: indice + 1, total: itens.length })}
            </span>
            {seriesValidas.length > 1 && (
              <span className="text-slate-500">
                {' '}
                {t('serieDe', { indice: indiceSerie + 1, total: seriesValidas.length })}
                {serieAtual?.total_instancias ? ` ${t('cortes', { total: serieAtual.total_instancias })}` : ''}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* O botao "Marcações do curador" do topo saiu (pedido de
              20/10/2026): cada imagem tem o proprio selo de marcacoes no
              canto. A tecla K continua ligando/desligando todas. */}
          {itens.length > 1 && <SeletorLayout grade={grade} onEscolher={escolherGrade} onAbrir={() => setQuadroAmpliado(null)} />}
          <ThemeToggle />
          <button
            type="button"
            onClick={alternarTelaCheia}
            data-tela-cheia
            aria-label={telaCheia ? t('sairTelaCheia') : t('telaCheia')}
            className="rounded-full border border-base-border px-3 py-1.5 text-sm text-slate-300 hover:border-brand hover:text-brand-300"
          >
            {telaCheia ? `⛶ ${t('sairTelaCheia')}` : `⛶ ${t('telaCheia')}`}
          </button>
          <button
            type="button"
            onClick={onFechar}
            aria-label={t('fechar')}
            className="rounded-full border border-base-border px-3 py-1.5 text-sm text-slate-300 hover:border-brand hover:text-brand-300"
          >
            ✕ {t('fechar')}
          </button>
        </div>
      </div>

      <div
        ref={areaRef}
        className="relative flex flex-1 items-center justify-center overflow-hidden transition-[padding] duration-200"
        // Quadro de informacoes na metade direita: com o OHIF, o visualizador
        // continua com a largura toda (barra de ferramentas de ponta a ponta)
        // e o proprio OHIF encolhe so a area das imagens (espacoDireita). Sem o
        // OHIF, a area encolhe para a metade esquerda - isso vale para a imagem
        // estatica (sem estudo) E para o visor nativo (que, ao contrario do
        // OHIF, nao se encolhe sozinho; sem isto a radiografia ficava cortada
        // atras do quadro).
        style={encolherArea && (!ohifUnico || nativo) ? { paddingRight: '50%' } : undefined}
      >
        {/* Seta de voltar (pagina/imagem anterior), colada na borda esquerda. */}
        <div
          className={`absolute left-2 z-30 flex items-center gap-1.5 ${setasFora ? 'flex-col sm:left-2.5' : 'sm:left-6'}`}
        >
          <button
            type="button"
            onClick={irParaAnterior}
            disabled={emGrade ? inicioPagina === 0 : indice === 0}
            aria-label={t('estudoAnteriorAria')}
            title={t('estudoAnterior')}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-xl text-white ring-1 ring-inset ring-white/30 hover:bg-black/90 disabled:opacity-40"
          >
            «
          </button>
          {seriesValidas.length > 1 && (
            <button
              type="button"
              onClick={irParaSerieAnterior}
              disabled={indiceSerie === 0}
              aria-label={t('serieAnterior')}
              title={t('serieAnteriorTitulo')}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-2xl text-white ring-1 ring-inset ring-white/30 hover:bg-black/90 disabled:opacity-40"
            >
              ‹
            </button>
          )}
        </div>

        {nativo && podeNativoGrade ? (
          // GRID NATIVO: uma grade CSS de visores nativos, um por estudo, cada um com
          // suas marcacoes. Trocar de layout abre de novo os quadros (a "key"), como no
          // OHIF: as marcacoes e o giro ja gravado voltam a partir do arquivo.
          <div
            key={urlGrade}
            className="grid h-full w-full gap-1 px-14 sm:px-16"
            style={{
              gridTemplateColumns: `repeat(${grade.colunas}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${grade.linhas}, minmax(0, 1fr))`,
            }}
          >
            {itensPagina.map((item, k) => {
              const est = estudoDe(item.viewer_url)
              const idx = inicioPagina + k
              const ativa = idx === indice
              return (
                // tocar em qualquer ponto do quadro o escolhe: os dados embaixo, a tecla R e,
                // com muitas imagens, a barra de ferramentas passam a ser os dele
                <div
                  key={item.curation_id}
                  data-celula={k}
                  data-ativa={ativa || undefined}
                  onPointerDownCapture={() => setIndice(idx)}
                  onFocusCapture={() => setIndice(idx)}
                  // clique duplo na imagem: so ela (nao nos botoes, onde dois cliques sao dois giros)
                  onDoubleClick={(e) => {
                    // o quadro de informacoes abre fora da celula, mas o evento dele chega aqui
                    const alvo = e.target as HTMLElement
                    if (e.currentTarget.contains(alvo) && !alvo.closest('button, input, g')) escolherGrade({ linhas: 1, colunas: 1 })
                  }}
                  className="relative min-h-0 min-w-0 overflow-hidden rounded-md bg-black"
                >
                  {est && (
                    <VisualizadorNativo2D
                      estudo={est}
                      serie={null}
                      barraLarga
                      recolhivel={false}
                      barraOculta={celulas > MAX_BARRAS && !ativa}
                      {...propsNativo(item)}
                    />
                  )}
                  <span className="pointer-events-none absolute left-2 top-2 z-10 rounded-sm bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-sky-300">
                    #{item.numero}
                  </span>
                  {ativa && <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 rounded-md ring-2 ring-inset ring-brand/80" />}
                  <SelosImagem {...propsSelos(item)} className="bottom-2 right-2" />
                </div>
              )
            })}
          </div>
        ) : emGrade && urlGrade ? (
          // UMA tela, um visualizador: o OHIF divide a propria area de
          // imagens na grade escolhida (ver montarUrlGrade). A "key" faz o
          // OHIF recarregar so quando muda a pagina ou o layout.
          <div className="relative h-full w-full px-14 sm:px-16">
            <iframe
              ref={ohifRef}
              key={urlGrade}
              src={urlGrade}
              referrerPolicy="origin"
              title={t('layout.visualizadorGradeTitulo', { total: itensPagina.length })}
              className="h-full w-full border-0 bg-black"
            />
            {/* Selos de marcacao no canto de cada quadro do OHIF. O OHIF
                roda em outra origem e nao deixa colocar nada DENTRO dele,
                entao esta camada transparente repete a mesma grade por
                cima, descontando a barra de ferramentas do OHIF (topo) e
                as faixas laterais estreitas. So os selos recebem clique. */}
            <div
              className="pointer-events-none absolute inset-y-0 left-14 right-14 grid pb-1 pl-10 pr-10 pt-[52px] sm:left-16 sm:right-16"
              style={{ gridTemplateColumns: `repeat(${grade.colunas}, minmax(0,1fr))`, gridTemplateRows: `repeat(${grade.linhas}, minmax(0,1fr))` }}
            >
              {itensPagina.map((item) => (
                <div key={item.curation_id} className="relative">
                  <SelosImagem {...propsSelos(item)} className="right-9 top-2" />
                </div>
              ))}
            </div>
          </div>
        ) : emGrade ? (
          // Sem OHIF (ou com a marcacao do curador ligada): as imagens da
          // pagina numa UNICA area preta, separadas so por linhas finas -
          // sem molduras nem barras por imagem. Clique escolhe a imagem
          // (dados embaixo); clique duplo abre so ela (layout de 1).
          <div className="h-full w-full px-14 sm:px-16">
            <div
              className="grid h-full w-full gap-px overflow-hidden bg-white/10"
              style={{ gridTemplateColumns: `repeat(${grade.colunas}, minmax(0,1fr))`, gridTemplateRows: `repeat(${grade.linhas}, minmax(0,1fr))` }}
            >
              {Array.from({ length: celulas }, (_, k) => {
                const idx = inicioPagina + k
                const item = itens[idx]
                if (!item) return <div key={`vazio-${k}`} data-celula={k} className="bg-black" />
                const ativa = idx === indice
                return (
                  <div
                    key={item.curation_id}
                    data-celula={k}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setIndice(idx)
                    }}
                    onClick={() => setIndice(idx)}
                    onDoubleClick={(e) => {
                      if (!e.currentTarget.contains(e.target as Node)) return // veio do quadro de informacoes
                      setIndice(idx)
                      escolherGrade({ linhas: 1, colunas: 1 })
                    }}
                    title={t('layout.celulaDica')}
                    aria-label={t('irParaImagem', { numero: item.numero })}
                    aria-pressed={ativa}
                    className={`relative flex min-h-0 min-w-0 items-center justify-center bg-black ${ativa ? 'ring-2 ring-inset ring-brand/80' : ''}`}
                  >
                    <div
                      key={versaoArquivo[item.curation_id] ?? 0}
                      className="flex h-full w-full items-center justify-center transition-transform duration-200"
                      style={rotacaoTela[item.curation_id] ? { transform: `rotate(${rotacaoTela[item.curation_id]}deg)` } : undefined}
                    >
                    {mostraMarcacaoDe(item) ? (
                      <ImagemPrincipalMarcada
                        curationId={item.curation_id}
                        alt={item.descricao_didatica ?? t('imagemNumero', { numero: item.numero })}
                        marcacoes={item.marcacoes ?? []}
                        srcPreCarregado={ativa ? marcacaoPreviewUrl : undefined}
                      />
                    ) : (
                      <MiniaturaImagem
                        curationId={item.curation_id}
                        alt={item.descricao_didatica ?? t('imagemNumero', { numero: item.numero })}
                        className="max-h-full max-w-full object-contain"
                      />
                    )}
                    </div>
                    {/* etiqueta discreta no canto, como nos PACS */}
                    <span className="pointer-events-none absolute left-2 top-2 rounded-sm bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-brand-300">
                      #{item.numero}
                    </span>
                    <SelosImagem {...propsSelos(item)} className="right-2 top-2" />
                  </div>
                )
              })}
            </div>
          </div>
        ) : nativo && estudoAtual ? (
          // VISOR NATIVO (beta, so imagem unica): desenha a imagem e as
          // marcacoes do curador com o Cornerstone, no lugar do OHIF.
          <div className={`relative h-full w-full flex-1 ${setasFora ? 'pr-14 sm:px-16' : ''}`}>
            <VisualizadorNativo2D
              key={`nativo-${atual.curation_id}`}
              estudo={estudoAtual}
              serie={serieAtual?.series_instance_uid ?? null}
              {...propsNativo(atual)}
            />
          </div>
        ) : urlComSerie ? (
          // As marcacoes do curador sao desenhadas DENTRO do OHIF (ver
          // ohif/app-config.template.js): a imagem e a mesma com ou sem
          // marcacao, so as formas aparecem/somem.
          <iframe
            ref={ohifRef}
            key={chaveOhif}
            src={urlComSerie}
            referrerPolicy="origin"
            title={t('visualizadorOhifTitulo', { numero: atual.numero })}
            className="h-full w-full flex-1 border-0"
          />
        ) : (
          <div
            key={`${atual.curation_id}|${versaoArquivo[atual.curation_id] ?? 0}`}
            className="flex h-full w-full items-center justify-center transition-transform duration-200"
            style={rotacaoTela[atual.curation_id] ? { transform: `rotate(${rotacaoTela[atual.curation_id]}deg)` } : undefined}
          >
            {mostrarMarcacaoEfetivo ? (
              <ImagemPrincipalMarcada
                curationId={atual.curation_id}
                alt={atual.descricao_didatica ?? t('imagemNumero', { numero: atual.numero })}
                marcacoes={marcacoes}
                srcPreCarregado={marcacaoPreviewUrl}
              />
            ) : (
              <MiniaturaImagem
                curationId={atual.curation_id}
                alt={atual.descricao_didatica ?? t('imagemNumero', { numero: atual.numero })}
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            )}
          </div>
        )}

        {/* alternador OHIF x nativo */}
        {((!emGrade && estudoAtual) || podeNativoGrade) && (
          <button
            type="button"
            onClick={() => setNativo((v) => !v)}
            aria-pressed={nativo}
            title={nativo ? tToggle('usarOhif') : tToggle('usarNativo')}
            className={`absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold backdrop-blur-sm transition ${
              nativo ? 'border-sky-400 bg-sky-500 text-white' : 'border-sky-400/60 bg-sky-400/15 text-sky-200 hover:bg-sky-400/25'
            }`}
          >
            {nativo ? tToggle('ohifRotulo') : tToggle('nativoRotulo')}
            {!nativo && <span className="rounded-sm bg-sky-400/30 px-1 text-[10px] uppercase">{tToggle('beta')}</span>}
          </button>
        )}

        {/* Selo das marcacoes do curador no canto da imagem (layout de 1) */}
        {!emGrade && (
          <SelosImagem
            {...propsSelos(atual)}
            className={
              encolherArea
                ? urlComSerie
                  ? 'right-[calc(50%+6rem)] top-[60px]'
                  : 'right-[calc(50%+5rem)] top-3'
                : urlComSerie
                  ? 'right-24 top-[60px]'
                  : 'right-20 top-3'
            }
          />
        )}

        {/* Lembrete dos atalhos de teclado do proprio visualizador OHIF
            (nao e algo que a gente controla - sao atalhos que ja existem
            dentro dele) - so aparece quando o OHIF esta de fato na tela
            (nao faz sentido com a imagem com marcacao ou sem estudo). "R"
            gira a imagem 90 graus e "I" inverte a janela (troca claro por
            escuro, como um negativo de raio-x) - cada atalho numa linha,
            com a letra dentro de um "selo" solido colorido (como uma tecla
            de teclado) em vez de so texto colorido - mais facil de ver, e
            resolve a letra "R" não aparecendo direito antes. Do lado
            esquerdo da imagem - quando a fila estiver visivel, empurrado
            pra depois dela (mesma logica da seta « de voltar), senao fica
            colado na borda. */}
        {/* BUG-29 (06/12/2026): com o quadro da curadoria aberto na metade
            direita, as setas ficam ao lado dele (antes ficavam por baixo e o
            clique nao chegava ao botao) */}
        <div className={`absolute z-10 flex items-center gap-1.5 ${setasFora ? 'flex-col' : ''} ${encolherArea ? 'right-[calc(50%+0.5rem)]' : setasFora ? 'right-1.5 sm:right-2.5' : 'right-2 sm:right-6'}`}>
          {seriesValidas.length > 1 && (
            <button
              type="button"
              onClick={irParaProximaSerie}
              disabled={indiceSerie === seriesValidas.length - 1}
              aria-label={t('proximaSerie')}
              title={t('proximaSerieTitulo')}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-2xl text-white ring-1 ring-inset ring-white/30 hover:bg-black/90 disabled:opacity-40"
            >
              ›
            </button>
          )}
          <button
            type="button"
            onClick={irParaProxima}
            disabled={emGrade ? inicioPagina + celulas >= itens.length : indice === itens.length - 1}
            aria-label={t('proximoEstudo')}
            title={t('proximoEstudoTitulo')}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70 text-xl text-white ring-1 ring-inset ring-white/30 hover:bg-black/90 disabled:opacity-40"
          >
            »
          </button>
        </div>

        {/* Anotacoes pessoais de estudo - qualquer usuario pode clicar em
            "+ Anotação" e marcar um ponto na imagem com uma nota colorida.
            Fica por cima de tudo (inclusive do visualizador OHIF, que roda
            num iframe) sem atrapalhar a navegacao normal - ver comentario
            dentro do proprio componente pra entender por que precisa desse
            botao em vez de so botao direito do mouse. */}
        {/* Anotacoes pessoais: so no layout de 1 imagem (a anotacao e
            presa a posicao da imagem na tela). */}
        {!emGrade && (
          <AnotacoesImagem
            curationId={atual.curation_id}
            filaVisivel={false}
            semBotaoNova
          />
        )}
      </div>

      {itemAmpliado && <MolduraConjunta key={itemAmpliado.curation_id} obter={molduraConjunta} />}

      {/* Barra de acoes compacta (uma linha). O antigo botao "Detalhes" saiu:
          as informacoes da imagem ja aparecem no "i" sobre a propria imagem. */}
      <div className="relative z-40 border-t border-base-border bg-base/80 px-4 py-1.5 backdrop-blur-md sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            {mensagem && <span className="truncate text-xs text-emerald-400">{mensagem}</span>}
            {erroGiro && (
              <span className="truncate text-xs text-red-400" role="alert">
                {erroGiro}
              </span>
            )}
            {erro && (
              <span className="truncate text-xs text-red-400" role="alert">
                {erro}
              </span>
            )}
            {erro && downloadComFalha && (
              <button
                type="button"
                data-teste="repetir-download"
                onClick={() => downloadComFalha()}
                className="shrink-0 rounded-md border border-red-400/50 px-2 py-0.5 text-xs text-red-300 hover:bg-red-500/10"
              >
                {t('tentarDeNovo')}
              </button>
            )}
          </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {!emGrade && <BotaoAnexosImagem key={atual.curation_id} curationId={atual.curation_id} />}
              <BotaoSalvar grupos={gruposPrancha} enxuto />
            {infoSerie?.eh_serie ? (
              <>
                <button
                  type="button"
                  onClick={baixarZipImagens}
                  disabled={baixandoImagens}
                  className={CLASSE_BOTAO_COMPACTO}
                >
                  {baixandoImagens
                    ? t('baixando')
                    : t('baixarImagensZip', { total: infoSerie.total_cortes })}
                </button>
                <button
                  type="button"
                  onClick={baixarZipDicom}
                  disabled={baixandoDicom}
                  className={CLASSE_BOTAO_COMPACTO}
                >
                  {baixandoDicom ? t('baixando') : t('baixarDicomZip')}
                </button>
                {/* ESTACAO DE TRABALHO (30/11/2026): abre a serie no visualizador
                    proprio (MPR em resolucao total, obliquo, espessura, 3D e
                    medidas). O OHIF continua sendo o visualizador desta tela. */}
                {estudoAtual && (
                  <button
                    type="button"
                    onClick={() => setEstacaoPedida(atual.curation_id)}
                    title={tEstacao('abrirNaEstacaoDica')}
                    data-abrir-estacao
                    className={CLASSE_BOTAO_COMPACTO}
                  >
                    {tEstacao('abrirNaEstacao')}
                  </button>
                )}
              </>
            ) : (
              // BAIXAR (27/10/2026): menu com "esta imagem" e a prancha
              <BotaoComPrancha
                rotulo={baixandoUnico ? t('baixando') : t('baixar')}
                rotuloAcao={t('baixarEstaImagem')}
                onAcao={baixarUnico}
                desativado={baixandoUnico}
                grupos={gruposPrancha}
                className={CLASSE_BOTAO_COMPACTO}
              />
            )}
            <button
              type="button"
              onClick={salvarNoUsuario}
              disabled={salvando || jaSalvo}
              className={CLASSE_BOTAO_COMPACTO}
            >
              {jaSalvo ? t('salva') : salvando ? t('salvando') : t('salvarNoUsuario')}
            </button>
            {/* ENVIAR (04/12/2026): um botao so, no lugar de "Enviar por e-mail"
                e "Compartilhar" - para o meu e-mail (esta imagem e a prancha;
                serie de tomografia vai so pela prancha) ou para outra pessoa
                do Radix (em grade, cada imagem envia pelo proprio quadro) */}
            <BotaoEnviar
              rotulo={enviando ? t('enviando') : undefined}
              desativado={enviando}
              grupos={gruposPrancha}
              meuEmail={infoSerie?.eh_serie ? undefined : { rotulo: t('enviarEstaImagem'), onAcao: enviarPorEmail }}
              outraPessoa={
                emGrade
                  ? undefined
                  : (fechar) => <CompartilharImagem key={atual.curation_id} curationId={atual.curation_id} embutido={fechar} />
              }
              dicaSemOutraPessoa={tEnviar('dicaGrade')}
              className={`${CLASSE_BOTAO_COMPACTO} inline-flex items-center gap-1.5`}
            />
          </div>

        </div>
      </div>
    </div>
  )
}

// Os dois selos do canto de cada imagem: o de MARCACAO (so aparece se o
// curador marcou algo na imagem; clique liga/desliga as formas desenhadas)
// e o "i" da DESCRICAO da curadoria (passar o mouse abre; clique fixa).
function SelosImagem({
  item,
  ligada,
  onAlternar,
  onFocoMarcacao,
  onIsolarMarcacao,
  holofote,
  onAlternarHolofote,
  ampliado,
  onAmpliar,
  areaAmpliada,
  areaPropria,
  onGirar,
  girando = false,
  dicaGirar,
  semCompartilhar = false,
  className = '',
}: {
  item: ItemSequencia
  ligada: boolean
  onAlternar: () => void
  onFocoMarcacao?: (indice: number | null) => void
  onIsolarMarcacao?: (indice: number) => void
  holofote?: boolean
  onAlternarHolofote?: () => void
  ampliado?: boolean
  onAmpliar?: (valor: boolean) => void
  areaAmpliada?: () => { left: number; top: number; width: number; height: number } | null
  areaPropria?: () => { left: number; top: number; width: number; height: number } | null
  onGirar?: () => void
  girando?: boolean
  dicaGirar?: string
  semCompartilhar?: boolean
  className?: string
}) {
  const t = useTranslations('Visualizador.marcacoes')
  const total = (item.marcacoes ?? []).length
  return (
    <div className={`pointer-events-none absolute z-20 flex items-start gap-1.5 ${className}`}>
      {onGirar && (
        // "R ⟳": gira esta imagem 90 graus (tecla R tambem)
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onGirar()
          }}
          aria-busy={girando}
          title={dicaGirar}
          aria-label={dicaGirar}
          className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-amber-300/60 bg-black/70 px-2 py-0.5 text-[11px] font-bold text-amber-200 backdrop-blur-sm transition hover:border-amber-300"
        >
          <RotateCw className={`h-3.5 w-3.5 ${girando ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      )}
      {total > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onAlternar()
          }}
          aria-pressed={ligada}
          title={ligada ? t('ocultarDaImagem') : t('mostrarDaImagem')}
          className={`pointer-events-auto flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold backdrop-blur-sm transition ${
            ligada
              ? 'border-amber-300 bg-amber-300/25 text-amber-100'
              : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'
          }`}
        >
          <Shapes className="h-3.5 w-3.5" aria-hidden="true" />
          {total}
        </button>
      )}
      {total > 0 && ligada && onAlternarHolofote && (
        // "Holofote": escurece a imagem fora da marcacao em foco (mouse
        // sobre ela ou sobre a linha dela na descricao).
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onAlternarHolofote()
          }}
          aria-pressed={!!holofote}
          title={holofote ? t('holofoteDesligar') : t('holofoteLigar')}
          aria-label={holofote ? t('holofoteDesligar') : t('holofoteLigar')}
          className={`pointer-events-auto flex items-center rounded-full border px-1.5 py-0.5 backdrop-blur-sm transition ${
            holofote
              ? 'border-amber-300 bg-amber-300/25 text-amber-100'
              : 'border-amber-300/60 bg-black/70 text-amber-200 hover:border-amber-300'
          }`}
        >
          <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <EtiquetaMarcacoes
        item={item}
        embutido
        mostrarContagem={false}
        onFocoMarcacao={onFocoMarcacao}
        onIsolarMarcacao={onIsolarMarcacao}
        curationId={item.curation_id}
        compartilhamento={item.compartilhamento}
        semCompartilhar={semCompartilhar}
        ampliado={ampliado}
        onAmpliar={onAmpliar}
        areaAmpliada={areaAmpliada}
        areaPropria={areaPropria}
      />
    </div>
  )
}

// Moldura unica (linha) em volta da imagem e do seu quadro de informacoes
// ampliado - os dois aparecem como uma coisa so. Acompanha mudancas de
// tamanho da tela e do layout.
function MolduraConjunta({ obter }: { obter: () => { left: number; top: number; width: number; height: number } | null }) {
  const [ret, setRet] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const obterRef = useRef(obter)
  obterRef.current = obter
  useEffect(() => {
    function medir() {
      const r = obterRef.current()
      setRet((atual) =>
        r && (!atual || atual.left !== r.left || atual.top !== r.top || atual.width !== r.width || atual.height !== r.height)
          ? r
          : r
            ? atual
            : null
      )
    }
    medir()
    const id = setInterval(medir, 150)
    return () => clearInterval(id)
  }, [])
  if (!ret || typeof document === 'undefined') return null
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-260 rounded-xl border-2 border-amber-300 shadow-[0_0_0_3px_rgba(252,211,77,0.15)]"
      style={{ left: ret.left - 4, top: ret.top - 4, width: ret.width + 8, height: ret.height + 8 }}
    />,
    document.fullscreenElement || document.body
  )
}
