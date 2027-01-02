'use client'

import { errouServidor, lerComRepeticao } from '../../lib/repetir'
import { proporcaoValida } from '../../lib/proporcao'
import { Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal } from 'lucide-react'
import Sidebar from '../../components/Sidebar'
import Topbar from '../../components/Topbar'
import MiniaturaImagem from '../../components/MiniaturaImagem'
import CamadaMarcacoes from '../../components/detalhe/CamadaMarcacoes'
import BotaoHolofote from '../../components/detalhe/BotaoHolofote'
import CamadaSegmentacoes from '../../components/segmentacao/CamadaSegmentacoes'
import { BotaoPintura, usePinturaNaGrade } from '../../components/segmentacao/PinturaNaGrade'
import { useDescricaoCuradoria } from '../../lib/descricaoCuradoria'
import { calcularAmpliacao, type Ampliacao } from '../../lib/ampliacaoGrade'
import AcoesSelecao from '../../components/pesquisa/AcoesSelecao'
import VisualizadorSequencial from '../../components/VisualizadorSequencial'
import { ehVolumetrica } from '../../lib/volumetrica'
import VisualizacaoSelecionadas from '../../components/visualizacao/VisualizacaoSelecionadas'
import SeletorDentesGrupos, { setasEntreBotoes } from '../../components/pesquisa/SeletorDentesGrupos'
import type { Marcacao } from '../../lib/marcacoes'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import { planoPeloMenos } from '../../lib/sessao'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import { TIPOS_ACHADO, REGIOES_ANATOMICAS } from '../../lib/achados'
import { rotuloErro } from '../../lib/errosTecnicos'
import Link from 'next/link'
import ExplicacaoBuscaDecs, { type ExplicacaoBusca } from '../../components/pesquisa/ExplicacaoBuscaDecs'
import BuscaTermos from '../../components/pesquisa/BuscaTermos'
import FiltroErrosTecnicos from '../../components/pesquisa/FiltroErrosTecnicos'
import { DENTICOES, ESTRUTURAS, SITUACOES } from '../../lib/situacaoDentaria'
import {
  GRUPOS_TERMOS,
  GRUPOS_DENTES,
  DENTES_FDI,
  itensDoVocabulario,
  normalizarBusca,
  token,
  type ItemCatalogo,
  type TermoBusca,
  type TermoVocabularioApi,
  juntarVocabularioAosAchados,
} from '../../lib/catalogoTermos'
import { NOMES_PT_ACHADOS_REGIOES } from '../../lib/nomesPtAchados'
import { margemDaBarraDoTopo } from '../../lib/barraDoTopo'
import { anotarSelecao, esquecerPesquisa, guardarPesquisa, haVoltaDaPesquisa, tomarPesquisa, type PesquisaGuardada } from '../../lib/ultimaPesquisa'

// `chave` referencia o namespace Pesquisa.opcoes das mensagens de traducao
// (messages/pt.json e messages/en.json) - o rotulo (label) visivel vem de
// la, na hora de renderizar, em vez de ficar fixo aqui no codigo.
const OPCOES_TIPO_RADIOGRAFIA = [
  { valor: 'periapical', chave: 'periapical' },
  { valor: 'panoramica', chave: 'panoramica' },
  { valor: 'interproximal', chave: 'interproximal' },
  { valor: 'oclusal', chave: 'oclusal' },
  { valor: 'tomografia', chave: 'tomografia' },
]

const OPCOES_GENERO = [
  { valor: 'masculino', chave: 'masculino' },
  { valor: 'feminino', chave: 'feminino' },
]

// Valores reais do enum AchadoPrincipal (backend/app/modules/curations.py) -
// confirmado no arquivo antes de montar esta lista.

// Valores reais do enum QualidadeTecnica.
const OPCOES_QUALIDADE_TECNICA = [
  { valor: 'otima', chave: 'otima' },
  { valor: 'boa', chave: 'boa' },
  { valor: 'regular', chave: 'regular' },
  { valor: 'insatisfatoria', chave: 'insatisfatoria' },
]


// Valores reais do enum OrigemImagem (backend/app/modules/orthanc_references.py).
// "aparelho" = veio direto de um aparelho cadastrado (protocolo DICOM/C-STORE),
// detectado automaticamente pelo Orthanc ("ufsc" ate 18/11/2026).
// "externa" = chegou por envio manual (arquivo, foto ou tela "Imagens recebidas").
const OPCOES_ORIGEM = [
  { valor: 'aparelho', chave: 'aparelho' },
  { valor: 'externa', chave: 'externa' },
]

// 15/12/2026: nivel de curadoria. 'completa' = ficha com achados curados;
// 'metadados' = curadoria so por anonimizacao + metadados/regiao (sem achados).
const OPCOES_CURADORIA = [
  { valor: 'completa', chave: 'completa' },
  { valor: 'metadados', chave: 'metadados' },
]

// Estilo das caixas de filtro da Busca avancada. 15/12/2026 (Etapa 3, secao
// 4.2 do documento de layout): antes cada filtro recebia um tom diferente de
// um arco-iris azul->verde, que "destoava dos campos de texto". Agora TODOS
// usam o mesmo estilo neutro - a mesma superficie e borda dos campos de texto
// (tokens do tema), entao acompanham o tema (clássico azul / novo violeta) e
// ficam uniformes. Sem parametro: o estilo e igual para todas as caixas.
function estiloCaixaFiltro(): { backgroundColor: string; borderColor: string } {
  return {
    backgroundColor: 'rgb(var(--rgb-base-surface2))',
    borderColor: 'rgb(var(--rgb-base-border))',
  }
}

// 15/12/2026: ao escolher um valor num campo de clique unico (ex.: Genero), o
// foco PULA para o proximo campo da grade, agilizando o preenchimento. Acha o
// campo atual entre os filhos da grade e foca o primeiro controle do proximo
// (os cabecalhos de grupo <p> nao tem controle, entao sao pulados). Nos selects
// NAO usamos isto, para as setas poderem trocar a opcao sem o foco fugir.
function focarProximoCampo(el: HTMLElement | null) {
  const grade = el?.closest('.grade-busca')
  if (!grade || !el) return
  const campos = Array.from(grade.children) as HTMLElement[]
  const atual = campos.findIndex((c) => c.contains(el))
  if (atual < 0) return
  for (let i = atual + 1; i < campos.length; i++) {
    const foco = campos[i].querySelector<HTMLElement>('select, input, button, [tabindex]')
    if (foco) {
      foco.focus()
      return
    }
  }
}

interface Filtros {
  tipo_radiografia: string
  arcada: string
  lado: string
  genero: string
  qualidade_tecnica: string
  origem: string
  // 15/12/2026: nivel de curadoria ('completa' | 'metadados' | '')
  curadoria: string
  idade_min: string
  idade_max: string
  // Fase 4 - classificacao odontologica estruturada.
  quadrante: string
  dentesSelecionados: number[]
  modoDentes: 'qualquer_um' | 'todos'
  regiaoAnatomica: string
  // 30/11/2026 (VTRI): so regioes AFIRMADAS pelo curador (sem as sugeridas pelo sistema)
  regiaoConfirmada: boolean
  // BUSCA POR TERMOS (26/10/2026): os mesmos termos marcados na Curadoria
  // (grupos, achados, regioes, vocabulario, palavras) - lib/catalogoTermos.ts
  termos: TermoBusca[]
  // erros tecnicos marcados na Curadoria (basta ter qualquer um)
  errosTecnicos: string[]
  // 23/11/2026 (lib/situacaoDentaria.ts): denticao, situacao de algum dente
  // no odontograma e estrutura fora dos dentes (panoramica)
  denticao: string
  situacao_dente: string
  estrutura: string
}

const FILTROS_VAZIOS: Filtros = {
  tipo_radiografia: '',
  arcada: '',
  lado: '',
  genero: '',
  qualidade_tecnica: '',
  origem: '',
  curadoria: '',
  idade_min: '',
  idade_max: '',
  quadrante: '',
  dentesSelecionados: [],
  modoDentes: 'qualquer_um',
  regiaoAnatomica: '',
  regiaoConfirmada: false,
  termos: [],
  errosTecnicos: [],
  denticao: '',
  situacao_dente: '',
  estrutura: '',
}

// So os filtros de valor simples (string) participam do deep-link por URL
// (usado pelo Banco de imagens, que so manda tipo_radiografia/achado_principal/
// qualidade_tecnica hoje - ver GradeCategoriasImagens.tsx) - quadrante/dentes
// tem forma propria (lista + modo) e nao se encaixam nesse mecanismo de
// "1 parametro = 1 chave de Filtros", entao ficam de fora dele.
type ChaveFiltroTexto = Exclude<keyof Filtros, 'dentesSelecionados' | 'modoDentes' | 'termos' | 'errosTecnicos' | 'regiaoConfirmada'>
// Parametros de URL que fazem a tela abrir JA com uma busca (Banco de imagens,
// links salvos) - os mesmos lidos no efeito "Se a URL veio com filtros".
const PARAMETROS_BUSCA_AUTOMATICA = ['termos', 'achado_principal', 'achado', 'termo_id', 'texto', 'erros_tecnicos']

function urlTemFiltros(params: { get(chave: string): string | null }): boolean {
  return [...CHAVES_FILTRO, ...PARAMETROS_BUSCA_AUTOMATICA].some((chave) => !!params.get(chave))
}

const CHAVES_FILTRO: ChaveFiltroTexto[] = [
  'tipo_radiografia',
  'arcada',
  'lado',
  'genero',
  'qualidade_tecnica',
  'origem',
  'curadoria',
  'idade_min',
  'idade_max',
  'quadrante',
  'regiaoAnatomica',
  'denticao',
  'situacao_dente',
  'estrutura',
]

interface ResultadoImagem {
  curation_id: number
  orthanc_reference_id: number
  orthanc_id: string
  modalidade: string
  tipo_radiografia: string | null
  /** nº real de cortes do exame (1 = 2D; >1 = volume) - decide o visor */
  cortes?: number | null
  dentes: number[] | null
  achado_principal: string | null
  achados_detalhe: string | null
  alteracoes_observadas: string[] | null
  marcacoes: Marcacao[]
  /** marcacoes da ficha + as desenhadas nos achados (calculado pela API) */
  total_marcacoes?: number
  /** estruturas pintadas pelo curador (segmentacao) */
  total_segmentacoes?: number
  /** as mesmas marcacoes, sem repeticao - desenhadas sobre a miniatura */
  marcacoes_exibicao?: Marcacao[]
  qualidade_tecnica: string | null
  dificuldade: string | null
  origem: string | null
  /** 15/12/2026: 'completa' (com achados) ou 'metadados' (so anonimizacao+regiao) */
  modo_curadoria?: string | null
  descricao_didatica: string | null
  study_instance_uid: string | null
}

