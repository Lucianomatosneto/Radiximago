'use client'

// TRIAGEM DA MODALIDADE (pedido do Luciano, 23/11/2026).
//
// O sistema so reconhece sozinho tomografia e panoramica (etiqueta DICOM ou
// imagem bem larga); periapical, interproximal e oclusal tem a mesma
// etiqueta e chegam como "intraoral". Nesta tela o curador (ou o
// administrador) ve as miniaturas da fila, seleciona varias e diz o tipo de
// uma vez (POST /curation/triagem). Quem decide e um profissional; fica na
// auditoria (triagem_modalidade) e vira o tipo inicial da ficha.

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import MiniaturaFila from '../../../components/MiniaturaFila'
import { ORDEM_MODALIDADES } from '../../../components/curadoria/EscolhaModalidade'
import { TIPOS_EXAME } from '../../../components/envios/TipoExameEnvio'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../../lib/fetchSeguro'
import { useMiniaturasGuardadas } from '../../../lib/miniaturasGuardadas'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['curador', 'administrador']
const POR_PAGINA = 60
const MAXIMO_POR_PEDIDO = 200 // o limite do servidor (GET /curation/pending)

interface Item {
  orthanc_reference_id: number
  tipo_preliminar: string | null
}

async function lerErro(r: Response, padrao: string): Promise<string> {
  try {
    const corpo = await r.json()
    if (typeof corpo?.detail === 'string') return corpo.detail
  } catch {
    // sem corpo legivel
  }
  return padrao
}

