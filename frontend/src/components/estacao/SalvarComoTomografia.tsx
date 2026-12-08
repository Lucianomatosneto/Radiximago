'use client'

// DIALOGO "SALVAR COMO" DA TOMOGRAFIA / RM (item 12, 08/12/2026).
// Lista com caixinhas dos tipos que a pessoa pode guardar/enviar (desenho 12.a).
// A conta do que cada tipo faz esta em lib/estacao/salvarComoTomografia.ts; aqui
// e so a tela. Quem dispara as acoes de verdade e a Estacao (aoConfirmar).

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, X } from 'lucide-react'
import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO } from './estilo'
import { TIPOS_SALVAR, acoesSelecionadas, podeSalvar, tipoDisponivel, type SelecaoSalvar, type TipoSalvar } from '../../lib/estacao/salvarComoTomografia'

export default function SalvarComoTomografia({
  aberto,
  curationId,
  ocupado = false,
  onFechar,
  aoConfirmar,
}: {
  aberto: boolean
  curationId?: number | null
  /** true enquanto um download esta em andamento (trava o botao) */
  ocupado?: boolean
  onFechar: () => void
  aoConfirmar: (tipos: TipoSalvar[], imprimir: boolean) => void
}) {
  const t = useTranslations('Estacao.salvarComo')
  const [sel, setSel] = useState<SelecaoSalvar>({})
  const [imprimir, setImprimir] = useState(false)
  const temFicha = typeof curationId === 'number'

  // cada vez que abre, comeca limpo
  useEffect(() => { if (aberto) { setSel({}); setImprimir(false) } }, [aberto])

  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      if (ev.key === 'Escape') { ev.stopPropagation(); onFechar() }
    }
    if (aberto) window.addEventListener('keydown', aoTeclar, true)
    return () => window.removeEventListener('keydown', aoTeclar, true)
  }, [aberto, onFechar])

  if (!aberto) return null

  return (
    <div role="presentation" className="tela-estacao fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onKeyDown={(e) => e.stopPropagation()}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-salvar-como" className="w-full max-w-md rounded-xl border border-teal-300/30 bg-[#0b1220] p-4 text-slate-200 shadow-2xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 id="titulo-salvar-como" className="text-sm font-semibold text-ink">{t('titulo')}</h2>
          <button type="button" onClick={onFechar} aria-label={t('fechar')} className="rounded p-0.5 text-slate-400 hover:text-white"><X aria-hidden="true" className="h-4 w-4" /></button>
        </div>
        <p className="mb-3 text-xs text-slate-400">{t('dica')}</p>

        <ul className="space-y-1.5">
          {TIPOS_SALVAR.map((tipo) => {
            const disponivel = tipoDisponivel(tipo, curationId)
            return (
              <li key={tipo}>
                <label className={`flex cursor-pointer items-start gap-2 rounded-lg border border-white/10 bg-black/20 p-2 ${disponivel ? 'hover:bg-white/5' : 'cursor-not-allowed opacity-50'}`}>
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-teal-400"
                    checked={sel[tipo] === true}
                    disabled={!disponivel}
                    onChange={(e) => setSel((s) => ({ ...s, [tipo]: e.target.checked }))}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm text-slate-100">{t(`tipos.${tipo}.nome`)}</span>
                    <span className="block text-[11px] text-slate-400">{disponivel ? t(`tipos.${tipo}.descricao`) : t('semFicha')}</span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>

        {/* acao a parte: imprimir a descricao da curadoria + marcacoes + medicoes (item 12.3) */}
        <label className={`mt-1.5 flex cursor-pointer items-start gap-2 rounded-lg border border-white/10 bg-black/20 p-2 ${temFicha ? 'hover:bg-white/5' : 'cursor-not-allowed opacity-50'}`}>
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-400" checked={imprimir} disabled={!temFicha} onChange={(e) => setImprimir(e.target.checked)} />
          <span className="min-w-0">
            <span className="block text-sm text-slate-100">{t('imprimir.nome')}</span>
            <span className="block text-[11px] text-slate-400">{temFicha ? t('imprimir.descricao') : t('semFicha')}</span>
          </span>
        </label>

        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onFechar} className={BOTAO_SECUNDARIO}>{t('cancelar')}</button>
          <button
            type="button"
            disabled={(!podeSalvar(sel) && !imprimir) || ocupado}
            onClick={() => aoConfirmar(acoesSelecionadas(sel), imprimir)}
            className={`${BOTAO_PRINCIPAL} disabled:opacity-40`}
          >
            <Download aria-hidden="true" className="h-4 w-4" />{ocupado ? t('salvando') : t('salvar')}
          </button>
        </div>
      </div>
    </div>
  )
}
