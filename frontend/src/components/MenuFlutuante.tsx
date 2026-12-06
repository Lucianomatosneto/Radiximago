'use client'

// MENU QUE FLUTUA POR CIMA DE TUDO (06/12/2026, relatorio de teste BUG-29 e
// BUG-42). Os menus "Baixar" e "Enviar" do visualizador ficavam DENTRO da
// tela do visualizador (camada 50) e o quadro "Curadoria da imagem" e
// desenhado fora dela, por cima de tudo (camada 250): o menu abria atras do
// quadro e so uma tirinha aparecia. Aqui o menu vai para o fim da pagina
// (portal), preso ao botao que o abriu, numa camada acima dos quadros.
import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

interface Posicao {
  right: number
  top?: number
  bottom?: number
}

export default function MenuFlutuante({
  ancora,
  paraBaixo = false,
  menuRef,
  role,
  ariaLabel,
  className = 'w-72 p-2',
  children,
}: {
  /** o elemento do botao: o menu fica alinhado a direita dele */
  ancora: RefObject<HTMLElement | null>
  paraBaixo?: boolean
  /** para o "clique fora fecha" saber que o clique foi dentro do menu */
  menuRef?: RefObject<HTMLDivElement | null>
  role?: string
  ariaLabel?: string
  /** tamanho e espacamento (padrao: w-72 p-2) */
  className?: string
  children: ReactNode
}) {
  const [pos, setPos] = useState<Posicao | null>(null)

  useLayoutEffect(() => {
    function medir() {
      const r = ancora.current?.getBoundingClientRect()
      if (!r) return
      const right = Math.max(8, window.innerWidth - r.right)
      setPos(paraBaixo ? { right, top: r.bottom + 8 } : { right, bottom: window.innerHeight - r.top + 8 })
    }
    medir()
    window.addEventListener('resize', medir)
    window.addEventListener('scroll', medir, true)
    return () => {
      window.removeEventListener('resize', medir)
      window.removeEventListener('scroll', medir, true)
    }
  }, [ancora, paraBaixo])

  if (!pos || typeof document === 'undefined') return null
  return createPortal(
    <div
      ref={menuRef}
      role={role}
      aria-label={ariaLabel}
      style={{ position: 'fixed', right: pos.right, top: pos.top, bottom: pos.bottom }}
      className={`z-[300] max-w-[calc(100vw-1rem)] rounded-xl border border-base-border bg-base-surface text-left shadow-2xl ${className}`}
    >
      {children}
    </div>,
    document.body,
  )
}
