'use client'

import { useEffect, useState } from 'react'

/** passar cortes rapido nao pode piscar: so esconde se demorar mais que isto */
const ESPERA_MS = 300

/**
 * O corte que esta NA TELA e o que o rotulo diz? (N1-03, 22/12/2026)
 *
 * Trocar o endereco de uma imagem deixa a anterior na tela ate a nova chegar.
 * Na rede lenta, o rotulo "Coronal" ficava segundos sobre a imagem axial.
 * - outro `plano`: a imagem anterior some na hora;
 * - outro corte do mesmo plano: some so se a nova demorar.
 */
export function useImagemEmDia(imagem: string, plano: string): { esconder: boolean; aoCarregar: () => void } {
  const [naTela, setNaTela] = useState({ imagem: '', plano: '' })
  const [demorou, setDemorou] = useState(false)
  const emDia = naTela.imagem === imagem

  useEffect(() => {
    if (emDia) return
    const espera = setTimeout(() => setDemorou(true), ESPERA_MS)
    return () => {
      clearTimeout(espera)
      setDemorou(false)
    }
  }, [emDia])

  return { esconder: !emDia && (demorou || naTela.plano !== plano), aoCarregar: () => setNaTela({ imagem, plano }) }
}
