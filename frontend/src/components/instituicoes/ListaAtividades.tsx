'use client'

import { useLocale, useTranslations } from 'next-intl'
import { rotuloAcao } from '../../lib/acoesAuditoria'
import { etiquetaIdioma } from '../../lib/idioma'

/**
 * ATIVIDADES DE UMA INSTITUICAO (30/11/2026): o que as pessoas DELA fizeram
 * (registros da auditoria, so acao, resultado e data - sem os detalhes).
 * Usada na tela Instituicoes (administrador do Radix) e em Minha instituicao.
 */
export interface Atividade {
  id: number
  usuario_id: number | null
  acao: string
  resultado: string
  criado_em: string | null
}

export default function ListaAtividades({ itens, nomes }: { itens: Atividade[]; nomes: Record<number, string> }) {
  const t = useTranslations('Instituicoes')
  const idioma = useLocale()
  if (itens.length === 0) return <p className="text-sm text-ink-3">{t('semAtividades')}</p>
  const data = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(etiquetaIdioma(idioma), { dateStyle: 'short', timeStyle: 'short' }) : '—'
  return (
    <div className="overflow-x-auto rounded-xl border border-base-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-base-surface text-ink-3">
          <tr>
            <th className="px-3 py-2 font-medium">{t('atividade.quando')}</th>
            <th className="px-3 py-2 font-medium">{t('atividade.quem')}</th>
            <th className="px-3 py-2 font-medium">{t('atividade.acao')}</th>
            <th className="px-3 py-2 font-medium">{t('atividade.resultado')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-base-border">
          {itens.map((a) => (
            <tr key={a.id} className="text-ink-2">
              <td className="whitespace-nowrap px-3 py-2">{data(a.criado_em)}</td>
              <td className="px-3 py-2">{(a.usuario_id && nomes[a.usuario_id]) || (a.usuario_id ? `#${a.usuario_id}` : '—')}</td>
              <td className="px-3 py-2">{rotuloAcao(a.acao, idioma)}</td>
              <td className="px-3 py-2">{a.resultado === 'sucesso' ? t('atividade.sucesso') : t('atividade.falha')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
