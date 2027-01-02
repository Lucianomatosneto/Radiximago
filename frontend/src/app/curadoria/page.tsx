'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import BotaoInicio from '../../components/BotaoInicio'
import Logo from '../../components/Logo'
import { CaixaModalidade, ORDEM_MODALIDADES, PerguntaModalidade, totalDaFila } from '../../components/curadoria/EscolhaModalidade'
import FilaCuradoriaHorizontal, { ImagemPendente } from '../../components/curadoria/FilaCuradoriaHorizontal'
import PainelVisualizador, { ViewerInfo } from '../../components/curadoria/PainelVisualizador'
import type { VisorNativoHandle } from '../../components/visualizador/VisualizadorNativo2D'
// 05/12/2026 (decisao do Luciano): tomografia na Curadoria abre na ESTACAO DE
// TRABALHO do Radix (cornerstone3D).
// O motor de imagens so roda no navegador (WebGL).
const EstacaoTrabalho = dynamic(() => import('../../components/estacao/EstacaoTrabalho'), { ssr: false })
import MarcadorAchado from '../../components/curadoria/MarcadorAchado'
import MarcadorTomografia from '../../components/curadoria/MarcadorTomografia'
import PintorSegmentacao from '../../components/segmentacao/PintorSegmentacao'
import AvisoTextoNaImagem from '../../components/curadoria/AvisoTextoNaImagem'
import { janelaPorCima } from '../../lib/digitando'
import { useConfirmacao } from '../../components/useConfirmacao'
import ControleOrientacao, { type AcoesDoGiro } from '../../components/curadoria/ControleOrientacao'
import { girarMarcacoes, type Giro } from '../../lib/orientacao'
import ColunaFichaCuradoria from '../../components/curadoria/ColunaFichaCuradoria'
import { FormularioFicha, FORM_VAZIO } from '../../components/curadoria/FichaCuradoriaForm'
import { ETAPA_INICIAL, SECAO_DA_ETAPA, SECAO_DO_CAMPO, primeiraEtapa, type EtapaFicha, type SecaoFicha } from '../../lib/secoesCuradoria'
import { aplicarMacro, type CampoVoz, type MacroVoz } from '../../lib/vozCuradoria'
import { conferirFicha } from '../../lib/conferenciaFicha'
import { erroCabeNoExame } from '../../lib/errosTecnicos'
import { achadosDaApi, achadosParaApi, comAchados, marcacoesSincronizadas, regioesPadraoDoExame } from '../../lib/achadosFicha'
import { SECOES_OPCIONAIS, estadoSecoes, temConteudo } from '../../lib/progressoFicha'
import { SECOES_FICHA } from '../../lib/secoesCuradoria'
import GuiaLaudo, { guiaJaVisto } from '../../components/curadoria/GuiaLaudo'
import MenuMacros from '../../components/curadoria/MenuMacros'
import { ListaConferencia } from '../../components/curadoria/ColunaFichaCuradoria'
import BarraSuperiorCuradoria from '../../components/curadoria/BarraSuperiorCuradoria'
import ModalMotivo from '../../components/curadoria/ModalMotivo'
import PainelVoz from '../../components/curadoria/PainelVoz'
import { ReviewInfo } from '../../components/curadoria/SegundaOpiniaoBanner'
import { useVerificarSessao } from '../../lib/useVerificarSessao'
import { VERSAO_PUBLICADA } from '../../lib/versao'
import AvisoSemConexao from '../../components/AvisoSemConexao'
import { TIPOS_COM_ODONTOGRAMA } from '../../lib/situacaoDentaria'

// suporte: so leitura na API (02/11/2026); professor (08/11/2026): so as
// imagens que ELE enviou, como sugestao ao curador (nao aprova)
const PERFIS_PERMITIDOS = ['administrador', 'curador', 'professor']
// tipos com a imagem em cima e a ficha em cartoes baixos (23/11/2026)
const TIPOS_IMAGEM_EM_CIMA = ['panoramica', 'oclusal', 'tomografia']

// Usados so pra rotular tipo_radiografia/achado_principal nos cards de
// "Aguardando sua decisao" (mesmos rotulos usados em toda a Curadoria e em
// Pesquisa avancada) - mesmo padrao ja usado em segunda-opiniao/page.tsx.
const OPCOES_TIPO_RADIOGRAFIA = ['periapical', 'panoramica', 'interproximal', 'oclusal']
const CHAVE_ACHADO: Record<string, string> = {
  normal: 'normal',
  carie: 'carie',
  lesao_periapical: 'lesaoPeriapical',
  perda_ossea: 'perdaOssea',
  dente_incluso: 'denteIncluso',
  tratamento_endodontico: 'tratamentoEndodontico',
  erro_tecnico: 'erroTecnico',
  outro: 'outro',
}

interface FichaAtiva {
  curationId: number
  orthancReferenceId: number
}


// Item de /curation/reviews/answered (mesmo formato de /reviews/pending)
// + o parecer do revisor, que vem de uma segunda chamada a
// GET /curation/{id}/reviews (ver carregarReviewsRespondidas).
interface ReviewRespondidaItem {
  id: number
  motivo: string
  primeiro_parecer: string | null
  criado_em: string | null
  curation: {
    id: number
    achado_principal: string | null
    tipo_radiografia: string | null
  }
  orthanc_reference: {
    id: number
    orthanc_id: string
  }
  concordancia: string | null
  parecer_revisor: string | null
  decisao_final: string | null
}


async function extrairErro(response: Response, generica: string): Promise<string> {
  try {
    const dados = await response.json()
    if (typeof dados?.detail === 'string') return dados.detail
    // 422 de validacao: mostra o primeiro campo recusado (antes vinha so a
    // mensagem generica e nao dava para saber o que corrigir)
    if (Array.isArray(dados?.detail) && dados.detail[0]) {
      const item = dados.detail[0]
      const campo = Array.isArray(item.loc) ? item.loc.filter((x: unknown) => x !== 'body').join(' › ') : ''
      const msg = String(item.msg ?? '').replace(/^Value error,\s*/, '')
      return `${generica} ${campo ? `(${campo}) ` : ''}${msg}`.trim()
    }
  } catch {
    // resposta sem corpo JSON legivel
  }
  return generica
}

function construirPayloadEdicao(form: FormularioFicha): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    tipo_radiografia: form.tipo_radiografia,
    dentes: form.dentes,
    achados_detalhe: form.achados_detalhe,
    alteracoes_observadas: form.alteracoes_observadas,
    regioes_imagem: form.regioes_imagem,
    descricao_didatica: form.descricao_didatica,
    observacoes_internas: form.observacoes_internas,
    informacoes_adicionais: form.informacoes_adicionais ?? '',
    anonimizacao_validada: form.anonimizacao_validada,
  }
  // vazio vai como null: sem isso, o servidor guardava o valor de antes (RDX-269)
  payload.idade_min = form.idade_min !== '' ? Number(form.idade_min) : null
  payload.idade_max = form.idade_max !== '' ? Number(form.idade_max) : null
  payload.genero = form.genero || null
  // secao unica "Achados": as marcacoes ligadas a um achado recebem o
  // rotulo dele; o backend deriva alteracoes_observadas e dentes
  const marcacoes = marcacoesSincronizadas(form.marcacoes, form.achados)
  payload.marcacoes = marcacoes
  // medidas da tomografia (24/11/2026): so quando a ficha veio do servidor
  if (form.medidas) payload.medidas = form.medidas
  payload.achados = achadosParaApi(form.achados, marcacoes)
  payload.sem_alteracoes = form.sem_alteracoes && form.achados.length === 0
  payload.erros_tecnicos = form.erros_tecnicos
  payload.termos = form.termos
  payload.qualidade_tecnica = form.qualidade_tecnica || null
  if (form.origem) payload.origem = form.origem
  // 23/11/2026: denticao, odontograma de situacao e estruturas (as
  // estruturas so valem na panoramica: nos outros tipos vao vazias)
  payload.denticao = form.denticao || null
  payload.situacao_dentes = form.situacao_dentes
  payload.estruturas_extradentais = TIPOS_COM_ODONTOGRAMA.includes(form.tipo_radiografia) ? form.estruturas_extradentais : []
  return payload
}

interface OpcoesDeGravacao {
  silencioso?: boolean
  /** a edicao veio da curadoria por voz (vai para a auditoria) */
  origemVoz?: boolean
  /** guardada sozinha: nao trava os botoes */
  sozinha?: boolean
}
/** o que da ficha vai para o servidor, para saber se ha mudanca ainda nao guardada */
const retrato = (form: FormularioFicha) => JSON.stringify(construirPayloadEdicao(form))
/** espera a pessoa parar de mexer antes de guardar sozinho; sem resposta do servidor, tenta de novo mais tarde */
const ESPERA_GUARDAR_MS = 2000
const ESPERA_REPETIR_MS = 15000
const LIMITE_GRAVAR_MS = 30000
const STATUS_EDITAVEIS = ['pendente', 'em_analise']
const LIMITE_CONCLUIR_MS = 60000 // aprovar, enviar, descartar: sem resposta, os botoes nao podem ficar presos para sempre

