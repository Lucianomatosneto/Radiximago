'use client'

/**
 * A estrutura pintada nas outras vistas, vista no corte aberto (RDX-112). O servidor manda
 * uma imagem preenchida; no modo Contorno ela tambem tem de mostrar so a borda.
 * `tirados` (RDX-107): o que foi apagado ou desfeito neste corte depois que o servidor fez a
 * imagem. Sai na hora; sem isto, o traco continuava aparecendo ate a imagem nova chegar.
 */
import { useEffect, useRef } from 'react'
import { soABorda } from '../../lib/pinturaAlgoritmos'

export interface Tirados { mascara: Uint8Array; largura: number; altura: number }

export default function SecaoPintada({ url, contorno, nitida, chave, tirados }: { url: string; contorno: boolean; nitida: boolean; chave?: string; tirados?: Tirados }) {
  const tela = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!contorno && !tirados) return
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
      if (tirados) for (let y = 0; y < c.height; y++) {
        // a imagem pode ter outro tamanho que a mascara
        const linha = Math.floor((y * tirados.altura) / c.height) * tirados.largura
        for (let x = 0; x < c.width; x++) if (tirados.mascara[linha + Math.floor((x * tirados.largura) / c.width)]) pontos.data[(y * c.width + x) * 4 + 3] = 0
      }
      if (contorno) soABorda(pontos.data, c.width, c.height)
      ctx.putImageData(pontos, 0, 0)
    }
    img.src = url
    return () => { vale = false }
  }, [url, contorno, tirados])
  const classe = 'pointer-events-none absolute inset-0 h-full w-full select-none'
  if (contorno || tirados) return <span aria-hidden="true"><canvas ref={tela} data-secao={chave} data-secao-contorno={contorno || undefined} data-secao-tirados={tirados ? true : undefined} className={classe} style={{ imageRendering: nitida ? 'pixelated' : 'auto' }} /></span>
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" aria-hidden="true" data-secao={chave} className={classe} draggable={false} />
}
