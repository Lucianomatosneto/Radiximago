'use client'

import { Suspense, useEffect, useState, FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Logo from '../../../components/Logo'
import { useCodigoDoLink } from '../../../lib/codigoDoLink'

// CONFIRMACAO DO CADASTRO DA INSTITUICAO (30/11/2026). O administrador
// indicado chega pelo link do e-mail e digita a MESMA senha do cadastro.
// So entao o pedido vai para a fila do administrador do Radix. Como no
// "Confirmar e-mail" das pessoas, exige um clique (servicos de e-mail que
// abrem links para procurar virus nao podem confirmar nada sozinhos).

type Situacao = 'formulario' | 'confirmado' | 'linkInvalido'

function interpretarErro(detalhe: unknown): { chave: string; fimDoLink: boolean } {
  switch (detalhe) {
    case 'Senha incorreta.':
      return { chave: 'erroSenhaIncorreta', fimDoLink: false }
    case 'Link de confirmação expirado. Faça o cadastro novamente.':
      return { chave: 'erroLinkExpirado', fimDoLink: true }
    case 'Link bloqueado por excesso de tentativas. Faça o cadastro novamente.':
      return { chave: 'erroLinkBloqueado', fimDoLink: true }
    case 'Link de confirmação inválido ou já utilizado.':
      return { chave: 'erroLinkInvalido', fimDoLink: true }
    default:
      return { chave: 'erroGenerico', fimDoLink: false }
  }
}

function Formulario() {
  const t = useTranslations('ConfirmarInstituicao')
  const { codigo: token, lido } = useCodigoDoLink()
  const [situacao, setSituacao] = useState<Situacao>('formulario')
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  useEffect(() => {
    if (lido && !token) setSituacao('linkInvalido')
  }, [lido, token])

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (carregando) return
    const senha = String(new FormData(event.currentTarget).get('senha') ?? '')
    if (!senha) {
      setErro(t('erroSenhaObrigatoria'))
      return
    }
    setErro('')
    setCarregando(true)
    try {
      const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/instituicoes/confirmar-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, senha }),
      })
      if (resposta.ok) {
        setSituacao('confirmado')
        return
      }
      const dados = await resposta.json().catch(() => null)
      const { chave, fimDoLink } = interpretarErro(dados?.detail)
      setErro(t(chave as Parameters<typeof t>[0]))
      if (fimDoLink) setSituacao('linkInvalido')
    } catch {
      setErro(t('erroGenerico'))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className="relative z-10 w-full max-w-sm rounded-2xl border border-white/10 bg-white/5 p-7 shadow-2xl backdrop-blur-xl">
      <div className="mb-6 text-center">
        <h1 className="text-xl font-bold tracking-tight text-white">{t('titulo')}</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{t('subtitulo')}</p>
      </div>
      {!lido ? null : situacao === 'confirmado' ? (
        <div className="space-y-5">
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-300" role="status">
            {t('sucesso')}
          </div>
          <Link
            href="/login"
            className="block w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-center text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110"
          >
            {t('irParaLogin')}
          </Link>
        </div>
      ) : situacao === 'linkInvalido' ? (
        <div className="space-y-5">
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300" role="alert">
            {erro || t('erroLinkInvalido')}
          </div>
          <Link
            href="/instituicao/cadastro"
            className="block w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-center text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110"
          >
            {t('cadastrarNovamente')}
          </Link>
        </div>
      ) : (
        <form method="post" onSubmit={enviar} noValidate className="space-y-4">
          <div>
            <label htmlFor="senha" className="mb-1.5 block text-sm font-medium text-slate-300">
              {t('senha')}
            </label>
            <input
              id="senha"
              name="senha"
              type="password"
              autoComplete="current-password"
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-hidden transition-colors placeholder:text-slate-500 focus:border-brand focus:ring-2 focus:ring-brand/30"
              placeholder="••••••••"
            />
            <p className="mt-1.5 text-xs text-slate-400">{t('ajudaSenha')}</p>
          </div>
          {erro && (
            <p className="text-sm text-red-400" role="alert">
              {erro}
            </p>
          )}
          <button
            type="submit"
            disabled={carregando}
            className="w-full rounded-lg bg-linear-to-r from-blue-500 to-cyan-400 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition hover:brightness-110 disabled:opacity-60"
          >
            {carregando ? t('confirmando') : t('confirmar')}
          </button>
        </form>
      )}
    </div>
  )
}

export default function ConfirmarInstituicaoPage() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div className="relative z-10 mb-6 sm:fixed sm:left-6 sm:top-6 sm:mb-0">
        <Logo variante="login" />
      </div>
      <Suspense fallback={null}>
        <Formulario />
      </Suspense>
    </main>
  )
}
