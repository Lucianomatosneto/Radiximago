'use client'

// 29/11/2026 (relatorio de auditoria, ponto 18 - decisao do Luciano): as
// pranchas recebidas viraram a aba "Pranchas" de Compartilhadas comigo.
// Este endereco continua existindo so para os links ja enviados por e-mail
// (/pranchas-recebidas?abrir=N): leva para a aba, destacando a prancha.

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'

export default function PranchasRecebidasRedireciona() {
  const router = useRouter()
  const t = useTranslations('PranchasRecebidas')
  useEffect(() => {
    const abrir = Number(new URLSearchParams(window.location.search).get('abrir')) || null
    router.replace(`/compartilhadas-comigo?aba=pranchas${abrir ? `&abrir=${abrir}` : ''}`)
  }, [router])
  return (
    <main className="flex min-h-screen items-center justify-center bg-base">
      <p className="text-sm text-ink-3">{t('carregando')}</p>
    </main>
  )
}
