'use client'

// VISOR DAS IMAGENS ENVIADAS E RECEBIDAS (17/12/2026; sem OHIF desde a RDX-312).
//
// Abre o visor do Radix, igual ao das imagens salvas, mas ENXUTO: os envios sao
// rastreados pela REFERENCIA do Orthanc (nao tem curation_id garantido), entao aqui
// NAO entram o painel de curadoria nem as anotacoes, que iriam para o id errado. So a
// imagem, a barra de ferramentas e a navegacao entre as selecionadas. Tomografia e
// ressonancia passam os cortes pela roda do mouse e pela barra lateral.

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { eVolume, listarSeries } from '../../lib/estacao/dados'
import VisualizadorNativo2D from '../visualizador/VisualizadorNativo2D'

export type ItemEnvioVisor = {
  id: number
  numero: number
  study_instance_uid: string | null
  /** exame em cortes: se a Estacao souber montar o volume, ganha o caminho para ela (RDX-382) */
  em_volume?: boolean
}

export default function VisorEnviosNativo({
  itens,
  indiceInicial = 0,
  onFechar,
}: {
  itens: ItemEnvioVisor[]
  indiceInicial?: number
  onFechar: () => void
}) {
  const t = useTranslations('VisorEnvios')
  const total = itens.length
  const [ativo, setAtivo] = useState(() => Math.min(Math.max(0, indiceInicial), Math.max(0, total - 1)))

  const ir = useCallback(
    (passo: number) => setAtivo((a) => Math.min(Math.max(0, a + passo), total - 1)),
    [total],
  )

  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') onFechar()
      else if (e.key === 'ArrowLeft') ir(-1)
      else if (e.key === 'ArrowRight') ir(1)
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [ir, onFechar])

  // o servidor chama de volume mais do que a Estacao monta (poucos cortes, ultrassom): quem decide e a regra dela
  const emCortes = itens[ativo]?.em_volume ? itens[ativo].study_instance_uid : null
  const [naEstacao, setNaEstacao] = useState<string | null>(null)
  useEffect(() => {
    if (!emCortes) return
    let vivo = true
    listarSeries(emCortes).then((series) => { if (vivo && series.some(eVolume)) setNaEstacao(emCortes) }, () => {}) // sem resposta, sem botao: a imagem ja diz o erro
    return () => { vivo = false }
  }, [emCortes])

  if (!total) return null
  const item = itens[ativo]
  const estudo = item.study_instance_uid

  return (
    <div role="dialog" data-cobre-a-tela aria-label={t('titulo')} aria-modal="true" className="fixed inset-0 z-250 flex flex-col bg-black/95">
      {/* cabeçalho: contador, navegação e fechar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-base-border/60 bg-base/80 px-4 py-2 backdrop-blur-md">
        <span className="text-sm font-medium text-ink">{t('titulo')}</span>
        <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-medium text-ink">
          {t('contador', { n: ativo + 1, total })}
        </span>
        {/* mesma permissao de sempre: a portaria das imagens confere cada pedido da Estacao */}
        {emCortes && naEstacao === emCortes && (
          <>
            <Link
              href={`/estacao?estudo=${encodeURIComponent(emCortes)}`}
              aria-describedby="envio-sem-ficha"
              data-abrir-estacao
              className="shrink-0 rounded-lg border border-base-border bg-base-surface/50 px-2.5 py-1 text-xs font-semibold text-ink transition max-sm:order-1 hover:border-brand hover:text-brand"
            >
              {t('estacao')}
            </Link>
            <p id="envio-sem-ficha" className="text-xs text-ink-2 max-sm:order-2 max-sm:basis-0 max-sm:grow">{t('semFicha')}</p>
          </>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {total > 1 && (
            <>
              <button
                type="button"
                onClick={() => ir(-1)}
                disabled={ativo === 0}
                aria-label={t('anterior')}
                title={t('anterior')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-base-border bg-base-surface/50 text-ink-2 transition hover:border-brand hover:text-brand disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => ir(1)}
                disabled={ativo === total - 1}
                aria-label={t('proxima')}
                title={t('proxima')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-base-border bg-base-surface/50 text-ink-2 transition hover:border-brand hover:text-brand disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onFechar}
            aria-label={t('fechar')}
            title={t('fechar')}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-base-border bg-base-surface/50 text-ink-2 transition hover:border-red-500 hover:text-red-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        {estudo ? (
          <VisualizadorNativo2D
            key={`envio-${item.id}-${estudo}`}
            estudo={estudo}
            imagemId={item.id}
            historicoEdicao
            recolhivel={false}
            className="h-full w-full"
          />
        ) : (
          <div className="flex h-full items-center justify-center p-8 text-center">
            <p className="text-sm text-slate-200">{t('semEstudo')}</p>
          </div>
        )}
      </div>
    </div>
  )
}
