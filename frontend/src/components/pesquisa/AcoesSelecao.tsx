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
import { ChevronDown, Download, Mail, Printer, Save, Share2, X } from 'lucide-react'
import { MenuSalvarMinhasImagens } from '../impressao/MenuSalvar'
import { DialogoPrancha, type GrupoPrancha, type ModoPrancha } from '../impressao/MenuPrancha'
import type { ItemImpressao } from '../impressao/MenuImpressao'
import EnviarParaGrupo from '../envios/EnviarParaGrupo'
import ConvidarPessoa from '../convites/ConvidarPessoa'

export const CLASSE_ACAO =
  'flex h-8 items-center gap-1.5 rounded-lg border border-base-border bg-base-surface2 px-2.5 text-xs font-medium text-ink backdrop-blur-sm transition hover:border-teal-300/50 hover:bg-brand/10 disabled:opacity-50'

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
  const [menuSalvar, setMenuSalvar] = useState(false)
  const [compartilhar, setCompartilhar] = useState(false)
  const [prancha, setPrancha] = useState<ModoPrancha | null>(null)
  const refSalvar = useFecharFora(menuSalvar, () => setMenuSalvar(false))
  const refCompartilhar = useFecharFora(compartilhar, () => setCompartilhar(false))

  if (!itens.length) return null
  const grupos: GrupoPrancha[] = [{ chave: 'selecionadas', rotulo: t('selecionadas', { n: itens.length }), itens }]
  const ids = itens.map((i) => i.curation_id)
  const item = 'flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-ink hover:bg-brand/10'

  return (
    <div className="flex items-center gap-1.5" data-acoes-selecao>
      <MenuSalvarMinhasImagens grupos={grupos} enxuto soIcone={soIcone} />

      <div ref={refSalvar} className="relative">
        <button
          type="button"
          onClick={() => {
            setMenuSalvar((v) => !v)
            setCompartilhar(false)
          }}
          aria-haspopup="menu"
          aria-expanded={menuSalvar}
          title={t('salvarDica')}
          aria-label={soIcone ? t('salvar') : undefined}
          className={CLASSE_ACAO}
        >
          <Save aria-hidden="true" className="h-3.5 w-3.5" />
          {!soIcone && t('salvar')}
          <ChevronDown aria-hidden="true" className="h-3 w-3 opacity-70" />
        </button>
        {menuSalvar && (
          <div role="menu" aria-label={t('salvar')} className={`absolute right-0 ${posV} z-70 w-72 rounded-xl border border-base-border bg-base-surface/95 p-1.5 shadow-2xl backdrop-blur-md`}>
            <button type="button" role="menuitem" className={item} onClick={() => { setMenuSalvar(false); setPrancha('baixar') }}>
              <Download aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300" />
              <span>
                {t('salvarComo')}
                <span className="block text-[11px] text-ink-3">{t('salvarComoDica')}</span>
              </span>
            </button>
            <button type="button" role="menuitem" className={item} onClick={() => { setMenuSalvar(false); setPrancha('email') }}>
              <Mail aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300" />
              <span>
                {t('enviarEmail')}
                <span className="block text-[11px] text-ink-3">{t('enviarEmailDica')}</span>
              </span>
            </button>
            <button type="button" role="menuitem" className={item} onClick={() => { setMenuSalvar(false); setPrancha('imprimir') }}>
              <Printer aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-300" />
              <span>
                {t('imprimir')}
                <span className="block text-[11px] text-ink-3">{t('imprimirDica')}</span>
              </span>
            </button>
          </div>
        )}
      </div>

      <div ref={refCompartilhar} className="relative">
        <button
          type="button"
          onClick={() => {
            setCompartilhar((v) => !v)
            setMenuSalvar(false)
          }}
          aria-haspopup="dialog"
          aria-expanded={compartilhar}
          title={t('compartilharDica')}
          aria-label={soIcone ? t('compartilhar') : undefined}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-teal-300/50 bg-teal-400/15 px-3 text-xs font-semibold text-teal-700 dark:text-teal-100 transition hover:bg-teal-400/25"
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

      {prancha && <DialogoPrancha grupos={grupos} modo={prancha} onFechar={() => setPrancha(null)} />}
    </div>
  )
}
