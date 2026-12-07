'use client'

// REVISAO INDEPENDENTE DAS LIGACOES AO DeCS (fase F6 - 07/12/2026).
// Para medir a concordancia (kappa de Cohen) entre a professora e um segundo
// revisor. A revisao e CEGA: cada pessoa ve so o termo do Radix e o
// descritor do DeCS (codigo e nome oficial) e escolhe uma de 6 respostas,
// sem ver o tipo proposto, a decisao oficial nem a resposta dos outros.
// Uma ligacao por vez; teclas 1 a 6 escolhem a resposta.
// O administrador ve, embaixo, a concordancia (so numeros agregados).
// API: backend/app/modules/vocabulario_ligacao_router.py (revisao-independente).

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['administrador', 'curador']
const CATEGORIAS = ['exactMatch', 'closeMatch', 'broadMatch', 'narrowMatch', 'relatedMatch', 'rejeitar'] as const
type Categoria = (typeof CATEGORIAS)[number]

type Item = {
  id: number
  termo: string
  descritor: string
  nome_oficial: Record<string, string>
  meu_parecer: { categoria: Categoria; comentario: string | null } | null
}
type Lista = { edicao: string | null; total_geral: number; respondidas: number; total: number; itens: Item[] }
type Kappa = { itens: number; concordancia: number | null; kappa: number | null; leitura: string | null }
type Concordancia = {
  edicao: string | null
  ligacoes: number
  revisores: { nome: string; respondidas: number }[]
  pares: { revisor_a: string; revisor_b: string; seis_categorias: Kappa; aceitar_ou_rejeitar: Kappa }[]
}

