'use client'

/** Os tres cortes que passam pelo meio do pedaco apontado (RDX-364): a imagem, a borda da pintura e o pedaco em cima. */
import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import type { PedacoEscolhido } from './ProcurarTintaFora'

/** aqui, na lista e no 3D */
export const COR_DO_PEDACO = '#f0349a'
const DO_PEDACO = [1, 3, 5].map((i) => Number.parseInt(COR_DO_PEDACO.slice(i, i + 2), 16))
const DA_BORDA = [255, 214, 64]
/** quanto se ve para cada lado do meio do pedaco */
const ALCANCE_MM = 9

export const PLANOS = ['axial', 'sagital', 'coronal'] as const
type Plano = (typeof PLANOS)[number]
/** eixos de cada imagem: para o lado, para baixo, e o que fica parado. O z cresce para cima */
const EIXOS: Record<Plano, [number, number, number]> = { axial: [0, 1, 2], sagital: [1, 2, 0], coronal: [0, 2, 1] }

/** a imagem do corte, em voxels: cinza com a borda da tinta e o pedaco. `null` fora da caixa = preto */
export function corteDoPedaco({ no3d: { voxels, dimensoes, espacamento }, tinta, tons, centro }: PedacoEscolhido, plano: Plano): { largura: number; altura: number; pontos: Uint8ClampedArray<ArrayBuffer> } {
  const [a, b, c] = EIXOS[plano]
  const raio = [a, b].map((e) => Math.max(2, Math.round(ALCANCE_MM / espacamento[e])))
  const [largura, altura] = raio.map((r) => 2 * r + 1)
  const pontos = new Uint8ClampedArray(4 * largura * altura)
  const lugar = (u: number, v: number): number | null => {
    const p = [0, 0, 0]
    p[a] = centro[a] + u
    p[b] = centro[b] + (b === 2 ? -v : v)
    p[c] = centro[c]
    return p.every((x, e) => x >= 0 && x < dimensoes[e]) ? p[0] + dimensoes[0] * (p[1] + dimensoes[1] * p[2]) : null
  }
  // janela de cinza pelo que aparece na caixa: nem ar nem metal escurecem o dente
  const ordem = Int16Array.from(tons.filter((_, i) => i % 7 === 0)).sort()
  const [de, ate] = [ordem[Math.floor(ordem.length * 0.02)] ?? 0, ordem[Math.floor(ordem.length * 0.98)] ?? 1]
  for (let v = -raio[1], k = 0; v <= raio[1]; v++) for (let u = -raio[0]; u <= raio[0]; u++, k += 4) {
    const i = lugar(u, v)
    pontos[k + 3] = 255
    if (i === null) continue
    const cinza = (255 * (tons[i] - de)) / Math.max(1, ate - de)
    const daBorda = tinta[i] === 1 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => { const j = lugar(u + x, v + y); return j === null || !tinta[j] })
    const cor = voxels[i] ? DO_PEDACO : daBorda ? DA_BORDA : null
    const quanto = voxels[i] ? 0.6 : 0.8
    for (let e = 0; e < 3; e++) pontos[k + e] = cor ? cor[e] * quanto + cinza * (1 - quanto) : cinza
  }
  return { largura, altura, pontos }
}

function Corte({ p, plano }: { p: PedacoEscolhido; plano: Plano }) {
  const t = useTranslations('Segmentacao.tres')
  const tela = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const x = tela.current?.getContext('2d')
    if (!x) return
    const { largura, altura, pontos } = corteDoPedaco(p, plano)
    x.canvas.width = largura
    x.canvas.height = altura
    x.putImageData(new ImageData(pontos, largura, altura), 0, 0)
  }, [p, plano])
  const [a, b] = EIXOS[plano]
  const mm = (e: number) => 2 * ALCANCE_MM + p.no3d.espacamento[e]
  return (
    <figure className="w-[clamp(84px,30%,170px)]">
      <canvas ref={tela} role="img" aria-label={t('fora.corte', { plano: t(`plano.${plano}`) })} className="w-full rounded-lg border border-white/25 [image-rendering:pixelated]" style={{ aspectRatio: `${mm(a)} / ${mm(b)}` }} />
      <figcaption className="mt-0.5 text-center text-[11px] text-slate-200">{t(`plano.${plano}`)}</figcaption>
    </figure>
  )
}

export function CortesDoPedaco({ p }: { p: PedacoEscolhido }) {
  const t = useTranslations('Segmentacao.tres.fora')
  return (
    <div data-cortes-do-pedaco className="pointer-events-none absolute inset-x-2 bottom-10 space-y-1">
      <div className="flex gap-2">{PLANOS.map((plano) => <Corte key={plano} p={p} plano={plano} />)}</div>
      <p className="w-fit rounded bg-black/70 px-2 py-0.5 text-[11px] text-slate-200">{t('legenda')}</p>
    </div>
  )
}
