'use client'

/**
 * A estrutura pintada nas outras vistas, vista no corte aberto (RDX-112). O servidor manda
 * uma imagem preenchida; no modo Contorno ela tambem tem de mostrar so a borda.
 */
import { useEffect, useRef } from 'react'
import { soABorda } from '../../lib/pinturaAlgoritmos'

export default function SecaoPintada({ url, contorno, nitida, chave }: { url: string; contorno: boolean; nitida: boolean; chave?: string }) {
  const tela = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!contorno) return
    let vale = true
    const img = new Image()
    img.onload = () => {
      const c = tela.current
      const ctx = vale && c ? c.getContext('2d', { willReadFrequently: true }) : null
      if (!c || !ctx) return
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      ctx.drawImage(img, 0, 0)
      const pontos = ctx.getImageData(0, 0, c.width, c.height)
      soABorda(pontos.data, c.width, c.height)
      ctx.putImageData(pontos, 0, 0)
    }
    img.src = url
    return () => { vale = false }
  }, [url, contorno])
  const classe = 'pointer-events-none absolute inset-0 h-full w-full select-none'
  if (contorno) return <canvas ref={tela} aria-hidden="true" data-secao={chave} data-secao-contorno className={classe} style={{ imageRendering: nitida ? 'pixelated' : 'auto' }} />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" aria-hidden="true" data-secao={chave} className={classe} draggable={false} />
}
