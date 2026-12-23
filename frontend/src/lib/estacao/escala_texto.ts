/**
 * TEXTOS DE MEDIDA E DE ESCALA DA ESTAÇÃO (metrologia M2, 06/12/2026).
 *
 * A conta de pixel -> mm é feita pelo cornerstone (biblioteca externa), a partir
 * do Pixel Spacing que o Radix entrega nos metadados. Aqui ficam as funções
 * PURAS que o Radix controla:
 *   - a UNIDADE da medida: "mm" só quando há escala física; "px" quando o exame
 *     não traz o tamanho do pixel (nunca mostrar "mm" como se fosse medida real);
 *   - o rótulo de ESCALA da exportação (foto/vídeo): declara o tamanho do pixel
 *     do exame (= Pixel Spacing) ou avisa "escala desconhecida" — nunca inventa mm.
 */

function num(v: unknown, casas = 1): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(casas).replace('.', ',') : '—'
}

/** N1-04: "12,34 mm (não calibrado)". Em px não há milímetro a ressalvar. `marca` vazia = calibrado ou não se sabe. */
export const comMarca = (texto: string, marca?: string) => (marca ? `${texto} (${marca})` : texto)

/** Distância: "12,34 mm" com escala; "12,34 px" sem escala física. */
export function textoDistancia(lengthMm: number | undefined, semEscalaFisica?: boolean, marca?: string): string {
  return semEscalaFisica ? `${num(lengthMm, 2)} px` : comMarca(`${num(lengthMm, 2)} mm`, marca)
}

/** Área + média (HU já formatada): "12,3 mm² · média X" ou "12,3 px² · média X". */
export function textoArea(areaMm2: number | undefined, mediaTexto: string, semEscalaFisica?: boolean, marca?: string): string {
  const area = semEscalaFisica ? `${num(areaMm2, 1)} px²` : comMarca(`${num(areaMm2, 1)} mm²`, marca)
  return `${area} · média ${mediaTexto}`
}

/**
 * Rótulo de escala para a exportação (rodapé da imagem/vídeo). Declara o VOXEL
 * do exame (dx × dy × dz, de Pixel Spacing e do espaço entre cortes), ou
 * "escala desconhecida" quando não há escala física — NUNCA inventa mm.
 * `espacamento` = [dz, dy, dx] em mm (o mesmo de EstadoVolume).
 * Metrologia M3 (07/12/2026): antes dizia só "pixel do exame: dx × dy"; numa
 * foto de plano coronal ou sagital de voxel anisotrópico isso dava a ideia
 * errada. E a foto pode estar ampliada na tela: o rótulo avisa que este NÃO é
 * o tamanho do pixel da imagem exportada (não se mede em cima da foto).
 */
export function textoDeEscalaExport(
  espacamento: readonly number[] | null | undefined,
  semEscalaFisica?: boolean,
  marca?: string,
): string {
  if (semEscalaFisica || !espacamento || espacamento.length < 3) return 'escala desconhecida'
  const [dz, dy, dx] = espacamento
  if (![dx, dy, dz].every((v) => Number.isFinite(v) && v > 0)) return 'escala desconhecida'
  return `voxel do exame: ${comMarca(`${num(dx, 2)} × ${num(dy, 2)} × ${num(dz, 2)} mm`, marca)} (não é a escala desta imagem)`
}
