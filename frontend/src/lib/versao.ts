/**
 * VERSAO PUBLICADA (RDX-083, 23/12/2026). Antes era um texto fixo na Estacao,
 * que alguem devia trocar a cada publicacao: parou em "p186" e, na 194, fez
 * duvidar da propria publicacao. Agora vem do git na hora de publicar
 * (scripts/tunel-ligar.ps1), no formato "producao194@096e7a78".
 */
export function lerVersao(bruta: string | undefined): string | null {
  const partes = /^([\w./-]+)@([0-9a-f]{7,40})(\+?)$/.exec(bruta?.trim() ?? '')
  if (!partes) return null
  const [, ramo, codigo, alterada] = partes
  const numero = /^producao(\d+)$/.exec(ramo)?.[1]
  return `${numero ? `v${numero}` : ramo} · ${codigo}${alterada}`
}

/** null = nao informada (computador de desenvolvimento, ou publicacao por outro caminho) */
export const VERSAO_PUBLICADA = lerVersao(process.env.NEXT_PUBLIC_RADIX_VERSAO)
