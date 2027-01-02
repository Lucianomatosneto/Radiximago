import { useEffect } from 'react'

/**
 * Guarda o lugar da barra de rolagem da pagina enquanto ha uma grade de imagens (RDX-368). O lado do cartao
 * depende da largura, e a barra tira 15 pontos dela: a barra vinha, os cartoes encolhiam, a barra sumia, eles
 * cresciam... e o clique caia na imagem vizinha. As regras, e a excecao para o que cobre a tela, no globals.css.
 * `semAncora`: so para tela em que nada chega depois acima da grade (senao a lista desce sob o mouse).
 */
export function useLugarDaBarra(comGrade: boolean, semAncora = false) {
  useEffect(() => {
    if (!comGrade) return
    const raiz = document.documentElement
    raiz.setAttribute('data-lugar-da-barra', semAncora ? 'sem-ancora' : '')
    return () => raiz.removeAttribute('data-lugar-da-barra')
  }, [comGrade, semAncora])
}
