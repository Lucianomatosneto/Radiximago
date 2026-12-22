'use client'

// RECADO DE PLANO (21/12/2026 — DECISAO_planos_3_niveis_workstation).
// Quando um recurso é de um plano que o usuário não tem, o botão aparece
// APAGADO (sem cor) e, ao clicar, mostra uma mensagem convidando a assinar.
// A segurança de verdade é o 403 do servidor; isto é só a experiência.
import { useCallback, useState } from 'react'
import { useTranslations } from 'next-intl'

/** Rótulo visível do plano exigido (não traduzido: nome do plano). */
export type PlanoExigido = 'Pago' | 'Workstation'

/** Classe para um botão "apagado" (sem cor, aparência desabilitada), mantendo-o
 *  clicável para que o clique possa mostrar a mensagem. */
export const BOTAO_APAGADO = 'opacity-45 grayscale cursor-help'

export function useRecadoPlano() {
  const t = useTranslations('Comum')
  const [recado, setRecado] = useState('')
  const avisar = useCallback((plano: PlanoExigido) => setRecado(t('recursoDoPlano', { plano })), [t])
  const limpar = useCallback(() => setRecado(''), [])
  return { recado, avisar, limpar }
}

/** Banner (toque para fechar) com a mensagem do plano. */
export function BannerRecadoPlano({ recado, aoFechar }: { recado: string; aoFechar: () => void }) {
  if (!recado) return null
  return (
    <button
      type="button"
      role="alert"
      onClick={aoFechar}
      className="pointer-events-auto fixed inset-x-0 bottom-4 z-[70] mx-auto block max-w-sm rounded-lg border border-amber-400/50 bg-black/90 px-3 py-2 text-left text-xs leading-snug text-amber-100 shadow-lg"
    >
      {recado}
    </button>
  )
}
