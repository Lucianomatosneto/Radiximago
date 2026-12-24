/**
 * NOVA TELA DA ESTACAO (RDX-038): os recursos do painel em 6 modos, na ordem do
 * trabalho, atras da chave `workstation_v2`, desligada por padrao. A chave vale
 * neste navegador e so muda a arrumacao: o exame aberto continua o mesmo.
 */
export const MODOS = ['ver', 'medir', 'reconstruir', 'segmentar', 'planejar', 'ensinar'] as const
export type Modo = (typeof MODOS)[number]

export type ChaveGrupo =
  | 'protocolos' | 'serie' | 'janela' | 'corte' | 'obliquo' | 'tresD' | 'medidas' | 'gerar'
  | 'panoramica' | 'pasta' | 'momentos' | 'aula' | 'video' | 'planejamento' | 'estruturas' | 'ficha'

/** o que cada modo reune; o primeiro abre junto com o modo. A ficha fica fora: tem botao proprio */
export const GRUPOS_DO_MODO: Record<Modo, readonly ChaveGrupo[]> = {
  ver: ['protocolos', 'serie', 'janela', 'corte', 'obliquo', 'tresD'],
  medir: ['medidas'],
  reconstruir: ['gerar', 'panoramica', 'pasta'],
  segmentar: ['estruturas'],
  planejar: ['planejamento'],
  ensinar: ['aula', 'momentos', 'video'],
}

export const modoDoGrupo = (grupo: ChaveGrupo): Modo | null => MODOS.find((m) => GRUPOS_DO_MODO[m].includes(grupo)) ?? null

export const CHAVE_NOVA_TELA = 'workstation_v2'

export function lerNovaTela(): boolean {
  try {
    return window.localStorage.getItem(CHAVE_NOVA_TELA) === '1'
  } catch {
    return false
  }
}

export function gravarNovaTela(ligada: boolean) {
  try {
    if (ligada) window.localStorage.setItem(CHAVE_NOVA_TELA, '1')
    else window.localStorage.removeItem(CHAVE_NOVA_TELA)
  } catch {
    // navegador sem armazenamento: a escolha vale so ate fechar a pagina
  }
}
