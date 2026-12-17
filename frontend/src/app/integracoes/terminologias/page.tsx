'use client'

// ADMINISTRACAO: TERMINOLOGIAS (DeCS 2026, fase F5 - 07/12/2026).
// Somente leitura: a importacao e a ativacao sao feitas por script, com
// backup (docs/TERMINOLOGIAS.md). A tela mostra a edicao ativa, a licenca,
// o conteudo por idioma, o historico das importacoes (com o SHA-256 de cada
// arquivo) e a situacao das ligacoes ao vocabulario do Radix.
// API: GET /vocabulario/fonte-oficial. Nenhuma tela exporta o vocabulario
// (licenca BIR-DIR-317/26).

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Sidebar from '../../../components/Sidebar'
import Topbar from '../../../components/Topbar'
import AvisoSemConexao from '../../../components/AvisoSemConexao'
import { useVerificarSessao } from '../../../lib/useVerificarSessao'
import { fetchOuNulo } from '../../../lib/fetchSeguro'
import { etiquetaIdioma } from '../../../lib/idioma'

const API = process.env.NEXT_PUBLIC_API_URL
const PERFIS_PERMITIDOS = ['administrador', 'curador', 'suporte']
const ORDEM_IDIOMAS = ['pt', 'en', 'es', 'es-ES', 'fr']
/** es-ES (variante da Espanha) entra so na busca; os outros tambem nas telas */
const SO_BUSCA = new Set(['es-ES'])

type Edicao = {
  sigla: string
  nome: string
  detentor: string
  versao: string
  situacao: string
  ativada_em: string | null
  referencia_licenca: string | null
  data_licenca: string | null
  vencimento_licenca: string | null
  aviso_copyright: string
  url_oficial: string | null
}
type PorIdioma = { registros: number; conceitos: number; termos: number; termos_repetidos?: number }
type Importacao = {
  id: number
  iniciada_em: string | null
  concluida_em: string | null
  executada_por: string | null
  situacao: string
  arquivos: { idioma: string; nome: string; sha256: string; registros: number }[]
}
type Fonte = {
  edicao: Edicao | null
  conteudo?: { descritores?: number; termos?: number; por_idioma?: Record<string, PorIdioma> }
  importacoes?: Importacao[]
  ligacoes?: { a_conferir: number; validado: number; rejeitado: number }
}

