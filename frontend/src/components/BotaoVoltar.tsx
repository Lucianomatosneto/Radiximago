'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft } from 'lucide-react'

/**
 * VOLTAR (29/11/2026 - relatorio de auditoria, ponto 23): volta para a tela
 * anterior pelo historico do navegador - assim filtros e pesquisa que estao
 * no endereco voltam junto. Se a pessoa chegou direto (link de e-mail, nova
 * aba), nao ha tela anterior do Radix: vai para o Inicio, sem sair do sistema.
 */
export function voltar(router: { back: () => void; push: (h: string) => void }, inicio: string) {
  const temAnteriorNoRadix =
    window.history.length > 1 && !!document.referrer && new URL(document.referrer).origin === window.location.origin
  if (temAnteriorNoRadix) router.back()
  else router.push(inicio)
}

export default function BotaoVoltar({ inicio }: { inicio: string }) {
  const router = useRouter()
  const t = useTranslations('Navegacao')
  return (
    <button
      type="button"
      onClick={() => voltar(router, inicio)}
      className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-brand"
    >
      <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
      {t('voltar')}
    </button>
  )
}
