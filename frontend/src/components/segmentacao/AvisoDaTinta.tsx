'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

/** ate aqui a espera nao se nota, e um aviso piscando incomodaria mais que ela */
const ESPERA_MS = 300

/**
 * A pintura do corte ainda nao chegou (RDX-209): sem dizer, parecia que ele nao estava pintado.
 * `desde`: quando ela comecou a faltar, contado desde a troca do corte (RDX-216). Quem mostra o corte muda no
 * meio da espera (primeiro a TintaDePassagem, depois o pintor), e a conta tem de continuar.
 */
export default function AvisoDaTinta({ falta, desde: doQuadro, texto }: { falta: boolean; desde?: RefObject<number | null>; texto: string }) {
  const daqui = useRef<number | null>(null)
  const desde = doQuadro ?? daqui
  const jaPassou = () => falta && desde.current !== null && performance.now() - desde.current >= ESPERA_MS
  const [demorou, setDemorou] = useState(jaPassou)
  useEffect(() => {
    if (!falta) {
      desde.current = null
      setDemorou(false)
      return
    }
    desde.current ??= performance.now()
    const hora = setTimeout(() => setDemorou(true), Math.max(0, desde.current + ESPERA_MS - performance.now()))
    return () => clearTimeout(hora)
  }, [falta, desde])
  return falta && demorou && (
    <p role="status" data-carregando-tinta className="pointer-events-none absolute bottom-10 left-2 z-10 rounded bg-black/75 px-2 py-1 text-[11px] font-semibold text-white">{texto}</p>
  )
}
