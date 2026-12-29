'use client'
/** RDX-086: o campo para dar outro nome a uma estrutura, no lugar da linha dela. */
import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import type { TrocaDeNome } from '../../lib/pinturaNoQuadro'

export const TAMANHO_DO_NOME = 60

export default function TrocarNome({ nome, troca, aoMudar, aoSalvar }: {
  nome: string
  troca: TrocaDeNome
  /** null = desistiu */
  aoMudar: (t: TrocaDeNome | null) => void
  aoSalvar: (novo: string) => Promise<void>
}) {
  const t = useTranslations('Segmentacao.nome')
  const { texto, salvando = false, erro } = troca
  const campo = useRef<HTMLInputElement>(null)
  // so ao abrir: ao trocar de quadro ou de corte, as teclas sao da imagem
  useEffect(() => { if (troca.focar) campo.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <form
      className="w-full space-y-1"
      onSubmit={(e) => {
        e.preventDefault()
        if (!salvando && texto.trim()) void aoSalvar(texto.trim())
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation() // senao fecha tambem a tela da Pintura
        if (!salvando) aoMudar(null)
      }}
    >
      <input
        ref={campo}
        onFocus={() => troca.focar && aoMudar({ ...troca, focar: false })}
        value={texto}
        onChange={(e) => aoMudar({ ...troca, texto: e.target.value, erro: undefined })}
        readOnly={salvando}
        maxLength={TAMANHO_DO_NOME}
        aria-label={t('novoNomeDe', { nome })}
        className="w-full rounded-md border border-base-border bg-base-surface px-1.5 py-1 text-ink"
      />
      <p className="text-[11px] leading-snug text-slate-500">{t('semPaciente')}</p>
      {erro && <p role="alert" className="text-[11px] leading-snug text-red-700 dark:text-red-200">{erro}</p>}
      <div className="flex gap-1.5">
        <button type="submit" disabled={salvando || !texto.trim()} className="rounded-lg bg-brand px-2 py-0.5 font-semibold text-white hover:bg-brand-hover disabled:opacity-50">
          {salvando ? t('salvando') : t('salvar')}
        </button>
        <button type="button" onClick={() => aoMudar(null)} disabled={salvando} className="rounded-lg border border-base-border px-2 py-0.5 text-ink disabled:opacity-50">
          {t('cancelar')}
        </button>
      </div>
    </form>
  )
}
