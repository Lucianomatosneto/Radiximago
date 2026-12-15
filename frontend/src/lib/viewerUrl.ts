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

// Modalidades "volumetricas" (serie de cortes 3D): tomografia e ressonancia.
// Elas nao sao exames 2D (panoramica/periapical) e sao trabalhadas na Estacao
// (Image Studio 3D), nao no visor nativo 2D. Centralizado aqui para a tela de
// grade e as paginas (pesquisa, minhas imagens, compartilhadas) usarem a mesma
// regra - DRY e Separation of Concerns.
export function ehVolumetrica(item: { tipo_radiografia?: string | null }): boolean {
  return item.tipo_radiografia === 'tomografia' || item.tipo_radiografia === 'ressonancia'
}