export default function RevisaoIndependentePage() {
  const router = useRouter()
  const t = useTranslations('RevisaoIndependente')
  const tComum = useTranslations('Comum')
  const [pronto, setPronto] = useState(false)
  const [ehAdmin, setEhAdmin] = useState(false)
  const [filtro, setFiltro] = useState<'pendentes' | 'respondidas'>('pendentes')
  const [lista, setLista] = useState<Lista | null>(null)
  const [indice, setIndice] = useState(0)
  const [escolha, setEscolha] = useState<Categoria | null>(null)
  const [comentario, setComentario] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [concordancia, setConcordancia] = useState<Concordancia | null>(null)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/vocabulario/revisao-independente')
      return
    }
    setEhAdmin(sessao.perfil === 'administrador')
    setPronto(true)
  })

  const carregar = useCallback(async () => {
    setErro('')
    const r = await fetchOuNulo(`${API}/vocabulario/revisao-independente?filtro=${filtro}&limit=100`, { credentials: 'include' })
    if (!r?.ok) {
      setErro(t('erroCarregar'))
      return
    }
    const d: Lista = await r.json()
    setLista(d)
    setIndice(0)
    const primeiro = d.itens[0]
    setEscolha(primeiro?.meu_parecer?.categoria ?? null)
    setComentario(primeiro?.meu_parecer?.comentario ?? '')
  }, [filtro, t])

  const carregarConcordancia = useCallback(async () => {
    const r = await fetchOuNulo(`${API}/vocabulario/revisao-independente/concordancia`, { credentials: 'include' })
    if (r?.ok) setConcordancia(await r.json())
  }, [])

  useEffect(() => {
    if (!pronto) return
    void carregar()
    if (ehAdmin) void carregarConcordancia()
  }, [pronto, ehAdmin, carregar, carregarConcordancia])

  const item = lista?.itens[indice] ?? null

  function irPara(i: number) {
    const alvo = lista?.itens[i]
    if (!alvo) return
    setIndice(i)
    setEscolha(alvo.meu_parecer?.categoria ?? null)
    setComentario(alvo.meu_parecer?.comentario ?? '')
  }

  async function salvar() {
    if (!item || !escolha || salvando) return
    setSalvando(true)
    setErro('')
    const r = await fetchOuNulo(`${API}/vocabulario/revisao-independente/${item.id}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ categoria: escolha, comentario: comentario.trim() || undefined }),
    })
    setSalvando(false)
    if (!r?.ok) {
      setErro(t('erroSalvar'))
      return
    }
    const parecer = { categoria: escolha, comentario: comentario.trim() || null }
    setLista((l) => {
      if (!l) return l
      const jaTinha = l.itens[indice]?.meu_parecer !== null
      return {
        ...l,
        respondidas: l.respondidas + (jaTinha ? 0 : 1),
        itens: l.itens.map((x, i) => (i === indice ? { ...x, meu_parecer: parecer } : x)),
      }
    })
    if (ehAdmin) void carregarConcordancia()
    if (lista && indice + 1 < lista.itens.length) irPara(indice + 1)
    else void carregar()
  }

  // teclas 1-6 escolhem; Enter salva (fora de campos de texto)
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null
      if (alvo && ['TEXTAREA', 'INPUT', 'SELECT'].includes(alvo.tagName)) return
      const n = Number(e.key)
      if (n >= 1 && n <= CATEGORIAS.length) {
        setEscolha(CATEGORIAS[n - 1])
        e.preventDefault()
      } else if (e.key === 'Enter' && escolha) {
        e.preventDefault()
        void salvar()
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const caixa = 'rounded-2xl border border-base-border bg-base-surface p-5'
  const formatar = (x: number | null) => (x === null ? '—' : x.toFixed(2))

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex flex-1 flex-col">
        <Topbar />
        <main className="flex-1 space-y-5 overflow-y-auto p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">{t('sobretitulo')}</p>
            <h1 className="titulo-pagina tela-entra">{t('titulo')}</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('subtitulo')}</p>
            <Link href="/vocabulario/ligacoes" className="mt-2 inline-block text-sm text-teal-700 underline dark:text-teal-300">
              {t('verCuradoria')}
            </Link>
          </div>

          {lista && lista.edicao === null && <p className={`${caixa} text-sm text-slate-400`}>{t('semEdicao')}</p>}

          {lista && lista.edicao !== null && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-ink" data-teste="progresso">
                  {t('progresso', { feitas: lista.respondidas, total: lista.total_geral })}
                </p>
                <div
                  className="h-2 w-48 overflow-hidden rounded-full bg-slate-500/20"
                  role="progressbar"
                  aria-label={t('progressoRotulo')}
                  aria-valuemin={0}
                  aria-valuemax={lista.total_geral}
                  aria-valuenow={lista.respondidas}
                >
                  <div className="h-full bg-brand" style={{ width: `${lista.total_geral ? (100 * lista.respondidas) / lista.total_geral : 0}%` }} />
                </div>
                <div role="tablist" aria-label={t('filtros')} className="flex gap-2">
                  {(['pendentes', 'respondidas'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="tab"
                      aria-selected={filtro === f}
                      onClick={() => setFiltro(f)}
                      className={`rounded-full border px-3 py-1 text-sm ${
                        filtro === f ? 'border-brand bg-brand/15 font-medium text-ink' : 'border-base-border text-slate-400 hover:border-brand'
                      }`}
                    >
                      {t(`filtro.${f}`)}
                    </button>
                  ))}
                </div>
              </div>

              {erro && (
                <p className="text-sm text-red-400" role="alert">
                  {erro}
                </p>
              )}

              {!item ? (
                <p className={`${caixa} text-sm text-slate-400`}>{filtro === 'pendentes' ? t('tudoFeito') : t('nadaRespondido')}</p>
              ) : (
                <section className={`${caixa} max-w-3xl space-y-4`} aria-label={t('itemRotulo')} data-teste="item-revisao">
                  <p className="text-xs text-slate-500">{t('posicao', { atual: indice + 1, total: lista.itens.length })}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-slate-400">{t('termoRadix')}</p>
                      <p className="text-lg font-semibold text-ink">{item.termo}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-400">{t('descritorDecs')}</p>
                      <p className="text-lg font-semibold text-ink">
                        {item.nome_oficial.pt ?? '—'} <span className="font-mono text-sm text-slate-400">{item.descritor}</span>
                      </p>
                      {item.nome_oficial.en && (
                        <p className="text-sm text-slate-400" lang="en">
                          {item.nome_oficial.en}
                        </p>
                      )}
                    </div>
                  </div>

                  <fieldset disabled={salvando}>
                    <legend className="mb-2 text-sm text-ink">{t('pergunta')}</legend>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {CATEGORIAS.map((c, i) => (
                        <label
                          key={c}
                          className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
                            escolha === c ? 'border-brand bg-brand/10 text-ink' : 'border-base-border text-slate-300 hover:border-brand'
                          }`}
                        >
                          <input type="radio" name="categoria" value={c} checked={escolha === c} onChange={() => setEscolha(c)} className="mt-0.5" />
                          <span>
                            <kbd className="mr-1 rounded border border-base-border px-1 font-mono text-[10px]">{i + 1}</kbd>
                            {t(`categorias.${c}`)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <label className="block text-sm text-ink">
                    {t('comentario')}
                    <textarea
                      className="mt-1 min-h-[3.5rem] w-full rounded-lg border border-teal-500/40 bg-teal-100/70 px-2.5 py-1.5 text-sm text-ink dark:bg-teal-600/20"
                      maxLength={1000}
                      value={comentario}
                      onChange={(e) => setComentario(e.target.value)}
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!escolha || salvando}
                      onClick={() => void salvar()}
                      className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50"
                    >
                      {t('salvarProxima')}
                    </button>
                    <button
                      type="button"
                      disabled={indice === 0}
                      onClick={() => irPara(indice - 1)}
                      className="rounded-lg border border-base-border px-3 py-1.5 text-sm text-slate-300 disabled:opacity-40"
                    >
                      ← {t('anterior')}
                    </button>
                    <button
                      type="button"
                      disabled={indice + 1 >= lista.itens.length}
                      onClick={() => irPara(indice + 1)}
                      className="rounded-lg border border-base-border px-3 py-1.5 text-sm text-slate-300 disabled:opacity-40"
                    >
                      {t('pular')} →
                    </button>
                    <span className="text-xs text-slate-500">{t('dicaTeclas')}</span>
                  </div>
                  <p className="text-xs text-slate-500">{t('cega')}</p>
                </section>
              )}
            </>
          )}

          {ehAdmin && concordancia && concordancia.edicao && (
            <section className={`${caixa} max-w-3xl`} data-teste="concordancia">
              <h2 className="text-sm font-semibold text-ink">{t('concordanciaTitulo')}</h2>
              <p className="mt-1 text-xs text-slate-400">{t('concordanciaTexto')}</p>
              <ul className="mt-2 text-sm text-slate-300">
                {concordancia.revisores.map((r) => (
                  <li key={r.nome}>{t('revisorLinha', { nome: r.nome, feitas: r.respondidas, total: concordancia.ligacoes })}</li>
                ))}
              </ul>
              {concordancia.pares.length === 0 ? (
                <p className="mt-2 text-sm text-slate-400">{t('precisaDois')}</p>
              ) : (
                <table className="mt-3 w-full text-left text-sm">
                  <thead className="text-xs text-slate-400">
                    <tr className="border-b border-base-border">
                      <th className="py-1.5 pr-2 font-medium">{t('col.par')}</th>
                      <th className="py-1.5 pr-2 text-right font-medium">{t('col.itens')}</th>
                      <th className="py-1.5 pr-2 text-right font-medium">{t('col.kappa6')}</th>
                      <th className="py-1.5 text-right font-medium">{t('col.kappa2')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {concordancia.pares.map((p) => (
                      <tr key={`${p.revisor_a}-${p.revisor_b}`} className="border-b border-base-border/60 last:border-0">
                        <td className="py-1.5 pr-2 text-ink">
                          {p.revisor_a} × {p.revisor_b}
                        </td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">{p.seis_categorias.itens}</td>
                        <td className="py-1.5 pr-2 text-right tabular-nums">
                          {formatar(p.seis_categorias.kappa)}
                          {p.seis_categorias.leitura && <span className="ml-1 text-xs text-slate-400">({t(`leitura.${p.seis_categorias.leitura}`)})</span>}
                        </td>
                        <td className="py-1.5 text-right tabular-nums">
                          {formatar(p.aceitar_ou_rejeitar.kappa)}
                          {p.aceitar_ou_rejeitar.leitura && (
                            <span className="ml-1 text-xs text-slate-400">({t(`leitura.${p.aceitar_ou_rejeitar.leitura}`)})</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-2 text-[11px] text-slate-500">{t('referencia')}</p>
            </section>
          )}
        </main>
      </div>
    </div>
  )
}
