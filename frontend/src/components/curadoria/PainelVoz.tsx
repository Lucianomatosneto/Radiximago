'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as TeclaReact, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { FormularioFicha } from './FichaCuradoriaForm'
import {
  escolherSugestaoPorVoz,
  interpretar,
  itemResolvidoPelaFala,
  type Alteracao,
  type CampoVoz,
  type MacroVoz,
  type NaoReconhecido,
  type Sugestao,
  type TermoVoz,
} from '../../lib/vozCuradoria'
import { ETAPAS_FICHA, SECAO_DA_ETAPA, etapaVizinha, type EtapaFicha, type SecaoFicha } from '../../lib/secoesCuradoria'
import { EscutaContinua } from '../../lib/escutaContinua'
import { aparaFim } from '../../lib/texto'
import { janelaPorCima } from '../../lib/digitando'
import { girarMarcacoes, type Giro } from '../../lib/orientacao'

// CURADORIA POR VOZ (na linha do titulo da Curadoria, tambem com a imagem ampliada).
//
// Fluxo: microfone (espaco, clique ou Alt+V) -> audio vai ao backend
// (/voz/transcrever) -> Whisper LOCAL (o audio nao sai da maquina e nao e
// guardado) -> texto -> regras de lib/vozCuradoria.ts -> ficha salva como
// RASCUNHO (aprovar continua manual). Auditoria: "preenchimento_por_voz".
//
// Comportamento inspirado nos sistemas de laudo por voz profissionais
// (PowerScribe, Fluency):
// - o que foi reconhecido COM CERTEZA vai direto ao campo, e a secao da
//   coluna pisca em destaque (onDestacar) - nao ha lista "a conferir";
// - o que foi reconhecido por SEMELHANCA (provavel erro de transcricao)
//   NAO entra sozinho: aparece em "Dúvidas" com "Você quis dizer…?", e o
//   curador confirma com um clique; marcando "Lembrar", a frase ouvida e
//   ensinada ao sistema (POST /voz/frases) e da proxima vez e reconhecida;
// - "macro <nome>" aplica uma frase pronta da equipe;
// - a secao em destaque e o destino da fala sem palavra-guia.

const API = process.env.NEXT_PUBLIC_API_URL
/** a partir daqui a tela diz que esta demorando mais que o normal */
const ESPERA_LONGA_S = 15
/** a internet corta o pedido perto de 100 s: desiste antes, com um aviso claro */
const LIMITE_TRANSCREVER_MS = 90_000
/** fala entendida depois disto, com o microfone ja reaberto, pergunta antes de entrar */
const FALA_ATRASADA_MS = 10_000

/** `atrasada`: fala de antes de o microfone ser fechado, entendida so depois de ele reabrir; `etapa`: o item aceso quando ela foi dita */
type Duvida = NaoReconhecido & { id: number; lembrar: boolean; atrasada?: boolean; etapa?: EtapaFicha }
type Preenchido = Alteracao & { id: number }

function ensinavel(s: Sugestao): boolean {
  return s.destino?.tipo === 'alteracao' || s.destino?.tipo === 'termo'
}

