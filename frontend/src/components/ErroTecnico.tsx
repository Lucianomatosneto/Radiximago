'use client'

import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import Logo from './Logo'
import { paginaInicial } from '../lib/navegacao'
import { useSessaoAtual } from '../lib/useVerificarSessao'

interface ErroTecnicoProps {
  onRetry?: () => void
}

export default function ErroTecnico({ onRetry }: ErroTecnicoProps) {
  const t = useTranslations('ErroTecnico')
  const router = useRouter()
  // ponto 23: direto para a tela inicial do perfil (sem passar por /dashboard)
  const sessao = useSessaoAtual()

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-base p-6">
      {/* Esta tela nao usa Sidebar/Topbar (e uma pagina de erro isolada,
          sem o menu normal do site) - por isso a logo e mostrada aqui em
          cima, so o icone, pra manter a identidade visual mesmo numa tela
          de erro. */}
      <Logo variante="icone" className="mb-6" />
      <div className="painel-vidro tela-entra max-w-md rounded-2xl px-8 py-9 text-center">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          className="mx-auto mb-4 h-16 w-16 text-red-400"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
          />
        </svg>

        <h1 className="titulo-pagina tela-entra">{t('titulo')}</h1>
        <p className="mt-3 text-sm text-slate-400">{t('descricao')}</p>
        <p className="mt-2 text-xs text-slate-500">
          {t('servicoIndisponivel')}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {t('orientacao')}
        </p>

        <div className="mt-6 flex justify-center gap-3">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-md border border-slate-700 px-5 py-2 text-sm text-slate-200 hover:border-brand hover:text-brand-300"
            >
              {t('tentarNovamente')}
            </button>
          )}
          <button
            type="button"
            onClick={() => router.push(paginaInicial(sessao?.perfil))}
            className="rounded-md bg-brand px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
          >
            {t('voltarInicio')}
          </button>
        </div>
      </div>
    </main>
  )
}
