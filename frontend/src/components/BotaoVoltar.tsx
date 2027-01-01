'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft } from 'lucide-react'

/**
 * VOLTAR (29/11/2026 - relatorio de auditoria, ponto 23): volta para a tela
 * anterior pelo historico do navegador - assim filtros e pesquisa que estao
 * no endereco voltam junto. Se a pessoa chegou direto (link de e-mail, nova
 * aba), nao ha tela anterior do Radix: vai para o Inicio, sem sair do sistema.
 * RDX-340: `document.referrer` nao muda quando se troca de tela dentro do Radix. Para quem abriu o site
 * pelo endereco, ele fica vazio, e "Voltar" levava sempre ao Inicio.
 */
let primeiraTela: string | null = null
let trocouDeTela = false

export function voltar(router: { back: () => void; push: (h: string) => void }, inicio: string) {
  // o navegador que sabe responder conta so as telas deste site; nos outros, vale ter trocado de tela aqui
  const sabe = (window as unknown as { navigation?: { canGoBack?: boolean } }).navigation?.canGoBack
  const veioDoRadix = !!document.referrer && new URL(document.referrer).origin === window.location.origin
  const temAnteriorNoRadix = sabe ?? (window.history.length > 1 && (trocouDeTela || veioDoRadix))
  if (temAnteriorNoRadix) router.back()
  else router.push(inicio)
}

export default function BotaoVoltar({ inicio }: { inicio: string }) {
  const router = useRouter()
  const t = useTranslations('Navegacao')
  const tela = usePathname()
  useEffect(() => {
    primeiraTela ??= tela
    if (tela !== primeiraTela) trocouDeTela = true
  }, [tela])
  return (
    <button
      type="button"
      onClick={() => voltar(router, inicio)}
      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-semibold text-brand-300 transition hover:bg-brand/10 hover:text-brand"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      {t('voltar')}
    </button>
  )
}
