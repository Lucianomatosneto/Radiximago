/**
 * RDX-321: "Voltar para pesquisa", nos Detalhes da imagem, devolve a pesquisa como ela estava: filtros,
 * imagens selecionadas e o lugar na lista. Pela URL iam so os filtros, e a pesquisa sem nenhum voltava vazia.
 * Fica na memoria da pagina: recarregar ou sair da conta apaga. As imagens sao pedidas de novo ao servidor.
 */
export interface PesquisaGuardada<F> {
  filtros: F
  selecionados: number[]
  /** a imagem que foi aberta */
  aberta: number
}

let guardada: PesquisaGuardada<unknown> | null = null
let pedida = false

export function guardarPesquisa<F>(pesquisa: PesquisaGuardada<F>) {
  guardada = pesquisa
  pedida = false
}

/** o botao "Voltar para pesquisa": quem chega a Pesquisa por outro caminho comeca do zero */
export function pedirVoltaDaPesquisa() {
  pedida = guardada !== null
}

export const haVoltaDaPesquisa = () => pedida

/** a pesquisa a devolver, uma vez so */
export function tomarPesquisa<F>(): PesquisaGuardada<F> | null {
  const volta = pedida ? (guardada as PesquisaGuardada<F>) : null
  guardada = null
  pedida = false
  return volta
}
