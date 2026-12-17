'use client'

/**
 * IMAGENS GERADAS NA MESMA TELA (05/12/2026, pedido do Luciano).
 * Depois de gerar uma serie na pasta (Inicio/Fim ou De/Ate), as imagens
 * aparecem logo abaixo, como icones (miniaturas). Clicar abre o passador
 * naquela imagem. As miniaturas chegam UMA de cada vez (nao entope a
 * conexao enquanto a tomografia ainda carrega) e so as primeiras MAXIMO.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Passador, type ItemPasta } from './PastaPessoal'
import { FOCO } from './estilo'

const API = process.env.NEXT_PUBLIC_API_URL
export const MAXIMO_MINIATURAS = 48

export default function MiniaturasGeradas({ item }: { item: ItemPasta }) {
  const t = useTranslations('Estacao.inicioFim')
  const [urls, setUrls] = useState<(string | null)[]>([])
  const [aberta, setAberta] = useState<number | null>(null)
  const criadas = useRef<string[]>([])
  const total = Math.min(item.total_imagens, MAXIMO_MINIATURAS)

  useEffect(() => {
    let vivo = true
    setUrls(Array(total).fill(null))
    // void: a funcao trata cada falha por dentro (try/catch por miniatura);
    // nada fica sem tratamento (Sonar S9383, 07/12/2026)
    void (async () => {
      for (let n = 1; n <= total && vivo; n++) {
        try {
          const r = await fetch(`${API}/pasta/${item.id}/imagem/${n}`, { credentials: 'include' })
          if (!r.ok) continue
          const u = URL.createObjectURL(await r.blob())
          criadas.current.push(u)
          if (vivo) setUrls((lista) => lista.map((x, i) => (i === n - 1 ? u : x)))
        } catch {
          // fica o quadradinho vazio; o passador tenta de novo
        }
      }
    })()
    return () => {
      vivo = false
    }
  }, [item.id, total])

  useEffect(() => () => criadas.current.forEach((u) => URL.revokeObjectURL(u)), [])

  return (
    <section aria-label={t('geradas', { total: item.total_imagens })} className="space-y-1.5">
      <p className="text-[11px] text-slate-300">
        {t('geradas', { total: item.total_imagens })}
        {item.total_imagens > total ? ` · ${t('mostrando', { n: total })}` : ''}
      </p>
      <ul className="grid grid-cols-6 gap-1">
        {urls.map((u, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => setAberta(i + 1)}
              className={`block aspect-square w-full overflow-hidden rounded-md border border-white/10 bg-black hover:border-brand-hover/70 ${FOCO}`}
              aria-label={t('abrirImagem', { n: i + 1 })}
              title={t('abrirImagem', { n: i + 1 })}
            >
              {u ? <img src={u} alt="" className="h-full w-full object-cover" /> : <span className="block h-full w-full animate-pulse bg-white/[0.04]" />}
            </button>
          </li>
        ))}
      </ul>
      {aberta !== null && <Passador item={item} inicial={aberta} onFechar={() => setAberta(null)} />}
    </section>
  )
}
