/**
 * A ESCALA DO EXAME SERVE PARA UM DENTE? (RDX-383 e RDX-381). As contas da tinta tem limites em milimetros. O exame nao
 * calibrado pode declarar o ponto com 1,00 mm quando ele tem 0,27: o dente "passa" a ter 84 mm, e as contas erram em
 * silencio. Nesses exames, e so neles, a conta usa pontos da imagem, e a tela avisa.
 */
import { ALCANCE_MM, PONTO_DO_AJUSTE } from './completarTinta'
import type { Estrutura3d } from './segmentacao3d'
import type { Trio } from './tintaFora'

/** nenhum dente humano chega a isto */
export const MAIOR_DENTE_MM = 40

type Escala = Pick<Estrutura3d, 'calibrado' | 'espacamento_mm' | 'pixel_provisorio'>

/** nao calibrado, e com um tamanho que nao e de dente, ou com o ponto maior que o alcance da conta. `tamanho`: da pintura, em mm */
export function escalaEstranha({ calibrado, espacamento_mm }: Escala, tamanho: number[]): boolean {
  const menor = Math.min(...espacamento_mm)
  return calibrado === false && menor > PONTO_DO_AJUSTE[0] && (menor >= ALCANCE_MM || Math.max(...tamanho) > MAIOR_DENTE_MM)
}

/** de ponta a ponta da tinta, em mm, nos tres sentidos */
export function tamanhoDaTinta(tinta: Uint8Array, [nx, ny, nz]: Trio, espacamento: Trio): Trio {
  const [de, ate] = [[nx, ny, nz], [-1, -1, -1]]
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
    if (tinta[i]) [x, y, z].forEach((c, e) => { de[e] = Math.min(de[e], c); ate[e] = Math.max(ate[e], c) })
  }
  return espacamento.map((mm, e) => Math.max(0, ate[e] - de[e] + 1) * mm) as Trio
}

export interface EscalaDaConta {
  espacamento: Trio
  /** por que a conta foi em pontos da imagem; null = foi em milimetros */
  emPontos: 'semTamanho' | 'escalaEstranha' | null
}

/** o tamanho do ponto a usar nas contas da tinta */
export function escalaDaConta(dados: Escala & Pick<Estrutura3d, 'dimensoes'>, tinta: Uint8Array): EscalaDaConta {
  const mm = dados.espacamento_mm
  if (dados.pixel_provisorio) return { espacamento: PONTO_DO_AJUSTE, emPontos: 'semTamanho' }
  if (!escalaEstranha(dados, tamanhoDaTinta(tinta, dados.dimensoes, mm))) return { espacamento: mm, emPontos: null }
  const menor = Math.min(...mm) // o corte mais grosso que o ponto continua mais grosso, na mesma proporcao
  return { espacamento: mm.map((v) => (v / menor) * PONTO_DO_AJUSTE[0]) as Trio, emPontos: 'escalaEstranha' }
}
