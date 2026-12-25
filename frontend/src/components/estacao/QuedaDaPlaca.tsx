'use client'

// AVISO DE QUE A PLACA DE VIDEO PAROU (N2-01; RDX-132 e RDX-135, 24/12/2026): diz so o que
// se sabe, oferece as saidas que existem e deixa copiar um diagnostico sem dado pessoal.
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { anotarPasso, placaJaFuncionou, textoDoDiagnostico } from '../../lib/estacao/diagnosticoPlaca'
import { haMedidasSoNestaPagina } from '../../lib/estacao/medidasGuardadas'
import { BOTAO_PRINCIPAL } from './estilo'

/** `parou`: com o exame aberto; `recusou`: o navegador nao deu area de desenho; `semWebgl`: ele desligou o desenho de vez; `voltou`: parou, e a Estacao ja reabriu a imagem */
export type MotivoDaQueda = 'parou' | 'recusou' | 'semWebgl' | 'voltou'
/** o Chrome costuma liberar em 2 minutos; passou disso, esperar nao e mais um bom conselho */
export const ESPERA_RAZOAVEL_MS = 120_000

const TEMPO_PARA_LER_MS = 1000

const BOTAO = 'rounded-lg border border-white/20 px-2.5 py-1 font-semibold text-slate-100 hover:border-white/50'

export default function QuedaDaPlaca({ motivo, voltaSozinha, aoRecarregarImagem, aoFechar, className = '' }: { motivo: MotivoDaQueda; voltaSozinha: boolean; aoRecarregarImagem?: () => void; aoFechar?: () => void; className?: string }) {
  const t = useTranslations('Estacao.imagemPerdida')
  const [demorou, setDemorou] = useState(false)
  /** quando pediu o segundo clique */
  const [confirmar, setConfirmar] = useState(0)
  const [copia, setCopia] = useState<'copiado' | { texto: string } | null>(null)
  useEffect(() => {
    // logo depois de recarregar, a biblioteca trata "desligado" como uma espera de 2 minutos:
    // se esta pagina nunca desenhou, a orientacao completa vem ja
    setDemorou(motivo === 'recusou' && !placaJaFuncionou())
    if (motivo !== 'recusou') return
    const relogio = setTimeout(() => setDemorou(true), ESPERA_RAZOAVEL_MS)
    return () => clearTimeout(relogio)
  }, [motivo])

  async function copiar() {
    const texto = textoDoDiagnostico()
    try {
      await navigator.clipboard.writeText(texto)
      setCopia('copiado')
    } catch {
      setCopia({ texto }) // o navegador nao deixou: a pessoa copia a mao
    }
  }
  // recarregar a imagem mantem as medidas na memoria; recarregar a pagina, nem sempre
  const pedeRecarregar = motivo === 'semWebgl' || demorou
  const soAqui = pedeRecarregar && haMedidasSoNestaPagina()
  function recarregarPagina() {
    // pode ter mudado com o aviso aberto: confere no clique, e pede o segundo clique
    if (haMedidasSoNestaPagina()) {
      if (!confirmar) { setConfirmar(Date.now()); return }
      if (Date.now() - confirmar < TEMPO_PARA_LER_MS) return // clique duplo: ninguem leu
    }
    window.location.reload()
  }
  const voltou = motivo === 'voltou'
  const recado = voltou ? 'voltou' : motivo === 'semWebgl' ? 'semWebgl' : demorou ? 'demorou' : voltaSozinha ? 'voltaSozinha' : 'texto'
  return (
    <div role={voltou ? 'status' : 'alert'} data-queda={recado} className={`absolute inset-x-0 top-6 z-30 mx-auto w-fit max-w-md space-y-2 rounded-xl bg-slate-950/90 [text-shadow:none] px-4 py-3 text-sm text-amber-100 ${className}`}>
      <p>{t(recado)}</p>
      {pedeRecarregar && <p className={soAqui || confirmar ? 'font-semibold' : ''}>{t(soAqui || confirmar ? 'medidasSoAqui' : 'medidasGuardadas')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!voltou && motivo !== 'semWebgl' && (
          <button type="button" onClick={() => { anotarPasso('clicou em Recarregar imagem'); aoRecarregarImagem?.() }} className={BOTAO_PRINCIPAL}>{t('botao')}</button>
        )}
        {pedeRecarregar && (
          <button type="button" onClick={recarregarPagina} className={BOTAO}>{t(confirmar ? 'recarregarMesmoAssim' : 'recarregarPagina')}</button>
        )}
        <button type="button" onClick={() => void copiar()} title={t('semDadoPessoal')} className={BOTAO}>{t('copiar')}</button>
        {aoFechar && <button type="button" onClick={aoFechar} className={BOTAO}>{t('fechar')}</button>}
      </div>
      {copia === 'copiado' && <p role="status" className="text-xs text-slate-200">{t('copiado')}</p>}
      {copia && copia !== 'copiado' && (
        <label className="block text-xs text-slate-200">
          {t('copiarAMao')}
          <textarea readOnly rows={6} value={copia.texto} onFocus={(e) => e.currentTarget.select()} className="mt-1 w-full rounded-md border border-white/20 bg-slate-900 p-2 font-mono text-[11px] text-slate-100" />
        </label>
      )}
      <p className="text-xs text-slate-300">{t('semDadoPessoal')}</p>
    </div>
  )
}
