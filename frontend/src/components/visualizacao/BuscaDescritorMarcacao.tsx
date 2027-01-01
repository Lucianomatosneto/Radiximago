'use client'

/**
 * BUSCA DE DESCRITOR para a marcação pessoal (16/12/2026) - item 6.
 *
 * Type-ahead sobre o vocabulário DeCS/VTRI (GET /vocabulario/sugestoes-
 * multilingue): a pessoa digita >= 3 letras e escolhe um descritor da lista
 * COMPLETA. Por que busca, e não um <select> com todo o DeCS: a licença BIREME
 * do DeCS NÃO permite expor o DeCS como lista - só por busca (o mesmo que o
 * resto do sistema já faz). Guarda o CÓDIGO do descritor + o termo escolhido.
 */
import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Search, X } from 'lucide-react'

interface Sugestao { termo_id: number; termo: string; descritor: string }

const MIN_LETRAS = 3

export default function BuscaDescritorMarcacao({
  rotuloAtual,
  onEscolher,
  onLimpar,
  paraBaixo = false,
}: {
  /** descritor já escolhido (rótulo) ou null */
  rotuloAtual: string | null
  /** escolheu um descritor: código do DeCS + termo (rótulo) */
  onEscolher: (codigo: string, rotulo: string) => void
  /** tirou o descritor */
  onLimpar: () => void
  /** a barra esta no alto do quadro: a lista abre para baixo, do tamanho que sobra nele (RDX-334) */
  paraBaixo?: boolean
}) {
  const t = useTranslations('VisualizacaoSelecionadas')
  const idioma = useLocale()
  const [texto, setTexto] = useState('')
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([])
  const [aberto, setAberto] = useState(false)
  const caixaRef = useRef<HTMLDivElement>(null)
  const sobra = () => {
    const caixa = caixaRef.current
    const quadro = caixa?.closest('[data-celula]')
    return caixa && quadro ? Math.max(48, quadro.getBoundingClientRect().bottom - caixa.getBoundingClientRect().bottom - 8) : undefined
  }
  const lugar = paraBaixo ? 'top-full mt-1 w-full' : 'bottom-full mb-1 w-52 sm:w-64'

  // pede ao servidor só depois de uma pausa na digitação (250 ms)
  useEffect(() => {
    const q = texto.trim()
    if (q.length < MIN_LETRAS) { setSugestoes([]); return }
    let valido = true
    const espera = window.setTimeout(async () => {
      try {
        const r = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/vocabulario/sugestoes-multilingue?q=${encodeURIComponent(q)}&idioma=${idioma}`,
          { credentials: 'include' },
        )
        if (!valido || !r.ok) return
        const d = await r.json().catch(() => null)
        const lista: Sugestao[] = (Array.isArray(d?.sugestoes) ? d.sugestoes : []).map(
          (x: { termo_id: number; termo: string; descritor: string }) => ({ termo_id: x.termo_id, termo: x.termo, descritor: x.descritor }),
        )
        setSugestoes(lista)
        setAberto(true)
      } catch { setSugestoes([]) }
    }, 250)
    return () => { valido = false; window.clearTimeout(espera) }
  }, [texto, idioma])

  // fecha a lista ao clicar fora
  useEffect(() => {
    function fora(e: MouseEvent) {
      if (caixaRef.current && !caixaRef.current.contains(e.target as Node)) setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [])

  function escolher(s: Sugestao) {
    onEscolher(s.descritor, s.termo)
    setTexto('')
    setSugestoes([])
    setAberto(false)
  }

  // já tem descritor: mostra como etiqueta com ✕ (sem o campo de busca)
  if (rotuloAtual) {
    return (
      <span className="flex min-w-0 items-center gap-1 rounded-md border border-amber-300/40 bg-amber-300/10 px-1.5 py-0.5 text-amber-50">
        <span className="max-w-[12rem] truncate">{rotuloAtual}</span>
        <button type="button" onClick={onLimpar} title={t('semDescritor')} aria-label={t('semDescritor')}
                className="rounded p-0.5 text-amber-200 hover:text-red-300">
          <X aria-hidden="true" className="h-3 w-3" />
        </button>
      </span>
    )
  }

  return (
    <div ref={caixaRef} className="relative min-w-0">
      <div className="flex items-center gap-1 rounded-md border border-amber-300/40 bg-black/50 px-1.5">
        <Search aria-hidden="true" className="h-3 w-3 shrink-0 text-amber-200/70" />
        <input
          type="text"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onFocus={() => { if (sugestoes.length > 0) setAberto(true) }}
          placeholder={t('buscarDescritor')}
          aria-label={t('descritorOpcional')}
          className="w-40 min-w-0 shrink bg-transparent py-0.5 text-amber-50 placeholder:text-amber-100/40 focus:outline-none"
        />
      </div>
      {aberto && sugestoes.length > 0 && (
        <ul style={paraBaixo ? { maxHeight: Math.min(192, sobra() ?? 192) } : undefined} className={`absolute left-0 z-40 max-h-48 overflow-y-auto ${lugar} rounded-md border border-amber-300/40 bg-slate-900/95 py-1 shadow-xl backdrop-blur-sm`}>
          {sugestoes.map((s) => (
            <li key={s.termo_id}>
              <button type="button" onClick={() => escolher(s)}
                      className="block w-full truncate px-2 py-1 text-left text-amber-50 hover:bg-amber-300/15">
                {s.termo}
              </button>
            </li>
          ))}
        </ul>
      )}
      {aberto && texto.trim().length >= MIN_LETRAS && sugestoes.length === 0 && (
        <p className={`absolute left-0 z-40 rounded-md border border-amber-300/30 bg-slate-900/95 px-2 py-1 text-amber-100/60 ${lugar}`}>
          {t('semResultadoDescritor')}
        </p>
      )}
    </div>
  )
}
