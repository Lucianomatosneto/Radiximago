'use client'

/**
 * Depois do cadastro e do login, envia o convite guardado neste navegador
 * (lib/convitePendente.ts) e mostra um aviso curto. Nao mostra nenhuma
 * imagem: o acesso so existe quando quem convidou autoriza.
 *
 * So envia com a sessao confirmada pelo servidor e com os termos aceitos
 * (decisao D11, 07/12/2026). Antes, o envio saia a cada tela, mesmo sem login
 * ou com um termo por aceitar; o servidor recusava e, para quem ja estava
 * logado, cada recusa virava uma linha "Acesso negado" na Auditoria.
 */
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { MailCheck, X } from 'lucide-react'
import { esquecerConvitePendente, lerConvitePendente } from '../../lib/convitePendente'
import { useSessaoAtual } from '../../lib/useVerificarSessao'

const API = process.env.NEXT_PUBLIC_API_URL
const TELAS_PUBLICAS = ['/login', '/termos', '/conheca', '/esqueci-senha', '/redefinir-senha', '/confirmar-email', '/solicitar-acesso', '/instituicao']

type Resultado = 'aceito' | 'invalido'

export default function ConvitePendente() {
  const t = useTranslations('Convites')
  const caminho = usePathname()
  const [codigo, setCodigo] = useState<string | null>(null)
  const [aviso, setAviso] = useState<Resultado | null>(null)

  // o convite guardado neste navegador (nas telas publicas ainda nao ha login: nada a enviar)
  useEffect(() => {
    const publica = !caminho || TELAS_PUBLICAS.some((p) => caminho === p || caminho.startsWith(`${p}/`))
    setCodigo(publica ? null : lerConvitePendente())
  }, [caminho])

  function aoTerminar(resultado: Resultado) {
    esquecerConvitePendente()
    setCodigo(null)
    setAviso(resultado)
  }

  return (
    <>
      {/* so existe enquanto ha convite guardado: quem nao tem convite nao gera pergunta nenhuma ao servidor */}
      {codigo && caminho && <EnvioDoConvite codigo={codigo} caminho={caminho} aoTerminar={aoTerminar} />}
      {aviso && (
        <div role="status" className="fixed bottom-4 right-4 z-300 flex max-w-sm items-start gap-3 rounded-2xl border border-base-border bg-base-surface/95 p-4 text-sm text-ink shadow-2xl backdrop-blur-md">
          <MailCheck aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 ${aviso === 'aceito' ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'}`} />
          <p className="leading-snug">{aviso === 'aceito' ? t('aceitoAviso') : t('invalidoAviso')}</p>
          <button type="button" onClick={() => setAviso(null)} aria-label={t('fecharAviso')} className="text-ink-3 hover:text-ink">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  )
}

/** Pergunta quem entrou e, com a sessao confirmada (termos aceitos), envia o convite. Nao desenha nada. */
function EnvioDoConvite({ codigo, caminho, aoTerminar }: { codigo: string; caminho: string; aoTerminar: (resultado: Resultado) => void }) {
  const sessaoConfirmada = useSessaoAtual() !== null
  const aoTerminarRef = useRef(aoTerminar)
  aoTerminarRef.current = aoTerminar

  useEffect(() => {
    if (!sessaoConfirmada) return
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
        // a sessao caiu, o servidor recusou ou esta ocupado: tenta de novo na proxima tela
        if (r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500) return
        aoTerminarRef.current(r.ok ? 'aceito' : 'invalido')
      } catch {
        // sem conexao: fica guardado para a proxima tela
      }
    })()
    return () => {
      cancelado = true
    }
    // "caminho": cada tela nova e uma nova tentativa, como antes
  }, [sessaoConfirmada, codigo, caminho])

  return null
}
