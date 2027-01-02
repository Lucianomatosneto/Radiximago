'use client'

import { useEffect, useRef, useState } from 'react'
import { baixarJa, baixarMiniatura } from '../lib/filaDeMiniaturas'
import { useApareceu } from '../lib/useApareceu'
import type { MiniaturasGuardadas } from '../lib/miniaturasGuardadas'

// Mesma logica da MiniaturaImagem (fetch com token + blob URL, pois a rota
// e protegida), mas para imagens AINDA sem ficha aprovada - usa
// /curation/{orthancReferenceId}/preview em vez de /search/{curationId}/preview.
// Usada na fila lateral da tela de Curadoria.
//
// A fila pode ter dezenas de itens montados ao mesmo tempo numa lista com
// scroll, e o /preview do Orthanc devolve a imagem em resolucao completa
// (varios MB cada) - buscar todas de uma vez satura as conexoes do
// navegador e atrasa outras chamadas (ex.: abrir uma imagem). Por isso o
// fetch so dispara quando a miniatura entra na area visivel (lazy load via
// IntersectionObserver), igual ao lazy-loading nativo de <img loading="lazy">.
//
// `habilitado` (default true, entao nenhum outro uso deste componente e
// afetado) e um segundo portao, alem da visibilidade: na Curadoria, a
// fileira horizontal de miniaturas passa `habilitado={false}` ate a
// imagem principal + painel de marcacao da primeira ficha estarem
// prontos - sem isso, dezenas de miniaturas entram visiveis de uma vez
// (a fileira inteira cabe na tela) e disparam seus fetches (cada um de
// varios MB) exatamente na janela em que as chamadas CRITICAS (criar a
// ficha, buscar viewer-url, buscar a ficha completa) tambem estao
// disputando as mesmas poucas conexoes simultaneas do navegador, atrasando
// a imagem principal. A fila das miniaturas (lib/filaDeMiniaturas.ts) reforça
// isso: poucas por vez, e nenhuma nova enquanto uma imagem abre (RDX-380).
export default function MiniaturaFila({
  orthancReferenceId,
  alt,
  className,
  habilitado = true,
  caminho,
  tamanho = 'original',
  guardadas,
  naHora = false,
}: {
  orthancReferenceId: number
  alt: string
  className?: string
  habilitado?: boolean
  /** outro endereco da API para a miniatura (ex.: /envios/{id}/preview) */
  caminho?: string
  /** versao reduzida e leve, para grades em que a imagem so serve para escolher (como na MiniaturaImagem) */
  tamanho?: 'original' | 'miniatura' | 'ampliada'
  /** as ja baixadas nesta visita: a que volta a tela nao e pedida de novo (RDX-316) */
  guardadas?: MiniaturasGuardadas
  /** a pessoa pediu para ver esta (lupa): nao espera na fila das miniaturas */
  naHora?: boolean
}) {
  const endereco = `${caminho ?? `/curation/${orthancReferenceId}/preview`}${tamanho === 'original' ? '' : `?tamanho=${tamanho}`}`
  const [src, setSrc] = useState(() => guardadas?.get(endereco) ?? '')
  const [erro, setErro] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const visivel = useApareceu(containerRef)

  useEffect(() => {
    const jaBaixada = guardadas?.get(endereco)
    if (jaBaixada) {
      setSrc(jaBaixada)
      return
    }
    if (!visivel || !habilitado) return

    let urlObjeto = ''
    let cancelado = false
    // saiu da tela: o download para, senao a lista do grupo novo espera pelas imagens do antigo (RDX-303)
    const download = new AbortController()

    async function carregar() {
      try {
        const blob = await (naHora ? baixarJa : baixarMiniatura)(`${process.env.NEXT_PUBLIC_API_URL}${endereco}`, download.signal)
        if (!blob) {
          if (!cancelado) setErro(true)
          return
        }
        if (cancelado) return
        const url = URL.createObjectURL(blob)
        if (guardadas) guardadas.set(endereco, url) // quem solta e a pagina, ao fechar
        else urlObjeto = url
        setSrc(url)
      } catch {
        if (!cancelado) setErro(true)
      }
    }

    void carregar()
    return () => {
      cancelado = true
      download.abort()
      if (urlObjeto) URL.revokeObjectURL(urlObjeto)
    }
  }, [visivel, habilitado, endereco, guardadas, naHora])

  return (
    <div ref={containerRef} className={className}>
      {src && !erro && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      )}
      {!src && !erro && <div className="h-full w-full animate-pulse bg-base-surface2" />}
    </div>
  )
}
