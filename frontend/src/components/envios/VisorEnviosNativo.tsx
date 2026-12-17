'use client'

// VISOR NATIVO DAS "IMAGENS ENVIADAS POR MIM" (pedido do Luciano, 17/12/2026).
//
// Antes, "Ver" nessa seção abria o OHIF em outra aba. Agora abre o visor
// nativo do Radix (Cornerstone), igual às imagens salvas - mas de forma
// ENXUTA e segura: os envios são rastreados pela REFERÊNCIA do Orthanc
// (não têm curation_id garantido), então aqui NÃO entra o painel de
// curadoria nem as anotações (que são gravadas por curation_id e iriam
// para o id errado). Só o visor 2D nativo, com a barra de ferramentas dele
// no topo (inverter, girar, zoom, régua, ângulo), navegação entre as
// selecionadas e a rede de segurança "Ver no OHIF".
//
// O visor nativo 2D não folheia volumes; para tomografia/ressonância (vários
// cortes) o certo continua sendo o OHIF, aberto numa nova aba.

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react'
import VisualizadorNativo2D from '../visualizador/VisualizadorNativo2D'
import { estudoDe, ehVolumetrica } from '../../lib/viewerUrl'

export type ItemEnvioVisor = {
  id: number
  numero: number
  viewer_url: string | null
  tipo_radiografia?: string | null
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

  if (!total) return null
  const item = itens[ativo]
  const estudo = estudoDe(item.viewer_url)
  const volumetrica = ehVolumetrica(item)
  const podeNativo = !!estudo && !volumetrica

  function abrirOhif() {
    if (item.viewer_url) window.open(item.viewer_url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div role="dialog" aria-label={t('titulo')} aria-modal="true" className="fixed inset-0 z-250 flex flex-col bg-black/95">
      {/* cabeçalho: contador, navegação e fechar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-base-border/60 bg-base/80 px-4 py-2 backdrop-blur-md">
        <span className="text-sm font-medium text-ink">{t('titulo')}</span>
        <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-medium text-brand">
          {t('contador', { n: ativo + 1, total })}
        </span>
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

      {/* corpo: visor nativo 2D ou, para volumes/sem estudo, a ponte para o OHIF */}
      <div className="relative min-h-0 flex-1">
        {podeNativo ? (
          <VisualizadorNativo2D
            key={`envio-${item.id}-${estudo}`}
            estudo={estudo!}
            serie={null}
            historicoEdicao
            recolhivel={false}
            aoVerNoOhif={abrirOhif}
            className="h-full w-full"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-ink-2">{volumetrica ? t('volumeOhif') : t('semEstudo')}</p>
            {item.viewer_url && (
              <button
                type="button"
                onClick={abrirOhif}
                className="flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-hover"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {t('abrirOhif')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
