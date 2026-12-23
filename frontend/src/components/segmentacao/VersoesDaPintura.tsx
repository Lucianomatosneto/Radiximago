'use client'

// VERSOES ANTERIORES DA PINTURA (RDX-035, 23/12/2026): como a estrutura estava
// antes, neste corte. Escolher uma troca o desenho; Ctrl+Z desfaz a troca.
import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { listarVersoesDaPintura, type VersaoDaPintura } from '../../lib/segmentacoes'

export default function VersoesDaPintura({ id, pessoal, aoEscolher }: { id: number; pessoal: boolean; aoEscolher: (mascara: string) => void }) {
  const t = useTranslations('Segmentacao.versoes')
  const idioma = useLocale()
  const [aberta, setAberta] = useState(false)
  const [versoes, setVersoes] = useState<VersaoDaPintura[] | null>(null)
  const [erro, setErro] = useState('')

  async function abrir() {
    setAberta(true)
    setErro('')
    setVersoes(null)
    try {
      setVersoes(await listarVersoesDaPintura(id, pessoal))
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  return (
    <div className="space-y-1">
      <button type="button" aria-expanded={aberta} onClick={() => (aberta ? setAberta(false) : void abrir())} className="text-[11px] font-semibold text-brand-700 underline dark:text-brand-100">
        {t(aberta ? 'fechar' : 'abrir')}
      </button>
      {aberta && (
        <div className="space-y-1 rounded-lg border border-base-border p-1.5" aria-live="polite">
          {erro ? <p role="alert" className="text-red-700 dark:text-red-200">{erro}</p>
            : versoes === null ? <p className="text-slate-500">{t('carregando')}</p>
            : versoes.length === 0 ? <p className="text-slate-500">{t('nenhuma')}</p>
            : (
              <ul className="space-y-1">
                {versoes.map((v) => (
                  <li key={v.id} className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={v.mascara} alt="" className="h-9 w-9 shrink-0 rounded bg-black object-contain" />
                    <span className="min-w-0 flex-1 text-slate-500">
                      {t('quando', { quando: new Date(v.salva_em) })}
                      <br />
                      {t('pixels', { total: v.pixels.toLocaleString(idioma) })}
                    </span>
                    <button type="button" onClick={() => { aoEscolher(v.mascara); setAberta(false) }} aria-label={t('usarDica', { quando: new Date(v.salva_em) })}
                      className="rounded-lg border border-base-border px-1.5 py-0.5 font-semibold text-ink hover:border-brand-hover">
                      {t('usar')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}
