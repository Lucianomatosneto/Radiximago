'use client'

// DEFINICAO DO TERMO NO IDIOMA DO SITE (07/12/2026, pedido do Luciano).
// O cartao do Vocabulario mostra a definicao no idioma do site, nesta ordem:
//   1. a escrita pela EQUIPE nesse idioma;
//   2. a definicao anterior do termo, se for desse idioma (a da carga do VTRI
//      veio do MeSH, em ingles);
//   3. a definicao oficial do DeCS nesse idioma (lida do DeCS, com o credito).
// "Escrever/Editar" grava a definicao da equipe NO IDIOMA DO SITE, sempre com
// a fonte. As dos outros idiomas ficam num botao, so para consulta.
// API: GET/PUT /vocabulario/termos/{id}/definicoes[/{idioma}].

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { fetchOuNulo } from '../../lib/fetchSeguro'
import { IDIOMAS_SITE } from '../../lib/termosPorIdioma'

const API = process.env.NEXT_PUBLIC_API_URL

type Origem = 'equipe' | 'antiga' | 'decs'
type Definicao = { texto: string; fonte: string | null; origem: Origem } | null
type PorIdioma = Record<string, Definicao>

export default function DefinicaoPorIdioma({ termoId, idioma }: { termoId: number; idioma: string }) {
  const t = useTranslations('Vocabulario.definicao')
  const tNav = useTranslations('NavegadorDescritores')
  const tComum = useTranslations('Comum')
  const [definicoes, setDefinicoes] = useState<PorIdioma | null>(null)
  const [erro, setErro] = useState('')
  const [editando, setEditando] = useState<{ texto: string; fonte: string } | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [outrosAbertos, setOutrosAbertos] = useState(false)

  useEffect(() => {
    let vivo = true
    setDefinicoes(null)
    setEditando(null)
    setErro('')
    void fetchOuNulo(`${API}/vocabulario/termos/${termoId}/definicoes`, { credentials: 'include' }).then(async (r) => {
      if (!vivo) return
      if (!r?.ok) {
        setErro(t('erroCarregar'))
        return
      }
      setDefinicoes((await r.json()).definicoes ?? {})
    })
    return () => {
      vivo = false
    }
  }, [termoId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function salvar(texto: string, fonte: string) {
    setSalvando(true)
    setErro('')
    const r = await fetchOuNulo(`${API}/vocabulario/termos/${termoId}/definicoes/${idioma}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto, fonte }),
    })
    setSalvando(false)
    if (!r) {
      setErro(tComum('semConexao'))
      return
    }
    if (!r.ok) {
      let motivo = t('erroSalvar')
      try {
        const d = await r.json()
        if (typeof d?.detail === 'string') motivo = d.detail
      } catch {
        // sem corpo legivel
      }
      setErro(motivo)
      return
    }
    setDefinicoes((await r.json()).definicoes ?? {})
    setEditando(null)
  }

  const nomeIdioma = tNav(`idiomasEmFrase.${idioma}`)
  const atual = definicoes?.[idioma] ?? null
  const outras = IDIOMAS_SITE.filter((i) => i !== idioma && definicoes?.[i])
  const botao = 'text-xs text-teal-700 hover:underline dark:text-teal-200'

  return (
    <div className="mt-2 rounded-lg border border-white/10 bg-white/[0.02] p-2 text-xs" data-teste="definicao-idioma">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t('tituloIdioma', { idioma: nomeIdioma })}</p>
      {erro && (
        <p className="mb-1 text-red-600 dark:text-red-300" role="alert">
          {erro}
        </p>
      )}
      {definicoes === null ? (
        !erro && <p className="text-slate-500">{tComum('carregando')}</p>
      ) : editando ? (
        <div className="space-y-1.5">
          <label className="block text-slate-400">
            {t('campo')}
            <textarea
              value={editando.texto}
              lang={idioma}
              onChange={(e) => setEditando({ ...editando, texto: e.target.value })}
              rows={3}
              maxLength={2000}
              className="mt-1 w-full rounded-md border border-white/15 bg-transparent px-2 py-1 text-xs text-ink outline-hidden focus:border-teal-300"
            />
          </label>
          <label className="block text-slate-400">
            {t('fonte')}
            <input
              value={editando.fonte}
              onChange={(e) => setEditando({ ...editando, fonte: e.target.value })}
              maxLength={300}
              placeholder={t('fonteDica')}
              className="mt-1 w-full rounded-md border border-white/15 bg-transparent px-2 py-1 text-xs text-ink outline-hidden focus:border-teal-300"
            />
          </label>
          <p className="text-[11px] text-slate-500">{t('direitos')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-lg border border-base-border px-3 py-1 text-xs text-ink hover:border-brand disabled:opacity-50"
              disabled={salvando || !editando.texto.trim() || !editando.fonte.trim()}
              onClick={() => void salvar(editando.texto.trim(), editando.fonte.trim())}
            >
              {t('salvar')}
            </button>
            <button type="button" className="text-xs text-slate-400 hover:underline" onClick={() => setEditando(null)}>
              {t('cancelar')}
            </button>
          </div>
        </div>
      ) : atual ? (
        <div>
          <p className="whitespace-pre-line text-ink" lang={idioma}>
            {atual.texto}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {t(`origem.${atual.origem}`)}
            {atual.fonte ? ` · ${t('fonteTexto', { fonte: atual.fonte })}` : ''}
          </p>
          <div className="mt-1 flex flex-wrap gap-3">
            {atual.origem === 'equipe' ? (
              <>
                <button type="button" className={botao} onClick={() => setEditando({ texto: atual.texto, fonte: atual.fonte ?? '' })}>
                  {t('editar')}
                </button>
                <button type="button" className="text-xs text-red-600 hover:underline dark:text-red-300" disabled={salvando} onClick={() => void salvar('', '')}>
                  {t('apagar')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={botao}
                // definicao anterior do mesmo idioma: abre ja preenchida (vira texto da equipe)
                onClick={() => setEditando(atual.origem === 'antiga' ? { texto: atual.texto, fonte: atual.fonte ?? '' } : { texto: '', fonte: '' })}
              >
                {atual.origem === 'antiga' ? t('editar') : t('escreverNoIdioma', { idioma: nomeIdioma })}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500">{t('semNoIdioma', { idioma: nomeIdioma })}</span>
          <button type="button" className={botao} onClick={() => setEditando({ texto: '', fonte: '' })}>
            {t('escreverNoIdioma', { idioma: nomeIdioma })}
          </button>
        </div>
      )}
      {definicoes && outras.length > 0 && !editando && (
        <div className="mt-2">
          <button type="button" aria-expanded={outrosAbertos} className={botao} onClick={() => setOutrosAbertos((a) => !a)}>
            {outrosAbertos ? t('fecharOutrosIdiomas') : t('outrosIdiomas', { quantidade: outras.length })}
          </button>
          {outrosAbertos && (
            <dl className="mt-1 space-y-1.5" data-teste="definicoes-outros-idiomas">
              {outras.map((i) => (
                <div key={i}>
                  <dt className="font-semibold text-ink-3">{tNav(`idiomas.${i}`)}</dt>
                  <dd lang={i} className="whitespace-pre-line text-ink">
                    {definicoes[i]!.texto}
                    <span className="block text-[11px] text-slate-500">
                      {t(`origem.${definicoes[i]!.origem}`)}
                      {definicoes[i]!.fonte ? ` · ${t('fonteTexto', { fonte: definicoes[i]!.fonte! })}` : ''}
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </div>
  )
}
