'use client'

// ESCOLHER A MODALIDADE QUE VAI CURAR (pedido do Luciano, 23/11/2026; Manual
// do Bloco 6, item 7 - "modalidade preliminar" na fila). Antes, a 1a imagem
// da fila abria sozinha, sem escolha. Agora:
// - PerguntaModalidade: com mais de uma modalidade na fila, a Curadoria
//   pergunta antes de abrir (e criar) qualquer ficha;
// - CaixaModalidade: no alto da tela, troca a modalidade depois.
// A contagem vem do servidor (por_tipo de /curation/pending): tomografia e
// panoramica sao reconhecidas na entrada; periapical, interproximal e
// oclusal so quando quem enviou informou ("intraoral" quando nao informou).

import Link from 'next/link'
import { useTranslations } from 'next-intl'

/** ordem fixa das modalidades na tela */
export const ORDEM_MODALIDADES = [
  'tomografia',
  'panoramica',
  'periapical',
  'interproximal',
  'oclusal',
  'intraoral',
  'nao_informado',
] as const

/** 29/11/2026 (relatorio, ponto 21): as 5 modalidades aparecem SEMPRE na
 *  escolha, mesmo sem imagens na fila (antes so apareciam as que tinham
 *  imagens, e Panoramica/Tomografia "sumiam") */
export const MODALIDADES_PRINCIPAIS = ['periapical', 'interproximal', 'oclusal', 'panoramica', 'tomografia'] as const
const EXTRAS = ['intraoral', 'nao_informado'] as const
const MODALIDADES_CONHECIDAS = new Set<string>([...MODALIDADES_PRINCIPAIS, ...EXTRAS])

/** exames que outro curador abriu (ficam na fila de quem abriu) */
export type EmAndamentoOutro = { tipo: string; curador: string | null; total: number }

/** as 5 principais + intraoral/nao informado quando houver */
export function modalidadesParaEscolher(porTipo: Record<string, number>): string[] {
  return [...MODALIDADES_PRINCIPAIS, ...EXTRAS.filter((m) => (porTipo[m] ?? 0) > 0)]
}

/** modalidades presentes na fila (contagem > 0), na ordem fixa */
export function modalidadesPresentes(porTipo: Record<string, number>): string[] {
  return ORDEM_MODALIDADES.filter((m) => (porTipo[m] ?? 0) > 0)
}

export function totalDaFila(porTipo: Record<string, number>): number {
  return Object.values(porTipo).reduce((a, b) => a + b, 0)
}

export function PerguntaModalidade({
  porTipo,
  onEscolher,
  emAndamentoOutros = [],
}: {
  porTipo: Record<string, number>
  /** '' = todas */
  onEscolher: (tipo: string) => void
  emAndamentoOutros?: EmAndamentoOutro[]
}) {
  const t = useTranslations('ModalidadeFila')
  const opcoes = [...modalidadesParaEscolher(porTipo).map((m) => ({ valor: m, total: porTipo[m] ?? 0 })), { valor: '', total: totalDaFila(porTipo) }]
  return (
    <section className="mx-auto mt-6 w-full max-w-3xl rounded-3xl border border-white/10 bg-base-surface/80 p-6 shadow-2xl shadow-black/30 backdrop-blur-md">
      <div role="group" aria-labelledby="pergunta-modalidade">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-300">{t('etiqueta')}</p>
        <h2 id="pergunta-modalidade" className="mt-1 text-xl font-semibold tracking-tight text-ink">
          {t('pergunta')}
        </h2>
        <p className="mt-1 text-sm text-ink-2">{t('perguntaExplica')}</p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {opcoes.map(({ valor, total }) => {
            const vazia = valor !== '' && total === 0
            return (
              <button
                key={valor || 'todas'}
                type="button"
                onClick={() => onEscolher(valor)}
                disabled={vazia}
                aria-describedby={vazia ? 'modalidade-vazia' : undefined}
                className={`group flex min-h-[64px] items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
                  vazia
                    ? 'cursor-not-allowed border-white/5 bg-white/[0.02] text-ink-2/70'
                    : valor
                      ? 'border-white/10 bg-white/[0.04] text-ink hover:-translate-y-0.5 hover:border-teal-300/70 hover:bg-teal-400/10 hover:shadow-lg hover:shadow-teal-500/10'
                      : 'border-teal-400/50 bg-gradient-to-b from-teal-300/20 to-teal-500/10 text-teal-50 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-teal-500/20'
                }`}
              >
                <span className="flex flex-col">
                  <span>{t(valor || 'todas')}</span>
                  {vazia && <span className="text-[11px] font-normal">{t('nenhuma')}</span>}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs tabular-nums ${
                    vazia ? 'bg-white/5' : 'bg-white/10 ring-1 ring-inset ring-white/15 group-hover:bg-teal-300/20'
                  }`}
                >
                  {total}
                </span>
              </button>
            )
          })}
        </div>
        <span id="modalidade-vazia" className="sr-only">{t('nenhuma')}</span>
        {emAndamentoOutros.length > 0 && (
          <div role="note" className="mt-4 rounded-2xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-xs text-ink">
            <p className="font-semibold text-amber-200">{t('comOutroTitulo')}</p>
            <ul className="mt-1 space-y-0.5">
              {emAndamentoOutros.map((a) => (
                <li key={`${a.tipo}-${a.curador}`}>
                  {t('comOutro', { total: a.total, tipo: t(MODALIDADES_CONHECIDAS.has(a.tipo) ? a.tipo : 'nao_informado'), curador: a.curador ?? '—' })}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-ink-2">{t('comOutroExplica')}</p>
          </div>
        )}
        {/* 23/11/2026: periapical, interproximal e oclusal so se separam
            olhando - a triagem faz isso em lote */}
        {((porTipo.intraoral ?? 0) > 0 || (porTipo.nao_informado ?? 0) > 0) && (
          <Link
            href={`/curadoria/triagem?tipo=${(porTipo.intraoral ?? 0) > 0 ? 'intraoral' : 'nao_informado'}`}
            className="mt-4 inline-block text-sm font-medium text-teal-300 underline hover:no-underline"
          >
            {t('triagem')}
          </Link>
        )}
      </div>
    </section>
  )
}

export function CaixaModalidade({
  porTipo,
  valor,
  onEscolher,
}: {
  porTipo: Record<string, number>
  valor: string
  onEscolher: (tipo: string) => void
}) {
  const t = useTranslations('ModalidadeFila')
  // 29/11/2026 (ponto 21): as 5 modalidades sempre na lista
  const presentes = modalidadesParaEscolher(porTipo)
  // a escolhida continua na lista mesmo sem imagens (fila daquele tipo acabou)
  const lista = valor && !presentes.includes(valor) ? [...presentes, valor] : presentes
  return (
    <label className="flex items-center gap-2 text-xs text-ink-2">
      {t('caixa')}
      <select
        value={valor}
        onChange={(e) => onEscolher(e.target.value)}
        className="rounded-lg border border-base-border bg-base-surface2 px-2 py-1 text-xs text-ink"
      >
        <option value="">{t('opcao', { nome: t('todas'), total: totalDaFila(porTipo) })}</option>
        {lista.map((m) => (
          <option key={m} value={m}>
            {t('opcao', { nome: t(m), total: porTipo[m] ?? 0 })}
          </option>
        ))}
      </select>
    </label>
  )
}
