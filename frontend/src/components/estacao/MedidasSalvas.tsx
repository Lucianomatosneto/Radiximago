'use client'

// SITUACAO DAS MEDIDAS GUARDADAS (RDX-036): se estao salvas, de quem sao e como
// a lista estava antes. `AvisoDasMedidas` aparece sobre a imagem quando algo falha.
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { CadernoDeMedidas, EstadoDasMedidas, VersaoDasMedidas } from '../../lib/estacao/medidasGuardadas'
import type { SituacaoDoCaderno } from '../../lib/estacao/useMedidasGuardadas'

export const MEDIDAS_NAO_SALVAS: EstadoDasMedidas[] = ['insistindo', 'erro', 'semLista', 'cheio']
const BOTAO = 'rounded-lg border border-white/15 px-1.5 py-0.5 font-semibold text-slate-100 hover:border-white/40'

export function AvisoDasMedidas({ situacao, aoTentar, aoLer }: { situacao: SituacaoDoCaderno | null; aoTentar: () => void; aoLer: () => void }) {
  const t = useTranslations('Estacao.medidasSalvas')
  const fecharAviso = useTranslations('Comum')('fecharAviso')
  if (situacao?.descartadas && !MEDIDAS_NAO_SALVAS.includes(situacao.estado)) {
    return (
      <div role="alert" className="absolute inset-x-0 bottom-10 z-20 mx-auto flex w-fit max-w-md items-center gap-3 rounded-xl border border-amber-300/40 bg-slate-950 px-4 py-2 text-xs text-amber-100">
        <p>{t('descartadas', { n: situacao.descartadas })}</p>
        <button type="button" onClick={aoLer} aria-label={fecharAviso} title={fecharAviso} className={`shrink-0 ${BOTAO}`}>✕</button>
      </div>
    )
  }
  if (!situacao || !MEDIDAS_NAO_SALVAS.includes(situacao.estado)) return null
  return (
    <div role="alert" className="absolute inset-x-0 bottom-10 z-20 mx-auto flex w-fit max-w-md items-center gap-3 rounded-xl border border-amber-300/40 bg-slate-950 px-4 py-2 text-xs text-amber-100">
      <p>{t(`estado.${situacao.estado}`)}</p>
      {situacao.estado !== 'cheio' && <button type="button" onClick={aoTentar} className={`shrink-0 ${BOTAO}`}>{t('tentar')}</button>}
    </div>
  )
}

export default function MedidasSalvas({ situacao, caderno }: { situacao: SituacaoDoCaderno | null; caderno: () => CadernoDeMedidas | null }) {
  const t = useTranslations('Estacao.medidasSalvas')
  const [aberta, setAberta] = useState(false)
  const [versoes, setVersoes] = useState<VersaoDasMedidas[] | null>(null)
  const [erro, setErro] = useState(false)
  if (!situacao) return null

  async function abrir() {
    setAberta(true)
    setErro(false)
    setVersoes(null)
    try {
      setVersoes((await caderno()?.versoes()) ?? [])
    } catch {
      setErro(true)
    }
  }
  const { estado, salvaEm, autor } = situacao
  return (
    <div className="space-y-1 text-[11px] leading-snug text-slate-400">
      <p aria-live="polite" className={MEDIDAS_NAO_SALVAS.includes(estado) ? 'text-amber-100' : ''}>
        {estado === 'salvo' && salvaEm ? t('salvoAs', { hora: salvaEm }) : t(`estado.${estado}`)}
      </p>
      {autor && <p>{t('autor', { nome: autor })}</p>}
      {estado !== 'soNaPagina' && estado !== 'abrindo' && (
        <button type="button" aria-expanded={aberta} onClick={() => (aberta ? setAberta(false) : void abrir())} className="font-semibold text-brand-300 underline">
          {t(aberta ? 'fecharVersoes' : 'abrirVersoes')}
        </button>
      )}
      {aberta && (
        <div aria-live="polite" className="rounded-lg border border-white/10 p-1.5">
          {erro ? <p role="alert" className="text-red-200">{t('versoesErro')}</p>
            : versoes === null ? <p>{t('estado.abrindo')}</p>
            : versoes.length === 0 ? <p>{t('versoesNenhuma')}</p>
            : (
              <ul className="space-y-1">
                {versoes.map((v) => (
                  <li key={v.id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1">{t('versao', { quando: new Date(v.salva_em), n: v.medidas.length })}</span>
                    <button type="button" className={BOTAO} aria-label={t('usarDica', { quando: new Date(v.salva_em) })}
                      onClick={() => { caderno()?.usarVersao(v.medidas); setAberta(false) }}>
                      {t('usar')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}
