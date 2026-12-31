/** Leva o item ao meio do painel que rola (data-painel-rolagem), sem mexer na pagina: no
 *  celular, o scrollIntoView puxava a pagina inteira e tirava a imagem da vista (RDX-266). */
export function rolarNoPainel(el: HTMLElement | null) {
  const painel = el?.closest<HTMLElement>('[data-painel-rolagem]')
  if (!el || !painel) return
  const [r, p] = [el.getBoundingClientRect(), painel.getBoundingClientRect()]
  // item mais alto que o painel: mostra o comeco dele
  const folga = Math.max(0, (p.height - r.height) / 2)
  painel.scrollTo?.({ top: painel.scrollTop + r.top - p.top - folga, behavior: 'smooth' })
}
