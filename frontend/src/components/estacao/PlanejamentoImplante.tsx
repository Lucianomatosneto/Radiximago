'use client'

/**
 * PLANEJAMENTO EDUCACIONAL: IMPLANTE VIRTUAL E CANAL MANDIBULAR (05/12/2026,
 * Onda 3 itens 5 e 7). Painel (escolhas) e camada desenhada por cima de cada
 * quadro de plano. Contas em lib/estacao/implante.ts.
 * USO EDUCACIONAL, NAO VALIDADO PARA PLANEJAMENTO CLINICO.
 */
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  COMPRIMENTOS_MM, DIAMETROS_MM, distanciaAoPlano, formaNoPlano, type Implante, type Vetor,
} from '../../lib/estacao/implante'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { Pilula } from './partes'

const MARGEM_MAXIMA_MM = 5
const COR_CANAL = '#fb923c'
const COR_OK = '#2dd4bf'
const COR_ALERTA = '#f87171'

export interface EstadoPlanejamento {
  canal: Vetor[]
  marcandoCanal: boolean
  implante: Implante | null
  diametroMm: number
  comprimentoMm: number
  margemMm: number
  folga: { folgaMm: number; pontoCanal: Vetor } | null
}

/** camada SVG por cima de um quadro de plano */
export function CamadaPlanejamento({ estado, naTela, plano, rotulo }: {
  estado: EstadoPlanejamento
  naTela: (mundo: Vetor) => [number, number] | null
  plano: { normal: Vetor; centro: Vetor } | null
  rotulo: string
}) {
  if (!plano || (!estado.canal.length && !estado.implante)) return null
  const alerta = estado.folga !== null && estado.folga.folgaMm < estado.margemMm
  const corImplante = alerta ? COR_ALERTA : COR_OK
  const perto = (p: Vetor) => distanciaAoPlano(p, plano.normal, plano.centro) <= 1.5
  const tela = estado.canal.map((p) => naTela(p))
  let implanteSvg: React.ReactNode = null
  if (estado.implante) {
    const forma = formaNoPlano(estado.implante, plano.normal)
    const dist = distanciaAoPlano(estado.implante.centro, plano.normal, plano.centro)
    if (forma.tipo === 'circulo') {
      const c = naTela(forma.centro)
      const b = naTela(forma.borda)
      if (c && b && dist <= estado.implante.comprimentoMm / 2) {
        implanteSvg = <circle cx={c[0]} cy={c[1]} r={Math.hypot(b[0] - c[0], b[1] - c[1])} fill="none" stroke={corImplante} strokeWidth={2} />
      }
    } else {
      const cantos = forma.cantos.map((p) => naTela(p))
      if (cantos.every(Boolean)) {
        const pts = (cantos as [number, number][]).map(([x, y]) => `${x},${y}`).join(' ')
        const topo = naTela(forma.topo)
        implanteSvg = (
          <g>
            <polygon points={pts} fill={`${corImplante}22`} stroke={corImplante} strokeWidth={2}
              strokeDasharray={dist > estado.implante.diametroMm / 2 ? '5 4' : undefined} />
            {topo && <circle cx={topo[0]} cy={topo[1]} r={3} fill={corImplante} />}
          </g>
        )
      }
    }
  }
  const pontoAlerta = alerta && estado.folga ? naTela(estado.folga.pontoCanal) : null
  return (
    <svg role="img" aria-label={rotulo} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
      {tela.map((p, i) => {
        const q = tela[i - 1]
        if (!p || i === 0 || !q) return null
        return <line key={`l${i}`} x1={q[0]} y1={q[1]} x2={p[0]} y2={p[1]} stroke={COR_CANAL} strokeWidth={2}
          opacity={perto(estado.canal[i]) || perto(estado.canal[i - 1]) ? 1 : 0.3} />
      })}
      {tela.map((p, i) => p && (
        <circle key={`p${i}`} cx={p[0]} cy={p[1]} r={perto(estado.canal[i]) ? 4 : 2.5} fill={COR_CANAL} opacity={perto(estado.canal[i]) ? 1 : 0.4} />
      ))}
      {implanteSvg}
      {pontoAlerta && <circle cx={pontoAlerta[0]} cy={pontoAlerta[1]} r={7} fill="none" stroke={COR_ALERTA} strokeWidth={2} />}
    </svg>
  )
}

