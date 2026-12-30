'use client'

// MENU QUE FLUTUA POR CIMA DE TUDO (06/12/2026, relatorio de teste BUG-29 e
// BUG-42). Os menus "Baixar" e "Enviar" do visualizador ficavam DENTRO da
// tela do visualizador (camada 50) e o quadro "Curadoria da imagem" e
// desenhado fora dela, por cima de tudo (camada 250): o menu abria atras do
// quadro e so uma tirinha aparecia. Aqui o menu vai para o fim da pagina
// (portal), preso ao botao que o abriu, numa camada acima dos quadros.
//
// 07/12/2026 (reconferencia de 06/12, itens C-4 e B-11):
// - EM TELA CHEIA o navegador so mostra o elemento que esta em tela cheia e
//   o que esta DENTRO dele. Pendurado no fim da pagina, o menu abria e nao
//   aparecia - e o visualizador abre em tela cheia. Agora, em tela cheia, o
//   menu e pendurado dentro desse elemento (a mesma regra do quadro
//   "Curadoria da imagem"), e muda de lugar se a tela cheia entrar ou sair
//   com ele aberto;
// - ESC fecha SO o menu (com `aoFechar`). A tecla e pega antes de chegar a
//   pagina, senao o visualizador e a galeria, que tambem fecham com Esc,
//   fechavam junto. O foco volta ao botao que abriu o menu.
//
// 30/12/2026 (RDX-201): o menu nao passa do fim da tela. Em celular deitado, faltava
// altura e as opcoes de baixo sumiam. Se nao couber no lado pedido, ele sobe (ou desce)
// ate caber; se for mais alto que a tela, rola por dentro.
import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const FOLGA = 8 // entre o menu e o botao, e entre o menu e a borda da tela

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
  aoFechar,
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
  /** Esc fecha o menu (e so ele): chamado no lugar de a tecla seguir para a pagina */
  aoFechar?: () => void
  children: ReactNode
}) {
  const [pos, setPos] = useState<Posicao | null>(null)
  const [alvo, setAlvo] = useState<HTMLElement | null>(null)
  const [menu, setMenu] = useState<HTMLDivElement | null>(null)
  const guardarMenu = useCallback((el: HTMLDivElement | null) => {
    setMenu(el)
    if (menuRef) menuRef.current = el
  }, [menuRef])

  // onde pendurar: dentro do elemento em tela cheia, se houver; senao no fim da pagina
  useLayoutEffect(() => {
    function escolher() {
      setAlvo((document.fullscreenElement as HTMLElement | null) ?? document.body)
    }
    escolher()
    document.addEventListener('fullscreenchange', escolher)
    return () => document.removeEventListener('fullscreenchange', escolher)
  }, [])

  useEffect(() => {
    if (!aoFechar) return
    const fechar = aoFechar
    function aoTeclar(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation() // o Esc e do menu: nao fecha tambem o que esta por baixo
      fechar()
      ancora.current?.querySelector<HTMLElement>('button')?.focus()
    }
    // na "descida" da tecla (capture): antes de quem escuta a pagina ou a janela
    document.addEventListener('keydown', aoTeclar, true)
    return () => document.removeEventListener('keydown', aoTeclar, true)
  }, [aoFechar, ancora])

  useLayoutEffect(() => {
    function medir() {
      const r = ancora.current?.getBoundingClientRect()
      if (!r) return
      // o quanto o menu pode se afastar de uma borda da tela sem sair pela outra
      const caber = (afastado: number, tela: number, tamanho = 0) => Math.max(FOLGA, Math.min(afastado, tela - tamanho - FOLGA))
      const right = caber(window.innerWidth - r.right, window.innerWidth, menu?.offsetWidth)
      const longe = caber((paraBaixo ? r.bottom : window.innerHeight - r.top) + FOLGA, window.innerHeight, menu?.offsetHeight)
      setPos((atual) => {
        const antes = paraBaixo ? atual?.top : atual?.bottom
        if (atual && atual.right === right && antes === longe) return atual
        return paraBaixo ? { right, top: longe } : { right, bottom: longe }
      })
    }
    medir()
    // o conteudo muda de tamanho com o menu aberto (lista de pessoas, aviso de erro)
    const observador = menu ? new ResizeObserver(medir) : null
    if (menu) observador?.observe(menu)
    window.addEventListener('resize', medir)
    window.addEventListener('scroll', medir, true)
    return () => {
      observador?.disconnect()
      window.removeEventListener('resize', medir)
      window.removeEventListener('scroll', medir, true)
    }
  }, [ancora, paraBaixo, menu])

  if (!pos || !alvo) return null
  return createPortal(
    <div
      ref={guardarMenu}
      role={role}
      aria-label={ariaLabel}
      style={{ position: 'fixed', right: pos.right, top: pos.top, bottom: pos.bottom }}
      className={`z-[300] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-base-border bg-base-surface text-left shadow-2xl ${className}`}
    >
      {children}
    </div>,
    alvo,
  )
}
