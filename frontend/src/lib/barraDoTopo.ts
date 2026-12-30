/** Margem para o IntersectionObserver: o que está embaixo da barra do topo já saiu da vista (RDX-147).
 *  A altura vem de `--altura-topo`, em globals.css. */
export function margemDaBarraDoTopo(): string {
  const raiz = getComputedStyle(document.documentElement)
  const rem = parseFloat(raiz.getPropertyValue('--altura-topo')) || 0
  return `-${Math.round(rem * (parseFloat(raiz.fontSize) || 16))}px 0px 0px 0px`
}
