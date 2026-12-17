'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { paginaInicial } from '../lib/navegacao'
import { useSessaoAtual } from '../lib/useVerificarSessao'

/**
 * Botao "Inicio" das telas de trabalho sem barra lateral (Curadoria,
 * Segunda opiniao). Pedido de 27/10/2026: em TELA CHEIA o clique nao levava
 * a lugar nenhum - agora sai da tela cheia antes de ir para o inicio (a
 * tela inicial de cada perfil e decidida em /dashboard).
 */
// 29/11/2026 (relatorio, ponto 23 - "Inicio demora muito"): ia para
// /dashboard, que conferia a sessao de novo e so DEPOIS mandava quem nao e
// administrador para o Banco de imagens - duas telas carregadas, duas idas
// ao servidor. Agora vai direto para a tela inicial do perfil (ja conhecida)
// e a tela inicial e pre-carregada (prefetch) assim que o botao aparece.
export default function BotaoInicio({ rotulo }: { rotulo: string }) {
  const router = useRouter()
  const sessao = useSessaoAtual()
  const destino = paginaInicial(sessao?.perfil)
  const [indo, setIndo] = useState(false)
  useEffect(() => {
    if (sessao) router.prefetch(destino)
  }, [router, sessao, destino])
  return (
    <button
      type="button"
      aria-busy={indo}
      onClick={() => {
        setIndo(true)
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
        router.push(destino)
      }}
      className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-700 shadow-sm transition hover:border-brand-hover hover:bg-brand-hover/20 dark:text-brand-50"
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 11l9-7 9 7" />
        <path d="M5 10v10h5v-6h4v6h5V10" />
      </svg>
      {rotulo}
      {indo && <span aria-hidden="true" className="ml-0.5 h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
    </button>
  )
}
