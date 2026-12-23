'use client'

/**
 * PANORAMICA A PARTIR DO VOLUME (04/12/2026, pedido do Luciano: "gerar a
 * panoramica a partir do volumetrico" dentro da Estacao).
 *
 * 1. "Tracar arcada": cada clique no AXIAL marca um ponto no meio da arcada,
 *    de um lado ao outro (a roda continua passando os cortes para achar a
 *    altura em que a arcada aparece inteira);
 * 2. a curva suave aparece por cima do axial;
 * 3. escolhe a faixa (espessura da panoramica), o intervalo e a largura dos
 *    cortes transversais;
 * 4. "Salvar na minha pasta" (qualquer perfil) ou "Publicar no estudo"
 *    (curador e administrador - a mesma rotina da Curadoria).
 * O calculo e no servidor (o mesmo da tela de reconstrucao da Curadoria).
 */
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { FolderPlus, Layers, PenLine, Spline, Trash, Undo2, X } from 'lucide-react'
import MarcarCanal from '../curadoria/MarcarCanal'
import { useConfirmacao } from '../useConfirmacao'
import { Secao } from './partes'
import { LIMITES, MAX_PONTOS, MIN_PONTOS, comprimentoMm, cortesEstimados, limitar, type Parametro, type PontoArcada } from '../../lib/estacao/arcada'
import { useMarcaDeEscala } from '../../lib/useMarcaDeEscala'
import { BOTAO_PRINCIPAL, BOTAO_SECUNDARIO, CAMPO, SUCESSO } from './estilo'

const API = process.env.NEXT_PUBLIC_API_URL
const campo = CAMPO

export interface PropsPainelPanoramica {
  calibrado?: boolean | null
  serie: string | null
  pronto: boolean
  pontos: PontoArcada[]
  /** 11/12/2026: controlado pelo pai, para o desenho da faixa na axial usar a
   *  mesma largura/espessura/intervalo que o painel */
  valores: Record<Parametro, number>
  setValores: (v: Record<Parametro, number>) => void
  tracando: boolean
  onTracar: (ligar: boolean) => void
  onDesfazer: () => void
  onLimpar: () => void
  /** curador e administrador: tambem publica no estudo */
  podePublicar: boolean
  /** salvou na pasta pessoal (a lista "Minha pasta" recarrega) */
  onSalvoNaPasta: () => void
  /** publicou no estudo (a lista de series recarrega) */
  onPublicado: () => void
}

