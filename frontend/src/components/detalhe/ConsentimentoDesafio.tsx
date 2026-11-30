'use client'

// CONSENTIMENTO DA PESQUISA NO MODO DESAFIO (30/11/2026, pedido do Luciano:
// "preciso ter tudo ativado enquanto esta localhost, vamos testar").
// Aparece no modo desafio quando o servidor tem um TCLE configurado
// (TCLE_PESQUISA_VERSAO). O estudante le o resumo, aceita ou recusa, e pode
// retirar o consentimento a qualquer momento. Sem aceite, nada e guardado.
// Enquanto a versao for de TESTE (contem "teste"), a tela avisa que o texto
// e provisorio e nao e o termo aprovado pelo CEP.

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { fetchOuNulo } from '../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL

interface Situacao {
  versao_tcle: string | null
  aceito: boolean
  registro_ativo: boolean
}

export default function ConsentimentoDesafio() {
  const t = useTranslations('ConsentimentoDesafio')
  const [situacao, setSituacao] = useState<Situacao | null>(null)
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let vivo = true
    void (async () => {
      const r = await fetchOuNulo(`${API}/desafio/consentimento`, { credentials: 'include' })
      if (vivo && r?.ok) setSituacao(await r.json())
    })()
    return () => {
      vivo = false
    }
  }, [])

  if (!situacao?.versao_tcle) return null
  const versao = situacao.versao_tcle
  const teste = /teste/i.test(versao)

  async function mudar(aceitar: boolean) {
    setOcupado(true)
    setErro('')
    try {
      const r = await fetchOuNulo(`${API}/desafio/consentimento`, { method: aceitar ? 'POST' : 'DELETE', credentials: 'include' })
      if (!r?.ok) {
        setErro(t('erro'))
        return
      }
      setSituacao((s) => (s ? { ...s, aceito: aceitar } : s))
      setAberto(false)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section aria-label={t('titulo')} className="rounded-md border border-violet-400/40 bg-violet-500/5 px-2 py-1.5 text-xs text-ink-2" data-consentimento-desafio>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-violet-800 dark:text-violet-200">{t('titulo')}</strong>
        <span>{situacao.aceito ? t('participando', { versao }) : t('naoParticipando')}</span>
        {!situacao.registro_ativo && <span className="text-amber-700 dark:text-amber-300">{t('registroDesligado')}</span>}
        <button type="button" className="ml-auto underline" onClick={() => setAberto((a) => !a)} aria-expanded={aberto}>
          {aberto ? t('fecharTermo') : t('verTermo')}
        </button>
      </div>
      {aberto && (
        <div className="mt-2 space-y-2">
          {teste && (
            <p role="note" className="rounded bg-amber-500/15 px-2 py-1 font-semibold text-amber-800 dark:text-amber-200">
              {t('avisoTeste')}
            </p>
          )}
          <p>{t('resumo1')}</p>
          <p>{t('resumo2')}</p>
          <p>{t('resumo3')}</p>
          <p className="text-ink-3">{t('versao', { versao })}</p>
          <div className="flex gap-2">
            {situacao.aceito ? (
              <button type="button" disabled={ocupado} onClick={() => void mudar(false)} className="botao-secundario">
                {t('retirar')}
              </button>
            ) : (
              <button type="button" disabled={ocupado} onClick={() => void mudar(true)} className="rounded-md bg-violet-600 px-2.5 py-1 font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
                {t('aceitar')}
              </button>
            )}
          </div>
        </div>
      )}
      {erro && <p role="alert" className="mt-1 text-red-600 dark:text-red-400">{erro}</p>}
    </section>
  )
}
