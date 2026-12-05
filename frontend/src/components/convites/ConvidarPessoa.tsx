'use client'

/**
 * CONVIDAR QUEM AINDA NAO TEM CADASTRO (05/12/2026, Documento Mestre 8.2/8.3).
 *
 * 1. "Gerar link de convite": o servidor cria um convite de 7 dias para as
 *    imagens escolhidas e devolve o link UMA vez (copiar e mandar a pessoa);
 * 2. o link leva so ao cadastro - nao mostra imagem nem dado nenhum;
 * 3. quando a pessoa aceita (depois de se cadastrar e entrar), o nome dela
 *    aparece aqui e quem convidou clica em "Autorizar" - so entao as imagens
 *    vao para "Compartilhadas comigo". Da para revogar a qualquer momento.
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Copy, Link2, ShieldCheck, Trash2 } from 'lucide-react'

const API = process.env.NEXT_PUBLIC_API_URL

export interface Convite {
  id: number
  total_imagens: number
  situacao: 'pendente' | 'aceito' | 'compartilhado' | 'vencido' | 'revogado'
  expira_em: string
  convidado: string | null
}

function dataCurta(iso: string, locale?: string): string {
  try {
    return new Date(iso).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })
  } catch {
    return iso.slice(0, 10)
  }
}

export default function ConvidarPessoa({ curationIds }: { curationIds: number[] }) {
  const t = useTranslations('Convites')
  const [link, setLink] = useState<{ url: string; expira: string } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [convites, setConvites] = useState<Convite[]>([])

  const carregar = useCallback(async () => {
    try {
      const r = await fetch(`${API}/convites/meus`, { credentials: 'include' })
      if (r.ok) setConvites(((await r.json()).itens as Convite[]).filter((c) => c.situacao === 'pendente' || c.situacao === 'aceito'))
    } catch {
      // sem conexao: a lista fica como estava
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  async function gerar() {
    setOcupado(true)
    setErro('')
    setCopiado(false)
    try {
      const r = await fetch(`${API}/convites`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ curation_ids: curationIds }),
      })
      if (!r.ok) {
        setErro(t('erroGerar'))
        return
      }
      const d = await r.json()
      setLink({ url: d.link, expira: d.expira_em })
      void carregar()
    } catch {
      setErro(t('erroGerar'))
    } finally {
      setOcupado(false)
    }
  }

  async function copiar() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopiado(true)
    } catch {
      setCopiado(false)
    }
  }

  async function agir(c: Convite, acao: 'autorizar' | 'revogar') {
    setErro('')
    try {
      const r = await fetch(`${API}/convites/${c.id}${acao === 'autorizar' ? '/compartilhar' : ''}`, {
        method: acao === 'autorizar' ? 'POST' : 'DELETE',
        credentials: 'include',
      })
      if (!r.ok) setErro(t('erroAcao'))
    } catch {
      setErro(t('erroAcao'))
    }
    void carregar()
  }

  return (
    <section aria-label={t('titulo')} className="space-y-2 border-t border-base-border pt-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
        <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
        {t('titulo')}
      </p>
      <p className="text-[11px] leading-snug text-ink-3">{t('explica')}</p>
      {!link ? (
        <button
          type="button"
          onClick={() => void gerar()}
          disabled={ocupado || !curationIds.length}
          className="rounded-lg border border-base-border bg-base-surface2 px-3 py-1.5 text-xs font-medium text-ink hover:bg-brand/10 disabled:opacity-50"
        >
          {ocupado ? t('gerando') : t('gerar')}
        </button>
      ) : (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <input readOnly value={link.url} aria-label={t('linkRotulo')} onFocus={(e) => e.currentTarget.select()}
                   className="min-w-0 flex-1 rounded-md border border-base-border bg-base-surface2 px-2 py-1 text-[11px] text-ink" />
            <button type="button" onClick={() => void copiar()} title={t('copiar')} aria-label={t('copiar')}
                    className="rounded-md border border-base-border p-1.5 text-ink hover:bg-brand/10">
              {copiado ? <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" /> : <Copy aria-hidden="true" className="h-3.5 w-3.5" />}
            </button>
          </div>
          <p className="text-[11px] text-ink-3">{t('validade', { data: dataCurta(link.expira) })}</p>
        </div>
      )}
      {convites.length > 0 && (
        <ul className="space-y-1" aria-label={t('meus')}>
          {convites.slice(0, 5).map((c) => (
            <li key={c.id} className="flex items-center gap-2 rounded-lg bg-base-surface2 px-2 py-1 text-[11px] text-ink-2">
              <span className="min-w-0 flex-1 truncate">
                {c.situacao === 'aceito' ? t('aceitoPor', { nome: c.convidado ?? '—' }) : t('aguardando', { data: dataCurta(c.expira_em) })}
                <span className="text-ink-3"> · {t('imagens', { n: c.total_imagens })}</span>
              </span>
              {c.situacao === 'aceito' && (
                <button type="button" onClick={() => void agir(c, 'autorizar')} title={t('autorizarDica')}
                        className="flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-200 hover:bg-emerald-500/30">
                  <ShieldCheck aria-hidden="true" className="h-3 w-3" />
                  {t('autorizar')}
                </button>
              )}
              <button type="button" onClick={() => void agir(c, 'revogar')} title={t('revogar')} aria-label={t('revogar')}
                      className="rounded-md p-1 text-ink-3 hover:bg-brand/10 hover:text-red-600 dark:text-red-300">
                <Trash2 aria-hidden="true" className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {erro && <p role="alert" className="text-[11px] text-red-600 dark:text-red-300">{erro}</p>}
    </section>
  )
}
