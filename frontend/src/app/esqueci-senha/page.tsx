'use client'

import { useState, FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import Logo from '../../components/Logo'

// mensagem do servidor quando nao ha servidor de e-mail: repetir nao adianta (tentar_email.py)
const EMAIL_DESLIGADO = 'O envio de e-mails está desligado neste momento, e esta ação depende dele. Avise o administrador.'
// limite por e-mail digitado, igual para quem tem e para quem nao tem conta (rate_limit.py)
const MUITOS_PEDIDOS = 'Muitos pedidos para este e-mail. Se já recebeu uma mensagem do Rádix Imago, use a mais recente; senão, tente de novo daqui a uma hora.'

export default function EsqueciSenhaPage() {
  const t = useTranslations('EsqueciSenha')
  const idioma = useLocale()
  const [enviado, setEnviado] = useState(false)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (carregando) return

    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email') ?? '').trim()

    if (!email) {
      setErro(t('erroEmailObrigatorio'))
      return
    }

    setErro('')
    setCarregando(true)

    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, idioma }),
      })

      if (!response.ok) {
        const { detail } = (await response.json().catch(() => ({}))) as { detail?: unknown }
        setErro(t(detail === EMAIL_DESLIGADO ? 'erroEmailDesligado' : detail === MUITOS_PEDIDOS ? 'erroMuitosPedidos' : 'erroGenerico'))
        return
      }

      setEnviado(true)
    } catch {
      setErro(t('erroGenerico'))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div className="relative z-10 mb-6 sm:fixed sm:left-6 sm:top-6 sm:mb-0">
        <Logo variante="login" />
      </div>

      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-7 shadow-2xl backdrop-blur-xl">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold tracking-tight text-white">{t('titulo')}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
            {t('subtitulo')}
          </p>
        </div>

        {enviado ? (
          <div className="space-y-5">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-300" role="status">
              {t('sucessoMensagem')}
            </div>
            <Link
              href="/login"
              className="block w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-center text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110 hover:shadow-blue-500/50"
            >
              {t('voltarLogin')}
            </Link>
          </div>
        ) : (
          <form method="post" onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-300">
                {t('email')}
              </label>
              <div className="relative">
                <svg
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  aria-hidden="true"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m4 7 8 6 8-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoFocus
                  className="w-full rounded-lg border border-white/10 bg-white/5 py-2.5 pl-10 pr-3 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
                  placeholder={t('emailPlaceholder')}
                />
              </div>
            </div>

            {erro && (
              <p className="text-sm text-red-400" role="alert">
                {erro}
              </p>
            )}

            <button
              type="submit"
              disabled={carregando}
              className="w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110 hover:shadow-blue-500/50 disabled:opacity-60"
            >
              {carregando ? t('enviando') : t('enviarInstrucoes')}
            </button>

            <div className="text-center">
              <Link href="/login" className="text-sm text-brand-300 transition-colors hover:text-brand-300">
                {t('voltarLogin')}
              </Link>
            </div>
          </form>
        )}
      </div>
    </main>
  )
}
