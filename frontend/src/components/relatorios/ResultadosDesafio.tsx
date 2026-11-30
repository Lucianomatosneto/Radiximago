'use client'

// RESULTADOS DO MODO DESAFIO (30/11/2026): so para o administrador (o
// pesquisador responsavel), na tela Relatorios. Os estudantes aparecem por
// CODIGO (P-xxxxxxxx), nunca pelo nome. Mostra se o registro esta ligado e
// qual versao do TCLE esta valendo; "Baixar CSV" leva a tabela para a
// analise da pesquisa. Cada consulta fica registrada na auditoria.

import { useEffect, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { fetchOuNulo } from '../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL

interface Item {
  participante: string
  ficha: number
  tipo_exame: string | null
  total_lesoes: number
  encontradas: number
  palpites: number
  acerto: number | null
  versao_tcle: string
  data: string | null
}
interface Dados {
  registro_ativo: boolean
  versao_tcle: string | null
  consentimentos_vigentes: number
  total_rodadas: number
  total_participantes: number
  acerto_medio: number | null
  itens: Item[]
}

export default function ResultadosDesafio() {
  const t = useTranslations('ResultadosDesafio')
  const f = useFormatter()
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    void (async () => {
      const r = await fetchOuNulo(`${API}/desafio/resultados`, { credentials: 'include' })
      if (!vivo) return
      if (r?.ok) setDados(await r.json())
      else setErro(t('erro'))
    })()
    return () => {
      vivo = false
    }
  }, [t])

  const pct = (v: number | null) => (v === null ? '—' : f.number(v, { style: 'percent', maximumFractionDigits: 0 }))

  return (
    <section aria-labelledby="titulo-resultados-desafio" className="mt-6 overflow-x-auto rounded-xl border border-base-border bg-base-surface p-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 id="titulo-resultados-desafio" className="text-sm font-semibold text-slate-200">
          {t('titulo')}
        </h2>
        {dados && (
          <a href={`${API}/desafio/resultados?formato=csv`} className="ml-auto rounded-md border border-base-border px-2.5 py-1 text-xs text-ink hover:bg-white/5">
            {t('baixarCsv')}
          </a>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-xs text-red-400">
          {erro}
        </p>
      )}
      {dados && (
        <>
          <p className="mb-3 text-xs text-ink-3" data-testid="situacao-desafio">
            {dados.registro_ativo ? t('ligado') : t('desligado')} · {dados.versao_tcle ? t('versao', { versao: dados.versao_tcle }) : t('semTcle')} ·{' '}
            {t('resumo', {
              consentimentos: dados.consentimentos_vigentes,
              rodadas: dados.total_rodadas,
              participantes: dados.total_participantes,
              acerto: pct(dados.acerto_medio),
            })}
          </p>
          {dados.versao_tcle && /teste/i.test(dados.versao_tcle) && (
            <p className="mb-3 rounded bg-amber-500/15 px-2 py-1 text-xs text-amber-800 dark:text-amber-200">{t('avisoTeste')}</p>
          )}
          {dados.itens.length === 0 ? (
            <p className="text-xs text-ink-3">{t('vazio')}</p>
          ) : (
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-base-border text-slate-400">
                  <th className="py-2 pr-3 font-medium">{t('participante')}</th>
                  <th className="px-2 py-2 font-medium">{t('ficha')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('encontradas')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('palpites')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('acerto')}</th>
                  <th className="px-2 py-2 font-medium">{t('tcle')}</th>
                  <th className="py-2 pl-2 font-medium">{t('data')}</th>
                </tr>
              </thead>
              <tbody>
                {dados.itens.map((i, n) => (
                  <tr key={n} className="border-b border-base-border/50 last:border-0">
                    <td className="py-2 pr-3 font-mono text-ink">{i.participante}</td>
                    <td className="px-2 py-2 text-slate-300">#{i.ficha}</td>
                    <td className="px-2 py-2 text-right text-slate-300">
                      {i.encontradas}/{i.total_lesoes}
                    </td>
                    <td className="px-2 py-2 text-right text-slate-300">{i.palpites}</td>
                    <td className="px-2 py-2 text-right text-ink">{pct(i.acerto)}</td>
                    <td className="px-2 py-2 text-slate-300">{i.versao_tcle}</td>
                    <td className="py-2 pl-2 text-slate-300">{i.data ? f.dateTime(new Date(i.data), { dateStyle: 'short', timeStyle: 'short' }) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  )
}
