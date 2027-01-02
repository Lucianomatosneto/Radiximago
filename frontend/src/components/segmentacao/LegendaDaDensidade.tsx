'use client'

/** A faixa de cores da densidade no 3D (RDX-362): na janela e, desenhada igual, na foto. */
import { useTranslations } from 'next-intl'
import { corDaDensidade, LEGENDA, OPACIDADE_MAXIMA, porDentro } from '../../lib/densidade3d'

const [DE, ATE] = LEGENDA
const MARCAS = [50, 75, 100, 125, 150, 175]
const PASSOS = 31
type Modo = 'densidade' | 'transparente'
const FUNDO_DO_3D = [18, 20, 26]
/** no Transparente, a cor misturada com o fundo: o que quase nao aparece fica escuro tambem na legenda */
function corNaLegenda(modo: Modo, pct: number, laranja: boolean): string {
  if (modo === 'densidade') return `rgb(${corDaDensidade(pct, laranja).join(',')})`
  const { opacidade, cor } = porDentro(pct)
  const quanto = Math.min(1, 0.12 + opacidade / OPACIDADE_MAXIMA)
  return `rgb(${cor.map((c, i) => Math.round(FUNDO_DO_3D[i] + (c - FUNDO_DO_3D[i]) * quanto)).join(',')})`
}
const pctDoPasso = (i: number) => DE + ((ATE - DE) * i) / (PASSOS - 1)

export function LegendaDaDensidade({ modo, laranja }: { modo: Modo; laranja: boolean }) {
  const t = useTranslations('Segmentacao.tres.densidade')
  const faixa = Array.from({ length: PASSOS }, (_, i) => corNaLegenda(modo, pctDoPasso(i), laranja)).join(',')
  return (
    <div role="img" aria-label={t(modo === 'transparente' ? 'legendaDentro' : 'legenda', { de: 50, ate: 175 })} data-legenda-densidade>
      <div className="h-3 rounded border border-white/40" style={{ background: `linear-gradient(to right, ${faixa})` }} />
      <div className="relative h-4 text-[10px] text-slate-200">
        {MARCAS.map((m) => <span key={m} className="absolute -translate-x-1/2" style={{ left: `${((m - DE) / (ATE - DE)) * 100}%` }}>{m}%</span>)}
      </div>
      <div className="flex justify-between text-[10px] text-slate-300"><span>{t('menos')}</span><span>{t('mais')}</span></div>
    </div>
  )
}

/** a foto do 3D com a legenda embaixo: fora da tela, a cor sozinha nao se explica */
export async function fotoComLegenda(png: string, modo: Modo, laranja: boolean, textos: { menos: string; mais: string; aviso: string }): Promise<string> {
  const img = new Image()
  img.src = png
  await img.decode()
  const u = Math.max(10, Math.round(img.width / 70)) // letra proporcional a foto
  const tela = document.createElement('canvas')
  tela.width = img.width
  tela.height = img.height + 7 * u
  const c = tela.getContext('2d')
  if (!c) return png
  c.fillStyle = '#12141a'
  c.fillRect(0, 0, tela.width, tela.height)
  c.drawImage(img, 0, 0)
  const [x0, largura, y] = [Math.round(img.width * 0.15), Math.round(img.width * 0.7), img.height + u]
  for (let i = 0; i < largura; i++) {
    c.fillStyle = corNaLegenda(modo, DE + ((ATE - DE) * i) / largura, laranja)
    c.fillRect(x0 + i, y, 1, 1.4 * u)
  }
  c.fillStyle = '#ffffff'
  c.font = `${u}px sans-serif`
  c.textBaseline = 'top'
  c.textAlign = 'center'
  for (const m of MARCAS) c.fillText(`${m}%`, x0 + ((m - DE) / (ATE - DE)) * largura, y + 1.7 * u)
  c.textAlign = 'right'
  c.fillText(textos.menos, x0 - u / 2, y + 0.2 * u, x0 - u)
  c.textAlign = 'left'
  c.fillText(textos.mais, x0 + largura + u / 2, y + 0.2 * u, x0 - u)
  c.textAlign = 'center'
  c.fillText(textos.aviso, tela.width / 2, y + 3.8 * u, tela.width - 2 * u)
  return tela.toDataURL('image/png')
}
