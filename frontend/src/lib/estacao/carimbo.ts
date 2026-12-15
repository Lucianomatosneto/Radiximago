/**
 * CARIMBOS DO RODAPÉ DA EXPORTAÇÃO (metrologia M2, 06/12/2026).
 *
 * Centraliza o desenho usado pela foto (PNG) e pelo vídeo da Estação, para que
 * os dois formatos levem a mesma informação: a marca d'água de uso educacional
 * (canto inferior direito) e a ESCALA do exame (canto inferior esquerdo).
 * O texto da escala vem de escala_texto.textoDeEscalaExport.
 */

interface Ctx2d {
  font: string
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  fillStyle: string | CanvasGradient | CanvasPattern
  fillText(texto: string, x: number, y: number): void
}

/** Desenha a marca d'água (direita) e a escala (esquerda) no rodapé. */
export function desenharCarimbos(ctx: Ctx2d, largura: number, altura: number, escala: string, marca: string): void {
  const t = Math.max(12, Math.round(altura / 40))
  ctx.font = `600 ${t}px system-ui, sans-serif`
  ctx.textBaseline = 'bottom'
  const linha = (texto: string, x: number, y: number, alinhar: CanvasTextAlign) => {
    ctx.textAlign = alinhar
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillText(texto, x + 1, y + 1)
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.fillText(texto, x, y)
  }
  linha(marca, largura - t * 0.6, altura - t * 0.5, 'right')
  // a escala vai uma linha ACIMA da marca (07/12/2026): o texto ficou mais
  // longo (voxel inteiro + aviso) e, numa foto estreita, cruzaria a marca
  linha(escala, t * 0.6, altura - t * 1.8, 'left')
}