function rotular(
  opcoes: { valor: string; chave: string }[],
  valor: string | null,
  traduzir: (chave: string) => string
): string {
  if (!valor) return '—'
  const opcao = opcoes.find((o) => o.valor === valor)
  return opcao ? traduzir(opcao.chave) : valor
}

// LUPA da grade: o quadro DOBRA de tamanho (scale 2) tendo como ponto fixo
// a PROPRIA lupa - assim ela continua exatamente embaixo do mouse e o quadro
// cresce para cima e para a esquerda a partir dela. Os icones do canto
// diminuem pela metade em volta do mesmo ponto (escala inversa), entao
// ficam no mesmo lugar e no mesmo tamanho.
// Excecao: se o quadro ampliado sairia da area visivel (1a coluna, linha
// de cima), ele e empurrado para dentro so o necessario. Mesmo assim os
// icones NAO andam (deslocamento inverso): a lupa continua embaixo do
// mouse; nesses quadros da borda os icones ficam um pouco para dentro da
// imagem em vez de no canto.
async function extrairErro(response: Response, generica: string): Promise<string> {
  try {
    const dados = await response.json()
    if (typeof dados?.detail === 'string') return dados.detail
  } catch {
    // resposta sem corpo JSON legivel
  }
  return generica
}

// Monta os parametros de busca (filtros) para o /search. Reaproveitado por
// pesquisar() e pela navegacao: ao abrir uma imagem, os mesmos filtros vao na
// URL de /visualizar/{id}, para a tela de Detalhes contar so o conjunto
// filtrado ("Caso X de N") e para "Voltar" reabrir a Pesquisa com o filtro.
// Sem "limit" (quem chama define). DRY + Separation of Concerns.
function montarParamsBusca(filtros: Filtros): URLSearchParams {
  const params = new URLSearchParams()
  if (filtros.tipo_radiografia) params.set('tipo_radiografia', filtros.tipo_radiografia)
  if (filtros.arcada) params.set('arcada', filtros.arcada)
  if (filtros.lado) params.set('lado', filtros.lado)
  if (filtros.genero) params.set('genero', filtros.genero)
  if (filtros.qualidade_tecnica) params.set('qualidade_tecnica', filtros.qualidade_tecnica)
  if (filtros.origem) params.set('origem', filtros.origem)
  if (filtros.curadoria) params.set('curadoria', filtros.curadoria)
  if (filtros.idade_min) params.set('idade_min', filtros.idade_min)
  if (filtros.idade_max) params.set('idade_max', filtros.idade_max)
  if (filtros.denticao) params.set('denticao', filtros.denticao)
  if (filtros.situacao_dente) params.set('situacao_dente', filtros.situacao_dente)
  if (filtros.estrutura) params.set('estrutura', filtros.estrutura)
  // dentes individuais mandam; sem dente, o quadrante sozinho vira filtro
  if (filtros.dentesSelecionados.length > 0) {
    filtros.dentesSelecionados.forEach((d) => params.append('dentes', String(d)))
    if (filtros.dentesSelecionados.length > 1) {
      params.set('modo_dentes', filtros.modoDentes)
    }
  } else if (filtros.quadrante) {
    params.set('quadrante', filtros.quadrante)
  }
  if (filtros.regiaoAnatomica) params.set('regiao_anatomica', filtros.regiaoAnatomica)
  if (filtros.regiaoAnatomica && filtros.regiaoConfirmada) params.set('regiao_confirmada', 'true')
  filtros.termos.forEach((termo) => params.append('termos', token(termo)))
  filtros.errosTecnicos.forEach((erro) => params.append('erros_tecnicos', erro))
  return params
}