/** painel lateral */
export default function PlanejamentoImplante({ estado, mudar, colocarImplante, aoMarcar, calibrado }: {
  calibrado?: boolean | null
  estado: EstadoPlanejamento
  mudar: (m: Partial<EstadoPlanejamento>) => void
  colocarImplante: () => void
  aoMarcar: (ligar: boolean) => void
}) {
  const t = useTranslations('Estacao.planejamento')
  const [passou, setPassou] = useState(false)
  const comEscala = useMarcaDeEscala()
  const num = (v: number) => String(v).replace('.', ',')
  const alerta = estado.folga !== null && estado.folga.folgaMm < estado.margemMm
  return (
    <div className="space-y-2 text-xs">
      <p role="note" className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-[11px] leading-snug text-amber-100">{t('aviso')}</p>

      <p className="font-medium text-slate-200">{t('canal')}</p>
      <div className="grid grid-cols-3 gap-1.5">
        <Pilula ativo={estado.marcandoCanal} onClick={() => aoMarcar(!estado.marcandoCanal)} titulo={t('marcarDica')}>
          {estado.marcandoCanal ? t('parar') : t('marcar')}
        </Pilula>
        <Pilula onClick={() => mudar({ canal: estado.canal.slice(0, -1) })}>{t('desfazerPonto')}</Pilula>
        <Pilula onClick={() => mudar({ canal: [] })}>{t('limpar')}</Pilula>
      </div>
      <p className="text-[11px] text-slate-400" role="status">
        {estado.marcandoCanal ? t('marcando', { n: estado.canal.length }) : t('pontos', { n: estado.canal.length })}
      </p>

      <p className="font-medium text-slate-200">{t('implante')}</p>
      <div role="group" aria-label={t('diametro')} className="flex flex-wrap gap-1">
        {DIAMETROS_MM.map((d) => (
          <Pilula key={d} ativo={estado.diametroMm === d} onClick={() => mudar({ diametroMm: d })} rotulo={t('diametroMm', { mm: num(d) })}>⌀{num(d)}</Pilula>
        ))}
      </div>
      <div role="group" aria-label={t('comprimento')} className="flex flex-wrap gap-1">
        {COMPRIMENTOS_MM.map((c) => (
          <Pilula key={c} ativo={estado.comprimentoMm === c} onClick={() => mudar({ comprimentoMm: c })} rotulo={t('comprimentoMm', { mm: num(c) })}>{num(c)}</Pilula>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Pilula onClick={colocarImplante} titulo={t('colocarDica')}>{estado.implante ? t('mover') : t('colocar')}</Pilula>
        <Pilula onClick={() => mudar({ implante: null })}>{t('tirar')}</Pilula>
      </div>
      <label className="flex items-center gap-2 text-slate-400">
        {t('margem')}
        <input type="number" min={0.5} max={MARGEM_MAXIMA_MM} step={0.5} value={estado.margemMm} onChange={(e) => {
            const mm = Number(e.target.value)
            setPassou(mm > MARGEM_MAXIMA_MM)
            mudar({ margemMm: Math.min(MARGEM_MAXIMA_MM, Math.max(0.5, mm || 0.5)) })
          }}
          className="w-16 rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-slate-100" />
      </label>
      <p role="status" className={`text-[11px] ${passou ? 'text-amber-200' : 'text-slate-400'}`}>{t(passou ? 'margemPassou' : 'margemLimite', { max: num(MARGEM_MAXIMA_MM) })}</p>
      {estado.implante && (
        <p role={alerta ? 'alert' : 'status'} className={`rounded-lg px-2 py-1.5 font-mono text-[11px] ${alerta ? 'border border-red-400/50 bg-red-500/15 text-red-200' : 'text-brand-300'}`}>
          {estado.folga === null
            ? t('semCanal')
            : estado.folga.folgaMm < 0
              ? comEscala(t('invade', { mm: num(Math.abs(estado.folga.folgaMm)) }), calibrado)
              : comEscala(alerta
                ? t('abaixoMargem', { mm: num(estado.folga.folgaMm), margem: num(estado.margemMm) })
                : t('folga', { mm: num(estado.folga.folgaMm) }), calibrado)}
        </p>
      )}
    </div>
  )
}
