'use client'

import { useEffect, useRef, useState } from 'react'
import CamadaMarcacoes from './CamadaMarcacoes'
import type { Marcacao } from '../../lib/marcacoes'

// Substitui o visualizador principal (iframe do OHIF ou miniatura simples)
// pela mesma imagem estatica de preview, com as marcacoes do curador
// desenhadas por cima. O wrapper usa h-full w-full - a MESMA caixa que o
// iframe ocupava - pra nao mudar tamanho/posicao na tela ao ligar/desligar
// a marcacao. O overlay SVG e posicionado (via getBoundingClientRect) pra
// bater exatamente com o retangulo REAL da imagem ja renderizada, nao com
// o wrapper inteiro - a imagem fica centralizada dentro dele e pode sobrar
// espaco nas bordas quando a proporcao dela e diferente da area do
// visualizador, e desenhar sobre o wrapper inteiro cairia fora do lugar
// certo nesse caso. Com o SVG do tamanho exato da imagem e viewBox 0 0 1 1,
// os valores relativos (0-1) das marcacoes mapeiam direto, sem conta extra.
export default function ImagemPrincipalMarcada({
  curationId,
  alt,
  marcacoes,
  srcPreCarregado,
}: {
  curationId: number
  alt: string
  marcacoes: Marcacao[]
  // Blob URL ja baixado antecipadamente (enquanto o visualizador
  // principal ainda mostrava o OHIF/miniatura) - evita esperar o
  // download da imagem (varios MB) so no instante em que o usuario liga
  // "Mostrar marcação". Se ainda nao chegou, o componente busca por
  // conta propria (mesmo comportamento de antes).
  srcPreCarregado?: string
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [src, setSrc] = useState('')
  const [caixa, setCaixa] = useState<{ left: number; top: number; width: number; height: number } | null>(null)

  useEffect(() => {
    if (srcPreCarregado) {
      setCaixa(null)
      setSrc(srcPreCarregado)
      return
    }

    let urlObjeto = ''
    let cancelado = false

    async function carregar() {
      try {
        const resposta = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/search/${curationId}/preview`, {
          credentials: 'include',
        })
        if (!resposta.ok) return
        const blob = await resposta.blob()
        urlObjeto = URL.createObjectURL(blob)
        if (!cancelado) setSrc(urlObjeto)
      } catch {
        // sem preview disponivel, a marcacao simplesmente nao aparece
      }
    }

    setCaixa(null)
    void carregar()
    return () => {
      cancelado = true
      if (urlObjeto) URL.revokeObjectURL(urlObjeto)
    }
  }, [curationId, srcPreCarregado])

  function medir() {
    const img = imgRef.current
    const wrapper = wrapperRef.current
    if (!img || !wrapper) return
    const imgRect = img.getBoundingClientRect()
    const wrapperRect = wrapper.getBoundingClientRect()
    setCaixa({
      left: imgRect.left - wrapperRect.left,
      top: imgRect.top - wrapperRect.top,
      width: imgRect.width,
      height: imgRect.height,
    })
  }

  // BUG-27 (relatorio de 06/12/2026): mede de novo sempre que a CAIXA muda
  // de tamanho, nao so a janela. Ao trocar "1 imagem" por "2 lado a lado"
  // (ou abrir/fechar o painel), o quadro encolhe sem a janela mudar; com a
  // medida antiga, a marcacao ficava na faixa preta, fora da estrutura.
  useEffect(() => {
    medir()
    window.addEventListener('resize', medir)
    let vigia: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      vigia = new ResizeObserver(() => medir())
      if (wrapperRef.current) vigia.observe(wrapperRef.current)
      if (imgRef.current) vigia.observe(imgRef.current)
    }
    return () => {
      window.removeEventListener('resize', medir)
      vigia?.disconnect()
    }
  }, [src])

  return (
    <div ref={wrapperRef} className="relative flex h-full w-full items-center justify-center">
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          onLoad={medir}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
      )}
      {caixa && (
        <div className="absolute" style={{ left: caixa.left, top: caixa.top, width: caixa.width, height: caixa.height }}>
          <CamadaMarcacoes marcacoes={marcacoes} />
        </div>
      )}
    </div>
  )
}