function PesquisaConteudo() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const t = useTranslations('Pesquisa')
  const tSit = useTranslations('SituacaoDentaria')
  // liga o rotulo "Erro tecnico" a caixa de busca do filtro (leitor de tela e clique no rotulo)
  const idErroTecnico = useId()
  const tMarcacoes = useTranslations('Visualizador.marcacoes')
  const descrever = useDescricaoCuradoria()
  // cartao da grade ampliado pela lupa (so um por vez) e os que ja tem a
  // versao maior carregada
  const [ampliacao, setAmpliacao] = useState<Ampliacao | null>(null)
  const cartaoAmpliado = ampliacao?.id ?? null
  // clique no + fixa a ampliacao (pedido de 22/11/2026): ela fica mesmo
  // tirando o mouse, ate outro clique; passar o mouse continua sendo previa
  const [ampliacaoFixa, setAmpliacaoFixa] = useState<number | null>(null)
  const [ampliadasCarregadas, setAmpliadasCarregadas] = useState<number[]>([])
  // informacoes da imagem: aberta pelo mouse no "i" ou fixada por clique
  const [infoPassando, setInfoPassando] = useState<number | null>(null)
  const [infoFixadas, setInfoFixadas] = useState<number[]>([])
  // clique no numero de marcacoes: desenha as marcacoes sobre a miniatura
  const [marcacoesVisiveis, setMarcacoesVisiveis] = useState<number[]>([])
  const [holofotesLigados, setHolofotesLigados] = useState<number[]>([])
  const pintura = usePinturaNaGrade()
  // largura/altura de cada miniatura carregada (a imagem fica "contida" no
  // quadrado; as marcacoes precisam de uma caixa do tamanho exato dela)
  const [proporcoes, setProporcoes] = useState<Record<number, number>>({})
  // lado (px) de cada quadrado da grade: 5 por linha e 2 linhas inteiras na tela
  const areaPrincipalRef = useRef<HTMLElement | null>(null)
  // cabecalho grande (titulo + voltar): quando sai da tela, a barra de
  // ferramentas fixa "encosta" no topo e muda de visual (barraRolada)
  const topoFixoRef = useRef<HTMLDivElement | null>(null)
  const [barraRolada, setBarraRolada] = useState(false)
  const gradeRef = useRef<HTMLDivElement | null>(null)
  const [ladoCartao, setLadoCartao] = useState<number | null>(null)
  const tComum = useTranslations('Comum')
  // Reaproveita os MESMOS rotulos de regiao anatomica/erro tecnico ja
  // criados na Fase 3 pra Curadoria (Curadoria.achadosEstruturados/
  // erroTecnico) - mesmo vocabulario, sem duplicar traducao.
  const tAchadosEstruturados = useTranslations('Curadoria.achadosEstruturados')
  // Mesmo namespace ja usado por PainelAchadosRadiografia.tsx pros 26
  // valores de achado/alteracao observada - antes rotularTipoAchado
  // devolvia um rotulo fixo em portugues aqui (bug de i18n), agora usa
  // esse tradutor.
  const tAlteracoesItens = useTranslations('AlteracoesObservadas.itens')
  const traduzirTipoRadiografia = (chave: string) => t(`opcoes.tipoRadiografia.${chave}`)
  const traduzirGenero = (chave: string) => t(`opcoes.genero.${chave}`)
  const traduzirQualidadeTecnica = (chave: string) => t(`opcoes.qualidadeTecnica.${chave}`)
  const traduzirOrigem = (chave: string) => t(`opcoes.origem.${chave}`)
  const traduzirCuradoria = (chave: string) => t(`opcoes.curadoria.${chave}`)

  const [autenticado, setAutenticado] = useState(false)
  const [carregandoPagina, setCarregandoPagina] = useState(true)
  // curador/administrador: pode calibrar as medidas da radiografia 2D (14/12/2026)
  const [podeCalibrar, setPodeCalibrar] = useState(false)
  // 21/12/2026: paint = plano Pago; volumetria/3D = plano Workstation (equipe isenta).
  const [podePintar, setPodePintar] = useState(false)
  const [podeVolumetria, setPodeVolumetria] = useState(false)
  // 29/11/2026 (relatorio, ponto 05): vindo do Banco de imagens com um filtro
  // na URL (ex.: clique em "Panorâmica"), a tela NAO mostra o formulario da
  // Busca avancada enquanto espera o vocabulario e a busca automatica - antes
  // ele aparecia por menos de 1 s antes das miniaturas. Fica no "Carregando"
  // ate a busca comecar (ai as miniaturas/skeleton ja aparecem).
  const [aguardandoBuscaDaUrl, setAguardandoBuscaDaUrl] = useState(() => urlTemFiltros(searchParams) || haVoltaDaPesquisa())

  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS)
  const [resultados, setResultados] = useState<ResultadoImagem[]>([])
  const [totalResultados, setTotalResultados] = useState(0)
  // 29/11/2026 (VTRI): termo "mais especifico" (ex.: Granuloma Periapical) -
  // o servidor avisa que mostra o achado mais geral que o curador marca
  const [avisosTermos, setAvisosTermos] = useState<{ termo: string; mostrando: string[] }[]>([])
  // DeCS F5 (07/12/2026): por que as imagens apareceram quando o texto
  // buscado chegou aos termos do Radix atraves do DeCS
  const [explicacaoDecs, setExplicacaoDecs] = useState<ExplicacaoBusca[]>([])
  const [totalDisponivel, setTotalDisponivel] = useState<number | null>(null)
  const [jaPesquisou, setJaPesquisou] = useState(false)
  const [pesquisando, setPesquisando] = useState(false)
  // Depois de pesquisar, os campos de busca se recolhem para dar espaco as
  // imagens encontradas; o botao "Voltar a busca avancada" os mostra de novo.
  const [filtrosRecolhidos, setFiltrosRecolhidos] = useState(false)
  const [erro, setErro] = useState('')
  const [selecionados, setSelecionados] = useState<number[]>([])
  const [indiceVisualizador, setIndiceVisualizador] = useState<number | null>(null)
  // 05/12/2026 (Documento Mestre 3): "Ver selecionadas" abre a nova tela de
  // visualizacao (65/35); "Trabalhar com a imagem" abre o visualizador completo
  // e, ao fechar, volta para ela na mesma imagem
  const [visualizacao, setVisualizacao] = useState<number | null>(null)

  // Tamanho dos quadrados da grade: 5 por linha e DUAS linhas inteiras na
  // area que sobra abaixo do cabecalho (o menor entre "cabe na largura" e
  // "cabe na altura"). Recalcula quando a janela muda, quando o menu
  // lateral abre/recolhe e quando a barra de cima muda de altura.
  // Telas estreitas (celular) usam a grade responsiva normal.
  const temSelecao = selecionados.length > 0
  // RDX-368: o lado do cartao depende da largura, e a barra de rolagem tira 15 pontos dela. Sem lugar guardado,
  // a barra vinha, os cartoes encolhiam, a barra sumia, eles cresciam... e o clique caia na imagem vizinha
  const temResultados = resultados.length > 0
  useEffect(() => {
    if (!temResultados) return
    const raiz = document.documentElement.style
    raiz.setProperty('scrollbar-gutter', 'stable')
    return () => { raiz.removeProperty('scrollbar-gutter') }
  }, [temResultados])
  useEffect(() => {
    const area = areaPrincipalRef.current
    const grade = gradeRef.current
    if (!area || !grade || !grade.parentElement) return
    const caixa = grade.parentElement
    function ajustarGrade() {
      if (!area || !grade) return
      if (window.innerWidth < 768) {
        setLadoCartao(null)
        return
      }
      const VAO = 12 // gap-3
      const FOLGA_EMBAIXO = 24 // espaco do pb-2 da grade + py-3 da area
      // a pagina rola inteira (nao so a area): altura da janela menos onde a
      // grade comeca, medido desde o topo da pagina
      const topo = grade.getBoundingClientRect().top + window.scrollY
      const porLargura = Math.floor((caixa.clientWidth - 4 * VAO) / 5)
      const porAltura = Math.floor((window.innerHeight - topo - FOLGA_EMBAIXO - VAO) / 2)
      setLadoCartao(Math.max(120, Math.min(porLargura, porAltura)))
    }
    ajustarGrade()
    const observador = new ResizeObserver(ajustarGrade)
    observador.observe(area)
    observador.observe(caixa)
    window.addEventListener('resize', ajustarGrade)
    return () => {
      observador.disconnect()
      window.removeEventListener('resize', ajustarGrade)
    }
  }, [resultados.length, filtrosRecolhidos, temSelecao])
  useEffect(() => {
    const topo = topoFixoRef.current
    if (!topo || !filtrosRecolhidos) {
      setBarraRolada(false)
      return
    }
    // sem calculo a cada pixel de rolagem: o navegador avisa so quando o
    // cabecalho entra ou sai da tela
    const observador = new IntersectionObserver(([entrada]) => setBarraRolada(!entrada.isIntersecting), { rootMargin: margemDaBarraDoTopo() })
    observador.observe(topo)
    return () => observador.disconnect()
  }, [filtrosRecolhidos])
  // Selecao em lote: numero ajustavel (nao so 10/15/20 fixos - o curador
  // pode digitar qualquer quantidade) usado tanto pelos atalhos rapidos
  // quanto pelo botao "Selecionar mais". Cada clique adiciona as proximas
  // N imagens AINDA NAO selecionadas (nao substitui a selecao atual) -
  // assim da pra ir selecionando "de 10 em 10", "de 15 em 15" etc,
  // acumulando aos poucos em vez de precisar clicar imagem por imagem.
  const [quantidadeLote, setQuantidadeLote] = useState(10)
  // Incrementado a cada "Limpar filtros" e usado como `key` do
  // SeletorDentesQuadrante abaixo - forca o componente a remontar do
  // zero, o que reseta seu estado interno (quadranteAberto), ja que esse
  // estado nao e controlado por fora (ver SeletorDentesQuadrante.tsx).
  // Sem isso, o quadrante clicado por ultimo continuava aparecendo
  // visualmente aberto mesmo depois de "Limpar filtros" (nenhum dente
  // marcado, nenhum filtro real enviado, mas o painel ficava exposto).
  const [chaveSeletorDentes, setChaveSeletorDentes] = useState(0)
  // termos do vocabulario controlado (filtro "Termo padronizado")
  const [termosVocabulario, setTermosVocabulario] = useState<TermoVocabularioApi[]>([])
  const [vocabularioCarregado, setVocabularioCarregado] = useState(false)
  const tTermos = useTranslations('BuscaTermos')

  // CATALOGO da busca por termos: tudo o que o curador marca na Curadoria
  const catalogo: ItemCatalogo[] = useMemo(() => {
    const item = (tipo: ItemCatalogo['tipo'], valor: string, rotulo: string, extras: string[] = []): ItemCatalogo => ({
      tipo,
      valor,
      rotulo,
      chaves: [rotulo, ...extras].map(normalizarBusca),
    })
    const base = [
      ...GRUPOS_TERMOS.map((g) => item('grupo', g, t(`grupos.${g}`), [t(`gruposPalavras.${g}`)])),
      ...TIPOS_ACHADO.filter((v) => v !== 'outro').map((v) => item('achado', v, tAlteracoesItens(v))),
      ...REGIOES_ANATOMICAS.map((v) =>
        item('regiao', v, tAchadosEstruturados(`regioes.${v}` as Parameters<typeof tAchadosEstruturados>[0]))
      ),
      ...GRUPOS_DENTES.map((g) => item('dentes', g, tTermos(`dentes.${g}`), [tTermos(`dentesPalavras.${g}`)])),
      ...DENTES_FDI.map((n) => item('dente', String(n), tTermos('denteNumero', { numero: n }), [String(n)])),
    ]
    // 29/11/2026: sinonimos do vocabulario (VTRI, en/es) ligados ao achado ou
    // regiao de mesmo nome em portugues - o que o curador marca
    return juntarVocabularioAosAchados(
      base,
      itensDoVocabulario(termosVocabulario, (sin) => tTermos('sinonimos', { lista: sin })),
      NOMES_PT_ACHADOS_REGIOES
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termosVocabulario])
  const rotuloDoToken = (tk: string) => catalogo.find((i) => token(i) === tk)?.rotulo

  // sessao (Fase 3e): 401 -> login; sem conexao -> aviso + Tentar de novo
  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    setAutenticado(true)
    setCarregandoPagina(false)
    setPodeCalibrar(['curador', 'administrador'].includes(sessao.perfil))
    setPodePintar(planoPeloMenos(sessao, 'pago'))
    setPodeVolumetria(planoPeloMenos(sessao, 'workstation'))

    fetch(`${process.env.NEXT_PUBLIC_API_URL}/vocabulario`, { credentials: 'include' })
      .then((resposta) => (resposta.ok ? resposta.json() : null))
      .then((dados) => {
        if (dados?.termos) setTermosVocabulario(dados.termos)
      })
      .catch(() => {
        // sem o vocabulario, a busca por termos fica so com achados/grupos
      })
      .finally(() => setVocabularioCarregado(true))

    fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/counts`, {
      credentials: 'include',
    })
      .then((resposta) => (resposta.ok ? resposta.json() : null))
      .then((dados) => {
        if (dados) setTotalDisponivel(dados.total)
      })
      .catch(() => {
        // sem o total geral, a tela continua funcionando normalmente
      })
  })

  // Se a URL veio com filtros (ex: vindo do Banco de imagens), preenche o
  // formulario com eles e ja dispara a busca automaticamente.
  useEffect(() => {
    if (!autenticado || !vocabularioCarregado) return

    // "Voltar para pesquisa", nos Detalhes: a mesma pesquisa, com a selecao e no mesmo lugar (RDX-321)
    const volta = tomarPesquisa<Filtros>()
    if (volta) {
      setFiltros(volta.filtros)
      void pesquisar(volta.filtros, volta)
      setAguardandoBuscaDaUrl(false)
      return
    }

    const filtrosDaUrl: Filtros = { ...FILTROS_VAZIOS, termos: [], errosTecnicos: [] }
    let temFiltroNaUrl = false
    // valores fora das listas fechadas (endereco digitado) sao ignorados
    const listasFechadas: Partial<Record<ChaveFiltroTexto, readonly string[]>> = {
      denticao: DENTICOES,
      situacao_dente: SITUACOES.map((s) => s.valor),
      estrutura: ESTRUTURAS,
      curadoria: OPCOES_CURADORIA.map((o) => o.valor),
    }
    for (const chave of CHAVES_FILTRO) {
      const valor = searchParams.get(chave)
      if (valor && listasFechadas[chave] && !listasFechadas[chave].includes(valor)) continue
      if (valor) {
        filtrosDaUrl[chave] = valor
        temFiltroNaUrl = true
      }
    }
    // termos (Banco de imagens manda ?termos=grupo:carie) e os parametros
    // antigos, convertidos em termos (links salvos continuam valendo)
    const tokens = [...searchParams.getAll('termos')]
    const antigoAchadoPrincipal = searchParams.get('achado_principal')
    if (antigoAchadoPrincipal) tokens.push(`grupo:${antigoAchadoPrincipal}`)
    const antigoAchado = searchParams.get('achado')
    if (antigoAchado) tokens.push(`achado:${antigoAchado}`)
    const antigoTermo = searchParams.get('termo_id')
    if (antigoTermo) tokens.push(`vocab:${antigoTermo}`)
    const antigoTexto = searchParams.get('texto')
    if (antigoTexto) tokens.push(`texto:${antigoTexto}`)
    for (const tk of tokens) {
      const [tipo, ...resto] = tk.split(':')
      const valor = resto.join(':')
      if (!valor || !['grupo', 'achado', 'regiao', 'vocab', 'dentes', 'dente', 'texto'].includes(tipo)) continue
      filtrosDaUrl.termos.push({ tipo: tipo as TermoBusca['tipo'], valor, rotulo: rotuloDoToken(tk) ?? valor })
      temFiltroNaUrl = true
    }
    const erros = searchParams.getAll('erros_tecnicos')
    if (erros.length) {
      filtrosDaUrl.errosTecnicos = erros
      temFiltroNaUrl = true
    }

    if (temFiltroNaUrl) {
      setFiltros(filtrosDaUrl)
      void pesquisar(filtrosDaUrl)
    }
    setAguardandoBuscaDaUrl(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autenticado, vocabularioCarregado])

  function atualizarFiltro(campo: ChaveFiltroTexto, valor: string) {
    setFiltros({ ...filtros, [campo]: valor })
  }

  // TECLADO na busca avancada: Tab passa de caixa em caixa (padrao do
  // navegador); dentro de uma caixa de lista, ← / → trocam a opcao.
  function setasNasListas(e: React.KeyboardEvent<HTMLElement>) {
    const alvo = e.target
    if (!(alvo instanceof HTMLSelectElement) || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    const total = alvo.options.length
    if (!total) return
    alvo.selectedIndex = (alvo.selectedIndex + (e.key === 'ArrowRight' ? 1 : -1) + total) % total
    alvo.dispatchEvent(new Event('change', { bubbles: true }))
  }

  // Quantos filtros estao em uso (mostrado na barra recolhida).
  const totalFiltrosAtivos =
    (Object.keys(FILTROS_VAZIOS) as (keyof Filtros)[]).filter((chave) => {
      if (chave === 'modoDentes') return false
      const valor = filtros[chave]
      return Array.isArray(valor) ? valor.length > 0 : Boolean(valor)
    }).length

  function voltarBuscaAvancada() {
    setFiltrosRecolhidos(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function limparFiltros() {
    setFiltros({ ...FILTROS_VAZIOS, termos: [], errosTecnicos: [] })
    setChaveSeletorDentes((c) => c + 1)
  }

  // Abre a imagem levando os filtros atuais na URL, para a tela de Detalhes
  // navegar so dentro do conjunto filtrado e o "Voltar" reabrir a Pesquisa.
  function abrirDetalhe(curationId: number) {
    guardarPesquisa({ filtros: pesquisados.current, selecionados, aberta: curationId })
    const qs = montarParamsBusca(pesquisados.current).toString()
    router.push(`/visualizar/${curationId}${qs ? `?${qs}` : ''}`)
  }

  const [podeTentarDeNovo, setPodeTentarDeNovo] = useState(false)

  // os filtros da lista que esta na tela: o formulario pode ter mudado depois dela
  const pesquisados = useRef<Filtros>(FILTROS_VAZIOS)
  const [imagemDaVolta, setImagemDaVolta] = useState<number | null>(null)
  useEffect(() => {
    if (imagemDaVolta === null || !resultados.length) return
    const cartao = gradeRef.current?.querySelector(`[data-curation="${imagemDaVolta}"]`)
    const r = cartao?.getBoundingClientRect()
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) cartao!.scrollIntoView({ block: 'center' })
    setImagemDaVolta(null)
  }, [imagemDaVolta, resultados])

  // a volta que falhou no servidor: "Tentar de novo" ainda devolve a selecao, se o filtro nao mudou
  const voltaPendente = useRef<PesquisaGuardada<Filtros> | undefined>(undefined)
  function repetirPesquisa() {
    const volta = voltaPendente.current
    void pesquisar(filtros, volta?.filtros === filtros ? volta : undefined)
  }

  async function pesquisar(filtrosParaUsar: Filtros = filtros, volta?: PesquisaGuardada<Filtros>) {
    if (!autenticado) return
    voltaPendente.current = volta
    if (!volta) esquecerPesquisa()
    setPesquisando(true)
    setErro('')
    setJaPesquisou(true)
    setFiltrosRecolhidos(true)

    const params = montarParamsBusca(filtrosParaUsar)

    // Antes nao mandava "limit" nenhum, entao o backend usava o padrao
    // (50) - "Selecionar todas" e a selecao em lote so fazem sentido
    // sobre as imagens que de fato carregaram aqui, entao subimos pro
    // maximo que a API aceita (200) pra cobrir bem mais resultados.
    params.set('limit', '200')

    try {
      // repete sozinha 2 vezes se o servidor estiver reiniciando/ocupado
      const resposta = await lerComRepeticao(`${process.env.NEXT_PUBLIC_API_URL}/search?${params.toString()}`, {
        credentials: 'include',
      })
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        const motivo = await extrairErro(resposta, t('erroPesquisaGenerico'))
        setPodeTentarDeNovo(errouServidor(resposta.status))
        setErro(errouServidor(resposta.status) ? `${t('servidorOcupado')} ${motivo === t('erroPesquisaGenerico') ? '' : motivo}`.trim() : motivo)
        // 18/12 (auditoria #8): erro de validacao (ex.: idade min > max, 422)
        // nao pode deixar o resultado ANTIGO na tela com a mensagem de erro.
        // Limpa a lista; num erro de servidor (5xx, com "tentar de novo")
        // preserva o que ja estava para o usuario nao perder a visao.
        if (!errouServidor(resposta.status)) {
          setResultados([])
          setTotalResultados(0)
          setSelecionados([])
        }
        return
      }
      setPodeTentarDeNovo(false)
      const dados = await resposta.json()
      const itens: ResultadoImagem[] = dados.itens ?? []
      setResultados(itens)
      pesquisados.current = filtrosParaUsar
      setAvisosTermos(Array.isArray(dados.avisos_termos) ? dados.avisos_termos : [])
      setExplicacaoDecs(Array.isArray(dados.explicacao_busca) ? dados.explicacao_busca : [])
      setTotalResultados(dados.total ?? itens.length)
      // na volta, so as que continuam na lista: uma pode ter saido do acervo
      setSelecionados(volta ? volta.selecionados.filter((id) => itens.some((i) => i.curation_id === id)) : [])
      if (volta) setImagemDaVolta(volta.aberta)
    } catch {
      setPodeTentarDeNovo(true)
      setErro(t('semConexao'))
    } finally {
      setPesquisando(false)
    }
  }

  useEffect(() => { if (!pesquisando && resultados.length) anotarSelecao(selecionados) }, [selecionados, pesquisando, resultados])

  function alternarSelecao(curationId: number) {
    setSelecionados((atual) =>
      atual.includes(curationId) ? atual.filter((id) => id !== curationId) : [...atual, curationId]
    )
  }

  function selecionarTodas() {
    setSelecionados(resultados.map((imagem) => imagem.curation_id))
  }

  function limparSelecao() {
    setSelecionados([])
  }

  // Seleciona as proximas "quantidade" imagens que ainda NAO estao
  // selecionadas, na ordem em que aparecem nos resultados, e ACRESCENTA
  // a selecao atual (nao substitui) - permite ir selecionando aos poucos
  // ("de 10 em 10", "de 15 em 15" etc, ou qualquer numero digitado em
  // quantidadeLote).
  function selecionarMais(quantidade: number) {
    if (quantidade < 1) return
    const naoSelecionados = resultados
      .map((imagem) => imagem.curation_id)
      .filter((id) => !selecionados.includes(id))
    const proximos = naoSelecionados.slice(0, quantidade)
    if (proximos.length === 0) return
    setSelecionados((atual) => [...atual, ...proximos])
  }

  const paraItem = (imagem: ResultadoImagem, numero: number) => ({
    curation_id: imagem.curation_id,
    // 21/12/2026: necessário para o modo Pintura da Estação (sem ele, temPintura=false)
    orthanc_reference_id: imagem.orthanc_reference_id,
    numero,
    descricao_didatica: imagem.descricao_didatica,
    tipo_radiografia: imagem.tipo_radiografia,
    cortes: imagem.cortes,
    study_instance_uid: imagem.study_instance_uid,
    achados_detalhe: imagem.achados_detalhe,
    alteracoes_observadas: imagem.alteracoes_observadas,
    marcacoes: imagem.marcacoes,
    qualidade_tecnica: imagem.qualidade_tecnica,
    dentes: imagem.dentes,
    achado_principal: imagem.achado_principal,
  })
  const itensSelecionados = resultados
    .map((imagem, indice) => ({ imagem, numero: indice + 1 }))
    .filter(({ imagem }) => selecionados.includes(imagem.curation_id))
    .map(({ imagem, numero }) => paraItem(imagem, numero))
  // RDX-321: as acoes so aparecem com imagens escolhidas, mas o lugar delas fica guardado. Antes, a
  // barra crescia ao marcar a primeira, a lista descia, e o clique seguinte caia em outra imagem
  const semSelecao = selecionados.length === 0
  const itensDaBarra = semSelecao ? resultados.slice(0, 1).map((imagem) => paraItem(imagem, 1)) : itensSelecionados
  const lugarGuardado = semSelecao ? ({ visibility: 'hidden' } as const) : undefined
  const quantidadeNaBarra = Math.max(1, selecionados.length)

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (carregandoPagina || aguardandoBuscaDaUrl) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const campoLabel = 'mb-1.5 block text-xs font-medium text-slate-400'
  const campoInput =
    'w-full rounded-lg border border-base-border bg-base-surface2 px-3 py-2 text-sm text-slate-100 outline-hidden focus:border-brand'
  // 15/12/2026 (Etapa 3): cabecalho de GRUPO dentro da grade de filtros - ocupa
  // a largura toda e segmenta visualmente as caixas (Paciente, Exame, etc.),
  // sem tirar os campos da mesma grade (a navegacao por teclado e o holofote
  // seguem iguais). first:mt-0 para o 1o grupo nao abrir com espaco a mais.
  const grupoBusca =
    'col-span-full mt-2 border-t border-base-border/50 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400 first:mt-0 first:border-t-0 first:pt-0'

  function pillClasse(ativo: boolean): string {
    return `rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
      ativo
        ? 'border-brand bg-brand text-white'
        : 'border-base-border text-slate-300 hover:border-brand/50'
    }`
  }

  // 15/12/2026 (Etapa 3, lote 2a): chips dos filtros ativos, mostrados no modo
  // resultados. Cada um tem um "x" que remove AQUELE filtro e refaz a busca na
  // hora (sem voltar ao formulario inteiro). Reusa os mesmos rotulos do resumo
  // "Pesquisando por". Passo os filtros novos direto para pesquisar() para nao
  // depender do estado (que so atualiza no proximo render).
  const removerFiltroEBuscar = (novo: Filtros) => {
    setFiltros(novo)
    void pesquisar(novo)
  }
  const chipsFiltrosAtivos: { id: string; rotulo: string; limpar: () => void }[] = []
  if (filtros.tipo_radiografia)
    chipsFiltrosAtivos.push({ id: 'tipo', rotulo: t('resumoTipoRadiografia', { tipo: rotular(OPCOES_TIPO_RADIOGRAFIA, filtros.tipo_radiografia, traduzirTipoRadiografia) }), limpar: () => removerFiltroEBuscar({ ...filtros, tipo_radiografia: '' }) })
  if (filtros.quadrante)
    chipsFiltrosAtivos.push({ id: 'quadrante', rotulo: t('resumoQuadrante', { numero: filtros.quadrante }), limpar: () => removerFiltroEBuscar({ ...filtros, quadrante: '' }) })
  if (filtros.dentesSelecionados.length > 0)
    chipsFiltrosAtivos.push({ id: 'dentes', rotulo: t('resumoDentes', { dentes: filtros.dentesSelecionados.join(', ') }), limpar: () => removerFiltroEBuscar({ ...filtros, dentesSelecionados: [], quadrante: '' }) })
  if (filtros.termos.length > 0)
    chipsFiltrosAtivos.push({ id: 'termos', rotulo: t('resumoTermos', { termos: filtros.termos.map((x) => x.rotulo).join(' + ') }), limpar: () => removerFiltroEBuscar({ ...filtros, termos: [] }) })
  if (filtros.regiaoAnatomica)
    chipsFiltrosAtivos.push({ id: 'regiao', rotulo: t('resumoRegiao', { regiao: tAchadosEstruturados(`regioes.${filtros.regiaoAnatomica}` as Parameters<typeof tAchadosEstruturados>[0]) }), limpar: () => removerFiltroEBuscar({ ...filtros, regiaoAnatomica: '' }) })
  if (filtros.errosTecnicos.length > 0)
    chipsFiltrosAtivos.push({ id: 'erros', rotulo: t('resumoErroTecnico', { erro: filtros.errosTecnicos.map(rotuloErro).join(' ou ') }), limpar: () => removerFiltroEBuscar({ ...filtros, errosTecnicos: [] }) })
  if (filtros.denticao)
    chipsFiltrosAtivos.push({ id: 'denticao', rotulo: tSit('resumoDenticao', { valor: tSit(`denticoes.${filtros.denticao}`) }), limpar: () => removerFiltroEBuscar({ ...filtros, denticao: '' }) })
  if (filtros.situacao_dente)
    chipsFiltrosAtivos.push({ id: 'situacao', rotulo: tSit('resumoSituacao', { valor: tSit(`situacoes.${filtros.situacao_dente}`) }), limpar: () => removerFiltroEBuscar({ ...filtros, situacao_dente: '' }) })
  if (filtros.estrutura)
    chipsFiltrosAtivos.push({ id: 'estrutura', rotulo: tSit('resumoEstrutura', { valor: tSit(`estruturas.${filtros.estrutura}`) }), limpar: () => removerFiltroEBuscar({ ...filtros, estrutura: '' }) })

  return (
    <div className="flex min-h-screen bg-base">
      {/* menu recolhido: sobra espaco para a grade de imagens */}
      <Sidebar recolhivel />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />

        {/* Com resultados na tela, a pagina inteira rola: "overflow-x-clip"
            (e nao "overflow-y-auto") deixa os cabecalhos FIXOS (sticky)
            presos no topo da janela enquanto as imagens passam por baixo. */}
        <main
          ref={areaPrincipalRef}
          className={`flex-1 ${filtrosRecolhidos ? 'overflow-x-clip px-3 pb-3 sm:px-6' : 'overflow-y-auto p-3 sm:p-6'}`}
        >
          {/* Com resultados na tela (busca recolhida) o cabecalho fica numa
              linha so e menor: sobra altura para as duas linhas de imagens
              aparecerem inteiras. Ao rolar, ele sobe e some; fica so a barra
              de ferramentas fixa (mais abaixo). */}
          <div ref={topoFixoRef} className={filtrosRecolhidos ? 'pt-3' : ''}>
          {/* 05/12/2026 (Documento Mestre 2.2): com resultados na tela o titulo
              e "Resultados da busca", com o icone "Ir para busca avancada" ao
              lado (a tela nao e necessariamente um "voltar") */}
          {filtrosRecolhidos ? (
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-ink">
                {t('resultadosPrefixo')} <span className="text-brand-300">{t('resultadosDestaque')}</span>
              </h1>
              <button
                type="button"
                onClick={voltarBuscaAvancada}
                title={t('irBuscaAvancada')}
                aria-label={t('irBuscaAvancada')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-brand-300 backdrop-blur-sm transition hover:border-brand/50 hover:bg-white/10"
              >
                <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <h1 className="titulo-pagina tela-entra">
              {t('tituloPrefixo')} <span className="text-brand-300">{t('tituloDestaque')}</span>
            </h1>
          )}
          <p className={`mt-1 text-sm text-slate-400 ${filtrosRecolhidos ? 'hidden' : ''}`}>
            {t('subtitulo')}
            {totalDisponivel !== null && (
              <>
                {' '}
                <span className="font-semibold text-slate-200">{totalDisponivel}</span>{' '}
                {totalDisponivel === 1 ? t('totalDisponivelSingular') : t('totalDisponivelPlural')}.
              </>
            )}
          </p>

          {filtrosRecolhidos ? (
            // Busca recolhida: so uma barra fina com o botao de voltar, para
            // as imagens encontradas ocuparem a tela.
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {/* 15/12/2026 (Etapa 3, lote 2a): a contagem resume o total; os
                  chips mostram os filtros clinicos ativos, cada um removivel
                  pelo "x" que refaz a busca na hora (secao 4.2 do documento). */}
              {totalFiltrosAtivos > 0 && (
                <span className="text-xs text-slate-400">{t('filtrosEmUso', { total: totalFiltrosAtivos })}</span>
              )}
              {chipsFiltrosAtivos.map((c) => (
                <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-brand/40 bg-brand/10 px-2.5 py-0.5 text-xs text-slate-200">
                  {c.rotulo}
                  <button
                    type="button"
                    onClick={c.limpar}
                    disabled={pesquisando}
                    aria-label={t('removerFiltro', { filtro: c.rotulo })}
                    className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-status-danger/20 hover:text-status-danger disabled:opacity-50"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </span>
              ))}
              {erro && (
                <p className="text-sm text-red-400" role="alert">
                  {erro}
                  {podeTentarDeNovo && (
                    <button
                      type="button"
                      onClick={repetirPesquisa}
                      disabled={pesquisando}
                      className="ml-2 rounded-md border border-red-400/60 px-2 py-0.5 text-xs font-semibold text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      {t('tentarDeNovo')}
                    </button>
                  )}
                </p>
              )}
            </div>
          ) : (
          <>
          <section role="search" aria-label={t('buscaAvancadaTitulo')} className="busca-holofote mt-4 rounded-2xl border border-base-border bg-base-surface/35 p-4" onKeyDown={setasNasListas}>
            {/* titulo da busca e, NO FIM DA MESMA LINHA, o icone "Acesso
                rapido por tipo de exame" (as caixas de tipo abrem logo abaixo) */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-semibold text-ink">
                🔎 {t('buscaAvancadaTitulo')}
                <span className="ml-2 text-xs font-normal text-slate-400">{t('buscaAvancadaSubtitulo')}</span>
              </p>
              {/* acesso rapido por tipo de exame: abre o Banco de imagens */}
              <Link
                href="/banco-imagens"
                title={t('acessoRapidoTitulo')}
                className="flex items-center gap-2 rounded-xl border border-base-border bg-base-surface/40 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:border-brand/60"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand/15 text-xl" aria-hidden="true">
                  🦷
                </span>
                {t('acessoRapidoTitulo')}
                <span className="text-xs text-slate-400" aria-hidden="true">→</span>
              </Link>
            </div>

            {/* BUSCA POR TERMOS: os mesmos termos que o curador marca (grupos,
                achados, regioes, vocabulario odontologico com sinonimos) -
                sugestoes enquanto digita; ou palavras livres nos textos */}
            <div className="campo-holofote mb-3">
              <BuscaTermos
                catalogo={catalogo}
                selecionados={filtros.termos}
                onChange={(termos) => setFiltros((f) => ({ ...f, termos }))}
                permitirTexto
                multilingue
                rotuloCampo={t('campoTermos')}
                placeholder={t('placeholderTermos')}
                estilo={estiloCaixaFiltro()}
                autoFoco
              />
            </div>

            {/* HOLOFOTE (globals.css .busca-holofote): o campo em uso fica aceso e
                os demais quase apagados, como na Curadoria */}
            <div className="grade-busca grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <p className={grupoBusca}>{t('grupoPaciente')}</p>
              <div>
                <label className={campoLabel}>{t('campoGenero')}</label>
                <div role="toolbar" aria-label={t('campoGenero')} className="flex flex-wrap gap-2" onKeyDown={setasEntreBotoes}>
                  {[{ valor: '', chave: '' }, ...OPCOES_GENERO].map((o) => (
                    <button
                      key={o.valor || 'todos'}
                      type="button"
                      onClick={(e) => {
                        atualizarFiltro('genero', o.valor)
                        focarProximoCampo(e.currentTarget)
                      }}
                      className={pillClasse(filtros.genero === o.valor)}
                    >
                      {o.valor ? traduzirGenero(o.chave) : t('campoTodos')}
                    </button>
                  ))}
                </div>
              </div>

              {/* idade: minima e maxima na mesma caixa (junto do Genero, grupo
                  "Paciente") */}
              <div>
                <label className={campoLabel}>{t('campoIdade')}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={filtros.idade_min}
                    onChange={(e) => atualizarFiltro('idade_min', e.target.value)}
                    placeholder={t('campoIdadeMin')}
                    aria-label={t('campoIdadeMin')}
                    className={campoInput}
                    style={estiloCaixaFiltro()}
                  />
                  <span className="text-xs text-slate-400">–</span>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={filtros.idade_max}
                    onChange={(e) => atualizarFiltro('idade_max', e.target.value)}
                    placeholder={t('campoIdadeMax')}
                    aria-label={t('campoIdadeMax')}
                    className={campoInput}
                    style={estiloCaixaFiltro()}
                  />
                </div>
              </div>

              <p className={grupoBusca}>{t('grupoExame')}</p>
              {/* DENTES: por dente ou por grupo (incisivos, caninos, pre-
                  molares, molares, terceiros molares). Os antigos filtros
                  Arcada, Lado e Quadrante sairam desta tela. */}
              {/* rotulo FORA da caixa, na mesma altura dos rotulos vizinhos
                  (Genero, Tipo de exame) - a caixa fica alinhada com elas */}
              <div className="col-span-2">
                <label className={campoLabel}>{t('campoDentes')}</label>
                <div className="rounded-lg border p-2.5" style={estiloCaixaFiltro()}>
                  <SeletorDentesGrupos
                    key={chaveSeletorDentes}
                    dentesSelecionados={filtros.dentesSelecionados}
                    onChange={(dentes) => setFiltros((f) => ({ ...f, dentesSelecionados: dentes, quadrante: '' }))}
                  />
                  {/* Modo ANY/TODOS - so aparece com mais de 1 dente marcado
                      (pedido explicito, secao 14: "nao fazer o usuario
                      selecionar um modo quando houver apenas um dente"). */}
                  {filtros.dentesSelecionados.length > 1 && (
                    <div className="mt-2 flex items-center gap-3 text-xs text-slate-300">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="modo_dentes"
                          checked={filtros.modoDentes === 'qualquer_um'}
                          onChange={() => setFiltros({ ...filtros, modoDentes: 'qualquer_um' })}
                        />
                        {t('modoQualquerUm')}
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="modo_dentes"
                          checked={filtros.modoDentes === 'todos'}
                          onChange={() => setFiltros({ ...filtros, modoDentes: 'todos' })}
                        />
                        {t('modoTodos')}
                      </label>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="filtro-tipo-exame" className={campoLabel}>{t('campoTipoExame')}</label>
                <select
                  id="filtro-tipo-exame"
                  value={filtros.tipo_radiografia}
                  onChange={(e) => atualizarFiltro('tipo_radiografia', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {OPCOES_TIPO_RADIOGRAFIA.map((o) => (
                    <option className="bg-white text-slate-900" key={o.valor} value={o.valor}>{traduzirTipoRadiografia(o.chave)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="filtro-regiao-anatomica" className={campoLabel}>{t('campoRegiaoAnatomica')}</label>
                <select
                  id="filtro-regiao-anatomica"
                  value={filtros.regiaoAnatomica}
                  onChange={(e) => atualizarFiltro('regiaoAnatomica', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {REGIOES_ANATOMICAS.map((valor) => (
                    <option className="bg-white text-slate-900" key={valor} value={valor}>
                      {tAchadosEstruturados(`regioes.${valor}` as Parameters<typeof tAchadosEstruturados>[0])}
                    </option>
                  ))}
                </select>
                {/* 30/11/2026 (VTRI): para a pesquisa, contar so o que o curador afirmou */}
                {filtros.regiaoAnatomica && (
                  <label className="mt-1 flex items-center gap-1.5 text-xs text-ink-2">
                    <input
                      type="checkbox"
                      checked={filtros.regiaoConfirmada}
                      onChange={(e) => setFiltros((f) => ({ ...f, regiaoConfirmada: e.target.checked }))}
                    />
                    {t('soRegiaoConfirmada')}
                  </label>
                )}
              </div>

              <p className={grupoBusca}>{t('grupoQualidade')}</p>
              <div className="col-span-2">
                <label htmlFor={idErroTecnico} className={campoLabel}>{t('campoErroTecnico')}</label>
                <FiltroErrosTecnicos
                  idCampo={idErroTecnico}
                  selecionados={filtros.errosTecnicos}
                  onChange={(errosTecnicos) => setFiltros((f) => ({ ...f, errosTecnicos }))}
                  estilo={estiloCaixaFiltro()}
                />
              </div>

              <div>
                <label htmlFor="filtro-qualidade-tecnica" className={campoLabel}>{t('campoQualidadeTecnica')}</label>
                <select
                  id="filtro-qualidade-tecnica"
                  value={filtros.qualidade_tecnica}
                  onChange={(e) => atualizarFiltro('qualidade_tecnica', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {OPCOES_QUALIDADE_TECNICA.map((o) => (
                    <option className="bg-white text-slate-900" key={o.valor} value={o.valor}>{traduzirQualidadeTecnica(o.chave)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="filtro-origem" className={campoLabel}>{t('campoOrigem')}</label>
                <select
                  id="filtro-origem"
                  value={filtros.origem}
                  onChange={(e) => atualizarFiltro('origem', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {OPCOES_ORIGEM.map((o) => (
                    <option className="bg-white text-slate-900" key={o.valor} value={o.valor}>{traduzirOrigem(o.chave)}</option>
                  ))}
                </select>
              </div>

              {/* 15/12/2026: nivel de curadoria - completa (com achados) x so
                  anonimizacao + metadados/regiao */}
              <div>
                <label htmlFor="filtro-curadoria" className={campoLabel}>{t('campoCuradoria')}</label>
                <select
                  id="filtro-curadoria"
                  value={filtros.curadoria}
                  onChange={(e) => atualizarFiltro('curadoria', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {OPCOES_CURADORIA.map((o) => (
                    <option className="bg-white text-slate-900" key={o.valor} value={o.valor}>{traduzirCuradoria(o.chave)}</option>
                  ))}
                </select>
              </div>

              <p className={grupoBusca}>{t('grupoClassificacao')}</p>
              {/* 23/11/2026: denticao, situacao do dente (odontograma) e
                  estrutura fora dos dentes - lib/situacaoDentaria.ts */}
              <div>
                <label htmlFor="filtro-denticao" className={campoLabel}>{tSit('denticao')}</label>
                <select
                  id="filtro-denticao"
                  value={filtros.denticao}
                  onChange={(e) => atualizarFiltro('denticao', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {DENTICOES.map((valor) => (
                    <option className="bg-white text-slate-900" key={valor} value={valor}>{tSit(`denticoes.${valor}`)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="filtro-situacao-dente" className={campoLabel}>{tSit('filtroSituacao')}</label>
                <select
                  id="filtro-situacao-dente"
                  value={filtros.situacao_dente}
                  onChange={(e) => atualizarFiltro('situacao_dente', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {SITUACOES.map(({ valor }) => (
                    <option className="bg-white text-slate-900" key={valor} value={valor}>{tSit(`situacoes.${valor}`)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="filtro-estrutura" className={campoLabel}>{tSit('filtroEstrutura')}</label>
                <select
                  id="filtro-estrutura"
                  value={filtros.estrutura}
                  onChange={(e) => atualizarFiltro('estrutura', e.target.value)}
                  className={campoInput}
                  style={estiloCaixaFiltro()}
                >
                  <option className="bg-white text-slate-900" value="">{t('opcaoTodas')}</option>
                  {ESTRUTURAS.map((valor) => (
                    <option className="bg-white text-slate-900" key={valor} value={valor}>{tSit(`estruturas.${valor}`)}</option>
                  ))}
                </select>
              </div>

            </div>

            {/* Resumo do que esta selecionado no momento (secao 39 do
                pedido) - so os filtros da classificacao odontologica nova,
                que sao os que mais mudam de estado (quadrante/dentes/modo)
                e onde fica menos obvio "o que exatamente vou pesquisar". */}
            {(filtros.tipo_radiografia || filtros.quadrante || filtros.dentesSelecionados.length > 0 || filtros.termos.length > 0 || filtros.regiaoAnatomica || filtros.errosTecnicos.length > 0 || filtros.denticao || filtros.situacao_dente || filtros.estrutura) && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3 py-2 text-xs text-slate-300">
                <span className="font-medium text-brand-300">{t('resumoSelecaoTitulo')}:</span>
                {filtros.tipo_radiografia && (
                  <span>
                    {t('resumoTipoRadiografia', { tipo: rotular(OPCOES_TIPO_RADIOGRAFIA, filtros.tipo_radiografia, traduzirTipoRadiografia) })}
                  </span>
                )}
                {filtros.quadrante && <span>{t('resumoQuadrante', { numero: filtros.quadrante })}</span>}
                {filtros.dentesSelecionados.length > 0 && (
                  <span>{t('resumoDentes', { dentes: filtros.dentesSelecionados.join(', ') })}</span>
                )}
                {filtros.dentesSelecionados.length > 1 && (
                  <span>
                    {t('resumoModo', { modo: filtros.modoDentes === 'todos' ? t('modoTodos') : t('modoQualquerUm') })}
                  </span>
                )}
                {filtros.termos.length > 0 && (
                  <span>{t('resumoTermos', { termos: filtros.termos.map((x) => x.rotulo).join(' + ') })}</span>
                )}
                {filtros.regiaoAnatomica && (
                  <span>
                    {t('resumoRegiao', {
                      regiao: tAchadosEstruturados(`regioes.${filtros.regiaoAnatomica}` as Parameters<typeof tAchadosEstruturados>[0]),
                    })}
                  </span>
                )}
                {filtros.errosTecnicos.length > 0 && (
                  <span>{t('resumoErroTecnico', { erro: filtros.errosTecnicos.map(rotuloErro).join(' ou ') })}</span>
                )}
                {filtros.denticao && <span>{tSit('resumoDenticao', { valor: tSit(`denticoes.${filtros.denticao}`) })}</span>}
                {filtros.situacao_dente && (
                  <span>{tSit('resumoSituacao', { valor: tSit(`situacoes.${filtros.situacao_dente}`) })}</span>
                )}
                {filtros.estrutura && <span>{tSit('resumoEstrutura', { valor: tSit(`estruturas.${filtros.estrutura}`) })}</span>}
              </div>
            )}

            <div className="mt-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => pesquisar()}
                disabled={pesquisando}
                className="flex items-center gap-2 rounded-lg bg-brand hover:bg-brand-hover px-5 py-2.5 text-sm font-medium text-white shadow-glow transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                🔍 {pesquisando ? t('pesquisando') : t('botaoPesquisar')}
              </button>
              <button
                type="button"
                onClick={limparFiltros}
                disabled={pesquisando}
                className="rounded-lg border border-base-border px-4 py-2.5 text-sm text-slate-300 hover:border-status-danger hover:text-status-danger disabled:opacity-50"
              >
                {t('botaoLimparFiltros')}
              </button>
              {erro && (
                <p className="text-sm text-red-400" role="alert">
                  {erro}
                  {podeTentarDeNovo && (
                    <button
                      type="button"
                      onClick={repetirPesquisa}
                      disabled={pesquisando}
                      className="ml-2 rounded-md border border-red-400/60 px-2 py-0.5 text-xs font-semibold text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      {t('tentarDeNovo')}
                    </button>
                  )}
                </p>
              )}
            </div>
          </section>
          </>
          )}
          </div>

          <div className={filtrosRecolhidos ? 'mt-2' : 'mt-6'}>
            {/* 29/11/2026: termo de diagnostico mais especifico que a radiografia
                permite confirmar - mostra o achado da ficha e explica por que */}
            {jaPesquisou && !pesquisando && avisosTermos.length > 0 && (
              <div role="note" className="mb-3 space-y-1 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-sm text-ink">
                {avisosTermos.map((a) => (
                  <p key={a.termo}>
                    {t('avisoTermoEspecifico', {
                      termo: a.termo,
                      mostrando: a.mostrando
                        .map((tk) =>
                          tk.startsWith('estrutura:') ? tSit(`estruturas.${tk.slice(10)}`) : rotuloDoToken(tk) ?? tk
                        )
                        .join(', '),
                    })}
                  </p>
                ))}
              </div>
            )}
            {jaPesquisou && !pesquisando && totalResultados > 0 && explicacaoDecs.length > 0 && <ExplicacaoBuscaDecs explicacoes={explicacaoDecs} />}
            {!jaPesquisou ? (
              <p className="py-4 text-center text-slate-500">
                {t('dicaUseFiltros')}
              </p>
            ) : pesquisando ? (
              <p className="py-12 text-center text-slate-500">{t('pesquisando')}</p>
            ) : totalResultados === 0 ? (
              <p className="py-12 text-center text-slate-500">
                {t('nenhumaImagemEncontrada')}
              </p>
            ) : (
              <>
                {/* BARRA DE FERRAMENTAS FIXA (pedido de 20/10/2026), no padrao
                    dos grandes visualizadores de imagens (Google Fotos, Lightroom):
                    o titulo "Pesquisa avancada" e o botao grande de voltar ROLAM
                    para cima e somem; esta barra fica presa no topo, numa linha
                    so e enxuta. Ao encostar no topo ela ganha fundo translucido,
                    sombra suave e um botao compacto de voltar - as imagens passam
                    por baixo dela. */}
                <div
                  data-barra-grade
                  className={
                    filtrosRecolhidos
                      ? `barra-presa -mx-6 mb-2 px-6 py-2 transition-[background-color,box-shadow,border-color] duration-200 ${
                          barraRolada
                            ? 'border-b border-base-border/70 bg-base/85 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.6)] backdrop-blur-md'
                            : 'border-b border-transparent bg-base'
                        }`
                      : 'mb-2'
                  }
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {filtrosRecolhidos && barraRolada && (
                      <button
                        type="button"
                        onClick={voltarBuscaAvancada}
                        title={t('irBuscaAvancada')}
                        aria-label={t('irBuscaAvancada')}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-brand-300 backdrop-blur-sm transition hover:border-brand/50 hover:bg-white/10"
                      >
                        <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
                      </button>
                    )}
                    <span className="flex h-8 items-center rounded-full bg-brand/10 px-3 text-xs font-medium text-brand-300">
                      {totalResultados} {totalResultados === 1 ? t('imagemEncontradaSingular') : t('imagensEncontradasPlural')}
                      {resultados.length < totalResultados && (
                        <span className="ml-1.5 text-slate-500">{t('mostrandoPrimeiras', { quantidade: resultados.length })}</span>
                      )}
                    </span>

                    {/* selecao em lote: "Selecionar todas", atalhos que SOMAM a
                        selecao atual e um campo para digitar qualquer quantidade */}
                    <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-base-border bg-base-surface/50 px-1.5">
                      {!barraRolada && <span className="px-1 text-[11px] font-medium text-slate-400">{t('selecaoLabel')}</span>}
                      <button
                        type="button"
                        onClick={selecionarTodas}
                        className="rounded-md px-2 py-0.5 text-xs text-slate-300 hover:bg-white/5 hover:text-brand-300"
                      >
                        {t('selecionarTodas', { quantidade: resultados.length })}
                      </button>
                      {/* 29/11/2026 (relatorio, pontos 06 e 16): so o atalho +10; os +15/+20/+25
                          sairam - qualquer outra quantidade vai no campo ao lado */}
                      <button
                        type="button"
                        onClick={() => selecionarMais(10)}
                        className="rounded-md px-1.5 py-0.5 text-xs text-slate-300 hover:bg-white/5 hover:text-brand-300"
                      >
                        +10
                      </button>
                      <span className="mx-0.5 h-4 w-px bg-base-border" aria-hidden="true" />
                      <input
                        type="number"
                        min={1}
                        max={resultados.length}
                        value={quantidadeLote}
                        onChange={(e) => setQuantidadeLote(Number(e.target.value))}
                        aria-label={t('selecionarMaisBotao')}
                        className="w-12 rounded-md border border-base-border bg-base-surface2 px-1.5 py-0.5 text-xs text-slate-100 outline-hidden focus:border-brand"
                      />
                      <button
                        type="button"
                        onClick={() => selecionarMais(quantidadeLote)}
                        className="rounded-md px-2 py-0.5 text-xs text-slate-300 hover:bg-white/5 hover:text-brand-300"
                      >
                        {t('selecionarMaisBotao')}
                      </button>
                      <span className="flex items-center gap-1" style={lugarGuardado}>
                        <span className="mx-0.5 h-4 w-px bg-base-border" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={limparSelecao}
                          className="rounded-md px-2 py-0.5 text-xs text-slate-400 hover:bg-white/5 hover:text-status-danger"
                        >
                          {t('limparSelecao')}
                        </button>
                      </span>
                    </div>

                    <div className="ml-auto flex flex-wrap items-center gap-1.5" style={lugarGuardado}>
                      {/* 05/12/2026 (Documento Mestre 2.3): as acoes so aparecem
                          depois de escolher imagens; sem icone de impressao */}
                      <AcoesSelecao itens={itensDaBarra} soIcone={barraRolada} />
                      <button
                        type="button"
                        onClick={() =>
                          itensSelecionados.length > 0 && itensSelecionados.every(ehVolumetrica)
                            ? setIndiceVisualizador(0)
                            : setVisualizacao(0)
                        }
                        className="flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white shadow-glow transition hover:bg-brand-hover"
                      >
                        ▶{' '}
                        {barraRolada
                          ? t('verSelecionadasCurto', { quantidade: quantidadeNaBarra })
                          : quantidadeNaBarra > 1
                            ? t('verSelecionadasPlural', { quantidade: quantidadeNaBarra })
                            : t('verSelecionadasSingular', { quantidade: quantidadeNaBarra })}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Grade de resultados: CINCO imagens por linha e DUAS linhas
                    inteiras na tela (o tamanho do quadrado e calculado pela
                    altura e largura que sobram - ver ajustarGrade; as demais
                    linhas aparecem rolando). Cada quadrado mostra so a imagem,
                    em versao REDUZIDA (carrega rapido: aqui ela so serve para
                    escolher), e nos cantos:
                    - em cima, a direita: caixa de selecao;
                    - embaixo, a direita: numero de marcacoes do curador, o "i"
                      e a lupa.
                    "i": mouse em cima mostra as informacoes DENTRO do proprio
                    quadrado, cobrindo a imagem; um clique fixa, outro esconde.
                    Lupa: mouse em cima dobra o quadrado e carrega a versao
                    maior (400 px); tirou o mouse do quadrado, volta. Os icones
                    acompanham o canto e mantem o tamanho (escala inversa). */}
                <div
                  ref={gradeRef}
                  className="grid grid-cols-1 justify-center gap-[12px] pb-2 min-[480px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-5"
                  // 5 por linha (gap de 12 px exatos: a conta do lado depende dele); com o menu aberto num tablet cabem menos, e a primeira coluna ficava atras dele
                  style={ladoCartao ? { gridTemplateColumns: `repeat(auto-fill, ${ladoCartao}px)`, maxWidth: 5 * ladoCartao + 48, marginInline: 'auto' } : undefined}
                >
                  {resultados.map((imagem, indice) => {
                    const marcada = selecionados.includes(imagem.curation_id)
                    const ampliado = cartaoAmpliado === imagem.curation_id
                    const infoAberta = infoFixadas.includes(imagem.curation_id) || infoPassando === imagem.curation_id
                    const infoFixada = infoFixadas.includes(imagem.curation_id)
                    const totalMarcacoes = imagem.total_marcacoes ?? (imagem.marcacoes ?? []).length
                    const formasMarcacao = imagem.marcacoes_exibicao ?? imagem.marcacoes ?? []
                    const mostrandoMarcacoes = marcacoesVisiveis.includes(imagem.curation_id) && formasMarcacao.length > 0
                    const proporcao = proporcoes[imagem.curation_id]
                    const linhasInfo = infoAberta ? descrever({ ...imagem, numero: indice + 1 }) : []
                    return (
                      <div key={imagem.curation_id} className="relative aspect-square">
                        <div
                          data-cartao-imagem
                          data-curation={imagem.curation_id}
                          onMouseLeave={() => {
                            if (ampliado && ampliacaoFixa !== imagem.curation_id) setAmpliacao(null)
                          }}
                          style={
                            ampliado && ampliacao
                              ? {
                                  transformOrigin: ampliacao.origemQuadro,
                                  transform: `translate(${ampliacao.dx}px, ${ampliacao.dy}px) scale(2)`,
                                }
                              : undefined
                          }
                          className={`absolute inset-0 rounded-lg border bg-black transition-transform duration-200 motion-reduce:transition-none ${
                            ampliado ? 'z-30 shadow-2xl' : 'z-0'
                          } ${marcada ? 'border-brand ring-2 ring-brand/60' : ampliado ? 'border-brand/60' : 'border-base-border'}`}
                        >
                          {/* 15/12/2026 (erro #7, decisao do Luciano invertendo a de
                              20/10): clicar na miniatura ABRE o visualizador da
                              imagem. A selecao continua no quadradinho e a lupa no
                              hover (icone proprio). */}
                          <div
                            role="button"
                            tabIndex={0}
                            aria-label={t('abrirImagemNumero', { numero: indice + 1 })}
                            onClick={() => abrirDetalhe(imagem.curation_id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                abrirDetalhe(imagem.curation_id)
                              }
                            }}
                            className="relative block h-full w-full cursor-pointer overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          >
                            <MiniaturaImagem
                              curationId={imagem.curation_id}
                              tamanho="miniatura"
                              alt={imagem.descricao_didatica ?? t('imagemNumero', { numero: indice + 1 })}
                              className="h-full w-full bg-black object-contain"
                              onProporcao={(r) =>
                                setProporcoes((atual) => (atual[imagem.curation_id] === r ? atual : { ...atual, [imagem.curation_id]: r }))
                              }
                            />
                            {/* versao maior (lupa): carregada na 1a vez que a lupa e usada
                                e mantida por cima enquanto ampliado */}
                            {ampliadasCarregadas.includes(imagem.curation_id) && (
                              <MiniaturaImagem
                                curationId={imagem.curation_id}
                                tamanho="ampliada"
                                transparenteAoCarregar
                                alt=""
                                className={`absolute inset-0 h-full w-full object-contain transition-opacity ${ampliado ? 'opacity-100' : 'opacity-0'}`}
                              />
                            )}
                            {/* 15/12/2026: selo para a imagem curada so por
                                anonimizacao + regiao (sem achados curados) */}
                            {imagem.modo_curadoria === 'metadados' && (
                              <span
                                className="pointer-events-none absolute left-1 top-1 rounded-full bg-amber-500/85 px-2 py-0.5 text-[10px] font-semibold text-white shadow"
                                title={t('seloMetadadosAjuda')}
                              >
                                {t('seloMetadados')}
                              </span>
                            )}
                          </div>

                          {/* pintura das estruturas (por baixo das marcacoes) */}
                          {pintura.visivel(imagem.curation_id) && proporcaoValida(proporcao) && (
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden rounded-lg">
                              <div
                                className="relative max-h-full max-w-full"
                                style={{
                                  aspectRatio: String(proporcao),
                                  width: proporcao >= 1 ? '100%' : 'auto',
                                  height: proporcao >= 1 ? 'auto' : '100%',
                                }}
                              >
                                <CamadaSegmentacoes segmentacoes={pintura.dados(imagem.curation_id)} />
                              </div>
                            </div>
                          )}

                          {/* marcacoes do curador sobre a miniatura (clique no numero):
                              caixa do tamanho EXATO da imagem dentro do quadrado.
                              Mouse sobre uma forma mostra a descricao dela; clique
                              numa forma isola (outro clique mostra todas). */}
                          {mostrandoMarcacoes && proporcaoValida(proporcao) && (
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden rounded-lg">
                              <div
                                className="relative max-h-full max-w-full"
                                style={{
                                  aspectRatio: String(proporcao),
                                  width: proporcao >= 1 ? '100%' : 'auto',
                                  height: proporcao >= 1 ? 'auto' : '100%',
                                }}
                              >
                                {/* mouse sobre a forma: mostra a descricao dela */}
                                <CamadaMarcacoes marcacoes={formasMarcacao} estilo="discreto" holofoteLigado={holofotesLigados.includes(imagem.curation_id)} />
                              </div>
                            </div>
                          )}

                          {/* informacoes da imagem: cobrem o quadrado inteiro, do mesmo tamanho */}
                          {infoAberta && (
                            <div
                              role="tooltip"
                              className="absolute inset-0 z-10 overflow-y-auto rounded-lg border border-brand-300/50 bg-base-surface/95 p-2 pb-8 text-left text-[11px] leading-snug shadow-xl backdrop-blur-sm"
                            >
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-brand-300">
                                {tMarcacoes('tituloImagem', { numero: indice + 1 })}
                              </p>
                              {linhasInfo.length === 0 ? (
                                <p className="italic text-slate-400">{tMarcacoes('semDescricao')}</p>
                              ) : (
                                <dl className="space-y-0.5">
                                  {linhasInfo.map((l) => (
                                    <div key={l.rotulo}>
                                      <dt className="inline font-semibold text-slate-400">{l.rotulo}: </dt>
                                      <dd className="inline whitespace-pre-line text-ink">{l.valor}</dd>
                                    </div>
                                  ))}
                                </dl>
                              )}
                            </div>
                          )}

                          <label
                            className={`absolute right-1 top-1 z-20 flex h-5 w-5 origin-top-right cursor-pointer items-center justify-center rounded-md bg-black/70 transition-transform duration-200 ${
                              ampliado ? 'scale-50' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={marcada}
                              onChange={() => alternarSelecao(imagem.curation_id)}
                              aria-label={t('selecionarImagem', { numero: indice + 1 })}
                              className="h-3.5 w-3.5 accent-brand"
                            />
                          </label>
                          <div
                            style={
                              ampliado && ampliacao
                                ? {
                                    // icones SEMPRE no canto de baixo a direita (pedido de
                                    // 22/10/2026), no mesmo tamanho: desfaz so a escala 2 do quadro
                                    transformOrigin: 'bottom right',
                                    transform: 'scale(0.5)',
                                  }
                                : undefined
                            }
                            className="absolute bottom-1 right-1 z-20 flex max-w-[calc(100%-0.5rem)] flex-wrap items-center justify-end gap-1 transition-transform duration-200"
                          >
                            <button
                              type="button"
                              disabled={formasMarcacao.length === 0}
                              onClick={(e) => {
                                e.preventDefault()
                                // um clique mostra as marcacoes sobre a imagem; outro esconde
                                setMarcacoesVisiveis((lista) =>
                                  lista.includes(imagem.curation_id)
                                    ? lista.filter((id) => id !== imagem.curation_id)
                                    : [...lista, imagem.curation_id]
                                )
                              }}
                              aria-pressed={mostrandoMarcacoes}
                              title={
                                formasMarcacao.length === 0
                                  ? t('marcacoesNaImagem', { total: totalMarcacoes })
                                  : mostrandoMarcacoes
                                    ? t('esconderMarcacoes', { total: totalMarcacoes })
                                    : t('mostrarMarcacoes', { total: totalMarcacoes })
                              }
                              aria-label={
                                mostrandoMarcacoes
                                  ? t('esconderMarcacoes', { total: totalMarcacoes })
                                  : t('mostrarMarcacoes', { total: totalMarcacoes })
                              }
                              className={`flex items-center gap-0.5 rounded-full border bg-white/90 px-1.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm disabled:cursor-default dark:bg-black/70 ${
                                mostrandoMarcacoes
                                  ? 'border-amber-500 text-amber-800 ring-2 ring-amber-300/70 dark:border-amber-300 dark:text-amber-100'
                                  : totalMarcacoes > 0
                                    ? 'border-amber-500/70 text-amber-800 hover:border-amber-500 dark:border-amber-300/60 dark:text-amber-200 dark:hover:border-amber-300'
                                    : 'border-slate-400/50 text-slate-500 dark:border-slate-500/50 dark:text-slate-400'
                              }`}
                            >
                              {/* alfinete de marcacao */}
                              <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z" />
                                <circle cx="12" cy="11" r="2" />
                              </svg>
                              {totalMarcacoes}
                            </button>
                            {/* pintura das estruturas */}
                            {(imagem.total_segmentacoes ?? 0) > 0 && (
                              <BotaoPintura
                                total={imagem.total_segmentacoes ?? 0}
                                ligado={pintura.visivel(imagem.curation_id)}
                                onAlternar={() => pintura.alternar(imagem.curation_id)}
                              />
                            )}
                            {/* holofote: escurece fora das marcacoes */}
                            {mostrandoMarcacoes && (
                              <BotaoHolofote
                                ligado={holofotesLigados.includes(imagem.curation_id)}
                                onAlternar={() =>
                                  setHolofotesLigados((lista) =>
                                    lista.includes(imagem.curation_id)
                                      ? lista.filter((id) => id !== imagem.curation_id)
                                      : [...lista, imagem.curation_id]
                                  )
                                }
                              />
                            )}
                            <button
                              type="button"
                              onMouseEnter={() => setInfoPassando(imagem.curation_id)}
                              onMouseLeave={() => setInfoPassando((v) => (v === imagem.curation_id ? null : v))}
                              onClick={(e) => {
                                e.preventDefault()
                                // um clique fixa; outro esconde na hora (mesmo com o mouse em cima)
                                setInfoFixadas((lista) =>
                                  lista.includes(imagem.curation_id)
                                    ? lista.filter((id) => id !== imagem.curation_id)
                                    : [...lista, imagem.curation_id]
                                )
                                if (infoFixada) setInfoPassando(null)
                              }}
                              aria-pressed={infoFixada}
                              aria-expanded={infoAberta}
                              title={infoFixada ? tMarcacoes('fecharDescricao') : tMarcacoes('abrirDescricao')}
                              aria-label={infoFixada ? tMarcacoes('fecharDescricao') : tMarcacoes('abrirDescricao')}
                              className={`flex items-center rounded-full border bg-white/90 px-1.5 py-0.5 backdrop-blur-sm dark:bg-black/70 ${
                                infoFixada
                                  ? 'border-brand text-brand-700 ring-2 ring-brand-300/70 dark:border-brand-300 dark:text-brand-50'
                                  : 'border-brand/50 text-brand-700 hover:border-brand-hover dark:border-brand-300/50 dark:text-brand-50 dark:hover:border-brand-300'
                              }`}
                            >
                              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 11v6M12 7.5v.5" strokeLinecap="round" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              onMouseEnter={(e) => {
                                if (!ampliado && ampliacaoFixa === null) setAmpliacao(calcularAmpliacao(imagem.curation_id, e.currentTarget))
                                setAmpliadasCarregadas((lista) =>
                                  lista.includes(imagem.curation_id) ? lista : [...lista, imagem.curation_id]
                                )
                              }}
                              onClick={(e) => {
                                // clique (ou toque no celular): fixa a ampliacao; outro clique volta
                                e.preventDefault()
                                setAmpliadasCarregadas((lista) =>
                                  lista.includes(imagem.curation_id) ? lista : [...lista, imagem.curation_id]
                                )
                                if (ampliacaoFixa === imagem.curation_id) {
                                  setAmpliacaoFixa(null)
                                  setAmpliacao(null)
                                } else {
                                  setAmpliacaoFixa(imagem.curation_id)
                                  setAmpliacao(calcularAmpliacao(imagem.curation_id, e.currentTarget))
                                }
                              }}
                              title={t('ampliarImagem')}
                              aria-label={t('ampliarImagem')}
                              aria-pressed={ampliado}
                              className="flex items-center rounded-full border border-brand/50 bg-white/90 px-1.5 py-0.5 text-brand-700 backdrop-blur-sm hover:border-brand-hover dark:border-brand-300/50 dark:bg-black/70 dark:text-brand-50 dark:hover:border-brand-300"
                            >
                              {/* lupa com "+" */}
                              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                                <circle cx="11" cy="11" r="6.5" />
                                <path d="M20 20l-4.2-4.2M11 8.5v5M8.5 11h5" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {visualizacao !== null && itensSelecionados.length > 0 && (
        <VisualizacaoSelecionadas
          itens={itensSelecionados}
          indiceInicial={visualizacao}
          podeCalibrar={podeCalibrar}
          podePintar={podePintar}
          podeVolumetria={podeVolumetria}
          onFechar={() => setVisualizacao(null)}
          onTrabalhar={(indice) => {
            setVisualizacao(null)
            setIndiceVisualizador(indice)
          }}
        />
      )}
      {indiceVisualizador !== null && itensSelecionados.length > 0 && (
        <VisualizadorSequencial
          itens={itensSelecionados}
          indiceInicial={indiceVisualizador}
          onFechar={() => {
            setVisualizacao(indiceVisualizador)
            setIndiceVisualizador(null)
          }}
          descricaoAoLado
        />
      )}
    </div>
  )
}

export default function PesquisaPage() {
  const tComum = useTranslations('Comum')
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-base">
          <p className="text-slate-300">{tComum('carregando')}</p>
        </main>
      }
    >
      <PesquisaConteudo />
    </Suspense>
  )
}
