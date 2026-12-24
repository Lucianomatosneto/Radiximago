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
    ondePendurar().append(el) // ja na pagina: o foco automatico da janela precisa disso
    return el
  })
  useEffect(() => {
    if (!lugar) return
    const mudar = () => { if (lugar.parentElement !== ondePendurar()) ondePendurar().append(lugar) }
    mudar()
    document.addEventListener('fullscreenchange', mudar)
    return () => { document.removeEventListener('fullscreenchange', mudar); lugar.remove() }
  }, [lugar])
  return lugar
}
