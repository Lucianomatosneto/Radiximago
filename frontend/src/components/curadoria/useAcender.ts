import { useRef } from 'react'

/**
 * Acende o item da ficha com o MESMO clique que escolhe a opcao (RDX-279, teste da v220). Acender aumenta o item: feito
 * ao apertar o botao do mouse, a opcao saia debaixo dele e o clique se perdia. Por isso so acende depois do clique; pelo
 * teclado, quando o foco entra.
 */
export function useAcender(aceso: boolean, acender: () => void) {
  const doMouse = useRef(false)
  return {
    onMouseDown: () => {
      doMouse.current = true // o foco que vem em seguida e deste clique
      setTimeout(() => { doMouse.current = false })
    },
    onFocus: () => { if (!aceso && !doMouse.current) acender() },
    onClick: () => { if (!aceso) acender() },
  }
}
