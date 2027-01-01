/**
 * RDX-321 e RDX-340: "Voltar para pesquisa", nos Detalhes da imagem, devolve a pesquisa como ela estava: filtros,
 * imagens selecionadas e o lugar na lista. Pela URL iam so os filtros, e a pesquisa sem nenhum voltava vazia.
 * Vale tambem para o "Voltar" do topo e para o voltar do navegador.
 * Fica na memoria da pagina: recarregar ou trocar de conta (esquecerSessao) apaga. As imagens sao pedidas de novo ao servidor.
 */
export interface PesquisaGuardada<F> {
  filtros: F
  selecionados: number[]
  /** a ultima imagem vista nos Detalhes */
  aberta: number
}

let guardada: PesquisaGuardada<unknown> | null = null
let pedida = false

export function guardarPesquisa<F>(pesquisa: PesquisaGuardada<F>) {
  guardada = pesquisa
  pedida = false
}

/** os Detalhes mostram esta: e nela que a lista para, na volta */
export function anotarVista(curationId: number) {
  if (guardada) guardada = { ...guardada, aberta: curationId }
}

/** a selecao mudou depois da volta: a proxima devolve a de agora, e nao a antiga */
export function anotarSelecao(selecionados: number[]) {
  if (guardada) guardada = { ...guardada, selecionados }
}

/** o botao "Voltar para pesquisa": quem chega a Pesquisa por outro caminho comeca do zero */
export function pedirVoltaDaPesquisa(ultimaVista: number) {
  anotarVista(ultimaVista)
  pedida = guardada !== null
}

// O voltar do navegador (e o "Voltar" do topo, que o usa): o aviso chega antes de a tela da Pesquisa
// abrir, ja com o endereco dela. Pelo menu nao ha este aviso, e a Pesquisa comeca do zero
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { pedida = guardada !== null && window.location.pathname === '/pesquisa' })

/** a pesquisa de uma pessoa nao passa para a que entra depois, na mesma aba */
export function esquecerPesquisa() {
  guardada = null
  pedida = false
}

export const haVoltaDaPesquisa = () => pedida

/** a pesquisa a devolver. Continua guardada, para quem avanca e volta de novo, ate a pessoa pesquisar outra coisa */
export function tomarPesquisa<F>(): PesquisaGuardada<F> | null {
  const volta = pedida ? (guardada as PesquisaGuardada<F>) : null
  if (!volta) esquecerPesquisa()
  pedida = false
  return volta
}