export default function PainelVoz({
  fichaId,
  form,
  onAplicar,
  onSalvar,
  etapaAtiva,
  onEtapa,
  onDestacar,
  macros = [],
  frasesAprendidas = [],
  onAprendeu,
  onDuvidas,
  onNadaRegistrar,
  aoLado,
  semVoz = false,
  emEspera = false,
  giroDaImagem = 0,
  onFalasPerdidas,
}: {
  fichaId: number
  /** soma dos giros gravados nesta tela: "Desfazer" leva as marcacoes antigas para a posicao atual (RDX-272) */
  giroDaImagem?: number
  /** professor (etapa C-2): o ditado por voz e so da curadoria; nao consulta o servico */
  semVoz?: boolean
  /** ha um aviso a responder antes da ficha: o microfone fecha, e reabre sozinho depois */
  emEspera?: boolean
  /** o painel saiu da tela com falas por entender: elas nao entram em ficha nenhuma, e a tela avisa quantas eram (RDX-281) */
  onFalasPerdidas?: (quantas: number) => void
  form: FormularioFicha
  /** aplica o novo formulario e salva como rascunho (origem: voz) */
  onAplicar: (novo: FormularioFicha) => void
  onSalvar: () => void
  /** item no holofote: destino da fala sem palavra-guia. O holofote NAO
   * muda sozinho depois de preencher - so com Tab/↓ ou "próximo campo". */
  etapaAtiva?: EtapaFicha
  /** "próximo campo" / "campo anterior" falados */
  onEtapa?: (etapa: EtapaFicha) => void
  /** faz piscar as secoes que acabaram de receber dados */
  onDestacar?: (campos: CampoVoz[]) => void
  macros?: MacroVoz[]
  frasesAprendidas?: { frase: string; alteracao: string }[]
  /** chamado depois de ensinar uma frase (recarregar vocabulario/frases) */
  onAprendeu?: () => void
  /** informa quantas duvidas estao pendentes (conferencia antes de aprovar) */
  onDuvidas?: (quantidade: number) => void
  /** fala "nada a registrar": marca a secao em destaque como revisada */
  onNadaRegistrar?: (secao?: SecaoFicha) => void
  /** botoes ao lado do microfone (Como laudar, Macros) */
  aoLado?: ReactNode
}) {
  const t = useTranslations('Voz')
  const tEtapas = useTranslations('Curadoria.etapas')
  const [disponivel, setDisponivel] = useState<boolean | null>(null)
  const [erro, setErro] = useState('')
  // uma fala NAO foi usada: fica na tela ate a pessoa ler e fechar (a fala seguinte apagava o aviso, RDX-279)
  const [perdidas, setPerdidas] = useState<{ texto: string; n: number }[]>([])
  const setPerdida = useCallback((texto: string) => setPerdidas((antes) => (antes.some((p) => p.texto === texto) ? antes.map((p) => (p.texto === texto ? { ...p, n: p.n + 1 } : p)) : [...antes, { texto, n: 1 }])), [])
  // login expirou: aviso com link para entrar de novo em outra aba
  const [sessaoExpirada, setSessaoExpirada] = useState(false)
  const [aviso, setAviso] = useState('')
  // o reconhecimento devolveu um trecho sem palavras (ruido, respiracao,
  // fala muito baixa ou cortada) - aviso discreto, some na proxima fala
  const [avisoVazio, setAvisoVazio] = useState(false)
  const [preenchidos, setPreenchidos] = useState<Preenchido[]>([])
  const [duvidas, setDuvidas] = useState<Duvida[]>([])
  const duvidasRef = useRef<Duvida[]>([])
  duvidasRef.current = duvidas
  const [podeDesfazer, setPodeDesfazer] = useState(false)
  const [ajuda, setAjuda] = useState(false)
  const botaoAjudaRef = useRef<HTMLButtonElement>(null)
  const [vocabulario, setVocabulario] = useState<TermoVoz[]>([])

  // Ficha mais atual para a voz. IMPORTANTE: tambem e atualizada NA HORA em
  // aplicar()/desfazer() (nao so quando a tela redesenha). Na escuta
  // continua varias falas podem ser aplicadas em sequencia antes de a tela
  // redesenhar (ex.: a 1a transcricao demora e as seguintes chegam juntas);
  // sem isso, cada fala partia da ficha ANTIGA e apagava o que a fala
  // anterior tinha preenchido (anonimizacao, sexo, dentes "sumiam").
  const formRef = useRef(form)
  const formAplicadoRef = useRef<FormularioFicha | null>(null)
  if (formAplicadoRef.current && formAplicadoRef.current !== form) {
    // a tela ja recebeu o que a voz aplicou (ou o curador mudou algo a mao)
    formAplicadoRef.current = null
  }
  if (!formAplicadoRef.current) formRef.current = form
  // valores atuais para o processamento que termina depois da gravacao
  const opcoesRef = useRef({ etapaAtiva, macros, frasesAprendidas, vocabulario })
  opcoesRef.current = { etapaAtiva, macros, frasesAprendidas, vocabulario }
  const contadorRef = useRef(0)

  const carregarVocabulario = useCallback(() => {
    fetch(`${API}/vocabulario`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.termos && setVocabulario(d.termos))
      .catch(() => {})
  }, [])

  // servico de voz no ar? + vocabulario controlado
  useEffect(() => {
    if (semVoz) {
      setDisponivel(false)
    } else {
      fetch(`${API}/voz/saude`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : { disponivel: false }))
        .then((d) => setDisponivel(Boolean(d.disponivel)))
        .catch(() => setDisponivel(false))
    }
    carregarVocabulario()
  }, [carregarVocabulario, semVoz])

  useEffect(() => {
    onDuvidas?.(duvidas.length)
  }, [duvidas.length, onDuvidas])

  // RDX-281: as falas ainda por entender quando o painel sai da tela. O painel desmontado guarda a ficha de
  // quando saiu, e aplicar dali gravava essa ficha inteira na que estivesse aberta
  const desmontadoRef = useRef(false)
  const pendentesRef = useRef(0)
  const onFalasPerdidasRef = useRef(onFalasPerdidas)
  onFalasPerdidasRef.current = onFalasPerdidas
  const falasSemResposta = () => duvidasRef.current.filter((d) => d.atrasada).length
  useEffect(() => {
    desmontadoRef.current = false
    return () => {
      desmontadoRef.current = true
      const perdidas = pendentesRef.current + falasSemResposta()
      if (perdidas) onFalasPerdidasRef.current?.(perdidas)
    }
  }, [])

  const etapaRef = useRef<EtapaFicha | undefined>(etapaAtiva)
  const etapaAtivaRef = useRef(etapaAtiva)
  etapaAtivaRef.current = etapaAtiva
  // outra ficha: recomeca
  useEffect(() => {
    etapaRef.current = etapaAtivaRef.current // no instante da troca, a tela pode ter recusado um "proximo campo" falado
    setPreenchidos([])
    // pergunta sem resposta sobre uma fala da imagem que saiu: avisa, em vez de so sumir (RDX-281)
    const semResposta = falasSemResposta()
    if (semResposta) onFalasPerdidasRef.current?.(semResposta)
    duvidasRef.current = []
    setDuvidas([])
    historicoRef.current = []
    setPodeDesfazer(false)
    setErro('')
  }, [fichaId])

  // historico para "desfazer" (ate 20 passos) - em ref para nao repetir
  // efeitos colaterais quando o React reexecuta atualizacoes de estado
  const historicoRef = useRef<{ form: FormularioFicha; giro: number; ate: number }[]>([])
  const giroRef = useRef(giroDaImagem)
  giroRef.current = giroDaImagem
  const aplicar = useCallback(
    (novo: FormularioFicha, campos: CampoVoz[]) => {
      historicoRef.current = [...historicoRef.current.slice(-19), { form: formRef.current, giro: giroRef.current, ate: contadorRef.current }]
      setPodeDesfazer(true)
      formRef.current = novo
      formAplicadoRef.current = novo
      onAplicar(novo)
      if (campos.length) onDestacar?.(campos)
    },
    [onAplicar, onDestacar]
  )

  const desfazer = useCallback(() => {
    const h = historicoRef.current
    if (!h.length) return
    const { form: guardado, giro, ate } = h[h.length - 1]
    const graus = (((giroRef.current - giro) % 360) + 360) % 360
    const anterior = graus ? { ...guardado, marcacoes: girarMarcacoes(guardado.marcacoes, graus as Giro) } : guardado
    historicoRef.current = h.slice(0, -1)
    setPodeDesfazer(historicoRef.current.length > 0)
    formRef.current = anterior
    formAplicadoRef.current = anterior
    onAplicar(anterior)
    setPreenchidos((p) => p.filter((x) => x.id <= ate)) // a lista mostra so o que continua na ficha
    setAviso(t('desfeito'))
  }, [onAplicar, t])

  // item no holofote usado para interpretar a proxima fala. E atualizado NA
  // HORA quando o holofote anda (sem esperar a tela redesenhar): com o
  // curador falando rapido, a fala seguinte ja vai para o item certo.
  const ultimoItemRef = useRef<EtapaFicha | undefined>(undefined)
  useEffect(() => {
    etapaRef.current = etapaAtiva
    if (etapaAtiva !== 'aprovar') ultimoItemRef.current = etapaAtiva
  }, [etapaAtiva])
  function irPara(etapa: EtapaFicha) {
    etapaRef.current = etapa
    onEtapa?.(etapa)
  }

  /** `usada`: fala atrasada, usada por um clique. Vale o item de quando foi dita, ou o aceso agora; o destaque nao anda */
  function processarTexto(texto: string, usada?: { etapa?: EtapaFicha }) {
    setErro('') // um erro de antes escondia o que esta fala preencheu
    setAviso('')
    setAvisoVazio(false)
    const o = opcoesRef.current
    const etapa = usada?.etapa ?? etapaRef.current
    // no passo "Aprovar" o microfone esta fechado: a sobra de fala vira pergunta em aoTrecho (RDX-281)
    if (etapa === 'aprovar') return
    // havia uma duvida com opcoes na tela (ex.: "cárie" -> esmalte? dentina?):
    // a fala pode ESCOLHER a opcao ("dentina", "dois") sem clicar
    const pendente = duvidasRef.current[duvidasRef.current.length - 1]
    // menos na duvida de dente: "36" ou "um" pode ser a idade ou outro item, e o dente entraria errado (RDX-260).
    // Ali vale o botao, ou falar de novo "dente 36". Na de qualidade tambem: a fala seguinte e do item aceso (RDX-282)
    if (!usada && pendente?.sugestoes.length && !['dentes', 'qualidade_tecnica'].includes(pendente.sugestoes[0].campo ?? '')) {
      const escolha = escolherSugestaoPorVoz(texto, pendente.sugestoes.map((s) => s.rotulo))
      if (escolha !== null) {
        void aceitarSugestao(pendente, pendente.sugestoes[escolha])
        // escuta continua: achados todos ligados -> o holofote anda sozinho
        if (etapa === 'achados' && onEtapa) {
          const f = formRef.current
          const ligadas = new Set((f.achados ?? []).flatMap((a) => a.marcacoes))
          if (f.marcacoes.length && f.marcacoes.every((m) => ligadas.has(m.id))) irPara(etapaVizinha(etapa, 1))
        }
        return
      }
    }
    const r = interpretar(texto, formRef.current, o.vocabulario, {
      secaoAtiva: etapa ? SECAO_DA_ETAPA[etapa] : undefined,
      etapa,
      macros: o.macros,
      frasesAprendidas: o.frasesAprendidas,
    })
    if (r.alteracoes.length) {
      // retorno curto do que foi entendido (linha abaixo do microfone)
      setAviso(`“${aparaFim(texto, '.!?')}” → ${r.alteracoes.map((a) => a.descricao).join(' · ')}`)
      aplicar({ ...formRef.current, ...r.ficha }, r.alteracoes.map((a) => a.campo))
      setPreenchidos((p) => [...r.alteracoes.map((a) => ({ ...a, id: ++contadorRef.current })).reverse(), ...p].slice(0, 30))
    }
    if (r.naoReconhecidos.length) {
      const novas = r.naoReconhecidos.map((x) => ({ ...x, id: ++contadorRef.current, lembrar: !!x.parecido && x.sugestoes.some(ensinavel) }))
      // ref atualizada na hora: a fala seguinte ja pode responder a duvida
      duvidasRef.current = [...duvidasRef.current, ...novas]
      setDuvidas((d) => [...d, ...novas])
    }
    // "dentino 36" na lista e a pessoa repetiu "dente 36": a duvida esta respondida (RDX-267)
    const falados = r.alteracoes.flatMap((a) => a.dentes ?? [])
    const disseQualidade = r.alteracoes.some((a) => a.campo === 'qualidade_tecnica')
    if (falados.length || disseQualidade) {
      const respondida = (d: Duvida) => (disseQualidade && d.sugestoes[0]?.campo === 'qualidade_tecnica') || !!d.dentes?.some((x) => falados.includes(x)) && d.dentes.every((x) => formRef.current.dentes.includes(x))
      duvidasRef.current = duvidasRef.current.filter((d) => !respondida(d))
      setDuvidas(duvidasRef.current)
    }
    let navegou = false
    for (const c of r.comandos) {
      if (c === 'salvar') onSalvar()
      if (c === 'desfazer') desfazer()
      if (c === 'nada_a_registrar') onNadaRegistrar?.(etapa ? SECAO_DA_ETAPA[etapa] : undefined)
      if ((c === 'proxima_secao' || c === 'secao_anterior') && onEtapa && etapa) {
        irPara(etapaVizinha(etapaRef.current ?? etapa, c === 'proxima_secao' ? 1 : -1))
        navegou = true
      }
    }
    // escuta continua: item resolvido -> o holofote passa ao proximo sozinho
    if (!usada && !navegou && etapa && onEtapa && etapa !== ETAPAS_FICHA[ETAPAS_FICHA.length - 1] && itemResolvidoPelaFala(etapa, r)) {
      irPara(etapaVizinha(etapa, 1))
    }
    // mostra O QUE foi ouvido quando nada foi entendido (ajuda a perceber
    // ruido, fala cortada ou palavra trocada pelo reconhecimento)
    if (!r.alteracoes.length && !r.naoReconhecidos.length && !r.comandos.length) setErro(r.dica ? t('digaAnonimizacao') : t('naoEntendi', { texto: texto.trim() }))
  }

  /** manda o audio ao Whisper local e devolve o texto (ou null) */
  async function transcrever(blob: Blob, etapaDica?: string): Promise<string | null> {
    try {
      const dados = new FormData()
      dados.append('arquivo', blob, blob.type.includes('mp4') ? 'trecho.mp4' : 'trecho.webm')
      dados.append('rapido', '1')
      // item esperado: o servidor manda ao Whisper so as palavras daquele
      // item como dica (reconhecimento bem mais certeiro em falas curtas)
      if (etapaDica) dados.append('etapa', etapaDica)
      const r = await fetch(`${API}/voz/transcrever`, { method: 'POST', credentials: 'include', body: dados, signal: AbortSignal.timeout?.(LIMITE_TRANSCREVER_MS) })
      if (r.status === 401) {
        // sessao expirou (muito tempo parado ou limite de horas desde o
        // login): pausa o microfone e explica - entrar de novo em OUTRA aba
        // mantem tudo o que ja foi preenchido nesta ficha
        setSessaoExpirada(true)
        setPausaManual(true)
        return null
      }
      if (!r.ok) {
        let detalhe = t('erroTranscrever')
        try {
          const j = await r.json()
          if (typeof j?.detail === 'string') detalhe = j.detail
        } catch {
          // sem corpo legivel
        }
        setPerdida(r.status === 429 ? t('erroMuitos') : detalhe)
        return null
      }
      setSessaoExpirada(false)
      const j = await r.json()
      // '' = o reconhecimento nao achou palavras; null = erro
      return (j.texto ?? '').trim()
    } catch (causa) {
      setPerdida(t((causa as Error)?.name === 'TimeoutError' ? 'demorouDemais' : 'erroTranscrever'))
      return null
    }
  }

  const esperaDesdeRef = useRef(0) // quando comecou a transcricao de agora

  // ---------------------------------------------------- escuta continua
  // O microfone abre no inicio da curadoria e fica aberto; cada fala (separada por uma pausa curta) preenche o
  // item do holofote, que passa sozinho ao proximo (lib/escutaContinua.ts e itemResolvidoPelaFala).
  // Um trecho de cada vez, na ordem em que foram falados, para o holofote
  // andar na sequencia certa: "anonimização confirmada" -> "pan" -> "35" -> "f"... O servico de voz
  // ja atende um por vez: mandar todos juntos so fazia cada pedido esperar a
  // fila la dentro, ate a internet cortar (RDX-279, v220: 125 s).
  const [escutando, setEscutando] = useState(false)
  const [falando, setFalando] = useState(false)
  const [naFila, setNaFila] = useState(0)
  const escutaRef = useRef<EscutaContinua | null>(null)
  const filaRef = useRef<Promise<void>>(Promise.resolve())
  const fichaIdRef = useRef(fichaId)
  fichaIdRef.current = fichaId
  const processarRef = useRef(processarTexto)
  processarRef.current = processarTexto
  const transcreverRef = useRef(transcrever)
  transcreverRef.current = transcrever

  const textoOutraImagemRef = useRef('')
  textoOutraImagemRef.current = t('falaDeOutraImagem')
  const aberturasRef = useRef(0) // quantas vezes o microfone foi reaberto
  const fechadoRef = useRef(false)
  const aoTrecho = useCallback((audio: Blob) => {
    const ficha = fichaIdRef.current
    const abertura = aberturasRef.current
    const falada = Date.now()
    if (desmontadoRef.current) return
    // "Aprovar" nao recebe fala: vale o item de antes dele
    const aceso = etapaRef.current === 'aprovar' ? ultimoItemRef.current : etapaRef.current
    // com outra fala na fila, o destaque ainda vai andar: nao da para saber a que item esta se refere (RDX-283)
    const etapa = pendentesRef.current ? undefined : aceso
    pendentesRef.current += 1
    setNaFila((n) => n + 1)
    filaRef.current = filaRef.current.then(async () => {
      try {
        if (desmontadoRef.current) return
        // a pessoa ja esta em outra imagem: nem ocupa o servico de voz
        if (ficha !== fichaIdRef.current) return setPerdida(textoOutraImagemRef.current)
        esperaDesdeRef.current = Date.now()
        // dica para o Whisper: o item em destaque, certo porque as falas anteriores ja foram aplicadas
        const t = await transcreverRef.current(audio, etapaRef.current === 'aprovar' ? aceso : etapaRef.current)
        if (desmontadoRef.current) return
        // imagem trocada enquanto transcrevia: a fala era da imagem anterior
        if (t && ficha !== fichaIdRef.current) setPerdida(textoOutraImagemRef.current)
        // atrasada, ou entendida so com "Aprovar" aceso: antes de usar, pergunta
        else if (t && (etapaRef.current === 'aprovar' || (abertura !== aberturasRef.current && Date.now() - falada > FALA_ATRASADA_MS))) {
          const nova: Duvida = { texto: t, sugestoes: [], id: ++contadorRef.current, lembrar: false, atrasada: true, etapa }
          duvidasRef.current = [...duvidasRef.current, nova]
          setDuvidas((d) => [...d, nova])
        } else if (t) processarRef.current(t)
        else if (t === '' && ficha === fichaIdRef.current) setAvisoVazio(true)
      } finally {
        pendentesRef.current -= 1
        setNaFila((n) => n - 1)
      }
    })
  }, [])

  // `iniciada`: o curador ja apertou Enter (o microfone foi aberto uma vez).
  // Dali em diante o microfone fica aberto em todos os itens e FECHA no
  // passo "Aprovar" (o curador confere e aprova com Enter); na imagem
  // seguinte (holofote de volta na anonimizacao) ele reabre sozinho.
  // `pausaManual`: o curador pausou pelo botao ou Alt+V.
  const [iniciada, setIniciada] = useState(false)
  const [pausaManual, setPausaManual] = useState(false)

  const ligarEscuta = useCallback(async () => {
    if (escutaRef.current?.ativa) return
    setErro('')
    setPerdidas([])
    // pede ao servico de voz que carregue o modelo JA (a 1a fala nao espera)
    fetch(`${API}/voz/aquecer`, { method: 'POST', credentials: 'include' }).catch(() => {})
    const escuta = new EscutaContinua({ onTrecho: aoTrecho, onFalando: setFalando })
    escutaRef.current = escuta
    const falha = await escuta.iniciar()
    // o painel saiu, ou o servico respondeu que esta fora do ar, durante o pedido de permissao: o microfone nao fica aberto
    if (desmontadoRef.current || escutaRef.current !== escuta) return escuta.parar()
    if (falha) {
      setErro(t(falha))
      escutaRef.current = null
      return
    }
    setIniciada(true)
  }, [aoTrecho, t])

  // aberto antes de saber que o servico esta fora do ar: fecha, porque o botao fica desativado (RDX-286)
  useEffect(() => {
    if (disponivel !== false) return
    escutaRef.current?.parar()
    escutaRef.current = null
    setIniciada(false)
    setEscutando(false)
    setFalando(false)
  }, [disponivel])

  // abre/fecha conforme o passo: fechado no "Aprovar", na pausa manual e enquanto a pessoa nao da a ciencia (RDX-338)
  useEffect(() => {
    const escuta = escutaRef.current
    if (!iniciada || !escuta?.ativa) return
    const aberto = !pausaManual && !emEspera && etapaAtiva !== 'aprovar'
    if (aberto && fechadoRef.current) aberturasRef.current += 1
    fechadoRef.current = !aberto
    escuta.pausar(!aberto)
    setEscutando(aberto)
    if (!aberto) setFalando(false)
  }, [iniciada, pausaManual, emEspera, etapaAtiva])

  function alternarEscuta() {
    if (disponivel === false) return // professor, ou servico fora do ar: o Alt+V nao pede o microfone
    if (!escutaRef.current) void ligarEscuta()
    else setPausaManual((p) => !p)
  }

  // BARRA DE ESPACO = microfone: a primeira vez abre (inicia a curadoria
  // por voz); depois pausa/retoma. Nao vale no passo "Aprovar" (microfone
  // fechado), em campos de texto nem em janelas. O Enter fica para marcar
  // opcoes na curadoria manual (ver ColunaFichaCuradoria).
  const iniciadaRef = useRef(iniciada)
  iniciadaRef.current = iniciada
  useEffect(() => {
    if (!disponivel) return
    function tecla(e: KeyboardEvent) {
      if (e.key !== ' ' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (etapaRef.current === 'aprovar' || janelaPorCima(null, true)) return
      const alvo = document.activeElement
      if (
        alvo instanceof HTMLElement &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName) || alvo.isContentEditable || alvo.closest('[role="dialog"]'))
      )
        return
      e.preventDefault()
      // um botao focado nao deve ser "clicado" pelo espaco
      if (alvo instanceof HTMLElement && alvo.tagName === 'BUTTON') alvo.blur()
      if (!escutaRef.current) void ligarEscuta()
      else setPausaManual((p) => !p)
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [disponivel, ligarEscuta])
  useEffect(
    () => () => {
      escutaRef.current?.parar()
      escutaRef.current = null
    },
    []
  )

  // atalho Alt+V (liga/desliga o microfone)
  const alternarRef = useRef(alternarEscuta)
  alternarRef.current = alternarEscuta
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.altKey && (e.key === 'v' || e.key === 'V')) {
        e.preventDefault()
        alternarRef.current()
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  function registrar(campo: CampoVoz, descricao: string) {
    setPreenchidos((p) => [{ id: ++contadorRef.current, campo, descricao }, ...p].slice(0, 30))
  }

  function enviarPara(item: Duvida, campo: 'descricao_didatica' | 'achados_detalhe' | 'observacoes_internas') {
    const atual = formRef.current[campo].trim()
    const valor = item.texto.charAt(0).toUpperCase() + item.texto.slice(1)
    aplicar({ ...formRef.current, [campo]: atual ? `${atual}${/[.!?;,]$/.test(atual) ? '' : ';'} ${valor}` : valor }, [campo])
    const nomes = { descricao_didatica: t('campoDescricao'), achados_detalhe: t('campoAchados'), observacoes_internas: t('campoObservacoes') }
    registrar(campo, `${nomes[campo]}: ${valor}`)
    duvidasRef.current = duvidasRef.current.filter((x) => x.id !== item.id)
    setDuvidas((n) => n.filter((x) => x.id !== item.id))
  }

  async function aceitarSugestao(item: Duvida, sug: Sugestao) {
    const campo: CampoVoz = sug.campo ?? 'alteracoes_observadas'
    aplicar({ ...formRef.current, ...sug.aplicar(formRef.current) }, [campo])
    registrar(campo, sug.rotulo)
    duvidasRef.current = duvidasRef.current.filter((x) => x.id !== item.id)
    setDuvidas((n) => n.filter((x) => x.id !== item.id))
    // "Lembrar": ensina a frase ouvida para as proximas vezes
    if (item.lembrar && ensinavel(sug) && sug.destino) {
      try {
        const r = await fetch(`${API}/voz/frases`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ frase: item.texto, tipo: sug.destino.tipo, valor: sug.destino.valor }),
        })
        if (r.ok) {
          setAviso(t('aprendido', { frase: item.texto }))
          if (sug.destino.tipo === 'termo') carregarVocabulario()
          onAprendeu?.()
        }
      } catch {
        // ensinar e opcional: a ficha ja foi preenchida
      }
    }
  }

  function usarFalaAtrasada(item: Duvida) {
    duvidasRef.current = duvidasRef.current.filter((x) => x.id !== item.id)
    setDuvidas(duvidasRef.current)
    processarTexto(item.texto, { etapa: item.etapa })
  }

  // espera da transcricao, em segundos
  const esperando = naFila > 0
  const [espera, setEspera] = useState(0)
  useEffect(() => {
    if (!esperando) return
    const contar = () => setEspera(Math.max(0, Math.round((Date.now() - esperaDesdeRef.current) / 1000)))
    setEspera(0)
    const relogio = setInterval(contar, 1000)
    return () => clearInterval(relogio)
  }, [esperando])
  const textoEspera = [
    t('transcrevendo', { s: espera }),
    naFila > 1 && t('maisFalas', { n: naFila - 1 }),
    espera >= ESPERA_LONGA_S && t('transcricaoLenta'),
  ].filter(Boolean).join(' ')

  const avisoPerdida = perdidas.length > 0 && (
    <p className="flex max-w-80 items-start gap-2 text-[11px] leading-snug text-red-300" role="alert">
      <span>{perdidas.map((p) => (p.n > 1 ? `${p.texto} ${t('quantasFalas', { n: p.n })}` : p.texto)).join(' ')}</span>
      <button type="button" onClick={() => setPerdidas([])} className="shrink-0 font-semibold underline hover:text-red-200">{t('entendi')}</button>
    </p>
  )

  const blocoDuvidas = duvidas.length > 0 && (
    <div className="border-t border-orange-300/30 bg-orange-400/5 px-2 py-2">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-orange-300">
        {t('duvidas', { quantidade: duvidas.length })}
      </p>
      <ul className="max-h-[30vh] space-y-2 overflow-y-auto pr-1">
        {duvidas.map((n) => (
          <li key={n.id} className="rounded-md border border-orange-300/30 bg-black/10 p-2">
            <p className="text-xs text-slate-300">
              {t('ouvido')}: <span className="italic text-ink">“{n.texto}”</span>
            </p>
            {n.atrasada && (
              <div className="mt-1 text-[11px] text-slate-300">
                <p>{t('falaAtrasada')} {n.etapa ? `${t('destino')} ${tEtapas(n.etapa)}.` : t(etapaAtiva === 'aprovar' ? 'acendaOItem' : 'valeParaOAceso')}</p>
                <button type="button" onClick={() => usarFalaAtrasada(n)} disabled={!n.etapa && etapaAtiva === 'aprovar'} className="mt-1 rounded border border-brand-300 bg-brand/15 px-1.5 py-0.5 font-semibold text-brand-texto hover:bg-brand-hover/20 disabled:opacity-50">
                  {t('usarFala')}
                </button>
              </div>
            )}
            {n.sugestoes.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {n.sugestoes.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => aceitarSugestao(n, s)}
                    className={`rounded border px-1.5 py-0.5 text-[11px] ${
                      i === 0 ? 'border-brand-300 bg-brand/15 font-semibold text-brand-texto' : 'border-brand-300/40 text-brand-texto'
                    } hover:bg-brand-hover/20`}
                  >
                    {i === 0 && n.parecido ? `${t('voceQuisDizer')} ${s.rotulo}?` : s.rotulo}
                  </button>
                ))}
              </div>
            )}
            {n.sugestoes.some(ensinavel) && (
              <label className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <input
                  type="checkbox"
                  checked={n.lembrar}
                  onChange={(e) => setDuvidas((l) => l.map((x) => (x.id === n.id ? { ...x, lembrar: e.target.checked } : x)))}
                  className="h-3 w-3"
                />
                {t('lembrar')}
              </label>
            )}
            <div className="mt-1 flex flex-wrap gap-1">
              <button type="button" onClick={() => enviarPara(n, 'descricao_didatica')} className="rounded-sm border border-white/15 px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-white/10">
                → {t('campoDescricao')}
              </button>
              <button type="button" onClick={() => enviarPara(n, 'observacoes_internas')} className="rounded-sm border border-white/15 px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-white/10">
                → {t('campoObservacoes')}
              </button>
              <button type="button" onClick={() => setDuvidas((l) => l.filter((x) => x.id !== n.id))} className="rounded-sm px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-red-300">
                {t('descartar')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )

  // RDX-286: a ajuda, o que vira do audio e o que a voz ja preencheu, a um clique do microfone. Fica aberta enquanto
  // a pessoa fala; fecha no mesmo botao ou com Esc
  const idAjuda = `ajuda-voz-${fichaId}`
  const blocoAjuda = ajuda && (
    <div id={idAjuda} className="max-h-[50vh] space-y-3 overflow-y-auto p-3 text-xs leading-relaxed text-ink-2">
      <p>{t('privacidade')} {t('rodape')}</p>
      {preenchidos.length > 0 && (
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="font-semibold text-ink">{t('preenchido')}</h3>
            {podeDesfazer && (
              <button type="button" onClick={desfazer} className="rounded border border-base-border px-1.5 py-0.5 font-semibold text-ink hover:border-brand-hover">
                ↶ {t('desfazer')}
              </button>
            )}
          </div>
          <ul className="space-y-0.5">
            {preenchidos.map((c) => (
              <li key={c.id} className="flex items-start gap-1.5">
                <span className="text-emerald-700 dark:text-emerald-300" aria-hidden="true">✓</span>
                <span className="min-w-0 wrap-break-word">{c.descricao}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-1 font-semibold text-ink">{t('ajudaTitulo')}</h3>
        <ul className="list-disc space-y-0.5 pl-4">
          {(['ajuda1', 'ajuda2', 'ajuda3', 'ajuda4', 'ajuda5', 'ajuda6', 'ajuda7', 'ajuda8', 'ajuda9'] as const).map((k) => (
            <li key={k}>{t(k)}</li>
          ))}
        </ul>
      </div>
    </div>
  )

  // o Esc fecha a ajuda tambem com o foco fora do painel (na ficha ou em lugar nenhum)
  useEffect(() => {
    if (!ajuda) return
    const tecla = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !janelaPorCima(null, true)) setAjuda(false) }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [ajuda])
  function aoTeclar(e: TeclaReact) {
    e.stopPropagation()
    if (e.key !== 'Escape' || !ajuda) return
    setAjuda(false)
    botaoAjudaRef.current?.focus()
  }

  // LINHA UNICA (23/11/2026): so o ICONE do microfone (cor = estado); o
  // texto "Pressione espaço para curar com áudio" aparece ao passar o
  // mouse (dica). Ao lado, os botoes extras (Como laudar, Macros...).
  // Erro e retorno da voz ficam numa linha curta, cortada com "…" (o
  // texto inteiro aparece no mouse); duvidas abrem por baixo, por cima da
  // tela, sem empurrar nada.
  const idDica = `dica-voz-${fichaId ?? 'x'}`
  const status = sessaoExpirada ? (
    <p className="max-w-56 truncate text-[11px] text-amber-300" role="alert" title={t('sessaoExpirada')}>
      {t('sessaoExpirada')}{' '}
      <a href="/login" target="_blank" rel="noopener" className="font-semibold underline hover:text-amber-200">
        {t('entrarDeNovo')}
      </a>
    </p>
  ) : erro || disponivel === false ? (
    <p className="max-w-56 truncate text-[11px] text-red-300" role="alert" title={erro || t('indisponivel')}>
      {erro || t('indisponivel')}
    </p>
  ) : aviso ? (
    <p className="max-w-56 truncate text-[11px] text-emerald-300" title={aviso} aria-live="polite">
      ✓ {aviso}
    </p>
  ) : avisoVazio ? (
    <p className="max-w-56 truncate text-[11px] text-slate-400">{t('nadaOuvido')}</p>
  ) : null
  return (
    <section aria-label={t('titulo')} onKeyDown={aoTeclar} className="relative z-20 flex min-w-0 flex-wrap items-center gap-2">
      <div className="group relative shrink-0">
        <button
          type="button"
          onClick={alternarEscuta}
          aria-describedby={idDica}
          disabled={disponivel === false}
          aria-pressed={escutando}
          title={escutando ? t('pausarEscuta') : t('retomarEscuta')}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 transition disabled:opacity-40 ${
            escutando
              ? falando
                ? 'scale-110 border-emerald-300 bg-emerald-500 text-white shadow-[0_0_18px_rgba(52,211,153,.7)]'
                : 'border-emerald-400 bg-emerald-500/25 text-emerald-300'
              : 'border-slate-400 bg-slate-500/20 text-slate-300'
          }`}
        >
          <IconeMicrofone className="h-4 w-4" />
        </button>
        <span
          id={idDica}
          role="tooltip"
          className="pointer-events-none absolute left-1/2 top-full z-40 mt-1 hidden w-max max-w-64 -translate-x-1/2 rounded-md border border-brand-300/40 bg-base-surface px-2 py-1 text-center text-[11px] leading-snug text-ink shadow-lg group-hover:block group-focus-within:block"
        >
          {t('espacoAudioDica')}
        </span>
      </div>
      {/* BUG-12 (relatorio de 06/12/2026): enquanto o microfone ouve, um aviso
          VERMELHO piscando fica a vista (antes so a dica do mouse dizia) */}
      {escutando && (
        <span role="status" className="flex shrink-0 items-center gap-1.5 rounded-full border border-red-400/60 bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-200">
          <span aria-hidden="true" className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
          </span>
          {t('microfoneLigado')}
        </span>
      )}
      {esperando && (
        <span className="flex items-center gap-1.5 rounded-full border border-base-border px-2.5 py-1 text-[11px] font-semibold text-ink-2" data-teste="espera-da-voz">
          <span aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-brand-300 border-t-transparent" />
          {textoEspera}
        </span>
      )}
      {!semVoz && (
        <button
          ref={botaoAjudaRef}
          type="button"
          onClick={() => setAjuda((v) => !v)}
          aria-expanded={ajuda}
          aria-controls={ajuda ? idAjuda : undefined}
          className="rounded-full border border-brand/40 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-300 hover:bg-brand/20"
        >
          {t('ajudaTitulo')}
        </button>
      )}
      {aoLado && <div className="flex flex-wrap items-center gap-2 whitespace-nowrap">{aoLado}</div>}
      {avisoPerdida}
      {status}
      {(blocoDuvidas || blocoAjuda) && (
        <div className={`absolute left-0 top-full z-40 mt-2 w-[min(28rem,90vw)] overflow-hidden whitespace-normal rounded-xl border bg-base-surface shadow-2xl ${blocoDuvidas ? 'border-orange-300/50' : 'border-base-border'}`}>
          {blocoDuvidas}
          {blocoAjuda}
        </div>
      )}
    </section>
  )
}

function IconeMicrofone({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
  )
}
