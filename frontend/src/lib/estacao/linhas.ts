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
 *    (menos nos quadros muito estreitos: QUADRO_ESTREITO);
 *  - a area de clique fica maior: 16 px nas bolinhas e 10 px nas linhas;
 *  - cada bolinha tem o SIMBOLO DE GIRAR (seta em arco), para ninguem
 *    precisar adivinhar que ela gira (01/12/2026).
 * O calculo de mover e girar continua o do motor (testado pelo projeto
 * cornerstone3D); so muda o que se ve e o tamanho do alvo.
 */

export const RAIO_BOLINHA = 9 // px
export const ALVO_BOLINHA = 16 // px
export const ALVO_LINHA = 10 // px
/** nas miniaturas do quadro ampliado, a bolinha cobria a letra do lado (RDX-154): la, so com o mouse na linha */
export const QUADRO_ESTREITO = 160 // px

type Ponto3 = [number, number, number] | number[]
type Desenho = (helper: unknown, anotacao: string, grupo: string, pontos: number[][], opcoes: Record<string, unknown>) => void
type DesenhoCaminho = (helper: unknown, anotacao: string, caminho: string, pontos: number[][][], opcoes: Record<string, unknown>) => void

/**
 * Simbolo de girar (seta em arco) centrado em (cx, cy): um arco de ~280 graus
 * e a ponta da seta. Devolve as linhas (listas de pontos) para o SVG.
 */
export function simboloGiro(cx: number, cy: number, r: number): number[][][] {
  const arco: number[][] = []
  const inicio = (40 * Math.PI) / 180
  const fim = (320 * Math.PI) / 180
  for (let k = 0; k <= 14; k++) {
    const a = inicio + ((fim - inicio) * k) / 14
    arco.push([cx + r * Math.cos(a), cy - r * Math.sin(a)])
  }
  // ponta da seta no fim do arco, apontando no sentido do giro
  const [px, py] = arco[arco.length - 1]
  const tx = -Math.sin(fim)
  const ty = -Math.cos(fim)
  const lado = r * 0.75
  const ponta = [
    [px - lado * (tx + ty * 0.8), py - lado * (ty - tx * 0.8)],
    [px, py],
    [px - lado * (tx - ty * 0.8), py - lado * (ty + tx * 0.8)],
  ]
  return [arco, ponta]
}

interface Anotacao {
  annotationUID?: string
  data?: { viewportId?: string; handles?: { rotationPoints?: [Ponto3, { id: string }, ...unknown[]][] } }
}

interface Ferramentas {
  CrosshairsTool: new (...a: never[]) => object
  drawing: { drawHandles: Desenho; drawPath?: DesenhoCaminho }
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
      // .call(this): o metodo original do motor le this.configuration; copiado
      // sem o this, cada movimento do mouse perto de uma linha dava erro
      // (achado em 04/12/2026) e a area maior para pegar a linha nao valia
      const pertoDaLinha = this._pointNearTool
      this._pointNearTool = (el, an, c, p) => pertoDaLinha.call(this, el, an, c, Math.max(p ?? 0, ALVO_LINHA))
      const desenhar = this.renderAnnotation
      this.renderAnnotation = (elemento, svg) => {
        const resultado = desenhar.call(this, elemento, svg)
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
      const largura = viewport.element?.clientWidth
      if (largura > 0 && largura < QUADRO_ESTREITO) return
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
          const [cx, cy] = viewport.worldToCanvas(mundo)
          t.drawing.drawPath?.(svg, a.annotationUID ?? 'linhas', `radix-giro-${i}`, simboloGiro(cx, cy, RAIO_BOLINHA * 0.5), {
            color: '#0b1220',
            width: 1.6,
            lineCap: 'round',
            lineJoin: 'round',
          })
        })
      }
    }
  }
  return LinhasRadix
}
