// O script do OHIF (ohif/app-config.template.js) observa as mudancas da pagina. Esvaziar
// a pagina, no fim do teste, chamava-o de volta com o relogio ja de verdade, e a resposta
// dele, 150 ms depois, as vezes chegava com o ambiente desmontado: "document is not
// defined", que reprova a suite inteira com todos os testes certos (PR 767, 28/12/2026).
const observadores = new Set<MutationObserver>()
const Original = window.MutationObserver

const ComLista = class extends Original {
  constructor(aoMudar: MutationCallback) {
    super(aoMudar)
    observadores.add(this)
  }
}
window.MutationObserver = ComLista
globalThis.MutationObserver = ComLista

/** Primeira linha do afterEach de quem carrega o script: ele para de observar a pagina. */
export function soltarObservadores() {
  observadores.forEach((o) => o.disconnect())
  observadores.clear()
}
