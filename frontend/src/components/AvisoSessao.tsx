'use client'

// AVISO ANTES DE A SESSAO VENCER (06/12/2026, relatorio de teste BUG-34).
//
// A sessao cai depois de 60 min PARADA (e, no maximo, 12 h depois do login).
// Antes, a proxima navegacao levava direto ao login, sem aviso - quem estava
// preenchendo uma ficha podia perder o que digitou. Agora, 5 min antes, um
// quadro pergunta "Continuar conectado?".
//
// Como sabe a hora: GET /auth/sessao so LE o vencimento, sem renovar (senao
// a tela aberta manteria a sessao viva para sempre). "Continuar conectado"
// chama /auth/me, que conta como uso e renova. Uso normal das telas tambem
// renova; por isso, chegada a hora do aviso, pergunta de novo antes de mostrar.
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'

const API = process.env.NEXT_PUBLIC_API_URL
const AVISO_ANTES_S = 5 * 60
const TELAS_PUBLICAS = ['/login', '/termos', '/conheca', '/esqueci-senha', '/redefinir-senha', '/confirmar-email', '/solicitar-acesso', '/instituicao']

interface Situacao {
  expira_em: number
  limite_em: number | null
  agora: number
}

export default function AvisoSessao() {
  const t = useTranslations('AvisoSessao')
  const caminho = usePathname()
  const router = useRouter()
  const [restante, setRestante] = useState<number | null>(null)
  const [absoluto, setAbsoluto] = useState(false)
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null)
  const publica = caminho === '/' || TELAS_PUBLICAS.some((p) => caminho === p || caminho?.startsWith(`${p}/`))

  const conferir = useCallback(async () => {
    if (relogio.current) clearTimeout(relogio.current)
    let s: Situacao
    try {
      const r = await fetch(`${API}/auth/sessao`, { credentials: 'include', cache: 'no-store' })
      if (!r.ok) {
        setRestante(null) // sem sessao: nada a avisar
        return
      }
      s = await r.json()
    } catch {
      relogio.current = setTimeout(() => void conferir(), 60_000) // sem conexao: tenta de novo
      return
    }
    // o relogio do servidor manda: diferenca entre ele e o do aparelho
    const fim = s.limite_em ? Math.min(s.expira_em, s.limite_em) : s.expira_em
    const falta = fim - s.agora
    if (falta <= AVISO_ANTES_S) {
      setAbsoluto(Boolean(s.limite_em && s.limite_em <= s.expira_em))
      setRestante(Math.max(0, falta))
      return
    }
    setRestante(null)
    relogio.current = setTimeout(() => void conferir(), (falta - AVISO_ANTES_S) * 1000)
  }, [])

  useEffect(() => {
    if (publica) {
      setRestante(null)
      return
    }
    void conferir()
    return () => {
      if (relogio.current) clearTimeout(relogio.current)
    }
  }, [publica, conferir])

  // contagem regressiva com o quadro aberto; no fim, vai para o login
  useEffect(() => {
    if (restante === null) return
    if (restante <= 0) {
      router.push('/login?motivo=sessao')
      return
    }
    const id = setTimeout(() => setRestante((r) => (r === null ? null : r - 1)), 1000)
    return () => clearTimeout(id)
  }, [restante, router])

  async function continuar() {
    try {
      await fetch(`${API}/auth/me`, { credentials: 'include', cache: 'no-store' }) // conta como uso: renova
    } finally {
      setRestante(null)
      void conferir()
    }
  }

  if (restante === null || publica) return null
  const min = Math.floor(restante / 60)
  const seg = String(restante % 60).padStart(2, '0')
  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/60 px-4" role="alertdialog" aria-modal="true" aria-labelledby="aviso-sessao-titulo">
      <div className="w-full max-w-md rounded-xl border border-base-border bg-base-surface p-6 shadow-2xl">
        <h2 id="aviso-sessao-titulo" className="mb-2 text-lg font-semibold text-ink">{t('titulo', { tempo: `${min}:${seg}` })}</h2>
        <p className="mb-4 text-sm text-slate-400">{absoluto ? t('textoLimite') : t('texto')}</p>
        <div className="flex justify-end gap-2">
          {absoluto ? (
            <button type="button" autoFocus onClick={() => router.push('/login')} className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover">
              {t('entrarDeNovo')}
            </button>
          ) : (
            <button type="button" autoFocus onClick={() => void continuar()} className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover">
              {t('continuar')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
