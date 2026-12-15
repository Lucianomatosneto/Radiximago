'use client'

/**
 * DESENHO 2D (14/12/2026) - monta uma Marcacao a partir de DOIS pontos
 * (inicio e fim) em coordenadas RELATIVAS (0-1) da imagem. Usado pela camada
 * de desenho do visor nativo: o mouse dá os dois cantos (ou a cauda/ponta da
 * seta), aqui viram a forma do Radix.
 *
 * Parte PURA (sem React/DOM): fácil de testar. A conversão tela→imagem fica
 * no visor (telaParaImagem); aqui só montamos a forma.
 */
import { gerarIdMarcacao, type Marcacao, type TipoMarcacao } from '../marcacoes'

const limitar01 = (v: number) => Math.max(0, Math.min(1, v))

/** tamanho mínimo (relativo) para valer como marcação - evita cliques sem arrasto */
export const TAMANHO_MINIMO = 0.01

/**
 * Monta a Marcacao da forma escolhida a partir de inicio e fim (relativos,
 * 0-1). Devolve null se o arrasto foi pequeno demais (clique acidental).
 */
export function construirMarcacao(
  forma: TipoMarcacao,
  inicio: [number, number],
  fim: [number, number],
): Marcacao | null {
  const ix = limitar01(inicio[0])
  const iy = limitar01(inicio[1])
  const fx = limitar01(fim[0])
  const fy = limitar01(fim[1])
  if (forma === 'seta') {
    if (Math.hypot(fx - ix, fy - iy) < TAMANHO_MINIMO) return null
    return { id: gerarIdMarcacao(), tipo: 'seta', x1: ix, y1: iy, x2: fx, y2: fy }
  }
  const x = Math.min(ix, fx)
  const y = Math.min(iy, fy)
  const largura = Math.abs(fx - ix)
  const altura = Math.abs(fy - iy)
  if (largura < TAMANHO_MINIMO && altura < TAMANHO_MINIMO) return null
  return { id: gerarIdMarcacao(), tipo: forma, x, y, largura, altura }
}
