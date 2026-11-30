'use client'

// MARCACOES LOCAIS (29/11/2026 - relatorio, ponto 17): quem recebeu a imagem
// desenha as proprias marcacoes, com o mesmo editor da Curadoria, numa
// janela por cima da tela. Elas ficam so na memoria desta tela ate serem
// mandadas na resposta: nunca vao para a ficha da curadoria nem mudam a
// imagem ou as marcacoes do curador.

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import MarcadorAchado from '../curadoria/MarcadorAchado'
import type { Marcacao } from '../../lib/marcacoes'

export default function EditorMarcacoesLocais({
  urlImagem,
  inicial,
  onConcluir,
  onCancelar,
}: {
  urlImagem: string
  inicial: Marcacao[]
  onConcluir: (m: Marcacao[]) => void
  onCancelar: () => void
}) {
  const t = useTranslations('MarcacoesLocais')
  const [marcacoes, setMarcacoes] = useState<Marcacao[]>(inicial)
  useEffect(() => {
    function aoTeclar(ev: KeyboardEvent) {
      if (ev.key === 'Escape') {
        ev.stopPropagation()
        onCancelar()
      }
    }
    window.addEventListener('keydown', aoTeclar, true)
    return () => window.removeEventListener('keydown', aoTeclar, true)
  }, [onCancelar])
  return (
    <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onKeyDown={(e) => e.stopPropagation()}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-marcacoes-locais"
           className="flex max-h-[92vh] w-full max-w-4xl flex-col gap-3 overflow-y-auto rounded-xl border border-pink-400/60 bg-base-surface p-4 shadow-2xl">
        <h2 id="titulo-marcacoes-locais" className="text-sm font-semibold text-ink">{t('titulo')}</h2>
        <p className="text-xs text-ink-3">{t('explica')}</p>
        <MarcadorAchado urlImagem={urlImagem} marcacoes={marcacoes} onMarcar={setMarcacoes} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancelar} className="botao-secundario">{t('cancelar')}</button>
          <button type="button" onClick={() => onConcluir(marcacoes)}
                  className="rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-pink-500">
            {t('concluir', { n: marcacoes.length })}
          </button>
        </div>
      </div>
    </div>
  )
}
