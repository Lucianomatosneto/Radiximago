'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { confirmarComEnter, tamanhoCursor, trocarOpcao } from '../../lib/opcoesTeclado'
import { useTranslations } from 'next-intl'
import PainelDadosSobrepostos, { LinhasDeciduos } from './PainelDadosSobrepostos'
import PainelAchadosFicha from './PainelAchadosFicha'
import PainelErrosTecnicosFicha from './PainelErrosTecnicosFicha'
import type { FormularioFicha } from './FichaCuradoriaForm'
import { ETAPA_INICIAL, SECAO_DA_ETAPA, SECOES_FICHA, etapaVizinha, primeiraEtapa, type EtapaFicha, type SecaoFicha } from '../../lib/secoesCuradoria'
import type { ItemConferencia } from '../../lib/conferenciaFicha'
import { SECOES_OPCIONAIS, estadoSecoes, temConteudo, type EstadoSecao } from '../../lib/progressoFicha'
import AjudaSecao from './AjudaSecao'
import OdontogramaSituacao, { EstruturasExtradentais } from './OdontogramaSituacao'
import { FichaCompactaContext, useFichaCompacta } from './FichaCompacta'
import { useAcender, useCliqueDuplo } from './useAcender'
import { ESTRUTURAS, TIPOS_COM_ODONTOGRAMA, mostraDeciduos } from '../../lib/situacaoDentaria'
import { errosParaTipo } from '../../lib/errosTecnicos'

// COLUNA DA FICHA DE CURADORIA (metade direita da tela; a imagem e as
// miniaturas ficam na metade esquerda).
//
// Todas as secoes da ficha numa unica coluna com rolagem, na ordem de
// SECOES_FICHA (lib/secoesCuradoria.ts). O HOLOFOTE anda ITEM POR ITEM
// (ETAPAS_FICHA): "Anonimização", "Tipo de radiografia", "Idade",
// "Gênero", "Dentes", "Qualidade técnica", "Achados", "Erro técnico",
// "Descrição didática" e "Observações internas".
// - Cada imagem nova comeca SEMPRE em "Anonimização validada".
// - O holofote SO muda com Tab ou ↓ (proximo) e Shift+Tab ou ↑ (anterior);
//   falar ou clicar num valor nao muda o item sozinho - o curador fala,
//   confere e passa adiante. Clicar num item apagado tambem o acende.
// - So o item em destaque fica aceso; os outros ficam em cinza, legiveis, para
//   o curador nao se perder (principio de foco/visibilidade do estado do
//   sistema, Nielsen). A voz sem palavra-guia vai para o item aceso.
// O painel de voz fica fixo no topo da coluna (`topo`), fora da rolagem.

const campoTexto =
  'w-full rounded-lg border border-brand/40 bg-brand-50/70 dark:bg-brand/20 px-2.5 py-1.5 text-sm text-ink outline-hidden focus:border-brand'

function emCampoDeTexto(): boolean {
  const alvo = document.activeElement
  if (!(alvo instanceof HTMLElement)) return false
  // caixa de marcar (ex.: "Anonimização validada" clicada com o mouse) e
  // botoes NAO sao campos de texto: com o foco neles, setas e Enter
  // continuam valendo para o item aceso
  if (alvo instanceof HTMLInputElement && ['checkbox', 'radio', 'button', 'submit', 'reset'].includes(alvo.type)) return false
  return alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable
}

// FICHA EM CARTOES (oclusal, panoramica e tomografia - 23/11/2026): a
// imagem fica em cima e a ficha embaixo, em cartoes BAIXOS (40% da altura da
// 1a versao) que nao rolam - so "Achados" rola, se houver muitas marcacoes.
// O que nao cabia virou mais cartoes. Ordem = ordem do Tab. Cartoes sem item
// do holofote (deciduos, odontograma, estruturas) sao cliques: aparecem como
// vizinhos do item aceso.
interface Cartao { id: string; etapas: EtapaFicha[] }
// P7 (13/12/2026): no modo 'metadados' (curadoria só por anonimização +
// metadados) estas seções não aparecem — nada de patologia curada.
const SECOES_SO_COMPLETA = ['achados', 'erro_gerais', 'erro_do_exame', 'descricao']