export default function PainelPanoramica({
  serie, pronto, pontos, valores, setValores, tracando, onTracar, onDesfazer, onLimpar, podePublicar, onSalvoNaPasta, onPublicado, calibrado,
}: PropsPainelPanoramica) {
  const t = useTranslations('Estacao.panoramica')
  const comEscala = useMarcaDeEscala()
  const tCanal = useTranslations('Reconstrucao')
  // panoramica publicada no exame: abre "Marcar canal mandibular"
  const [publicada, setPublicada] = useState<{ refId: number; recId: number } | null>(null)
  const [canalAberto, setCanalAberto] = useState(false)
  const { pedirConfirmacao, quadroConfirmacao } = useConfirmacao({ classe: 'tela-estacao' }) // pergunta com o tema escuro da Estacao
  const [nome, setNome] = useState('')
  const [ocupado, setOcupado] = useState<'pasta' | 'estudo' | null>(null)
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  // projecao da faixa (em HU): media (padrao), mip ou minip
  const [modo, setModo] = useState<'media' | 'mip' | 'minip'>('media')

  const suficientes = pontos.length >= MIN_PONTOS
  const cortes = cortesEstimados(pontos, valores.intervalo)
  const milimetros = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

  async function gerar(destino: 'pasta' | 'estudo') {
    setMensagem('')
    setErro('')
    if (!serie || !suficientes) return
    const naPasta = destino === 'pasta'
    const ok = await pedirConfirmacao({
      titulo: t(naPasta ? 'pastaTitulo' : 'publicarTitulo'),
      texto: t(naPasta ? 'pastaTexto' : 'publicarTexto', { cortes }),
      botao: t(naPasta ? 'pastaBotao' : 'publicarBotao'),
      cancelar: t('cancelar'),
    })
    if (!ok) return
    onTracar(false)
    setOcupado(destino)
    const corpo = {
      pontos_px: pontos.map((p) => p.px),
      espessura_mm: limitar('espessura', valores.espessura),
      intervalo_mm: limitar('intervalo', valores.intervalo),
      largura_mm: limitar('largura', valores.largura),
      modo,
    }
    try {
      const r = await fetch(
        naPasta ? `${API}/pasta/panoramica` : `${API}/reconstrucao/serie/${encodeURIComponent(serie)}/panoramica`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(naPasta ? { ...corpo, serie_uid: serie, nome: nome.trim() } : corpo),
        },
      )
      const dados = await r.json().catch(() => ({}))
      if (!r.ok) {
        setErro(typeof dados?.detail === 'string' ? dados.detail : t('erro'))
        return
      }
      if (naPasta) {
        setMensagem(t('salvaNaPasta', { total: dados.total_imagens }))
        onSalvoNaPasta()
      } else {
        setMensagem(t('publicada', { cortes: dados.total_cortes }))
        if (typeof dados.ref_id === 'number' && typeof dados.id === 'number') setPublicada({ refId: dados.ref_id, recId: dados.id })
        onPublicado()
      }
    } catch {
      setErro(t('erro'))
    } finally {
      setOcupado(null)
    }
  }

  return (
    <Secao titulo={t('secao')}>
      <p className="text-[11px] leading-relaxed text-slate-400">{t('dica')}</p>
      <button
        type="button"
        onClick={() => onTracar(!tracando)}
        disabled={!pronto || !serie || !!ocupado}
        aria-pressed={tracando}
        className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
          tracando ? 'border-amber-300/70 bg-amber-300/20 text-amber-50' : 'border-white/15 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]'
        }`}
      >
        <PenLine aria-hidden="true" className="h-4 w-4" />
        {tracando ? t('pararTracado') : t('tracar')}
      </button>
      {tracando && <p role="status" className="text-[11px] text-amber-200">{t('tracandoDica')}</p>}
      <div className="flex items-center gap-2 text-xs">
        <span className="font-mono text-slate-300" aria-live="polite">
          {t('pontos', { n: pontos.length, max: MAX_PONTOS })}
          {pontos.length > 1 && ` · ${comEscala(t('comprimento', { mm: milimetros(comprimentoMm(pontos)) }), calibrado)}`}
        </span>
        <button type="button" onClick={onDesfazer} disabled={!pontos.length || !!ocupado} title={t('desfazer')} aria-label={t('desfazer')}
          className="ml-auto rounded p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30">
          <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={onLimpar} disabled={!pontos.length || !!ocupado} title={t('limpar')} aria-label={t('limpar')}
          className="rounded p-1 text-slate-300 hover:bg-white/10 disabled:opacity-30">
          <Trash aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-xs">
        {(['espessura', 'intervalo', 'largura'] as Parametro[]).map((nomeCampo) => (
          <label key={nomeCampo} className="block text-slate-400" title={t(`${nomeCampo}Dica`)}>
            {t(nomeCampo)}
            <input
              type="number"
              min={LIMITES[nomeCampo].min}
              max={LIMITES[nomeCampo].max}
              step={nomeCampo === 'intervalo' ? 0.1 : 0.5}
              value={valores[nomeCampo]}
              onChange={(e) => setValores({ ...valores, [nomeCampo]: Number(e.target.value) })}
              onBlur={() => setValores({ ...valores, [nomeCampo]: limitar(nomeCampo, valores[nomeCampo]) })}
              className={campo}
            />
          </label>
        ))}
      </div>
      <label className="block text-xs text-slate-400" title={t('modoDica')}>
        {t('modo')}
        <select
          value={modo}
          onChange={(e) => setModo(e.target.value as 'media' | 'mip' | 'minip')}
          className={campo}
        >
          <option value="media">{t('modoMedia')}</option>
          <option value="mip">{t('modoMip')}</option>
          <option value="minip">{t('modoMinip')}</option>
        </select>
      </label>
      <label className="block text-xs text-slate-400">
        {t('nome')}
        <input type="text" maxLength={40} value={nome} onChange={(e) => setNome(e.target.value)} placeholder={t('nomeExemplo')}
          className={`${campo} font-sans placeholder:text-slate-500`} />
      </label>
      <p className="font-mono text-[11px] text-slate-400">{suficientes ? t('resumo', { cortes }) : t('faltam', { n: MIN_PONTOS - pontos.length })}</p>
      <button
        type="button"
        onClick={() => void gerar('pasta')}
        disabled={!pronto || !serie || !suficientes || !!ocupado}
        className={BOTAO_PRINCIPAL}
      >
        <FolderPlus aria-hidden="true" className="h-4 w-4" />
        {ocupado === 'pasta' ? t('gerando') : t('salvarNaPasta')}
      </button>
      {podePublicar && (
        <button
          type="button"
          onClick={() => void gerar('estudo')}
          disabled={!pronto || !serie || !suficientes || !!ocupado}
          title={t('publicarDica')}
          className={BOTAO_SECUNDARIO}
        >
          <Layers aria-hidden="true" className="h-4 w-4" />
          {ocupado === 'estudo' ? t('gerando') : t('publicar')}
        </button>
      )}
      {mensagem && <p role="status" className={`text-xs ${SUCESSO}`}>{mensagem}</p>}
      {/* 05/12/2026: "Marcar canal mandibular" veio da tela de Reconstrucao
          antiga (removida): depois de publicar a panoramica no exame, o
          curador marca o canal e o Radix grava series novas com ele desenhado */}
      {publicada && (
        <button type="button" onClick={() => setCanalAberto(true)} className={BOTAO_SECUNDARIO}>
          <Spline aria-hidden="true" className="h-4 w-4" />
          {tCanal('canalMarcar')}
        </button>
      )}
      {erro && <p role="alert" className="text-xs text-red-300">{erro}</p>}
      {quadroConfirmacao}
      {publicada && canalAberto && typeof document !== 'undefined' && createPortal(
        <div role="dialog" aria-modal="true" aria-label={tCanal('canalTitulo')} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4">
          <div className="relative max-h-full w-full max-w-5xl overflow-auto rounded-2xl border border-white/15 bg-slate-950 p-4 text-slate-100 shadow-2xl">
            <button type="button" onClick={() => setCanalAberto(false)} aria-label={tCanal('canalFechar')}
              className="absolute right-3 top-3 rounded-full p-1.5 text-slate-300 hover:bg-white/10">
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
            <MarcarCanal refId={publicada.refId} recId={publicada.recId} aoGravar={() => undefined} aoFechar={() => setCanalAberto(false)} />
          </div>
        </div>,
        document.querySelector('[data-estacao]') ?? document.body,
      )}
    </Secao>
  )
}
