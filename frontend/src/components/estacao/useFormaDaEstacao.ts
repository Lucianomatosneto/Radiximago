'use client'
// RDX-193: a arrumacao de celular olha o tamanho DA ESTACAO, nao o da janela:
// embutida na Curadoria ela pode ser estreita numa janela larga.
import { useLayoutEffect, useState, type RefObject } from 'react'

const ESTREITA = 640
/** abaixo disto, os botoes do alto nao cabem ao lado do titulo */
const BARRA_CURTA = 900
/** abaixo disto, um painel embaixo deixaria a imagem com uma faixa */
const BAIXA = 480

export function formaDaEstacao(largura: number, altura: number) {
  const estreita = largura > 0 && largura < ESTREITA
  // celular deitado (600 x 360): ao lado sobra mais imagem do que embaixo
  return { estreita, barraCurta: largura > 0 && largura < BARRA_CURTA, painelEmbaixo: estreita && (altura >= BAIXA || altura >= largura) }
}

export function useFormaDaEstacao(raiz: RefObject<HTMLElement | null>) {
  const [forma, setForma] = useState(() => formaDaEstacao(0, 0))
  useLayoutEffect(() => {
    const no = raiz.current
    if (!no) return
    const medir = () => {
      const { width, height } = no.getBoundingClientRect()
      const nova = formaDaEstacao(width, height)
      setForma((f) => (f.estreita === nova.estreita && f.barraCurta === nova.barraCurta && f.painelEmbaixo === nova.painelEmbaixo ? f : nova))
    }
    medir()
    if (typeof ResizeObserver === 'undefined') return
    const vigia = new ResizeObserver(medir)
    vigia.observe(no)
    return () => vigia.disconnect()
  }, [raiz])
  return forma
}