function cartoesDaFicha(tipo: string, denticao: string, modo: 'completa' | 'metadados' = 'completa'): Cartao[] {
  const comOdontograma = TIPOS_COM_ODONTOGRAMA.includes(tipo)
  const errosDoExame = errosParaTipo(tipo).some((e) => e.grupo !== 'geral')
  const lista: (Cartao | false)[] = [
    { id: 'anonimizacao_tipo', etapas: ['anonimizacao', 'tipo'] },
    { id: 'idade_sexo', etapas: ['idade', 'genero'] },
    { id: 'dentes', etapas: ['dentes'] },
    mostraDeciduos(denticao) && { id: 'deciduos', etapas: [] },
    { id: 'qualidade_origem', etapas: ['qualidade', 'origem'] },
    comOdontograma && { id: 'odontograma_superior', etapas: [] },
    comOdontograma && { id: 'odontograma_inferior', etapas: [] },
    { id: 'achados', etapas: ['achados'] },
    comOdontograma && { id: 'estruturas', etapas: [] },
    { id: 'erro_gerais', etapas: ['erro_tecnico'] },
    errosDoExame && { id: 'erro_do_exame', etapas: [] },
    { id: 'descricao', etapas: ['descricao'] },
    { id: 'observacoes', etapas: ['observacoes'] },
    { id: 'aprovar', etapas: ['aprovar'] },
  ]
  return lista.filter((c): c is Cartao => !!c)
    .filter((c) => modo === 'completa' || !SECOES_SO_COMPLETA.includes(c.id))
}
const VISIVEIS = 3

// Uma secao da coluna. Fica FORA do componente principal de proposito: um
// componente declarado dentro de outro e recriado a cada digitacao, o que
// desmontaria os campos (perde o foco do texto e recarrega os paineis).
function Secao({
  id,
  titulo,
  ativa,
  holofote,
  onAtivar,
  extra,
  piscando,
  estado,
  rodape,
  simples = false,
  anotacaoVazio,
  recolher,
  children,
}: {
  id: SecaoFicha
  titulo: string
  /** o item em destaque esta nesta secao */
  ativa: boolean
  /** a secao inteira e o item em destaque (todas menos "Dados") */
  holofote: boolean
  onAtivar: () => void
  extra?: ReactNode
  /** chave que muda a cada preenchimento: reinicia a animacao de destaque */
  piscando?: number
  estado: EstadoSecao
  rodape?: ReactNode
  /** sem "?" e sem selo Pendente/Concluída (secao "Dados") */
  simples?: boolean
  /** "Sem observações" etc. quando declarada sem conteudo */
  anotacaoVazio?: string
  /** modo "ficha recolhida": seções inativas mostram só o cabeçalho */
  recolher?: boolean
  children: ReactNode
}) {
  const t = useTranslations('Curadoria.coluna')
  const compacta = useFichaCompacta()
  const acender = useAcender(ativa || Boolean(simples), onAtivar)
  // colapsada = ficha recolhida E esta secao nao e a que esta em foco
  const colapsada = Boolean(recolher) && !ativa && !holofote
  return (
    <section
      data-secao={id}
      data-etapa={simples ? undefined : id}
      aria-current={holofote ? 'step' : undefined}
      {...acender}
      className={`scroll-mt-2 rounded-xl border relative transition-[opacity,border-color,box-shadow] duration-200 ${compacta ? 'h-full p-2' : 'p-3'} ${
        holofote
          ? `z-10 border-brand bg-base-surface shadow-[0_0_0_3px_rgb(var(--rgb-brand)/0.28),0_0_40px_-2px_rgb(var(--rgb-brand)/0.55)] ${compacta ? '' : 'md:zoom-[1.5]'}`
          : ativa
            ? 'z-10 border-base-border bg-base-surface'
            : colapsada
              ? 'border-base-border bg-base-surface/70 opacity-90'
              : 'border-base-border bg-base-surface/70 saturate-0'
      }`}
    >
      {/* brilho de "acabou de ser preenchida" - so este enfeite e recriado
          (key), os campos da secao continuam montados */}
      {piscando ? <span key={piscando} aria-hidden="true" className="secao-preenchida pointer-events-none absolute inset-0 rounded-xl" /> : null}
      <header className={`${compacta ? 'mb-1' : 'mb-2'} flex items-center gap-2`}>
        <h3 className={`text-sm font-semibold ${ativa ? 'text-brand-300' : 'text-slate-300'}`}>{titulo}</h3>
        {!simples && <AjudaSecao secao={id} />}
        {estado === 'concluida' && <span className="text-xs font-bold text-emerald-400" title={t('concluida')}>✓</span>}
        {/* "não" / "sem observações": fica anotado aqui (so para a equipe -
            o estudante simplesmente nao ve o item vazio) */}
        {anotacaoVazio && (
          <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-px text-[11px] font-semibold text-emerald-300">
            {anotacaoVazio}
          </span>
        )}
        {extra && <div className="ml-auto">{extra}</div>}
        {/* cartao baixo: "Nada a registrar" sobe para a linha do titulo */}
        {compacta && ativa && rodape && <div className={`${extra ? '' : 'ml-auto'} [&_button]:px-2 [&_button]:py-0 [&_button]:text-[11px]`}>{rodape}</div>}
      </header>
      <div className={colapsada ? 'hidden' : ''}>{children}</div>
      {!compacta && ativa && rodape && <div className={`flex flex-wrap items-center gap-2 border-t border-white/10 ${compacta ? 'mt-1 pt-1 [&_button]:py-0.5' : 'mt-3 pt-2'}`}>{rodape}</div>}
    </section>
  )
}

