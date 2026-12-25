'use client'

// RECADO DE PLANO (21/12/2026 — DECISAO_planos_3_niveis_workstation).
// Quando um recurso é de um plano que o usuário não tem, o botão aparece
// APAGADO (sem cor) e, ao clicar, mostra uma mensagem convidando a assinar.
// A segurança de verdade é o 403 do servidor; isto é só a experiência.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { ondePendurar } from './useConfirmacao'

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

/** quanto o recado fica na tela, sem o mouse nem o foco nele */
export const DURACAO_DO_RECADO_MS = 8000

/**
 * Banner com a mensagem do plano (RDX-108). Some sozinho, tem botao de fechar e fica no
 * alto, sobre as barras: embaixo, cobria parte da imagem. Vai no fim da pagina (ou no
 * elemento em tela cheia) porque dentro de um painel com vidro o "fixed" vale para o
 * painel, e nao para a janela.
 */
export function BannerRecadoPlano({ recado, aoFechar }: { recado: string; aoFechar: () => void }) {
  const t = useTranslations('Comum')
  // com o mouse ou o foco nele, da tempo de ler. O aviso pode nascer embaixo do mouse (o
  // botao que o abre fica no alto): so conta o mouse que se MEXE em cima dele
  const [comMouse, setComMouse] = useState(false)
  const [comFoco, setComFoco] = useState(false)
  const parado = comMouse || comFoco
  const ondeEstava = useRef<string | null>(null)
  useEffect(() => {
    if (!recado || parado) return
    const relogio = setTimeout(aoFechar, DURACAO_DO_RECADO_MS)
    return () => clearTimeout(relogio)
  }, [recado, parado, aoFechar])
  useEffect(() => { if (!recado) { setComMouse(false); setComFoco(false); ondeEstava.current = null } }, [recado])
  if (!recado) return null
  return createPortal(
    <div
      role="alert"
      onPointerMove={(e) => {
        const aqui = `${e.clientX},${e.clientY}`
        if (ondeEstava.current !== null && ondeEstava.current !== aqui) setComMouse(true)
        ondeEstava.current = aqui
      }}
      onPointerLeave={() => { setComMouse(false); ondeEstava.current = null }}
      onFocus={() => setComFoco(true)}
      onBlur={() => setComFoco(false)}
      className="pointer-events-auto fixed inset-x-0 top-2 z-[270] mx-auto flex w-[min(36rem,calc(100vw-1rem))] items-start gap-2 rounded-lg border border-amber-400/50 bg-black/90 px-3 py-2 text-xs leading-snug text-amber-100 shadow-lg"
    >
      <p className="min-w-0 flex-1">{recado}</p>
      <button type="button" onClick={aoFechar} aria-label={t('fecharAviso')} title={t('fecharAviso')} className="-my-1 -mr-1 shrink-0 rounded p-1.5 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300">
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>,
    ondePendurar(),
  )
}
