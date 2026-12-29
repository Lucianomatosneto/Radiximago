'use client'

// NUMERO E ID DA IMAGEM, COM BOTAO DE COPIAR (relatorio de auditoria, ponto
// 20 - 29/11/2026). No painel de informacoes da imagem:
// - "No da imagem": unico e permanente (o mesmo "No" de Imagens recebidas);
// - "No da ficha": o que as telas de curadoria e de pintura mostram (RDX-222);
// - "ID": o identificador do arquivo (longo - por isso o botao copia o valor
//   completo, sem precisar selecionar o texto).
// Colar o numero da imagem ou o ID no campo de texto da Pesquisa (ou na busca)
// encontra a imagem de novo - respeitando as permissoes de quem procura.

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { fetchOuNulo } from '../../lib/fetchSeguro'

const API = process.env.NEXT_PUBLIC_API_URL

async function copiarTexto(valor: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(valor)
    return true
  } catch {
    try {
      const campo = document.createElement('textarea')
      campo.value = valor
      campo.setAttribute('readonly', '')
      campo.style.cssText = 'position:fixed;left:-9999px;top:0'
      document.body.appendChild(campo)
      campo.select()
      const feito = document.execCommand('copy')
      campo.remove()
      return feito
    } catch {
      return false
    }
  }
}

function Linha({ rotulo, valor, mono = false, copia = true }: { rotulo: string; valor: string; mono?: boolean; copia?: boolean }) {
  const t = useTranslations('Visualizador.identificadores')
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 text-[10px] uppercase tracking-wide text-slate-400">{rotulo}</span>
      <span title={valor} className={`min-w-0 flex-1 truncate text-ink ${mono ? 'font-mono text-[10px]' : 'font-semibold tabular-nums'}`}>
        {valor}
      </span>
      {copia && (
        <button
          type="button"
          onClick={async (e) => {
            e.stopPropagation()
            if (await copiarTexto(valor)) {
              setCopiado(true)
              setTimeout(() => setCopiado(false), 1500)
            }
          }}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={t('copiar', { rotulo })}
          className="shrink-0 rounded-full border border-brand-300/50 px-2 py-0.5 text-[10px] font-medium text-brand-300 transition hover:bg-brand-hover/15"
        >
          {copiado ? t('copiado') : t('botaoCopiar')}
        </button>
      )}
    </div>
  )
}

export default function IdentificadoresImagem({ curationId }: { curationId: number }) {
  const t = useTranslations('Visualizador.identificadores')
  const [dados, setDados] = useState<{ numero: number; id: string } | null>(null)

  useEffect(() => {
    let vivo = true
    setDados(null)
    fetchOuNulo(`${API}/search/${curationId}/identificadores`, { credentials: 'include' })
      .then((r) => (r?.ok ? r.json() : null))
      .then((d) => vivo && d && setDados(d))
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [curationId])

  if (!dados) return null
  return (
    <div role="group" aria-label={t('titulo')} className="mt-3 space-y-1 border-t border-white/10 pt-2">
      <Linha rotulo={t('numero')} valor={String(dados.numero)} />
      {/* sem copiar: na busca, o numero da ficha acharia a imagem de mesmo numero, que e outra */}
      <Linha rotulo={t('ficha')} valor={String(curationId)} copia={false} />
      <Linha rotulo={t('id')} valor={dados.id} mono />
    </div>
  )
}