export default function TerminologiasPage() {
  const router = useRouter()
  const t = useTranslations('Terminologias')
  const tComum = useTranslations('Comum')
  const locale = useLocale()
  const [dados, setDados] = useState<Fonte | null>(null)
  const [erro, setErro] = useState('')

  const { semConexao, verificando, tentarDeNovo } = useVerificarSessao(async (sessao) => {
    if (!PERFIS_PERMITIDOS.includes(sessao.perfil)) {
      router.push('/acesso-negado?de=/integracoes/terminologias')
      return
    }
    const r = await fetchOuNulo(`${API}/vocabulario/fonte-oficial`, { credentials: 'include' })
    if (!r?.ok) {
      setErro(t('erroCarregar'))
      setDados({ edicao: null })
      return
    }
    setDados(await r.json())
  })

  const numero = (n: number | undefined) => (typeof n === 'number' ? n.toLocaleString(etiquetaIdioma(locale)) : '—')
  const data = (iso: string | null | undefined) =>
    iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(etiquetaIdioma(locale)) : null

  if (semConexao) return <AvisoSemConexao aoTentar={tentarDeNovo} ocupado={verificando} />
  if (!dados) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-base">
        <p className="text-slate-300">{tComum('carregando')}</p>
      </main>
    )
  }

  const caixa = 'rounded-2xl border border-base-border bg-base-surface p-5'
  const ed = dados.edicao
  const lig = dados.ligacoes ?? { a_conferir: 0, validado: 0, rejeitado: 0 }
  const porIdioma = dados.conteudo?.por_idioma ?? {}
  const idiomas = ORDEM_IDIOMAS.filter((i) => porIdioma[i])

  return (
    <div className="flex min-h-screen bg-base">
      <Sidebar />
      <div className="flex flex-1 flex-col">
        <Topbar />
        <main className="flex-1 space-y-5 overflow-y-auto p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">{t('sobretitulo')}</p>
            <h1 className="titulo-pagina tela-entra">{t('titulo')}</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">{t('subtitulo')}</p>
          </div>

          {erro && (
            <p className="text-sm text-red-400" role="alert">
              {erro}
            </p>
          )}

          {!ed ? (
            !erro && <p className={`${caixa} text-sm text-slate-400`}>{t('semEdicao')}</p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <section className={caixa} data-teste="edicao-ativa">
                  <p className="text-xs text-slate-400">{t('edicaoAtiva')}</p>
                  <p className="mt-1 text-xl font-semibold text-ink">
                    {ed.sigla} {ed.versao}
                  </p>
                  <p className="text-sm text-slate-400">{t('detentorMesh', { detentor: ed.detentor })}</p>
                  {ed.ativada_em && <p className="mt-2 text-xs text-slate-500">{t('ativaDesde', { data: data(ed.ativada_em) ?? '' })}</p>}
                </section>
                <section className={caixa} data-teste="licenca">
                  <p className="text-xs text-slate-400">{t('licenca')}</p>
                  <p className="mt-1 text-xl font-semibold text-ink">{ed.referencia_licenca ?? '—'}</p>
                  {ed.data_licenca && <p className="text-sm text-slate-400">{t('concedida', { data: data(ed.data_licenca) ?? '' })}</p>}
                  <p className={`mt-2 text-xs ${ed.vencimento_licenca ? 'text-slate-500' : 'text-amber-600 dark:text-amber-300'}`}>
                    {ed.vencimento_licenca ? t('vencimento', { data: data(ed.vencimento_licenca) ?? '' }) : t('semVencimento')}
                  </p>
                </section>
                <section className={caixa} data-teste="ligacoes-resumo">
                  <p className="text-xs text-slate-400">{t('ligacoes')}</p>
                  <p className="mt-1 text-xl font-semibold text-ink">{numero(lig.a_conferir + lig.validado + lig.rejeitado)}</p>
                  <p className="text-sm text-slate-400">
                    {t('ligacoesDetalhe', { validadas: lig.validado, aConferir: lig.a_conferir, rejeitadas: lig.rejeitado })}
                  </p>
                  <Link href="/vocabulario/ligacoes" className="mt-2 inline-block text-sm text-brand-700 underline hover:text-brand-hover dark:text-brand-300">
                    {t('abrirCuradoria')}
                  </Link>
                </section>
              </div>

              <section className={`${caixa} overflow-x-auto`}>
                <h2 className="mb-2 text-sm font-semibold text-ink">{t('conteudoTitulo')}</h2>
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-slate-400">
                    <tr className="border-b border-base-border">
                      <th className="py-2 pr-3 font-medium">{t('col.idioma')}</th>
                      <th className="py-2 pr-3 text-right font-medium">{t('col.registros')}</th>
                      <th className="py-2 pr-3 text-right font-medium">{t('col.termos')}</th>
                      <th className="py-2 font-medium">{t('col.uso')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {idiomas.map((i) => (
                      <tr key={i} className="border-b border-base-border/60 last:border-0">
                        <td className="py-2 pr-3 text-ink">{t(`idiomas.${i}`)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{numero(porIdioma[i].registros)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums text-slate-300">{numero(porIdioma[i].termos)}</td>
                        <td className="py-2 text-slate-300">{SO_BUSCA.has(i) ? t('soBusca') : t('telasEBusca')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className={`${caixa} overflow-x-auto`}>
                <h2 className="mb-2 text-sm font-semibold text-ink">{t('historicoTitulo')}</h2>
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-slate-400">
                    <tr className="border-b border-base-border">
                      <th className="py-2 pr-3 font-medium">{t('col.data')}</th>
                      <th className="py-2 pr-3 font-medium">{t('col.acao')}</th>
                      <th className="py-2 pr-3 font-medium">{t('col.por')}</th>
                      <th className="py-2 font-medium">{t('col.resultado')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(dados.importacoes ?? []).map((imp) => (
                      <tr key={imp.id} className="border-b border-base-border/60 align-top last:border-0">
                        <td className="py-2 pr-3 text-slate-300">{data(imp.concluida_em ?? imp.iniciada_em) ?? '—'}</td>
                        <td className="py-2 pr-3 text-ink">
                          {t('importacao', { edicao: `${ed.sigla} ${ed.versao}`, arquivos: imp.arquivos.length })}
                          <details className="mt-0.5 text-xs text-slate-500">
                            <summary className="cursor-pointer">{t('verArquivos')}</summary>
                            <ul className="mt-1 space-y-0.5">
                              {imp.arquivos.map((a) => (
                                <li key={a.nome}>
                                  {a.nome} · {t(`idiomas.${a.idioma}`)} · <span className="font-mono">{a.sha256.slice(0, 12)}…</span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        </td>
                        <td className="py-2 pr-3 text-slate-300">{imp.executada_por ?? '—'}</td>
                        <td className="py-2 text-slate-300">
                          {imp.situacao === 'concluida'
                            ? t('resultadoImportacao', {
                                descritores: numero(dados.conteudo?.descritores),
                                termos: numero(dados.conteudo?.termos),
                              })
                            : t(`situacaoImportacao.${imp.situacao === 'em_andamento' ? 'em_andamento' : 'falhou'}`)}
                        </td>
                      </tr>
                    ))}
                    {ed.ativada_em && (
                      <tr>
                        <td className="py-2 pr-3 text-slate-300">{data(ed.ativada_em)}</td>
                        <td className="py-2 pr-3 text-ink">{t('ativacao')}</td>
                        <td className="py-2 pr-3 text-slate-300">—</td>
                        <td className="py-2 text-slate-300">{t('ativa')}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>

              <p className="text-[11px] text-slate-500">
                {ed.aviso_copyright} {t('arquivosFora')}
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