/** o item esta inteiro fora da parte da tela que a pessoa ve? */
function foraDaVista(item: Element): boolean {
  const r = item.getBoundingClientRect()
  return r.height > 0 && (r.top >= window.innerHeight || r.bottom <= 0)
}

export default function ColunaFichaCuradoria({
  form,
  onChange,
  curationId,
  erro,
  rascunhoSalvo,
  etapaAtiva,
  onEtapa,
  marcacaoAberta,
  onAlternarMarcacao,
  topo,
  teclasAtivas = true,
  destaques = {},
  revisadas = [],
  onNadaRegistrar,
  acoesFinais,
  podeCriarTermo = true,
  horizontal = false,
  modo = 'completa',
}: {
  modo?: 'completa' | 'metadados'
  form: FormularioFicha
  onChange: (form: FormularioFicha) => void
  statusFicha?: string
  curationId: number
  erro: string
  rascunhoSalvo: boolean
  /** item no holofote */
  etapaAtiva: EtapaFicha
  onEtapa: (etapa: EtapaFicha) => void
  marcacaoAberta: boolean
  onAlternarMarcacao: () => void
  /** conteudo fixo acima da rolagem (painel de voz) */
  topo?: ReactNode
  /** desliga Tab/↑/↓ (ex.: modal aberto) */
  teclasAtivas?: boolean
  /** secoes que acabaram de receber dados (valor = marca de tempo) */
  destaques?: Partial<Record<SecaoFicha, number>>
  /** secoes opcionais declaradas "Nada a registrar" nesta ficha */
  revisadas?: SecaoFicha[]
  /** marca/desmarca "Nada a registrar" numa secao */
  onNadaRegistrar?: (secao: SecaoFicha) => void
  /** Salvar/Aprovar/2a opiniao/Descartar: no fim, depois da ultima caixa */
  acoesFinais?: ReactNode
  /** "Outros" nos achados (acrescentar termo ao vocabulario): curador e administrador */
  podeCriarTermo?: boolean
  /** PANORAMICA (23/11/2026): ficha no 1/3 de baixo, secoes em colunas lado a lado */
  horizontal?: boolean
}) {
  const t = useTranslations('Curadoria.coluna')
  const estado = estadoSecoes(form, revisadas)
  // holofote no botao Aprovar (barra superior): nenhuma secao fica acesa
  const secaoAtiva: SecaoFicha | null = etapaAtiva === 'aprovar' ? null : SECAO_DA_ETAPA[etapaAtiva]
  // cursor das setas ←/→ nos itens de varias escolhas (dentes, erros)
  const [cursor, setCursor] = useState(0)
  // ficha recolhida (acordeão): seções inativas mostram só o cabeçalho; padrão
  // desligado, então nada muda até o curador clicar em "Recolher ficha"
  const [recolhido, setRecolhido] = useState(false)
  useEffect(() => setCursor(0), [etapaAtiva])
  const rolagemRef = useRef<HTMLDivElement>(null)
  const barrarCliqueDuplo = useCliqueDuplo(etapaAtiva)
  const tSecoes = useTranslations('Curadoria.secoes')
  // clique num item so acende (sem pular a rolagem); teclas rolam ate ele
  const porCliqueRef = useRef(false)

  const marcacaoAntesRef = useRef(marcacaoAberta)
  useEffect(() => {
    const abriuMarcacao = marcacaoAberta && !marcacaoAntesRef.current
    if (porCliqueRef.current) {
      porCliqueRef.current = false
      return
    }
    // cartoes (panoramica): nao ha rolagem - os cartoes visiveis acompanham
    if (horizontal) return
    const caixa = rolagemRef.current
    if (!caixa) return
    if (etapaAtiva === ETAPA_INICIAL) {
      caixa.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const alvo = caixa.querySelector<HTMLElement>(`[data-etapa="${etapaAtiva}"]`)
    if (!alvo) return
    // no celular, "Abrir marcação" (botao ou tecla M) mostra a imagem, no alto da pagina: a ficha nao puxa de volta
    if (abriuMarcacao && window.matchMedia?.('(max-width: 767.98px)').matches) return
    // Depois de a tela se redesenhar: ao sair da anonimizacao a ficha encolhe, e o navegador desistia da rolagem.
    // Em computador lento o redesenho demora mais: enquanto o item estiver fora da vista, tenta de novo (RDX-286)
    let vezes = 0
    const levar = () => {
      alvo.scrollIntoView({ behavior: 'smooth', block: SECAO_DA_ETAPA[etapaAtiva] === 'dados' || etapaAtiva === 'aprovar' ? 'center' : 'start' })
      vezes += 1
      if (vezes < 6) espera = window.setTimeout(() => { if (foraDaVista(alvo)) levar() }, 300)
    }
    let espera = window.setTimeout(levar, 30)
    return () => window.clearTimeout(espera)
    // so quando o item muda; `marcacaoAberta` conta se ela abriu nesse mesmo instante
  }, [etapaAtiva, horizontal])
  useEffect(() => { marcacaoAntesRef.current = marcacaoAberta }, [marcacaoAberta])

  // imagem nova: a coluna volta ao topo (comeca na anonimizacao)
  useEffect(() => {
    if (rolagemRef.current) rolagemRef.current.scrollTop = 0
  }, [curationId])

  // TAB / ↓ = proximo item; SHIFT+TAB / ↑ = item anterior. Tab vale ate
  // dentro de campos de texto (para sair da idade ou da descricao); ↑/↓
  // dentro de campos de texto continuam movendo o cursor/numero.
  const etapaRef = useRef(etapaAtiva)
  etapaRef.current = etapaAtiva
  const formRef = useRef(form)
  formRef.current = form
  const cursorRef = useRef(cursor)
  cursorRef.current = cursor
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const horizontalRef = useRef(horizontal)
  horizontalRef.current = horizontal

  // O curador mudou de item pelo TECLADO ou CLIQUE (nao pela voz): ao chegar
  // em "Descrição didática" ou "Observações internas" a caixa de texto ja
  // fica pronta para escrever; nos outros itens, o foco sai de caixas e
  // botoes (senao setas/Enter ficariam presos neles). Pela voz o foco nao
  // muda (a barra de espaco continua pausando o microfone).
  const mudancaLocalRef = useRef(false)
  const onEtapaRef = useRef(onEtapa)
  onEtapaRef.current = onEtapa
  const irPara = useCallback((etapa: EtapaFicha) => {
    mudancaLocalRef.current = true
    onEtapaRef.current(etapa)
  }, [])
  useEffect(() => {
    if (!mudancaLocalRef.current) return
    mudancaLocalRef.current = false
    const caixa = document.querySelector<HTMLTextAreaElement>(`[data-campo-texto="${etapaAtiva}"]`)
    if (caixa) {
      // espera a rolagem ate o item comecar, para o foco nao "pular" a tela
      const id = window.setTimeout(() => {
        caixa.focus({ preventScroll: true })
        const fim = caixa.value.length
        caixa.setSelectionRange(fim, fim)
      }, 60)
      return () => window.clearTimeout(id)
    }
    const ativo = document.activeElement
    // a pessoa clicou num campo de escrever do proprio item: ele fica com o foco (RDX-279)
    if (emCampoDeTexto() && ativo?.closest(`[data-etapa="${etapaAtiva}"]`)) return
    if (ativo instanceof HTMLElement && rolagemRef.current?.contains(ativo) && ativo.tagName !== 'TEXTAREA' && etapaAtiva !== 'idade') ativo.blur()
  }, [etapaAtiva])
  useEffect(() => {
    if (!teclasAtivas) return
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.ctrlKey || evento.metaKey || evento.altKey) return
      // CARTOES (23/11/2026, decisao do Luciano): Tab / Shift+Tab andam
      // entre os itens (os cartoes acompanham), ← → passam pelas opcoes do
      // item aceso e ↑ ↓ nao fazem nada (confundiam quem usa)
      if (horizontalRef.current && (evento.key === 'ArrowUp' || evento.key === 'ArrowDown') && !emCampoDeTexto()) return
      const e = evento
      const etapaAgora = etapaRef.current
      // IDADE acesa: digitar um numero ja escreve na caixa da idade (sem
      // precisar clicar nela); Enter dentro dela confirma e passa adiante
      if (etapaAgora === 'idade' && !e.shiftKey) {
        const caixa = document.querySelector<HTMLInputElement>('[data-campo-idade]')
        if (/^[0-9]$/.test(e.key) && !emCampoDeTexto() && caixa) {
          e.preventDefault()
          caixa.focus()
          onChangeRef.current({ ...formRef.current, idade_min: e.key, idade_max: e.key })
          return
        }
        if (e.key === 'Enter' && document.activeElement === caixa) {
          e.preventDefault()
          caixa?.blur()
          irPara(etapaVizinha(etapaAgora, 1))
          return
        }
      }
      // ←/→ escolhem as opcoes DENTRO do item aceso; ENTER confirma e o
      // holofote ja vai para o proximo item (nos itens de varias escolhas -
      // dentes, erros - Enter marca/desmarca a opcao do cursor e fica)
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter') && !e.shiftKey && !emCampoDeTexto()) {
        const etapa = etapaRef.current
        const f = formRef.current
        const total = tamanhoCursor(etapa, f)
        if (e.key === 'Enter') {
          if (e.repeat) return
          // P1-05 (22/12/2026, LGPD): validar a ANONIMIZAÇÃO por Enter exige que
          // o foco esteja DENTRO da ficha. Assim um Enter solto (foco no visor,
          // num diálogo, etc.) não marca "anonimização validada" sem querer. A
          // ficha recebe o foco ao abrir a imagem (ver efeito de foco), então o
          // fluxo de teclado do curador continua funcionando.
          if (etapa === 'anonimizacao' && !rolagemRef.current?.contains(document.activeElement)) return
          const r = confirmarComEnter(etapa, f, cursorRef.current)
          if (!r) return
          e.preventDefault()
          // um botao focado nao deve ser "clicado" de novo pelo Enter
          const ativo = document.activeElement
          if (ativo instanceof HTMLElement && ativo.tagName === 'BUTTON') ativo.blur()
          if (r.form) onChangeRef.current(r.form)
          if (r.avancar) irPara(etapaVizinha(etapa, 1))
          return
        }
      const lado = e.key === 'ArrowRight' ? 1 : -1
        if (total) {
          e.preventDefault()
          setCursor((c) => (c + lado + total) % total)
          return
        }
        const novo = trocarOpcao(etapa, f, lado)
        if (!novo) return
        e.preventDefault()
        onChangeRef.current(novo)
        return
      }
      let passo: 1 | -1 | 0 = 0
      if (e.key === 'Tab') passo = e.shiftKey ? -1 : 1
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !emCampoDeTexto()) passo = e.key === 'ArrowDown' ? 1 : -1
      if (!passo) return
      e.preventDefault()
      // o foco sai do campo do item anterior (senao ↑/↓ ficariam presos nele)
      const ativo = document.activeElement
      if (ativo instanceof HTMLElement) ativo.blur()
      irPara(etapaVizinha(etapaRef.current, passo))
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [teclasAtivas, irPara])
  // P1-05 (22/12/2026, LGPD): com a anonimização acesa e ainda não validada, a
  // ficha recebe o foco — assim o Enter do curador valida sem precisar clicar, e
  // um Enter solto FORA da ficha não valida (o foco estaria fora dela).
  useEffect(() => {
    if (!teclasAtivas || etapaAtiva !== 'anonimizacao' || form.anonimizacao_validada) return
    rolagemRef.current?.focus({ preventScroll: true })
  }, [teclasAtivas, etapaAtiva, form.anonimizacao_validada])

  const tFicha = useTranslations('Curadoria.ficha')

  function ativarPorClique(etapa: EtapaFicha) {
    porCliqueRef.current = true
    irPara(etapa)
  }

  // propriedades comuns de cada secao
  const p = (id: SecaoFicha) => ({
    id,
    titulo: tSecoes(id),
    ativa: id === secaoAtiva,
    holofote: id !== 'dados' && id === secaoAtiva,
    onAtivar: () => ativarPorClique(primeiraEtapa(id)),
    piscando: destaques[id],
    estado: estado[id],
    rodape: rodape(id),
    anotacaoVazio: revisadas.includes(id) && !temConteudo(id, form) && t.has(`semConteudo.${id}`) ? t(`semConteudo.${id}`) : undefined,
    recolher: recolhido,
  })

  // rodape da secao ativa: so "Nada a registrar" (opcionais, sem
  // conteudo). Passar ao proximo item e sempre Tab/↓.
  function rodape(id: SecaoFicha): ReactNode {
    const opcional = SECOES_OPCIONAIS.includes(id)
    const comConteudo = temConteudo(id, form)
    if (!opcional || comConteudo || !onNadaRegistrar) return null
    const revisada = revisadas.includes(id)
    return (
      <button
        type="button"
        onClick={() => onNadaRegistrar(id)}
        aria-pressed={revisada}
        className={`rounded-full border px-3 py-1 text-xs font-semibold ${
          revisada ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300' : 'border-slate-400/50 text-slate-200 hover:border-emerald-400'
        }`}
      >
        {revisada ? `✓ ${t('nadaRegistrado')}` : t('nadaRegistrar')}
      </button>
    )
  }

  const secaoDados = (
    <Secao {...p('dados')} simples>
      <PainelDadosSobrepostos
        form={form}
        onChange={onChange}
        etapa={secaoAtiva === 'dados' ? etapaAtiva : undefined}
        onEtapa={ativarPorClique}
        // clicar a opcao do item aceso (ou validar a anonimizacao) ja
        // leva o holofote ao proximo item, como o Enter
        onEscolhido={(e) => irPara(etapaVizinha(e, 1))}
        cursorDente={etapaAtiva === 'dentes' ? cursor : undefined}
      />
    </Secao>
  )

  // Achados = marcacoes da imagem (a imagem de marcacao abre sozinha
  // quando este item fica em destaque - ver curadoria/page.tsx)
  const secaoAchados = (
    <Secao
      {...p('achados')}
      extra={
        <button
          type="button"
          onClick={onAlternarMarcacao}
          aria-pressed={marcacaoAberta}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            marcacaoAberta ? 'border-brand bg-brand text-white' : 'border-brand/60 bg-brand/15 text-brand-300 hover:bg-brand-hover/25'
          }`}
        >
          {marcacaoAberta ? t('fecharMarcacao') : t('abrirMarcacao')}
          <kbd className="rounded-sm border border-current/40 px-1 font-mono text-[10px]">M</kbd>
        </button>
      }
    >
      <PainelAchadosFicha form={form} onChange={onChange} palavrasChave={etapaAtiva === 'achados'} podeCriarTermo={podeCriarTermo} curationId={curationId} abrirParaCima={horizontal} />
    </Secao>
  )

  // PANORAMICA (23/11/2026): odontograma de situacao e estruturas fora dos
  // dentes (lib/situacaoDentaria.ts). Fora do holofote do teclado: sao
  // cliques no dente e caixas de marcar.
  const comOdontograma = TIPOS_COM_ODONTOGRAMA.includes(form.tipo_radiografia)
  const secaoOdontograma = comOdontograma ? <OdontogramaSituacao form={form} onChange={onChange} /> : null
  const secaoEstruturas = comOdontograma ? <EstruturasExtradentais form={form} onChange={onChange} estruturas={ESTRUTURAS} /> : null

  const secaoErro = (
    <Secao {...p('erro_tecnico')}>
      <PainelErrosTecnicosFicha form={form} onChange={onChange} palavrasChave={etapaAtiva === 'erro_tecnico'} cursor={etapaAtiva === 'erro_tecnico' ? cursor : undefined} />
    </Secao>
  )

  const secaoDescricao = (
    <Secao {...p('descricao')}>
      <textarea
        maxLength={8000}
        value={form.descricao_didatica}
        onChange={(e) => onChange({ ...form, descricao_didatica: e.target.value })}
        data-campo-texto="descricao"
        aria-label={tSecoes('descricao')}
        rows={horizontal ? 2 : 4}
        className={campoTexto}
      />
    </Secao>
  )

  const secaoObservacoes = (
    <Secao {...p('observacoes')}>
      <textarea
        maxLength={8000}
        value={form.observacoes_internas}
        onChange={(e) => onChange({ ...form, observacoes_internas: e.target.value })}
        data-campo-texto="observacoes"
        aria-label={tSecoes('observacoes')}
        rows={horizontal ? 2 : 3}
        className={campoTexto}
      />
    </Secao>
  )

  // acoes da ficha no FIM de todas as caixas; o holofote chega aqui no
  // passo "Aprovar" (Enter aprova)
  const finais = (
    <>
      {acoesFinais && (
        <div data-etapa="aprovar" className={`scroll-my-6 rounded-xl ${etapaAtiva === 'aprovar' ? 'relative z-10' : ''}`}>
          {acoesFinais}
        </div>
      )}
      {erro && (
        <p className="text-sm text-red-400" role="alert">
          {erro}
        </p>
      )}
      {rascunhoSalvo && <p className="text-sm text-emerald-400">{tFicha('rascunhoSalvo')}</p>}
    </>
  )

  if (horizontal) {
    // PANORAMICA (23/11/2026): a ficha embaixo da imagem vira CARTOES de
    // altura fixa, sem rolagem; so 3 aparecem por vez, com o cartao do item
    // aceso no meio. → / Tab avancam e ← / Shift+Tab voltam (ver aoTeclar);
    // o mouse continua acendendo qualquer item visivel.
    const cartoes = cartoesDaFicha(form.tipo_radiografia, form.denticao, modo)
    const indiceAtivo = Math.max(0, cartoes.findIndex((c) => c.etapas.includes(etapaAtiva)))
    const inicio = Math.min(Math.max(0, indiceAtivo - 1), Math.max(0, cartoes.length - VISIVEIS))
    const dadosDoCartao = (etapas: EtapaFicha[]) => (
      <div className="h-full rounded-xl border border-base-border bg-base-surface/70 p-1">
        <PainelDadosSobrepostos
          form={form}
          onChange={onChange}
          itens={etapas}
          semDeciduos
          etapa={etapaAtiva}
          onEtapa={ativarPorClique}
          onEscolhido={(e) => irPara(etapaVizinha(e, 1))}
          cursorDente={etapaAtiva === 'dentes' ? cursor : undefined}
        />
      </div>
    )
    const erroParte = (parte: 'gerais' | 'do_exame') => (
      <Secao
        {...p('erro_tecnico')}
        titulo={parte === 'gerais' ? tSecoes('erro_tecnico') : `${tSecoes('erro_tecnico')} · ${t('doExame')}`}
        rodape={parte === 'gerais' ? rodape('erro_tecnico') : null}
      >
        <PainelErrosTecnicosFicha
          form={form}
          onChange={onChange}
          parte={parte}
          palavrasChave={etapaAtiva === 'erro_tecnico'}
          cursor={etapaAtiva === 'erro_tecnico' ? cursor : undefined}
        />
      </Secao>
    )
    const conteudo: Record<string, ReactNode> = {
      anonimizacao_tipo: dadosDoCartao(['anonimizacao', 'tipo']),
      idade_sexo: dadosDoCartao(['idade', 'genero']),
      dentes: dadosDoCartao(['dentes']),
      deciduos: <LinhasDeciduos form={form} onChange={onChange} />,
      qualidade_origem: dadosDoCartao(['qualidade', 'origem']),
      odontograma_superior: <OdontogramaSituacao form={form} onChange={onChange} arcada="superior" />,
      odontograma_inferior: <OdontogramaSituacao form={form} onChange={onChange} arcada="inferior" />,
      achados: secaoAchados,
      estruturas: secaoEstruturas,
      erro_gerais: erroParte('gerais'),
      erro_do_exame: erroParte('do_exame'),
      descricao: secaoDescricao,
      observacoes: secaoObservacoes,
      aprovar: (
        <div className="flex h-full flex-col justify-center gap-1 rounded-xl border border-base-border bg-base-surface/70 p-1.5 [&_button]:px-3! [&_button]:py-1! [&_button]:text-sm! [&_p]:text-xs">
          {finais}
        </div>
      ),
    }
    return (
      <FichaCompactaContext.Provider value>
        <div className="flex h-full min-h-0 w-full flex-col gap-1">
          {topo && <div className="shrink-0">{topo}</div>}
          <div ref={rolagemRef} onClickCapture={barrarCliqueDuplo} tabIndex={-1} className="flex min-h-0 flex-1 gap-2 outline-none">
            {cartoes.map((c, i) => {
              const visivel = i >= inicio && i < inicio + VISIVEIS
              return (
                <div
                  key={c.id}
                  data-cartao={c.id}
                  data-visivel={visivel ? 'true' : 'false'}
                  className={`h-full min-w-0 flex-1 ${c.id === 'achados' ? 'overflow-y-auto' : 'overflow-hidden'} ${visivel ? '' : 'hidden'}`}
                >
                  {conteudo[c.id]}
                </div>
              )
            })}
          </div>
          <p className="shrink-0 text-center text-[11px] text-slate-400" aria-live="polite">
            {t('cartoesPosicao', { inicio: inicio + 1, fim: Math.min(cartoes.length, inicio + VISIVEIS), total: cartoes.length })}
            {/* o cartao de Salvar e Aprovar e o ultimo: sem isto, so chegava la quem sabia do Tab (RDX-282) */}
            {acoesFinais && inicio + VISIVEIS < cartoes.length && (
              <button type="button" onClick={() => irPara('aprovar')} className="ml-3 font-semibold text-brand-texto underline hover:no-underline">
                {t('irParaAcoes')}
              </button>
            )}
          </p>
        </div>
      </FichaCompactaContext.Provider>
    )
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-2">
      {topo && <div className="shrink-0">{topo}</div>}

      <div ref={rolagemRef} onClickCapture={barrarCliqueDuplo} tabIndex={-1} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pr-1 pt-1 outline-none">
        {/* 16/12/2026 (Etapa 3 lote 3b): indice das secoes, fixo no topo. Mostra
            o progresso (✓ = concluida) e, ao clicar, acende/leva ate a secao (a
            mesma acao de clicar na propria secao). Nao usa aria-current="step"
            (reservado a secao) para nao confundir a navegacao do holofote. */}
        <nav aria-label={tFicha('indice')} className="sticky top-0 z-20 -mx-1 flex flex-wrap gap-1 bg-base-surface/95 px-1 pb-1 pt-0.5 backdrop-blur">
          {SECOES_FICHA.filter((id) => modo === 'completa' || (id !== 'achados' && id !== 'erro_tecnico' && id !== 'descricao')).map((id) => {
            const concluida = estado[id] === 'concluida'
            const estaAtiva = id === secaoAtiva
            return (
              <button
                key={id}
                type="button"
                onClick={() => ativarPorClique(primeiraEtapa(id))}
                aria-current={estaAtiva || undefined}
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  estaAtiva
                    ? 'border-brand bg-brand/15 text-brand-300'
                    : concluida
                      ? 'border-emerald-400/40 text-emerald-300 hover:bg-emerald-400/10'
                      : 'border-base-border text-ink-3 hover:border-brand/50 hover:text-ink-2'
                }`}
              >
                {concluida && <span aria-hidden="true">✓</span>}
                {tSecoes(id)}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setRecolhido((v) => !v)}
            aria-pressed={recolhido}
            className="ml-auto flex items-center gap-1 rounded-full border border-base-border px-2 py-0.5 text-[11px] font-medium text-ink-3 transition-colors hover:border-brand/50 hover:text-ink-2"
          >
            <span aria-hidden="true">{recolhido ? '▾' : '▸'}</span>
            {recolhido ? tFicha('expandirFicha') : tFicha('recolherFicha')}
          </button>
        </nav>
        {/* 15/12/2026 (Etapa 3 lote 3, item #22): enquanto a anonimizacao nao
            foi validada a ficha fica "apagada" (holofote na 1a etapa); esta
            faixa explica o porque e leva direto para a etapa de anonimizacao,
            em vez de so campos apagados. */}
        {!form.anonimizacao_validada && (
          <div role="note" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
            <span>{tFicha('faixaAnonimizacao')}</span>
            <button
              type="button"
              onClick={() => irPara('anonimizacao')}
              className="shrink-0 rounded-lg border border-amber-300/50 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/20"
            >
              {tFicha('faixaAnonimizacaoAcao')}
            </button>
          </div>
        )}
        {secaoDados}
        {secaoOdontograma}
        {/* P7: no modo 'metadados' não há patologia curada */}
        {modo === 'completa' && secaoAchados}
        {secaoEstruturas}
        {modo === 'completa' && secaoErro}
        {modo === 'completa' && secaoDescricao}
        {secaoObservacoes}
        {/* espaco no fim: o ultimo item tambem consegue rolar ate o topo */}
        <div className="h-[40vh]" aria-hidden="true" />
      </div>
      {/* 15/12/2026 (Etapa 3, item #5 do documento do Luciano): as acoes
          (Salvar · Aprovar · 2a opiniao) ficam FIXAS no rodape do painel,
          sempre visiveis, em vez de rolarem junto com a ficha. */}
      {(acoesFinais || erro || rascunhoSalvo) && (
        <div className="shrink-0 border-t border-base-border pt-2">{finais}</div>
      )}
    </div>
  )
}

/** Lista de pendencias da conferencia, cada uma com "ir para a secao". */
export function ListaConferencia({ itens, onIr }: { itens: ItemConferencia[]; onIr: (secao: SecaoFicha) => void }) {
  const t = useTranslations('Curadoria.conferencia')
  const tSecoes = useTranslations('Curadoria.secoes')
  return (
    <ul className="shrink-0 space-y-1 rounded-xl border border-amber-300/30 bg-amber-300/5 p-2">
      {itens.map((item, i) => (
        <li key={i} className="flex items-start gap-2 text-xs">
          <span className={`mt-0.5 shrink-0 rounded-sm px-1 text-[10px] font-bold ${item.nivel === 'bloqueio' ? 'bg-red-500 text-white' : 'bg-amber-400 text-black'}`}>
            {item.nivel === 'bloqueio' ? t('bloqueio') : t('aviso')}
          </span>
          <span className="min-w-0 flex-1 text-slate-200">{t(`itens.${item.chave}`, item.parametros ?? {})}</span>
          <button type="button" onClick={() => onIr(item.secao)} className="shrink-0 text-[11px] text-brand-300 hover:underline">
            {tSecoes(item.secao)} →
          </button>
        </li>
      ))}
    </ul>
  )
}