export default function TriagemPage() {
  const router = useRouter()
  const t = useTranslations('Triagem')
  const tm = useTranslations('ModalidadeFila')
  const tComum = useTranslations('Comum')
  const [grupo, setGrupo] = useState('intraoral')
  const [itens, setItens] = useState<Item[]>([])
  const [total, setTotal] = useState(0)
  const [porTipo, setPorTipo] = useState<Record<string, number>>({})
  const [carregando, setCarregando] = useState(true)
  const [selecionadas, setSelecionadas] = useState<number[]>([])
  const [marcando, setMarcando] = useState(false)
  const [destino, setDestino] = useState('') // celular: a modalidade escolhida na lista, antes de "Aplicar"
  const [aviso, setAviso] = useState('')
  // o botao usado some ou desliga logo depois do clique: o foco do teclado vai para o proximo passo, e nao para o alto da pagina
  const botaoTodas = useRef<HTMLButtonElement>(null)
  const botaoLimpar = useRef<HTMLButtonElement>(null)
  const linhaAviso = useRef<HTMLParagraphElement>(null)
  const botaoUsado = useRef<HTMLElement | null>(null)
  const barra = useRef<HTMLDivElement>(null)
  const pedidoRef = useRef(0)
  const vizinha = useRef<number | null>(null) // a imagem que fica ao lado das ultimas marcadas: o Tab continua dela (RDX-292)
  const [erro, setErro] = useState('')
  const [cargaFalhou, setCargaFalhou] = useState<[string, number, number] | null>(null) // o que pedir de novo
  const [ampliada, setAmpliada] = useState<number | null>(null)
  const guardadas = useMiniaturasGuardadas()

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/curadoria/triagem')
      return
    }
    const doEndereco = new URLSearchParams(window.location.search).get('tipo')
    const inicial = doEndereco && ORDEM_MODALIDADES.includes(doEndereco as (typeof ORDEM_MODALIDADES)[number]) ? doEndereco : 'intraoral'
    setGrupo(inicial)
    void carregar(inicial)
  })

  // resposta da marcacao: deu certo, o foco vai para o aviso; deu erro, volta ao botao usado.
  // So quando ele se perdeu: quem ja seguiu trabalhando fica onde esta
  useEffect(() => {
    const ativo = document.activeElement
    if (ativo && ativo !== document.body && !(ativo as HTMLButtonElement).disabled) return
    if (aviso) linhaAviso.current?.focus({ preventScroll: true })
    else if (erro) botaoUsado.current?.focus({ preventScroll: true })
  }, [aviso, erro])

  function selecionarTodas() {
    setAviso('')
    setErro('')
    flushSync(() => setSelecionadas(itens.map((i) => i.orthanc_reference_id)))
    if (!botaoTodas.current?.offsetParent) botaoLimpar.current?.focus() // no celular ele some
  }

  function limparSelecao() {
    setAviso('')
    setErro('')
    flushSync(() => setSelecionadas([]))
    botaoTodas.current?.focus()
  }

  useEffect(() => {
    if (ampliada === null) return
    function aoTeclar(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setAmpliada(null)
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [ampliada])

  /** `quantas`: so ao reler a lista depois de marcar, para quem usou "Carregar mais" nao voltar as primeiras (RDX-293) */
  async function carregar(tipo: string, skip = 0, quantas = POR_PAGINA) {
    setCarregando(true)
    setErro('')
    setCargaFalhou(null)
    if (skip) setAviso('')
    const vez = ++pedidoRef.current // a resposta de um grupo que a pessoa ja deixou nao entra na lista do outro
    const novos: Item[] = []
    let dados: { itens?: Item[]; total_pendentes?: number; por_tipo?: Record<string, number> } = {}
    do {
      const limite = Math.min(MAXIMO_POR_PEDIDO, quantas - novos.length)
      const r = await fetchOuNulo(`${API}/curation/pending?skip=${skip + novos.length}&limit=${limite}&tipo=${encodeURIComponent(tipo)}`, {
        credentials: 'include',
      })
      if (!r || !r.ok) {
        const motivo = r ? await lerErro(r, t('erroCarregar')) : tComum('semConexao')
        if (vez !== pedidoRef.current) return
        setErro(motivo)
        setCargaFalhou([tipo, skip, quantas])
        setCarregando(false)
        return
      }
      dados = await r.json()
      if (vez !== pedidoRef.current) return
      novos.push(...(dados.itens ?? []))
      if ((dados.itens?.length ?? 0) < limite) break // acabou
    } while (novos.length < quantas)
    setItens((atuais) => (skip ? [...atuais, ...novos] : novos))
    setTotal(dados.total_pendentes ?? 0)
    setPorTipo(dados.por_tipo ?? {})
    setCarregando(false)
  }

  /** o botao some no clique: em "Carregar mais", o foco fica na ultima imagem da tela, e nao volta ao alto */
  function tentarCarregar(pedido: [string, number, number]) {
    if (pedido[1]) document.querySelector<HTMLElement>(`[data-imagem="${itens.at(-1)?.orthanc_reference_id}"]`)?.focus({ preventScroll: true })
    void carregar(...pedido)
  }

  function trocarGrupo(tipo: string) {
    setGrupo(tipo)
    setSelecionadas([])
    setItens([]) // as do grupo de antes nao podem ser marcadas enquanto a lista nova nao chega (RDX-294)
    setTotal(0)
    setDestino('')
    setAviso('')
    window.history.replaceState(null, '', `${window.location.pathname}?tipo=${encodeURIComponent(tipo)}`)
    void carregar(tipo)
  }

  function alternar(id: number) {
    // a pessoa seguiu: o aviso preso na barra devolve o espaco as imagens
    setAviso('')
    setErro('')
    setSelecionadas((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  // o grupo mostrado e uma modalidade de verdade (nao "intraoral" nem
  // "nao informado"): a acao e CORRIGIR, movendo para a modalidade certa
  const grupoEModalidade = (TIPOS_EXAME as readonly string[]).includes(grupo)

  async function marcar(tipo: string) {
    if (!selecionadas.length) return
    botaoUsado.current = document.activeElement as HTMLElement | null
    const ficam = itens.map((i) => i.orthanc_reference_id)
    const ultima = Math.max(...selecionadas.map((id) => ficam.indexOf(id)))
    const livre = (id: number) => !selecionadas.includes(id)
    vizinha.current = ficam.slice(ultima + 1).find(livre) ?? ficam.slice(0, ultima).findLast(livre) ?? null
    setMarcando(true)
    setErro('')
    setCargaFalhou(null)
    setAviso('')
    const ids = [...selecionadas].sort((a, b) => a - b)
    const r = await fetchOuNulo(`${API}/curation/triagem`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orthanc_reference_ids: ids, tipo }),
    })
    setMarcando(false)
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      setErro(await lerErro(r, t('erroMarcar')))
      return
    }
    const d = await r.json()
    setAviso(t(grupoEModalidade ? 'movidas' : 'marcadas', { n: d.alteradas, tipo: tm(tipo) }))
    setSelecionadas([])
    setDestino('')
    setItens((atuais) => atuais.filter((i) => !ids.includes(i.orthanc_reference_id))) // ja sairam deste grupo
    void carregar(grupo, 0, Math.max(POR_PAGINA, itens.length))
  }

  // pelo teclado, a imagem com foco nao pode ficar atras da barra presa
  function mostrarFocada(e: FocusEvent<HTMLElement>) {
    if (!e.target.matches(':focus-visible') || !barra.current) return
    e.target.style.scrollMarginTop = `calc(var(--altura-topo, 0px) + ${barra.current.offsetHeight + 8}px)`
    e.target.scrollIntoView?.({ block: 'nearest' })
  }

  function tabDoAviso(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Tab' || e.shiftKey) return
    const alvo = document.querySelector<HTMLElement>(`[data-imagem="${vizinha.current}"]`)
    if (!alvo) return
    e.preventDefault()
    alvo.focus({ preventScroll: true })
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (verificando) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  // "intraoral" e "nao informado" sempre (sao os grupos a separar); os
  // demais quando houver imagens (para corrigir um tipo, se preciso)
  const grupos = ORDEM_MODALIDADES.filter(
    (m) => m === grupo || m === 'intraoral' || m === 'nao_informado' || (porTipo[m] ?? 0) > 0,
  )

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="min-w-0 flex-1 space-y-5 overflow-x-clip p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="titulo-pagina tela-entra">
                {t('tituloPrefixo')} <span className="text-brand dark:text-brand-300">{t('tituloDestaque')}</span>
              </h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('explica')}</p>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('explicaCorrigir')}</p>
            </div>
            <Link href="/curadoria" className="rounded-lg border border-base-border px-3 py-1.5 text-sm text-ink hover:bg-white/5">
              {t('voltar')}
            </Link>
          </div>

          {/* barra de acoes presa no topo ao rolar */}
          <div ref={barra} className="barra-presa">
          <div data-barra-grade className="flex flex-wrap items-center gap-3 rounded-xl border border-base-border bg-base-surface/95 p-3 backdrop-blur compacta:gap-y-1.5 compacta:p-2 max-[340px]:gap-y-0.5!">
            <label className="flex min-w-0 max-w-full items-center gap-2 text-sm text-ink-2">
              <span className="compacta:sr-only">{t('mostrar')}</span>
              <select
                value={grupo}
                disabled={marcando} // trocar no meio do envio trazia a lista do grupo de antes
                onChange={(e) => trocarGrupo(e.target.value)}
                className="min-w-0 rounded-lg border border-base-border bg-base-surface2 px-2 py-1 text-sm max-[420px]:px-1 max-[420px]:text-[13px] text-ink"
              >
                {grupos.map((m) => (
                  <option key={m} value={m}>
                    {tm('opcao', { nome: tm(m), total: porTipo[m] ?? 0 })}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" ref={botaoTodas} onClick={selecionarTodas} disabled={!itens.length} className={`text-sm text-brand-300 hover:underline disabled:opacity-40 ${selecionadas.length === itens.length ? 'compacta:hidden' : ''}`}>
              {t('selecionarTodas')}
            </button>
            {selecionadas.length > 0 && (
              <>
                <span className="text-sm font-medium text-ink">{t('selecionadas', { n: selecionadas.length })}</span>
                <button type="button" ref={botaoLimpar} onClick={limparSelecao} className="text-sm text-slate-400 hover:underline">
                  {t('limpar')}
                </button>
              </>
            )}
            <div role="group" aria-label={t('marcarComo')} className="ml-auto flex flex-wrap items-center gap-2 compacta:ml-0 compacta:gap-y-0.5 max-sm:w-full">
              <span aria-hidden="true" className="text-xs text-ink-2 max-[420px]:w-full">
                {grupoEModalidade ? t('moverPara') : t('marcarComoCurto')}
              </span>
              {/* abrindo uma modalidade (ex.: Interproximal), as imagens que nao
                  sao dela sao movidas para a certa - o botao dela mesma sai */}
              {TIPOS_EXAME.filter((tipo) => tipo !== grupo).map((tipo) => (
                <button
                  key={tipo}
                  type="button"
                  disabled={!selecionadas.length || marcando}
                  onClick={() => void marcar(tipo)}
                  className="compacta:hidden rounded-lg border border-brand/50 bg-brand/10 px-3 py-1.5 text-sm font-medium text-brand-texto hover:bg-brand-hover/20 disabled:opacity-40"
                >
                  {tm(tipo)}
                </button>
              ))}
              {/* celular: os botoes ocupavam quase a tela (RDX-264). A lista mostra todas as opcoes, e so vale com
                  "Aplicar": trocar o tipo de um lote nao pode depender de um toque por engano */}
              <span className="hidden min-w-0 max-w-full flex-wrap items-center gap-1.5 compacta:flex">
                <select
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                  disabled={!selecionadas.length || marcando}
                  aria-label={t('marcarComo')}
                  className="min-w-0 max-w-full rounded-lg border border-base-border bg-base-surface2 px-2 py-1 text-sm max-[340px]:px-1 max-[340px]:text-[13px] text-ink disabled:opacity-40"
                >
                  <option value="">{t('escolha')}</option>
                  {TIPOS_EXAME.filter((tipo) => tipo !== grupo).map((tipo) => <option key={tipo} value={tipo}>{tm(tipo)}</option>)}
                </select>
                <button
                  type="button"
                  disabled={!destino || destino === grupo || !selecionadas.length || marcando}
                  onClick={() => void marcar(destino)}
                  className="shrink-0 rounded-lg border border-brand/50 bg-brand/10 px-2 py-1 text-sm font-medium text-brand-texto disabled:opacity-40"
                >
                  {t('aplicar')}
                </button>
              </span>
            </div>
          </div>
          {/* RDX-291: a resposta fica presa com a barra: aparece onde a pessoa estiver, sem tirar ela do lugar na lista */}
          {aviso && (
            <p ref={linhaAviso} tabIndex={-1} onKeyDown={tabDoAviso} role="status" className="mt-2 rounded-lg border border-emerald-500/40 bg-base-surface px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
              {aviso}
            </p>
          )}
          {erro && (
            <p role="alert" className="mt-2 rounded-lg border border-red-500/40 bg-base-surface px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {erro}
              {cargaFalhou && (
                <button type="button" onClick={() => tentarCarregar(cargaFalhou)} className="ml-2 font-semibold underline">
                  {tComum('tentarDeNovo')}
                </button>
              )}
            </p>
          )}
          </div>

          {carregando && itens.length === 0 && <p role="status" className="text-sm text-slate-400">{tComum('carregando')}</p>}
          {!carregando && itens.length === 0 && !erro && <p className="text-sm text-slate-400">{t('vazio')}</p>}

          <ul onFocus={mostrarFocada} className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {itens.map((item) => {
              const id = item.orthanc_reference_id
              const marcada = selecionadas.includes(id)
              return (
                <li key={id} className="relative">
                  <button
                    type="button"
                    aria-pressed={marcada}
                    data-imagem={id}
                    aria-label={t('imagem', { id })}
                    onClick={() => alternar(id)}
                    className={`block w-full overflow-hidden rounded-xl border-2 bg-black transition ${
                      marcada ? 'border-brand-300 ring-2 ring-brand-300/50' : 'border-base-border hover:border-brand-hover/50'
                    }`}
                  >
                    <MiniaturaFila orthancReferenceId={id} tamanho="ampliada" guardadas={guardadas} alt={t('imagem', { id })} className="aspect-square w-full object-contain" />
                    {marcada && (
                      <span aria-hidden="true" className="absolute left-2 top-2 rounded-full bg-brand-300 px-1.5 text-xs font-bold text-black">
                        ✓
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmpliada(id)}
                    aria-label={t('ampliar', { id })}
                    title={t('ampliar', { id })}
                    className="absolute bottom-2 right-2 rounded-full bg-black/70 px-2 py-0.5 text-xs text-white hover:bg-black"
                  >
                    ⤢
                  </button>
                </li>
              )
            })}
          </ul>

          {itens.length < total && (
            <button
              type="button"
              disabled={carregando || marcando}
              onClick={() => void carregar(grupo, itens.length)}
              className="rounded-lg border border-base-border px-4 py-2 text-sm text-ink hover:bg-white/5"
            >
              {t('carregarMais', { faltam: total - itens.length })}
            </button>
          )}
        </main>
      </div>

      {ampliada !== null && (
        // fundo escuro: clicar fora fecha (pelo teclado, Esc fecha a janela)
        <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" onClick={() => setAmpliada(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t('imagem', { id: ampliada })}
            className="flex max-h-full w-full max-w-4xl flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <MiniaturaFila naHora orthancReferenceId={ampliada} alt={t('ampliada', { id: ampliada })} className="max-h-[85vh] w-full object-contain" />
            <button type="button" onClick={() => setAmpliada(null)} className="self-end rounded-lg bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20">
              {t('fechar')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
