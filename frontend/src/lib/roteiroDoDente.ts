/**
 * DENTE RAPIDO, o roteiro (RDX-178): quais pontos a tela pede, em que ordem e em que plano,
 * pelo numero do dente (FDI). Funcoes puras.
 */
import type { MarcasDoDente, Voxel } from './denteRapido'
import type { Plano2d } from './estacao/cena'

export type Papel = 'coroa' | 'apice' | 'mesial' | 'distal' | 'vestibular' | 'lingual'
export interface PontoDoDente extends Voxel { papel: Papel | 'extra'; /** so nos pontos a mais */ dentro?: boolean }
export interface Pedido { papel: Papel; /** a raiz, a partir de 1 */ raiz: number }

const partes = (dente: number) => ({ quadrante: Math.floor(dente / 10), posicao: dente % 10 })
/** quadrantes de cima: 1 e 2 (permanentes), 5 e 6 (de leite) */
export const ehSuperior = (dente: number) => [1, 2, 5, 6].includes(partes(dente).quadrante)
/** incisivo tem borda; canino, pre-molar e molar tem cuspide */
export const ehIncisivo = (dente: number) => partes(dente).posicao <= 2
const ehMolar = (dente: number) => partes(dente).posicao >= (partes(dente).quadrante > 4 ? 4 : 6)

/** quantas raizes o dente costuma ter; a pessoa pode mudar */
export function raizesDe(dente: number): number {
  if (ehMolar(dente)) return ehSuperior(dente) ? 3 : 2
  return partes(dente).quadrante <= 2 && partes(dente).posicao === 4 ? 2 : 1
}

export const pedidosDo = (raizes: number): Pedido[] => [
  { papel: 'coroa', raiz: 1 },
  ...Array.from({ length: raizes }, (_, i): Pedido => ({ papel: 'apice', raiz: i + 1 })),
  ...(['mesial', 'distal', 'vestibular', 'lingual'] as const).map((papel): Pedido => ({ papel, raiz: 1 })),
]

/** o comprimento do dente aparece inteiro no sagital (os da frente) ou no coronal (os de tras);
 *  os quatro lados, no axial */
export const melhorPlano = (papel: Papel, dente: number): Plano2d => (papel !== 'coroa' && papel !== 'apice' ? 'axial' : partes(dente).posicao <= 3 ? 'sagital' : 'coronal')

/** O corte axial em que o dente costuma ser mais largo: a um quarto do caminho da coroa a raiz. */
export function corteDosLados(pontos: PontoDoDente[]): number | null {
  const [coroa, apices] = [pontos.find((p) => p.papel === 'coroa'), pontos.filter((p) => p.papel === 'apice')]
  if (!coroa || apices.length === 0) return null
  return Math.round(coroa.corte + (apices.reduce((s, p) => s + p.corte, 0) / apices.length - coroa.corte) / 4)
}

/** null = ainda falta ponto */
export function marcasDe(pontos: PontoDoDente[], raizes: number): MarcasDoDente | null {
  const voxel = ({ coluna, linha, corte }: Voxel): Voxel => ({ coluna, linha, corte })
  const um = (papel: Papel) => { const p = pontos.find((q) => q.papel === papel); return p && voxel(p) }
  const [coroa, mesial, distal, vestibular, lingual] = (['coroa', 'mesial', 'distal', 'vestibular', 'lingual'] as const).map(um)
  const apices = pontos.filter((p) => p.papel === 'apice').map(voxel)
  if (!coroa || !mesial || !distal || !vestibular || !lingual || apices.length < raizes) return null
  return { coroa, apices, mesial, distal, vestibular, lingual, extras: pontos.filter((p) => p.papel === 'extra').map((p) => ({ ...voxel(p), dentro: p.dentro !== false })) }
}
