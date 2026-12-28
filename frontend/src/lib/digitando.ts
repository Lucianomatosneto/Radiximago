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

const aVista = (el: Element) => !el.closest('[hidden]') && (el.checkVisibility?.() ?? true)

/** ha uma janela aberta por cima desta tela? As teclas sao dela, mesmo com o foco ainda atras.
 *  `soModal`: nao conta o painel que deixa usar a tela com ele aberto (a lista de atalhos da Estacao) */
export function janelaPorCima(tela: Element | null, soModal = false): boolean {
  return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some((j) => (soModal ? j.getAttribute('aria-modal') === 'true' : j.getAttribute('aria-modal') !== 'false') && !j.contains(tela) && aVista(j))
}

/** a tela pode continuar montada e escondida (a marcacao recolhida da Curadoria) */
export const telaAVista = (tela: Element | null) => !!tela && aVista(tela)
