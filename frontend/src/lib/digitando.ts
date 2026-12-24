/**
 * A pessoa esta digitando? (RDX-113) So entao os atalhos calam. Controle deslizante,
 * caixa de marcar e cor sao `input`, mas nao recebem texto: calar neles matava o
 * teclado da Pintura depois de mexer no painel.
 */
const SEM_TEXTO = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file', 'image'])

export function digitando(alvo: EventTarget | null): boolean {
  const el = alvo as HTMLElement | null
  if (!el?.tagName) return false
  if (el.tagName === 'INPUT') return !SEM_TEXTO.has((el as HTMLInputElement).type)
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true
}

/** depois de arrastar com o mouse, o controle deslizante devolve as setas (pelo teclado, continua com elas) */
export function devolverSetas(alvo: EventTarget | null) {
  const el = alvo as HTMLInputElement | null
  if (el?.tagName === 'INPUT' && el.type === 'range') el.blur()
}
