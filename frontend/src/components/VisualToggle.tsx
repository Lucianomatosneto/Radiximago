'use client'

import { Palette } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  aplicarVisual,
  preferenciaVisualSalva,
  proximaPreferenciaVisual,
  salvarVisual,
  visualEfetivo,
  visualPadrao,
  type PreferenciaVisual,
  type Visual,
} from '../lib/visual'

// Botao do TEMA VISUAL (classico / novo), ao lado do botao de claro/escuro.
// Troca a identidade visual sem mexer em nenhuma funcionalidade - ver
// lib/visual.ts. Por padrao segue o padrao do sistema (um "P" pequeno no
// botao, igual ao "A" do automatico no tema claro/escuro). Cada clique passa
// para: o tema oposto ao padrao -> o padrao (fixo) -> segue o padrao de novo.
export default function VisualToggle() {
  const t = useTranslations('VisualToggle')
  const [preferencia, setPreferencia] = useState<PreferenciaVisual>('padrao')
  const [padrao, setPadrao] = useState<Visual>('classico')
  // so aplica depois de ler a escolha salva (senao a 1a pintura ja feita pelo
  // script de app/layout.tsx seria desfeita por um instante)
  const [pronto, setPronto] = useState(false)

  useEffect(() => {
    setPadrao(visualPadrao())
    setPreferencia(preferenciaVisualSalva())
    setPronto(true)
  }, [])

  const visual = visualEfetivo(preferencia, padrao)

  // aplica sempre que a escolha mudar
  useEffect(() => {
    if (pronto) aplicarVisual(visual)
  }, [pronto, visual])

  function alternar() {
    const proxima = proximaPreferenciaVisual(preferencia, padrao)
    setPreferencia(proxima)
    salvarVisual(proxima)
  }

  const proxima = proximaPreferenciaVisual(preferencia, padrao)
  const nomeDe = (v: Visual) => t(v === 'novo' ? 'novo' : 'classico')
  const dica =
    (preferencia === 'padrao' ? t('estadoPadrao', { tema: nomeDe(visual) }) : t('estadoFixo', { tema: nomeDe(visual) })) +
    ' · ' +
    (proxima === 'padrao' ? t('cliquePadrao') : t('cliqueTema', { tema: nomeDe(proxima as Visual) }))

  return (
    <button
      type="button"
      onClick={alternar}
      aria-label={dica}
      title={dica}
      data-testid="alternar-visual"
      className="relative flex h-9 w-9 items-center justify-center rounded-full border text-sm text-ink-3 transition-colors hover:text-ink border-slate-300/70 bg-white/60 hover:border-brand-hover/60 dark:border-white/15 dark:bg-white/[0.06] dark:hover:border-white/35"
    >
      <Palette aria-hidden="true" className="h-4 w-4" />
      {preferencia === 'padrao' && (
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-base-border bg-base text-[9px] font-bold leading-none text-brand-300"
        >
          P
        </span>
      )}
    </button>
  )
}
