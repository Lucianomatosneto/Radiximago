// VIDEO DA ESTACAO (05/12/2026, plano da Estacao, item 13): grava a ROLAGEM
// DOS CORTES de um plano ou a ROTACAO do 3D num video (MP4 quando o navegador
// sabe gravar MP4; senao WebM), para o professor usar em aulas e slides.
//
// Aqui fica so a MATEMATICA (sem WebGL, sem gravador), para poder ser testada:
// quais cortes entram, os angulos da volta, o formato do arquivo, o tamanho
// do quadro e o nome do arquivo. A gravacao em si esta em cena.ts.
//
// Nada vai para o servidor: o video e montado no proprio navegador e baixado
// pela pessoa. Os quadros mostram so a imagem (as anotacoes e os textos da
// tela nao entram), com a marca "Radix Imago - uso educacional".

export type ModoVideo = 'cortes' | 'rotacao'

export const LIMITES_VIDEO = {
  fpsMin: 4,
  fpsMax: 30,
  fpsPadrao: 12,
  segundosMin: 2,
  segundosMax: 30,
  segundosPadrao: 8,
  /** teto de quadros por video (memoria e tempo de gravacao) */
  quadrosMax: 600,
  /** lado maior do video, em pixels */
  ladoMax: 1280,
} as const

const inteiro = (v: number, min: number, max: number, padrao: number) =>
  Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : padrao

export const limparFps = (v: number) => inteiro(v, LIMITES_VIDEO.fpsMin, LIMITES_VIDEO.fpsMax, LIMITES_VIDEO.fpsPadrao)
export const limparSegundos = (v: number) =>
  inteiro(v, LIMITES_VIDEO.segundosMin, LIMITES_VIDEO.segundosMax, LIMITES_VIDEO.segundosPadrao)

/**
 * Cortes do video (indices a partir de 0), do `de` ao `ate` (numeros da tela,
 * a partir de 1, em qualquer ordem: "de 80 ate 20" grava de tras para frente).
 * Se passar do teto de quadros, pula cortes por igual (sempre com o primeiro e
 * o ultimo).
 */
export function cortesDoVideo(de: number, ate: number, total: number, max: number = LIMITES_VIDEO.quadrosMax): number[] {
  if (!Number.isFinite(total) || total < 1) return []
  const prender = (n: number) => Math.min(total, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)))
  const a = prender(de) - 1
  const b = prender(ate) - 1
  const passo = a <= b ? 1 : -1
  const quantos = Math.abs(b - a) + 1
  if (quantos <= max) return Array.from({ length: quantos }, (_, i) => a + i * passo)
  const n = Math.max(2, max)
  return Array.from({ length: n }, (_, i) => Math.round(a + ((b - a) * i) / (n - 1)))
}

/** Angulos da volta do 3D (graus, para a direita), sem repetir o 0 no fim. */
export function angulosDaRotacao(fps: number, segundos: number, volta = 360): number[] {
  const n = Math.min(LIMITES_VIDEO.quadrosMax, limparFps(fps) * limparSegundos(segundos))
  return Array.from({ length: n }, (_, i) => (volta * i) / n)
}

/** Duracao do video, em segundos (uma casa) */
export function duracaoDoVideo(quadros: number, fps: number): number {
  return Math.round((quadros / limparFps(fps)) * 10) / 10
}

export interface FormatoVideo {
  mime: string
  extensao: 'mp4' | 'webm'
}

/** MP4 primeiro (abre direto no PowerPoint e no celular); senao WebM. */
export const FORMATOS_VIDEO: FormatoVideo[] = [
  { mime: 'video/mp4;codecs=avc1', extensao: 'mp4' },
  { mime: 'video/mp4', extensao: 'mp4' },
  { mime: 'video/webm;codecs=vp9', extensao: 'webm' },
  { mime: 'video/webm;codecs=vp8', extensao: 'webm' },
  { mime: 'video/webm', extensao: 'webm' },
]

export function escolherFormato(suporta: (mime: string) => boolean): FormatoVideo | null {
  return FORMATOS_VIDEO.find((f) => {
    try {
      return suporta(f.mime)
    } catch {
      return false
    }
  }) ?? null
}

/** Tamanho do quadro do video: proporcao da tela, lado maior <= ladoMax, numeros pares (exigencia do MP4). */
export function tamanhoDoVideo(largura: number, altura: number, max: number = LIMITES_VIDEO.ladoMax): [number, number] {
  const maior = Math.max(largura, altura, 2)
  const k = maior > max ? max / maior : 1
  const par = (n: number) => Math.max(2, Math.floor((n * k) / 2) * 2)
  return [par(largura), par(altura)]
}

/** Nome do arquivo: radix-cortes-axial-2026-12-05-1930.mp4 */
export function nomeDoVideo(modo: ModoVideo, plano: string, extensao: string, quando: Date): string {
  const d = (n: number) => String(n).padStart(2, '0')
  const data = `${quando.getFullYear()}-${d(quando.getMonth() + 1)}-${d(quando.getDate())}-${d(quando.getHours())}${d(quando.getMinutes())}`
  return modo === 'cortes' ? `radix-cortes-${plano}-${data}.${extensao}` : `radix-rotacao-3d-${data}.${extensao}`
}

/** Texto gravado no canto de cada quadro */
export const MARCA_DO_VIDEO = 'Rádix Imago · uso educacional'
