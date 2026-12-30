import { useRef, type MouseEvent } from 'react'

/** quem clica duas vezes (o costume de antes) nao escolhe outra opcao sem querer */
const DUPLO_CLIQUE_MS = 400

/**
 * Acende o item da ficha com o MESMO clique que escolhe a opcao (RDX-279, teste da v220). Acender aumenta o item: feito
 * ao apertar o botao do mouse, a opcao saia debaixo dele e o clique se perdia. Por isso so acende depois do clique; pelo
 * teclado, quando o foco entra.
 */
export function useAcender(aceso: boolean, acender: () => void) {
  const doMouse = useRef(false)
  const acesoEm = useRef(0)
  return {
    onMouseDown: () => {
      doMouse.current = true // o foco que vem em seguida e deste clique
      setTimeout(() => { doMouse.current = false })
    },
    onFocus: () => { if (!aceso && !doMouse.current) acender() },
    // o item cresceu com o primeiro clique: o segundo, no mesmo lugar, cairia em outra opcao
    onClickCapture: (e: MouseEvent) => {
      if (e.detail > 1 && performance.now() - acesoEm.current < DUPLO_CLIQUE_MS) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    onClick: () => {
      if (aceso) return
      acesoEm.current = performance.now()
      acender()
    },
  }
}
