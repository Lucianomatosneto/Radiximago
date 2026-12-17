'use client'

/**
 * ACOES DA SELECAO NA TELA "RESULTADOS DA BUSCA" (05/12/2026, Documento
 * Mestre parte 2.3). So aparecem DEPOIS de escolher pelo menos uma imagem:
 *
 *  1. Salvar em Minhas imagens - guarda na biblioteca pessoal;
 *  2. Salvar - "Salvar como" (PDF, PNG ou ZIP, com prancha e previa) ou
 *     "Enviar por e-mail" (para o proprio e-mail);
 *  3. Compartilhar - pessoas e grupos do Radix e convite para quem ainda nao
 *     tem cadastro (o link leva so ao cadastro).
 *
 * Sem icone de impressao separado: imprimir faz parte da prancha (parte 7.1).
 * Cada botao tem a descricao ao parar o mouse (tooltip).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Printer, Share2, X } from 'lucide-react'
import { MenuSalvarMinhasImagens } from '../impressao/MenuSalvar'
import { DialogoPrancha, type GrupoPrancha } from '../impressao/MenuPrancha'
import type { ItemImpressao } from '../impressao/MenuImpressao'
import EnviarParaGrupo from '../envios/EnviarParaGrupo'
import ConvidarPessoa from '../convites/ConvidarPessoa'

export const CLASSE_ACAO =
  'flex h-8 items-center gap-1.5 rounded-lg border border-base-border bg-base-surface2 px-2.5 text-xs font-medium text-ink backdrop-blur-sm transition hover:border-brand-hover/50 hover:bg-brand/10 disabled:opacity-50'

function useFecharFora(aberto: boolean, fechar: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!aberto) return
    function fora(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) fechar()
    }
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') fechar()
    }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', fora)
      document.removeEventListener('keydown', tecla)
    }
  }, [aberto, fechar])
  return ref
}

export default function AcoesSelecao({
  itens,
  soIcone = false,
  abrirParaCima = false,
}: {
  /** imagens SELECIONADAS, na ordem da tela (com o numero que a pessoa ve) */
  itens: ItemImpressao[]
  soIcone?: boolean
  /** abre os menus (Salvar/Compartilhar) PARA CIMA - usar quando a barra fica
   *  no rodape da tela (ex.: Image Studio), senao eles saem pela parte de baixo */
  abrirParaCima?: boolean
}) {
  const t = useTranslations('AcoesSelecao')
  // posicao vertical dos menus: para cima (rodape) ou para baixo (padrao)
  const posV = abrirParaCima ? 'bottom-full mb-2' : 'top-full mt-2'
  const [compartilhar, setCompartilhar] = useState(false)
  const [prancha, setPrancha] = useState(false)
  const refCompartilhar = useFecharFora(compartilhar, () => setCompartilhar(false))

  if (!itens.length) return null
  const grupos: GrupoPrancha[] = [{ chave: 'selecionadas', rotulo: t('selecionadas', { n: itens.length }), itens }]
  const ids = itens.map((i) => i.curation_id)

  return (
    <div className="flex items-center gap-1.5" data-acoes-selecao>
      <MenuSalvarMinhasImagens grupos={grupos} enxuto soIcone={soIcone} />

      {/* 15/12/2026 (padrao de impressao): botao unico "Imprimir" -> abre a
          prancha com as abas Salvar como (PNG/PDF/ZIP) | Imprimir | Email. */}
      <button
        type="button"
        onClick={() => { setPrancha(true); setCompartilhar(false) }}
        aria-haspopup="dialog"
        title={t('imprimirDica')}
        aria-label={soIcone ? t('imprimir') : undefined}
        className={CLASSE_ACAO}
      >
        <Printer aria-hidden="true" className="h-3.5 w-3.5" />
        {!soIcone && t('imprimir')}
      </button>

      <div ref={refCompartilhar} className="relative">
        <button
          type="button"
          onClick={() => setCompartilhar((v) => !v)}
          aria-haspopup="dialog"
          aria-expanded={compartilhar}
          title={t('compartilharDica')}
          aria-label={soIcone ? t('compartilhar') : undefined}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-brand-300/50 bg-brand/15 px-3 text-xs font-semibold text-brand-700 dark:text-brand-50 transition hover:bg-brand-hover/25"
        >
          <Share2 aria-hidden="true" className="h-3.5 w-3.5" />
          {!soIcone && t('compartilhar')}
        </button>
        {compartilhar && (
          <div role="dialog" aria-label={t('compartilhar')} className={`absolute right-0 ${posV} z-70 max-h-[75vh] w-80 space-y-3 overflow-y-auto rounded-xl border border-base-border bg-base-surface/95 p-3 shadow-2xl backdrop-blur-md`}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-ink">{t('compartilharTitulo', { n: ids.length })}</p>
              <button type="button" onClick={() => setCompartilhar(false)} aria-label={t('fechar')} className="text-ink-3 hover:text-ink">
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <EnviarParaGrupo curationIds={ids} embutido={() => setCompartilhar(false)} />
            <ConvidarPessoa curationIds={ids} />
          </div>
        )}
      </div>

      {prancha && <DialogoPrancha grupos={grupos} onFechar={() => setPrancha(false)} />}
    </div>
  )
}
