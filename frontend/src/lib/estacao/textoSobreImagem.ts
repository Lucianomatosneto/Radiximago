/**
 * ONDE OS TEXTOS DO MOTOR CABEM NO QUADRO (24/12/2026, itens 14 e 15 do Luciano).
 * O motor poe o texto da medida ao lado do desenho; sem espaco de nenhum lado, ele o
 * desenhava POR CIMA. E a barra de escala deixava o texto sair pela direita do quadro.
 */
type Ponto = [number, number]

// as mesmas contas do motor (getTextBoxCoordsCanvas), para dar o mesmo tamanho
const FOLGA = 25
const POR_LETRA = 8
const POR_LINHA = 17
const MARGEM = 4

/**
 * Pontos de apoio para o texto ficar embaixo (ou em cima) do desenho, quando nao cabe
 * dos lados. undefined = cabe do lado, ou nao cabe em lugar nenhum: fica como o motor quer.
 */
export function apoioDoTexto(pontos: Ponto[], quadro: { largura: number; altura: number }, linhas: string[]): Ponto[] | undefined {
  if (!pontos.length || !linhas.length) return undefined
  const [xs, ys] = [pontos.map((p) => p[0]), pontos.map((p) => p[1])]
  const [esquerda, direita, alto, baixo] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const largura = Math.max(...linhas.map((l) => l.length)) * POR_LETRA + FOLGA * 2
  const altura = linhas.length * POR_LINHA + FOLGA * 2
  if (direita + largura <= quadro.largura - MARGEM || esquerda - largura >= MARGEM) return undefined
  const x = Math.max(MARGEM, Math.min(esquerda, quadro.largura - MARGEM - largura))
  if (baixo + altura <= quadro.altura - MARGEM) return [[x, baixo + altura / 2]]
  if (alto - altura >= MARGEM) return [[x, alto - altura / 2]]
  return undefined
}

const TAMANHOS_MM = [16000, 8000, 4000, 2000, 1000, 500, 250, 100, 50, 25, 10, 5, 2]
export const larguraDoTextoDaEscala = (comMarca: boolean) => (comMarca ? 115 : 70)
/**
 * A maior barra (ate 60% da largura, como no motor) que deixa lugar para o texto ao lado.
 * `mmNaLargura` e o de agora: o motor guarda o de antes de o quadro mudar de tamanho.
 */
export function tamanhoDaBarra(doMotor: number, mmNaLargura: number, larguraPx: number, comMarca: boolean): number {
  if (!(larguraPx > 0) || !(mmNaLargura > 0)) return doMotor
  const cabe = Math.min(0.6, (larguraPx - larguraDoTextoDaEscala(comMarca) - 10) / larguraPx) * mmNaLargura
  return TAMANHOS_MM.find((mm) => mm <= cabe) ?? doMotor
}

/** Quadro tao estreito que a barra viraria um toco, ou ficaria sem o texto: ela some inteira (RDX-154). */
export const escalaCabe = (larguraPx: number, comMarca: boolean) => !(larguraPx > 0) || larguraPx >= larguraDoTextoDaEscala(comMarca) + 80

/** a letra de baixo ocupa os ultimos 20 pontos, no meio do quadro, como a barra */
const LUGAR_DA_LETRA = 24
/** sobe a barra para a segunda linha do texto caber, e nunca a deixa atras da letra de baixo (RDX-146) */
export const alturaDaBarra = (y: number, alturaPx: number, comMarca: boolean) => Math.min(comMarca ? y - 14 : y, alturaPx - LUGAR_DA_LETRA)

/** leva a barra para a esquerda o bastante para o texto, que fica a direita dela, caber */
export function encostarBarra(barra: Ponto[], larguraPx: number, comMarca: boolean): Ponto[] {
  const [inicio, fim] = [Math.min(...barra.map((p) => p[0])), Math.max(...barra.map((p) => p[0]))]
  const sobra = Math.min(Math.max(0, fim + larguraDoTextoDaEscala(comMarca) - larguraPx), Math.max(0, inicio - 10))
  return barra.map(([x, y]) => [x - sobra, y])
}
