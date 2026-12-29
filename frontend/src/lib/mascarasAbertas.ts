/**
 * AS PINTURAS DA LISTA, JA ABERTAS (RDX-231). A lista do exame traz a mascara de cada corte como texto; transformar
 * em imagem leva tempo e acontece depois. Com as do plano abertas de antemao, a tinta do corte seguinte, ou de um
 * salto, e desenhada junto com a imagem. Aberta, cada uma continua comprimida: quem cuida dos pontos e o navegador.
 */
export interface MascarasAbertas {
  abrir: (mascara: string) => HTMLImageElement
  /** ja da para desenhar? A que ainda abre, ou nao abriu, nao conta como tinta a vista */
  aberta: (mascara: string) => boolean
  /** abre todas aos poucos, sem prender a tela. Devolve como parar */
  adiantar: (mascaras: string[]) => () => void
}
/** mais que o limite de cortes pintados por exame (1800) */
const MAX_ABERTAS = 2000
const POR_VEZ = 40

export function criarMascarasAbertas(): MascarasAbertas {
  const abertas = new Map<string, HTMLImageElement>()
  const abrir = (mascara: string) => {
    const ja = abertas.get(mascara)
    if (ja) return ja
    const img = new Image()
    img.src = mascara
    if (abertas.size >= MAX_ABERTAS) abertas.delete(abertas.keys().next().value!) // a mais antiga
    abertas.set(mascara, img)
    return img
  }
  return {
    abrir,
    aberta: (mascara) => !!abertas.get(mascara)?.naturalWidth,
    adiantar(mascaras) {
      const faltam = mascaras.filter((m) => !abertas.has(m)).slice(0, MAX_ABERTAS)
      let hora: ReturnType<typeof setTimeout> | undefined
      const seguir = () => {
        faltam.splice(0, POR_VEZ).forEach(abrir)
        hora = faltam.length > 0 ? setTimeout(seguir, 30) : undefined
      }
      if (faltam.length > 0) hora = setTimeout(seguir, 0)
      return () => clearTimeout(hora)
    },
  }
}
