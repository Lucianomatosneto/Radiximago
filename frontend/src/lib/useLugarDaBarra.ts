import { useEffect } from 'react'

/**
 * Guarda o lugar da barra de rolagem da pagina enquanto ha uma grade de imagens (RDX-368). O lado do cartao
 * depende da largura, e a barra tira 15 pontos dela: a barra vinha, os cartoes encolhiam, a barra sumia, eles
 * cresciam... e o clique caia na imagem vizinha. As regras, e a excecao para o que cobre a tela, no globals.css.
 */
export function useLugarDaBarra(comGrade: boolean) {
  useEffect(() => {
    if (!comGrade) return
    const raiz = document.documentElement
    raiz.setAttribute('data-lugar-da-barra', '')
    return () => raiz.removeAttribute('data-lugar-da-barra')
  }, [comGrade])
}
