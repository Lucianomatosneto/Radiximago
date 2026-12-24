import { useEffect, useState } from 'react'
import { ondePendurar } from './useConfirmacao'

/**
 * Onde abrir uma janela que tem de aparecer tambem em tela cheia (RDX-127).
 * O lugar e sempre o MESMO elemento, que muda de casa quando a pessoa entra na tela cheia
 * ou sai dela. Trocar o destino do portal recriaria a janela: o 3D da estrutura ficava vazio.
 */
export function useLugarDaJanela(): HTMLElement | null {
  const [lugar] = useState(() => {
    if (typeof document === 'undefined') return null
    const el = document.createElement('div')
    el.style.position = 'absolute' // vazia, nao pode virar mais uma linha da grade da Estacao
    ondePendurar().append(el) // ja na pagina: o foco automatico da janela precisa disso
    return el
  })
  useEffect(() => {
    if (!lugar) return
    const mudar = () => {
      if (lugar.parentElement === ondePendurar()) return
      const foco = document.activeElement as HTMLElement | null
      const era = lugar.contains(foco)
      ondePendurar().append(lugar) // mudar de lugar tira o foco, e as setas e o Esc parariam
      if (era) foco?.focus({ preventScroll: true })
    }
    mudar()
    document.addEventListener('fullscreenchange', mudar)
    return () => { document.removeEventListener('fullscreenchange', mudar); lugar.remove() }
  }, [lugar])
  return lugar
}
