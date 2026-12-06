'use client'

// ESCALA DAS RADIOGRAFIAS 2D NA CURADORIA (06/12/2026, relatorio de teste
// BUG-16; decisao do Luciano: "Calibracao pelo curador").
//
// Sem calibracao, a regua do visualizador (OHIF) mede em "px" - o Radix tira
// o tamanho do pixel nao confiavel dos metadados (dicomweb_metadados.py). O
// curador mede uma estrutura de tamanho conhecido com a regua; o OHIF avisa
// o comprimento (app-config: "radix-medida") e aqui ele digita o tamanho
// real. Gravado, a regua passa a mostrar mm para todos. O mesmo componente
// da Estacao (CalibrarMedidas) faz a conta e a gravacao.
import { useCallback, useEffect, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { Ruler, X } from 'lucide-react'
import CalibrarMedidas from '../estacao/CalibrarMedidas'
import { buscarCalibracao, type Calibracao } from '../../lib/estacao/calibracao'
import type { Medida } from '../../lib/estacao/cena'

export default function CalibracaoRadiografia({
  serie,
  viewerUrl,
  iframeRef,
}: {
  serie: string | null
  viewerUrl: string | null
  iframeRef: RefObject<HTMLIFrameElement | null>
}) {
  const t = useTranslations('Curadoria.calibracao')
  const [aberta, setAberta] = useState(false)
  const [calibracao, setCalibracao] = useState<Calibracao | null>(null)
  const [ultima, setUltima] = useState<{ valor: number; unidade: string } | null>(null)

  const carregar = useCallback(async () => {
    setCalibracao(serie ? await buscarCalibracao(serie) : null)
  }, [serie])

  useEffect(() => {
    setUltima(null)
    void carregar()
  }, [carregar])

  // a ultima distancia medida na regua do OHIF (so da origem do visualizador)
  useEffect(() => {
    let origem = ''
    try {
      origem = viewerUrl ? new URL(viewerUrl).origin : ''
    } catch {
      origem = ''
    }
    function aoReceber(ev: MessageEvent) {
      if (!origem || ev.origin !== origem) return
      const d = ev.data as { tipo?: string; serie?: string; valor?: unknown; unidade?: unknown }
      if (d?.tipo !== 'radix-medida' || typeof d.valor !== 'number' || !(d.valor > 0)) return
      if (d.serie && serie && d.serie !== serie) return
      setUltima({ valor: d.valor, unidade: String(d.unidade ?? '') })
    }
    window.addEventListener('message', aoReceber)
    return () => window.removeEventListener('message', aoReceber)
  }, [viewerUrl, serie])

  if (!serie) return null
  const emPx = !ultima || ultima.unidade.toLowerCase() !== 'mm'
  // em px, cada pixel "vale 1"; em mm (ja calibrada), vale o pixel calibrado
  const mmEmUso = emPx ? 1 : calibracao?.mm_por_pixel ?? null
  const medidas: Medida[] = ultima ? [{ uid: 'ohif', tipo: 'distancia', plano: null, texto: '', valorMm: ultima.valor }] : []

  function recarregarVisualizador() {
    void carregar()
    setAberta(false)
    const quadro = iframeRef.current
    if (quadro?.src) quadro.src = quadro.src // os metadados novos chegam com a escala nova
  }

  return (
    <div className="pointer-events-auto">
      {!aberta ? (
        <button type="button" onClick={() => setAberta(true)} title={t('dica')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/70 px-2 py-1 text-[11px] text-slate-200 hover:border-white/35">
          <Ruler aria-hidden="true" className="h-3.5 w-3.5" />
          {calibracao ? t('calibrada') : t('naoCalibrada')}
        </button>
      ) : (
        <div className="w-72 space-y-2 rounded-xl border border-white/15 bg-[#0d0f12]/95 p-3 shadow-2xl backdrop-blur" role="dialog" aria-label={t('titulo')}>
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-100">{t('titulo')}</p>
            <button type="button" onClick={() => setAberta(false)} aria-label={t('fechar')} className="rounded p-0.5 text-slate-400 hover:text-white">
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          <CalibrarMedidas
            serie={serie}
            podeCalibrar
            calibracao={calibracao}
            pixelArquivoMm={null}
            mmEmUso={mmEmUso}
            semEscalaFisica={!calibracao}
            medidas={medidas}
            unidade={ultima?.unidade || 'px'}
            abertaInicial
            aoMudar={recarregarVisualizador}
          />
        </div>
      )}
    </div>
  )
}
