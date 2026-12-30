'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'

// Compartilhar a imagem (com a anotacao escrita AQUI - as "Minhas anotacoes"
// continuam privadas, 27/10/2026) com outro usuario do
// sistema, digitando o e-mail do cadastro dele OU o nome (22/11/2026: a
// caixa sugere as pessoas pela mesma busca da prancha, /prancha/pessoas, com
// o e-mail mascarado, e manda o id da escolhida). A resposta do servidor e
// sempre a mesma, exista ou nao um usuario com aquele e-mail (privacidade:
// o formulario nao serve para descobrir quem tem conta). Lista abaixo com
// quem a imagem ja foi compartilhada, com opcao de desfazer.

const API = process.env.NEXT_PUBLIC_API_URL

interface Pessoa {
  id: number
  nome: string
  email: string
}

interface Enviado {
  id: number
  destinatario_nome: string
  destinatario_email: string
}

// 29/11/2026 (relatorio, ponto 10): com `emBotao` (classe do botao), vira um
// botao "Compartilhar" na barra de acoes do visualizador (junto de Imprimir,
// Baixar e E-mail) e o mesmo formulario abre num painel por cima do botao.
export default function CompartilharImagem({
  curationId,
  onAbrir,
  emBotao,
  embutido,
}: {
  curationId: number
  onAbrir?: () => void
  emBotao?: string
  /** 04/12/2026: so o formulario, ja aberto, dentro do botao "Enviar"
   *  (BotaoEnviar); fechar/cancelar/Esc chamam esta funcao */
  embutido?: () => void
}) {
  const t = useTranslations('Compartilhar')
  const [aberto, setAberto] = useState(!!embutido)
  const [painel, setPainel] = useState(false)
  const [email, setEmail] = useState('')
  const [mensagem, setMensagem] = useState('')
  // 22/11/2026 (video): quem compartilha decide se a pessoa pode responder
  const [permiteResposta, setPermiteResposta] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState('')
  // convite para cadastro (vem na resposta neutra): quem compartilha
  // repassa o link para a pessoa, caso ela ainda nao tenha conta
  const [convite, setConvite] = useState<{ texto: string; link: string } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [erro, setErro] = useState('')
  const [enviados, setEnviados] = useState<Enviado[]>([])
  // busca por nome: sugestoes e a pessoa escolhida
  const [sugestoes, setSugestoes] = useState<Pessoa[]>([])
  const [escolhida, setEscolhida] = useState<Pessoa | null>(null)

  useEffect(() => {
    const termo = email.trim()
    if (escolhida || termo.includes('@') || termo.length < 3) {
      setSugestoes([])
      return
    }
    const id = setTimeout(() => {
      fetch(`${API}/prancha/pessoas?busca=${encodeURIComponent(termo)}`, { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : { pessoas: [] }))
        .then((d) => setSugestoes(d.pessoas ?? []))
        .catch(() => setSugestoes([]))
    }, 300)
    return () => clearTimeout(id)
  }, [email, escolhida])

  async function carregarEnviados() {
    try {
      const r = await fetch(`${API}/shares/enviadas?curation_id=${curationId}`, { credentials: 'include' })
      if (!r.ok) return
      const dados: { itens: Enviado[] } = await r.json()
      setEnviados(dados.itens)
    } catch {
      // sem a lista, so nao mostra com quem ja foi compartilhada
    }
  }

  useEffect(() => {
    setAberto(!!embutido)
    setEmail('')
    setEscolhida(null)
    setMensagem('')
    setPermiteResposta(false)
    setAviso('')
    setConvite(null)
    setErro('')
    setEnviados([])
    void carregarEnviados()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curationId])

  async function enviar() {
    const valor = email.trim()
    if (!escolhida && !valor.includes('@')) {
      setErro(t('erroEscolher'))
      return
    }
    if (!escolhida && (valor.length > 254 || !/^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(valor))) {
      setErro(t('erroEmail'))
      return
    }
    setEnviando(true)
    setErro('')
    setAviso('')
    setConvite(null)
    setCopiado(false)
    try {
      const r = await fetch(`${API}/shares/${curationId}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          escolhida
            ? { usuario_id: escolhida.id, mensagem: mensagem.trim() || null, permite_resposta: permiteResposta }
            : { email: valor, mensagem: mensagem.trim() || null, permite_resposta: permiteResposta }
        ),
      })
      if (!r.ok) {
        let detalhe = t('erroEnviar')
        try {
          const dados = await r.json()
          if (typeof dados?.detail === 'string') detalhe = dados.detail
        } catch {
          // sem corpo legivel
        }
        setErro(r.status === 429 ? t('erroMuitas') : detalhe)
        return
      }
      const dados = await r.json()
      setAviso(dados.mensagem ?? t('enviado'))
      const link = typeof dados.link_cadastro === 'string' ? dados.link_cadastro : `${window.location.origin}/solicitar-acesso`
      setConvite({ texto: dados.aviso_cadastro ?? t('avisoCadastro'), link })
      setEmail('')
      setEscolhida(null)
      setMensagem('')
    setPermiteResposta(false)
      setAberto(false)
      void carregarEnviados()
    } catch {
      setErro(t('erroEnviar'))
    } finally {
      setEnviando(false)
    }
  }

  async function desfazer(id: number) {
    setErro('')
    try {
      const r = await fetch(`${API}/shares/enviadas/${id}`, { method: 'DELETE', credentials: 'include' })
      if (!r.ok) {
        setErro(t('erroDesfazer'))
        return
      }
      setEnviados((atual) => atual.filter((e) => e.id !== id))
    } catch {
      setErro(t('erroDesfazer'))
    }
  }

  const conteudo = (
    // role="group": o leitor de tela anuncia "Compartilhar"; as teclas digitadas aqui nao acionam atalhos da tela
    <div
      role="group"
      aria-label={t('titulo')}
      className={emBotao ? '' : 'mt-3 border-t border-base-border pt-2'}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          if (embutido) embutido()
          else if (emBotao) setPainel(false)
        }
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-texto">{t('titulo')}</p>
        {(emBotao || embutido) && (
          <button
            type="button"
            onClick={() => (embutido ? embutido() : setPainel(false))}
            aria-label={t('fechar')}
            title={t('fechar')}
            className="ml-auto rounded-md px-1.5 text-sm leading-none text-ink-2 hover:bg-brand/15 hover:text-ink"
          >
            ×
          </button>
        )}
        {!aberto && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setAberto(true)
              onAbrir?.()
            }}
            title={t('abrir')}
            aria-label={t('abrir')}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-brand-300/50 text-brand-texto hover:border-brand-hover hover:bg-brand-hover/10"
          >
            {/* icone de compartilhar (tres pontos ligados) */}
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
              <circle cx="18" cy="5" r="2.5" />
              <circle cx="6" cy="12" r="2.5" />
              <circle cx="18" cy="19" r="2.5" />
              <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
            </svg>
          </button>
        )}
      </div>

      {aberto && (
        <div className="mt-2 space-y-1.5">
          <div className="relative">
            <input
              type="text"
              role="combobox"
              aria-expanded={sugestoes.length > 0}
              aria-controls={`compartilhar-sugestoes-${curationId}`}
              aria-autocomplete="list"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                setEscolhida(null) // mudou o texto: a escolha anterior deixa de valer
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void enviar()
                if (e.key === 'Escape' && !embutido) setAberto(false)
              }}
              placeholder={t('placeholderEmail')}
              aria-label={t('placeholderEmail')}
              autoComplete="off"
              maxLength={150}
              className="w-full rounded-md border border-brand/40 bg-base-surface2 px-2 py-1.5 text-xs text-ink outline-hidden placeholder:text-ink-2 focus:border-brand"
              autoFocus
            />
            {sugestoes.length > 0 && (
              <ul
                id={`compartilhar-sugestoes-${curationId}`}
                role="listbox"
                aria-label={t('sugestoes')}
                className="absolute left-0 right-0 z-20 mt-1 max-h-40 overflow-auto rounded-md border border-brand/40 bg-base-surface py-1 shadow-lg"
              >
                {sugestoes.map((p) => (
                  <li
                    key={p.id}
                    role="option"
                    aria-selected={false}
                    tabIndex={0}
                    onClick={() => {
                      setEscolhida(p)
                      setEmail(p.nome)
                      setSugestoes([])
                      setErro('')
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setEscolhida(p)
                        setEmail(p.nome)
                        setSugestoes([])
                        setErro('')
                      }
                    }}
                    className="cursor-pointer px-2 py-1 text-xs text-ink hover:bg-brand/15 focus:bg-brand/15 focus:outline-hidden"
                  >
                    {p.nome} <span className="text-ink-2">({p.email})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <textarea
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
            placeholder={t('placeholderMensagem')}
            aria-label={t('placeholderMensagem')}
            maxLength={500}
            rows={2}
            className="w-full resize-y rounded-md border border-brand/40 bg-base-surface2 px-2 py-1.5 text-xs text-ink outline-hidden placeholder:text-ink-2 focus:border-brand"
          />
          <label className="flex items-center gap-1.5 text-xs text-ink">
            <input type="checkbox" checked={permiteResposta} onChange={(e) => setPermiteResposta(e.target.checked)} className="accent-brand" />
            {t('permitirResposta')}
          </label>
          <p className="text-[10px] leading-snug text-ink-2">{t('explicacao')}</p>
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={() => (embutido ? embutido() : setAberto(false))} className="rounded-md px-2 py-0.5 text-xs text-ink-2 hover:bg-brand/15">
              {t('cancelar')}
            </button>
            <button
              type="button"
              onClick={enviar}
              disabled={enviando}
              className="rounded-md bg-brand px-2 py-0.5 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-50"
            >
              {enviando ? t('enviando') : t('enviar')}
            </button>
          </div>
        </div>
      )}
      {aviso && <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-300">{aviso}</p>}
      {convite && (
        <div className="mt-1.5 rounded-md border border-amber-500/50 bg-amber-300/5 p-2">
          <p className="text-[11px] leading-snug text-amber-800 dark:text-amber-100">{convite.texto}</p>
          <div className="mt-1 flex items-center gap-1.5">
            <a
              href={convite.link}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 flex-1 truncate text-[11px] text-brand-texto underline hover:no-underline"
            >
              {convite.link}
            </a>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(convite.link)
                  setCopiado(true)
                } catch {
                  // sem acesso a area de transferencia: o link continua visivel para copiar
                }
              }}
              className="shrink-0 rounded-sm border border-brand-300/40 px-1.5 py-0.5 text-[10px] text-brand-texto hover:bg-brand-hover/10"
            >
              {copiado ? t('linkCopiado') : t('copiarLink')}
            </button>
          </div>
        </div>
      )}
      {erro && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{erro}</p>}

      {enviados.length > 0 && (
        <div className="mt-2">
          <p className="text-[10px] text-ink-2">{t('jaCompartilhada')}</p>
          <ul className="mt-0.5 space-y-0.5">
            {enviados.map((e) => (
              <li key={e.id} className="group flex items-center gap-1.5 text-xs text-ink">
                <span className="min-w-0 flex-1 truncate" title={e.destinatario_email}>
                  {e.destinatario_nome} <span className="text-ink-2">({e.destinatario_email})</span>
                </span>
                <button
                  type="button"
                  onClick={() => desfazer(e.id)}
                  title={t('desfazer')}
                  aria-label={t('desfazer')}
                  className="shrink-0 text-[11px] text-ink-2 hover:text-red-600 dark:hover:text-red-400"
                >
                  {t('desfazerCurto')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )

  if (!emBotao || embutido) return conteudo
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={painel}
        aria-haspopup="dialog"
        title={t('abrir')}
        onClick={() => {
          setPainel((v) => !v)
          setAberto(true)
          onAbrir?.()
        }}
        className={emBotao}
      >
        {t('titulo')}
      </button>
      {painel && (
        <div
          role="dialog"
          aria-label={t('titulo')}
          className="absolute bottom-full right-0 z-50 mb-2 w-80 max-w-[90vw] rounded-lg border border-brand/30 bg-base-surface p-3 text-left shadow-2xl"
        >
          {conteudo}
        </div>
      )}
    </div>
  )
}
