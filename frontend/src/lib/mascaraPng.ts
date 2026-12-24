import type { Mascara } from './pinturaAlgoritmos'

/** PNG da mascara -> um valor (0/1) por pixel, no tamanho pedido; null se a imagem nao abrir */
export const decodificarOuNulo = (mascara: string, largura: number, altura: number) =>
  new Promise<Mascara | null>((ok) => {
    const m = new Uint8Array(largura * altura)
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = largura
      c.height = altura
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(img, 0, 0, largura, altura)
      const d = ctx.getImageData(0, 0, largura, altura).data
      for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0
      ok(m)
    }
    img.onerror = () => ok(null)
    img.src = mascara
  })

/** o contrario: branco opaco onde foi pintado, transparente no resto */
export function codificar(mascara: Mascara, largura: number, altura: number): string {
  const c = document.createElement('canvas')
  c.width = largura
  c.height = altura
  // na memoria comum: na da placa de video, ler de volta para gravar pode ter de
  // esperar por ela. Na bancada do GitHub a tela parava de 3 a 6 s aqui; com
  // isto, 0,1 s (RDX-031; nao medido em placa de verdade)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const img = ctx.createImageData(largura, altura)
  for (let i = 0; i < mascara.length; i++) if (mascara[i]) img.data.fill(255, i * 4, i * 4 + 4)
  ctx.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}
