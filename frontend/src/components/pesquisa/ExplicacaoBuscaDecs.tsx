'use client'

// "POR QUE ESTAS IMAGENS APARECERAM" (DeCS, fase F5 - 07/12/2026).
// Quando o texto buscado (em portugues, ingles, espanhol ou frances, ou o
// codigo do descritor) chegou a um termo do Radix ATRAVES do DeCS, a busca
// devolve `explicacao_busca` e esta caixa conta o caminho:
//   "Voce buscou 'dental caries' (ingles). No DeCS isso e o nome oficial de
//    D003731, que no Radix e o termo Carie Dentaria."
// Ligacao ainda nao conferida pela curadoria ganha o aviso "a conferir".
// Licenca BIR-DIR-317/26: so o texto que bateu e o codigo - nunca listas do
// DeCS - e sempre o credito da fonte.

import { useTranslations } from 'next-intl'

export type Correspondencia = {
  descritor: string
  via: 'codigo' | 'termo_decs'
  idioma: string | null
  texto: string | null
  relacao: 'nome_preferido' | 'sinonimo' | 'conceito_mais_especifico' | 'codigo'
  termo_id: number
  termo: string
  tipo_ligacao: string
  situacao_ligacao: 'a_conferir' | 'validado'
}

export type ExplicacaoBusca = { consulta: string; pelo_decs: Correspondencia[] }

const IDIOMAS = ['pt', 'en', 'es', 'es-ES', 'fr']

export default function ExplicacaoBuscaDecs({ explicacoes }: { explicacoes: ExplicacaoBusca[] }) {
  const t = useTranslations('ExplicacaoDecs')
  const tIdioma = useTranslations('BuscaTermos.decs.idiomas')
  return (
    <section
      aria-labelledby="titulo-explicacao-decs"
      data-teste="explicacao-decs"
      className="mb-3 rounded-xl border border-teal-400/40 bg-teal-400/10 px-4 py-3 text-sm text-ink"
    >
      <h2 id="titulo-explicacao-decs" className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-200">
        {t('titulo')}
      </h2>
      <ul className="space-y-1.5">
        {explicacoes.flatMap((e) =>
          e.pelo_decs.map((c) => (
            <li key={`${e.consulta}-${c.descritor}-${c.termo_id}`}>
              {c.via === 'codigo'
                ? t.rich('porCodigo', {
                    codigo: c.descritor,
                    termo: c.termo,
                    b: (x) => <strong>{x}</strong>,
                    cod: (x) => <code className="rounded bg-black/5 px-1 font-mono text-[12px] dark:bg-white/10">{x}</code>,
                  })
                : t.rich('porTexto', {
                    consulta: c.texto ?? e.consulta,
                    idioma: c.idioma && IDIOMAS.includes(c.idioma) ? tIdioma(c.idioma) : '?',
                    relacao: c.relacao,
                    codigo: c.descritor,
                    termo: c.termo,
                    b: (x) => <strong>{x}</strong>,
                    cod: (x) => <code className="rounded bg-black/5 px-1 font-mono text-[12px] dark:bg-white/10">{x}</code>,
                  })}
              {c.situacao_ligacao === 'a_conferir' && (
                <span className="ml-1.5 inline-block rounded-full border border-amber-500/50 bg-amber-400/15 px-2 text-[11px] text-amber-800 dark:text-amber-100">
                  {t('aConferir')}
                </span>
              )}
            </li>
          )),
        )}
      </ul>
      <p className="mt-2 text-[11px] text-slate-500">{t('fonte')}</p>
    </section>
  )
}
