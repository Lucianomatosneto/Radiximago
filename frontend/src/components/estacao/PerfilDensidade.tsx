'use client'

/**
 * GRAFICO DO PERFIL DE DENSIDADE de uma medida de distancia (05/12/2026,
 * Onda 3, item 6): HU ao longo da linha, com a linha do limiar e os trechos
 * acima dele (ex.: cortical). Uso educacional.
 */
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { caminhoDoPerfil, resumoDoPerfil, type PontoPerfil } from '../../lib/estacao/perfil'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'

const L = 260
const A = 96
const LIMIARES = [400, 700, 1000]

export default function PerfilDensidade({ comprimentoMm, pontos, calibrado, emPixels }: {
  comprimentoMm: number; pontos: PontoPerfil[]; calibrado?: boolean | null
  /** exame sem tamanho de pixel: o "mm" do motor e 1 por pixel, e so vale como px (RDX-148) */
  emPixels?: boolean
}) {
  const t = useTranslations('Estacao.perfil')
  const comEscala = useMarcaDeEscala()
  const [limiar, setLimiar] = useState(700)
  /** o comprimento com a unidade que ele tem de verdade */
  const num = (v: number) => v.toFixed(1).replace('.', ',')
  const medida = (chave: 'grafico' | 'acima', v: Record<string, number>, valor: number) =>
    comEscala(t(chave, { ...v, medida: `${num(valor)} ${emPixels ? 'px' : 'mm'}` }), emPixels ? null : calibrado)
  const resumo = resumoDoPerfil(pontos, limiar)
  if (!resumo) return null
  const huMin = Math.min(-1000, resumo.menor)
  const huMax = Math.max(2000, resumo.maior)
  const yLimiar = A - ((limiar - huMin) / (huMax - huMin)) * A
  const total = pontos[pontos.length - 1].mm || 1
  return (
    <figure className="space-y-1 rounded-lg border border-white/[0.08] bg-black/30 p-2">
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={medida('grafico', {}, comprimentoMm)} className="h-24 w-full">
        {resumo.trechos.map((tr, i) => (
          <rect key={i} x={(tr.de / total) * L} y={0} width={Math.max(1, ((tr.ate - tr.de) / total) * L)} height={A} fill="rgba(45,212,191,0.12)" />
        ))}
        <line x1={0} x2={L} y1={yLimiar} y2={yLimiar} stroke="rgba(250,204,21,0.7)" strokeDasharray="4 3" strokeWidth={1} />
        <path d={caminhoDoPerfil(pontos, L, A, huMin, huMax)} fill="none" stroke="#e2e8f0" strokeWidth={1.5} />
      </svg>
      <figcaption className="space-y-1 text-[11px] text-slate-300">
        <div className="flex flex-wrap items-center gap-1">
          <span>{t('limiar')}</span>
          {LIMIARES.map((v) => (
            <button key={v} type="button" onClick={() => setLimiar(v)} aria-pressed={limiar === v}
              className={`rounded px-1.5 py-0.5 font-mono ${limiar === v ? 'bg-white/20 text-white' : 'text-slate-400 hover:bg-white/10'}`}>{v}</button>
          ))}
          <span className="text-slate-500">HU</span>
        </div>
        <p className="font-mono">{t('resumo', { menor: resumo.menor, maior: resumo.maior, media: resumo.media })}</p>
        <p className="font-mono text-brand-300">{medida('acima', { trechos: resumo.trechos.length, limiar }, resumo.totalAcimaMm)}</p>
        <p className="text-slate-500">{t('aviso')}</p>
      </figcaption>
    </figure>
  )
}
