'use client'

import type { ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import { NextIntlClientProvider, useLocale, useTimeZone } from 'next-intl'

const nuncaMuda = () => () => undefined
const fusoDaqui = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/**
 * HORA DO COMPUTADOR DE QUEM USA (RDX-082, 23/12/2026). Os textos com data e
 * hora herdavam o fuso do servidor (UTC): "Salvo às 15:11" quando eram 12:11.
 * Na primeira montagem vale o do servidor, para bater com o HTML que ele mandou;
 * logo em seguida, o do navegador.
 */
export default function FusoDoNavegador({ children }: { children: ReactNode }) {
  const locale = useLocale()
  const doServidor = useTimeZone()
  const fuso = useSyncExternalStore(nuncaMuda, fusoDaqui, () => doServidor)
  return <NextIntlClientProvider locale={locale} timeZone={fuso}>{children}</NextIntlClientProvider>
}
