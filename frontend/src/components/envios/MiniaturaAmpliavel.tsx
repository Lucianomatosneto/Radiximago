'use client'

// MINIATURA COM PREVIA AO PASSAR O MOUSE (18/12/2026)
// No envio, as imagens sao arquivos LOCAIS (ainda nao enviados), entao a previa
// vem da propria URL da miniatura (object URL) - nao do servidor. Ao passar o
// mouse, mostra a imagem INTEIRA ampliada (object-contain) numa caixa flutuante
// (portal no body, para nenhum pai cortar) perto da miniatura. Serve para o
// usuario conferir a imagem toda antes de enviar.

import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

const LADO_PREVIA = 340 // px da caixa flutuante

export default function MiniaturaAmpliavel({
  src,
  alt,
  aoRemover,
  rotuloRemover,
  moldura = true,
}: {
  src: string
  alt: string
  aoRemover?: () => void
  rotuloRemover?: string
  /** desenha borda/cantos (padrao). Use false quando o pai ja faz a moldura. */
  moldura?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [previa, setPrevia] = useState<{ left: number; top: number } | null>(null)

  function mostrar() {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    let left = r.left + r.width / 2 - LADO_PREVIA / 2
    left = Math.max(8, Math.min(left, window.innerWidth - LADO_PREVIA - 8))
    let top = r.top - LADO_PREVIA - 8
    if (top < 8) top = r.bottom + 8 // nao cabe em cima: mostra embaixo
    setPrevia({ left, top })
  }

  return (
    <div
      ref={ref}
      className={`relative h-full w-full overflow-hidden bg-black ${moldura ? 'rounded-lg border border-base-border' : ''}`}
      onMouseEnter={mostrar}
      onMouseLeave={() => setPrevia(null)}
      data-teste="miniatura-ampliavel"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="h-full w-full object-cover" />
      {aoRemover && (
        <button
          type="button"
          onClick={aoRemover}
          aria-label={rotuloRemover}
          className="absolute right-1 top-1 z-10 rounded-full bg-black/60 p-1 text-white hover:bg-black/80"
          data-teste="remover-foto"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      )}
      {previa &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ left: previa.left, top: previa.top, width: LADO_PREVIA, height: LADO_PREVIA }}
            className="pointer-events-none fixed z-[100] rounded-xl border border-brand/60 bg-black p-1 shadow-2xl"
            data-teste="previa-ampliada"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="h-full w-full object-contain" />
          </div>,
          document.body
        )}
    </div>
  )
}
