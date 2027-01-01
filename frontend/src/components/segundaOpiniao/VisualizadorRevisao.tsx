'use client'

import { useTranslations } from 'next-intl'
import type { Marcacao } from '../../lib/marcacoes'
import VisualizadorNativo2D from '../visualizador/VisualizadorNativo2D'
import type { ViewerInfo } from './tipos'

const AVISO = 'pointer-events-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold backdrop-blur-sm'
const Alfinete = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 21s-6-5.5-6-10a6 6 0 0 1 12 0c0 4.5-6 10-6 10z" />
    <circle cx="12" cy="11" r="2" />
  </svg>
)

// A imagem do pedido no visor do Radix, com as marcacoes do curador e, tracejadas em
// rosa, as SUGERIDAS pelo revisor, que nao somem quando as do curador sao escondidas. O
// botao que liga e desliga as do curador aparece SEMPRE (pedido do video, 22/11/2026).
export default function VisualizadorRevisao({
  carregando,
  viewerInfo,
  marcacoes,
  mostrarMarcacoes,
  onAlternarMarcacoes,
  marcacoesSugeridas = [],
  aguardandoParecer = false,
}: {
  carregando: boolean
  viewerInfo: ViewerInfo | null
  marcacoes: Marcacao[]
  mostrarMarcacoes: boolean
  onAlternarMarcacoes: () => void
  marcacoesSugeridas?: Marcacao[]
  /** o pedido ainda espera o parecer de alguem */
  aguardandoParecer?: boolean
}) {
  const t = useTranslations('SegundaOpiniao.visualizador')
  const estudo = viewerInfo?.abrivel ? viewerInfo.study_instance_uid ?? null : null

  return (
    // tela-estacao: o quadro e preto nos dois temas; no claro, os textos saiam escuros sobre ele (RDX-259)
    <div className="tela-estacao relative flex h-full w-full flex-col overflow-hidden rounded-xl border border-base-border bg-black">
      <div className="relative min-h-0 flex-1">
        {carregando ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">{t('carregando')}</div>
        ) : estudo ? (
          <VisualizadorNativo2D
            key={`nativo-${estudo}`}
            estudo={estudo}
            serie={viewerInfo?.series_instance_uid ?? null}
            imagemId={viewerInfo?.orthanc_reference_id}
            marcacoes={marcacoes}
            marcacoesSugeridas={marcacoesSugeridas}
            mostrarMarcacoes={mostrarMarcacoes}
          />
        ) : viewerInfo?.codigo === 'imagem_retirada' ? (
          // sem "Tentar de novo": tentar outra vez nao muda nada (RDX-318)
          <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-slate-200">
            <p className="font-semibold">{t('retirada')}</p>
            {aguardandoParecer && <p className="max-w-md text-slate-300">{t('retiradaPedido')}</p>}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-400">
            {viewerInfo?.motivo ?? t('indisponivel')}
          </div>
        )}
      </div>

      {/* tudo embaixo, numa faixa que quebra a linha: em cima ficam as ferramentas da imagem, que a
          legenda cobria (RDX-266). Em tela pequena, fora da imagem */}
      <div className="flex flex-wrap items-center gap-2 p-3 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:bottom-0 lg:z-10">
        {estudo && marcacoes.length === 0 && (
          <p className={`${AVISO} border-white/30 bg-black/60 text-slate-200`}>
            <Alfinete />
            {t('semMarcacoesCurador')}
          </p>
        )}
        {estudo && marcacoes.length > 0 && (
          <button
            type="button"
            onClick={onAlternarMarcacoes}
            aria-pressed={mostrarMarcacoes}
            className={`${AVISO} transition ${
              mostrarMarcacoes
                ? 'border-amber-300 bg-amber-300/20 text-amber-100'
                : 'border-white/30 bg-black/60 text-slate-200 hover:border-amber-300/70'
            }`}
          >
            <Alfinete />
            {t(mostrarMarcacoes ? 'esconderMarcacoes' : 'mostrarMarcacoes', { total: marcacoes.length })}
          </button>
        )}
        {estudo && marcacoesSugeridas.length > 0 && (
          <p className={`${AVISO} border-pink-400 bg-black/70 text-pink-200`}>
            <span aria-hidden="true" className="inline-block w-5 border-t-2 border-dashed border-pink-400" />
            {t('legendaSugeridas', { total: marcacoesSugeridas.length })}
          </p>
        )}
      </div>
    </div>
  )
}
