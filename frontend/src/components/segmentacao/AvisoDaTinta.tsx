'use client'

import { useEffect, useState } from 'react'

/** ate aqui a espera nao se nota, e um aviso piscando incomodaria mais que ela */
const ESPERA_MS = 300

/** A pintura do corte ainda nao chegou (RDX-209): sem dizer, parecia que ele nao estava pintado. */
export default function AvisoDaTinta({ texto }: { texto: string }) {
  const [demorou, setDemorou] = useState(false)
  useEffect(() => {
    const hora = setTimeout(() => setDemorou(true), ESPERA_MS)
    return () => clearTimeout(hora)
  }, [])
  return demorou && (
    <p role="status" data-carregando-tinta className="pointer-events-none absolute bottom-10 left-2 z-10 rounded bg-black/75 px-2 py-1 text-[11px] font-semibold text-white">{texto}</p>
  )
}
