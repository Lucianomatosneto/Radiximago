// Utilitario pequeno para ler dados da viewer_url de uma imagem.
// Fica fora dos componentes de visualizacao para poder ser reaproveitado
// sem arrastar o componente inteiro (e sem quebrar testes que simulam esses
// componentes). Separation of Concerns + DRY.

/** StudyInstanceUID dentro do viewer_url (".../viewer?StudyInstanceUIDs=<uid>") */
export function estudoDe(viewerUrl: string | null): string | null {
  if (!viewerUrl) return null
  try {
    return new URL(viewerUrl).searchParams.get('StudyInstanceUIDs')
  } catch {
    return null
  }
}

// "Volume" = exame com VARIOS cortes (tomografia/ressonancia de verdade), que
// e trabalhado na Estacao (Image Studio 3D), nao no visor nativo 2D.
//
// Decide pela CONTAGEM REAL de cortes (`cortes`, que o backend manda a partir
// de contar_cortes). Antes (ate 16/12/2026) decidia pelo ROTULO
// `tipo_radiografia`, e por isso uma tomografia de UM corte so (ex.: um print
// de TC) era tratada como volume - ia para um caminho que mostrava a imagem
// preta e escondia as ferramentas de marcacao (bug do dia 17/12/2026).
//
// `cortes <= 1` (inclusive uma TC de corte unico) e tratado como imagem 2D
// normal: visor nativo e ferramentas de marcacao disponiveis. Quando a
// contagem nao veio (dado antigo, ou endpoint que ainda nao a envia), caimos
// no rotulo - mantem o comportamento anterior sem quebrar nada.
// Centralizado aqui (DRY + Separation of Concerns).
export function ehVolumetrica(item: { cortes?: number | null; tipo_radiografia?: string | null }): boolean {
  if (typeof item.cortes === 'number') return item.cortes > 1
  return item.tipo_radiografia === 'tomografia' || item.tipo_radiografia === 'ressonancia'
}
