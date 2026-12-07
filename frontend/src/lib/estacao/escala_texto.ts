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

/** Distância: "12,34 mm" com escala; "12,34 px" sem escala física. */
export function textoDistancia(lengthMm: number | undefined, semEscalaFisica?: boolean): string {
  return `${num(lengthMm, 2)} ${semEscalaFisica ? 'px' : 'mm'}`
}

/** Área + média (HU já formatada): "12,3 mm² · média X" ou "12,3 px² · média X". */
export function textoArea(areaMm2: number | undefined, mediaTexto: string, semEscalaFisica?: boolean): string {
  return `${num(areaMm2, 1)} ${semEscalaFisica ? 'px²' : 'mm²'} · média ${mediaTexto}`
}

/**
 * Rótulo de escala para a exportação (rodapé da imagem/vídeo). Declara o tamanho
 * do pixel do exame (= Pixel Spacing), ou "escala desconhecida" quando não há
 * escala física — NUNCA inventa mm. `espacamento` = [dz, dy, dx] em mm (o mesmo
 * de EstadoVolume): o plano usa dx (colunas) e dy (linhas).
 */
export function textoDeEscalaExport(
  espacamento: readonly number[] | null | undefined,
  semEscalaFisica?: boolean,
): string {
  if (semEscalaFisica || !espacamento || espacamento.length < 3) return 'escala desconhecida'
  const dy = espacamento[1]
  const dx = espacamento[2]
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || dx <= 0 || dy <= 0) return 'escala desconhecida'
  return `pixel do exame: ${num(dx, 2)} × ${num(dy, 2)} mm`
}
