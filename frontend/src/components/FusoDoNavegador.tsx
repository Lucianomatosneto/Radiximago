'use client'

import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { NextIntlClientProvider, useLocale, useTimeZone } from 'next-intl'

const nuncaMuda = () => () => undefined
/** o fuso do computador; null se ele nao tiver um que sirva para formatar */
function fusoDaqui(): string | null {
  try {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
    // sem reconhecer o fuso, o Chrome diz "Etc/Unknown" e depois recusa esse nome
    if (timeZone) new Intl.DateTimeFormat('en', { timeZone })
    return timeZone || null
  } catch {
    return null
  }
}

/**
 * HORA DO COMPUTADOR DE QUEM USA (RDX-082, 23/12/2026). Os textos com data e
 * hora herdavam o fuso do servidor (UTC): "Salvo às 15:11" quando eram 12:11.
 * Na primeira montagem vale o do servidor, para bater com o HTML que ele mandou;
 * logo em seguida, o do navegador.
 */
export default function FusoDoNavegador({ children }: { children: ReactNode }) {
  const locale = useLocale()
  const doServidor = useTimeZone()
  const fuso = useSyncExternalStore(nuncaMuda, fusoDaqui, () => null) ?? doServidor
  return <NextIntlClientProvider locale={locale} timeZone={fuso}>{children}</NextIntlClientProvider>
}
