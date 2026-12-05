'use client'

/**
 * Depois do cadastro e do login, envia o convite guardado neste navegador
 * (lib/convitePendente.ts) e mostra um aviso curto. Nao mostra nenhuma
 * imagem: o acesso so existe quando quem convidou autoriza.
 */
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { MailCheck, X } from 'lucide-react'
import { esquecerConvitePendente, lerConvitePendente } from '../../lib/convitePendente'

const API = process.env.NEXT_PUBLIC_API_URL
const TELAS_PUBLICAS = ['/login', '/termos', '/conheca', '/esqueci-senha', '/redefinir-senha', '/confirmar-email', '/solicitar-acesso', '/instituicao']

export default function ConvitePendente() {
  const t = useTranslations('Convites')
  const caminho = usePathname()
  const [aviso, setAviso] = useState<'aceito' | 'invalido' | null>(null)

  useEffect(() => {
    if (!caminho || TELAS_PUBLICAS.some((p) => caminho === p || caminho.startsWith(`${p}/`))) return
    const codigo = lerConvitePendente()
    if (!codigo) return
    let cancelado = false
    void (async () => {
      try {
        const r = await fetch(`${API}/convites/aceitar`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: codigo }),
        })
        if (cancelado) return
        // sem login ou com termos a aceitar: tenta de novo na proxima tela
        if (r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500) return
        esquecerConvitePendente()
        setAviso(r.ok ? 'aceito' : 'invalido')
      } catch {
        // sem conexao: fica guardado para a proxima tela
      }
    })()
    return () => {
      cancelado = true
    }
  }, [caminho])

  if (!aviso) return null
  return (
    <div role="status" className="fixed bottom-4 right-4 z-300 flex max-w-sm items-start gap-3 rounded-2xl border border-base-border bg-base-surface/95 p-4 text-sm text-ink shadow-2xl backdrop-blur-md">
      <MailCheck aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 ${aviso === 'aceito' ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'}`} />
      <p className="leading-snug">{aviso === 'aceito' ? t('aceitoAviso') : t('invalidoAviso')}</p>
      <button type="button" onClick={() => setAviso(null)} aria-label={t('fecharAviso')} className="text-ink-3 hover:text-ink">
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  )
}
