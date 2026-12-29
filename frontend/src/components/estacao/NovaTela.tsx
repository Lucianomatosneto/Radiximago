'use client'

// PECAS DA NOVA TELA DA ESTACAO (RDX-038): barra dos 6 modos, secoes do modo
// escolhido e os avisos do alto. Ver lib/estacao/modos.ts.
import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Bone, Eye, FileText, GraduationCap, Paintbrush, Ruler, Scissors, type LucideIcon } from 'lucide-react'
import { MODOS, modoDoGrupo, type ChaveGrupo, type Modo } from '../../lib/estacao/modos'
import type { SituacaoDoCaderno } from '../../lib/estacao/useMedidasGuardadas'
import { ALTERNAR_DESLIGADO, ALTERNAR_LIGADO, FOCO, VIDRO } from './estilo'
import { MEDIDAS_NAO_SALVAS } from './MedidasSalvas'

const ICONES: Record<Modo, LucideIcon> = { ver: Eye, medir: Ruler, reconstruir: Scissors, segmentar: Paintbrush, planejar: Bone, ensinar: GraduationCap }
const BOTAO = 'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition'

export function BarraDosModos({ modo, aoEscolher, medidas, ficha, layouts, estreita, emDuasFileiras }: {
  modo: Modo | null
  aoEscolher: (m: Modo) => void
  medidas: number
  /** null = exame sem ficha */
  ficha: { aberta: boolean; alternar: () => void } | null
  layouts: ReactNode
  /** pouca largura: o nome fica embaixo do icone, para os seis modos caberem sem rolar (RDX-220) */
  estreita: boolean
  /** os layouts e a ficha descem para a segunda fileira */
  emDuasFileiras: boolean
}) {
  const t = useTranslations('Estacao')
  return (
    <div className={`col-span-3 flex min-w-0 items-stretch ${emDuasFileiras ? 'flex-wrap justify-between gap-x-2 gap-y-0.5' : 'gap-2'} rounded-xl px-1.5 py-0.5 ${VIDRO}`}>
      <div role="group" aria-label={t('modos.rotulo')} className={`flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none] ${emDuasFileiras ? 'basis-full' : 'flex-1'} ${estreita ? '' : 'gap-1'}`}>
        {MODOS.map((m) => {
          const Icone = ICONES[m]
          return (
            <button key={m} type="button" onClick={() => aoEscolher(m)} aria-pressed={modo === m} title={t(`modos.${m}.dica`)} data-modo={m}
              className={`${estreita ? 'relative flex shrink-0 grow flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1 text-[10px] font-semibold leading-none transition' : BOTAO} ${modo === m ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
              <Icone aria-hidden="true" className="h-4 w-4" />
              {t(`modos.${m}.nome`)}
              {m === 'medir' && medidas > 0 && <span aria-hidden="true" className={`rounded-full bg-brand/90 px-1 font-mono text-[9px] text-slate-950 ${estreita ? 'absolute right-0 top-0' : ''}`}>{medidas}</span>}
            </button>
          )
        })}
      </div>
      {layouts}
      {ficha && (
        <button type="button" onClick={ficha.alternar} aria-pressed={ficha.aberta} title={t('grupos.ficha.dica')}
          className={`${BOTAO} ${ficha.aberta ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
          <FileText aria-hidden="true" className="h-4 w-4" />
          {t('modos.ficha')}
        </button>
      )}
    </div>
  )
}

/** As secoes do modo escolhido, no alto do painel. Com uma so, mostra apenas a descricao. */
export function SecoesDoModo({ grupos, atual, aoEscolher }: { grupos: readonly ChaveGrupo[]; atual: ChaveGrupo; aoEscolher: (c: ChaveGrupo) => void }) {
  const t = useTranslations('Estacao.grupos')
  const doModo = useTranslations('Estacao.modos')
  const modo = grupos.length === 1 ? modoDoGrupo(atual) : null
  return (
    <>
      {grupos.length > 1 && (
        <div role="group" aria-label={t('rotulo')} className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-white/[0.08] bg-slate-950/95 p-1.5">
          {grupos.map((g) => (
            <button key={g} type="button" onClick={() => aoEscolher(g)} aria-pressed={atual === g} title={t(`${g}.dica`)}
              className={`rounded-lg px-2 py-1 text-[11px] transition ${atual === g ? ALTERNAR_LIGADO : ALTERNAR_DESLIGADO} ${FOCO}`}>
              {t(`${g}.nome`)}
            </button>
          ))}
        </div>
      )}
      <p data-testid="descricao-grupo" className="mx-2 mt-2 rounded-lg bg-white/[0.04] px-2 py-1.5 text-[11px] leading-snug text-slate-300">{modo ? doModo(`${modo}.dica`) : t(`${atual}.dica`)}</p>
    </>
  )
}

/** "Nao calibrado", sempre a vista no alto, e o estado das medidas, se couber (a falha tem aviso sobre a imagem). */
export function AvisosDoAlto({ semCalibrar, medidas }: { semCalibrar: boolean; medidas: SituacaoDoCaderno | null }) {
  const t = useTranslations('Estacao')
  const escala = useTranslations('Escala')
  const falhou = medidas !== null && MEDIDAS_NAO_SALVAS.includes(medidas.estado)
  const situacao = !medidas ? '' : medidas.estado !== 'salvo' ? t(`medidasSalvas.estado.${medidas.estado}`)
    : medidas.salvaEm ? t('medidasSalvas.salvoAs', { hora: medidas.salvaEm }) : ''
  return (
    <div className="flex min-w-0 items-center gap-2 text-[11px]">
      {semCalibrar && (
        <span title={t('modos.naoCalibradoDica')} className="shrink-0 rounded-md border border-amber-300/40 bg-amber-300/10 px-1.5 py-0.5 font-semibold uppercase tracking-wide text-amber-200">
          {escala('naoCalibrado')}
        </span>
      )}
      {situacao && <span title={situacao} className={`hidden truncate lg:inline ${falhou ? 'text-amber-200' : 'text-slate-300'}`} data-estado-medidas={medidas?.estado}>{situacao}</span>}
    </div>
  )
}
