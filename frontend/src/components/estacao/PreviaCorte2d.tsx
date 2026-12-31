'use client'

/**
 * PreviaCorte2d — "primeiro corte na hora" (14/12/2026).
 *
 * Enquanto o volume 3D da Estacao termina de baixar (centenas de cortes), o
 * usuario veria a tela quase vazia: o corte do MEIO (o que o quadro axial
 * mostra) so chega depois de baixar ~metade dos cortes. Esta previa mostra, na
 * hora, o corte do meio como imagem 2D (precisa de 1 corte, nao do volume
 * inteiro). Quando o volume fica pronto, o componente-pai desmonta esta previa
 * e o MPR 3D aparece no lugar.
 *
 * Importante (seguranca de medicao): esta previa NAO tem barra de ferramentas
 * nem regua/angulo ativos — e so para VER mais rapido, nunca para medir. A
 * medicao acontece no MPR, na resolucao/geometria corretas.
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { carregarPilha2d } from '../../lib/estacao/pilha2d'
import { montarVisor2d, type Visor2d } from '../../lib/estacao/motor2d'

const ESPERA_MS = 300

export default function PreviaCorte2d({ estudo, serie, className, aoMostrar }: { estudo: string; serie?: string | null; className?: string
  /** o corte esta na tela, ou nao: sem ele, o quadro fica preto (RDX-263) */
  aoMostrar?: (naTela: boolean) => void }) {
  const t = useTranslations('Estacao')
  const areaRef = useRef<HTMLDivElement | null>(null)
  const visorRef = useRef<Visor2d | null>(null)
  const [erro, setErro] = useState(false)
  const avisar = useRef(aoMostrar)
  avisar.current = aoMostrar

  useEffect(() => {
    let cancelado = false
    avisar.current?.(false)
    const falhou = () => { if (!cancelado) { setErro(true); avisar.current?.(false) } }
    const saida = new AbortController()
    let hora: ReturnType<typeof setTimeout> | undefined
    const area = areaRef.current
    if (!area) return
    void (async () => {
      try {
        // exame que ja esta na memoria abre em instantes: nem pede a area de desenho da previa
        await new Promise((ok) => { hora = setTimeout(ok, ESPERA_MS) })
        if (cancelado) return
        const ids = await carregarPilha2d(estudo, serie)
        if (cancelado || ids.length === 0) return
        const meio = Math.floor(ids.length / 2)
        const visor = await montarVisor2d(area, ids, meio, '', { sinal: saida.signal, aoPerderImagem: falhou })
        if (cancelado) { visor.destruir(); return }
        visorRef.current = visor
        avisar.current?.(!!visor.vista()) // termina sem erro tambem quando o corte nao veio
      } catch {
        falhou()
      }
    })()
    return () => {
      cancelado = true
      saida.abort()
      clearTimeout(hora)
      visorRef.current?.destruir()
      visorRef.current = null
    }
  }, [estudo, serie])

  if (erro) return null // sem previa: o MPR aparece normalmente quando carregar

  return (
    <div className={`pointer-events-none absolute inset-0 bg-black ${className ?? ''}`} data-testid="previa-corte-2d" aria-hidden="true">
      <div ref={areaRef} className="absolute inset-0" />
      <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[11px] text-amber-200/90">
        {t('previaCorte')}
      </span>
    </div>
  )
}
