'use client'

// CURADORIA DAS LIGACOES AO DeCS (DeCS 2026, fase F5 - 07/12/2026).
// O curador (ou a professora, com perfil de curadoria) confere cada ligacao
// "termo do Radix -> descritor do DeCS" criada na fase F3:
//   - escolhe o tipo (igual, proximo, mais amplo, mais especifico, relacionado);
//   - confere e, se preciso, corrige os nomes em ingles, espanhol e frances;
//   - VALIDA (com justificativa opcional) ou REJEITA (a ligacao sai da busca).
// O dado do DeCS nunca muda: so a decisao do Radix, que vai para a auditoria
// com nome e data. API: backend/app/modules/vocabulario_ligacao_router.py.
// Licenca BIR-DIR-317/26: lista paginada (50), so para perfis de curadoria.

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['administrador', 'curador', 'suporte']
const PERFIS_ESCRITA = ['administrador', 'curador']
const POR_PAGINA = 50
const TIPOS = ['exactMatch', 'closeMatch', 'broadMatch', 'narrowMatch', 'relatedMatch'] as const
const FILTROS = ['a_conferir', 'nome_diferente', 'validado', 'rejeitado'] as const
type Filtro = (typeof FILTROS)[number]

type Rotulo = { id: number; idioma: string; rotulo: string; origem: string; situacao: string }
type Ligacao = {
  id: number
  termo_id: number
  termo: string
  descritor: string
  nome_oficial: Record<string, string>
  tipo: string
  situacao: string
  justificativa: string | null
  decidido_por: string | null
  decidido_em: string | null
  rotulos: Rotulo[]
}
type Lista = { edicao: string | null; total: number; contagens: Record<string, number>; itens: Ligacao[] }

async function lerErro(r: Response | null, padrao: string) {
  if (!r) return padrao
  try {
    const d = await r.json()
    if (typeof d?.detail === 'string') return d.detail
  } catch {
    // sem corpo legivel
  }
  return padrao
}

