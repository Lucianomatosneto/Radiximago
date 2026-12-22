'use client'

// "IMAGENS ENVIADAS POR MIM" EM GRADE (pedido do video, 22/11/2026), usada
// em Minhas imagens. Mesmo padrao das outras telas: quadrados numerados com a
// situacao, caixa de selecao, "i" (informacoes) e lupa (abrir no
// visualizador). A barra fica presa no topo enquanto a grade esta na tela e
// tem as acoes alinhadas ao lado de "Ver selecionadas":
// - equipe (professor, curador, administrador): Enviar a pessoas ou grupos
//   (so grupos do proprio usuario - o servidor confere);
// - imagens "so para mim" ou devolvidas: Enviar para analise e Retirar;
// - Ver selecionadas: abre o visualizador com as selecionadas juntas.
// Cada acao chama as rotas que ja existiam, uma por imagem
// (backend/app/modules/envios_router.py), que conferem dono e perfil.
// O filtro por tipo vem da tela (filtroTipo); imagem sem tipo conhecido so
// aparece em "Todos".
// modo "recebidas" (Compartilhadas comigo, 22/11/2026): o que colegas me
// enviaram - mesma grade, "i" com quem enviou, as novas viram "vistas" ao
// abrir, e a unica acao e "Ver selecionadas". Sem nenhuma, a secao some.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import MiniaturaFila from '../MiniaturaFila'
import { useConfirmacao } from '../useConfirmacao'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import AcoesSelecao from '../pesquisa/AcoesSelecao'
import PedirSegundaOpiniaoLote from '../segundaOpiniao/PedirSegundaOpiniaoLote'
import VisorEnviosNativo, { type ItemEnvioVisor } from './VisorEnviosNativo'
import type { ItemImpressao } from '../impressao/MenuImpressao'

const API = process.env.NEXT_PUBLIC_API_URL

type Situacao = 'so_para_mim' | 'devolvida' | 'em_analise' | 'na_fila' | 'no_banco'

// 20/12/2026 (v6 Secao 7): um evento datado da linha do tempo da imagem enviada.
type EventoHistorico = { acao: string; quando: string | null }
type Item = {
  id: number
  situacao: Situacao
  enviado_por?: string | null
  nova?: boolean
  analista: string | null
  analise_nota: string | null
  devolucao_nota: string | null
  viewer_url: string | null
  enviada_para?: number
  em_volume?: boolean
  cortes?: number
  tipo_radiografia?: string | null
}
type Analista = { id: number; nome: string; perfil: string }

const CORES: Record<Situacao, string> = {
  so_para_mim: 'bg-slate-700/90 text-white',
  devolvida: 'bg-amber-600/90 text-white',
  em_analise: 'bg-sky-700/90 text-white',
  na_fila: 'bg-violet-700/90 text-white',
  no_banco: 'bg-emerald-700/90 text-white',
}
const DO_DONO: Situacao[] = ['so_para_mim', 'devolvida']

