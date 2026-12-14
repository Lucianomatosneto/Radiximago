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
