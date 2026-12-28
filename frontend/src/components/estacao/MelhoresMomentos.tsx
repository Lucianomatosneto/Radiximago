'use client'

/**
 * MELHORES MOMENTOS (05/12/2026, Documento Mestre 6.1): durante a analise da
 * tomografia, registra o corte que importa - a imagem do quadro escolhido
 * (como esta na tela), o plano, o corte, a posicao no estudo (mm), a
 * estrutura, a descricao e informacoes complementares. Os registros ficam
 * so para a propria pessoa e podem ir para a prancha (parte 7.2).
 */
import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Camera, Star, Trash } from 'lucide-react'
import { useConfirmacao } from '../useConfirmacao'
import { BOTAO_PRINCIPAL, CAMPO, SUCESSO } from './estilo'

const API = process.env.NEXT_PUBLIC_API_URL

export interface Captura {
  plano: string
  png: string | null
  corte?: number
  total?: number
  posicao?: number[] | null
  /** a escala da posicao: se a calibracao mudar depois, a prancha avisa (RDX-151) */
  pixelMm?: number | null
}

interface Momento {
  id: number
  plano: string
  corte: number | null
  total_cortes: number | null
  estrutura: string
  descricao: string
}

/** data:image/png;base64,... -> Blob, sem fetch (a politica de conteudo nao libera data: no fetch) */
export function dataUrlParaBlob(url: string): Blob {
  const [cabeca, dados = ''] = url.split(',')
  const tipo = /data:([^;]+)/.exec(cabeca)?.[1] ?? 'image/png'
  const binario = atob(dados)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return new Blob([bytes], { type: tipo })
}

function MiniaturaMomento({ id, alt }: { id: number; alt: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url = ''
    let vivo = true
    fetch(`${API}/momentos/${id}/imagem`, { credentials: 'include' })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!b || !vivo) return
        url = URL.createObjectURL(b)
        setSrc(url)
      })
      .catch(() => undefined)
    return () => {
      vivo = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={alt} className="h-12 w-12 shrink-0 rounded-md bg-black object-cover" /> : <span className="h-12 w-12 shrink-0 rounded-md bg-black/50" />
}

