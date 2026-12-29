'use client'

// NAVEGADOR DE DESCRITORES (07/12/2026, pedido do Luciano).
// Mostra UM descritor por vez, com os sinonimos do idioma do site:
//   - setas ‹ › (e as teclas ← → fora das caixas de texto) passam para o
//     anterior e o seguinte, em ordem alfabetica;
//   - a caixa de texto acha um descritor pelo nome, sinonimo ou codigo;
//   - o icone de globo, dentro do cartao, abre os outros idiomas.
// Usado no Vocabulario controlado, nas Ligacoes com o DeCS e (versao
// compacta) na lista de achados da ficha da curadoria.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { IDIOMAS_SITE } from '../../lib/termosPorIdioma'

function emCaixaDeTexto(alvo: EventTarget | null): boolean {
  const el = alvo as HTMLElement | null
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export function SetasDescritor({
  total,
  posicao,
  onIr,
  compacto = false,
}: {
  total: number
  /** 0 = primeiro */
  posicao: number
  onIr: (posicao: number) => void
  compacto?: boolean
}) {
  const t = useTranslations('NavegadorDescritores')
  const botao = `flex items-center justify-center rounded-lg border border-base-border text-ink transition hover:border-brand disabled:opacity-35 ${
    compacto ? 'h-6 w-7 text-sm' : 'h-8 w-9 text-lg'
  }`
  return (
    <div className="flex items-center gap-1.5" data-teste="setas-descritor">
      <button
        type="button"
        className={botao}
        disabled={posicao <= 0}
        aria-label={t('anterior')}
        title={t('anterior')}
        // onMouseDown: na lista de achados o campo de texto nao perde o foco
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onIr(posicao - 1)}
      >
        ‹
      </button>
      <span className={`min-w-[4.5rem] text-center tabular-nums text-ink-3 ${compacto ? 'text-[11px]' : 'text-xs'}`} role="status">
        {total > 0 ? t('posicao', { atual: posicao + 1, total }) : t('posicao', { atual: 0, total: 0 })}
      </span>
      <button
        type="button"
        className={botao}
        disabled={posicao >= total - 1}
        aria-label={t('proximo')}
        title={t('proximo')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onIr(posicao + 1)}
      >
        ›
      </button>
    </div>
  )
}

export default function NavegadorDescritores({
  total,
  posicao,
  onIr,
  busca,
  onBusca,
  onBuscaConfirmada,
  carregando = false,
  vazio,
  children,
}: {
  total: number
  posicao: number
  onIr: (posicao: number) => void
  busca: string
  onBusca: (texto: string) => void
  /** Enter na caixa de busca (ex.: procurar no servidor) */
  onBuscaConfirmada?: () => void
  carregando?: boolean
  /** texto quando nao ha descritor (padrao: "Nenhum descritor encontrado") */
  vazio?: string
  /** o cartao do descritor atual */
  children: ReactNode
}) {
  const t = useTranslations('NavegadorDescritores')
  const tComum = useTranslations('Comum')
  const caixa = useRef<HTMLDivElement>(null)
  // na caixa inteira: as setas valem com o foco em qualquer botao daqui de dentro
  useEffect(() => {
    const el = caixa.current
    el?.addEventListener('keydown', teclas)
    return () => el?.removeEventListener('keydown', teclas)
  })
  function teclas(e: KeyboardEvent) {
    if (emCaixaDeTexto(e.target)) return
    if (e.key === 'ArrowLeft' && posicao > 0) {
      e.preventDefault()
      onIr(posicao - 1)
    }
    if (e.key === 'ArrowRight' && posicao < total - 1) {
      e.preventDefault()
      onIr(posicao + 1)
    }
  }
  return (
    <div ref={caixa} className="space-y-3" data-teste="navegador-descritores">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={busca}
          maxLength={100}
          onChange={(e) => onBusca(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onBuscaConfirmada?.()
            }
          }}
          placeholder={t('buscarCurto')}
          aria-label={t('buscar')}
          title={t('buscar')}
          className="min-w-56 flex-1 rounded-lg border border-brand/40 bg-brand-50/70 px-3 py-1.5 text-sm text-ink outline-hidden placeholder:text-slate-500 focus:border-brand dark:bg-brand/20"
        />
        <SetasDescritor total={total} posicao={posicao} onIr={onIr} />
      </div>
      {carregando ? (
        <p className="text-sm text-slate-400">{tComum('carregando')}</p>
      ) : total === 0 ? (
        <p className="text-sm text-slate-500">{vazio ?? t('nenhum')}</p>
      ) : (
        children
      )}
      <p className="text-[11px] text-slate-500">{t('dicaTeclas')}</p>
    </div>
  )
}

export interface EntradaIdioma {
  idioma: string
  /** nome no idioma (null = ainda sem nome neste idioma; '' = nao mostrar, ex.: ja ha uma caixa para editar) */
  nome: string | null
  sinonimos: string[]
  /** algo a mais no idioma (ex.: caixa para acrescentar sinonimo, nome oficial do DeCS) */
  extra?: ReactNode
}

/** Icone de globo dentro do cartao: abre o nome e os sinonimos nos outros idiomas. */
export function OutrosIdiomas({
  idiomaAtual,
  entradas,
  compacto = false,
}: {
  idiomaAtual: string
  entradas: EntradaIdioma[]
  compacto?: boolean
}) {
  const t = useTranslations('NavegadorDescritores')
  const [aberto, setAberto] = useState(false)
  const outras = IDIOMAS_SITE.filter((i) => i !== idiomaAtual)
    .map((i) => entradas.find((e) => e.idioma === i))
    .filter((e): e is EntradaIdioma => Boolean(e))
  return (
    <div className={compacto ? 'mt-1' : 'mt-2'}>
      <button
        type="button"
        aria-expanded={aberto}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setAberto((a) => !a)}
        className={`inline-flex items-center gap-1 rounded-full border border-brand/40 text-brand hover:bg-brand/10 dark:text-brand-300 ${
          compacto ? 'px-1.5 py-0 text-[11px]' : 'px-2 py-0.5 text-xs'
        }`}
        data-teste="outros-idiomas"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className={compacto ? 'h-3 w-3' : 'h-3.5 w-3.5'} fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
        </svg>
        {aberto ? t('fecharOutrosIdiomas') : t('outrosIdiomas')}
      </button>
      {aberto && (
        <dl className={`mt-1.5 grid gap-x-3 gap-y-1.5 rounded-lg border border-base-border bg-white/[0.03] p-2 ${compacto ? 'text-[11px]' : 'text-xs'}`} data-teste="painel-outros-idiomas">
          {outras.map((e) => (
            <div key={e.idioma} className="contents">
              <dt className="font-semibold text-ink-3">{t(`idiomas.${e.idioma}`)}</dt>
              <dd lang={e.idioma} className="-mt-1 mb-1 text-ink">
                {e.nome === '' ? null : e.nome ?? <span className="italic text-slate-500">{t('semNome')}</span>}
                {e.sinonimos.length > 0 && (
                  <span className="block text-ink-3">{t('sinonimosLista', { lista: e.sinonimos.join(', ') })}</span>
                )}
                {e.extra}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
