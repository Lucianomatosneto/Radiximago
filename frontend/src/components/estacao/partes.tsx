'use client'

// Pecas pequenas do painel da Estacao (secao recolhivel e botao "pilula"),
// usadas pela tela principal e pela pasta pessoal.
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { ALTERNAR_LIGADO } from './estilo'

export function Secao({ titulo, aberta = true, children }: { titulo: string; aberta?: boolean; children: React.ReactNode }) {
  const [abrir, setAbrir] = useState(aberta)
  return (
    <section className="border-b border-white/[0.06] last:border-0">
      <button
        type="button"
        onClick={() => setAbrir(!abrir)}
        aria-expanded={abrir}
        className="flex w-full items-center justify-between px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 hover:text-slate-200"
      >
        {titulo}
        <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${abrir ? '' : '-rotate-90'}`} />
      </button>
      {abrir && <div className="space-y-2.5 px-4 pb-4">{children}</div>}
    </section>
  )
}

/** botao pequeno do painel (liga/desliga ou acao) */
export function Pilula({ ativo, onClick, children, rotulo, titulo, desligado }: { ativo?: boolean; desligado?: boolean; onClick: () => void; children: React.ReactNode; rotulo?: string; titulo?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      aria-label={rotulo}
      title={titulo}
      disabled={desligado}
      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
        ativo
          ? `border-white/40 ${ALTERNAR_LIGADO} font-semibold`
          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:bg-white/[0.07]'
      }`}
    >
      {children}
    </button>
  )
}