export default function LigacoesDecsPage() {
  const router = useRouter()
  const t = useTranslations('LigacoesDecs')
  const tComum = useTranslations('Comum')
  const [podeEscrever, setPodeEscrever] = useState(false)
  const [pronto, setPronto] = useState(false)
  const [filtro, setFiltro] = useState<Filtro>('a_conferir')
  const [q, setQ] = useState('')
  const [consulta, setConsulta] = useState('')
  const [pagina, setPagina] = useState(0)
  const [lista, setLista] = useState<Lista | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [selecionada, setSelecionada] = useState<Ligacao | null>(null)
  const [tipo, setTipo] = useState<string>('exactMatch')
  const [justificativa, setJustificativa] = useState('')
  const [nomes, setNomes] = useState<Record<number, string>>({})
  const [salvando, setSalvando] = useState(false)

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao((sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/vocabulario/ligacoes')
      return
    }
    setPodeEscrever(PERFIS_ESCRITA.includes(sessao.perfil))
    setPronto(true)
  })

  async function carregar(manterSelecao?: number) {
    setCarregando(true)
    setErro('')
    const params = new URLSearchParams({ filtro, skip: String(pagina * POR_PAGINA), limit: String(POR_PAGINA) })
    if (consulta) params.set('q', consulta)
    const r = await fetchOuNulo(`${API}/vocabulario/ligacoes?${params}`, { credentials: 'include' })
    setCarregando(false)
    if (!r?.ok) {
      setErro(await lerErro(r, t('erroCarregar')))
      return
    }
    const d: Lista = await r.json()
    setLista(d)
    const nova = d.itens.find((i) => i.id === manterSelecao) ?? null
    escolher(nova)
  }

  useEffect(() => {
    if (pronto) void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, filtro, consulta, pagina])

  function escolher(l: Ligacao | null) {
    setSelecionada(l)
    setTipo(l?.tipo ?? 'exactMatch')
    setJustificativa(l?.justificativa ?? '')
    setNomes(Object.fromEntries((l?.rotulos ?? []).map((r) => [r.id, r.rotulo])))
  }

  async function decidir(acao: 'validar' | 'rejeitar') {
    if (!selecionada || salvando) return
    setSalvando(true)
    setErro('')
    setAviso('')
    // 1) nomes corrigidos pela equipe (so os que mudaram)
    if (acao === 'validar') {
      for (const r of selecionada.rotulos) {
        const novo = (nomes[r.id] ?? '').trim()
        if (r.idioma !== 'pt' && novo && novo !== r.rotulo) {
          const resp = await fetchOuNulo(`${API}/vocabulario/rotulos/${r.id}`, {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rotulo: novo, validar: true }),
          })
          if (!resp?.ok) {
            setSalvando(false)
            setErro(await lerErro(resp, t('erroSalvar')))
            return
          }
        }
      }
    }
    // 2) a decisao da ligacao (valida tambem os nomes ainda a conferir)
    const resp = await fetchOuNulo(`${API}/vocabulario/ligacoes/${selecionada.id}/decisao`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acao, tipo: acao === 'validar' ? tipo : undefined, justificativa: justificativa.trim() || undefined }),
    })
    setSalvando(false)
    if (!resp?.ok) {
      setErro(await lerErro(resp, t('erroSalvar')))
      return
    }
    setAviso(acao === 'validar' ? t('validada', { termo: selecionada.termo }) : t('rejeitada', { termo: selecionada.termo }))
    await carregar(selecionada.id)
  }

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!pronto) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const caixa = 'rounded-2xl border border-base-border bg-base-surface p-5'
  const entrada =
    'w-full rounded-lg border border-teal-500/40 bg-teal-100/70 px-2.5 py-1.5 text-sm text-ink outline-hidden focus:border-brand dark:bg-teal-600/20'
  const contagens = lista?.contagens ?? {}
  const total = lista?.total ?? 0
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA))

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex flex-1 flex-col">
        <Topbar />
        <main className="flex-1 space-y-5 overflow-y-auto p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">
                {t('sobretitulo', { edicao: lista?.edicao ?? 'DeCS' })}
              </p>
              <h1 className="titulo-pagina tela-entra">{t('titulo')}</h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('subtitulo')}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Link href="/integracoes/terminologias" className="text-sm text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('verTerminologias')}
              </Link>
              <Link href="/vocabulario/revisao-independente" className="text-sm text-teal-700 underline hover:text-teal-500 dark:text-teal-300">
                {t('verRevisao')}
              </Link>
            </div>
          </div>

          {lista && lista.edicao === null && (
            <p className={`${caixa} text-sm text-slate-400`} role="note">
              {t('semEdicao')}
            </p>
          )}

          <div role="tablist" aria-label={t('filtros')} className="flex flex-wrap gap-2">
            {FILTROS.map((f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filtro === f}
                data-teste={`filtro-${f}`}
                onClick={() => {
                  setFiltro(f)
                  setPagina(0)
                }}
                className={`rounded-full border px-3 py-1 text-sm transition ${
                  filtro === f
                    ? 'border-brand bg-brand/15 font-medium text-ink'
                    : 'border-base-border text-slate-400 hover:border-brand hover:text-ink'
                }`}
              >
                {t(`filtro.${f}`)} · {contagens[f] ?? 0}
              </button>
            ))}
          </div>

          <form
            className="flex max-w-md gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setPagina(0)
              setConsulta(q.trim())
            }}
          >
            <label className="sr-only" htmlFor="busca-ligacoes">
              {t('buscarTermo')}
            </label>
            <input id="busca-ligacoes" className={entrada} value={q} maxLength={100} placeholder={t('buscarTermo')} onChange={(e) => setQ(e.target.value)} />
            <button type="submit" className="rounded-lg border border-base-border px-3 py-1.5 text-sm text-slate-200 hover:border-brand">
              {t('buscar')}
            </button>
          </form>

          {erro && (
            <p className="text-sm text-red-400" role="alert">
              {erro}
            </p>
          )}
          {aviso && (
            <p className="text-sm text-emerald-500" role="status">
              {aviso}
            </p>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <section className={`${caixa} overflow-x-auto p-0`}>
              <table className="w-full text-left text-sm">
                <caption className="sr-only">{t('titulo')}</caption>
                <thead className="text-xs text-slate-400">
                  <tr className="border-b border-base-border">
                    <th className="px-4 py-2.5 font-medium">{t('col.termo')}</th>
                    <th className="px-2 py-2.5 font-medium">{t('col.codigo')}</th>
                    <th className="px-2 py-2.5 font-medium">{t('col.nomeDecs')}</th>
                    <th className="px-2 py-2.5 font-medium">{t('col.tipo')}</th>
                    <th className="px-4 py-2.5 font-medium">{t('col.situacao')}</th>
                  </tr>
                </thead>
                <tbody>
                  {carregando ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        {tComum('carregando')}
                      </td>
                    </tr>
                  ) : (lista?.itens ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        {t('vazio')}
                      </td>
                    </tr>
                  ) : (
                    lista!.itens.map((l) => (
                      <tr
                        key={l.id}
                        aria-selected={selecionada?.id === l.id}
                        className={`cursor-pointer border-b border-base-border/60 last:border-0 ${
                          selecionada?.id === l.id ? 'bg-brand/10' : 'hover:bg-white/5'
                        }`}
                        onClick={() => escolher(l)}
                      >
                        <td className="px-4 py-2">
                          <button type="button" className="text-left font-medium text-ink hover:underline" onClick={() => escolher(l)}>
                            {l.termo}
                          </button>
                        </td>
                        <td className="px-2 py-2 font-mono text-xs text-slate-400">{l.descritor}</td>
                        <td className="px-2 py-2 text-slate-300">{l.nome_oficial.pt ?? '—'}</td>
                        <td className="px-2 py-2 text-slate-300">{t(`tipos.${l.tipo}`)}</td>
                        <td className="px-4 py-2">
                          <Situacao situacao={l.situacao} texto={t(`situacao.${l.situacao}`)} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {paginas > 1 && (
                <div className="flex items-center justify-between border-t border-base-border px-4 py-2 text-xs text-slate-400">
                  <button type="button" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)} className="disabled:opacity-40">
                    ← {t('anterior')}
                  </button>
                  <span>{t('pagina', { atual: pagina + 1, total: paginas })}</span>
                  <button type="button" disabled={pagina + 1 >= paginas} onClick={() => setPagina((p) => p + 1)} className="disabled:opacity-40">
                    {t('proxima')} →
                  </button>
                </div>
              )}
            </section>

            <aside className={`${caixa} h-fit space-y-4`} aria-label={t('selecionada')} data-teste="ligacao-selecionada">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t('selecionada')}</h2>
              {!selecionada ? (
                <p className="text-sm text-slate-400">{t('escolhaUma')}</p>
              ) : (
                <>
                  <div>
                    <p className="text-base font-semibold text-ink">
                      {selecionada.termo} → <span className="font-mono text-sm">{selecionada.descritor}</span>
                    </p>
                    <p className="text-sm text-slate-400">{t('nomeOficial', { nome: selecionada.nome_oficial.pt ?? '—' })}</p>
                    {selecionada.decidido_por && (
                      <p className="mt-1 text-xs text-slate-500">
                        {t('decididoPor', {
                          nome: selecionada.decidido_por,
                          data: selecionada.decidido_em ? new Date(selecionada.decidido_em).toLocaleDateString() : '',
                        })}
                      </p>
                    )}
                  </div>

                  <fieldset disabled={!podeEscrever || salvando}>
                    <legend className="mb-1.5 text-sm text-ink">{t('relacao')}</legend>
                    <div className="space-y-1">
                      {TIPOS.map((tp) => (
                        <label key={tp} className="flex items-start gap-2 text-sm text-slate-300">
                          <input type="radio" name="tipo-ligacao" value={tp} checked={tipo === tp} onChange={() => setTipo(tp)} className="mt-0.5" />
                          <span>
                            {t(`tiposLongos.${tp}`)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset disabled={!podeEscrever || salvando}>
                    <legend className="mb-1.5 text-sm text-ink">{t('nomesIdiomas')}</legend>
                    <div className="space-y-1.5">
                      {selecionada.rotulos
                        .filter((r) => r.idioma !== 'pt')
                        .map((r) => (
                          <div key={r.id} className="flex items-center gap-2">
                            <label htmlFor={`rotulo-${r.id}`} className="w-7 text-xs font-semibold text-slate-400">
                              {r.idioma.toUpperCase()}
                            </label>
                            <input
                              id={`rotulo-${r.id}`}
                              lang={r.idioma}
                              className={entrada}
                              maxLength={200}
                              value={nomes[r.id] ?? ''}
                              onChange={(e) => setNomes((n) => ({ ...n, [r.id]: e.target.value }))}
                            />
                            <Situacao situacao={r.situacao} texto={t(`situacao.${r.situacao}`)} />
                          </div>
                        ))}
                      {selecionada.rotulos.filter((r) => r.idioma !== 'pt').length === 0 && (
                        <p className="text-xs text-slate-500">{t('semNomes')}</p>
                      )}
                    </div>
                  </fieldset>

                  <label className="block text-sm text-ink">
                    {t('justificativa')}
                    <textarea
                      className={`${entrada} mt-1 min-h-[4.5rem]`}
                      maxLength={1000}
                      value={justificativa}
                      disabled={!podeEscrever || salvando}
                      onChange={(e) => setJustificativa(e.target.value)}
                    />
                  </label>

                  {podeEscrever ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={salvando}
                        onClick={() => void decidir('validar')}
                        className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50"
                      >
                        {t('validar')}
                      </button>
                      <button
                        type="button"
                        disabled={salvando}
                        onClick={() => void decidir('rejeitar')}
                        className="rounded-lg border border-red-400/60 px-3 py-1.5 text-sm text-red-500 hover:bg-red-500/10 disabled:opacity-50"
                      >
                        {t('rejeitar')}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">{t('soLeitura')}</p>
                  )}
                  <p className="text-xs text-slate-500">{t('notaRejeitar')}</p>
                </>
              )}
            </aside>
          </div>

          <p className="text-[11px] text-slate-500">{t('credito')}</p>
        </main>
      </div>
    </div>
  )
}

function Situacao({ situacao, texto }: { situacao: string; texto: string }) {
  const cor =
    situacao === 'validado'
      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200'
      : situacao === 'rejeitado'
        ? 'border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-200'
        : 'border-amber-500/50 bg-amber-400/15 text-amber-800 dark:text-amber-100'
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2 text-[11px] ${cor}`}>{texto}</span>
}
