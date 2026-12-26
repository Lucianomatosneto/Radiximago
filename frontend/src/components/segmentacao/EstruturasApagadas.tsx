'use client'

// ESTRUTURAS APAGADAS (RDX-156, 25/12/2026): as que sairam de todos os cortes de uma
// vez ficam guardadas por um tempo no servidor. Aqui a pessoa as traz de volta.
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { listarApagadas, recuperarApagada, type EstruturaApagada } from '../../lib/segmentacoes'

/** `aberta` e `versao` sao de quem usa: apagar abre a lista e a pede de novo */
export default function EstruturasApagadas({ curationId, pessoal, aberta, versao, aoAbrir, aoRecuperar }: {
  curationId: number
  pessoal: boolean
  aberta: boolean
  versao: number
  aoAbrir: (aberta: boolean) => void
  aoRecuperar: (feito: { nome: string; cortes: number }) => void
}) {
  const t = useTranslations('Segmentacao.apagadas')
  const [itens, setItens] = useState<EstruturaApagada[] | null>(null)
  const [erro, setErro] = useState('')
  const [recuperando, setRecuperando] = useState<string | null>(null)

  useEffect(() => {
    if (!aberta) return
    let saiu = false
    setErro('')
    setItens(null)
    listarApagadas(curationId, pessoal).then((lista) => !saiu && setItens(lista), (e: Error) => !saiu && setErro(e.message))
    return () => { saiu = true }
  }, [aberta, versao, curationId, pessoal])

  async function recuperar(g: EstruturaApagada) {
    setErro('')
    setRecuperando(g.lote)
    try {
      const feito = await recuperarApagada(curationId, g.lote, pessoal)
      setItens((lista) => lista?.filter((x) => x.lote !== g.lote) ?? null)
      aoRecuperar(feito)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setRecuperando(null)
    }
  }

  return (
    <div className="space-y-1">
      <button type="button" aria-expanded={aberta} onClick={() => aoAbrir(!aberta)} className="text-[11px] font-semibold text-brand-700 underline dark:text-brand-100">
        {t(aberta ? 'fechar' : 'abrir')}
      </button>
      {aberta && (
        <div role="group" aria-label={t('abrir')} className="space-y-1 rounded-lg border border-base-border p-1.5">
          {erro && <p role="alert" className="text-red-700 dark:text-red-200">{erro}</p>}
          {itens === null ? !erro && <p className="text-slate-500">{t('carregando')}</p>
            : itens.length === 0 ? <p className="text-slate-500">{t('nenhuma')}</p>
            : (
              <ul className="space-y-1">
                {itens.map((g) => (
                  <li key={g.lote} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: g.cor }} aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-ink">
                      {g.nome} <span className="text-slate-500">· {t('detalhe', { total: g.cortes, ate: new Date(g.guardada_ate) })}</span>
                    </span>
                    <button type="button" onClick={() => void recuperar(g)} disabled={recuperando !== null} aria-label={t('recuperarDica', { nome: g.nome, total: g.cortes })}
                      className="rounded-lg border border-base-border px-1.5 py-0.5 font-semibold text-ink hover:border-brand-hover disabled:opacity-50">
                      {t('recuperar')}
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
