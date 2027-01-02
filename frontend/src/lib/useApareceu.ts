import { useEffect, useState, type RefObject } from 'react'

const ESPERA_MS = 4000

/**
 * O elemento ja chegou perto da area visivel? Depois do primeiro "sim", fica "sim".
 * Em navegador sem suporte, ou aba em segundo plano, o aviso pode nunca vir: ai vale "sim" depois de alguns segundos. So
 * ai: o navegador que avisou "ainda nao" esta funcionando. Antes, a espera valia sempre, e uma pagina com 64 imagens
 * baixava todas (RDX-380).
 */
export function useApareceu(ref: RefObject<HTMLElement | null>): boolean {
  const [apareceu, setApareceu] = useState(false)
  useEffect(() => {
    const elemento = ref.current
    if (!elemento || apareceu) return
    let espera: ReturnType<typeof setTimeout> | undefined
    const observador = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entradas) => {
      clearTimeout(espera)
      if (entradas.some((e) => e.isIntersecting)) setApareceu(true)
    }, { rootMargin: '200px' })
    espera = setTimeout(() => setApareceu(true), ESPERA_MS)
    observador?.observe(elemento)
    return () => { observador?.disconnect(); clearTimeout(espera) }
  }, [ref, apareceu])
  return apareceu
}
