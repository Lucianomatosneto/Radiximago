/**
 * LINHAS DOS PLANOS MAIS FACEIS DE PEGAR (01/12/2026; pedido do Luciano:
 * "mais pratico para manipular as barras").
 *
 * A ferramenta "Linhas" do motor (CrosshairsTool do cornerstone3D) so mostra
 * as bolinhas de girar quando o mouse passa EM CIMA da linha, e a area de
 * clique e de 6 pixels - dificil para quem nunca usou. Aqui uma versao do
 * Radix, com o mesmo nome (o resto da Estacao nao muda):
 *  - as bolinhas de girar ficam SEMPRE visiveis, maiores e preenchidas com a
 *    cor do plano;
 *  - a area de clique fica maior: 16 px nas bolinhas e 10 px nas linhas.
 * O calculo de mover e girar continua o do motor (testado pelo projeto
 * cornerstone3D); so muda o que se ve e o tamanho do alvo.
 */

export const RAIO_BOLINHA = 7 // px
export const ALVO_BOLINHA = 16 // px
export const ALVO_LINHA = 10 // px

type Ponto3 = [number, number, number] | number[]
type Desenho = (helper: unknown, anotacao: string, grupo: string, pontos: number[][], opcoes: Record<string, unknown>) => void

interface Anotacao {
  annotationUID?: string
  data?: { viewportId?: string; handles?: { rotationPoints?: [Ponto3, { id: string }, ...unknown[]][] } }
}

interface Ferramentas {
  CrosshairsTool: new (...a: never[]) => object
  drawing: { drawHandles: Desenho }
  annotation: { state: { getAnnotations: (nome: string, elemento: HTMLDivElement) => Anotacao[] | undefined } }
}

interface ElementoAtivo {
  viewport: { id: string; element: HTMLDivElement; worldToCanvas: (p: Ponto3) => number[] }
}

/** cria a classe "Linhas" do Radix a partir da do motor */
export function criarLinhasRadix(t: Ferramentas) {
  const Base = t.CrosshairsTool as unknown as new (...a: unknown[]) => {
    renderAnnotation: (e: ElementoAtivo, svg: unknown) => unknown
    _pointNearTool: (el: unknown, an: unknown, c: unknown, p: number) => boolean
    getHandleNearImagePoint(el: unknown, an: unknown, c: unknown, p: number): unknown
    getToolName: () => string
    configuration: { getReferenceLineColor?: (id: string) => string }
  }

  class LinhasRadix extends Base {
    static toolName = (t.CrosshairsTool as unknown as { toolName: string }).toolName

    constructor(...args: unknown[]) {
      super(...args)
      const pertoDaLinha = this._pointNearTool
      this._pointNearTool = (el, an, c, p) => pertoDaLinha(el, an, c, Math.max(p ?? 0, ALVO_LINHA))
      const desenhar = this.renderAnnotation
      this.renderAnnotation = (elemento, svg) => {
        const resultado = desenhar(elemento, svg)
        try {
          this.desenharBolinhas(elemento, svg)
        } catch {
          // quadro ainda montando: desenha no proximo quadro
        }
        return resultado
      }
    }

    getHandleNearImagePoint(el: unknown, an: unknown, c: unknown, p: number) {
      return super.getHandleNearImagePoint(el, an, c, Math.max(p ?? 0, ALVO_BOLINHA))
    }

    /** as bolinhas de girar, sempre a vista, na cor da linha */
    desenharBolinhas(elemento: ElementoAtivo, svg: unknown) {
      const { viewport } = elemento
      const anotacoes = t.annotation.state.getAnnotations(this.getToolName(), viewport.element) ?? []
      for (const a of anotacoes) {
        if (a.data?.viewportId && a.data.viewportId !== viewport.id) continue
        const pontos = a.data?.handles?.rotationPoints ?? []
        pontos.forEach(([mundo, outro], i) => {
          const cor = this.configuration.getReferenceLineColor?.(outro.id) ?? 'rgb(200, 200, 200)'
          t.drawing.drawHandles(svg, a.annotationUID ?? 'linhas', `radix-bolinha-${i}`, [viewport.worldToCanvas(mundo)], {
            color: 'rgba(255, 255, 255, 0.95)',
            fill: cor,
            handleRadius: RAIO_BOLINHA,
            opacity: 0.85,
            type: 'circle',
          })
        })
      }
    }
  }
  return LinhasRadix
}
