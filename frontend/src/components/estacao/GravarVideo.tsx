'use client'

/**
 * VIDEO DA ESTACAO (05/12/2026, item 13 do plano): grava a rolagem dos
 * cortes do quadro ativo, ou a volta do 3D, num video para aulas e slides.
 * Tudo no navegador: nada vai para o servidor. Matematica em
 * lib/estacao/video.ts; gravacao em cena.ts (gravarVideo).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Clapperboard, Download, Square } from 'lucide-react'
import type { Plano } from '../../lib/estacao/cena'
import {
  LIMITES_VIDEO, angulosDaRotacao, cortesDoVideo, duracaoDoVideo, escolherFormato, limparFps, limparSegundos, nomeDoVideo,
  type FormatoVideo, type ModoVideo,
} from '../../lib/estacao/video'
import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, CAMPO, SUCESSO } from './estilo'

export type GravarFn = (
  pedido: { plano: Plano; cortes?: number[]; angulos?: number[]; fps: number; formato: FormatoVideo },
  aoProgresso: (feitos: number, total: number) => void,
  aoComecar: (parar: () => void) => void,
) => Promise<Blob>

export default function GravarVideo({ ativo, mostrado, quadro, marcas, gravar }: {
  /** quadro ativo da Estacao */
  ativo: Plano
  /** o plano que o quadro mostra, para o nome do arquivo (RDX-200); sem isto, o do proprio quadro */
  mostrado?: string
  /** corte atual e total do quadro ativo (planos 2D) */
  quadro?: { corte: number; total: number }
  /** Inicio/Fim marcados no mesmo plano do quadro ativo (numeros da tela) */
  marcas: { de: number; ate: number } | null
  gravar: GravarFn
}) {
  const t = useTranslations('Estacao.video')
  const [modo, setModo] = useState<ModoVideo>(ativo === 'tresD' ? 'rotacao' : 'cortes')
  const [fps, setFps] = useState<number>(LIMITES_VIDEO.fpsPadrao)
  const [segundos, setSegundos] = useState<number>(LIMITES_VIDEO.segundosPadrao)
  const total = quadro?.total ?? 0
  const [de, setDe] = useState(1)
  const [ate, setAte] = useState(total || 1)
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null)
  const [erro, setErro] = useState('')
  const [pronto, setPronto] = useState<{ url: string; nome: string; mb: string } | null>(null)
  const parar = useRef<(() => void) | null>(null)

  // troca de quadro: o modo segue o quadro (3D = volta; 2D = cortes) e a faixa vai ao exame inteiro
  useEffect(() => {
    setModo(ativo === 'tresD' ? 'rotacao' : 'cortes')
    setDe(1)
    setAte(total || 1)
  }, [ativo, total])
  // libera a memoria do video anterior
  useEffect(() => () => { if (pronto) URL.revokeObjectURL(pronto.url) }, [pronto])

  const formato = typeof MediaRecorder === 'undefined' ? null : escolherFormato((m) => MediaRecorder.isTypeSupported(m))
  const cortes = modo === 'cortes' ? cortesDoVideo(de, ate, total) : []
  const angulos = modo === 'rotacao' ? angulosDaRotacao(fps, segundos) : []
  const quadros = modo === 'cortes' ? cortes.length : angulos.length
  const precisa2d = modo === 'cortes' && (ativo === 'tresD' || !total)
  const precisa3d = modo === 'rotacao' && ativo !== 'tresD'
  const gravando = progresso !== null

  async function comecar() {
    if (!formato || precisa2d || precisa3d || !quadros) return
    setErro('')
    if (pronto) URL.revokeObjectURL(pronto.url)
    setPronto(null)
    setProgresso({ feitos: 0, total: quadros })
    try {
      const blob = await gravar(
        { plano: ativo, cortes: modo === 'cortes' ? cortes : undefined, angulos: modo === 'rotacao' ? angulos : undefined, fps: limparFps(fps), formato },
        (feitos, n) => setProgresso({ feitos, total: n }),
        (p) => { parar.current = p },
      )
      if (!blob.size) throw new Error('vazio')
      setPronto({
        url: URL.createObjectURL(blob),
        nome: nomeDoVideo(modo, mostrado ?? ativo, formato.extensao, new Date()),
        mb: (blob.size / 1_048_576).toFixed(1).replace('.', ','),
      })
    } catch {
      setErro(t('erro'))
    } finally {
      parar.current = null
      setProgresso(null)
    }
  }

  if (!formato) return <p className="text-[11px] text-amber-200">{t('semSuporte')}</p>

  return (
    <div className="space-y-2 text-[11px] text-slate-300">
      <p className="leading-relaxed text-slate-500">{t('dica')}</p>
      <div role="radiogroup" aria-label={t('modo')} className="grid grid-cols-2 gap-1">
        {(['cortes', 'rotacao'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={modo === m} disabled={gravando} onClick={() => setModo(m)}
            className={`rounded-lg px-2 py-1.5 ${modo === m ? 'bg-white/[0.18] text-white ring-1 ring-white/30' : 'text-slate-400 hover:bg-white/[0.07]'}`}>
            {t(`modos.${m}`)}
          </button>
        ))}
      </div>

      {modo === 'cortes' ? (
        precisa2d ? <p className="text-amber-200">{t('escolha2d')}</p> : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label>{t('de')}
                <input type="number" min={1} max={total} value={de} disabled={gravando} onChange={(e) => setDe(Number(e.target.value))} className={CAMPO} />
              </label>
              <label>{t('ate')}
                <input type="number" min={1} max={total} value={ate} disabled={gravando} onChange={(e) => setAte(Number(e.target.value))} className={CAMPO} />
              </label>
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" disabled={gravando} onClick={() => { setDe(1); setAte(total) }} className="rounded px-1.5 py-0.5 text-slate-400 hover:bg-white/10">{t('todos', { total })}</button>
              {marcas && (
                <button type="button" disabled={gravando} onClick={() => { setDe(marcas.de); setAte(marcas.ate) }} className="rounded px-1.5 py-0.5 text-slate-400 hover:bg-white/10">{t('usarInicioFim')}</button>
              )}
            </div>
          </>
        )
      ) : precisa3d ? <p className="text-amber-200">{t('escolha3d')}</p> : (
        <label className="block">{t('segundos')}
          <input type="number" min={LIMITES_VIDEO.segundosMin} max={LIMITES_VIDEO.segundosMax} value={segundos} disabled={gravando}
            onChange={(e) => setSegundos(Number(e.target.value))} onBlur={() => setSegundos(limparSegundos(segundos))} className={CAMPO} />
        </label>
      )}

      <label className="block">{t('velocidade')}
        <input type="number" min={LIMITES_VIDEO.fpsMin} max={LIMITES_VIDEO.fpsMax} value={fps} disabled={gravando}
          onChange={(e) => setFps(Number(e.target.value))} onBlur={() => setFps(limparFps(fps))} className={CAMPO} />
      </label>
      {!precisa2d && !precisa3d && quadros > 0 && (
        <p className="font-mono text-slate-400">{t('resumo', { quadros, segundos: String(duracaoDoVideo(quadros, fps)).replace('.', ','), formato: formato.extensao.toUpperCase() })}</p>
      )}

      {gravando ? (
        <div className="space-y-1">
          <div role="progressbar" aria-label={t('gravando')} aria-valuemin={0} aria-valuemax={progresso.total} aria-valuenow={progresso.feitos} className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-brand-300/80" style={{ width: `${(progresso.feitos / Math.max(1, progresso.total)) * 100}%` }} />
          </div>
          <p>{t('gravandoN', { feitos: progresso.feitos, total: progresso.total })}</p>
          <button type="button" onClick={() => parar.current?.()} className={BOTAO_SECUNDARIO}>
            <Square aria-hidden="true" className="h-3.5 w-3.5" /> {t('parar')}
          </button>
        </div>
      ) : (
        <button type="button" onClick={comecar} disabled={precisa2d || precisa3d || !quadros} className={BOTAO_PRINCIPAL}>
          <Clapperboard aria-hidden="true" className="h-4 w-4" /> {t('gravar')}
        </button>
      )}

      {erro && <p role="alert" className="text-red-300">{erro}</p>}
      {pronto && (
        <div className="space-y-1">
          <p role="status" className={SUCESSO}>{t('pronto', { mb: pronto.mb })}</p>
          <a href={pronto.url} download={pronto.nome} className={BOTAO_SECUNDARIO}>
            <Download aria-hidden="true" className="h-3.5 w-3.5" /> {t('baixar')}
          </a>
        </div>
      )}
      <p className="text-slate-500">{t('aviso')}</p>
    </div>
  )
}
