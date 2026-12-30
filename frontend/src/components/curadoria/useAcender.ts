import { useEffect, useRef, type MouseEvent } from 'react'

const DUPLO_CLIQUE_MS = 400

/**
 * Quem clica duas vezes nao escolhe outra opcao sem querer: o primeiro clique acende o item, ou leva o destaque ao
 * seguinte, e os itens mudam de tamanho. O segundo, no mesmo lugar, cairia em outra opcao, ate de outro item (RDX-283).
 */
export function useCliqueDuplo(etapaAtiva: string) {
  const mudouEm = useRef(-Infinity)
  const anterior = useRef(etapaAtiva)
  useEffect(() => {
    if (anterior.current !== etapaAtiva) mudouEm.current = performance.now()
    anterior.current = etapaAtiva
  }, [etapaAtiva])
  return (e: MouseEvent) => {
    if (e.detail > 1 && performance.now() - mudouEm.current < DUPLO_CLIQUE_MS) {
      e.preventDefault()
      e.stopPropagation()
    }
  }
}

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