export default function CuradoriaPage() {
  const router = useRouter()
  const t = useTranslations('Curadoria')
  const tSegmentacao = useTranslations('Segmentacao')
  const tVoz = useTranslations('Voz')
  const tComum = useTranslations('Comum')
  const tOpcoes = useTranslations('Pesquisa.opcoes')
  const tModalidade = useTranslations('ModalidadeFila')

  function rotularTipoRadiografia(valor: string | null): string {
    if (!valor || !OPCOES_TIPO_RADIOGRAFIA.includes(valor)) return valor ?? '—'
    return tOpcoes(`tipoRadiografia.${valor}`)
  }

  function traduzirAchado(valor: string | null): string {
    if (!valor) return '—'
    const chave = CHAVE_ACHADO[valor]
    if (!chave) return valor
    return tOpcoes(`achadoPrincipal.${chave}`)
  }

  const [autenticado, setAutenticado] = useState(false)
  const [carregando, setCarregando] = useState(true)

  const [fila, setFila] = useState<ImagemPendente[]>([])
  const [ordemInicial, setOrdemInicial] = useState<ImagemPendente[]>([])
  const [totalPendentes, setTotalPendentes] = useState(0)
  // imagens sem ficha que ainda esperam o recorte da moldura (fora da fila)
  const [aguardandoRecorte, setAguardandoRecorte] = useState(0)
  const filaRef = useRef<ImagemPendente[]>([])
  const ordemInicialRef = useRef<ImagemPendente[]>([])
  const concluidasRef = useRef(new Set<number>()) // concluidas nesta visita, ou recusadas pelo servidor: as setas pulam
  const soltandoRef = useRef(new Map<number, Promise<void>>()) // fichas nunca salvas sendo devolvidas a fila, por imagem

  const [carregandoFila, setCarregandoFila] = useState(false)
  const [erroFila, setErroFila] = useState('')
  const [erroAbrir, setErroAbrir] = useState('') // separado: o erro da fila aparece NO LUGAR da lista de imagens
  // Modalidade (23/11/2026, pedido do Luciano): o curador escolhe o tipo de
  // exame que vai curar. '' = todas. Com mais de uma modalidade na fila e
  // nada escolhido ainda, a tela PERGUNTA antes de abrir a 1a imagem.
  const [porTipo, setPorTipo] = useState<Record<string, number>>({})
  const [tipoFiltro, setTipoFiltro] = useState('')
  const [perguntandoModalidade, setPerguntandoModalidade] = useState(false)
  const tipoFiltroRef = useRef('')
  const modalidadeDecididaRef = useRef(false)
  const [trocouModalidade, setTrocouModalidade] = useState(false)
  const [criandoId, setCriandoId] = useState<number | null>(null)
  const [indiceAtual, setIndiceAtual] = useState<number | null>(null)
  // So dispara uma vez, na entrada na tela - depois disso, trocar de item
  // pendente ja e coberto por irParaProxima (avanco automatico apos
  // salvar/aprovar/descartar) e pelos cliques manuais na fila.
  const autoAbriuPrimeiraRef = useRef(false)

  const [fichaAtiva, setFichaAtiva] = useState<FichaAtiva | null>(null)
  // item 5 (08/12/2026): a ficha so fica reservada depois do primeiro Salvar.
  // Enquanto `fichaSalva` for false, sair da imagem (proxima/anterior,
  // finalizar, trocar de imagem ou fechar a tela) "solta" a ficha - o servidor
  // apaga a ficha nao salva e a imagem volta para a fila. Os refs acompanham o
  // valor mais recente para o cleanup de desmontagem (quando o React descarta a
  // tela) poder soltar a ficha sem depender do fechamento do render.
  const [fichaSalva, setFichaSalva] = useState(false)
  const fichaAtivaRef = useRef<FichaAtiva | null>(null)
  const fichaSalvaRef = useRef(false)
  useEffect(() => { fichaAtivaRef.current = fichaAtiva }, [fichaAtiva])
  useEffect(() => { fichaSalvaRef.current = fichaSalva }, [fichaSalva])
  // RDX-269 (teste do Luciano na v219): o ditado guarda o rascunho na hora, mas a correcao feita a mao depois dele so
  // valia com o Salvar, e o erro voltava ao reabrir. Agora, com rascunho ja guardado, a mudanca a mao tambem e guardada
  // sozinha. A ficha nunca salva continua como antes: so o Salvar (ou a voz) a reserva.
  const formRef = useRef<FormularioFicha>(FORM_VAZIO)
  const guardadoRef = useRef<string | null>(null)
  const recusadoRef = useRef<{ retrato: string; definitivo: boolean } | null>(null)
  const saidaAvisadaRef = useRef<string | null>(null)
  const saindoRef = useRef(false)
  const abrindoRef = useRef(false)
  const falhouAoAbrirRef = useRef<string | null>(null) // gravacao da ficha atual que falhou com a proxima ja abrindo
  const buscandoRef = useRef(false) // a pagina seguinte da fila, antes de abrir a proxima
  const erroDeQuemSaiRef = useRef<string | null>(null)
  const filaDeGravacaoRef = useRef<Promise<unknown>>(Promise.resolve())
  const concluidaRef = useRef(false) // aprovada, descartada ou enviada: a tela so espera a proxima abrir
  const editavelRef = useRef(true) // em segunda opiniao, o servidor recusa edicao
  const giroRef = useRef<AcoesDoGiro | null>(null)
  const concluindoRef = useRef(false) // o segundo clique em Aprovar, dado enquanto o giro ou a ficha ainda gravam, nao vale
  const [giroDaImagem, setGiroDaImagem] = useState(0) // soma dos giros gravados, para o "Desfazer" da voz e o visor nativo
  const perdidaRef = useRef('')
  perdidaRef.current = t('ficha.mudancaPerdida')
  const faltaGuardar = () => !!fichaAtivaRef.current && fichaSalvaRef.current && editavelRef.current && guardadoRef.current !== retrato(formRef.current)
  // item 5: soltar a ficha nao salva quando o curador fecha a aba/recarrega
  // (pagehide -> sendBeacon; nao no beforeunload, porque o aviso de pintura
  // pendente deixa a pessoa desistir de sair - RDX-059) ou sai da tela de curadoria (desmontagem ->
  // fetch keepalive). Best-effort: se nao chegar, a ficha vazia so fica e e
  // reaproveitada na proxima abertura - sem regressao em relacao a hoje.
  useEffect(() => {
    const aoFechar = () => {
      const atual = fichaAtivaRef.current
      if (atual && !fichaSalvaRef.current) {
        navigator.sendBeacon?.(`${process.env.NEXT_PUBLIC_API_URL}/curation/${atual.curationId}/soltar`)
      }
      void guardarAoSair()
    }
    // a mudanca dos ultimos segundos ainda vai para o servidor, mesmo com a pagina fechando
    const guardarAoSair = (): Promise<boolean> => {
      const atual = fichaAtivaRef.current
      if (!atual || !faltaGuardar()) return Promise.resolve(true)
      const corpo = retrato(formRef.current)
      guardadoRef.current = corpo
      return fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${atual.curationId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include', keepalive: true, body: corpo,
      }).then((r) => r.ok, () => false)
    }
    const aoTentarSair = (e: BeforeUnloadEvent) => { if (faltaGuardar() || giroRef.current?.pendente()) e.preventDefault() }
    window.addEventListener('beforeunload', aoTentarSair)
    window.addEventListener('pagehide', aoFechar)
    return () => {
      window.removeEventListener('beforeunload', aoTentarSair)
      window.removeEventListener('pagehide', aoFechar)
      // o giro por gravar entra na fila antes da ficha, que assim vai com as marcacoes ja giradas
      if (giroRef.current?.pendente()) void giroRef.current.gravar()
      // saiu por um link do proprio Radix: a pessoa ainda esta aqui para saber se nao deu certo
      if (faltaGuardar()) {
        void filaDeGravacaoRef.current.then(guardarAoSair).then((ok) => { if (!ok) window.alert(perdidaRef.current) })
      }
      const atual = fichaAtivaRef.current
      if (atual && !fichaSalvaRef.current) {
        fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${atual.curationId}/soltar`, {
          method: 'POST', credentials: 'include', keepalive: true,
        }).catch(() => {})
      }
    }
  }, [])
  // verificacao de texto gravado na imagem (ver AvisoTextoNaImagem)
  // cortes: exame em volume (tomografia) - a ficha vale para todos os cortes
  const [textoNaImagem, setTextoNaImagem] = useState<{ situacao: string | null; regioes: number | null; cortes: number }>({
    situacao: 'sem_texto',
    regioes: null,
    cortes: 1,
  })
  // RDX-338: a ficha em que a pessoa ja marcou a ciencia. Ate la, o teclado e a voz nao chegam a ficha:
  // um Enter com o aviso aberto marcava "Anonimizacao validada" por baixo dele
  const [cienteDe, setCienteDe] = useState<number | null>(null)
  const pedeCiencia = !!fichaAtiva && textoNaImagem.situacao !== 'sem_texto' && cienteDe !== fichaAtiva.curationId
  const [statusFicha, setStatusFicha] = useState('em_analise')
  const [segundaOpiniaoReview, setSegundaOpiniaoReview] = useState<ReviewInfo | null>(null)
  const [viewerInfo, setViewerInfo] = useState<ViewerInfo | null>(null)
  // Muda a cada giro da imagem (ControleOrientacao): remonta o visualizador
  // e a imagem de marcacao, que buscam de novo o arquivo ja girado.
  const [versaoImagem, setVersaoImagem] = useState(0)
  // so a imagem de marcacao: muda a cada giro gravado (o visor nao recarrega)
  const [versaoMarcador, setVersaoMarcador] = useState(0)
  const [carregandoViewer, setCarregandoViewer] = useState(false)
  // Sinais de "a imagem principal terminou de carregar" - usados so pra
  // liberar o carregamento das miniaturas da fila (permitirCarregarMiniaturas
  // logo abaixo, no JSX). Resetados pra false no INICIO de abrirImagem
  // (toda vez que uma imagem nova comeca a abrir, nao so a primeira -
  // antes, permitirCarregarMiniaturas so olhava pra `!!fichaAtiva`, que
  // vira true e fica true pra sempre a partir da 1a imagem, entao a
  // partir da 2a imagem em diante a fila nunca mais era travada de novo).
  // visorResolvido vira true quando a imagem aparece no visor, ou a carga falha.
  // marcadorPronto vira true quando a imagem do painel "Imagem para
  // marcacao" (MarcadorAchado) termina de carregar - esse painel e 100%
  // nosso, entao aqui o sinal e exato.
  const [visorResolvido, setVisorResolvido] = useState(false)
  const [marcadorPronto, setMarcadorPronto] = useState(false)
  // Nao e o alvo da Fullscreen API (ver comentario grande no efeito que
  // arma o clique da Curadoria no Sidebar, mais abaixo) - continua
  // existindo so pra aplicar o padding condicional
  // (`${telaCheia ? 'p-4' : ''}`) no proprio elemento, no JSX.
  const visualizadorRef = useRef<HTMLDivElement | null>(null)
  // Reflete o que a Fullscreen API relata de fato (ver fullscreenchange
  // abaixo) - usado tanto pra esconder Topbar/cabecalho e ajustar o
  // padding, quanto pelo botao manual "Tela cheia" (ver alternarTelaCheia
  // mais abaixo) pra saber o rotulo/estado certo pra mostrar.
  const [telaCheia, setTelaCheia] = useState(false)
  // Trava contra 2 chamadas de alternarTelaCheia quase simultaneas pro
  // mesmo clique - ver comentario dentro de alternarTelaCheia.
  const telaCheiaEmAndamentoRef = useRef(false)
  const [modoAjustado, setModoAjustado] = useState(false)
  // LAYOUT EM COLUNA: imagem e miniaturas na metade esquerda e, na metade
  // direita, TODAS as secoes da ficha numa coluna com rolagem
  // (ColunaFichaCuradoria.tsx). `etapaAtiva` e o ITEM no holofote: so muda
  // com Tab/↓ (proximo) e Shift+Tab/↑ (anterior), e a voz sem palavra-guia
  // preenche ele. Cada imagem nova comeca em "Anonimização validada".
  const [etapaAtiva, setEtapaAtiva] = useState<EtapaFicha>(ETAPA_INICIAL)
  const secaoAtiva: SecaoFicha = SECAO_DA_ETAPA[etapaAtiva]
  const irParaSecao = useCallback((secao: SecaoFicha) => setEtapaAtiva(primeiraEtapa(secao)), [])
  // RECURSOS DE LAUDO PROFISSIONAL (ver PainelVoz, MenuMacros e
  // lib/conferenciaFicha.ts): macros da equipe, frases ensinadas a voz,
  // brilho nas secoes recem-preenchidas, duvidas pendentes da voz e a
  // conferencia antes de aprovar.
  const [macros, setMacros] = useState<MacroVoz[]>([])
  const [frasesAprendidas, setFrasesAprendidas] = useState<{ frase: string; alteracao: string }[]>([])
  const [destaques, setDestaques] = useState<Partial<Record<SecaoFicha, number>>>({})
  const [duvidasVoz, setDuvidasVoz] = useState(0)
  const [conferenciaAberta, setConferenciaAberta] = useState(false)
  // roteiro: secoes opcionais declaradas "Nada a registrar" nesta ficha
  // (zera a cada imagem nova) e o guia "Como laudar"
  const [revisadas, setRevisadas] = useState<SecaoFicha[]>([])
  const [guiaAberto, setGuiaAberto] = useState(false)
  // "Abrir marcação" (botao da secao Marcações, tecla M ou atalho no
  // cabecalho do visualizador): a imagem para marcacao ocupa o lugar grande
  // da esquerda e o visualizador vira uma miniatura no canto (clicar nela
  // fecha a marcacao). Nada e desmontado - a imagem nao recarrega.
  const [marcacaoAberta, setMarcacaoAberta] = useState(false)
  // painel de marcacao: formas (circulo, seta...) ou pintura de estruturas
  const [abaMarcacao, setAbaMarcacao] = useState<'formas' | 'pintura'>('formas')
  // pintura em TELA CHEIA (22/10/2026): a ficha da direita recolhe e a
  // pintura ocupa a tela inteira, com a imagem grande
  const [pinturaTelaCheia, setPinturaTelaCheia] = useState(false)
  const telaCheiaAtiva = pinturaTelaCheia && abaMarcacao === 'pintura'
  // fechou a marcacao: sai da tela cheia; Esc tambem sai
  useEffect(() => {
    if (!marcacaoAberta) setPinturaTelaCheia(false)
  }, [marcacaoAberta])
  useEffect(() => {
    if (!telaCheiaAtiva) return
    function aoTeclar(ev: KeyboardEvent) {
      if (ev.key === 'Escape') setPinturaTelaCheia(false)
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [telaCheiaAtiva])
  // Janela do navegador ja em tela cheia (F11, ou aberta pelo atalho
  // "Abrir Radix Curadoria em tela cheia") - nesse caso o botao de tela
  // cheia nao precisa aparecer.
  const [janelaCheia, setJanelaCheia] = useState(false)
  useEffect(() => {
    const consulta = window.matchMedia('(display-mode: fullscreen)')
    const verificar = () =>
      setJanelaCheia(consulta.matches || (window.innerHeight >= screen.height - 2 && window.innerWidth >= screen.width - 2))
    verificar()
    window.addEventListener('resize', verificar)
    consulta.addEventListener?.('change', verificar)
    return () => {
      window.removeEventListener('resize', verificar)
      consulta.removeEventListener?.('change', verificar)
    }
  }, [])

  const [form, setForm] = useState<FormularioFicha>(FORM_VAZIO)
  useEffect(() => { formRef.current = form }, [form])
  // P7 (13/12/2026): modo da curadoria — 'completa' ou 'metadados' (só
  // anonimização + metadados, sem patologia curada).
  const [modo, setModo] = useState<'completa' | 'metadados'>('completa')
  // modo "Só anonimização e região": sem marcação de achados (a imagem segue visível)
  const modoSemMarcacao = modo === 'metadados'

  const [salvandoRascunho, setSalvandoRascunho] = useState(false)
  const [guardandoSozinha, setGuardandoSozinha] = useState(false)
  const [rascunhoSalvo, setRascunhoSalvo] = useState(false)
  // 15/12/2026 (Etapa 3 lote 3): quando foi o ultimo salvamento, para o
  // indicador "Salvo ha N s" ao lado das acoes da ficha
  const [ultimoSalvoEm, setUltimoSalvoEm] = useState<number | null>(null)
  const [aprovando, setAprovando] = useState(false)
  const [desistindo, setDesistindo] = useState(false)
  const [podeDesistir, setPodeDesistir] = useState(true)
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()
  const [erroFormulario, setErroFormulario] = useState('')

  const [modalMotivo, setModalMotivo] = useState<'descartar' | 'segunda_opiniao' | null>(null)
  const janelaMotivoRef = useRef(false)
  janelaMotivoRef.current = modalMotivo !== null
  const [motivoTexto, setMotivoTexto] = useState('')
  const [enviandoMotivo, setEnviandoMotivo] = useState(false)
  const [erroMotivo, setErroMotivo] = useState('')

  // "Aguardando sua decisao": segundas opinioes que ESTE curador solicitou
  // e que ja foram respondidas pelo revisor - falta so aplicar a decisao
  // final (aprovar/descartar) via POST /apply-review-decision. Fica num
  // badge/dropdown separado da fila principal porque a ficha em si nao
  // volta pra /curation/pending nesse estado (ver comentario em
  // carregarReviewSegundaOpiniao acima).
  const [reviewsRespondidas, setReviewsRespondidas] = useState<ReviewRespondidaItem[]>([])
  // etapa C (08/11/2026): professor marca as proprias imagens como sugestao
  const [ehProfessor, setEhProfessor] = useState(false)
  const ehProfessorRef = useRef(false)
  const [enviandoSugestao, setEnviandoSugestao] = useState(false)
  const [avisoSugestao, setAvisoSugestao] = useState('')
  const [falasPerdidas, setFalasPerdidas] = useState(0)
  const [erroReviewsRespondidas, setErroReviewsRespondidas] = useState('')
  const [painelReviewsAberto, setPainelReviewsAberto] = useState(false)
  // BUG-13: Esc fecha o painel "Aguardando sua decisão"
  useEffect(() => {
    if (!painelReviewsAberto) return
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setPainelReviewsAberto(false) }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [painelReviewsAberto])

  // Aprovar exige reconfirmar a anonimizacao (mesma regra de /approve) -
  // um checkbox por review, guardado por id porque varias podem estar
  // visiveis ao mesmo tempo no dropdown.
  const [anonimizacaoConfirmada, setAnonimizacaoConfirmada] = useState<Record<number, boolean>>({})
  const [aplicandoDecisaoId, setAplicandoDecisaoId] = useState<number | null>(null)
  const [errosDecisaoFinal, setErrosDecisaoFinal] = useState<Record<number, string>>({})

  // Descartar via decisao final reaproveita o ModalMotivo (mesmo padrao de
  // justificativa obrigatoria de /discard), mas com seu proprio estado -
  // opera numa ficha diferente da fichaAtiva em edicao.
  const [descarteFinalAlvo, setDescarteFinalAlvo] = useState<{ curationId: number; reviewId: number } | null>(null)
  const [motivoDescarteFinal, setMotivoDescarteFinal] = useState('')
  const [enviandoDescarteFinal, setEnviandoDescarteFinal] = useState(false)
  const [erroDescarteFinal, setErroDescarteFinal] = useState('')

  // sessao (Fase 3e): 401 -> login; sem conexao -> aviso + Tentar de novo
  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/curadoria')
      return
    }
    setAutenticado(true)
    const professor = sessao.perfil === 'professor'
    ehProfessorRef.current = professor
    setEhProfessor(professor)
    const tipoNoEndereco = new URLSearchParams(window.location.search).get('tipo')
    if (tipoNoEndereco && ORDEM_MODALIDADES.includes(tipoNoEndereco as (typeof ORDEM_MODALIDADES)[number])) {
      tipoFiltroRef.current = tipoNoEndereco
      setTipoFiltro(tipoNoEndereco)
      modalidadeDecididaRef.current = true
    }
    void carregarFila()
    if (!professor) void carregarReviewsRespondidas()
    // "Editar depois do envio" (31/10/2026): a tela da imagem reabriu a
    // ficha e mandou para ca - abre ESSA ficha em vez da 1a da fila
    const q = new URLSearchParams(window.location.search)
    const editar = Number(q.get('editar'))
    const ref = Number(q.get('ref'))
    if (editar > 0 && ref > 0) {
      autoAbriuPrimeiraRef.current = true
      modalidadeDecididaRef.current = true // abre ESSA ficha, sem perguntar
      void carregarViewerUrl(ref)
      void carregarFichaCompleta(editar, ref)
    }
  })

  // Abre a primeira imagem pendente automaticamente assim que a fila
  // carrega, pra quem cura ja cair direto trabalhando (visualizador grande
  // + ficha logo abaixo), em vez de ver a tela vazia "Selecione uma imagem
  // na fila ao lado" e precisar clicar no primeiro item manualmente.
  useEffect(() => {
    if (autoAbriuPrimeiraRef.current) return
    if (perguntandoModalidade) return
    if (carregando || carregandoFila) return
    if (fichaAtiva || criandoId !== null) return
    if (!autenticado || fila.length === 0) return
    autoAbriuPrimeiraRef.current = true
    void abrirImagem(fila[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando, carregandoFila, fila, fichaAtiva, criandoId, autenticado, perguntandoModalidade])

  // Sai da tela cheia quando o curador DEIXA a Curadoria (navega pra
  // outra tela) - necessario porque o alvo da Fullscreen API e
  // document.documentElement (o <html> inteiro, ver comentario grande no
  // Sidebar.tsx), que NUNCA e desmontado por uma navegacao client-side do
  // Next.js (diferente do antigo alvo, visualizadorRef, que era destruido
  // ao sair da pagina e por isso saia de tela cheia sozinho, de graca).
  // Sem isso, a tela cheia "vazaria"
  // pra qualquer outra tela que o curador abrisse em seguida. So dispara
  // no unmount (dependencia vazia) - trocar de imagem dentro da propria
  // Curadoria (Proxima/Anterior/clique na fila) nao desmonta este
  // componente, entao nao aciona isso.
  useEffect(() => {
    return () => {
      if (document.fullscreenElement === document.documentElement) {
        document.exitFullscreen().catch(() => {})
      }
    }
  }, [])

  // Rede de seguranca (SEM botao visivel) pro caso do clique no Sidebar
  // (aoClicarCuradoria) nao ter conseguido entrar em tela cheia - por
  // exemplo, se a "ativacao" daquele clique especifico nao foi aceita
  // pelo navegador por algum motivo (varia entre navegadores/SOs). Em vez
  // de reintroduzir um botao manual (pedido explicito pra NAO ter um),
  // este efeito escuta a PROXIMA interacao real do curador DENTRO da
  // propria Curadoria (primeiro clique ou tecla, em qualquer lugar da
  // pagina - clicar numa miniatura, apertar uma tecla, o que for) e
  // aproveita essa ativacao de usuario pra tentar de novo, silenciosamente
  // - sem interceptar/atrapalhar o que quer que essa interacao ja fosse
  // fazer (nao chama preventDefault nem stopPropagation). So arma UMA vez
  // por entrada na tela (se ja esta em tela cheia quando o efeito monta,
  // nem escuta) e se desarma sozinho assim que telaCheia vira true (nao
  // fica escutando pra sempre nem tenta de novo depois de ja ter dado
  // certo).
  //
  // 29/11/2026 (relatorio, ponto 27a - "o icone sobe e precisa clicar de
  // novo"): a tentativa era no POINTERDOWN (o botao do mouse descendo). A
  // tela cheia entrava NO MEIO do clique, a barra de cima sumia, tudo subia
  // e o botao do mouse soltava em outro lugar - o clique se perdia. Agora a
  // tentativa e no CLICK (depois de o clique terminar): o primeiro clique
  // sempre faz o que devia, e so depois a tela cresce.
  useEffect(() => {
    if (telaCheia || document.fullscreenElement) return

    function tentarDeNovo() {
      document.removeEventListener('click', tentarDeNovo)
      document.removeEventListener('keydown', tentarDeNovo)
      if (document.fullscreenElement) return
      document.documentElement.requestFullscreen().catch(() => {
        // Se negar de novo, desiste silenciosamente - sem botao manual
        // pra insistir, a Curadoria so continua funcionando em modo
        // normal.
      })
    }

    document.addEventListener('click', tentarDeNovo)
    document.addEventListener('keydown', tentarDeNovo)
    return () => {
      document.removeEventListener('click', tentarDeNovo)
      document.removeEventListener('keydown', tentarDeNovo)
    }
  }, [telaCheia])

  function aplicarFila(itens: ImagemPendente[], total: number, opcoes?: { append?: boolean }) {
    const novaFila = opcoes?.append ? [...filaRef.current, ...itens] : itens
    const novaOrdem = opcoes?.append ? [...ordemInicialRef.current, ...itens] : itens
    filaRef.current = novaFila
    ordemInicialRef.current = novaOrdem
    if (!opcoes?.append) concluidasRef.current.clear() // lista nova do servidor: so traz o que esta pendente
    setFila(novaFila)
    setOrdemInicial(novaOrdem)
    setTotalPendentes(total)
    // filtro trocado com uma imagem aberta: a posicao dela e a da fila nova, e nao a da antiga ("Imagem 3 de 2")
    const aberta = fichaAtivaRef.current
    if (!opcoes?.append && aberta) {
      setIndiceAtual((antes) => (antes === null ? null : novaOrdem.findIndex((i) => i.orthanc_reference_id === aberta.orthancReferenceId)))
    }
  }

  /** escolhe a modalidade ('' = todas): guarda no endereco e pede a fila dela */
  function escolherModalidade(tipo: string) {
    tipoFiltroRef.current = tipo
    modalidadeDecididaRef.current = true
    setTipoFiltro(tipo)
    setTrocouModalidade(true)
    // aberta pelo endereco (?editar=), sem posicao na fila: passa a valer a da fila nova, para as setas e o aviso
    if (fichaAtivaRef.current) setIndiceAtual((antes) => antes ?? -1)
    setErroAbrir('') // era da fila anterior
    setPerguntandoModalidade(false)
    const q = new URLSearchParams(window.location.search)
    if (tipo) q.set('tipo', tipo)
    else q.delete('tipo')
    const texto = q.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${texto ? `?${texto}` : ''}`)
    // sem imagem aberta, a 1a da modalidade escolhida abre sozinha
    if (!fichaAtiva) autoAbriuPrimeiraRef.current = false
    void carregarFila()
  }

  async function carregarFila(opcoes?: { skip?: number; append?: boolean }) {
    setCarregandoFila(true)
    setErroFila('')
    const tipoPedido = tipoFiltroRef.current
    const passou = () => tipoPedido !== tipoFiltroRef.current // a modalidade mudou de novo: esta resposta e da fila antiga
    try {
      const skip = opcoes?.skip ?? 0
      const resposta = await fetch(
        ehProfessorRef.current
          ? `${process.env.NEXT_PUBLIC_API_URL}/curation/professor/fila`
          : `${process.env.NEXT_PUBLIC_API_URL}/curation/pending?skip=${skip}&limit=50${
              tipoFiltroRef.current ? `&tipo=${encodeURIComponent(tipoFiltroRef.current)}` : ''
            }`,
        { credentials: 'include' }
      )
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        // So 401 e problema de sessao de verdade - qualquer outro erro
        // (permissao, erro no servidor, etc.) e mostrado na fila em vez de
        // mandar pro login, que antes fazia parecer que a conta tinha
        // "perdido o acesso" mesmo com a sessao certa.
        const motivo = await extrairErro(resposta, t('ficha.erroCarregarFila'))
        if (!passou()) setErroFila(motivo)
        return
      }
      const dados = await resposta.json()
      if (passou()) return
      const contagem: Record<string, number> = dados.por_tipo ?? {}
      setPorTipo(contagem)
      if (!modalidadeDecididaRef.current && !ehProfessorRef.current) {
        // 29/11/2026 (ponto 21): a tela inicial mostra SEMPRE as 5
        // modalidades (com a contagem de cada uma) - antes so perguntava com
        // 2 ou mais modalidades na fila
        modalidadeDecididaRef.current = true
        if (totalDaFila(contagem) > 0) setPerguntandoModalidade(true)
      }
      aplicarFila(dados.itens ?? [], dados.total_pendentes ?? 0, { append: opcoes?.append })
      setAguardandoRecorte(dados.aguardando_recorte ?? 0)
    } catch {
      if (!passou()) setErroFila(t('ficha.erroConexao'))
    } finally {
      if (!passou()) setCarregandoFila(false)
      setCarregando(false)
    }
  }

  useEffect(() => {
    function aoMudarTelaCheia() {
      setTelaCheia(document.fullscreenElement === document.documentElement)
    }
    document.addEventListener('fullscreenchange', aoMudarTelaCheia)
    return () => document.removeEventListener('fullscreenchange', aoMudarTelaCheia)
  }, [])

  // Seta do teclado (ALEM do clique nas setas ‹ › do proprio painel) pra
  // trocar entre "Imagem para marcacao" e as 2 paginas de "Achados em
  // radiografia" - mesmo carrossel de 3 telas (marcacao -> achados1 ->
  // achados2), so que tambem acionavel sem tirar a mao do teclado.
  //
  // So dispara quando o painel lateral esta de fato visivel (mesma conta
  // de fichaVisivel mais abaixo no render - nao da pra usar a variavel em
  // si aqui porque ela so existe DEPOIS do "if (carregando) return", e
  // hooks tem que ficar todos ANTES de qualquer return condicional).
  //
  // Guarda contra roubar ArrowLeft/ArrowRight de QUALQUER campo de texto
  // focado (inputs, textarea, select, contenteditable) - sem isso, mover
  // o cursor dentro de "Observações internas"/"Outros achados"/etc com as
  // setas trocaria de painel por acidente a cada tecla, em vez de mover o
  // cursor no texto.

  // Botao manual "Tela cheia" (voltou por pedido explicito - a tentativa
  // automatica no clique do Sidebar, mais a rede de seguranca no primeiro
  // clique/tecla dentro da Curadoria, nem sempre engatam de fato,
  // dependendo do navegador). Alvo e document.documentElement (o <html>
  // inteiro), NAO um elemento especifico da Curadoria - precisa ser o
  // MESMO alvo usado pelo clique automatico do Sidebar (aoClicarCuradoria)
  // e pela rede de seguranca acima, senao os tres brigariam pelo
  // "elemento de tela cheia atual" (so um pode estar em tela cheia por
  // vez - pedir fullscreen num elemento diferente troca o alvo, nao
  // "empilha").
  async function alternarTelaCheia() {
    // Trava contra chamadas concorrentes pro MESMO clique (ex.: usuario
    // clica duas vezes rapido no botao manual) - sem isso, a 2a chamada
    // via de regra ainda pega document.fullscreenElement vazio (a
    // transicao do navegador nao terminou) e entra em tela cheia de novo
    // - ou, se ja tiver terminado, LE fullscreenElement preenchido e SAI
    // dela, cancelando a 1a chamada (resultado: parece que nada
    // aconteceu). Enquanto uma chamada esta em andamento, as demais sao
    // ignoradas.
    if (telaCheiaEmAndamentoRef.current) return
    telaCheiaEmAndamentoRef.current = true
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch {
      // navegador pode negar (raro, considerando que isso roda dentro do
      // proprio clique do usuario no botao) - ignora
    } finally {
      telaCheiaEmAndamentoRef.current = false
    }
  }


  // GIRO SEM APAGAR A TELA (pedido de 20/10/2026): a imagem gira NA HORA no visor e o
  // arquivo e gravado por tras (ControleOrientacao). O visor NAO recarrega - so a imagem de
  // marcacao (escondida) busca o arquivo novo. Sem imagem na tela (carregando ou com falha) nao ha
  // o que girar nela: grava na hora e recarrega (RDX-333). Recarrega tambem se o visor trocou de
  // arquivo com o giro a caminho, porque nao se sabe se o arquivo lido ja era o girado (RDX-326).
  const nativoRef = useRef<VisorNativoHandle>(null)
  const cargaDoGiro = useRef<number | null>(null)
  function girarNaTela(graus: Giro): boolean {
    const carga = nativoRef.current?.carga() ?? null
    if (giroRef.current?.pendente() && cargaDoGiro.current !== carga) return false
    cargaDoGiro.current = carga
    if (carga === null) return false
    nativoRef.current!.girar(graus)
    return true
  }

  // Giro GRAVADO no servidor (arquivo novo): as marcacoes ainda nao salvas
  // giram com a mesma conta do servidor; o visor ja mostra a imagem girada.
  function aoGirarImagem(graus: Giro, mostradoNaTela: boolean) {
    if (!fichaAtiva || !aindaNa(fichaAtiva.curationId)) return // a resposta chegou com outra ficha aberta
    // com marcacoes, isto conta como mudanca e e gravado de novo: uma gravacao com a posicao antiga pode ter chegado
    // ao servidor depois do giro (RDX-269)
    const girado = { ...formRef.current, marcacoes: girarMarcacoes(formRef.current.marcacoes, graus) }
    formRef.current = girado // na hora: a gravacao seguinte da fila ja leva a posicao nova
    setForm(girado)
    setGiroDaImagem((g) => g + graus)
    setMarcadorPronto(false)
    setVersaoMarcador((v) => v + 1)
    if (!mostradoNaTela || (nativoRef.current?.carga() ?? null) !== cargaDoGiro.current) {
      setVisorResolvido(false)
      setVersaoImagem((v) => v + 1)
      void carregarViewerUrl(fichaAtiva.orthancReferenceId)
    }
  }

  /** pede o endereco da imagem, sem mostrar nada; null = nao deu (a coluna central diz que esta indisponivel) */
  async function pedirViewerUrl(orthancReferenceId: number): Promise<ViewerInfo | null> {
    try {
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${orthancReferenceId}/viewer-url`,
        { credentials: 'include' }
      )
      if (resposta.status === 401) router.push('/login')
      return resposta.ok ? await resposta.json() : null
    } catch {
      return null
    }
  }

  const pedidoViewerRef = useRef(0) // a resposta atrasada de outra imagem nao toma o lugar da atual
  function mostrarViewer(pedido: Promise<ViewerInfo | null>) {
    const vez = ++pedidoViewerRef.current
    setCarregandoViewer(true)
    setViewerInfo(null)
    void pedido.then((info) => {
      if (vez !== pedidoViewerRef.current) return
      setViewerInfo(info)
      setCarregandoViewer(false)
    })
  }

  async function carregarViewerUrl(orthancReferenceId: number) {
    mostrarViewer(pedirViewerUrl(orthancReferenceId))
  }

  // So e usado quando a ficha em edicao esta com status "segunda_opiniao" -
  // no fluxo atual da Curadoria isso nunca acontece de fato (itens em
  // segunda opiniao ja saem de /curation/pending), mas o dado ja existe na
  // API (GET /curation/{id}/reviews) e o sprint pede pra so exibi-lo se
  // existir - fica pronto sem custo extra.
  async function carregarReviewSegundaOpiniao(curationId: number) {
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${curationId}/reviews`, {
        credentials: 'include',
      })
      if (!resposta.ok) return
      const dados = await resposta.json()
      const itens: ReviewInfo[] = dados.itens ?? []
      setSegundaOpiniaoReview(itens.length > 0 ? itens[itens.length - 1] : null)
    } catch {
      // banner so aparece se o dado existir
    }
  }

  // Fila de "Aguardando sua decisao" (badge no cabecalho) - reviews que
  // ESTE curador solicitou e que ja foram respondidas. GET
  // /curation/reviews/answered devolve o mesmo formato enxuto de
  // /reviews/pending (sem o parecer do revisor); por isso, pra cada item,
  // busca o parecer completo (concordancia/parecer_revisor/decisao_final)
  // em GET /curation/{id}/reviews - o mesmo endpoint que
  // carregarReviewSegundaOpiniao ja usa acima.
  async function carregarReviewsRespondidas() {
    setErroReviewsRespondidas('')
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/reviews/answered`, {
        credentials: 'include',
      })
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        setErroReviewsRespondidas(await extrairErro(resposta, t('reviewsRespondidas.erroCarregar')))
        return
      }
      const dados = await resposta.json()
      const base: Array<Omit<ReviewRespondidaItem, 'concordancia' | 'parecer_revisor' | 'decisao_final'>> =
        dados.itens ?? []

      const completos = await Promise.all(
        base.map(async (item): Promise<ReviewRespondidaItem> => {
          try {
            const respReviews = await fetch(
              `${process.env.NEXT_PUBLIC_API_URL}/curation/${item.curation.id}/reviews`,
              { credentials: 'include' }
            )
            if (!respReviews.ok) return { ...item, concordancia: null, parecer_revisor: null, decisao_final: null }
            const dadosReviews = await respReviews.json()
            const itensReviews: Array<{
              id: number
              concordancia: string | null
              parecer_revisor: string | null
              decisao_final: string | null
            }> = dadosReviews.itens ?? []
            const desta = itensReviews.find((r) => r.id === item.id)
            return {
              ...item,
              concordancia: desta?.concordancia ?? null,
              parecer_revisor: desta?.parecer_revisor ?? null,
              decisao_final: desta?.decisao_final ?? null,
            }
          } catch {
            return { ...item, concordancia: null, parecer_revisor: null, decisao_final: null }
          }
        })
      )
      setReviewsRespondidas(completos)
    } catch {
      setErroReviewsRespondidas(t('reviewsRespondidas.erroCarregar'))
    }
  }

  async function aprovarDecisaoFinal(item: ReviewRespondidaItem) {
    if (!autenticado || !anonimizacaoConfirmada[item.id]) return
    setAplicandoDecisaoId(item.id)
    setErrosDecisaoFinal((prev) => ({ ...prev, [item.id]: '' }))
    try {
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${item.curation.id}/apply-review-decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ decisao: 'aprovar', anonimizacao_validada: true }),
        }
      )
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        const mensagem = await extrairErro(resposta, t('reviewsRespondidas.erroAprovar'))
        setErrosDecisaoFinal((prev) => ({ ...prev, [item.id]: mensagem }))
        return
      }
      setReviewsRespondidas((prev) => prev.filter((r) => r.id !== item.id))
    } catch {
      setErrosDecisaoFinal((prev) => ({ ...prev, [item.id]: t('reviewsRespondidas.erroAprovar') }))
    } finally {
      setAplicandoDecisaoId(null)
    }
  }

  function abrirDescarteFinal(item: ReviewRespondidaItem) {
    setDescarteFinalAlvo({ curationId: item.curation.id, reviewId: item.id })
    setMotivoDescarteFinal('')
    setErroDescarteFinal('')
  }

  async function confirmarDescarteFinal() {
    if (!descarteFinalAlvo || !autenticado) return
    const motivo = motivoDescarteFinal.trim()
    if (!motivo) {
      setErroDescarteFinal(t('modalMotivo.erroMotivoObrigatorio'))
      return
    }

    setEnviandoDescarteFinal(true)
    setErroDescarteFinal('')
    try {
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${descarteFinalAlvo.curationId}/apply-review-decision`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ decisao: 'descartar', motivo }),
        }
      )
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        setErroDescarteFinal(await extrairErro(resposta, t('modalMotivo.erroConcluirAcao')))
        return
      }
      setReviewsRespondidas((prev) => prev.filter((r) => r.id !== descarteFinalAlvo.reviewId))
      setDescarteFinalAlvo(null)
      setMotivoDescarteFinal('')
    } catch {
      setErroDescarteFinal(t('modalMotivo.erroConcluirAcao'))
    } finally {
      setEnviandoDescarteFinal(false)
    }
  }

  /** devolve true se abriu; ate la, a tela continua inteira na ficha anterior. `aoTrocar`: o que muda junto com ela */
  async function carregarFichaCompleta(
    curationId: number,
    orthancReferenceId: number,
    aoTrocar?: () => void
  ): Promise<boolean> {
    let resposta: Response
    try {
      resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${curationId}`, {
        credentials: 'include',
        signal: AbortSignal.timeout?.(LIMITE_GRAVAR_MS),
      })
    } catch {
      // sem rede: o mesmo aviso de quando o servidor responde erro
      setErroAbrir(t('ficha.erroCarregarFichaCriada'))
      return false
    }
    if (resposta.status === 401) {
      router.push('/login')
      return false
    }
    if (!resposta.ok) {
      setErroAbrir(t('ficha.erroCarregarFichaCriada'))
      return false
    }
    const ficha = await resposta.json()
    if (!(await anteriorGuardada())) {
      if (!ficha.salvo_em && !aindaNa(ficha.id)) await soltarFicha(ficha.id, orthancReferenceId) // a que ia abrir volta para a fila; repetir so depois disso
      return false
    }
    // sai sem ter salvo: solta a anterior, para ela voltar a fila. So agora, porque a abertura podia falhar
    const anterior = fichaAtivaRef.current
    if (anterior && anterior.curationId !== ficha.id && !fichaSalvaRef.current) void soltarFicha(anterior.curationId, anterior.orthancReferenceId)
    aoTrocar?.()
    setErroFormulario('') // o aviso era da ficha que saiu
    fecharJanelasDaFicha()
    setFichaAtiva({ curationId: ficha.id, orthancReferenceId })
    // item 5: ficha ja salva antes (rascunho) fica reservada; ficha recem-aberta
    // (salvo_em vazio) e solta se o curador sair sem salvar. Escrevo os refs de
    // forma sincrona para a proxima navegacao ler o valor certo na hora.
    fichaAtivaRef.current = { curationId: ficha.id, orthancReferenceId }
    fichaSalvaRef.current = !!ficha.salvo_em
    setFichaSalva(!!ficha.salvo_em)
    setUltimoSalvoEm(ficha.salvo_em ? Date.parse(String(ficha.salvo_em)) : null)
    setTextoNaImagem({ situacao: ficha.texto_na_imagem ?? null, regioes: ficha.texto_regioes ?? null, cortes: ficha.cortes ?? 1 })
    setStatusFicha(ficha.status ?? 'em_analise')
    setPodeDesistir(ficha.pode_desistir !== false)
    setSegundaOpiniaoReview(null)
    setEtapaAtiva(ETAPA_INICIAL)
    setMarcacaoAberta(false)
    setRevisadas([])
    if (ficha.status === 'segunda_opiniao') {
      void carregarReviewSegundaOpiniao(curationId)
    }
    const carregado: FormularioFicha = {
      tipo_radiografia: ficha.tipo_radiografia ?? 'periapical',
      dentes: ficha.dentes ?? [],
      idade_min: ficha.idade_min !== null && ficha.idade_min !== undefined ? String(ficha.idade_min) : '',
      idade_max: ficha.idade_max !== null && ficha.idade_max !== undefined ? String(ficha.idade_max) : '',
      genero: ficha.genero ?? '',
      marcacoes: ficha.marcacoes ?? [],
      medidas: Array.isArray(ficha.medidas) ? ficha.medidas : undefined,
      achados_detalhe: ficha.achados_detalhe ?? '',
      alteracoes_observadas: ficha.alteracoes_observadas ?? [],
      // ficha antiga (sem o campo): comeca com o padrao do exame, que e o
      // mesmo que a busca ja usava para ela
      regioes_imagem: Array.isArray(ficha.regioes_imagem) ? ficha.regioes_imagem : regioesPadraoDoExame(ficha.tipo_radiografia ?? 'periapical'),
      qualidade_tecnica: ficha.qualidade_tecnica ?? '',
      descricao_didatica: ficha.descricao_didatica ?? '',
      observacoes_internas: ficha.observacoes_internas ?? '',
      informacoes_adicionais: ficha.informacoes_adicionais ?? '',
      anonimizacao_validada: ficha.anonimizacao_validada ?? false,
      termos: ficha.termos ?? [],
      achados: achadosDaApi(ficha.achados, ficha.alteracoes_observadas),
      sem_alteracoes: !!ficha.sem_alteracoes,
      // erro de outro tipo de exame (gravado antes da validacao de
      // 01/11/2026) nao aparece no painel nem volta para a API, que o recusaria
      erros_tecnicos: Array.isArray(ficha.erros_tecnicos)
        ? ficha.erros_tecnicos.filter((e: string) => erroCabeNoExame(e, ficha.tipo_radiografia ?? 'periapical'))
        : [],
      origem: ficha.origem ?? '',
      denticao: ficha.denticao ?? '',
      situacao_dentes: ficha.situacao_dentes && typeof ficha.situacao_dentes === 'object' ? ficha.situacao_dentes : {},
      estruturas_extradentais: Array.isArray(ficha.estruturas_extradentais) ? ficha.estruturas_extradentais : [],
    }
    concluidaRef.current = false
    editavelRef.current = STATUS_EDITAVEIS.includes(ficha.status ?? 'em_analise')
    formRef.current = carregado
    dizerErroDeQuemSaiu()
    guardadoRef.current = retrato(carregado)
    recusadoRef.current = null
    saidaAvisadaRef.current = null
    setForm(carregado)
    setModo(ficha.modo_curadoria === 'metadados' ? 'metadados' : 'completa')
    return true
  }

  // item 5: pede ao servidor para soltar a ficha que esta aberta e nunca foi
  // salva. O servidor so apaga se for do proprio curador, ainda editavel e nao
  // salva (salvo_em vazio); ja salvas sao mantidas. Best-effort: se a rede
  // falhar, o comportamento volta a ser o de antes (a ficha vazia fica, e e
  // reaproveitada quando o curador abre a imagem de novo) - sem regressao.
  function soltarFicha(curationId: number, imagem: number) {
    const pedido = pedirParaSoltar(curationId)
    soltandoRef.current.set(imagem, pedido)
    return pedido
  }
  async function pedirParaSoltar(curationId: number) {
    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${curationId}/soltar`, {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout?.(LIMITE_GRAVAR_MS),
      })
    } catch {
      /* best-effort: ignora falha de rede */
    }
  }

  // uma de cada vez: duas ao mesmo tempo podiam mostrar a imagem de uma com a ficha da outra
  async function abrirImagem(imagem: ImagemPendente) {
    if (abrindoRef.current) return
    abrindoRef.current = true
    const antes = fichaAtivaRef.current?.curationId
    try {
      await abrirUmaImagem(imagem)
    } finally {
      abrindoRef.current = false
      if (concluidaRef.current && fichaAtivaRef.current?.curationId === antes) {
        // aprovou (ou descartou, ou enviou) e a proxima nao abriu: volta a lista, com o motivo e as imagens para escolher
        finalizarFichaAtiva()
        if (falhouAoAbrirRef.current) setErroAbrir(falhouAoAbrirRef.current)
      }
      falhouAoAbrirRef.current = null
      erroDeQuemSaiRef.current = null // nao abriu: a pessoa ficou, e o aviso esta na ficha
    }
  }

  async function abrirUmaImagem(imagem: ImagemPendente) {
    if (!autenticado || criandoId !== null) return
    if (!(await guardarAntesDeSair())) return
    setCriandoId(imagem.orthanc_reference_id)
    setErroAbrir('')
    try {
      // O endereco da imagem so precisa do orthanc_reference_id: pedido em paralelo com a ficha, para nao somar as
      // esperas. Mas numero, imagem e ficha trocam JUNTOS, quando a ficha nova chega (RDX-277): antes, a tela ja
      // mostrava a imagem nova enquanto Descartar e Aprovar ainda valiam para a anterior.
      const viewer = pedirViewerUrl(imagem.orthanc_reference_id)

      // voltou para uma que acabou de ser solta: o servidor apagaria a ficha depois de ela reabrir (RDX-279)
      await soltandoRef.current.get(imagem.orthanc_reference_id)
      const respostaCriacao = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${imagem.orthanc_reference_id}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          // sem tipo: o servidor sugere a partir da propria imagem (18/11/2026)
          signal: AbortSignal.timeout?.(LIMITE_GRAVAR_MS), // sem resposta, a navegacao nao pode ficar presa em "Abrindo"
          body: JSON.stringify({}),
        }
      )
      if (respostaCriacao.status === 401) {
        router.push('/login')
        return
      }
      if (!respostaCriacao.ok) {
        // reservada por outra pessoa ou ja concluida: as setas passam a pular (a miniatura continua clicavel)
        if (respostaCriacao.status === 409) concluidasRef.current.add(imagem.orthanc_reference_id)
        setErroAbrir(await extrairErro(respostaCriacao, t('ficha.erroAbrirImagem')))
        return
      }
      const criada = await respostaCriacao.json()
      await carregarFichaCompleta(criada.curation_id, imagem.orthanc_reference_id, () => {
        const novaFila = filaRef.current.filter((item) => item.orthanc_reference_id !== imagem.orthanc_reference_id)
        filaRef.current = novaFila
        setFila(novaFila)
        // procura agora, e nao no clique: o filtro pode ter trocado a fila enquanto ela abria
        setIndiceAtual(ordemInicialRef.current.findIndex((i) => i.orthanc_reference_id === imagem.orthanc_reference_id))
        // imagem nova comeca sem os sinais de "carregou": as miniaturas da fila esperam por eles
        // (enquanto ela abre, quem segura as miniaturas e o criandoId)
        setVisorResolvido(false)
        setMarcadorPronto(false)
        mostrarViewer(viewer)
      })
    } catch {
      setErroAbrir(t('ficha.erroAbrirImagem'))
    } finally {
      setCriandoId(null)
    }
  }

  // Procura, a partir da posicao atual, a imagem vizinha que ainda se pode abrir: as da fila e as que ja foram abertas
  // nesta visita. So ficam de fora as concluidas (aprovadas, descartadas, enviadas). Antes, abrir uma imagem ja a tirava
  // do alcance do "Anterior" (RDX-279).
  function indiceDisponivel(direcao: 1 | -1): number | null {
    if (indiceAtual === null) return null // -1: a imagem aberta nao esta nesta fila (filtro trocado); a proxima e a 1a
    let i = indiceAtual + direcao
    while (i >= 0 && i < ordemInicialRef.current.length) {
      const alvo = ordemInicialRef.current[i]
      if (!concluidasRef.current.has(alvo.orthanc_reference_id)) return i
      i += direcao
    }
    return null
  }

  const podeAnterior = indiceDisponivel(-1) !== null
  const podeProxima = indiceDisponivel(1) !== null || ordemInicial.length < totalPendentes
  // indiceAtual -1: a aberta nao esta na fila da modalidade escolhida. Vale tambem para a que ainda abria na hora da troca
  const avisoDaTroca = !!tipoFiltro && !!fichaAtiva && trocouModalidade && indiceAtual === -1 && !carregandoFila && !erroFila

  async function irParaAnterior() {
    const i = indiceDisponivel(-1)
    if (i === null) return
    await abrirImagem(ordemInicialRef.current[i])
  }

  // Usada tanto pelo botao "Proxima" (so fica habilitado quando ha um
  // proximo disponivel) quanto pelo avanco automatico apos
  // aprovar/salvar/descartar/segunda opiniao - nesse segundo caso pode nao
  // haver mais nada pendente, entao cai de volta pra tela de selecao.
  async function irParaProxima() {
    let i = indiceDisponivel(1)
    if (i === null && ordemInicialRef.current.length < totalPendentes && autenticado) {
      buscandoRef.current = true
      const tipo = tipoFiltroRef.current
      try {
        await carregarFila({ skip: ordemInicialRef.current.length, append: true })
      } finally {
        buscandoRef.current = false
      }
      if (tipo !== tipoFiltroRef.current) { // trocou a modalidade nesse meio tempo: a posicao era da outra fila
        if (concluidaRef.current && !abrindoRef.current) finalizarFichaAtiva() // ja aprovada ou descartada: o que se escrevesse nela se perderia
        return
      }
      i = indiceDisponivel(1)
    }
    if (i === null) {
      if (abrindoRef.current) return // o Anterior ja esta abrindo
      falhouAoAbrirRef.current = null // nao ha outra imagem para abrir
      if (await guardarAntesDeSair()) finalizarFichaAtiva()
      return
    }
    await abrirImagem(ordemInicialRef.current[i])
  }

  function finalizarFichaAtiva() {
    // item 5: saiu da imagem sem salvar -> solta a ficha (volta para a fila)
    const atual = fichaAtivaRef.current
    if (atual && !fichaSalvaRef.current) {
      void soltarFicha(atual.curationId, atual.orthancReferenceId)
    }
    fichaAtivaRef.current = null
    concluidaRef.current = false
    fichaSalvaRef.current = false
    setFichaSalva(false)
    setErroFormulario('')
    fecharJanelasDaFicha()
    dizerErroDeQuemSaiu()
    setFichaAtiva(null)
    pedidoViewerRef.current += 1
    setCarregandoViewer(false)
    setViewerInfo(null)
    setForm(FORM_VAZIO)
    setModo('completa')
    setModoAjustado(false)
    setIndiceAtual(null)
    setSegundaOpiniaoReview(null)
    setEtapaAtiva(ETAPA_INICIAL)
    setMarcacaoAberta(false)
    setRevisadas([])
    if (autenticado) void carregarFila()
  }

  // P7 (13/12/2026): troca o modo de curadoria (completa / metadados) e persiste.
  async function trocarModo(novo: 'completa' | 'metadados') {
    if (!fichaAtiva || !autenticado || novo === modo) return
    const numero = posicaoNaFila(fichaAtiva)
    setModo(novo) // responde na hora; o PATCH guarda no servidor
    // ao entrar em "Só anonimização e região", fecha a marcação de achados
    if (novo === 'metadados') setMarcacaoAberta(false)
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${fichaAtiva.curationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ modo_curadoria: novo }),
      })
      if (!r.ok) avisarErroDaFicha(fichaAtiva, numero, await extrairErro(r, t('ficha.erroSalvarRascunho')))
    } catch {
      avisarErroDaFicha(fichaAtiva, numero, t('ficha.erroSalvarRascunho'))
    }
  }

  /** guarda o que falta antes de trocar de ficha. Se o servidor recusar, fica na ficha e avisa; um segundo pedido sai */
  async function guardarAntesDeSair(): Promise<boolean> {
    // o segundo clique dado enquanto o primeiro ainda grava nao e resposta a um aviso que nem apareceu
    if (saindoRef.current) return false
    saindoRef.current = true
    try {
      // sem giro pendente, nao espera nada: um Salvar clicado em seguida entraria na frente desta saida
      if (giroRef.current?.pendente() && !(await gravarGiro())) return false
      await filaDeGravacaoRef.current
      if (!faltaGuardar()) return true
      const agora = retrato(formRef.current)
      if (saidaAvisadaRef.current === agora) return true
      if (await salvarRascunho({ silencioso: true })) return true
      saidaAvisadaRef.current = agora
      setErroFormulario((motivo) => `${motivo} ${t('ficha.sairSemGuardar')}`)
      return false
    } finally {
      saindoRef.current = false
    }
  }

  /** o que foi feito na ficha enquanto a outra abria tambem precisa ficar guardado antes da troca. Se algo falhou, a
   * pessoa fica nela e ve o motivo; repetir sai (RDX-277) */
  async function anteriorGuardada(): Promise<boolean> {
    if (!fichaAtivaRef.current) return true
    for (;;) {
      const fila = filaDeGravacaoRef.current
      await fila
      const falha = falhouAoAbrirRef.current
      if (falha) {
        // so o que o servidor recusou conta como avisado: a mudanca que ainda nao foi enviada e tentada ao repetir
        if (recusadoRef.current) saidaAvisadaRef.current = recusadoRef.current.retrato
        setErroFormulario(`${falha} ${t('ficha.sairSemGuardar')}`)
        return false
      }
      if (!(await guardarAntesDeSair())) return false
      if (fila === filaDeGravacaoRef.current) return true // nada entrou na fila enquanto se esperava
    }
  }

  /** o giro na mesma fila das gravacoes; se falha com a outra imagem ja abrindo, segura a troca */
  function giroNaFila(tarefa: () => Promise<boolean>): Promise<boolean> {
    return naFila(async () => {
      const ok = await tarefa()
      if (!ok) anotarFalhaAoAbrir(t('orientacao.erro'))
      else if (falhouAoAbrirRef.current === t('orientacao.erro')) falhouAoAbrirRef.current = null // girou de novo e deu certo
      return ok
    })
  }
  function anotarFalhaAoAbrir(motivo: string) {
    if (abrindoRef.current || buscandoRef.current) falhouAoAbrirRef.current = motivo
  }

  // uma gravacao de cada vez (ficha e giro da imagem): nao podem chegar ao servidor fora de ordem
  function naFila<T>(tarefa: () => Promise<T>): Promise<T> {
    const vez = filaDeGravacaoRef.current.then(tarefa)
    filaDeGravacaoRef.current = vez.catch(() => {})
    return vez
  }
  /** a posicao que a pessoa ve agora ("Imagem 1 de 2"): guardar no clique, porque o filtro pode mudar a fila depois */
  const posicaoNaFila = (ficha: FichaAtiva) => ordemInicialRef.current.findIndex((i) => i.orthanc_reference_id === ficha.orthancReferenceId) + 1
  /** o erro vai para a ficha dele; se a pessoa ja abriu outra, vira uma janela que diz de qual imagem e (RDX-274) */
  function avisarErroDaFicha(ficha: FichaAtiva, numero: number, motivo: string) {
    const janela = t('ficha.erroDeOutraImagem', { numero, motivo })
    if (!aindaNa(ficha.curationId)) return window.alert(janela)
    setErroFormulario(motivo)
    if (abrindoRef.current || buscandoRef.current) erroDeQuemSaiRef.current = [erroDeQuemSaiRef.current, janela].filter(Boolean).join('\n\n') // a outra ja esta abrindo, e apagaria este aviso
  }
  const aindaNa = (curationId: number) => fichaAtivaRef.current?.curationId === curationId

  /** grava ja o giro que ainda esperava a pausa entre cliques; se nao der, avisa e devolve false */
  async function gravarGiro(): Promise<boolean> {
    if (!giroRef.current?.pendente() || (await giroRef.current.gravar())) return true
    setErroFormulario(t('orientacao.erro'))
    return false
  }

  /** o giro pendente e a ficha, antes de um passo que sai da imagem */
  async function guardarTudo(): Promise<boolean> {
    // sem giro pendente, o pedido sai na hora: a ficha certa e a que esta aberta agora
    if (!giroRef.current?.pendente()) return salvarRascunho({ silencioso: true })
    const aberta = fichaAtivaRef.current
    if (!(await gravarGiro()) || !aberta || !aindaNa(aberta.curationId)) return false
    return salvarRascunho({ silencioso: true })
  }

  // a ficha e escolhida na hora do pedido. O conteudo e o da tela quando chega a vez, porque um giro na frente da fila
  // muda as marcacoes; se a pessoa ja trocou de imagem, vale o que estava na tela no pedido
  function salvarRascunho(opcoes?: OpcoesDeGravacao): Promise<boolean> {
    const destino = fichaAtivaRef.current
    if (!destino || !autenticado) return Promise.resolve(false)
    const corpo = construirPayloadEdicao(formRef.current)
    return naFila(() => gravarRascunho(destino.curationId, corpo, opcoes))
  }

  async function gravarRascunho(curationId: number, pedido: Record<string, unknown>, opcoes?: OpcoesDeGravacao): Promise<boolean> {
    if (opcoes?.sozinha && (!aindaNa(curationId) || !faltaGuardar())) return true
    const corpo = aindaNa(curationId) ? construirPayloadEdicao(formRef.current) : pedido
    const enviado = JSON.stringify(corpo)
    if (opcoes?.sozinha) setGuardandoSozinha(true)
    else setSalvandoRascunho(true)
    setErroFormulario('')
    try {
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${curationId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: AbortSignal.timeout?.(LIMITE_GRAVAR_MS), // servidor que nao responde: avisa, em vez de prender na ficha
          body: JSON.stringify({
            ...corpo,
            ...(opcoes?.origemVoz ? { origem_voz: true } : {}),
          }),
        }
      )
      if (!resposta.ok && !aindaNa(curationId)) {
        window.alert(perdidaRef.current) // o erro escrito na ficha pareceria ser da imagem que abriu
        return false
      }
      if (!resposta.ok) recusadoRef.current = { retrato: enviado, definitivo: resposta.status < 500 }
      if (resposta.status === 401) {
        router.push('/login')
        return false
      }
      if (!resposta.ok) {
        const motivo = await extrairErro(resposta, t('ficha.erroSalvarRascunho'))
        setErroFormulario(motivo)
        anotarFalhaAoAbrir(motivo)
        return false
      }
      if (falhouAoAbrirRef.current !== t('orientacao.erro')) falhouAoAbrirRef.current = null // tentou de novo e deu certo
      if (!aindaNa(curationId)) return true // gravou, mas a tela ja e de outra ficha
      recusadoRef.current = null
      guardadoRef.current = enviado
      // item 5: salvou (mesmo auto-save silencioso) -> a ficha fica reservada e
      // nao e mais solta ao sair. O servidor fixou o salvo_em no mesmo PATCH.
      setFichaSalva(true)
      fichaSalvaRef.current = true  // sincrono: aprovar() navega logo em seguida
      setUltimoSalvoEm(Date.now())
      if (!opcoes?.silencioso) {
        setRascunhoSalvo(true)
        setTimeout(() => setRascunhoSalvo(false), 2000)
      }
      return true
    } catch {
      // sem resposta legivel: servidor fora do ar ou erro interno (500)
      if (!aindaNa(curationId)) {
        window.alert(perdidaRef.current) // como acima: na ficha aberta agora, o erro pareceria ser dela
        return false
      }
      recusadoRef.current = { retrato: enviado, definitivo: false }
      const motivo = `${t('ficha.erroSalvarRascunho')} ${t('ficha.erroSemResposta')}`
      setErroFormulario(motivo)
      anotarFalhaAoAbrir(motivo)
      return false
    } finally {
      if (opcoes?.sozinha) setGuardandoSozinha(false)
      else setSalvandoRascunho(false)
    }
  }

  // o ref evita recomecar a espera a cada desenho da tela
  const guardarSozinhaRef = useRef<() => void>(() => {})
  useEffect(() => { guardarSozinhaRef.current = () => void salvarRascunho({ silencioso: true, sozinha: true }) })
  useEffect(() => {
    if (!fichaAtiva || !fichaSalva || salvandoRascunho || guardandoSozinha || !editavelRef.current) return
    const agora = retrato(form)
    if (agora === guardadoRef.current) return
    const recusado = recusadoRef.current?.retrato === agora ? recusadoRef.current : null
    if (recusado?.definitivo) return // o servidor nao aceita isto: espera a pessoa corrigir
    const espera = setTimeout(() => guardarSozinhaRef.current(), recusado ? ESPERA_REPETIR_MS : ESPERA_GUARDAR_MS)
    return () => clearTimeout(espera)
  }, [form, fichaAtiva, fichaSalva, salvandoRascunho, guardandoSozinha])

  // Salvar/Aprovar/Descartar/Segunda opiniao agora avancam sozinhos pro
  // proximo estudo pendente (irParaProxima ja cai de volta pra tela de
  // selecao quando nao ha mais nada na fila) - o curador nao precisa
  // clicar em nada extra entre um estudo e o proximo.
  async function aoClicarSalvar() {
    const aberta = fichaAtivaRef.current
    const ok = await guardarTudo()
    if (ok && aberta && aindaNa(aberta.curationId)) void irParaProxima()
  }

  // etapa C: "Enviar ao curador" / "Guardar em Minhas imagens" (professor)
  async function concluirSugestao(acao: 'enviar-sugestao' | 'guardar-para-mim') {
    if (!fichaAtiva || !autenticado || concluindoRef.current) return
    concluindoRef.current = true
    const numero = posicaoNaFila(fichaAtiva)
    setEnviandoSugestao(true)
    try {
      if (!(await guardarTudo())) return
      setErroFormulario('')
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${fichaAtiva.curationId}/${acao}`,
        { method: 'POST', credentials: 'include', signal: AbortSignal.timeout?.(LIMITE_CONCLUIR_MS) }
      )
      if (!resposta.ok) {
        avisarErroDaFicha(fichaAtiva, numero, await extrairErro(resposta, t('ficha.erroSugestao')))
        return
      }
      concluidasRef.current.add(fichaAtiva.orthancReferenceId)
      setAvisoSugestao(t(acao === 'enviar-sugestao' ? 'ficha.sugestaoEnviada' : 'ficha.sugestaoGuardada'))
      setTimeout(() => setAvisoSugestao(''), 5000)
      if (!aindaNa(fichaAtiva.curationId)) return
      editavelRef.current = false // enviada: nao ha mais o que guardar nela
      concluidaRef.current = true
      await irParaProxima()
    } catch {
      avisarErroDaFicha(fichaAtiva, numero, `${t('ficha.erroSugestao')} ${t('ficha.podeTerConcluido')}`)
    } finally {
      concluindoRef.current = false
      setEnviandoSugestao(false)
    }
  }

  async function aprovar() {
    if (!fichaAtiva || !autenticado || ehProfessorRef.current || concluindoRef.current) return
    concluindoRef.current = true
    const numero = posicaoNaFila(fichaAtiva)
    setAprovando(true)
    try {
      if (!(await guardarTudo())) return
      setErroFormulario('')
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${fichaAtiva.curationId}/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: AbortSignal.timeout?.(LIMITE_CONCLUIR_MS),
          body: JSON.stringify({ anonimizacao_validada: form.anonimizacao_validada }),
        }
      )
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        avisarErroDaFicha(fichaAtiva, numero, await extrairErro(resposta, t('ficha.erroAprovar')))
        return
      }
      concluidasRef.current.add(fichaAtiva.orthancReferenceId)
      if (!aindaNa(fichaAtiva.curationId)) return // a pessoa ja abriu outra
      editavelRef.current = false
      concluidaRef.current = true
      await irParaProxima()
    } catch {
      avisarErroDaFicha(fichaAtiva, numero, `${t('ficha.erroAprovar')} ${t('ficha.erroSemResposta')} ${t('ficha.podeTerConcluido')}`)
    } finally {
      concluindoRef.current = false
      setAprovando(false)
    }
  }

  // RDX-261: o que a voz preenche ja fica guardado como rascunho, e nao havia como voltar atras sem descartar a imagem
  async function desistirDoRascunho() {
    if (!fichaAtiva || !autenticado || concluindoRef.current) return
    const ficha = fichaAtiva
    const numero = posicaoNaFila(ficha)
    setDesistindo(true)
    try {
      const sim = await pedirConfirmacao({
        titulo: t('desistir.titulo'), texto: t('desistir.texto'), botao: t('desistir.confirmar'), cancelar: t('desistir.cancelar'),
      })
      if (!sim || !aindaNa(ficha.curationId) || concluindoRef.current) return
      concluindoRef.current = true
      editavelRef.current = false // nada mais e gravado nela
      let apagou = false
      try {
        await filaDeGravacaoRef.current
        const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/curation/${ficha.curationId}/desistir`, {
          method: 'POST', credentials: 'include', signal: AbortSignal.timeout?.(LIMITE_CONCLUIR_MS),
        })
        if (resposta.status === 401) return router.push('/login')
        apagou = resposta.ok
        if (!apagou) avisarErroDaFicha(ficha, numero, await extrairErro(resposta, t('desistir.erro')))
      } catch {
        avisarErroDaFicha(ficha, numero, `${t('desistir.erro')} ${t('ficha.podeTerConcluido')}`)
      } finally {
        concluindoRef.current = false
        if (!apagou && aindaNa(ficha.curationId)) {
          editavelRef.current = true
          setForm({ ...formRef.current }) // a mudanca que esperava para ser guardada volta a contar
        }
      }
      if (!apagou) return
      setAvisoSugestao(t('desistir.feito'))
      setTimeout(() => setAvisoSugestao(''), 5000)
      if (!aindaNa(ficha.curationId)) return
      fichaSalvaRef.current = true // nao ha mais o que soltar
      concluidaRef.current = true
      await irParaProxima()
    } finally {
      setDesistindo(false)
    }
  }

  async function confirmarMotivo() {
    if (!fichaAtiva || !autenticado || !modalMotivo) return
    const motivo = motivoTexto.trim()
    if (!motivo) {
      setErroMotivo(t('modalMotivo.erroMotivoObrigatorio'))
      return
    }

    const numero = posicaoNaFila(fichaAtiva)
    // "Cancelar" e ir para outra imagem nao cancela o pedido: a janela que estiver aberta depois e da outra ficha
    const avisarNoMotivo = (texto: string) => {
      const janelaAinda = janelaMotivoRef.current && !abrindoRef.current && aindaNa(fichaAtiva.curationId)
      if (janelaAinda) setErroMotivo(texto)
      else avisarErroDaFicha(fichaAtiva, numero, texto)
    }
    setEnviandoMotivo(true)
    setErroMotivo('')
    const caminho = modalMotivo === 'descartar' ? 'discard' : 'request-review'
    try {
      if (!(await gravarGiro()) && modalMotivo === 'segunda_opiniao') {
        avisarNoMotivo(`${t('modalMotivo.erroConcluirAcao')} ${t('orientacao.erro')}`)
        return
      }
      // quem da a segunda opiniao precisa ver a ficha como esta na tela
      if (modalMotivo === 'segunda_opiniao' && guardadoRef.current !== retrato(formRef.current)
        && !(await salvarRascunho({ silencioso: true }))) {
        avisarNoMotivo(`${t('modalMotivo.erroConcluirAcao')} ${t('ficha.erroSalvarRascunho')}`)
        return
      }
      await filaDeGravacaoRef.current
      const resposta = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/curation/${fichaAtiva.curationId}/${caminho}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: AbortSignal.timeout?.(LIMITE_CONCLUIR_MS),
          body: JSON.stringify({ motivo }),
        }
      )
      if (resposta.status === 401) {
        router.push('/login')
        return
      }
      if (!resposta.ok) {
        avisarNoMotivo(await extrairErro(resposta, t('modalMotivo.erroConcluirAcao')))
        return
      }
      concluidasRef.current.add(fichaAtiva.orthancReferenceId)
      if (!aindaNa(fichaAtiva.curationId)) return
      setModalMotivo(null)
      setMotivoTexto('')
      // item 5: ficha processada (descarte/acao) - nao deve ser "solta" ao
      // avancar para a proxima
      fichaSalvaRef.current = true
      editavelRef.current = false
      concluidaRef.current = true
      await irParaProxima()
    } catch {
      avisarNoMotivo(`${t('modalMotivo.erroConcluirAcao')} ${t('ficha.podeTerConcluido')}`)
    } finally {
      setEnviandoMotivo(false)
    }
  }

  /** a recusa que chegou com a outra ficha ja abrindo: mostra quando a tela troca, porque ela apagou o aviso */
  function dizerErroDeQuemSaiu() {
    const erro = erroDeQuemSaiRef.current
    erroDeQuemSaiRef.current = null
    if (erro) setTimeout(() => window.alert(erro), 0) // depois de a ficha nova aparecer
  }

  /** as janelas "Descartar", "Segunda opiniao" e "Aprovar mesmo assim" sao da ficha que saiu: abertas sobre a outra,
   * o Confirmar valeria para ela, com o motivo escrito para a anterior */
  function fecharJanelasDaFicha() {
    setModalMotivo(null)
    setMotivoTexto('')
    setErroMotivo('')
    setConferenciaAberta(false)
  }

  function abrirModalMotivo(tipo: 'descartar' | 'segunda_opiniao') {
    setModalMotivo(tipo)
    setMotivoTexto('')
    setErroMotivo('')
  }

  // Tecla M abre/fecha a imagem de marcacao (fora de campos de texto).
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (e.key !== 'm' && e.key !== 'M') return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const alvo = document.activeElement
      if (alvo instanceof HTMLElement && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable)) return
      if (!fichaAtiva || modoAjustado || modoSemMarcacao || janelaPorCima(null, true)) return
      e.preventDefault()
      alternarMarcacao()
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  })

  // macros e frases ensinadas (equipe toda)
  const carregarRecursosLaudo = useCallback(() => {
    const api = process.env.NEXT_PUBLIC_API_URL
    fetch(`${api}/macros`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.macros && setMacros(d.macros))
      .catch(() => {})
    fetch(`${api}/voz/frases`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.frases && setFrasesAprendidas(d.frases))
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (autenticado) carregarRecursosLaudo()
  }, [autenticado, carregarRecursosLaudo])

  // brilho nas secoes que acabaram de receber dados
  const destacarCampos = useCallback((campos: CampoVoz[]) => {
    const agora = Date.now()
    setDestaques((d) => {
      const novo = { ...d }
      for (const c of campos) {
        const secao = SECAO_DO_CAMPO[c]
        if (secao) novo[secao] = agora
      }
      return novo
    })
  }, [])

  const estadoRoteiro = useMemo(() => estadoSecoes(form, revisadas), [form, revisadas])
  // 15/12/2026 (Etapa 3 lote 3): progresso das secoes concluidas e um relogio
  // leve (10 em 10 s) para o indicador "Salvo ha N s" junto das acoes
  const concluidasFicha = useMemo(() => SECOES_FICHA.filter((s) => estadoRoteiro[s] === 'concluida').length, [estadoRoteiro])
  const [agoraTick, setAgoraTick] = useState(() => Date.now())
  useEffect(() => {
    if (!fichaAtiva) return
    const id = window.setInterval(() => setAgoraTick(Date.now()), 10000)
    return () => window.clearInterval(id)
  }, [fichaAtiva])
  // secao "Achados" em destaque: a imagem de marcacao abre sozinha (o
  // curador ve os numeros das marcacoes enquanto fala "um ...", "dois ...");
  // saindo da secao, volta o visualizador
  useEffect(() => {
    setMarcacaoAberta(!modoSemMarcacao && secaoAtiva === 'achados')
  }, [secaoAtiva, modoSemMarcacao])

  const conferencia = useMemo(
    () => conferirFicha(form, duvidasVoz, SECOES_FICHA.filter((s) => estadoRoteiro[s] === 'pendente'), modo),
    [form, duvidasVoz, estadoRoteiro, modo]
  )

  // guia "Como laudar": abre sozinho na primeira ficha deste navegador
  const temFicha = !!fichaAtiva
  useEffect(() => {
    if (temFicha && !guiaJaVisto()) setGuiaAberto(true)
  }, [temFicha])

  // "Nada a registrar" (botao ou voz): marca/desmarca a secao opcional.
  // O holofote NAO anda sozinho - o curador passa adiante com Tab/↓.
  // `marcar` (voz): so marca - falar "não" duas vezes nao desmarca.
  function nadaARegistrar(secao: SecaoFicha, marcar = false) {
    if (!SECOES_OPCIONAIS.includes(secao) || temConteudo(secao, form)) return
    setRevisadas((atuais) =>
      atuais.includes(secao) ? (marcar ? atuais : atuais.filter((s) => s !== secao)) : [...atuais, secao]
    )
  }

  // "Abrir marcação": a imagem para marcacao ocupa o quadro do
  // visualizador; fechar devolve o visualizador.
  function alternarMarcacao() {
    subirRef.current = true
    setMarcacaoAberta((v) => !v)
    setEtapaAtiva('achados')
  }
  // no celular a pagina rola: imagem nova, ou "Abrir marcação", mostra o alto, onde a imagem esta. Sem isto, a ficha
  // seguinte aparecia sem a imagem dela (RDX-285)
  const areaRolavelRef = useRef<HTMLElement | null>(null)
  const subirRef = useRef(false)
  useEffect(() => { areaRolavelRef.current?.scrollTo?.({ top: 0 }) }, [fichaAtiva?.curationId])
  useEffect(() => {
    if (subirRef.current) areaRolavelRef.current?.scrollTo?.({ top: 0 })
    subirRef.current = false
  }, [marcacaoAberta])

  // voz: aplica o que foi entendido e salva como rascunho (origem: voz)
  function aplicarVoz(novo: FormularioFicha, curationId: number) {
    if (!aindaNa(curationId)) return setFalasPerdidas((n) => n + 1) // a fala era de outra ficha (RDX-281)
    formRef.current = novo
    setForm(novo)
    void salvarRascunho({ silencioso: true, origemVoz: true })
  }

  // macro escolhida no menu: preenche a ficha (sem salvar sozinha - o
  // curador confere e salva/aprova) e faz as secoes alteradas brilharem
  function aplicarMacroDoMenu(macro: MacroVoz) {
    const r = aplicarMacro(form, macro)
    setForm(r.ficha)
    destacarCampos(r.alteracoes.map((a) => a.campo))
  }

  // "Salvar esta ficha como macro" (texto, alteracoes, tipo e qualidade)
  async function criarMacroDaFicha(nome: string): Promise<string | null> {
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/macros`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          nome,
          conteudo: {
            descricao_didatica: form.descricao_didatica,
            achados_detalhe: form.achados_detalhe,
            observacoes_internas: form.observacoes_internas,
            alteracoes_observadas: form.alteracoes_observadas,
            tipo_radiografia: form.tipo_radiografia || null,
            qualidade_tecnica: form.qualidade_tecnica || null,
            origem: form.origem || null,
            erros_tecnicos: form.erros_tecnicos,
            termos: form.termos,
            dentes: form.dentes,
          },
        }),
      })
      if (!r.ok) return await extrairErro(r, t('macroErroCriar'))
      carregarRecursosLaudo()
      return null
    } catch {
      return t('macroErroCriar')
    }
  }

  // HOLOFOTE NO "APROVAR" (ultimo passo): Enter faz a aprovacao final
  // (passando pela conferencia automatica, como o clique no botao)
  // 08/11/2026: as setas ← → escolhem entre Salvar, Aprovar e Segunda
  // opiniao (comeca no Aprovar); Enter faz a acao escolhida
  const pedirAprovacaoRef = useRef<() => void>(() => {})
  const acoesTecladoRef = useRef<{ salvar: () => void; segunda: () => void }>({ salvar: () => {}, segunda: () => {} })
  const [acaoEscolhida, setAcaoEscolhida] = useState<'salvar' | 'aprovar' | 'segunda'>('aprovar')
  const acaoEscolhidaRef = useRef(acaoEscolhida)
  acaoEscolhidaRef.current = acaoEscolhida
  const teclasLivres = !pedeCiencia && !desistindo && !modalMotivo && !descarteFinalAlvo && !conferenciaAberta && !guiaAberto
  useEffect(() => {
    if (etapaAtiva === 'aprovar') setAcaoEscolhida('aprovar')
  }, [etapaAtiva])
  useEffect(() => {
    if (etapaAtiva !== 'aprovar' || !teclasLivres) return
    const ordem = ['salvar', 'aprovar', 'segunda'] as const
    function tecla(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const alvo = document.activeElement
      if (alvo instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName) || alvo.isContentEditable)) return
      if (ehProfessor) {
        // o professor nao aprova (RDX-285). As setas levam o foco pelos botoes dele, e o Enter e o do botao com foco:
        // sem ter escolhido, o Enter nao faz nada (RDX-286)
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        const botoes = [...document.querySelectorAll<HTMLButtonElement>('[data-acoes-professor] button:not(:disabled)')]
        if (!botoes.length) return
        e.preventDefault()
        const atual = botoes.indexOf(alvo as HTMLButtonElement)
        const passo = e.key === 'ArrowRight' ? 1 : -1
        botoes[atual < 0 ? (passo > 0 ? 0 : botoes.length - 1) : (atual + passo + botoes.length) % botoes.length].focus()
        return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const passo = e.key === 'ArrowRight' ? 1 : -1
        setAcaoEscolhida((atual) => ordem[(ordem.indexOf(atual) + passo + ordem.length) % ordem.length])
        return
      }
      if (e.key !== 'Enter') return
      e.preventDefault()
      const atual = acaoEscolhidaRef.current
      if (atual === 'salvar') acoesTecladoRef.current.salvar()
      else if (atual === 'segunda') acoesTecladoRef.current.segunda()
      else pedirAprovacaoRef.current()
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [etapaAtiva, teclasLivres, ehProfessor])

  const numeroAbrindo = ordemInicial.findIndex((i) => i.orthanc_reference_id === criandoId) + 1

  // Aprovar passa antes pela conferencia automatica
  function pedirAprovacao() {
    if (conferencia.length > 0) {
      setConferenciaAberta(true)
      return
    }
    void aprovar()
  }  pedirAprovacaoRef.current = pedirAprovacao


  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (carregando) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const fichaVisivel = !!fichaAtiva && !modoAjustado
  // A Curadoria abre SEMPRE no layout de tela cheia (sem barra do topo,
  // imagens em destaque), mesmo quando o navegador nao entra em tela cheia
  // de verdade - a Fullscreen API so e aceita depois de um clique do
  // usuario, entao o layout nao pode depender dela. O botao "Tela cheia"
  // do visualizador continua existindo para esconder tambem as barras do
  // proprio navegador.
  const marcacaoGrande = fichaVisivel && marcacaoAberta

  // "Imagem principal terminou de carregar" = os dois sinais resolvidos,
  // cada um com um fallback pra quando o sinal correspondente NUNCA vai
  // disparar (senao a fila ficaria travada pra sempre nesses casos):
  // - Visor: so espera (visorResolvido) SE houver imagem para abrir (viewerPronto) -
  //   sem StudyInstanceUID (viewerInfo.abrivel === false) o visor nem monta.
  // - Marcador: so espera o painel "Imagem para marcacao" carregar
  //   (marcadorPronto) SE ele estiver de fato visivel (fichaVisivel) -
  //   no modo "Ajustar a tela" (modoAjustado) esse painel nem monta.
  // tomografia (varios cortes) com estudo conhecido: a Estacao no lugar do visor
  const estudoTomografia = textoNaImagem.cortes > 1 && viewerInfo?.abrivel ? viewerInfo.study_instance_uid ?? null : null
  // sem visor para esperar quando a Estacao abre no lugar dele
  const viewerPronto = !estudoTomografia && !!(viewerInfo?.abrivel && viewerInfo.study_instance_uid)
  const imagemResolvida = !carregandoViewer && (!viewerPronto || visorResolvido)
  const marcadorResolvido = !fichaVisivel || marcadorPronto
  const imagemPrincipalPronta = imagemResolvida && marcadorResolvido && criandoId === null

  // Badge + dropdown "Aguardando sua decisao" - ao lado dos botoes de acao
  // (Salvar/Aprovar/Solicitar segunda opiniao/Descartar) na barra superior,
  // por pedido - antes ficava no cabecalho da pagina. So aparece quando ha
  // algo pra decidir. O dropdown fica sobreposto (absolute) em vez de
  // empurrar o layout.
  const badgeReviewsRespondidas = reviewsRespondidas.length === 0 ? null : (
    <div className="relative">
      <button
        type="button"
        onClick={() => setPainelReviewsAberto((v) => !v)}
        className="flex items-center gap-1.5 rounded-full border border-purple-700/50 bg-purple-500/10 dark:bg-purple-950/30 px-3 py-1 text-xs font-medium text-purple-300 hover:border-purple-500"
      >
        <span aria-hidden="true">🔔</span>
        {t('reviewsRespondidas.botaoComContagem', { contagem: reviewsRespondidas.length })}
      </button>

      {painelReviewsAberto && (
        // BUG-13 (relatorio de 06/12/2026): o texto quebra linha (a linha do
        // titulo e "sem quebra") e o painel fica por cima da Estacao
        <div className="absolute right-0 top-full z-50 mt-2 max-h-[70vh] w-[380px] max-w-[90vw] overflow-y-auto whitespace-normal rounded-2xl border border-base-border bg-base-surface p-3 shadow-2xl">
          <h2 className="mb-2 text-sm font-semibold text-ink">{t('reviewsRespondidas.titulo')}</h2>
          {reviewsRespondidas.map((item) => (
            <div
              key={item.id}
              className="mb-2 rounded-xl border border-base-border bg-base-surface2/70 p-3 text-sm last:mb-0"
            >
              <p className="text-xs text-slate-400">
                {rotularTipoRadiografia(item.curation.tipo_radiografia)} · {traduzirAchado(item.curation.achado_principal)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                <span className="font-medium text-slate-400">{t('reviewsRespondidas.motivoOriginal')}: </span>
                {item.motivo}
              </p>

              <div className="mt-2 rounded-lg border border-purple-800/40 bg-purple-500/10 dark:bg-purple-950/30 p-2 text-xs text-purple-200">
                <p className="font-semibold text-purple-300">
                  {t(item.concordancia === 'concorda' ? 'reviewsRespondidas.concorda' : 'reviewsRespondidas.discorda')}
                </p>
                <p className="mt-1">{item.parecer_revisor || t('reviewsRespondidas.semParecerEscrito')}</p>
              </div>

              {/* parecer completo, item por item, com "Acrescentar a curadoria" */}
              <Link
                href={`/segunda-opiniao?aba=devolvidas&review=${item.id}`}
                className="mt-2 flex items-center justify-center gap-1.5 rounded-lg border border-brand/50 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-texto hover:bg-brand/20"
              >
                {t('reviewsRespondidas.abrirParecerCompleto')} →
              </Link>

              <label className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={!!anonimizacaoConfirmada[item.id]}
                  onChange={(e) =>
                    setAnonimizacaoConfirmada((prev) => ({ ...prev, [item.id]: e.target.checked }))
                  }
                  className="h-4 w-4 rounded-sm border-base-border bg-base-surface2 text-brand"
                />
                {t('reviewsRespondidas.confirmarAnonimizacao')}
              </label>

              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => aprovarDecisaoFinal(item)}
                  disabled={!anonimizacaoConfirmada[item.id] || aplicandoDecisaoId === item.id}
                  className="flex-1 rounded-lg border-2 border-emerald-600/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:border-emerald-500 hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  {aplicandoDecisaoId === item.id
                    ? t('reviewsRespondidas.aprovando')
                    : t('reviewsRespondidas.aprovar')}
                </button>
                <button
                  type="button"
                  onClick={() => abrirDescarteFinal(item)}
                  disabled={aplicandoDecisaoId === item.id}
                  className="flex-1 rounded-lg border-2 border-red-600/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:border-red-500 hover:bg-red-500/20 disabled:opacity-50"
                >
                  {t('reviewsRespondidas.descartar')}
                </button>
              </div>

              {errosDecisaoFinal[item.id] && (
                <p className="mt-2 text-xs text-red-400" role="alert">
                  {errosDecisaoFinal[item.id]}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )

  // barra "Imagem X de Y" + Salvar/Aprovar/Descartar/2a opiniao: no topo da
  // metade DIREITA (acima da ficha); no modo "ampliar imagem", em cima de tudo
  // panoramica com a ficha a mostra: imagem em cima, ficha embaixo em colunas
  // 23/11/2026: oclusal e tomografia tambem (imagem em cima, ficha em
  // cartoes baixos embaixo); periapical e interproximal seguem lado a lado
  const layoutPanoramica = !!fichaAtiva && fichaVisivel && TIPOS_IMAGEM_EM_CIMA.includes(form.tipo_radiografia)

  // no celular, a imagem e a ficha ficam uma embaixo da outra, e a pagina rola (RDX-285)
  const empilhado = !!fichaAtiva && fichaVisivel && !layoutPanoramica

  // um painel de voz so, tambem com a imagem ampliada: com outro flutuando, o Alt+V ligava os dois (RDX-284)
  // painel da voz + Como laudar, Macros, Descartar e "Imagem X de Y": na
  // LINHA DO TITULO, em todos os tipos (23/11/2026 - a imagem ganha altura)
  const topoFicha = fichaAtiva ? (
    <PainelVoz
      semVoz={ehProfessor}
      emEspera={pedeCiencia}
      fichaId={fichaAtiva.curationId}
      form={form}
      giroDaImagem={giroDaImagem}
      onAplicar={(novo) => aplicarVoz(novo, fichaAtiva.curationId)}
      onFalasPerdidas={(n) => setFalasPerdidas((antes) => antes + n)}
      onSalvar={() => { if (aindaNa(fichaAtiva.curationId)) void salvarRascunho({ origemVoz: true }) }}
      etapaAtiva={etapaAtiva}
      onEtapa={(etapa) => { if (aindaNa(fichaAtiva.curationId)) setEtapaAtiva(etapa) }}
      onDestacar={destacarCampos}
      macros={macros}
      frasesAprendidas={frasesAprendidas}
      onAprendeu={carregarRecursosLaudo}
      onDuvidas={setDuvidasVoz}
      onNadaRegistrar={(secao) => { if (aindaNa(fichaAtiva.curationId)) nadaARegistrar(secao ?? secaoAtiva, true) }}
      aoLado={
        <>
          <button
            type="button"
            onClick={() => setGuiaAberto(true)}
            className="rounded-full border border-brand/40 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-300 hover:bg-brand/20"
          >
            📘 {t('comoLaudar')}
          </button>
          <MenuMacros macros={macros} onAplicar={aplicarMacroDoMenu} onCriar={criarMacroDaFicha} />
          {badgeReviewsRespondidas}
        </>
      }
    />
  ) : null

  const barraSuperior = fichaAtiva ? (
    <BarraSuperiorCuradoria
      posicaoAtual={indiceAtual !== null && indiceAtual >= 0 ? indiceAtual + 1 : null}
      totalFila={totalPendentes}
      explicacaoFila={t('barraSuperior.explicacaoFila', { recorte: aguardandoRecorte })}
      podeAnterior={podeAnterior}
      podeProxima={podeProxima}
      onAnterior={irParaAnterior}
      onProxima={irParaProxima}
      onSalvar={aoClicarSalvar}
      onAprovar={pedirAprovacao}
      onDescartar={() => abrirModalMotivo('descartar')}
      onSolicitarSegundaOpiniao={() => abrirModalMotivo('segunda_opiniao')}
      salvando={salvandoRascunho}
      aprovando={aprovando}
      extra={badgeReviewsRespondidas}
    />
  ) : null
  acoesTecladoRef.current = { salvar: aoClicarSalvar, segunda: () => abrirModalMotivo('segunda_opiniao') }
  // acoes da ficha (Salvar/Aprovar/...) no fim da coluna, depois das caixas
  // 15/12/2026 (Etapa 3 lote 3): progresso das secoes + "Salvo ha N s", ao lado
  // das acoes fixas no rodape da ficha
  const salvoTexto = ultimoSalvoEm !== null
    ? (() => {
        const seg = Math.max(0, Math.round((agoraTick - ultimoSalvoEm) / 1000))
        if (seg < 60) return t('ficha.salvoHaSegundos', { s: seg })
        if (seg < 3600) return t('ficha.salvoHaMinutos', { min: Math.floor(seg / 60) })
        return seg < 172_800 ? t('ficha.salvoHaHoras', { h: Math.floor(seg / 3600) }) : t('ficha.salvoHaDias', { d: Math.floor(seg / 86_400) })
      })()
    : null
  const indicadoresFicha = (
    <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-3 *:whitespace-nowrap" data-teste="indicadores-ficha">
      <span>{t('ficha.progresso', { feitas: concluidasFicha, total: SECOES_FICHA.length })}</span>
      {fichaAtiva && guardadoRef.current !== null && guardadoRef.current !== retrato(form)
        ? <span className="text-amber-400">· {t('ficha.naoGuardado')}</span>
        : salvoTexto && <span className="text-emerald-400" title={t('ficha.rascunhoDica')}>· {salvoTexto}</span>}
      {fichaAtiva && fichaSalva && podeDesistir && STATUS_EDITAVEIS.includes(statusFicha) && (
        <button type="button" onClick={() => void desistirDoRascunho()} disabled={desistindo || aprovando || enviandoSugestao} className="underline hover:text-ink disabled:opacity-50">
          {t('desistir.botao')}
        </button>
      )}
    </span>
  )
  const acoesFicha = fichaAtiva ? (
    <BarraSuperiorCuradoria
      posicaoAtual={indiceAtual !== null && indiceAtual >= 0 ? indiceAtual + 1 : null}
      totalFila={totalPendentes}
      explicacaoFila={t('barraSuperior.explicacaoFila', { recorte: aguardandoRecorte })}
      podeAnterior={podeAnterior}
      podeProxima={podeProxima}
      onAnterior={irParaAnterior}
      onProxima={irParaProxima}
      onSalvar={aoClicarSalvar}
      onAprovar={pedirAprovacao}
      onDescartar={() => abrirModalMotivo('descartar')}
      onSolicitarSegundaOpiniao={() => abrirModalMotivo('segunda_opiniao')}
      salvando={salvandoRascunho}
      aprovando={aprovando}
      destacarAprovar={etapaAtiva === 'aprovar'}
      acaoEscolhida={acaoEscolhida}
      parte="acoes"
      extra={indicadoresFicha}
      semDescartar
      modoProfessor={ehProfessor ? {
        onEnviarCurador: () => concluirSugestao('enviar-sugestao'),
        onGuardar: () => concluirSugestao('guardar-para-mim'),
        enviando: enviandoSugestao,
      } : undefined}
    />
  ) : null

  return (
    <div className="flex h-screen flex-col bg-base">
      {avisoSugestao && (
        <p role="status" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg bg-emerald-600 px-4 py-3 text-sm text-white shadow-lg">
          {avisoSugestao}
        </p>
      )}
      {falasPerdidas > 0 && (
        <p role="alert" className="fixed bottom-4 left-4 z-50 flex max-w-sm items-start gap-3 rounded-lg bg-red-700 px-4 py-3 text-sm text-white shadow-lg">
          <span>{tVoz('falasPerdidas', { n: falasPerdidas })}</span>
          <button type="button" onClick={() => setFalasPerdidas(0)} className="shrink-0 font-semibold underline">{tVoz('entendi')}</button>
        </p>
      )}
      {ehProfessor && (
        <p className="mx-4 mt-3 rounded-lg border border-violet-400/50 bg-violet-500/10 px-3 py-2 text-xs text-ink-2" data-teste="aviso-modo-professor">
          {t('ficha.avisoModoProfessor')}
        </p>
      )}
      {/* Topbar e o cabecalho abaixo somem em tela cheia - o alvo da
          Fullscreen API e document.documentElement (o <html> inteiro),
          entao a pagina inteira fica visivel automaticamente; se o alvo
          fosse um elemento especifico (ex.: visualizadorRef), a propria
          API ja esconderia tudo fora dele "de graca" - com o <html> como
          alvo, precisa ser explicito. */}
      {/* Sem Topbar: a Curadoria e sempre "tela cheia". */}

      {/* Sem overflow-y-auto aqui de proposito: a linha de trabalho ocupa
          100% da altura disponivel - nunca sobra conteudo pra "vazar" e
          forcar rolagem da pagina inteira. */}
      <main ref={areaRolavelRef} className={`flex h-full min-h-0 flex-1 flex-col gap-3 p-4 ${empilhado ? 'max-md:overflow-y-auto' : ''}`}>
        {(
          /* Cabecalho compacto, uma linha so (o espaco vertical e das
             imagens), no mesmo padrao visual das demais telas: logo,
             titulo no estilo titulo-pagina e o atalho para o inicio. */
          // LINHA UNICA (23/11/2026, todos os tipos): titulo, Inicio, voz
          // (so o icone), Como laudar, Macros, Descartar, "Imagem X de Y",
          // Modalidade e Tela cheia - a imagem fica com o resto da altura
          // BUG-13: por cima da Estacao embutida (menus Macros e Aguardando)
          <div data-linha-titulo className="relative z-40 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 whitespace-nowrap">
            <Logo variante="icone" />
            <h1 className="titulo-pagina text-xl!">{t('titulo')}</h1>
            <BotaoInicio rotulo={t('inicio')} />
            {/* grupo ESQUERDA (navegacao, 15/12/2026 Etapa 3 lote 2): Inicio +
                posicao na fila. As SETAS de passar a imagem ficam ao lado da
                caixa da imagem (27/10/2026). */}
            {fichaAtiva && (
              <span className="whitespace-nowrap text-sm font-medium text-ink-2" title={t('barraSuperior.explicacaoFila', { recorte: aguardandoRecorte })}>
                {indiceAtual !== null && indiceAtual >= 0 ? t('barraSuperior.imagemXdeY', { atual: indiceAtual + 1, total: totalPendentes }) : '—'}
              </span>
            )}
            {/* para dizer de que imagem e de que versao se fala, num relato (RDX-282) */}
            {fichaAtiva && (
              <span className="text-[11px] text-ink-3" data-teste="identificacao">
                {[t('barraSuperior.identificacao', { ficha: String(fichaAtiva.curationId), imagem: String(fichaAtiva.orthancReferenceId) }), VERSAO_PUBLICADA].filter(Boolean).join(' · ')}
              </span>
            )}
            {fichaAtiva && criandoId !== null && (
              <span role="status" className="whitespace-nowrap text-xs text-brand-texto">{t('barraSuperior.abrindo', { numero: numeroAbrindo })}</span>
            )}
            {/* RDX-349: trocar a modalidade nao tira a pessoa da ficha que esta fazendo; a tela diz isso e oferece a 1a da escolhida */}
            {avisoDaTroca && (
              <span className="flex flex-wrap items-center gap-2 whitespace-normal text-xs text-ink-2">
                <span role="status">
                  {tModalidade('abertaDeAntes')}
                  {!podeProxima && ` ${tModalidade('semImagens', { nome: tModalidade(tipoFiltro) })}`}
                </span>
                {podeProxima && (
                  <button
                    type="button"
                    onClick={irParaProxima}
                    disabled={criandoId !== null}
                    className="rounded-full border border-brand/40 bg-brand/10 px-2.5 py-1 font-medium text-brand-300 hover:bg-brand/20 disabled:opacity-50"
                  >
                    {tModalidade('abrirPrimeira', { nome: tModalidade(tipoFiltro) })}
                  </button>
                )}
              </span>
            )}
            {erroAbrir && <p role="alert" className="text-xs text-red-400">{erroAbrir}</p>}
            {fichaAtiva && fichaVisivel && erroFila && <p role="alert" className="text-xs text-red-400">{erroFila}</p>}
            {/* grupo CENTRO (ferramentas): voz + Como laudar + Macros.
                BUG-28 (06/12/2026): com "flex-1" este grupo ficava com a sobra da
                linha (quase nada a 1150 px) e os botoes empilhavam em coluna, uns
                sobre os outros. Agora ele tem o tamanho do proprio conteudo: se
                nao couber ao lado do titulo, desce INTEIRO para a linha de baixo */}
            {topoFicha && <div data-topo-ficha className="min-w-0 max-w-full flex-[1_1_auto]">{topoFicha}</div>}
            {/* grupo DIREITA (15/12/2026, Etapa 3 lote 2): Modalidade · Corrigir ·
                Descartar · Tela cheia, agrupados e empurrados para a direita */}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {!ehProfessor && !perguntandoModalidade && totalDaFila(porTipo) > 0 && (
                <CaixaModalidade porTipo={porTipo} valor={tipoFiltro} onEscolher={escolherModalidade} />
              )}
              {/* 23/11/2026: curando uma modalidade, imagens que nao sao dela
                  vao para a certa na triagem daquela modalidade */}
              {!ehProfessor && !perguntandoModalidade && tipoFiltro && (
                <Link
                  href={`/curadoria/triagem?tipo=${encodeURIComponent(tipoFiltro)}`}
                  title={tModalidade('corrigirDica')}
                  className="whitespace-nowrap rounded-full border border-base-border px-2.5 py-1 text-xs text-ink-2 hover:border-brand hover:text-brand-300"
                >
                  <span aria-hidden="true">⇄ </span>
                  {tModalidade('corrigir')}
                </Link>
              )}
              {fichaAtiva && (
                <button
                  type="button"
                  onClick={() => abrirModalMotivo('descartar')}
                  className="rounded-full border border-red-800/60 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-950/40"
                >
                  {t('barraSuperior.descartar')}
                </button>
              )}
              {/* Atalho visivel para a tela cheia "de verdade" (sem abas e
                  barra de endereco): o navegador so deixa entrar nela com um
                  clique ou tecla da pessoa, e o "primeiro clique" automatico
                  nem sempre consegue. Some
                  assim que a tela cheia esta ativa. */}
              {!telaCheia && !janelaCheia && (
                <button
                  type="button"
                  onClick={alternarTelaCheia}
                  className="flex items-center gap-2 rounded-full border border-brand/40 bg-brand/10 px-3.5 py-1.5 text-xs font-medium text-brand-300 hover:bg-brand/20"
                >
                  <span aria-hidden="true">⛶</span> {t('foco.entrarTelaCheia')}
                </button>
              )}
            </div>
            {erroReviewsRespondidas && (
              <p className="text-xs text-red-400" role="alert">
                {erroReviewsRespondidas}
              </p>
            )}
          </div>
        )}

        {perguntandoModalidade && <PerguntaModalidade porTipo={porTipo} onEscolher={escolherModalidade} />}

        {/* AREA DE TRABALHO - barra superior + fila horizontal + visualizador
            + ficha. Nao e o elemento que vira tela cheia (o alvo e o
            <html> inteiro) - o padding condicional
            (${telaCheia ? 'p-4' : ''}) continua aqui, pra dar uma
            respiro ao redor do conteudo quando o cabecalho/Topbar somem
            e a pagina inteira fica em tela cheia. */}
        <div
          ref={visualizadorRef}
          // enquanto pergunta a modalidade, a area de trabalho (vazia) some
          className={`min-h-0 min-w-0 flex-1 flex-col ${perguntandoModalidade ? 'hidden' : 'flex'} ${empilhado ? 'max-md:flex-none' : ''}`}
        >
          {/* Tela em DUAS METADES:
              - ESQUERDA: miniaturas (5 por vez) no topo e a imagem;
              - DIREITA: barra "Imagem X de Y" (Salvar, Aprovar...) no topo e
                a ficha de curadoria ate o fim da tela.
              No modo "ampliar imagem" (ficha escondida) a barra volta para
              cima e a esquerda ocupa a largura toda. */}
          {fichaAtiva && !fichaVisivel && barraSuperior}
          {/* PANORAMICA (23/11/2026, pedido do Luciano): a imagem e larga,
              entao ocupa os 2/3 de CIMA na largura toda e a ficha fica no
              1/3 de baixo, com as secoes em colunas. Os outros tipos seguem
              lado a lado (imagem a esquerda, ficha a direita); no celular, um
              embaixo do outro (RDX-285). */}
          <div
            data-layout={layoutPanoramica ? 'imagem-em-cima' : 'lado-a-lado'}
            className={`relative flex min-h-0 flex-1 gap-3 ${layoutPanoramica ? 'flex-col' : empilhado ? 'max-md:flex-none max-md:flex-col' : ''}`}
          >
            <div
              className={`flex min-h-0 min-w-0 flex-col gap-3 ${
                layoutPanoramica ? 'flex-1' : empilhado ? 'w-1/2 flex-none max-md:h-[45dvh] max-md:w-full' : 'flex-1'
              }`}
            >
              {/* Fila horizontal - entre a barra de acoes (Salvar/Aprovar/etc)
                  e o visualizador, por pedido explicito. Sempre visivel (nao
                  so quando fichaAtiva existe) - e o mecanismo de selecionar a
                  primeira imagem em primeiro lugar (a LISTA em si e leve, so
                  texto - o que e pesado sao os fetches de preview de cada
                  miniatura, represados por permitirCarregarMiniaturas). */}
              {/* Miniaturas: so aparecem enquanto nenhuma imagem esta aberta
                  (servem para escolher a primeira). Durante a curadoria ficam
                  escondidas - a navegacao e pelas setas ←/→ da barra
                  "Imagem X de Y" e pela aprovacao, que abre a proxima. */}
              {/* 23/11/2026: enquanto pergunta a modalidade, a fila nao
                  aparece - as miniaturas so carregam com uma imagem aberta e
                  ficavam como caixas vazias ("imagens que nao carregam") */}
              {!(fichaVisivel && fichaAtiva) && !perguntandoModalidade && (
              <FilaCuradoriaHorizontal
                fila={fila}
                carregando={carregandoFila}
                erro={erroFila}
                criandoId={criandoId}
                ativoOrthancReferenceId={fichaAtiva?.orthancReferenceId}
                // So libera os fetches de preview das miniaturas depois que a
                // imagem principal E o painel de marcacao terminam de
                // carregar de verdade - ver imagemPrincipalPronta acima. O
                // `!!fichaAtiva` continua aqui porque imagemPrincipalPronta
                // sozinho comeca TRUE antes de qualquer ficha existir (nenhum
                // dos dois sinais tem nada pendente pra esperar ainda) - sem
                // essa parte, as miniaturas ficariam livres pra carregar antes
                // ate da 1a imagem abrir automaticamente. So usar `!!fichaAtiva`
                // sozinho (como antes) tambem nao bastava: isso so mede se a
                // FICHA (metadado) chegou, nao se as IMAGENS ja carregaram - e
                // como fichaAtiva fica true pra sempre a partir da 1a imagem, a
                // fila so ficava protegida nessa primeira vez; a partir da 2a
                // imagem (Proxima/Anterior/clique na fila) ela nunca mais era
                // travada de novo.
                // sem ficha, so quando uma abertura falhou: a pessoa vai escolher pela miniatura
                permitirCarregarMiniaturas={fichaAtiva ? imagemPrincipalPronta : !!erroAbrir}
                onSelecionar={(imagem) => abrirImagem(imagem)}
              />
              )}

              {/* Imagem sem o cabecalho de botoes por cima;
                  "Abrir marcação": a imagem para marcacao ocupa o mesmo quadro.
                  O MarcadorAchado fica sempre montado (escondido) para a
                  imagem de marcacao ir carregando junto com a principal. */}
              <div className={`relative flex min-h-0 min-w-0 flex-1 gap-3 ${fichaAtiva && fichaVisivel ? 'px-9' : ''}`}>
              {/* SETAS DE PASSAR A IMAGEM (27/10/2026): fora da caixa da
                  imagem, bem junto dela - ← na esquerda e → na direita */}
              {fichaAtiva && fichaVisivel && (
                <>
                  <SetaImagem lado="esquerda" onClick={irParaAnterior} desativada={!podeAnterior} rotulo={t('barraSuperior.imagemAnterior')} />
                  <SetaImagem lado="direita" onClick={irParaProxima} desativada={!podeProxima} rotulo={t('barraSuperior.proximaImagem')} />
                </>
              )}
              <div
                className={`flex min-h-0 min-w-0 ${
                  // marcacao aberta: o visualizador fica INVISIVEL por baixo
                  // (continua montado - nao recarrega) e a imagem de
                  // marcacao ocupa exatamente o mesmo quadro. Atencao: nao
                  // juntar "relative" com "absolute" na mesma classe - no
                  // CSS do Tailwind "relative" vence e o quadro invisivel
                  // continuava ocupando espaco (faixa vazia a esquerda).
                  marcacaoGrande ? 'pointer-events-none absolute inset-0 opacity-0' : 'relative flex-1'
                }`}
              >
                {estudoTomografia && fichaAtiva ? (
                  <div data-testid="estacao-curadoria" className="relative flex min-h-0 min-w-0 flex-1">
                    <EstacaoTrabalho
                      key={`${fichaAtiva.curationId}-${estudoTomografia}`}
                      embutida
                      estudo={estudoTomografia}
                      serieInicial={viewerInfo?.series_instance_uid ?? null}
                      curationId={fichaAtiva.curationId}
                      orthancReferenceId={fichaAtiva.orthancReferenceId}
                      podePublicar={!ehProfessor}
                      podeGerarSerie={!ehProfessor}
                      onVoltar={() => undefined}
                    />
                  </div>
                ) : (
                <PainelVisualizador
                  key={versaoImagem}
                  fichaAtiva={!!fichaAtiva}
                  carregandoViewer={carregandoViewer}
                  viewerInfo={viewerInfo}
                  telaCheia={telaCheia}
                  onAlternarTelaCheia={alternarTelaCheia}
                  modoAjustado={modoAjustado}
                  onAlternarAjustar={() => setModoAjustado((v) => !v)}
                  statusFicha={statusFicha}
                  segundaOpiniaoReview={segundaOpiniaoReview}
                  form={form}
                  onChange={setForm}
                  onImagemResolvida={() => setVisorResolvido(true)}
                  miniatura={marcacaoGrande}
                  marcacaoAtiva={marcacaoAberta}
                  onAlternarMarcacao={modoSemMarcacao ? undefined : alternarMarcacao}
                  dadosNaColuna
                  semCabecalho={fichaVisivel}
                  nativoRef={nativoRef}
                  chaveImagem={fichaAtiva?.orthancReferenceId}
                  giroGravado={giroDaImagem}
                />
                )}
                {/* roda de giro: pequena, no canto de baixo a direita da imagem */}
                {fichaAtiva && !marcacaoGrande && !estudoTomografia && (
                  <div className="pointer-events-none absolute bottom-10 right-16 z-20">
                    <ControleOrientacao
                      key={fichaAtiva.orthancReferenceId}
                      orthancReferenceId={fichaAtiva.orthancReferenceId}
                      dentes={form.dentes}
                      tipoRadiografia={form.tipo_radiografia || null}
                      giroAtual={viewerInfo?.giro_graus ?? null}
                      onGirarNaTela={girarNaTela}
                      onGirou={aoGirarImagem}
                      naFila={giroNaFila}
                      acoesRef={giroRef}
                    />
                  </div>
                )}
              </div>

              {fichaAtiva && (
                <section
                  className={
                    marcacaoGrande && telaCheiaAtiva
                      ? 'fixed inset-0 z-[70] flex flex-col overflow-hidden bg-base p-3'
                      : marcacaoGrande
                        ? 'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-brand/60 bg-base-surface p-3'
                        : 'hidden'
                  }
                >
                  {/* tomografia (23/11/2026, "opcao 1"): marca no corte do plano;
                      a pintura e das radiografias */}
                  {textoNaImagem.cortes > 1 ? (
                    <div className="min-h-0 flex-1">
                      <MarcadorTomografia
                        key={`${fichaAtiva.curationId}-${versaoMarcador}`}
                        orthancReferenceId={fichaAtiva.orthancReferenceId}
                        marcacoes={form.marcacoes}
                        onMarcar={(marcacoes) => {
                          const ids = new Set(marcacoes.map((m) => m.id))
                          const achados = form.achados
                            .map((a) => ({ ...a, marcacoes: a.marcacoes.filter((id) => ids.has(id)) }))
                            .filter((a, i) => a.marcacoes.length > 0 || form.achados[i].marcacoes.length === 0)
                          setForm(comAchados({ ...form, marcacoes }, achados))
                        }}
                        onCarregou={() => setMarcadorPronto(true)}
                        medidas={form.medidas ?? []}
                        onMedir={(medidas) => setForm({ ...form, medidas })}
                        curationId={fichaAtiva.curationId}
                        dentesFicha={form.dentes}
                      />
                    </div>
                  ) : (
                  <>
                  <div className="mb-2 flex shrink-0 items-center gap-1.5" role="tablist">
                    {(['formas', 'pintura'] as const).map((aba) => (
                      <button
                        key={aba}
                        type="button"
                        role="tab"
                        aria-selected={abaMarcacao === aba}
                        onClick={() => setAbaMarcacao(aba)}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          abaMarcacao === aba
                            ? 'border-brand bg-brand/15 text-brand-700 dark:border-brand-300 dark:text-brand-50'
                            : 'border-base-border text-slate-600 hover:border-brand dark:text-slate-300'
                        }`}
                      >
                        {aba === 'formas' ? tSegmentacao('abaFormas') : `🖌 ${tSegmentacao('abaPintura')}`}
                      </button>
                    ))}
                    {abaMarcacao === 'pintura' && (
                      <button
                        type="button"
                        onClick={() => setPinturaTelaCheia((v) => !v)}
                        aria-pressed={telaCheiaAtiva}
                        title={telaCheiaAtiva ? tSegmentacao('sairTelaCheiaDica') : tSegmentacao('telaCheiaDica')}
                        className="ml-auto rounded-full border border-brand/60 bg-brand/10 px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand/20 dark:text-brand-50"
                      >
                        {telaCheiaAtiva ? `✕ ${tSegmentacao('sairTelaCheia')}` : `⛶ ${tSegmentacao('telaCheia')}`}
                      </button>
                    )}
                  </div>
                  {abaMarcacao === 'pintura' && (
                    <div className="min-h-0 flex-1">
                      <PintorSegmentacao
                        key={`${fichaAtiva.curationId}-${versaoImagem}-${versaoMarcador}`}
                        curationId={fichaAtiva.curationId}
                        orthancReferenceId={fichaAtiva.orthancReferenceId}
                        dentesFicha={form.dentes}
                      />
                    </div>
                  )}
                  {/* as formas ficam sempre montadas (escondidas na aba Pintura) */}
                  <div className={abaMarcacao === 'pintura' ? 'hidden' : 'min-h-0 flex-1'}>
                    <MarcadorAchado
                      // com a ficha: a pilha do Desfazer passava para a imagem seguinte e gravava nela as marcacoes desta
                      key={`${fichaAtiva.curationId}-${versaoImagem}-${versaoMarcador}`}
                      orthancReferenceId={fichaAtiva.orthancReferenceId}
                      marcacoes={form.marcacoes}
                      semAchado
                      onMarcar={(marcacoes) => {
                        // marcacao apagada: o achado ligado a ela sai junto
                        const ids = new Set(marcacoes.map((m) => m.id))
                        const achados = form.achados
                          .map((a) => ({ ...a, marcacoes: a.marcacoes.filter((id) => ids.has(id)) }))
                          .filter((a, i) => a.marcacoes.length > 0 || form.achados[i].marcacoes.length === 0)
                        setForm(comAchados({ ...form, marcacoes }, achados))
                      }}
                      onCarregou={() => setMarcadorPronto(true)}
                    />
                  </div>
                  </>
                  )}
                </section>
              )}
            </div>
            </div>

            {fichaVisivel && fichaAtiva && (
              <aside className={`flex min-h-0 min-w-0 flex-col gap-2 ${layoutPanoramica ? 'h-[15rem] shrink-0' : 'flex-1 max-md:h-[90dvh] max-md:flex-none'}`}>
                {/* P7 (13/12/2026): escolha do modo de curadoria */}
                <div role="group" aria-label={t('ficha.modo.titulo')} className="flex shrink-0 gap-1 rounded-xl border border-base-border bg-base-surface p-1 text-xs">
                  {(['completa', 'metadados'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => void trocarModo(m)}
                      aria-pressed={modo === m}
                      className={`flex-1 rounded-lg px-2 py-1 transition ${modo === m ? 'bg-brand/15 text-brand-texto' : 'text-slate-300 hover:bg-white/5'}`}
                    >
                      {t(`ficha.modo.${m}`)}
                    </button>
                  ))}
                </div>
                <div className="flex min-h-0 flex-1">
                <ColunaFichaCuradoria
                  modo={modo}
                  horizontal={layoutPanoramica}
                  podeCriarTermo={!ehProfessor}
                  form={form}
                  onChange={setForm}
                  statusFicha={statusFicha}
                  curationId={fichaAtiva.curationId}
                  erro={erroFormulario}
                  rascunhoSalvo={rascunhoSalvo}
                  etapaAtiva={etapaAtiva}
                  onEtapa={setEtapaAtiva}
                  marcacaoAberta={marcacaoAberta}
                  onAlternarMarcacao={alternarMarcacao}
                  teclasAtivas={teclasLivres}
                  destaques={destaques}
                  revisadas={revisadas}
                  onNadaRegistrar={nadaARegistrar}
                  acoesFinais={acoesFicha}
                />
                </div>
              </aside>
            )}
          </div>
        </div>
      </main>

      {pedeCiencia && fichaAtiva && (
        <AvisoTextoNaImagem key={fichaAtiva.curationId} {...textoNaImagem} onCiente={() => setCienteDe(fichaAtiva.curationId)} />
      )}
      {quadroConfirmacao}
      {/* no primeiro uso ele abre sozinho: espera a ciencia, que vem antes de tudo */}
      <GuiaLaudo aberto={guiaAberto && !pedeCiencia} onFechar={() => setGuiaAberto(false)} />

      {/* CONFERENCIA ANTES DE APROVAR: bloqueios impedem; avisos deixam
          aprovar "mesmo assim" (decisao do curador, que fica registrada
          normalmente na aprovacao). */}
      {conferenciaAberta && (
        <div className="fixed inset-0 z-70 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="titulo-conferencia">
          <div className="w-full max-w-lg rounded-2xl border border-base-border bg-base-surface p-5 shadow-2xl">
            <h2 id="titulo-conferencia" className="text-base font-bold text-ink">{t('conferencia.tituloModal')}</h2>
            <p className="mb-3 mt-1 text-sm text-slate-400">
              {conferencia.some((c) => c.nivel === 'bloqueio') ? t('conferencia.textoBloqueio') : t('conferencia.textoAviso')}
            </p>
            <ListaConferencia
              itens={conferencia}
              onIr={(secao) => {
                setConferenciaAberta(false)
                setModoAjustado(false)
                irParaSecao(secao)
              }}
            />
            <div className="mt-4 flex justify-end gap-2">
              {/* foco inicial: com so AVISOS, "Aprovar mesmo assim" (o curador
                  le os avisos e confirma com outro Enter); com BLOQUEIO,
                  "Voltar" */}
              <button
                type="button"
                autoFocus={conferencia.some((c) => c.nivel === 'bloqueio')}
                onClick={() => setConferenciaAberta(false)}
                className="rounded-lg border border-base-border px-4 py-2 text-sm text-slate-200 hover:border-brand"
              >
                {t('conferencia.voltar')}
              </button>
              <button
                type="button"
                autoFocus={!conferencia.some((c) => c.nivel === 'bloqueio')}
                disabled={conferencia.some((c) => c.nivel === 'bloqueio') || aprovando}
                onClick={() => {
                  setConferenciaAberta(false)
                  void aprovar()
                }}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {t('conferencia.aprovarMesmoAssim')}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalMotivo && (
        <ModalMotivo
          tipo={modalMotivo}
          motivoTexto={motivoTexto}
          onMotivoChange={setMotivoTexto}
          erro={erroMotivo}
          enviando={enviandoMotivo}
          onCancelar={() => setModalMotivo(null)}
          onConfirmar={confirmarMotivo}
        />
      )}

      {/* Descarte da decisao final (segunda opiniao) - mesmo ModalMotivo,
          tipo "descartar" (mesma justificativa obrigatoria de /discard),
          so que confirma chamando apply-review-decision numa ficha que
          pode nao ser a fichaAtiva em edicao. */}
      {descarteFinalAlvo && (
        <ModalMotivo
          tipo="descartar"
          motivoTexto={motivoDescarteFinal}
          onMotivoChange={setMotivoDescarteFinal}
          erro={erroDescarteFinal}
          enviando={enviandoDescarteFinal}
          onCancelar={() => setDescarteFinalAlvo(null)}
          onConfirmar={confirmarDescarteFinal}
        />
      )}
    </div>
  )
}

/** seta moderna (chevron em circulo) para passar a imagem, ao lado da caixa da imagem */
function SetaImagem({
  lado,
  onClick,
  desativada,
  rotulo,
}: {
  lado: 'esquerda' | 'direita'
  onClick: () => void
  desativada: boolean
  rotulo: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={desativada}
      aria-label={rotulo}
      title={rotulo}
      className={`absolute top-1/2 z-30 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-brand/50 bg-base-surface/90 text-brand-700 shadow-md backdrop-blur-sm transition hover:scale-110 hover:border-brand hover:bg-brand/15 hover:shadow-[0_0_14px_rgb(var(--rgb-brand)/0.45)] disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:scale-100 dark:text-brand-300 ${
        lado === 'esquerda' ? 'left-0' : 'right-0'
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={lado === 'esquerda' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
      </svg>
    </button>
  )
}
