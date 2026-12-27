/**
 * CALIBRACAO DAS MEDIDAS PELO CURADOR (06/12/2026, relatorio de teste,
 * BUG-02; decisao do Luciano: "Calibracao pelo curador").
 *
 * O tamanho do pixel vem do cabecalho DICOM; num arquivo de origem externa
 * ele pode estar errado (a tomografia do acervo diz 1,00 mm e a arcada media
 * 343 mm). O curador informa o tamanho real, o servidor guarda
 * (backend/app/modules/calibracao.py) e a Estacao aplica AQUI, nos
 * metadados, ANTES de montar o volume - o arquivo no acervo nao muda.
 *
 * Como aplica: o fator (mm calibrado / mm do arquivo) multiplica o tamanho
 * do pixel, a posicao de cada corte e a espessura. As proporcoes da imagem
 * nao mudam; so a escala das medidas. O servidor faz a mesma conta nas
 * reconstrucoes (reconstrucao/fonte.py).
 */
import type { InstanciaDicom } from './dados'

const API = process.env.NEXT_PUBLIC_API_URL

export interface Calibracao {
  mm_por_pixel: number
  pixel_arquivo_mm: number | null
  metodo: 'linha' | 'valor'
  referencia_mm: number | null
  estrutura: string
  calibrado_por: string | null
  calibrado_em: string | null
  /** a medida usada para calibrar: a conferencia pede outra */
  referencia_uid?: string | null
  /** RDX-037: o 2o objeto que confirmou a escala; null = falta conferir */
  conferencia?: { medido_mm: number; real_mm: number; estrutura: string; conferido_por: string | null; conferido_em: string } | null
}

export interface PedidoConferencia {
  mm_por_pixel: number
  medido_mm: number
  real_mm: number
  estrutura: string
  medida_uid: string | null
}

export interface PedidoCalibracao {
  mm_por_pixel: number
  pixel_arquivo_mm: number | null
  metodo: 'linha' | 'valor'
  referencia_mm?: number | null
  estrutura?: string
  referencia_uid?: string | null
}

const TAG = { espacamento: '00280030', posicao: '00200032', espessura: '00180050', entreCortes: '00180088' }

function numeros(inst: InstanciaDicom, tag: string): number[] | null {
  const v = inst[tag]?.Value
  if (!Array.isArray(v) || !v.length) return null
  const n = v.map((x) => Number(x))
  return n.every((x) => Number.isFinite(x)) ? n : null
}

/**
 * tamanho do pixel (mm) que o ARQUIVO informa, ou null se nao informa. Com pixel nao
 * quadrado, e a largura (PixelSpacing[1], entre colunas): a mesma que o motor chama de
 * columnPixelSpacing, a tela usa na conta da calibracao e o servidor usa (RDX-071).
 */
export function pixelDoArquivo(inst: InstanciaDicom | undefined): number | null {
  if (!inst) return null
  const ps = numeros(inst, TAG.espacamento)
  return ps && ps.length === 2 && ps[0] > 0 && ps[1] > 0 ? ps[1] : null
}

/** Sem tamanho de pixel o motor nao monta o volume (RDX-057): 1 mm por pixel, e as telas dizem "px" */
export const comPixelProvisorio = (inst: InstanciaDicom): InstanciaDicom =>
  pixelDoArquivo(inst) === null ? { ...inst, [TAG.espacamento]: { vr: 'DS', Value: [1, 1] } } : inst

/**
 * Copia da instancia com a escala calibrada. Sem tamanho de pixel no arquivo, a
 * calibracao informa so ele: a posicao e a espessura dos cortes ja estao em mm (RDX-057).
 */
export function aplicarCalibracao(inst: InstanciaDicom, mmPorPixel: number): InstanciaDicom {
  if (!(mmPorPixel > 0)) return inst
  const copia: InstanciaDicom = { ...inst }
  const arquivo = pixelDoArquivo(inst)
  if (arquivo === null) {
    copia[TAG.espacamento] = { vr: 'DS', Value: [mmPorPixel, mmPorPixel] }
    return copia
  }
  const fator = mmPorPixel / arquivo
  const escalar = (tag: string, vr: string) => {
    const v = numeros(inst, tag)
    if (v) copia[tag] = { vr, Value: v.map((x) => Number((x * fator).toFixed(6))) }
  }
  escalar(TAG.espacamento, 'DS')
  escalar(TAG.posicao, 'DS')
  escalar(TAG.espessura, 'DS')
  escalar(TAG.entreCortes, 'DS')
  return copia
}

async function ler(caminho: string, init?: RequestInit) {
  const r = await fetch(`${API}${caminho}`, { credentials: 'include', ...init })
  // resposta certa cortada no meio e falha de rede, e nao "sem calibracao"
  const corpo = await (r.ok ? r.json() : r.json().catch(() => ({})))
  if (!r.ok) throw Object.assign(new Error(typeof corpo?.detail === 'string' ? corpo.detail : 'falha'), { status: r.status })
  return corpo as { calibracao?: Calibracao | null; confirmada?: boolean | null }
}
const pedido = async (caminho: string, init?: RequestInit) => (await ler(caminho, init)).calibracao ?? null

export interface EscalaDaSerie {
  calibracao: Calibracao | null
  /** o curador confirmou a escala? null = nao se sabe (N1-04): a tela nao marca */
  confirmada: boolean | null
}
/** esperas antes de pedir de novo: um soluco da rede marcaria como 'nao calibrado' um exame calibrado (RDX-070) */
const ESPERAS_MS = [400, 1200]
/** rede pendurada: a Estacao nao pode esperar para sempre */
const PRAZO_MS = 10_000

/**
 * A escala da serie. Se o pedido falhar 3 vezes (rede ou servidor fora do ar), as medidas saem na escala do ARQUIVO:
 * nao estao calibradas, e a tela marca. Serie que o servidor nao conhece (404): nao se sabe.
 */
export async function buscarEscala(serie: string): Promise<EscalaDaSerie> {
  for (let tentativa = 0; ; tentativa++) {
    try {
      const r = await ler(`/calibracao/serie/${encodeURIComponent(serie)}`, { signal: AbortSignal.timeout(PRAZO_MS) })
      return { calibracao: r.calibracao ?? null, confirmada: r.confirmada ?? null }
    } catch (e) {
      const { status } = e as { status?: number }
      if (tentativa < ESPERAS_MS.length && (status === undefined || status >= 500)) {
        await new Promise((ok) => setTimeout(ok, ESPERAS_MS[tentativa]))
        continue
      }
      return { calibracao: null, confirmada: status === 404 ? null : false }
    }
  }
}

export function gravarCalibracao(serie: string, corpo: PedidoCalibracao) {
  return pedido(`/calibracao/serie/${encodeURIComponent(serie)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  })
}

/** RDX-037: confere a escala em um segundo objeto; o servidor decide se bate */
export function conferirCalibracao(serie: string, corpo: PedidoConferencia) {
  return pedido(`/calibracao/serie/${encodeURIComponent(serie)}/conferencia`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  })
}

export function desfazerCalibracao(serie: string) {
  return pedido(`/calibracao/serie/${encodeURIComponent(serie)}`, { method: 'DELETE' })
}

/**
 * Calibracao "pela linha": o curador mediu uma estrutura de tamanho conhecido.
 * mm por pixel novo = mm por pixel em uso x (tamanho real / tamanho medido).
 */
export function mmPorPixelPelaLinha(mmEmUso: number, medidoMm: number, realMm: number): number | null {
  if (!(mmEmUso > 0 && medidoMm > 0 && realMm > 0)) return null
  return mmEmUso * (realMm / medidoMm)
}
