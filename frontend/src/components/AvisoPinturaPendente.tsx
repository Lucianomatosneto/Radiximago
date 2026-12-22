'use client'

// PINTURA QUE NAO FOI SALVA (RDX-059, 22/12/2026): aparece em QUALQUER tela,
// porque o envio pode falhar depois de a pessoa ja ter saido da pintura.
import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { descartarPintura, ouvirPintura, pinturasComFalha, tentarDeNovo } from '../lib/pinturaPendente'

const NENHUMA: ReturnType<typeof pinturasComFalha> = []

export default function AvisoPinturaPendente() {
  const t = useTranslations('Segmentacao.pendente')
  const falhas = useSyncExternalStore(ouvirPintura, pinturasComFalha, () => NENHUMA)
  if (falhas.length === 0) return null
  return (
    <div role="alert" aria-label={t('titulo')} className="fixed bottom-4 left-1/2 z-[380] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border border-amber-500 bg-amber-100 px-4 py-2 text-sm text-amber-950 shadow-2xl">
      <span>{t('falhou', { n: falhas.length })}</span>
      <button type="button" onClick={tentarDeNovo} className="rounded-md bg-amber-900 px-3 py-1 font-semibold text-white hover:bg-amber-800">{t('tentar')}</button>
      <button type="button" onClick={() => falhas.forEach(descartarPintura)} className="underline">{t('descartar')}</button>
    </div>
  )
}