export default function MelhoresMomentos({ serie, pronto, porQueNao, capturar, aoSalvarNaPasta }: { serie: string | null; pronto: boolean; /** o que falta para registrar */ porQueNao?: 'carregando' | 'detalhe3d'; capturar: () => Captura | null; aoSalvarNaPasta?: () => void }) {
  const t = useTranslations('Estacao.momentos')
  const tPlano = useTranslations('Estacao.plano')
  const [itens, setItens] = useState<Momento[]>([])
  const [rascunho, setRascunho] = useState<Captura | null>(null)
  const [estrutura, setEstrutura] = useState('')
  const [descricao, setDescricao] = useState('')
  const [complementares, setComplementares] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao({ classe: 'tela-estacao' }) // pergunta com o tema escuro da Estacao

  const carregar = useCallback(async () => {
    if (!serie) return
    try {
      const r = await fetch(`${API}/momentos?serie=${encodeURIComponent(serie)}`, { credentials: 'include' })
      if (r.ok) setItens((await r.json()).itens ?? [])
    } catch {
      // sem conexao: a lista fica como estava
    }
  }, [serie])

  useEffect(() => {
    void carregar()
  }, [carregar])

  function iniciar() {
    setMensagem('')
    setErro('')
    const c = capturar()
    if (!c?.png) {
      setErro(t('erroCaptura'))
      return
    }
    setRascunho(c)
  }

  async function salvar() {
    if (!rascunho?.png || !serie) return
    setOcupado(true)
    setErro('')
    try {
      const blob = dataUrlParaBlob(rascunho.png)
      const corpo = new FormData()
      corpo.append('serie_uid', serie)
      corpo.append('plano', rascunho.plano)
      if (typeof rascunho.corte === 'number') corpo.append('corte', String(rascunho.corte))
      if (typeof rascunho.total === 'number') corpo.append('total_cortes', String(rascunho.total))
      if (rascunho.posicao) corpo.append('posicao_mm', JSON.stringify(rascunho.posicao))
      if (rascunho.pixelMm) corpo.append('pixel_mm', String(rascunho.pixelMm))
      corpo.append('estrutura', estrutura)
      corpo.append('descricao', descricao)
      corpo.append('complementares', complementares)
      corpo.append('imagem', blob, 'momento.png')
      const r = await fetch(`${API}/momentos`, { method: 'POST', credentials: 'include', body: corpo })
      if (!r.ok) {
        const d = await r.json().catch(() => ({}))
        setErro(typeof d.detail === 'string' ? d.detail : t('erroSalvar'))
        return
      }
      setRascunho(null)
      setEstrutura('')
      setDescricao('')
      setComplementares('')
      setMensagem(t('salvo'))
      void carregar()
    } catch {
      setErro(t('erroSalvar'))
    } finally {
      setOcupado(false)
    }
  }

  // 07/12/2026 (reconferencia de 06/12, achado N-9): o momento salvo nao tem
  // volta; antes era apagado no primeiro clique. Agora pergunta, dizendo qual.
  async function apagar(id: number, nome: string) {
    const ok = await pedirConfirmacao({
      titulo: t('apagarTitulo'),
      texto: t('apagarTexto', { nome }),
      botao: t('apagarBotao'),
      cancelar: t('cancelar'),
    })
    if (!ok) return
    try {
      const r = await fetch(`${API}/momentos/${id}`, { method: 'DELETE', credentials: 'include' })
      if (!r.ok) setErro(t('erroApagar'))
    } catch {
      setErro(t('erroApagar'))
    }
    void carregar()
  }

  // Fase 3 (09/12/2026): salva os angulos escolhidos (todos os momentos da
  // serie) como um item na Minha pasta. A imagem ja esta salva no servidor;
  // manda so os ids. A prancha em PDF sai depois pela Minha pasta.
  async function salvarNaPasta() {
    if (!serie || itens.length === 0) return
    setOcupado(true)
    setMensagem('')
    setErro('')
    try {
      const r = await fetch(`${API}/pasta/angulos-3d`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serie_uid: serie, momento_ids: itens.map((m) => m.id), nome: '' }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        setErro(typeof d.detail === 'string' ? d.detail : t('erroPasta'))
        return
      }
      setMensagem(t('salvoPasta', { n: d.total_imagens ?? itens.length }))
      aoSalvarNaPasta?.()
    } catch {
      setErro(t('erroPasta'))
    } finally {
      setOcupado(false)
    }
  }

  const nomePlano = (p: string) => (['axial', 'sagital', 'coronal', 'tresD'].includes(p) ? tPlano(p) : p)
  return (
    <div className="space-y-2">
      <p className="text-[11px] leading-relaxed text-slate-400">{t('dica')}</p>
      {!rascunho ? (
        <>
        <button type="button" onClick={iniciar} disabled={!pronto || !serie} className={BOTAO_PRINCIPAL}>
          <Camera aria-hidden="true" className="h-4 w-4" />
          {t('registrar')}
        </button>
        {!pronto && porQueNao && <p role="status" className="mt-1.5 text-[11px] leading-relaxed text-slate-300">{t(`espera_${porQueNao}`)}</p>}
        </>
      ) : (
        <div role="group" aria-label={t('novo')} className="space-y-1.5 rounded-lg border border-white/10 bg-black/25 p-2 text-xs">
          <p className="text-slate-300">
            {nomePlano(rascunho.plano)}
            {typeof rascunho.corte === 'number' && ` · ${t('corte', { n: rascunho.corte + 1, total: rascunho.total ?? 0 })}`}
          </p>
          <label className="block text-slate-400">
            {t('estrutura')}
            <input value={estrutura} onChange={(e) => setEstrutura(e.target.value)} maxLength={200} className={CAMPO} />
          </label>
          <label className="block text-slate-400">
            {t('descricao')}
            <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={1000} rows={2} className={CAMPO} />
          </label>
          <label className="block text-slate-400">
            {t('complementares')}
            <textarea value={complementares} onChange={(e) => setComplementares(e.target.value)} maxLength={1000} rows={2} className={CAMPO} />
          </label>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => void salvar()} disabled={ocupado} className={BOTAO_PRINCIPAL}>
              {ocupado ? t('salvando') : t('salvar')}
            </button>
            <button type="button" onClick={() => setRascunho(null)} className="rounded-lg px-3 text-xs text-slate-400 hover:text-white">
              {t('cancelar')}
            </button>
          </div>
        </div>
      )}
      {mensagem && <p role="status" className={`text-[11px] ${SUCESSO}`}>{mensagem}</p>}
      {erro && <p role="alert" className="text-[11px] text-red-300">{erro}</p>}
      {itens.length > 0 && (
        <ul className="space-y-1" aria-label={t('lista')}>
          {itens.map((m) => (
            <li key={m.id} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.03] p-1.5 text-xs">
              <MiniaturaMomento id={m.id} alt={m.estrutura || nomePlano(m.plano)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 font-semibold text-slate-100">
                  <Star aria-hidden="true" className="h-3 w-3 text-amber-300" />
                  <span className="truncate">{m.estrutura || nomePlano(m.plano)}</span>
                </span>
                <span className="block truncate text-[11px] text-slate-400">
                  {nomePlano(m.plano)}{m.corte !== null && ` · ${t('corte', { n: m.corte + 1, total: m.total_cortes ?? 0 })}`}
                  {m.descricao && ` · ${m.descricao}`}
                </span>
              </span>
              <button type="button" onClick={() => void apagar(m.id, m.estrutura || nomePlano(m.plano))} aria-label={t('apagar')} className="rounded p-1 text-slate-500 hover:text-red-300">
                <Trash aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {itens.length > 0 && (
        <button type="button" onClick={() => void salvarNaPasta()} disabled={ocupado} title={t('salvarPastaDica')}
          className="w-full rounded-xl border border-brand-300/30 bg-brand-300/10 px-3 py-2 text-xs font-medium text-brand-50 hover:bg-brand-hover/20 disabled:opacity-50">
          {ocupado ? t('salvando') : t('salvarPasta')}
        </button>
      )}
      {quadroConfirmacao}
    </div>
  )
}
