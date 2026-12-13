// FILME DE IMPRESSÃO (Grupo E, Fase 3): monta as imagens escolhidas numa grade
// colunas x linhas sobre um fundo preto e devolve um PNG. É usado para salvar o
// filme como IMAGEM em Minhas imagens. Fica isolado aqui (usa o canvas da tela)
// para poder ser testado com um canvas falso.

export async function comporFilmePng(
  imagens: HTMLImageElement[],
  colunas: number,
  linhas: number,
  celula = 480,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = colunas * celula
  canvas.height = linhas * celula
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Este navegador não conseguiu montar a imagem do filme.')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const quadros = colunas * linhas
  for (let i = 0; i < Math.min(imagens.length, quadros); i++) {
    const img = imagens[i]
    // tamanho real da imagem; se o navegador ainda não souber, usa a célula
    const lw = img.naturalWidth || img.width || celula
    const lh = img.naturalHeight || img.height || celula
    const escala = Math.min(celula / lw, celula / lh) || 1
    const w = lw * escala
    const h = lh * escala
    // centraliza a imagem na sua célula (mantém a proporção, como "object-contain")
    const cx = (i % colunas) * celula + (celula - w) / 2
    const cy = Math.floor(i / colunas) * celula + (celula - h) / 2
    ctx.drawImage(img, cx, cy, w, h)
  }
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Não foi possível gerar a imagem do filme.'))), 'image/png')
  })
}
