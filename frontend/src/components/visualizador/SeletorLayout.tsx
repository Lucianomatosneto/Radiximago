'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

// Seletor de layout da area de imagens (quantas imagens lado a lado), no
// estilo dos sistemas PACS: atalhos prontos (1, 2, 3, 4, 8 e 10 imagens) e
// um "Personalizar" em que a pessoa passa o mouse numa grade e escolhe
// linhas x colunas (como inserir tabela no Word).

export interface Grade {
  linhas: number
  colunas: number
}

export const PRESETS: { rotulo: string; grade: Grade }[] = [
  { rotulo: '1', grade: { linhas: 1, colunas: 1 } },
  { rotulo: '2', grade: { linhas: 1, colunas: 2 } },
  { rotulo: '3', grade: { linhas: 1, colunas: 3 } },
  { rotulo: '4', grade: { linhas: 2, colunas: 2 } },
  { rotulo: '8', grade: { linhas: 2, colunas: 4 } },
  { rotulo: '10', grade: { linhas: 2, colunas: 5 } },
]

const MAX_LINHAS = 4
const MAX_COLUNAS = 5

function Icone({ grade, tamanho = 18 }: { grade: Grade; tamanho?: number }) {
  const g = 1.5
  const w = (tamanho - g * (grade.colunas - 1)) / grade.colunas
  const h = (tamanho - g * (grade.linhas - 1)) / grade.linhas
  const quadros = []
  for (let l = 0; l < grade.linhas; l++)
    for (let c = 0; c < grade.colunas; c++)
      quadros.push(<rect key={`${l}-${c}`} x={c * (w + g)} y={l * (h + g)} width={w} height={h} rx={1} />)
  return (
    <svg viewBox={`0 0 ${tamanho} ${tamanho}`} width={tamanho} height={tamanho} fill="currentColor" aria-hidden="true">
      {quadros}
    </svg>
  )
}

/** distancia minima entre o menu e a borda da tela */
const MARGEM = 8

export default function SeletorLayout({
  grade,
  onEscolher,
  onAbrir,
}: {
  grade: Grade
  onEscolher: (grade: Grade) => void
  /** avisa quando o menu abre (o visualizador fecha o quadro ampliado, que ficaria por cima) */
  onAbrir?: () => void
}) {
  const t = useTranslations('Visualizador.layout')
  const [aberto, setAberto] = useState(false)
  const [hover, setHover] = useState<Grade | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  // o menu nasce encostado na direita do botao; com o botao perto da margem, anda o que falta para caber (RDX-341)
  const menuRef = useRef<HTMLDivElement>(null)
  const [lugar, setLugar] = useState({ dx: 0, alto: 0 })
  useLayoutEffect(() => {
    if (!aberto) return
    const medir = () => {
      const [b, m] = [ref.current?.getBoundingClientRect(), menuRef.current]
      if (!b || !m) return
      const esquerda = b.right - m.offsetWidth
      const dx = Math.max(MARGEM - esquerda, 0) + Math.min(window.innerWidth - MARGEM - b.right, 0)
      setLugar({ dx, alto: window.innerHeight - b.bottom - 2 * MARGEM })
    }
    medir()
    window.addEventListener('resize', medir)
    return () => window.removeEventListener('resize', medir)
  }, [aberto])

  useEffect(() => {
    if (!aberto) return
    function fora(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false)
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('keydown', esc)
    }
  }, [aberto])

  function escolher(g: Grade) {
    onEscolher(g)
    setAberto(false)
  }

  const total = grade.linhas * grade.colunas
  const igual = (a: Grade, b: Grade) => a.linhas === b.linhas && a.colunas === b.colunas

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!aberto) onAbrir?.()
          setAberto((v) => !v)
        }}
        aria-haspopup="true"
        aria-expanded={aberto}
        title={t('titulo')}
        className="flex items-center gap-2 rounded-full border border-brand/50 bg-brand/10 px-3 py-1.5 text-sm text-brand-300 hover:bg-brand-hover/20"
      >
        <Icone grade={grade} />
        {t('rotulo', { total, linhas: grade.linhas, colunas: grade.colunas })}
        <span aria-hidden="true" className="text-xs opacity-70">▾</span>
      </button>

      {aberto && (
        <div
          ref={menuRef}
          style={{ right: -lugar.dx, maxHeight: lugar.alto || undefined }}
          className="absolute top-full z-60 mt-2 w-[300px] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl border border-base-border bg-base-surface p-3 shadow-2xl"
        >
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[.14em] text-slate-400">{t('prontos')}</p>
          <div className="grid grid-cols-3 gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.rotulo}
                type="button"
                onClick={() => escolher(p.grade)}
                className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-xs transition ${
                  igual(p.grade, grade)
                    ? 'border-brand bg-brand/15 text-brand-300'
                    : 'border-base-border text-slate-300 hover:border-brand-hover/60 hover:text-brand-hover'
                }`}
              >
                <Icone grade={p.grade} tamanho={26} />
                {t('imagens', { total: Number(p.rotulo) })}
              </button>
            ))}
          </div>

          {/* o tamanho tem lugar reservado: ao aparecer, ele quebrava a linha, a grade descia
              e o clique caia fora do quadradinho escolhido (RDX-311) */}
          <p className="mb-2 mt-4 flex items-baseline justify-between gap-2 text-[11px] font-semibold uppercase tracking-[.14em] text-slate-400">
            {t('personalizar')}{' '}
            <span className="w-9 shrink-0 whitespace-nowrap text-right normal-case tracking-normal text-brand-300">
              {hover ? `${hover.linhas} × ${hover.colunas}` : ''}
            </span>
          </p>
          <div
            className="inline-grid gap-1"
            style={{ gridTemplateColumns: `repeat(${MAX_COLUNAS}, 1.6rem)` }}
            onMouseLeave={() => setHover(null)}
          >
            {Array.from({ length: MAX_LINHAS * MAX_COLUNAS }, (_, i) => {
              const l = Math.floor(i / MAX_COLUNAS) + 1
              const c = (i % MAX_COLUNAS) + 1
              const ref2 = hover ?? grade
              const ativo = l <= ref2.linhas && c <= ref2.colunas
              return (
                <button
                  key={i}
                  type="button"
                  onMouseEnter={() => setHover({ linhas: l, colunas: c })}
                  onFocus={() => setHover({ linhas: l, colunas: c })}
                  onClick={() => escolher({ linhas: l, colunas: c })}
                  aria-label={t('gradeAria', { linhas: l, colunas: c })}
                  className={`h-6 w-[1.6rem] rounded border transition ${
                    ativo ? 'border-brand bg-brand/40' : 'border-base-border bg-base-surface2 hover:border-brand-hover/60'
                  }`}
                />
              )
            })}
          </div>
          <p className="mt-2 text-[11px] text-slate-400">{t('dica')}</p>
        </div>
      )}
    </div>
  )
}