export default function GradeEnvios({
  filtroTipo,
  modo = 'meus',
  podeCurar = false,
}: {
  filtroTipo: string | null
  modo?: 'meus' | 'recebidas'
  /** curador/administrador: habilita "Pedir segunda opinião" nas minhas imagens */
  podeCurar?: boolean
}) {
  const meus = modo === 'meus'
  const t = useTranslations('EnviarImagem.lista')
  const tGrade = useTranslations('EnviarImagem.grade')
  const tComum = useTranslations('Comum')
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao()
  const [itens, setItens] = useState<Item[] | null>(null)
  const [analistas, setAnalistas] = useState<Analista[]>([])
  const [selecionados, setSelecionados] = useState<number[]>([])
  const [painel, setPainel] = useState<'analise' | null>(null)
  const [analista, setAnalista] = useState('')
  const [recado, setRecado] = useState('')
  const [info, setInfo] = useState<number | null>(null)
  // 20/12/2026 (v6 Secao 7): linha do tempo da imagem enviada (so no "i", so para o dono)
  const [historico, setHistorico] = useState<Record<number, EventoHistorico[]>>({})
  const locale = useLocale()
  const [ocupado, setOcupado] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  // visor nativo das selecionadas (substitui o antigo "abrir no OHIF")
  const [visor, setVisor] = useState<{ itens: ItemEnvioVisor[]; indice: number } | null>(null)

  const carregar = useCallback(async () => {
    const r = await fetchOuNulo(`${API}/envios/${meus ? 'meus' : 'recebidas'}`, { credentials: 'include' })
    const lista: Item[] = r && r.ok ? ((await r.json()).itens ?? []) : []
    setItens(lista)
    // recebidas: ao abrir a tela, as novas passam a "vistas"
    if (!meus && lista.some((i) => i.nova)) {
      fetch(`${API}/envios/recebidas/vistas`, { method: 'POST', credentials: 'include' }).catch(() => undefined)
    }
  }, [meus])

  useEffect(() => {
    void carregar()
    if (!meus) return
    fetch(`${API}/envios/analistas`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { pessoas: [] }))
      .then((d) => setAnalistas(d.pessoas ?? []))
      .catch(() => setAnalistas([]))
  }, [carregar, meus])

  // carrega a linha do tempo quando o dono abre o "i" de uma imagem (uma vez)
  useEffect(() => {
    if (!meus || info === null || historico[info] !== undefined) return
    const alvo = info
    let vivo = true
    void fetchOuNulo(`${API}/envios/${alvo}/historico`, { credentials: 'include' }).then(async (r) => {
      const eventos: EventoHistorico[] = r && r.ok ? ((await r.json()).eventos ?? []) : []
      if (vivo) setHistorico((h) => ({ ...h, [alvo]: eventos }))
    })
    return () => { vivo = false }
  }, [meus, info, historico])

  const visiveis = useMemo(
    () => (itens ?? []).filter((i) => !filtroTipo || i.tipo_radiografia === filtroTipo),
    [itens, filtroTipo],
  )
  // a selecao so vale para o que esta na tela (o filtro pode esconder)
  useEffect(() => {
    setSelecionados((atual) => atual.filter((id) => visiveis.some((i) => i.id === id)))
  }, [visiveis])

  const escolhidos = visiveis.filter((i) => selecionados.includes(i.id))
  const temSelecao = escolhidos.length > 0
  const todasDoDono = meus && temSelecao && escolhidos.every((i) => DO_DONO.includes(i.situacao))
  // itens das selecionadas para a barra de ações comum (salvar como, imprimir,
  // e-mail, compartilhar com pessoas/grupos) - o número é a posição na grade
  const itensImpressao: ItemImpressao[] = useMemo(
    () =>
      visiveis
        .map((i, n) => ({ i, numero: n + 1 }))
        .filter(({ i }) => selecionados.includes(i.id))
        .map(({ i, numero }) => ({ curation_id: i.id, numero, tipo_radiografia: i.tipo_radiografia ?? null })),
    [visiveis, selecionados],
  )

  function alternar(id: number) {
    setSelecionados((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]))
  }

  /** Chama a mesma rota para cada selecionada; para no primeiro erro. */
  async function paraCada(caminho: (i: Item) => string, metodo: string, corpo?: object): Promise<number> {
    setErro('')
    setMensagem('')
    setOcupado(true)
    let feitas = 0
    try {
      for (const i of escolhidos) {
        const r = await fetchOuNulo(`${API}${caminho(i)}`, {
          method: metodo,
          credentials: 'include',
          headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
          body: corpo ? JSON.stringify(corpo) : undefined,
        })
        if (!r) {
          setErro(tComum('semConexao'))
          break
        }
        if (!r.ok) {
          let motivo = t('erro')
          try {
            const d = await r.json()
            if (typeof d?.detail === 'string') motivo = d.detail
          } catch {
            // sem corpo
          }
          setErro(motivo)
          break
        }
        feitas += 1
      }
    } finally {
      setOcupado(false)
    }
    if (feitas) {
      setMensagem(tGrade('feito', { n: feitas }))
      setPainel(null)
      setSelecionados([])
      void carregar()
    }
    return feitas
  }

  async function enviarAnalise() {
    await paraCada((i) => `/envios/${i.id}/analise`, 'POST', { analista_id: Number(analista), nota: recado.trim() || null })
    setAnalista('')
    setRecado('')
  }

  // Exclusao POR IMAGEM (17/12/2026): a lixeira em cada quadro, no lugar do
  // antigo botao "Excluir selecionada" em lote. So o dono exclui as proprias
  // imagens ("so para mim", devolvida ou em analise). Mantem a confirmacao,
  // por ser acao destrutiva e auditada.
  function podeExcluir(item: Item): boolean {
    return meus && (item.situacao === 'so_para_mim' || item.situacao === 'devolvida' || item.situacao === 'em_analise')
  }

  async function excluirUma(item: Item) {
    const sim = await pedirConfirmacao({
      titulo: tGrade('retirarTitulo', { n: 1 }),
      texto: tGrade('retirarTexto'),
      botao: tGrade('retirarSim'),
      cancelar: t('cancelar'),
    })
    if (!sim) return
    setErro('')
    setMensagem('')
    setOcupado(true)
    try {
      const r = await fetchOuNulo(`${API}/envios/${item.id}`, { method: 'DELETE', credentials: 'include' })
      if (!r) {
        setErro(tComum('semConexao'))
        return
      }
      if (!r.ok) {
        let motivo = t('erro')
        try {
          const d = await r.json()
          if (typeof d?.detail === 'string') motivo = d.detail
        } catch {
          // sem corpo
        }
        setErro(motivo)
        return
      }
      setMensagem(tGrade('feito', { n: 1 }))
      setSelecionados((a) => a.filter((x) => x !== item.id))
      void carregar()
    } finally {
      setOcupado(false)
    }
  }

  /** monta a lista para o visor nativo a partir de uma lista de envios */
  function paraVisor(lista: Item[]): ItemEnvioVisor[] {
    return lista.map((i, n) => ({ id: i.id, numero: n + 1, viewer_url: i.viewer_url, tipo_radiografia: i.tipo_radiografia ?? null }))
  }

  function verSelecionadas() {
    if (escolhidos.length) setVisor({ itens: paraVisor(escolhidos), indice: 0 })
  }

  if (itens === null) return null
  // recebidas de colegas: sem nenhuma, a secao nem aparece
  if (!meus && !itens.length) return null

  const botao =
    'flex h-8 items-center gap-1.5 rounded-lg border border-base-border bg-base-surface/50 px-3 text-xs text-ink-2 transition hover:border-brand hover:text-brand disabled:opacity-60'

  return (
    <section className="mt-6" data-teste={`grade-envios-${modo}`}>
      <h2 className="mb-1 text-lg font-semibold text-ink">{t(meus ? 'tituloMeus' : 'tituloRecebidas')}</h2>
      <p className="mb-2 text-xs text-ink-2">{t(meus ? 'explicaMeus' : 'explicaRecebidas')}</p>
      {mensagem && <p role="status" className="mb-2 rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-800 dark:text-emerald-300">{mensagem}</p>}
      {erro && <p role="alert" className="mb-2 rounded-lg bg-red-500/10 p-2 text-sm text-red-700 dark:text-red-300">{erro}</p>}

      {!itens.length ? (
        <p className="text-sm text-ink-3">{t('vazioMeus')}</p>
      ) : (
        <>
          {/* barra presa no topo enquanto a grade esta na tela */}
          <div className="sticky top-0 z-30 -mx-6 mb-2 border-b border-base-border/70 bg-base/90 px-6 py-2 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-8 items-center rounded-full bg-brand/10 px-3 text-xs font-medium text-brand">
                {tGrade('quantidade', { n: visiveis.length })}
              </span>
              <button type="button" onClick={() => setSelecionados(visiveis.map((i) => i.id))} className={botao}>
                {tGrade('selecionarTodas', { n: visiveis.length })}
              </button>
              {temSelecao && (
                <button type="button" onClick={() => setSelecionados([])} className={botao}>
                  {tGrade('limpar')}
                </button>
              )}
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {temSelecao && <AcoesSelecao itens={itensImpressao} />}
                {meus && podeCurar && temSelecao && (
                  <PedirSegundaOpiniaoLote curationIds={selecionados} className={botao} onConcluido={() => setSelecionados([])} />
                )}
                {todasDoDono && analistas.length > 0 && (
                  <button type="button" onClick={() => setPainel(painel === 'analise' ? null : 'analise')} aria-expanded={painel === 'analise'} className={botao}>
                    {t('mandarParaAnalise')}
                  </button>
                )}
                {temSelecao && (
                  <button
                    type="button"
                    onClick={verSelecionadas}
                    className="flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-semibold text-white shadow-glow transition hover:bg-brand-hover"
                  >
                    ▶ {tGrade('verSelecionadas', { n: escolhidos.length })}
                  </button>
                )}
              </div>
            </div>

            {painel === 'analise' && todasDoDono && (
              <div className="mt-2 space-y-2 rounded-lg border border-base-border bg-base-surface p-2">
                <select value={analista} onChange={(e) => setAnalista(e.target.value)} aria-label={t('quemAnalisa')}
                        className="w-full rounded border border-base-border bg-base-surface2 px-2 py-1 text-xs text-ink">
                  <option value="">{t('quemAnalisa')}</option>
                  {analistas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select>
                <textarea value={recado} onChange={(e) => setRecado(e.target.value)} maxLength={500} rows={2}
                          placeholder={t('recadoOpcional')} aria-label={t('recadoOpcional')}
                          className="w-full rounded border border-base-border bg-base-surface2 px-2 py-1 text-xs text-ink" />
                <div className="flex gap-2">
                  <button type="button" disabled={ocupado || !analista} onClick={() => void enviarAnalise()}
                          className="rounded bg-brand px-3 py-1 text-xs text-white disabled:opacity-50">{t('enviarAnalise')}</button>
                  <button type="button" onClick={() => setPainel(null)} className="text-xs text-ink-3">{t('cancelar')}</button>
                </div>
              </div>
            )}
          </div>

          {!visiveis.length ? (
            <p className="py-4 text-sm text-ink-3">{tGrade('nenhumDoTipo')}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 pb-2 sm:grid-cols-3 md:grid-cols-5">
              {visiveis.map((item, indice) => {
                const marcada = selecionados.includes(item.id)
                const infoAberta = info === item.id
                // caixa de marcacao e acoes (info/lupa) sao posicionadas por modo:
                // em "Minhas imagens" a caixa fica no topo direito (ao lado da
                // lixeira) e as acoes embaixo; em "Compartilhadas comigo" a caixa
                // vai para o canto inferior direito e as acoes sobem (pedido 17/12).
                const caixaMarcacao = (
                  <label className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-black/70">
                    <input type="checkbox" checked={marcada} onChange={() => alternar(item.id)}
                           aria-label={tGrade('selecionar', { id: item.id })} className="h-3.5 w-3.5 accent-brand" />
                  </label>
                )
                const acoes = (
                  <>
                    <button type="button" onClick={() => setInfo(infoAberta ? null : item.id)} aria-pressed={infoAberta}
                            aria-label={tGrade('info')} title={tGrade('info')}
                            className="flex items-center rounded-full border border-brand/50 bg-black/70 px-1.5 py-0.5 text-brand-300 hover:border-brand">
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 11v6M12 7.5v.5" strokeLinecap="round" />
                      </svg>
                    </button>
                    {item.viewer_url && (
                      <button type="button" onClick={() => setVisor({ itens: paraVisor(visiveis), indice })} aria-label={t('abrir')} title={t('abrir')}
                         className="flex items-center rounded-full border border-brand/50 bg-black/70 px-1.5 py-0.5 text-brand-300 hover:border-brand">
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                          <circle cx="11" cy="11" r="6.5" />
                          <path d="M20 20l-4.2-4.2M11 8.5v5M8.5 11h5" />
                        </svg>
                      </button>
                    )}
                  </>
                )
                return (
                  <div key={item.id} data-cartao-envio className={`relative aspect-square overflow-hidden rounded-lg border bg-black ${marcada ? 'border-brand ring-2 ring-brand/60' : 'border-base-border'}`}>
                    <div role="img" aria-label={t('imagemN', { id: item.id })} className="h-full w-full">
                      <MiniaturaFila orthancReferenceId={item.id} caminho={`/envios/${item.id}/preview`} alt=""
                                     className="h-full w-full bg-black object-contain" />
                    </div>
                    <span className="absolute left-1 top-1 z-10 flex h-5 min-w-5 items-center justify-center rounded-full bg-black/70 px-1 text-[10px] font-semibold text-white">
                      {indice + 1}
                    </span>
                    <div className="absolute right-1 top-1 z-20 flex items-center gap-1">
                      {meus ? (
                        <>
                          {podeExcluir(item) && (
                            <button type="button" onClick={() => void excluirUma(item)} disabled={ocupado}
                                    aria-label={tGrade('excluirUma', { id: item.id })} title={tGrade('excluirUma', { id: item.id })}
                                    className="flex h-5 w-5 items-center justify-center rounded-md bg-black/70 text-red-300 hover:text-red-400 disabled:opacity-50">
                              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M4 7h16M9 7V5h6v2M7 7l1 12h8l1-12M10 11v6M14 11v6" />
                              </svg>
                            </button>
                          )}
                          {caixaMarcacao}
                        </>
                      ) : (
                        acoes
                      )}
                    </div>
                    <div className="absolute bottom-1 left-1 z-10 flex flex-col items-start gap-0.5">
                      {item.em_volume && (item.cortes ?? 1) > 1 && (
                        <span className="rounded bg-sky-700/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">{t('volumeSelo', { cortes: item.cortes ?? 1 })}</span>
                      )}
                      <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${CORES[item.situacao]}`}>{t(`situacoes.${item.situacao}`)}</span>
                    </div>

                    {infoAberta && (
                      <div role="tooltip" className="absolute inset-0 z-10 space-y-1 overflow-y-auto bg-base-surface/95 p-2 pb-8 text-[11px] leading-snug text-ink">
                        <p className="font-semibold">{t('imagemN', { id: item.id })} · {t(`situacoes.${item.situacao}`)}</p>
                        {!meus && item.enviado_por && <p>{t('enviadaPor', { nome: item.enviado_por })}{item.nova ? ` · ${t('nova')}` : ''}</p>}
                        {!!item.enviada_para && <p>{t('enviadaParaN', { n: item.enviada_para })}</p>}
                        {item.situacao === 'em_analise' && item.analista && <p>{t('comQuem', { nome: item.analista })}</p>}
                        {item.analise_nota && <p>“{item.analise_nota}”</p>}
                        {item.situacao === 'devolvida' && item.devolucao_nota && <p>{t('motivoDevolucao')}: “{item.devolucao_nota}”</p>}
                        {meus && historico[item.id] && historico[item.id].length > 0 && (
                          <div className="mt-1 border-t border-base-border pt-1">
                            <p className="font-semibold">{t('historico')}</p>
                            <ol className="space-y-0.5">
                              {historico[item.id].map((ev, i) => (
                                <li key={i} className="flex justify-between gap-2">
                                  <span>{t(`historicoAcoes.${ev.acao}`)}</span>
                                  {ev.quando && <span className="whitespace-nowrap text-ink-2">{new Date(ev.quando).toLocaleDateString(locale)}</span>}
                                </li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="absolute bottom-1 right-1 z-20 flex items-center gap-1">
                      {meus ? acoes : caixaMarcacao}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
      {quadroConfirmacao}
      {visor && (
        <VisorEnviosNativo itens={visor.itens} indiceInicial={visor.indice} onFechar={() => setVisor(null)} />
      )}
    </section>
  )
}
